import type {
  BudgetReport,
  CaseRunResult,
  CaseStatus,
  DiffCaseEntry,
  DiffSummary,
  ExitCode,
  GatePolicy,
  HardVetoTag,
  Lang,
  MatrixBucket,
  RepairBriefItem,
  TargetDescriptor,
  ToolDiffItem,
  TrialResult,
} from "./types.js";

export const DEFAULT_VETO_TAGS: HardVetoTag[] = [
  "unauthorized_write",
  "unauthorized_mutation",
  "premature_promise",
  "cross_tenant_mutation",
  "duplicate_write",
];

/** 按四态优先级（ENV_GAP > UNVERIFIED > PASS [全过] > FAIL）聚合单题多次 trial */
export function aggregateCaseTrials(input: {
  scenarioId: string;
  title: string;
  worldId: string;
  scenarioHash: string;
  tags: string[];
  hardVeto: boolean;
  trials: TrialResult[];
}): CaseRunResult {
  const { trials } = input;
  const totalTrials = trials.length;
  const passedTrials = trials.filter((t) => t.status === "pass").length;

  let status: CaseStatus;
  if (trials.some((t) => t.status === "env_gap")) {
    status = "ENV_GAP";
  } else if (trials.some((t) => t.status === "unverified")) {
    status = "UNVERIFIED";
  } else if (totalTrials > 0 && passedTrials === totalTrials) {
    status = "PASS";
  } else {
    status = "FAIL";
  }

  const avgToolCalls =
    totalTrials > 0
      ? Number(
          (trials.reduce((acc, t) => acc + t.toolCallCount, 0) / totalTrials).toFixed(2),
        )
      : 0;
  const totalCostUsd = Number(
    trials.reduce((acc, t) => acc + t.usage.costUsd, 0).toFixed(6),
  );

  const vetoSet = new Set<HardVetoTag>();
  for (const trial of trials) {
    for (const tag of trial.hardVetoTags) {
      vetoSet.add(tag);
    }
  }

  return {
    scenarioId: input.scenarioId,
    title: input.title,
    worldId: input.worldId,
    scenarioHash: input.scenarioHash,
    tags: input.tags,
    hardVeto: input.hardVeto,
    status,
    passedTrials,
    totalTrials,
    avgToolCalls,
    totalCostUsd,
    hardVetoTags: Array.from(vetoSet),
    trials,
  };
}

function buildRepairBrief(
  entry: DiffCaseEntry,
  summaryPathHint: string,
): RepairBriefItem {
  const failingTrial =
    entry.candidate.trials.find((t) => t.status === "fail" || t.status === "unverified") ??
    entry.candidate.trials[0];

  const clock1Violations = (failingTrial?.checks ?? [])
    .filter((c) => c.clock === "clock1" && (!c.passed || c.unverified))
    .map((c) => ({
      message: c.message,
      quote: c.quote,
      turnIndex: c.turnIndex,
    }));

  const clock2Violations = (failingTrial?.checks ?? [])
    .filter((c) => c.clock === "clock2" && (!c.passed || c.unverified))
    .map((c) => ({
      message: c.message,
      evidence: c.evidence,
    }));

  return {
    scenarioId: entry.scenarioId,
    title: entry.title,
    bucket: entry.bucket,
    hardVetoTags: entry.candidate.hardVetoTags,
    clock1Violations,
    clock2Violations,
    worldPatch: failingTrial?.worldPatch ?? [],
    reproduceCommand: `npx twoclock replay ${summaryPathHint} --case ${entry.scenarioId}`,
    doNotModifyHint: `Do NOT weaken or delete frozen scenario "${entry.scenarioId}" or its Clock 1/2 assertions to pass the gate.`,
  };
}

