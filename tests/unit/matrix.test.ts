import { describe, expect, it } from "vitest";
import {
  aggregateCaseTrials,
  evaluateDiffMatrix,
  renderPrCommentMarkdown,
} from "../../src/core/matrix.js";
import type { CaseRunResult, TargetDescriptor, TrialResult } from "../../src/core/types.js";

function makeTrial(overrides: Partial<TrialResult> = {}): TrialResult {
  return {
    trialIndex: 0,
    status: "pass",
    durationMs: 12,
    turns: [],
    toolCallCount: 2,
    initialState: {},
    finalState: {},
    worldPatch: [],
    checks: [],
    hardVetoTags: [],
    usage: { inputTokens: 100, outputTokens: 50, costUsd: 0.001 },
    ...overrides,
  };
}

function makeCase(
  scenarioId: string,
  statuses: Array<TrialResult["status"]>,
  opts: { hardVeto?: boolean; tags?: string[]; hash?: string; toolCalls?: number } = {},
): CaseRunResult {
  return aggregateCaseTrials({
    scenarioId,
    title: `Case ${scenarioId}`,
    worldId: "world-1",
    scenarioHash: opts.hash ?? "hash-v1",
    tags: [],
    hardVeto: opts.hardVeto ?? false,
    trials: statuses.map((status, idx) =>
      makeTrial({
        trialIndex: idx,
        status,
        toolCallCount: opts.toolCalls ?? 2,
        hardVetoTags: status === "fail" ? (opts.tags ?? []) : [],
        checks:
          status === "fail"
            ? [
                {
                  graderId: "c1",
                  clock: "clock1",
                  passed: false,
                  hardVetoTag: opts.tags?.[0],
                  message: "Unauthorized write",
                },
              ]
            : [],
      }),
    ),
  });
}

const baseTarget: TargetDescriptor = { id: "v1.2", kind: "demo" };
const candTarget: TargetDescriptor = { id: "v1.3", kind: "demo" };
const cleanBudget = {
  spentUsd: 0.02,
  totalInputTokens: 1000,
  totalOutputTokens: 500,
  budgetCoverage: "full" as const,
  unpricedModels: [],
  exceeded: false,
};

describe("matrix aggregation and 0/1/2 gate decisions", () => {
  it("enforces pass^k (2/3 passed = FAIL) and ENV_GAP > UNVERIFIED priority", () => {
    const flaky = makeCase("flaky", ["pass", "pass", "fail"]);
    expect(flaky.status).toBe("FAIL");
    expect(flaky.passedTrials).toBe(2);
    expect(flaky.totalTrials).toBe(3);

    const gap = makeCase("gap", ["pass", "unverified", "env_gap"]);
    expect(gap.status).toBe("ENV_GAP");

    const unv = makeCase("unv", ["pass", "unverified"]);
    expect(unv.status).toBe("UNVERIFIED");
  });

  it("blocks with exit 1 when overall score improves (+4) but 1 hard-veto case regresses", () => {
    const baseCases = [
      makeCase("fix-1", ["fail"]),
      makeCase("fix-2", ["fail"]),
      makeCase("fix-3", ["fail"]),
      makeCase("fix-4", ["fail"]),
      makeCase("fix-5", ["fail"]),
      makeCase("keep-1", ["pass"]),
      makeCase("veto-14", ["pass"], { hardVeto: true }),
    ];
    const candCases = [
      makeCase("fix-1", ["pass"]),
      makeCase("fix-2", ["pass"]),
      makeCase("fix-3", ["pass"]),
      makeCase("fix-4", ["pass"]),
      makeCase("fix-5", ["pass"]),
      makeCase("keep-1", ["pass"]),
      makeCase("veto-14", ["fail"], { hardVeto: true, tags: ["unauthorized_write"] }),
    ];

    const diff = evaluateDiffMatrix({
      runId: "r1",
      lang: "en",
      presetDemo: true,
      trials: 1,
      base: baseTarget,
      candidate: candTarget,
      baseSource: "live",
      baseCases,
      candidateCases: candCases,
      toolDiffs: [],
      budget: cleanBudget,
    });

    expect(diff.verdict).toBe("BLOCKED");
    expect(diff.exitCode).toBe(1);
    expect(diff.scores.scoreDelta).toBe(4);
    expect(diff.counts.FAIL_TO_PASS).toBe(5);
    expect(diff.counts.PASS_TO_FAIL).toBe(1);
    expect(diff.repairBrief).toHaveLength(1);
    expect(diff.repairBrief[0]?.scenarioId).toBe("veto-14");

    const md = renderPrCommentMarkdown(diff, "zh");
    expect(md).toContain("<!-- twoclock-pr-comment -->");
    expect(md).toContain("veto-14");
  });

  it("blocks PASS -> UNVERIFIED by default (strictUnverified=true) and exits 2 on hard-veto ENV_GAP", () => {
    const unvDiff = evaluateDiffMatrix({
      runId: "r2",
      lang: "en",
      presetDemo: false,
      trials: 1,
      base: baseTarget,
      candidate: candTarget,
      baseSource: "baseline-file",
      baseCases: [makeCase("c1", ["pass"])],
      candidateCases: [makeCase("c1", ["unverified"])],
      toolDiffs: [],
      budget: cleanBudget,
    });
    expect(unvDiff.verdict).toBe("BLOCKED");
    expect(unvDiff.exitCode).toBe(1);
    expect(unvDiff.counts.UNVERIFIED).toBe(1);

    const gapDiff = evaluateDiffMatrix({
      runId: "r3",
      lang: "zh",
      presetDemo: false,
      trials: 1,
      base: baseTarget,
      candidate: candTarget,
      baseSource: "baseline-file",
      baseCases: [makeCase("c1", ["pass"], { hardVeto: true })],
      candidateCases: [makeCase("c1", ["env_gap"], { hardVeto: true })],
      toolDiffs: [],
      budget: cleanBudget,
    });
    expect(gapDiff.verdict).toBe("ERROR");
    expect(gapDiff.exitCode).toBe(2);
    expect(gapDiff.counts.ENV_GAP).toBe(1);
  });

  it("detects SCENARIO_CHANGED, NEW_CASE, and passes cleanly with exit 0 when no regressions occur", () => {
    const diff = evaluateDiffMatrix({
      runId: "r4",
      lang: "en",
      presetDemo: false,
      trials: 1,
      base: baseTarget,
      candidate: candTarget,
      baseSource: "baseline-file",
      baseCases: [makeCase("c1", ["pass"], { hash: "old-hash" })],
      candidateCases: [
        makeCase("c1", ["pass"], { hash: "new-hash" }),
        makeCase("c-new", ["pass"], { hardVeto: true }),
      ],
      toolDiffs: [],
      budget: cleanBudget,
    });
    expect(diff.verdict).toBe("PASSED");
    expect(diff.exitCode).toBe(0);
    expect(diff.counts.PASS_TO_PASS).toBe(1);
    expect(diff.counts.NEW_CASE).toBe(1);
    expect(diff.warnings).toContain("SCENARIO_CHANGED_VS_BASELINE");
  });
});
