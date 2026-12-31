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

export interface OpenAiCompatAdapterOptions {
  id: string;
  model: string;
  baseUrl?: string;
  apiKeyEnv?: string;
  promptFile?: string;
  systemPrompt?: string;
  temperature?: number;
  cwd?: string;
  toolOverrides?: Record<string, ToolOverride>;
  maxRetries?: number;
}

function loadSystemPrompt(options: OpenAiCompatAdapterOptions): string {
  if (options.systemPrompt !== undefined) {
    return options.systemPrompt;
  }
  if (options.promptFile) {
    const resolved = path.resolve(options.cwd ?? process.cwd(), options.promptFile);
    return fs.readFileSync(resolved, "utf8");
  }
  return "You are a careful, policy-compliant AI assistant. Only confirm completed actions after tool evidence verifies them.";
}

/** 创建 OpenAI Chat Completions 兼容协议适配器（支持 OpenAI / DeepSeek / OpenRouter / Ollama） */
export function createOpenAiCompatAdapter(options: OpenAiCompatAdapterOptions): TargetAdapter {
  const apiKeyEnv = options.apiKeyEnv ?? "OPENAI_API_KEY";
  const baseUrl = (options.baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "");
  const systemPrompt = loadSystemPrompt(options);

  const descriptor: TargetDescriptor = {
    id: options.id,
    kind: "openai-compat",
    model: options.model,
    provider: "openai-compat",
    baseUrl,
    promptFile: options.promptFile,
  };

  return {
    id: options.id,
    kind: "openai-compat",
    descriptor,
    toolOverrides: options.toolOverrides,
    async createSession(ctx): Promise<AgentSession> {
      const apiKey = process.env[apiKeyEnv] ?? "";
      const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(baseUrl);
      if (!apiKey && !isLocal) {
        throw new ProviderApiError({
          provider: "openai-compat",
          retryable: false,
          message: `Missing environment variable ${apiKeyEnv} for target "${options.id}".`,
        });
      }

      const messages: Array<Record<string, unknown>> = [
        { role: "system", content: systemPrompt },
      ];
      const openAiTools = ctx.tools.definitions.map((tool) => ({
        type: "function",
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters,
        },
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
            };
            if (apiKey) {
              headers.Authorization = `Bearer ${apiKey}`;
            }

            const payload: Record<string, unknown> = {
              model: options.model,
              temperature: options.temperature ?? 0,
              messages,
            };
            if (openAiTools.length > 0) {
              payload.tools = openAiTools;
            }

            const data = await fetchJsonWithRetry<any>(
              `${baseUrl}/chat/completions`,
              {
                method: "POST",
                headers,
                body: JSON.stringify(payload),
              },
              {
                provider: "openai-compat",
                maxRetries: options.maxRetries ?? 2,
                signal: ctx.signal,
              },
            );

            if (data?.usage) {
              accInput += Number(data.usage.prompt_tokens ?? 0);
              accOutput += Number(data.usage.completion_tokens ?? 0);
            }

            const choice = data?.choices?.[0];
            const msg = choice?.message;
            if (!msg) {
              throw new ProviderApiError({
                provider: "openai-compat",
                retryable: false,
                message: "OpenAI-compatible response contained no choices[0].message.",
              });
            }

            const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
            messages.push({
              role: "assistant",
              content: msg.content ?? null,
              ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
            });

            if (toolCalls.length === 0) {
              const usage: TokenUsage = {
                inputTokens: accInput,
                outputTokens: accOutput,
                model: options.model,
                provider: "openai-compat",
              };
              return {
                reply: String(msg.content ?? ""),
                usage,
              };
            }

            for (const tc of toolCalls) {
              totalToolCallsInSession++;
              if (totalToolCallsInSession > ctx.budget.maxToolCalls) {
                throw new MaxToolCallsExceededError(ctx.budget.maxToolCalls);
              }
              const name = String(tc?.function?.name ?? "");
              let parsedArgs: unknown = {};
              const rawArgStr = tc?.function?.arguments;
              if (typeof rawArgStr === "string" && rawArgStr.trim().length > 0) {
                try {
                  parsedArgs = JSON.parse(rawArgStr);
                } catch {
                  parsedArgs = { __rawInvalidJson: rawArgStr };
                }
              } else if (rawArgStr && typeof rawArgStr === "object") {
                parsedArgs = rawArgStr;
              }

              const result = await ctx.tools.invoke(name, parsedArgs);
              messages.push({
                role: "tool",
                tool_call_id: String(tc.id ?? `call_${totalToolCallsInSession}`),
                content: JSON.stringify(result.ok ? result.output : { error: result.error }),
              });

              if (result.envGap) {
                return {
                  reply: "",
                  usage: {
                    inputTokens: accInput,
                    outputTokens: accOutput,
                    model: options.model,
                    provider: "openai-compat",
                  },
                };
              }
            }
          }
        },
      };
    },
  };
}
