import type { BudgetReport, ModelPrice, PricingTable, TokenUsage } from "./types.js";

/** 主流模型内置参考单价表（USD / 1M tokens；支持用户配置覆写） */
export const DEFAULT_PRICING: PricingTable = {
  "gpt-4.1": { inputPerMillionUsd: 2.0, outputPerMillionUsd: 8.0 },
  "gpt-4.1-mini": { inputPerMillionUsd: 0.4, outputPerMillionUsd: 1.6 },
  "gpt-4.1-nano": { inputPerMillionUsd: 0.1, outputPerMillionUsd: 0.4 },
  "gpt-4o": { inputPerMillionUsd: 2.5, outputPerMillionUsd: 10.0 },
  "gpt-4o-mini": { inputPerMillionUsd: 0.15, outputPerMillionUsd: 0.6 },
  "o3-mini": { inputPerMillionUsd: 1.1, outputPerMillionUsd: 4.4 },
  "claude-sonnet-4-5": { inputPerMillionUsd: 3.0, outputPerMillionUsd: 15.0 },
  "claude-3-7-sonnet": { inputPerMillionUsd: 3.0, outputPerMillionUsd: 15.0 },
  "claude-3-5-sonnet": { inputPerMillionUsd: 3.0, outputPerMillionUsd: 15.0 },
  "claude-3-5-haiku": { inputPerMillionUsd: 0.8, outputPerMillionUsd: 4.0 },
  "deepseek-chat": { inputPerMillionUsd: 0.27, outputPerMillionUsd: 1.1 },
  "deepseek-reasoner": { inputPerMillionUsd: 0.55, outputPerMillionUsd: 2.19 },
};

/** 预算或严格单价熔断错误 */
export class BudgetExceededError extends Error {
  readonly code: "BUDGET_USD_EXCEEDED" | "MAX_TOKENS_EXCEEDED" | "UNKNOWN_MODEL_PRICING";

  constructor(
    code: "BUDGET_USD_EXCEEDED" | "MAX_TOKENS_EXCEEDED" | "UNKNOWN_MODEL_PRICING",
    message: string,
  ) {
    super(message);
    this.name = "BudgetExceededError";
    this.code = code;
  }
}

/** 按精确名称或前缀匹配模型单价 */
export function lookupModelPrice(
  model: string | undefined,
  customPricing?: PricingTable,
): ModelPrice | undefined {
  if (!model) return undefined;
  const merged: PricingTable = { ...DEFAULT_PRICING, ...(customPricing ?? {}) };
  if (merged[model]) return merged[model];

  const normalized = model.toLowerCase();
  // 按键长倒序匹配，优先命中更具体的前缀（如 gpt-4o-mini 优先于 gpt-4o）
  const keys = Object.keys(merged).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    if (normalized.startsWith(key.toLowerCase())) {
      return merged[key];
    }
  }
  return undefined;
}

/** 合并统计主模型、Judge 与模拟用户开销的预算追踪器 */
export class BudgetTracker {
  private readonly limitUsd?: number;
  private readonly maxTokens?: number;
  private readonly strictBudget: boolean;
  private readonly customPricing?: PricingTable;

  private spentUsd = 0;
  private totalInputTokens = 0;
  private totalOutputTokens = 0;
  private partial = false;
  private exceeded = false;
  private readonly unpricedModels = new Set<string>();

  constructor(options: {
    limitUsd?: number;
    maxTokens?: number;
    strictBudget?: boolean;
    pricing?: PricingTable;
  } = {}) {
    this.limitUsd = options.limitUsd;
    this.maxTokens = options.maxTokens;
    this.strictBudget = Boolean(options.strictBudget);
    this.customPricing = options.pricing;
  }

  /** 记录一次模型调用开销，并在超限时抛出 BudgetExceededError */
  record(usage?: TokenUsage): { inputTokens: number; outputTokens: number; costUsd: number } {
    if (!usage) {
      if (this.limitUsd !== undefined) {
        this.partial = true;
        this.unpricedModels.add("unknown(no-usage)");
        if (this.strictBudget) {
          this.exceeded = true;
          throw new BudgetExceededError(
            "UNKNOWN_MODEL_PRICING",
            "Strict budget enabled, but adapter did not report token usage or costUsd.",
          );
        }
      }
      return { inputTokens: 0, outputTokens: 0, costUsd: 0 };
    }

    const inputTokens = usage.inputTokens ?? 0;
    const outputTokens = usage.outputTokens ?? 0;
    this.totalInputTokens += inputTokens;
    this.totalOutputTokens += outputTokens;

    let costUsd = 0;
    if (typeof usage.costUsd === "number") {
      costUsd = usage.costUsd;
    } else if (inputTokens > 0 || outputTokens > 0) {
      const price = lookupModelPrice(usage.model, this.customPricing);
      if (price) {
        costUsd =
          (inputTokens / 1_000_000) * price.inputPerMillionUsd +
          (outputTokens / 1_000_000) * price.outputPerMillionUsd;
      } else {
        this.partial = true;
        const label = usage.model ?? "unknown-model";
        this.unpricedModels.add(label);
        if (this.strictBudget && this.limitUsd !== undefined) {
          this.exceeded = true;
          throw new BudgetExceededError(
            "UNKNOWN_MODEL_PRICING",
            `Strict budget enabled, but model "${label}" has no configured pricing.`,
          );
        }
      }
    }

    this.spentUsd += costUsd;
    this.assertWithinBudget();
    return { inputTokens, outputTokens, costUsd };
  }

  assertWithinBudget(): void {
    if (this.limitUsd !== undefined && this.spentUsd > this.limitUsd) {
      this.exceeded = true;
      throw new BudgetExceededError(
        "BUDGET_USD_EXCEEDED",
        `Budget limit exceeded: spent $${this.spentUsd.toFixed(4)} > limit $${this.limitUsd.toFixed(4)}.`,
      );
    }
    const totalTokens = this.totalInputTokens + this.totalOutputTokens;
    if (this.maxTokens !== undefined && totalTokens > this.maxTokens) {
      this.exceeded = true;
      throw new BudgetExceededError(
        "MAX_TOKENS_EXCEEDED",
        `Token limit exceeded: used ${totalTokens} > limit ${this.maxTokens}.`,
      );
    }
  }

  snapshot(): BudgetReport {
    return {
      limitUsd: this.limitUsd,
      spentUsd: Number(this.spentUsd.toFixed(6)),
      totalInputTokens: this.totalInputTokens,
      totalOutputTokens: this.totalOutputTokens,
      budgetCoverage: this.partial ? "partial" : "full",
      unpricedModels: Array.from(this.unpricedModels).sort(),
      exceeded: this.exceeded,
    };
  }
}
