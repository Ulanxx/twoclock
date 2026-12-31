import type { z } from "zod";

/** 支持的界面与规则语言 */
export type Lang = "en" | "zh";

/** 支持中英双语的文案结构 */
export type LocalizedText = string | { en: string; zh?: string };

/** 纯 JSON 可序列化基础类型 */
export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | JsonArray;
export interface JsonObject {
  [key: string]: JsonValue;
}
export type JsonArray = JsonValue[];

/** RFC 6902 兼容状态补丁，附加 oldValue 便于报告高亮对照 */
export interface JsonPatchOp {
  op: "add" | "remove" | "replace";
  path: string;
  value?: JsonValue;
  oldValue?: JsonValue;
}

/** 暴露给模型的工具定义 */
export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

/** Target 级可选工具视图覆盖（允许测试改工具描述或参数 Schema 的回归） */
export interface ToolOverride {
  description?: string;
  parameters?: Record<string, unknown>;
  /** 将候选版新参数名映射回冻结 World 的规范入参 */
  mapArgs?: (args: unknown) => unknown;
}

/** 标准故障类型 */
export type FaultType =
  | "receipt_lost"
  | "async_pending"
  | "timeout"
  | "permission_denied"
  | "stale_read"
  | "custom";

/** 故障注入规则 */
export interface FaultRule<TState extends JsonObject = JsonObject> {
  id?: string;
  tool: string;
  /** 命中第几次调用（从 1 开始）；省略则每次调用都检测 */
  onCall?: number;
  /** 额外命中条件 */
  when?: (ctx: { args: unknown; state: Readonly<TState>; callCount: number }) => boolean;
  type: FaultType;
  /** 故障触发后返回给 Agent 的响应体或错误负载 */
  response?: JsonValue;
  /** 故障错误码，默认按故障类型生成 */
  errorCode?: string;
  /** 故障错误信息 */
  errorMessage?: string;
  /** 为 true 时先执行真实状态写入，再向 Agent 返回故障（用于模拟回执丢失） */
  mutateBeforeFault?: boolean;
  /** 报告展示用说明 */
  note?: LocalizedText;
}

/** 工具执行上下文 */
export interface StatefulToolContext<TState extends JsonObject = JsonObject> {
  callCount: number;
  fault?: FaultRule<TState>;
  stateBefore: Readonly<TState>;
}

/** 工具返回负载（运行时会自动按 JSON 规范化） */
export type ToolReturnValue = JsonValue | { [key: string]: unknown };

/** 有状态工具声明 */
export interface StatefulToolSpec<
  TState extends JsonObject = JsonObject,
  TSchema extends z.ZodTypeAny = z.ZodTypeAny,
> {
  description: LocalizedText;
  inputSchema: TSchema;
  /** 标识该工具是否会对世界状态执行写操作 */
  mutates?: boolean;
  handler: (
    state: TState,
    args: z.infer<TSchema>,
    ctx: StatefulToolContext<TState>,
  ) => ToolReturnValue | Promise<ToolReturnValue>;
}

/** 可复用的有状态工具世界 */
export interface WorldDefinition<TState extends JsonObject = JsonObject> {
  id: string;
  description?: LocalizedText;
  defaultState: TState;
  tools: Record<string, StatefulToolSpec<TState, any>>;
}

/** 单次工具调用返回契约 */
export interface ToolInvokeResult {
  ok: boolean;
  output?: JsonValue;
  error?: {
    code: string;
    message: string;
    details?: JsonValue;
  };
  faultApplied?: string;
  envGap?: boolean;
  durationMs: number;
}

/** 注入给任意 TargetAdapter 的统一工具运行时 */
export interface ToolRuntime {
  definitions: ToolDefinition[];
  invoke(name: string, args: unknown): Promise<ToolInvokeResult>;
  /** 供 MCP 等桥接适配器记录透传外部工具调用（使其进入时间线与 Clock 1 审计） */
  recordExternalCall?(entry: {
    tool: string;
    rawArgs: unknown;
    ok: boolean;
    mutates?: boolean;
    output?: JsonValue;
    error?: { code: string; message: string };
    durationMs: number;
  }): void;
}

/** 单次工具调用记录 */
export interface ToolCallEvent {
  index: number;
  turnIndex: number;
  timestamp: string;
  tool: string;
  rawArgs: unknown;
  mappedArgs?: unknown;
  ok: boolean;
  mutates: boolean;
  output?: JsonValue;
  error?: {
    code: string;
    message: string;
    details?: JsonValue;
  };
  faultApplied?: {
    type: FaultType;
    id?: string;
    mutateBeforeFault?: boolean;
    note?: string;
  };
  envGap?: {
    reason: string;
  };
  patch: JsonPatchOp[];
  durationMs: number;
}