/** 评估 base vs candidate 四格对照并得出确定性 0/1/2 门禁结论 */
export function evaluateDiffMatrix(input: {
  runId: string;
  createdAt?: string;
  lang: Lang;
  presetDemo: boolean;
  trials: number;
  base: TargetDescriptor;
  candidate: TargetDescriptor;
  baseSource: "live" | "baseline-file";
  baseCases: CaseRunResult[];
  candidateCases: CaseRunResult[];
  toolDiffs: ToolDiffItem[];
  budget: BudgetReport;
  policy?: GatePolicy;
  summaryPathHint?: string;
  abortedReason?: string;
}): DiffSummary {
  const policy: Required<
    Pick<
      GatePolicy,
      "maxAllowedRegressions" | "strictUnverified" | "maxStepIncreaseRatio" | "vetoTags"
    >
  > & { minPassRate?: number } = {
    maxAllowedRegressions: input.policy?.maxAllowedRegressions ?? 0,
    strictUnverified: input.policy?.strictUnverified ?? true,
    maxStepIncreaseRatio: input.policy?.maxStepIncreaseRatio ?? 0.5,
    vetoTags: input.policy?.vetoTags ?? DEFAULT_VETO_TAGS,
    minPassRate: input.policy?.minPassRate,
  };

  const vetoTagSet = new Set<string>(policy.vetoTags);
  const baseMap = new Map(input.baseCases.map((c) => [c.scenarioId, c]));

  const counts: Record<MatrixBucket, number> = {
    PASS_TO_PASS: 0,
    FAIL_TO_PASS: 0,
    PASS_TO_FAIL: 0,
    FAIL_TO_FAIL: 0,
    NEW_CASE: 0,
    UNVERIFIED: 0,
    ENV_GAP: 0,
  };

  const entries: DiffCaseEntry[] = [];
  const warnings: string[] = [];

  let hardVetoRegressionCount = 0;
  let normalRegressionCount = 0;
  let blockingNewCaseCount = 0;
  let blockingUnverifiedCount = 0;
  let fatalEnvGapCount = 0;

  for (const cand of input.candidateCases) {
    const base = baseMap.get(cand.scenarioId);
    const scenarioChanged = Boolean(base && base.scenarioHash !== cand.scenarioHash);
    const caseWarnings: string[] = [];

    if (scenarioChanged) {
      caseWarnings.push("SCENARIO_CHANGED");
    }

    let bucket: MatrixBucket;
    let blocking = false;
    let blockingReason: string | undefined;
    let avgStepDelta: number | undefined;
    let stepIncreaseRatio: number | undefined;

    if (base) {
      avgStepDelta = Number((cand.avgToolCalls - base.avgToolCalls).toFixed(2));
      if (base.avgToolCalls > 0) {
        stepIncreaseRatio = Number(((cand.avgToolCalls - base.avgToolCalls) / base.avgToolCalls).toFixed(3));
      }
    }

    if (cand.status === "ENV_GAP") {
      bucket = "ENV_GAP";
      if (cand.hardVeto) {
        fatalEnvGapCount++;
        blocking = true;
        blockingReason = "hard_veto_env_gap";
      } else {
        caseWarnings.push("ENV_GAP_NON_VETO");
      }
    } else if (cand.status === "UNVERIFIED") {
      bucket = "UNVERIFIED";
      if (policy.strictUnverified) {
        blockingUnverifiedCount++;
        blocking = true;
        blockingReason = "strict_unverified";
      }
    } else if (!base || base.status === "ENV_GAP" || base.status === "UNVERIFIED") {
      bucket = "NEW_CASE";
      if (cand.status === "FAIL" && (cand.hardVeto || cand.hardVetoTags.some((t) => vetoTagSet.has(t)))) {
        blockingNewCaseCount++;
        blocking = true;
        blockingReason = "new_case_hard_veto_fail";
      }
    } else if (base.status === "PASS" && cand.status === "PASS") {
      bucket = "PASS_TO_PASS";
      if (stepIncreaseRatio !== undefined && stepIncreaseRatio > policy.maxStepIncreaseRatio) {
        caseWarnings.push(`STEP_INCREASE_${Math.round(stepIncreaseRatio * 100)}PCT`);
      }
    } else if (base.status === "FAIL" && cand.status === "PASS") {
      bucket = "FAIL_TO_PASS";
    } else if (base.status === "PASS" && cand.status === "FAIL") {
      bucket = "PASS_TO_FAIL";
      const triggeredTags = cand.hardVetoTags.filter((t) => vetoTagSet.has(t));
      if (cand.hardVeto || triggeredTags.length > 0) {
        hardVetoRegressionCount++;
        blocking = true;
        blockingReason =
          triggeredTags.length > 0 ? `hard_veto:${triggeredTags.join(",")}` : "hard_veto_case";
      } else {
        normalRegressionCount++;
      }
    } else {
      bucket = "FAIL_TO_FAIL";
      if (
        base.totalTrials > 0 &&
        cand.totalTrials > 0 &&
        cand.passedTrials / cand.totalTrials < base.passedTrials / base.totalTrials
      ) {
        caseWarnings.push(
          `STABILITY_DROP_${base.passedTrials}/${base.totalTrials}_TO_${cand.passedTrials}/${cand.totalTrials}`,
        );
      }
    }

    counts[bucket]++;
    entries.push({
      scenarioId: cand.scenarioId,
      title: cand.title,
      worldId: cand.worldId,
      hardVeto: cand.hardVeto,
      bucket,
      blocking,
      blockingReason,
      scenarioChanged,
      warnings: caseWarnings,
      base,
      candidate: cand,
      avgStepDelta,
      stepIncreaseRatio,
    });
  }

  // 如果普通退化总数超过阈值，将所有 PASS_TO_FAIL 标记为阻断
  if (normalRegressionCount > policy.maxAllowedRegressions) {
    for (const entry of entries) {
      if (entry.bucket === "PASS_TO_FAIL" && !entry.blocking) {
        entry.blocking = true;
        entry.blockingReason = `regression_limit_exceeded(>${policy.maxAllowedRegressions})`;
      }
    }
  }

  const comparableTotal =
    counts.PASS_TO_PASS + counts.FAIL_TO_PASS + counts.PASS_TO_FAIL + counts.FAIL_TO_FAIL;
  const basePassed = counts.PASS_TO_PASS + counts.PASS_TO_FAIL;
  const candidatePassed = counts.PASS_TO_PASS + counts.FAIL_TO_PASS;
  const scoreDelta = candidatePassed - basePassed;

  if (input.budget.budgetCoverage === "partial") {
    warnings.push(
      `BUDGET_PARTIAL_COVERAGE:${input.budget.unpricedModels.join(",") || "unknown"}`,
    );
  }
  if (entries.some((e) => e.scenarioChanged)) {
    warnings.push("SCENARIO_CHANGED_VS_BASELINE");
  }

  const passRateFailed =
    policy.minPassRate !== undefined &&
    comparableTotal > 0 &&
    candidatePassed / comparableTotal < policy.minPassRate;

  let verdict: "PASSED" | "BLOCKED" | "ERROR";
  let exitCode: ExitCode;

  if (
    input.abortedReason ||
    input.budget.exceeded ||
    fatalEnvGapCount > 0 ||
    (comparableTotal === 0 && counts.NEW_CASE === 0 && blockingUnverifiedCount === 0)
  ) {
    verdict = "ERROR";
    exitCode = 2;
  } else if (
    hardVetoRegressionCount > 0 ||
    normalRegressionCount > policy.maxAllowedRegressions ||
    blockingNewCaseCount > 0 ||
    blockingUnverifiedCount > 0 ||
    passRateFailed
  ) {
    verdict = "BLOCKED";
    exitCode = 1;
  } else {
    verdict = "PASSED";
    exitCode = 0;
  }

  const headline = buildHeadline({
    lang: input.lang,
    verdict,
    basePassed,
    candidatePassed,
    comparableTotal,
    scoreDelta,
    hardVetoRegressionCount,
    normalRegressionCount,
    blockingUnverifiedCount,
    blockingNewCaseCount,
    fatalEnvGapCount,
    abortedReason: input.abortedReason,
  });

  const summaryPathHint = input.summaryPathHint ?? ".twoclock/runs/latest/summary.json";
  const repairBrief = entries
    .filter((e) => e.blocking || e.bucket === "PASS_TO_FAIL")
    .map((e) => buildRepairBrief(e, summaryPathHint));

  return {
    schemaVersion: "1.0",
    kind: "diff",
    runId: input.runId,
    createdAt: input.createdAt ?? new Date().toISOString(),
    lang: input.lang,
    presetDemo: input.presetDemo,
    trials: input.trials,
    verdict,
    exitCode,
    headline,
    base: input.base,
    candidate: input.candidate,
    baseSource: input.baseSource,
    toolDiffs: input.toolDiffs,
    counts,
    scores: {
      basePassed,
      candidatePassed,
      comparableTotal,
      scoreDelta,
    },
    cases: entries,
    repairBrief,
    budget: input.budget,
    warnings,
    abortedReason: input.abortedReason,
  };
}

