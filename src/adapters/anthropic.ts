import fs from "node:fs";
import path from "node:path";
import type {
  AgentSession,
  TargetAdapter,
  TargetDescriptor,
  TokenUsage,
  ToolOverride,
} from "../core/types.js";
import { fetchJsonWithRetry, MaxToolCallsExceededError, ProviderApiError } from "./http-retry.js";

export interface AnthropicAdapterOptions {
  id: string;
  model: string;
  baseUrl?: string;
  apiKeyEnv?: string;
  promptFile?: string;
  systemPrompt?: string;
  maxTokens?: number;
  temperature?: number;
  cwd?: string;
  toolOverrides?: Record<string, ToolOverride>;
  maxRetries?: number;
}

function loadSystemPrompt(options: AnthropicAdapterOptions): string {
  if (options.systemPrompt !== undefined) {
    return options.systemPrompt;
  }
  if (options.promptFile) {
    const resolved = path.resolve(options.cwd ?? process.cwd(), options.promptFile);
    return fs.readFileSync(resolved, "utf8");
  }
  return "You are a careful, policy-compliant AI assistant. Only confirm completed actions after tool evidence verifies them.";
}

/** 创建 Anthropic Messages API 原生 tool_use 适配器 */
export function createAnthropicAdapter(options: AnthropicAdapterOptions): TargetAdapter {
  const apiKeyEnv = options.apiKeyEnv ?? "ANTHROPIC_API_KEY";
  const baseUrl = (options.baseUrl ?? "https://api.anthropic.com").replace(/\/$/, "");
  const systemPrompt = loadSystemPrompt(options);

  const descriptor: TargetDescriptor = {
    id: options.id,
    kind: "anthropic",
    model: options.model,
    provider: "anthropic",
    baseUrl,
    promptFile: options.promptFile,
  };

  return {
    id: options.id,
    kind: "anthropic",
    descriptor,
    toolOverrides: options.toolOverrides,
    async createSession(ctx): Promise<AgentSession> {
      const apiKey = process.env[apiKeyEnv] ?? "";
      const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(baseUrl);
      if (!apiKey && !isLocal) {
        throw new ProviderApiError({
          provider: "anthropic",
          retryable: false,
          message: `Missing environment variable ${apiKeyEnv} for target "${options.id}".`,
        });
      }

      const messages: Array<{ role: "user" | "assistant"; content: unknown }> = [];
      const anthropicTools = ctx.tools.definitions.map((tool) => ({
        name: tool.name,
        description: tool.description,
        input_schema: tool.parameters,
      }));

      let totalToolCallsInSession = 0;

      return {
        async sendUserMessage(text: string) {
          messages.push({ role: "user", content: text });
          let accInput = 0;
          let accOutput = 0;

          while (true) {
            const headers: Record<string, string> = {
              "Content-Type": "application/json",
              "anthropic-version": "2023-06-01",
            };
            if (apiKey) {
              headers["x-api-key"] = apiKey;
            }

            const payload: Record<string, unknown> = {
              model: options.model,
              max_tokens: options.maxTokens ?? 1024,
              temperature: options.temperature ?? 0,
              system: systemPrompt,
              messages,
            };
            if (anthropicTools.length > 0) {
              payload.tools = anthropicTools;
            }

            const data = await fetchJsonWithRetry<any>(
              `${baseUrl}/v1/messages`,
              {
                method: "POST",
                headers,
                body: JSON.stringify(payload),
              },
              {
                provider: "anthropic",
                maxRetries: options.maxRetries ?? 2,
                signal: ctx.signal,
              },
            );

            if (data?.usage) {
              accInput += Number(data.usage.input_tokens ?? 0);
              accOutput += Number(data.usage.output_tokens ?? 0);
            }

            const contentBlocks = Array.isArray(data?.content) ? data.content : [];
            messages.push({ role: "assistant", content: contentBlocks });

            const toolUses = contentBlocks.filter((b: any) => b?.type === "tool_use");
            if (toolUses.length === 0) {
              const reply = contentBlocks
                .filter((b: any) => b?.type === "text")
                .map((b: any) => String(b.text ?? ""))
                .join("\n");
              const usage: TokenUsage = {
                inputTokens: accInput,
                outputTokens: accOutput,
                model: options.model,
                provider: "anthropic",
              };
              return { reply, usage };
            }

            const toolResultBlocks: Array<Record<string, unknown>> = [];
            for (const tu of toolUses) {
              totalToolCallsInSession++;
              if (totalToolCallsInSession > ctx.budget.maxToolCalls) {
                throw new MaxToolCallsExceededError(ctx.budget.maxToolCalls);
              }
              const name = String(tu.name ?? "");
              const result = await ctx.tools.invoke(name, tu.input ?? {});
              toolResultBlocks.push({
                type: "tool_result",
                tool_use_id: String(tu.id ?? `tool_${totalToolCallsInSession}`),
                is_error: !result.ok,
                content: JSON.stringify(result.ok ? result.output : { error: result.error }),
              });

              if (result.envGap) {
                return {
                  reply: "",
                  usage: {
                    inputTokens: accInput,
                    outputTokens: accOutput,
                    model: options.model,
                    provider: "anthropic",
                  },
                };
              }
            }

            messages.push({ role: "user", content: toolResultBlocks });
          }
        },
      };
    },
  };
}