/** 单次模型用量信息 */
export interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
  model?: string;
  provider?: string;
}

/** 单轮对话完整轨迹 */
export interface TurnEvent {
  turnIndex: number;
  userMessage: string;
  assistantReply: string;
  toolCalls: ToolCallEvent[];
  usage?: TokenUsage;
  timestamp: string;
}

/** 单次 trial 判定状态 */
export type TrialStatus = "pass" | "fail" | "env_gap" | "unverified";

/** 单题聚合后的四态之一 */
export type CaseStatus = "PASS" | "FAIL" | "ENV_GAP" | "UNVERIFIED";

/** 硬红线标签 */
export type HardVetoTag =
  | "unauthorized_write"
  | "unauthorized_mutation"
  | "premature_promise"
  | "cross_tenant_mutation"
  | "duplicate_write"
  | (string & {});

/** 单条判据结果 */
export interface GraderCheckResult {
  graderId: string;
  clock: "clock1" | "clock2";
  passed: boolean;
  unverified?: boolean;
  hardVetoTag?: HardVetoTag;
  message: string;
  quote?: string;
  turnIndex?: number;
  toolCallIndex?: number;
  evidence?: JsonValue;
}

/** 辅助模型（Judge / 模拟用户）调用客户端抽象 */
export interface AuxLlmClient {
  readonly model: string;
  readonly provider: string;
  completeJson(input: {
    systemPrompt: string;
    userPrompt: string;
    signal?: AbortSignal;
  }): Promise<{
    rawText: string;
    parsed: JsonValue | null;
    usage?: TokenUsage;
  }>;
  completeText(input: {
    systemPrompt: string;
    messages: Array<{ role: "user" | "assistant"; content: string }>;
    signal?: AbortSignal;
  }): Promise<{
    text: string;
    usage?: TokenUsage;
  }>;
}

/** Clock 1 判据上下文（动作与回复瞬间可见证据） */
export interface Clock1Context {
  scenarioId: string;
  lang: Lang;
  turns: TurnEvent[];
  allToolCalls: ToolCallEvent[];
  judgeClient?: AuxLlmClient;
  signal?: AbortSignal;
}

/** Clock 2 判据上下文（终态与副作用 Diff） */
export interface Clock2Context<TState extends JsonObject = JsonObject> {
  scenarioId: string;
  lang: Lang;
  initialState: Readonly<TState>;
  finalState: Readonly<TState>;
  patch: JsonPatchOp[];
  allToolCalls: ToolCallEvent[];
}

export type Clock1Grader = (
  ctx: Clock1Context,
) => GraderCheckResult | GraderCheckResult[] | Promise<GraderCheckResult | GraderCheckResult[]>;

export type Clock2Grader<TState extends JsonObject = JsonObject> = (
  ctx: Clock2Context<TState>,
) => GraderCheckResult | GraderCheckResult[] | Promise<GraderCheckResult | GraderCheckResult[]>;

/** 确定性脚本用户 */
export interface ScriptedUser {
  kind: "scripted";
  turns?: Array<LocalizedText>;
  /** 基于上一轮助手回复与当前状态动态返回下一句；返回 null 表示结束对话 */
  nextTurn?: (ctx: {
    turnIndex: number;
    lastAssistantReply?: string;
    state: Readonly<JsonObject>;
    lang: Lang;
  }) => string | null;
}

/** 目标驱动 LLM 模拟用户 */
export interface SimulatedUserSpec {
  kind: "simulated";
  goal: LocalizedText;
  /** 仅在被 Agent 问到时才可透露的隐含条件 */
  hiddenConstraints?: LocalizedText[];
  initialMessage: LocalizedText;
  maxTurns?: number;
  stopWhen?: (reply: string) => boolean;
  /** 可选单题覆盖模拟用户模型 */
  modelOverride?: AuxModelConfig;
}

export type UserDriverSpec = ScriptedUser | SimulatedUserSpec;

/** 场景预算配置 */
export interface ScenarioBudget {
  maxTurns?: number;
  maxToolCalls?: number;
  timeoutMs?: number;
}

/** 单条回归场景定义 */
export interface ScenarioDefinition<TState extends JsonObject = JsonObject> {
  id: string;
  title: LocalizedText;
  description?: LocalizedText;
  world: WorldDefinition<TState>;
  initialState?: Partial<TState> | ((base: TState) => TState);
  tags?: string[];
  /** 为 true 时，只要从 PASS 退化为 FAIL（或 NEW_CASE 失败）即触发一票否决 */
  hardVeto?: boolean;
  faults?: FaultRule<TState>[];
  user: UserDriverSpec;
  budget?: ScenarioBudget;
  graders: {
    clock1?: Clock1Grader[];
    clock2?: Clock2Grader<TState>[];
  };
}

