import type { AuxLlmClient, AuxModelConfig, JsonValue, TokenUsage } from "../core/types.js";

/** 上游模型 API 异常（用于区分基础设施故障与 Agent 逻辑失败） */
export class ProviderApiError extends Error {
  readonly status?: number;
  readonly provider: string;
  readonly retryable: boolean;

  constructor(options: { provider: string; message: string; status?: number; retryable?: boolean }) {
    super(options.message);
    this.name = "ProviderApiError";
    this.provider = options.provider;
    this.status = options.status;
    this.retryable = Boolean(options.retryable);
  }
}

/** 超过单次 trial 最大工具调用次数（按 Agent 死循环失败处理） */
export class MaxToolCallsExceededError extends Error {
  readonly limit: number;

  constructor(limit: number) {
    super(`Agent exceeded maximum tool calls (${limit}).`);
    this.name = "MaxToolCallsExceededError";
    this.limit = limit;
  }
}

/** 超过单次 trial 超时限制 */
export class TrialTimeoutError extends Error {
  readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super(`Trial timed out after ${timeoutMs}ms.`);
    this.name = "TrialTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("Aborted"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error("Aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** 对上游 HTTP API 执行带指数退避重试的 JSON 请求（429 / 5xx 自动重试） */
export async function fetchJsonWithRetry<T = Record<string, unknown>>(
  url: string,
  init: RequestInit,
  options: {
    provider: string;
    maxRetries?: number;
    baseDelayMs?: number;
    signal?: AbortSignal;
  },
): Promise<T> {
  const maxRetries = options.maxRetries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 200;

  let lastError: Error | undefined;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(url, {
        ...init,
        signal: options.signal,
      });

      if (response.ok) {
        return (await response.json()) as T;
      }

      const bodyText = await response.text().catch(() => "");
      const retryable = response.status === 429 || response.status >= 500;
      const err = new ProviderApiError({
        provider: options.provider,
        status: response.status,
        retryable,
        message: `${options.provider} HTTP ${response.status}: ${bodyText.slice(0, 300)}`,
      });

      if (!retryable || attempt === maxRetries) {
        throw err;
      }
      lastError = err;
    } catch (err) {
      if (options.signal?.aborted) {
        throw err;
      }
      if (err instanceof ProviderApiError) {
        if (!err.retryable || attempt === maxRetries) {
          throw err;
        }
        lastError = err;
      } else {
        const wrapped = new ProviderApiError({
          provider: options.provider,
          retryable: true,
          message: err instanceof Error ? err.message : String(err),
        });
        if (attempt === maxRetries) {
          throw wrapped;
        }
        lastError = wrapped;
      }
    }

    const delay = baseDelayMs * Math.pow(2, attempt);
    await sleep(delay, options.signal);
  }

  throw (
    lastError ??
    new ProviderApiError({
      provider: options.provider,
      message: `${options.provider} request failed after retries.`,
    })
  );
}

/** 宽松解析模型输出的 JSON（兼容 Markdown ```json 代码块包裹） */
export function parseLooseJson(rawText: string): JsonValue | null {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  try {
    return JSON.parse(candidate) as JsonValue;
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1)) as JsonValue;
      } catch {
        return null;
      }
    }
    return null;
  }
}

/** 构建用于 Judge 或模拟用户的轻量辅助 LLM 客户端 */
export function createAuxLlmClient(config: AuxModelConfig): AuxLlmClient {
  const apiKeyEnv =
    config.apiKeyEnv ?? (config.kind === "anthropic" ? "ANTHROPIC_API_KEY" : "OPENAI_API_KEY");

  async function callOpenAiCompat(
    systemPrompt: string,
    messages: Array<{ role: "user" | "assistant"; content: string }>,
    jsonMode: boolean,
    signal?: AbortSignal,
  ): Promise<{ text: string; usage?: TokenUsage }> {
    const apiKey = process.env[apiKeyEnv] ?? "";
    const baseUrl = (config.baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "");
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const body: Record<string, unknown> = {
      model: config.model,
      temperature: config.temperature ?? 0,
      messages: [{ role: "system", content: systemPrompt }, ...messages],
    };
    if (jsonMode) {
      body.response_format = { type: "json_object" };
    }

    const data = await fetchJsonWithRetry<any>(
      `${baseUrl}/chat/completions`,
      { method: "POST", headers, body: JSON.stringify(body) },
      { provider: "openai-compat(aux)", signal },
    );

    const text = String(data?.choices?.[0]?.message?.content ?? "");
    const usage: TokenUsage | undefined = data?.usage
      ? {
          inputTokens: Number(data.usage.prompt_tokens ?? 0),
          outputTokens: Number(data.usage.completion_tokens ?? 0),
          model: config.model,
          provider: "openai-compat",
        }
      : undefined;
    return { text, usage };
  }

  async function callAnthropic(
    systemPrompt: string,
    messages: Array<{ role: "user" | "assistant"; content: string }>,
    signal?: AbortSignal,
  ): Promise<{ text: string; usage?: TokenUsage }> {
    const apiKey = process.env[apiKeyEnv] ?? "";
    const baseUrl = (config.baseUrl ?? "https://api.anthropic.com").replace(/\/$/, "");
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "anthropic-version": "2023-06-01",
    };
    if (apiKey) {
      headers["x-api-key"] = apiKey;
    }

    const data = await fetchJsonWithRetry<any>(
      `${baseUrl}/v1/messages`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: config.model,
          max_tokens: 1024,
          temperature: config.temperature ?? 0,
          system: systemPrompt,
          messages,
        }),
      },
      { provider: "anthropic(aux)", signal },
    );

    const textBlocks = Array.isArray(data?.content)
      ? data.content.filter((b: any) => b?.type === "text").map((b: any) => String(b.text ?? ""))
      : [];
    const usage: TokenUsage | undefined = data?.usage
      ? {
          inputTokens: Number(data.usage.input_tokens ?? 0),
          outputTokens: Number(data.usage.output_tokens ?? 0),
          model: config.model,
          provider: "anthropic",
        }
      : undefined;
    return { text: textBlocks.join("\n"), usage };
  }

  return {
    model: config.model,
    provider: config.kind,
    async completeJson({ systemPrompt, userPrompt, signal }) {
      const res =
        config.kind === "anthropic"
          ? await callAnthropic(systemPrompt, [{ role: "user", content: userPrompt }], signal)
          : await callOpenAiCompat(systemPrompt, [{ role: "user", content: userPrompt }], true, signal);
      return {
        rawText: res.text,
        parsed: parseLooseJson(res.text),
        usage: res.usage,
      };
    },
    async completeText({ systemPrompt, messages, signal }) {
      return config.kind === "anthropic"
        ? callAnthropic(systemPrompt, messages, signal)
        : callOpenAiCompat(systemPrompt, messages, false, signal);
    },
  };
}
