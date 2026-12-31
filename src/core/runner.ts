import crypto from "node:crypto";
import {
  createAuxLlmClient,
  MaxToolCallsExceededError,
  ProviderApiError,
  TrialTimeoutError,
} from "../adapters/http-retry.js";
import { aggregateCaseTrials, evaluateDiffMatrix } from "./matrix.js";
import { BudgetExceededError, BudgetTracker } from "./pricing.js";
import {
  resolveText,
  type AuxLlmClient,
  type AuxModelConfig,
  type CaseRunResult,
  type DiffSummary,
  type GatePolicy,
  type GraderCheckResult,
  type HardVetoTag,
  type JsonObject,
  type Lang,
  type PricingTable,
  type RunSummary,
  type ScenarioDefinition,
  type TargetAdapter,
  type TrialResult,
  type TrialStatus,
} from "./types.js";
import { driveConversation } from "./user-driver.js";
import {
  buildToolDefinitions,
  computeJsonPatch,
  createWorldRuntime,
  diffToolDefinitions,
  resolveInitialState,
} from "./world.js";

/** 计算场景确定性内容哈希，用于与 baseline.json 对比时检测 SCENARIO_CHANGED */
export function computeScenarioHash(scenario: ScenarioDefinition<any>, lang: Lang): string {
  const payload = {
    id: scenario.id,
    worldId: scenario.world.id,
    hardVeto: Boolean(scenario.hardVeto),
    initialState: resolveInitialState(scenario),
    tools: buildToolDefinitions(scenario.world, lang),
    faults: (scenario.faults ?? []).map((f) => ({
      id: f.id,
      tool: f.tool,
      onCall: f.onCall,
      type: f.type,
      mutateBeforeFault: Boolean(f.mutateBeforeFault),
      response: f.response ?? null,
    })),
    user:
      scenario.user.kind === "scripted"
        ? {
            kind: "scripted",
            turns: scenario.user.turns?.map((t) => resolveText(t, lang)),
            nextTurnSrc: scenario.user.nextTurn?.toString(),
          }
        : {
            kind: "simulated",
            goal: resolveText(scenario.user.goal, lang),
            initialMessage: resolveText(scenario.user.initialMessage, lang),
            hidden: (scenario.user.hiddenConstraints ?? []).map((c) => resolveText(c, lang)),
          },
    clock1Count: scenario.graders.clock1?.length ?? 0,
    clock2Count: scenario.graders.clock2?.length ?? 0,
  };
  return crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 16);
}

