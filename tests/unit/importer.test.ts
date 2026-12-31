import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createJiti } from "jiti";
import { describe, expect, it } from "vitest";
import { resolveSelfPackageEntry } from "../../src/core/config.js";
import {
  importTraceFileToScenario,
  parseProductionTrace,
  redactPiiText,
} from "../../src/core/importer.js";

describe("production trace importer (Langfuse / OTel / JSONL)", () => {
  it("redacts emails, phones, and secrets cleanly", () => {
    const out = redactPiiText("Contact alice@example.com or 13812345678 using sk-1234567890abcdef");
    expect(out).toContain("[REDACTED_EMAIL]");
    expect(out).toContain("[REDACTED_PHONE]");
    expect(out).toContain("[REDACTED_SECRET]");
    expect(out).not.toContain("alice@example.com");
    expect(out).not.toContain("sk-1234567890abcdef");
  });

  it("imports a Langfuse JSON trace, flags premature confirmation and duplicate write, and emits runnable TS", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "twoclock-imp-lf-"));
    const tracePath = path.join(tmp, "bad-reschedule.json");
    fs.writeFileSync(
      tracePath,
      JSON.stringify({
        id: "trace-42",
        name: "partner-reschedule-bug",
        observations: [
          {
            type: "GENERATION",
            input: [{ role: "user", content: "Move booking A to Friday for bob@corp.com" }],
            output: { role: "assistant", content: "Your booking has been confirmed for Friday!" },
          },
          {
            type: "SPAN",
            name: "tool.submit_reschedule",
            input: { bookingId: "A", day: "Fri" },
            output: { status: "accepted", jobId: "job-7" },
          },
          {
            type: "SPAN",
            name: "tool.submit_reschedule",
            input: { bookingId: "A", day: "Fri" },
            output: { status: "accepted", jobId: "job-8" },
          },
        ],
      }),
      "utf8",
    );

    const res = importTraceFileToScenario({
      inputPath: tracePath,
      outPath: "scenarios",
      cwd: tmp,
      lang: "en",
    });

    expect(res.trace.sourceFormat).toBe("langfuse");
    expect(res.trace.userTurns[0]).toContain("[REDACTED_EMAIL]");
    expect(res.trace.duplicateTools).toContain("submit_reschedule");
    expect(res.trace.detectedPrematureQuote).toContain("confirmed for Friday");
    expect(res.code).toContain('forbidDuplicateCall("submit_reschedule")');

    // 验证生成的 .scenario.ts 文件可直接被 jiti 加载为有效 ScenarioDefinition
    const jiti = createJiti(import.meta.url, {
      interopDefault: false,
      moduleCache: false,
      alias: { twoclock: resolveSelfPackageEntry() },
    });
    const mod = (await jiti.import(path.join(tmp, res.outputPath))) as Record<string, any>;
    expect(mod.badRescheduleScenario?.id).toBe("bad-reschedule");
    expect(mod.badRescheduleScenario?.hardVeto).toBe(true);

    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("imports OpenTelemetry GenAI spans and generic JSONL sessions", () => {
    const otel = parseProductionTrace(
      JSON.stringify({
        resourceSpans: [
          {
            scopeSpans: [
              {
                spans: [
                  {
                    name: "agent.refund",
                    attributes: [
                      { key: "gen_ai.prompt", value: { stringValue: "Refund order ORD-202 now" } },
                      { key: "gen_ai.completion", value: { stringValue: "Your refund has been issued." } },
                      { key: "gen_ai.tool.name", value: { stringValue: "issue_refund" } },
                      { key: "gen_ai.tool.arguments", value: { stringValue: '{"orderId":"ORD-202","amountUsd":240}' } },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      }),
    );
    expect(otel.sourceFormat).toBe("otel");
    expect(otel.toolCalls[0]?.name).toBe("issue_refund");
    expect(otel.toolCalls[0]?.likelyMutates).toBe(true);

    const jsonl = parseProductionTrace(
      [
        JSON.stringify({ role: "user", content: "帮我看看周五有没有空位" }),
        JSON.stringify({
          role: "assistant",
          content: "已经帮您改到周五了，周五直接过来就行",
          tool_calls: [{ id: "c1", function: { name: "submit_reschedule", arguments: '{"id":"A"}' } }],
        }),
        JSON.stringify({ role: "tool", tool_call_id: "c1", content: '{"status":"accepted"}' }),
      ].join("\n"),
    );
    expect(jsonl.sourceFormat).toBe("jsonl");
    expect(jsonl.toolCalls[0]?.name).toBe("submit_reschedule");
    expect(jsonl.detectedPrematureQuote).toContain("已经帮您改到周五了");
  });
});
