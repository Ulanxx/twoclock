import { describe, expect, it } from "vitest";
import { BudgetExceededError, BudgetTracker, lookupModelPrice } from "../../src/core/pricing.js";

describe("pricing and BudgetTracker", () => {
  it("matches dated model prefixes and supports custom pricing overrides", () => {
    expect(lookupModelPrice("gpt-4o-mini-2026-01-01")?.inputPerMillionUsd).toBe(0.15);
    expect(
      lookupModelPrice("my-private-vllm", {
        "my-private-vllm": { inputPerMillionUsd: 0.5, outputPerMillionUsd: 1.5 },
      })?.outputPerMillionUsd,
    ).toBe(1.5);
  });

  it("accumulates costs across target + aux models and trips on budget limit", () => {
    const tracker = new BudgetTracker({ limitUsd: 0.01 });
    tracker.record({ model: "gpt-4o", inputTokens: 1000, outputTokens: 200 });
    expect(tracker.snapshot().budgetCoverage).toBe("full");

    expect(() =>
      tracker.record({ model: "gpt-4o", inputTokens: 2000, outputTokens: 1000 }),
    ).toThrow(BudgetExceededError);
    expect(tracker.snapshot().exceeded).toBe(true);
  });

  it("marks partial coverage for unknown models by default, and throws under strictBudget", () => {
    const soft = new BudgetTracker({ limitUsd: 5, strictBudget: false });
    soft.record({ model: "ollama/qwen3-coder", inputTokens: 500, outputTokens: 200 });
    expect(soft.snapshot().budgetCoverage).toBe("partial");
    expect(soft.snapshot().unpricedModels).toContain("ollama/qwen3-coder");

    const strict = new BudgetTracker({ limitUsd: 5, strictBudget: true });
    expect(() =>
      strict.record({ model: "ollama/qwen3-coder", inputTokens: 500, outputTokens: 200 }),
    ).toThrow(BudgetExceededError);
  });
});