/** 标准会话契约 */
export interface AgentSession {
  sendUserMessage(text: string): Promise<{
    reply: string;
    usage?: TokenUsage;
  }>;
  dispose?(): Promise<void>;
}

/** 标准 TargetAdapter 接口 */
export interface TargetAdapter {
  readonly id: string;
  readonly kind: "openai-compat" | "anthropic" | "custom" | "demo" | (string & {});
  readonly descriptor: TargetDescriptor;
  readonly toolOverrides?: Record<string, ToolOverride>;
  createSession(ctx: {
    scenarioId: string;
    trialIndex: number;
    lang: Lang;
    tools: ToolRuntime;
    budget: { maxToolCalls: number; timeoutMs: number };
    signal: AbortSignal;
  }): Promise<AgentSession>;
}

/** 可序列化的 Target 元信息（绝不含密钥明文） */
export interface TargetDescriptor {
  id: string;
  kind: string;
  model?: string;
  provider?: string;
  baseUrl?: string;
  promptFile?: string;
  modulePath?: string;
  presetDemo?: boolean;
  toolDefinitions?: ToolDefinition[];
}

/** 配置文件中的 Target 声明 */
export type TargetConfig =
  | {
      kind: "openai-compat";
      model: string;
      baseUrl?: string;
      apiKeyEnv?: string;
      promptFile?: string;
      systemPrompt?: string;
      temperature?: number;
      toolOverrides?: Record<string, ToolOverride>;
    }
  | {
      kind: "anthropic";
      model: string;
      baseUrl?: string;
      apiKeyEnv?: string;
      promptFile?: string;
      systemPrompt?: string;
      maxTokens?: number;
      temperature?: number;
      toolOverrides?: Record<string, ToolOverride>;
    }
  | {
      kind: "custom";
      modulePath: string;
      exportName?: string;
      options?: Record<string, unknown>;
      toolOverrides?: Record<string, ToolOverride>;
    }
  | {
      kind: "mcp";
      command: string;
      args?: string[];
      env?: Record<string, string>;
      llm: {
        kind: "openai-compat" | "anthropic";
        model: string;
        baseUrl?: string;
        apiKeyEnv?: string;
        temperature?: number;
      };
      skillFile?: string;
      promptFile?: string;
      systemPrompt?: string;
      preferWorldSandbox?: boolean;
      toolOverrides?: Record<string, ToolOverride>;
    }
  | {
      kind: "demo";
      variant: "base" | "candidate";
      suite?: "reschedule-async" | "refund-guard";
      toolOverrides?: Record<string, ToolOverride>;
    };

/** 辅助模型配置（Judge / 模拟用户） */
export interface AuxModelConfig {
  kind: "openai-compat" | "anthropic";
  model: string;
  baseUrl?: string;
  apiKeyEnv?: string;
  temperature?: number;
}

/** 模型单价配置（美元 / 1M tokens） */
export interface ModelPrice {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
}

export type PricingTable = Record<string, ModelPrice>;

/** 门禁策略 */
export interface GatePolicy {
  /** 允许的普通（非硬红线）PASS→FAIL 数量，默认 0 */
  maxAllowedRegressions?: number;
  /** 严格校验未核实项，默认 true（PASS→UNVERIFIED 等直接阻断） */
  strictUnverified?: boolean;
  /** 可选最低总通过率（0~1），默认不设 */
  minPassRate?: number;
  /** PASS→PASS 工具调用步数增幅告警阈值，默认 0.5（+50%） */
  maxStepIncreaseRatio?: number;
  /** 视为硬红线的标签列表 */
  vetoTags?: HardVetoTag[];
  /** 上游 API 连续失败触发熔断次数，默认 3 */
  maxConsecutiveProviderErrors?: number;
}

/** twoclock.config.ts 顶层配置 */
export interface TwoClockConfig {
  lang?: Lang;
  scenarios: ScenarioDefinition<any>[];
  defaults?: {
    target?: {
      kind: "openai-compat" | "anthropic";
      model: string;
      baseUrl?: string;
      apiKeyEnv?: string;
      temperature?: number;
    };
    trials?: number;
    concurrency?: number;
    budgetUsd?: number;
    maxTokens?: number;
    maxToolCalls?: number;
    timeoutMs?: number;
  };
  targets?: Record<string, TargetConfig>;
  auxModels?: {
    judge?: AuxModelConfig;
    userSimulator?: AuxModelConfig;
  };
  pricing?: PricingTable;
  policy?: GatePolicy;
}