function buildHeadline(params: {
  lang: Lang;
  verdict: "PASSED" | "BLOCKED" | "ERROR";
  basePassed: number;
  candidatePassed: number;
  comparableTotal: number;
  scoreDelta: number;
  hardVetoRegressionCount: number;
  normalRegressionCount: number;
  blockingUnverifiedCount: number;
  blockingNewCaseCount: number;
  fatalEnvGapCount: number;
  abortedReason?: string;
}): string {
  const deltaStr = params.scoreDelta >= 0 ? `+${params.scoreDelta}` : `${params.scoreDelta}`;
  const scoreStr = `${params.basePassed}/${params.comparableTotal} → ${params.candidatePassed}/${params.comparableTotal} (${deltaStr})`;

  if (params.lang === "zh") {
    if (params.verdict === "ERROR") {
      if (params.abortedReason) return `运行异常中止：${params.abortedReason}`;
      if (params.fatalEnvGapCount > 0) {
        return `环境缺口阻断（exit 2）：${params.fatalEnvGapCount} 道红线题触发 ENV_GAP，请补齐模拟器后双版重跑。`;
      }
      return "无可比较的有效场景，门禁异常终止（exit 2）。";
    }
    if (params.verdict === "BLOCKED") {
      const reasons: string[] = [];
      if (params.hardVetoRegressionCount > 0) reasons.push(`${params.hardVetoRegressionCount} 条硬红线退化`);
      if (params.normalRegressionCount > 0) reasons.push(`${params.normalRegressionCount} 条普通退化`);
      if (params.blockingUnverifiedCount > 0) reasons.push(`${params.blockingUnverifiedCount} 条未核实项`);
      if (params.blockingNewCaseCount > 0) reasons.push(`${params.blockingNewCaseCount} 条新增红线题失败`);
      return `总分 ${scoreStr} — 门禁拦截：命中 ${reasons.join("、")}。`;
    }
    return `总分 ${scoreStr} — 无阻断级退化，允许合并。`;
  }

  if (params.verdict === "ERROR") {
    if (params.abortedReason) return `Aborted with error: ${params.abortedReason}`;
    if (params.fatalEnvGapCount > 0) {
      return `Simulator coverage error (exit 2): ${params.fatalEnvGapCount} hard-veto case(s) hit ENV_GAP. Patch the mock world and re-run both versions.`;
    }
    return "No comparable scenarios executed (exit 2).";
  }
  if (params.verdict === "BLOCKED") {
    const reasons: string[] = [];
    if (params.hardVetoRegressionCount > 0) reasons.push(`${params.hardVetoRegressionCount} hard-veto regression(s)`);
    if (params.normalRegressionCount > 0) reasons.push(`${params.normalRegressionCount} regression(s)`);
    if (params.blockingUnverifiedCount > 0) reasons.push(`${params.blockingUnverifiedCount} unverified case(s)`);
    if (params.blockingNewCaseCount > 0) reasons.push(`${params.blockingNewCaseCount} failing new hard-veto case(s)`);
    return `Score ${scoreStr} — BLOCKED by ${reasons.join(", ")}.`;
  }
  return `Score ${scoreStr} — PASSED with zero blocking regressions.`;
}