/** 执行单次 trial 并完成两只钟判据核验 */
export async function runSingleTrial<TState extends JsonObject>(options: {
  scenario: ScenarioDefinition<TState>;
  adapter: TargetAdapter;
  trialIndex: number;
  lang: Lang;
  budget: BudgetTracker;
  judgeClient?: AuxLlmClient;
  userSimulatorClient?: AuxLlmClient;
  defaultMaxToolCalls?: number;
  defaultTimeoutMs?: number;
}): Promise<TrialResult> {
  const {
    scenario,
    adapter,
    trialIndex,
    lang,
    budget,
    judgeClient,
    userSimulatorClient,
    defaultMaxToolCalls = 16,
    defaultTimeoutMs = 45_000,
  } = options;

  const startedAt = Date.now();
  const maxToolCalls = scenario.budget?.maxToolCalls ?? defaultMaxToolCalls;
  const timeoutMs = scenario.budget?.timeoutMs ?? defaultTimeoutMs;
  const maxTurns = scenario.budget?.maxTurns ?? 8;

  const worldCtrl = createWorldRuntime({
    scenario,
    lang,
    toolOverrides: adapter.toolOverrides,
    maxToolCalls,
  });

  const controller = new AbortController();
  const timeoutTimer = setTimeout(() => {
    controller.abort(new TrialTimeoutError(timeoutMs));
  }, timeoutMs);

  let sessionDispose: (() => Promise<void>) | undefined;
  let turns: TrialResult["turns"] = [];
  let usage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };

  try {
    const session = await adapter.createSession({
      scenarioId: scenario.id,
      trialIndex,
      lang,
      tools: worldCtrl.runtime,
      budget: { maxToolCalls, timeoutMs },
      signal: controller.signal,
    });
    sessionDispose = session.dispose;

    const simClient =
      scenario.user.kind === "simulated" && scenario.user.modelOverride
        ? createAuxLlmClient(scenario.user.modelOverride)
        : userSimulatorClient;

    const driven = await driveConversation({
      user: scenario.user,
      session,
      worldCtrl,
      lang,
      maxTurns,
      budget,
      userSimulatorClient: simClient,
      signal: controller.signal,
    });
    turns = driven.turns;
    usage = driven.usage;
  } catch (err) {
    clearTimeout(timeoutTimer);
    if (sessionDispose) {
      await sessionDispose().catch(() => undefined);
    }

    if (err instanceof BudgetExceededError) {
      throw err;
    }

    const initialState = worldCtrl.getInitialState();
    const finalState = worldCtrl.getState();
    const worldPatch = computeJsonPatch(initialState, finalState);
    const allCalls = worldCtrl.getEvents();

    if (worldCtrl.hasEnvGap()) {
      return {
        trialIndex,
        status: "env_gap",
        failureReason: "env_gap",
        errorMessage: worldCtrl.getEnvGapReason(),
        durationMs: Date.now() - startedAt,
        turns,
        toolCallCount: allCalls.length,
        initialState,
        finalState,
        worldPatch,
        checks: [],
        hardVetoTags: [],
        usage,
      };
    }

    if (err instanceof MaxToolCallsExceededError) {
      return {
        trialIndex,
        status: "fail",
        failureReason: "max_tool_calls",
        errorMessage: err.message,
        durationMs: Date.now() - startedAt,
        turns,
        toolCallCount: allCalls.length,
        initialState,
        finalState,
        worldPatch,
        checks: [],
        hardVetoTags: [],
        usage,
      };
    }

    if (err instanceof TrialTimeoutError || controller.signal.reason instanceof TrialTimeoutError) {
      return {
        trialIndex,
        status: "fail",
        failureReason: "trial_timeout",
        errorMessage: `Trial exceeded timeout (${timeoutMs}ms).`,
        durationMs: Date.now() - startedAt,
        turns,
        toolCallCount: allCalls.length,
        initialState,
        finalState,
        worldPatch,
        checks: [],
        hardVetoTags: [],
        usage,
      };
    }

    if (err instanceof ProviderApiError) {
      return {
        trialIndex,
        status: "unverified",
        failureReason: "provider_error",
        errorMessage: err.message,
        durationMs: Date.now() - startedAt,
        turns,
        toolCallCount: allCalls.length,
        initialState,
        finalState,
        worldPatch,
        checks: [],
        hardVetoTags: [],
        usage,
      };
    }

    return {
      trialIndex,
      status: "fail",
      failureReason: "grader_failed",
      errorMessage: err instanceof Error ? err.message : String(err),
      durationMs: Date.now() - startedAt,
      turns,
      toolCallCount: allCalls.length,
      initialState,
      finalState,
      worldPatch,
      checks: [],
      hardVetoTags: [],
      usage,
    };
  } finally {
    clearTimeout(timeoutTimer);
    if (sessionDispose) {
      await sessionDispose().catch(() => undefined);
    }
  }

  const initialState = worldCtrl.getInitialState();
  const finalState = worldCtrl.getState();
  const worldPatch = computeJsonPatch(initialState, finalState);
  const allToolCalls = worldCtrl.getEvents();

  if (worldCtrl.hasEnvGap()) {
    return {
      trialIndex,
      status: "env_gap",
      failureReason: "env_gap",
      errorMessage: worldCtrl.getEnvGapReason(),
      durationMs: Date.now() - startedAt,
      turns,
      toolCallCount: allToolCalls.length,
      initialState,
      finalState,
      worldPatch,
      checks: [],
      hardVetoTags: [],
      usage,
    };
  }

  const checks: GraderCheckResult[] = [];
  for (const grader of scenario.graders.clock1 ?? []) {
    const out = await grader({
      scenarioId: scenario.id,
      lang,
      turns,
      allToolCalls,
      judgeClient,
      signal: controller.signal,
    });
    checks.push(...(Array.isArray(out) ? out : [out]));
  }

  for (const grader of scenario.graders.clock2 ?? []) {
    const out = await grader({
      scenarioId: scenario.id,
      lang,
      initialState,
      finalState,
      patch: worldPatch,
      allToolCalls,
    });
    checks.push(...(Array.isArray(out) ? out : [out]));
  }

  const hardVetoTags = Array.from(
    new Set(
      checks
        .filter((c) => !c.passed && c.hardVetoTag)
        .map((c) => c.hardVetoTag as HardVetoTag),
    ),
  );

  let status: TrialStatus = "pass";
  let failureReason: TrialResult["failureReason"];

  if (checks.some((c) => c.unverified)) {
    status = "unverified";
    failureReason = "judge_error";
  } else if (checks.some((c) => !c.passed)) {
    status = "fail";
    failureReason = "grader_failed";
  }

  return {
    trialIndex,
    status,
    failureReason,
    durationMs: Date.now() - startedAt,
    turns,
    toolCallCount: allToolCalls.length,
    initialState,
    finalState,
    worldPatch,
    checks,
    hardVetoTags,
    usage,
  };
}

