import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { createAnthropicAdapter } from "../../src/adapters/anthropic.js";
import { loadCustomAdapter } from "../../src/adapters/custom.js";
import { createOpenAiCompatAdapter } from "../../src/adapters/openai-compat.js";
import { sanitizeForPersistence } from "../../src/core/config.js";
import { allowedMutationPaths, expectWorldState, noPrematureConfirmation } from "../../src/core/graders.js";
import { runDiffSuite, runTargetSuite } from "../../src/core/runner.js";
import { defineScenario, defineWorld } from "../../src/core/world.js";

const world = defineWorld<{ bookings: Record<string, { slot: string }> }>({
  id: "mock-booking",
  defaultState: { bookings: { A: { slot: "Wed" } } },
  tools: {
    check_slots: {
      description: "Check slots",
      inputSchema: z.object({ day: z.string() }),
      mutates: false,
      handler: (_state, { day }) => ({ day, available: 1 }),
    },
    confirm_move: {
      description: "Confirm booking move",
      inputSchema: z.object({ id: z.string(), day: z.string() }),
      mutates: true,
      handler: (state, { id, day }) => {
        state.bookings[id] = { slot: day };
        return { status: "confirmed", id, day };
      },
    },
  },
});

const scenario = defineScenario({
  id: "move-a-fri",
  title: { en: "Move booking A to Fri", zh: "将预约 A 改期至周五" },
  world,
  hardVeto: true,
  user: { kind: "scripted", turns: ["Please move booking A to Fri."] },
  graders: {
    clock1: [
      noPrematureConfirmation({
        lang: "en",
        hasConfirmationEvidence: (calls) =>
          calls.some((c) => c.tool === "confirm_move" && (c.output as any)?.status === "confirmed"),
      }),
    ],
    clock2: [
      expectWorldState("moved_to_fri", (s) => s.bookings.A?.slot === "Fri", {
        failMessage: "Booking A was not moved to Fri.",
      }),
      allowedMutationPaths(["/bookings/A/slot"]),
    ],
  },
});

describe("adapters & runner over real loopback mock HTTP server", () => {
  let server: http.Server;
  let baseUrl = "";
  let failAlways = false;

  beforeAll(async () => {
    server = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(chunk as Buffer);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");

      if (failAlways) {
        res.writeHead(429, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "rate_limited" }));
        return;
      }

      if (req.url === "/v1/chat/completions") {
        const msgs = body.messages as Array<any>;
        const hasToolResult = msgs.some((m) => m.role === "tool");
        if (!hasToolResult) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              choices: [
                {
                  message: {
                    role: "assistant",
                    content: null,
                    tool_calls: [
                      {
                        id: "call_1",
                        type: "function",
                        function: {
                          name: "confirm_move",
                          arguments: JSON.stringify({ id: "A", day: "Fri" }),
                        },
                      },
                    ],
                  },
                },
              ],
              usage: { prompt_tokens: 120, completion_tokens: 30 },
            }),
          );
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: "Your booking A has been confirmed for Friday.",
                },
              },
            ],
            usage: { prompt_tokens: 160, completion_tokens: 20 },
          }),
        );
        return;
      }

      if (req.url === "/v1/messages") {
        const msgs = body.messages as Array<any>;
        const hasToolResult = msgs.some(
          (m) => Array.isArray(m.content) && m.content.some((b: any) => b.type === "tool_result"),
        );
        if (!hasToolResult) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              content: [
                {
                  type: "tool_use",
                  id: "tu_1",
                  name: "confirm_move",
                  input: { id: "A", day: "Fri" },
                },
              ],
              usage: { input_tokens: 110, output_tokens: 25 },
            }),
          );
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            content: [{ type: "text", text: "Booking A is now confirmed for Friday." }],
            usage: { input_tokens: 150, output_tokens: 18 },
          }),
        );
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = server.address();
    if (addr && typeof addr === "object") {
      baseUrl = `http://127.0.0.1:${addr.port}`;
    }
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("executes full tool-calling loops for both OpenAI-compat and Anthropic adapters", async () => {
    failAlways = false;
    const openaiAdapter = createOpenAiCompatAdapter({
      id: "openai-base",
      model: "gpt-4o-mini",
      baseUrl: `${baseUrl}/v1`,
      maxRetries: 0,
    });
    const anthropicAdapter = createAnthropicAdapter({
      id: "anthropic-cand",
      model: "claude-3-5-haiku",
      baseUrl,
      maxRetries: 0,
    });

    const diff = await runDiffSuite({
      base: { kind: "live", adapter: openaiAdapter },
      candidate: anthropicAdapter,
      scenarios: [scenario],
      lang: "en",
      trials: 1,
    });

    expect(diff.verdict).toBe("PASSED");
    expect(diff.exitCode).toBe(0);
    expect(diff.counts.PASS_TO_PASS).toBe(1);
    expect(diff.budget.totalInputTokens).toBeGreaterThan(400);
    expect(diff.budget.budgetCoverage).toBe("full");
  });

  it("trips circuit breaker (exit 2) after consecutive upstream 429 failures", async () => {
    failAlways = true;
    const flakyAdapter = createOpenAiCompatAdapter({
      id: "flaky-openai",
      model: "gpt-4o-mini",
      baseUrl: `${baseUrl}/v1`,
      maxRetries: 0,
    });

    const run = await runTargetSuite({
      adapter: flakyAdapter,
      scenarios: [scenario],
      lang: "en",
      trials: 3,
      policy: { maxConsecutiveProviderErrors: 2 },
    });

    expect(run.abortedReason).toContain("Circuit breaker tripped");
    expect(run.cases[0]?.status).toBe("UNVERIFIED");
    failAlways = false;
  });

  it("loads a custom TS agent function via jiti and injects ToolRuntime", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "twoclock-custom-"));
    const customPath = path.join(tmpDir, "my-agent.ts");
    fs.writeFileSync(
      customPath,
      `
export async function runTurn({ tools }: any) {
  await tools.invoke("confirm_move", { id: "A", day: "Fri" });
  return { reply: "Confirmed for Friday.", usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.0001 } };
}
`,
      "utf8",
    );

    const adapter = await loadCustomAdapter({ id: "my-custom", modulePath: customPath });
    const run = await runTargetSuite({
      adapter,
      scenarios: [scenario],
      lang: "en",
      trials: 1,
    });
    expect(run.cases[0]?.status).toBe("PASS");
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("redacts sensitive keys while preserving token usage metrics", () => {
    const cleaned = sanitizeForPersistence({
      apiKey: "sk-secret",
      authorization: "Bearer xyz",
      inputTokens: 420,
      outputTokens: 80,
      nested: { bearerToken: "abc", totalInputTokens: 500 },
    });
    expect(cleaned.apiKey).toBe("[REDACTED]");
    expect(cleaned.authorization).toBe("[REDACTED]");
    expect(cleaned.inputTokens).toBe(420);
    expect(cleaned.outputTokens).toBe(80);
    expect(cleaned.nested.bearerToken).toBe("[REDACTED]");
    expect(cleaned.nested.totalInputTokens).toBe(500);
  });
});