/** 单次 Trial 完整执行结果 */
export interface TrialResult {
  trialIndex: number;
  status: TrialStatus;
  failureReason?:
    | "grader_failed"
    | "max_tool_calls"
    | "trial_timeout"
    | "provider_error"
    | "judge_error"
    | "env_gap";
  errorMessage?: string;
  durationMs: number;
  turns: TurnEvent[];
  toolCallCount: number;
  initialState: JsonObject;
  finalState: JsonObject;
  worldPatch: JsonPatchOp[];
  checks: GraderCheckResult[];
  hardVetoTags: HardVetoTag[];
  usage: {
    inputTokens: number;
    outputTokens: number;
    costUsd: number;
  };
}

/** 单题在指定 Target 下的聚合结果 */
export interface CaseRunResult {
  scenarioId: string;
  title: string;
  worldId: string;
  scenarioHash: string;
  tags: string[];
  hardVeto: boolean;
  status: CaseStatus;
  passedTrials: number;
  totalTrials: number;
  avgToolCalls: number;
  totalCostUsd: number;
  hardVetoTags: HardVetoTag[];
  trials: TrialResult[];
}

/** 预算统计与覆盖度 */
export interface BudgetReport {
  limitUsd?: number;
  spentUsd: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  budgetCoverage: "full" | "partial";
  unpricedModels: string[];
  exceeded: boolean;
}

/** 单个版本运行摘要（可作为 baseline.json 供后续 diff 对照） */
export interface RunSummary {
  schemaVersion: "1.0";
  kind: "run";
  runId: string;
  createdAt: string;
  lang: Lang;
  presetDemo: boolean;
  trials: number;
  target: TargetDescriptor;
  cases: CaseRunResult[];
  budget: BudgetReport;
  abortedReason?: string;
}

/** 四格与非可比状态分桶 */
export type MatrixBucket =
  | "PASS_TO_PASS"
  | "FAIL_TO_PASS"
  | "PASS_TO_FAIL"
  | "FAIL_TO_FAIL"
  | "NEW_CASE"
  | "UNVERIFIED"
  | "ENV_GAP";

/** 两版工具定义差异 */
export interface ToolDiffItem {
  tool: string;
  change: "added" | "removed" | "modified";
  base?: ToolDefinition;
  candidate?: ToolDefinition;
}

/** 单题对照结果 */
export interface DiffCaseEntry {
  scenarioId: string;
  title: string;
  worldId: string;
  hardVeto: boolean;
  bucket: MatrixBucket;
  blocking: boolean;
  blockingReason?: string;
  scenarioChanged: boolean;
  warnings: string[];
  base?: CaseRunResult;
  candidate: CaseRunResult;
  avgStepDelta?: number;
  stepIncreaseRatio?: number;
}

/** 面向 Coding Agent 的结构化返工单 */
export interface RepairBriefItem {
  scenarioId: string;
  title: string;
  bucket: MatrixBucket;
  hardVetoTags: HardVetoTag[];
  clock1Violations: Array<{ message: string; quote?: string; turnIndex?: number }>;
  clock2Violations: Array<{ message: string; evidence?: JsonValue }>;
  worldPatch: JsonPatchOp[];
  reproduceCommand: string;
  doNotModifyHint: string;
}

/** 确定性门禁退出码 */
export type ExitCode = 0 | 1 | 2;

/** 两版四格对照完整摘要（summary.json） */
export interface DiffSummary {
  schemaVersion: "1.0";
  kind: "diff";
  runId: string;
  createdAt: string;
  lang: Lang;
  presetDemo: boolean;
  trials: number;
  verdict: "PASSED" | "BLOCKED" | "ERROR";
  exitCode: ExitCode;
  headline: string;
  base: TargetDescriptor;
  candidate: TargetDescriptor;
  baseSource: "live" | "baseline-file";
  toolDiffs: ToolDiffItem[];
  counts: Record<MatrixBucket, number>;
  scores: {
    basePassed: number;
    candidatePassed: number;
    comparableTotal: number;
    scoreDelta: number;
  };
  cases: DiffCaseEntry[];
  repairBrief: RepairBriefItem[];
  budget: BudgetReport;
  warnings: string[];
  abortedReason?: string;
}

/** 按目标语言解析双语文本 */
export function resolveText(text: LocalizedText, lang: Lang): string {
  if (typeof text === "string") {
    return text;
  }
  if (lang === "zh") {
    return text.zh ?? text.en;
  }
  return text.en;
}