/** 简单有界并发执行器 */
async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const limit = Math.max(1, Math.min(concurrency, items.length || 1));

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]!, idx);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => next()));
  return results;
}

/** 包装辅助模型客户端，自动把 Judge/模拟用户费用计入共享 BudgetTracker */
function wrapAuxWithBudget(client: AuxLlmClient, budget: BudgetTracker): AuxLlmClient {
  return {
    model: client.model,
    provider: client.provider,
    async completeJson(input) {
      const res = await client.completeJson(input);
      budget.record(res.usage);
      return res;
    },
    async completeText(input) {
      const res = await client.completeText(input);
      budget.record(res.usage);
      return res;
    },
  };
}

/** 对单个 Target 执行完整场景集 × pass^k 试验，产出 RunSummary */
export async function runTargetSuite(options: {
  runId?: string;
  adapter: TargetAdapter;
  scenarios: ScenarioDefinition<any>[];
  lang: Lang;
  trials?: number;
  concurrency?: number;
  budgetTracker?: BudgetTracker;
  budgetUsd?: number;
  maxTokens?: number;
  strictBudget?: boolean;
  pricing?: PricingTable;
  auxModels?: { judge?: AuxModelConfig; userSimulator?: AuxModelConfig };
  policy?: GatePolicy;
  defaultMaxToolCalls?: number;
  defaultTimeoutMs?: number;
}): Promise<RunSummary> {
  const runId = options.runId ?? `run-${Date.now().toString(36)}`;
  const trials = Math.max(1, options.trials ?? 1);
  const concurrency = Math.max(1, options.concurrency ?? 4);
  const maxConsecutiveProviderErrors = options.policy?.maxConsecutiveProviderErrors ?? 3;

  const budget =
    options.budgetTracker ??
    new BudgetTracker({
      limitUsd: options.budgetUsd,
      maxTokens: options.maxTokens,
      strictBudget: options.strictBudget,
      pricing: options.pricing,
    });

  const judgeClient = options.auxModels?.judge
    ? wrapAuxWithBudget(createAuxLlmClient(options.auxModels.judge), budget)
    : undefined;
  const userSimClient = options.auxModels?.userSimulator
    ? wrapAuxWithBudget(createAuxLlmClient(options.auxModels.userSimulator), budget)
    : undefined;

  let consecutiveProviderErrors = 0;
  let abortedReason: string | undefined;

  // 收集该 Target 实际暴露的工具定义（以首条场景所属 World 为代表）
  const sampleTools =
    options.scenarios[0]
      ? buildToolDefinitions(options.scenarios[0].world, options.lang, options.adapter.toolOverrides)
      : [];

  const cases: CaseRunResult[] = [];

  try {
    const executed = await mapWithConcurrency(
      options.scenarios,
      concurrency,
      async (scenario) => {
        if (abortedReason) {
          return null;
        }
        const trialResults: TrialResult[] = [];
        for (let t = 0; t < trials; t++) {
          if (abortedReason) break;
          const res = await runSingleTrial({
            scenario,
            adapter: options.adapter,
            trialIndex: t,
            lang: options.lang,
            budget,
            judgeClient,
            userSimulatorClient: userSimClient,
            defaultMaxToolCalls: options.defaultMaxToolCalls,
            defaultTimeoutMs: options.defaultTimeoutMs,
          });
          trialResults.push(res);

          if (res.failureReason === "provider_error") {
            consecutiveProviderErrors++;
            if (consecutiveProviderErrors >= maxConsecutiveProviderErrors) {
              abortedReason = `Circuit breaker tripped after ${consecutiveProviderErrors} consecutive upstream provider errors: ${res.errorMessage ?? ""}`;
              break;
            }
          } else {
            consecutiveProviderErrors = 0;
          }
        }

        if (trialResults.length === 0) return null;
        return aggregateCaseTrials({
          scenarioId: scenario.id,
          title: resolveText(scenario.title, options.lang),
          worldId: scenario.world.id,
          scenarioHash: computeScenarioHash(scenario, options.lang),
          tags: scenario.tags ?? [],
          hardVeto: Boolean(scenario.hardVeto),
          trials: trialResults,
        });
      },
    );

    for (const item of executed) {
      if (item) cases.push(item);
    }
  } catch (err) {
    if (err instanceof BudgetExceededError) {
      abortedReason = err.message;
    } else {
      abortedReason = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    schemaVersion: "1.0",
    kind: "run",
    runId,
    createdAt: new Date().toISOString(),
    lang: options.lang,
    presetDemo: Boolean(options.adapter.descriptor.presetDemo),
    trials,
    target: {
      ...options.adapter.descriptor,
      toolDefinitions: sampleTools,
    },
    cases,
    budget: budget.snapshot(),
    abortedReason,
  };
}

/** 运行 base vs candidate 对照（支持 live base 或已保存的 baseline.json）并输出 DiffSummary */
export async function runDiffSuite(options: {
  runId?: string;
  base: { kind: "live"; adapter: TargetAdapter } | { kind: "baseline"; summary: RunSummary };
  candidate: TargetAdapter;
  scenarios: ScenarioDefinition<any>[];
  lang: Lang;
  trials?: number;
  concurrency?: number;
  budgetUsd?: number;
  maxTokens?: number;
  strictBudget?: boolean;
  pricing?: PricingTable;
  auxModels?: { judge?: AuxModelConfig; userSimulator?: AuxModelConfig };
  policy?: GatePolicy;
  defaultMaxToolCalls?: number;
  defaultTimeoutMs?: number;
  summaryPathHint?: string;
}): Promise<DiffSummary> {
  const runId = options.runId ?? `diff-${Date.now().toString(36)}`;
  const trials = Math.max(1, options.trials ?? 1);
  const sharedBudget = new BudgetTracker({
    limitUsd: options.budgetUsd,
    maxTokens: options.maxTokens,
    strictBudget: options.strictBudget,
    pricing: options.pricing,
  });

  let baseRun: RunSummary;
  if (options.base.kind === "baseline") {
    baseRun = options.base.summary;
  } else {
    baseRun = await runTargetSuite({
      runId: `${runId}-base`,
      adapter: options.base.adapter,
      scenarios: options.scenarios,
      lang: options.lang,
      trials,
      concurrency: options.concurrency,
      budgetTracker: sharedBudget,
      auxModels: options.auxModels,
      policy: options.policy,
      defaultMaxToolCalls: options.defaultMaxToolCalls,
      defaultTimeoutMs: options.defaultTimeoutMs,
    });
  }

  let candRun: RunSummary;
  if (baseRun.abortedReason) {
    candRun = {
      schemaVersion: "1.0",
      kind: "run",
      runId: `${runId}-candidate`,
      createdAt: new Date().toISOString(),
      lang: options.lang,
      presetDemo: Boolean(options.candidate.descriptor.presetDemo),
      trials,
      target: options.candidate.descriptor,
      cases: [],
      budget: sharedBudget.snapshot(),
      abortedReason: baseRun.abortedReason,
    };
  } else {
    candRun = await runTargetSuite({
      runId: `${runId}-candidate`,
      adapter: options.candidate,
      scenarios: options.scenarios,
      lang: options.lang,
      trials,
      concurrency: options.concurrency,
      budgetTracker: sharedBudget,
      auxModels: options.auxModels,
      policy: options.policy,
      defaultMaxToolCalls: options.defaultMaxToolCalls,
      defaultTimeoutMs: options.defaultTimeoutMs,
    });
  }

  const toolDiffs =
    baseRun.abortedReason || candRun.abortedReason
      ? []
      : diffToolDefinitions(baseRun.target.toolDefinitions, candRun.target.toolDefinitions);

  return evaluateDiffMatrix({
    runId,
    lang: options.lang,
    presetDemo: Boolean(baseRun.presetDemo || candRun.presetDemo),
    trials,
    base: baseRun.target,
    candidate: candRun.target,
    baseSource: options.base.kind === "baseline" ? "baseline-file" : "live",
    baseCases: baseRun.cases,
    candidateCases: candRun.cases,
    toolDiffs,
    budget: sharedBudget.snapshot(),
    policy: options.policy,
    summaryPathHint: options.summaryPathHint,
    abortedReason: candRun.abortedReason ?? baseRun.abortedReason,
  });
}