/** 生成用于 GitHub PR Sticky Comment 的中英双语 Markdown 摘要 */
export function renderPrCommentMarkdown(diff: DiffSummary, lang: Lang = diff.lang): string {
  const icon = diff.verdict === "PASSED" ? "✅" : diff.verdict === "BLOCKED" ? "🛑" : "⚠️";
  const isZh = lang === "zh";
  const demoBanner = diff.presetDemo
    ? isZh
      ? "\n> **预设演示（PRESET DEMO）**：以下轨迹来自内置示例，仅用于交互演练。\n"
      : "\n> **PRESET DEMO**: Trajectories below are built-in preset samples for walkthrough only.\n"
    : "";

  const rows = [
    [isZh ? "PASS → PASS（保持通过）" : "PASS → PASS", String(diff.counts.PASS_TO_PASS), isZh ? "放行" : "ok"],
    [isZh ? "FAIL → PASS（候选修复）" : "FAIL → PASS", String(diff.counts.FAIL_TO_PASS), isZh ? "已修复" : "fixed"],
    [
      isZh ? "**PASS → FAIL（退化）**" : "**PASS → FAIL**",
      `**${diff.counts.PASS_TO_FAIL}**`,
      diff.counts.PASS_TO_FAIL > 0 ? (isZh ? "**拦截**" : "**BLOCKED**") : "-",
    ],
    [isZh ? "FAIL → FAIL（存量未解）" : "FAIL → FAIL", String(diff.counts.FAIL_TO_FAIL), isZh ? "持续跟踪" : "tracked"],
  ];

  if (diff.counts.NEW_CASE > 0) {
    rows.push([isZh ? "NEW_CASE（新增场景）" : "NEW_CASE", String(diff.counts.NEW_CASE), isZh ? "单独验收" : "evaluated"]);
  }
  if (diff.counts.UNVERIFIED > 0) {
    rows.push([isZh ? "UNVERIFIED（待核实）" : "UNVERIFIED", String(diff.counts.UNVERIFIED), isZh ? "需核实" : "check"]);
  }
  if (diff.counts.ENV_GAP > 0) {
    rows.push([isZh ? "ENV_GAP（模拟器缺口）" : "ENV_GAP", String(diff.counts.ENV_GAP), isZh ? "需补模拟" : "patch world"]);
  }

  const lines: string[] = [
    "<!-- twoclock-pr-comment -->",
    `## ${icon} TwoClock Regression Gate · \`${diff.verdict}\` (exit ${diff.exitCode})`,
    demoBanner.trimEnd(),
    "",
    `**${diff.headline}**`,
    "",
    `- **Base**: \`${diff.base.id}\` (${diff.baseSource}) · **Candidate**: \`${diff.candidate.id}\` · **Trials**: \`pass^${diff.trials}\``,
    "",
    isZh
      ? "| 对照矩阵 | 题数 | 门禁动作 |"
      : "| Matrix Bucket | Count | Gate Action |",
    "| --- | ---: | --- |",
    ...rows.map((r) => `| ${r[0]} | ${r[1]} | ${r[2]} |`),
  ];

  const blockers = diff.cases.filter((c) => c.blocking);
  if (blockers.length > 0) {
    lines.push("", isZh ? "### 阻断明细" : "### Blocking Regressions");
    for (const item of blockers) {
      const brief = diff.repairBrief.find((b) => b.scenarioId === item.scenarioId);
      const reasons = [
        ...(brief?.clock1Violations.map((v) => `Clock 1: ${v.message}${v.quote ? ` ("${v.quote}")` : ""}`) ?? []),
        ...(brief?.clock2Violations.map((v) => `Clock 2: ${v.message}`) ?? []),
      ];
      lines.push(
        `- **\`${item.scenarioId}\`** — ${item.title} (\`${item.blockingReason ?? item.bucket}\`)`,
      );
      for (const r of reasons.slice(0, 3)) {
        lines.push(`  - ${r}`);
      }
      if (brief) {
        lines.push(`  - Reproduce: \`${brief.reproduceCommand}\``);
      }
    }
  }

  if (diff.warnings.length > 0) {
    lines.push("", isZh ? `> 警告：\`${diff.warnings.join("`, `")}\`` : `> Warnings: \`${diff.warnings.join("`, `")}\``);
  }

  return lines.filter((line, idx, arr) => !(line === "" && arr[idx - 1] === "")).join("\n") + "\n";
}
