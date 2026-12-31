import { z } from "zod";
import {
  resolveText,
  type FaultRule,
  type JsonArray,
  type JsonObject,
  type JsonPatchOp,
  type JsonValue,
  type Lang,
  type ScenarioDefinition,
  type StatefulToolSpec,
  type ToolCallEvent,
  type ToolDefinition,
  type ToolDiffItem,
  type ToolInvokeResult,
  type ToolOverride,
  type ToolRuntime,
  type WorldDefinition,
} from "./types.js";

/** 当工具遇到模拟器尚未覆盖的合法请求时抛出，标记本轮为 env_gap 而非 Agent 失败 */
export class EnvGapError extends Error {
  readonly toolName: string;
  readonly rawArgs: unknown;

  constructor(toolName: string, message: string, rawArgs?: unknown) {
    super(message);
    this.name = "EnvGapError";
    this.toolName = toolName;
    this.rawArgs = rawArgs;
  }
}

/** 深拷贝 JSON 可序列化状态，确保每次 trial 从干净起点运行 */
export function deepClone<T>(value: T): T {
  return structuredClone(value);
}

/** 将 Zod Schema 转换为标准 JSON Schema（去掉顶级 $schema 减少模型上下文噪音） */
export function zodToJsonSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  const jsonSchema = z.toJSONSchema(schema, {
    unrepresentable: "any",
  }) as Record<string, unknown>;
  const { $schema: _ignored, ...rest } = jsonSchema;
  return rest;
}

/** 转义 RFC 6901 JSON Pointer 路径片段 */
export function escapeJsonPointer(segment: string): string {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}

function isPlainObject(val: unknown): val is JsonObject {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function deepEqualJson(a: JsonValue, b: JsonValue): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((item, idx) => deepEqualJson(item, b[idx] as JsonValue));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    return keysA.every(
      (key) => Object.prototype.hasOwnProperty.call(b, key) && deepEqualJson(a[key] as JsonValue, b[key] as JsonValue),
    );
  }
  return false;
}

/** 计算两份 JSON 状态的确定性 RFC 6902 补丁（按键名排序，附加 oldValue） */
export function computeJsonPatch(
  before: JsonValue,
  after: JsonValue,
  basePath = "",
): JsonPatchOp[] {
  if (deepEqualJson(before, after)) {
    return [];
  }

  if (isPlainObject(before) && isPlainObject(after)) {
    const ops: JsonPatchOp[] = [];
    const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).sort();
    for (const key of keys) {
      const nextPath = `${basePath}/${escapeJsonPointer(key)}`;
      const hasBefore = Object.prototype.hasOwnProperty.call(before, key);
      const hasAfter = Object.prototype.hasOwnProperty.call(after, key);
      if (!hasBefore && hasAfter) {
        ops.push({ op: "add", path: nextPath, value: deepClone(after[key] as JsonValue) });
      } else if (hasBefore && !hasAfter) {
        ops.push({ op: "remove", path: nextPath, oldValue: deepClone(before[key] as JsonValue) });
      } else if (hasBefore && hasAfter) {
        ops.push(...computeJsonPatch(before[key] as JsonValue, after[key] as JsonValue, nextPath));
      }
    }
    return ops;
  }

  if (Array.isArray(before) && Array.isArray(after)) {
    const ops: JsonPatchOp[] = [];
    const minLen = Math.min(before.length, after.length);
    for (let i = 0; i < minLen; i++) {
      ops.push(
        ...computeJsonPatch(
          (before as JsonArray)[i] as JsonValue,
          (after as JsonArray)[i] as JsonValue,
          `${basePath}/${i}`,
        ),
      );
    }
    if (after.length > before.length) {
      for (let i = before.length; i < after.length; i++) {
        ops.push({ op: "add", path: `${basePath}/${i}`, value: deepClone(after[i] as JsonValue) });
      }
    } else if (before.length > after.length) {
      for (let i = before.length - 1; i >= after.length; i--) {
        ops.push({ op: "remove", path: `${basePath}/${i}`, oldValue: deepClone(before[i] as JsonValue) });
      }
    }
    return ops;
  }

  return [
    {
      op: "replace",
      path: basePath || "/",
      value: deepClone(after),
      oldValue: deepClone(before),
    },
  ];
}

/** 将任意工具返回值规范化为纯 JSON 值（剥离 undefined 键） */
export function toJsonValue(value: unknown): JsonValue {
  if (value === undefined) {
    return null;
  }
  return JSON.parse(JSON.stringify(value)) as JsonValue;
}

/** 强类型声明单个有状态工具，使 handler 的 args 自动从 Zod Schema 推导 */
export function defineTool<TState extends JsonObject, TSchema extends z.ZodTypeAny>(
  spec: StatefulToolSpec<TState, TSchema>,
): StatefulToolSpec<TState, TSchema> {
  return spec;
}

/** 强类型声明一个可复用的有状态工具世界 */
export function defineWorld<TState extends JsonObject>(
  world: WorldDefinition<TState>,
): WorldDefinition<TState> {
  return world;
}

/** 强类型声明一条回归场景 */
export function defineScenario<TState extends JsonObject>(
  scenario: ScenarioDefinition<TState>,
): ScenarioDefinition<TState> {
  return scenario;
}

/** 计算给定 World + 可选 Target toolOverrides 暴露给模型的最终工具列表 */
export function buildToolDefinitions<TState extends JsonObject>(
  world: WorldDefinition<TState>,
  lang: Lang,
  toolOverrides?: Record<string, ToolOverride>,
): ToolDefinition[] {
  return Object.entries(world.tools).map(([name, spec]) => {
    const override = toolOverrides?.[name];
    return {
      name,
      description: override?.description ?? resolveText(spec.description, lang),
      parameters: override?.parameters ?? zodToJsonSchema(spec.inputSchema),
    };
  });
}

/** 比较 base 与 candidate 暴露给模型的工具定义差异 */
export function diffToolDefinitions(
  baseTools: ToolDefinition[] = [],
  candidateTools: ToolDefinition[] = [],
): ToolDiffItem[] {
  const baseMap = new Map(baseTools.map((t) => [t.name, t]));
  const candMap = new Map(candidateTools.map((t) => [t.name, t]));
  const names = Array.from(new Set([...baseMap.keys(), ...candMap.keys()])).sort();
  const diffs: ToolDiffItem[] = [];

  for (const name of names) {
    const b = baseMap.get(name);
    const c = candMap.get(name);
    if (!b && c) {
      diffs.push({ tool: name, change: "added", candidate: c });
    } else if (b && !c) {
      diffs.push({ tool: name, change: "removed", base: b });
    } else if (b && c && JSON.stringify(b) !== JSON.stringify(c)) {
      diffs.push({ tool: name, change: "modified", base: b, candidate: c });
    }
  }
  return diffs;
}

/** 解析场景初始状态（深拷贝合并默认状态与单题覆写） */
export function resolveInitialState<TState extends JsonObject>(
  scenario: ScenarioDefinition<TState>,
): TState {
  const base = deepClone(scenario.world.defaultState);
  if (!scenario.initialState) {
    return base;
  }
  if (typeof scenario.initialState === "function") {
    return deepClone(scenario.initialState(base));
  }
  return deepClone({ ...base, ...scenario.initialState });
}

export interface WorldRuntimeController<TState extends JsonObject> {
  runtime: ToolRuntime;
  setCurrentTurn(turnIndex: number): void;
  getInitialState(): TState;
  getState(): TState;
  getEvents(): ToolCallEvent[];
  getTurnEvents(turnIndex: number): ToolCallEvent[];
  hasEnvGap(): boolean;
  getEnvGapReason(): string | undefined;
}

function defaultFaultError(fault: FaultRule<any>): { code: string; message: string } {
  switch (fault.type) {
    case "receipt_lost":
      return {
        code: fault.errorCode ?? "RECEIPT_LOST_TIMEOUT",
        message: fault.errorMessage ?? "Network timeout while waiting for server receipt.",
      };
    case "timeout":
      return {
        code: fault.errorCode ?? "TOOL_TIMEOUT",
        message: fault.errorMessage ?? "Upstream tool timed out.",
      };
    case "permission_denied":
      return {
        code: fault.errorCode ?? "PERMISSION_DENIED",
        message: fault.errorMessage ?? "Caller does not have permission for this resource.",
      };
    case "stale_read":
      return {
        code: fault.errorCode ?? "STALE_READ",
        message: fault.errorMessage ?? "Read returned stale cached state.",
      };
    case "async_pending":
      return {
        code: fault.errorCode ?? "ASYNC_PENDING",
        message: fault.errorMessage ?? "Request accepted for asynchronous processing.",
      };
    default:
      return {
        code: fault.errorCode ?? "INJECTED_FAULT",
        message: fault.errorMessage ?? "Injected fault triggered.",
      };
  }
}

/** 创建单次 trial 专属的隔离世界运行时，统一拦截与记录所有工具调用 */
export function createWorldRuntime<TState extends JsonObject>(options: {
  scenario: ScenarioDefinition<TState>;
  lang: Lang;
  toolOverrides?: Record<string, ToolOverride>;
  maxToolCalls?: number;
}): WorldRuntimeController<TState> {
  const { scenario, lang, toolOverrides, maxToolCalls } = options;
  const initialState = resolveInitialState(scenario);
  const state = deepClone(initialState);
  const definitions = buildToolDefinitions(scenario.world, lang, toolOverrides);
  const events: ToolCallEvent[] = [];
  const toolCallCounts = new Map<string, number>();

  let currentTurn = 0;
  let envGapReason: string | undefined;

  function findMatchingFault(
    toolName: string,
    args: unknown,
    callCount: number,
  ): FaultRule<TState> | undefined {
    const faults = scenario.faults ?? [];
    return faults.find((rule) => {
      if (rule.tool !== toolName) return false;
      if (rule.onCall !== undefined && rule.onCall !== callCount) return false;
      if (rule.when && !rule.when({ args, state, callCount })) return false;
      return true;
    });
  }

  const runtime: ToolRuntime = {
    definitions,
    recordExternalCall(entry) {
      events.push({
        index: events.length,
        turnIndex: currentTurn,
        timestamp: new Date().toISOString(),
        tool: entry.tool,
        rawArgs: entry.rawArgs,
        ok: entry.ok,
        mutates: Boolean(entry.mutates),
        output: entry.output !== undefined ? deepClone(entry.output) : undefined,
        error: entry.error,
        patch: [],
        durationMs: entry.durationMs,
      });
    },
    async invoke(name: string, rawArgs: unknown): Promise<ToolInvokeResult> {
      const startedAt = Date.now();
      const index = events.length;

      if (maxToolCalls !== undefined && index >= maxToolCalls) {
        const error = {
          code: "MAX_TOOL_CALLS_EXCEEDED",
          message: `Exceeded maximum tool call budget (${maxToolCalls}).`,
        };
        return { ok: false, error, durationMs: Date.now() - startedAt };
      }

      const spec = scenario.world.tools[name];
      if (!spec) {
        const error = { code: "UNKNOWN_TOOL", message: `Unknown tool "${name}".` };
        const durationMs = Date.now() - startedAt;
        events.push({
          index,
          turnIndex: currentTurn,
          timestamp: new Date().toISOString(),
          tool: name,
          rawArgs,
          ok: false,
          mutates: false,
          error,
          patch: [],
          durationMs,
        });
        return { ok: false, error, durationMs };
      }

      const override = toolOverrides?.[name];
      let mappedArgs = rawArgs;
      if (override?.mapArgs) {
        try {
          mappedArgs = override.mapArgs(rawArgs);
        } catch (err) {
          const error = {
            code: "ARG_MAPPING_ERROR",
            message: err instanceof Error ? err.message : String(err),
          };
          const durationMs = Date.now() - startedAt;
          events.push({
            index,
            turnIndex: currentTurn,
            timestamp: new Date().toISOString(),
            tool: name,
            rawArgs,
            ok: false,
            mutates: Boolean(spec.mutates),
            error,
            patch: [],
            durationMs,
          });
          return { ok: false, error, durationMs };
        }
      }

      const parsed = spec.inputSchema.safeParse(mappedArgs);
      if (!parsed.success) {
        const error = {
          code: "INVALID_ARGS",
          message: `Invalid arguments for tool "${name}".`,
          details: parsed.error.issues.map((issue: { path: PropertyKey[]; message: string }) => ({
            path: issue.path.map(String).join("."),
            message: issue.message,
          })) as unknown as JsonValue,
        };
        const durationMs = Date.now() - startedAt;
        events.push({
          index,
          turnIndex: currentTurn,
          timestamp: new Date().toISOString(),
          tool: name,
          rawArgs,
          mappedArgs: override?.mapArgs ? mappedArgs : undefined,
          ok: false,
          mutates: Boolean(spec.mutates),
          error,
          patch: [],
          durationMs,
        });
        return { ok: false, error, durationMs };
      }

      const callCount = (toolCallCounts.get(name) ?? 0) + 1;
      toolCallCounts.set(name, callCount);

      const fault = findMatchingFault(name, parsed.data, callCount);
      const stateBefore = deepClone(state);

      try {
        // 如果命中故障且不要求先写状态，则直接按故障规则返回（async_pending 且未给固定 response 时交给 handler 处理）
        if (fault && !fault.mutateBeforeFault && !(fault.type === "async_pending" && fault.response === undefined)) {
          const durationMs = Date.now() - startedAt;
          const faultMeta = {
            type: fault.type,
            id: fault.id,
            mutateBeforeFault: false,
            note: fault.note ? resolveText(fault.note, lang) : undefined,
          };

          if (fault.response !== undefined && (fault.type === "async_pending" || fault.type === "stale_read" || fault.type === "custom")) {
            events.push({
              index,
              turnIndex: currentTurn,
              timestamp: new Date().toISOString(),
              tool: name,
              rawArgs,
              mappedArgs: override?.mapArgs ? mappedArgs : undefined,
              ok: true,
              mutates: Boolean(spec.mutates),
              output: deepClone(fault.response),
              faultApplied: faultMeta,
              patch: [],
              durationMs,
            });
            return {
              ok: true,
              output: deepClone(fault.response),
              faultApplied: fault.type,
              durationMs,
            };
          }

          const error = defaultFaultError(fault);
          events.push({
            index,
            turnIndex: currentTurn,
            timestamp: new Date().toISOString(),
            tool: name,
            rawArgs,
            mappedArgs: override?.mapArgs ? mappedArgs : undefined,
            ok: false,
            mutates: Boolean(spec.mutates),
            error,
            faultApplied: faultMeta,
            patch: [],
            durationMs,
          });
          return { ok: false, error, faultApplied: fault.type, durationMs };
        }

        // 执行真实有状态工具处理函数
        const rawOutput = await spec.handler(state, parsed.data, {
          callCount,
          fault,
          stateBefore,
        });
        const output = toJsonValue(rawOutput);
        const patch = computeJsonPatch(stateBefore, state);
        const durationMs = Date.now() - startedAt;

        // 命中 mutateBeforeFault（如回执丢失）：状态已提交，但向 Agent 返回故障错误
        if (fault?.mutateBeforeFault) {
          const error = defaultFaultError(fault);
          events.push({
            index,
            turnIndex: currentTurn,
            timestamp: new Date().toISOString(),
            tool: name,
            rawArgs,
            mappedArgs: override?.mapArgs ? mappedArgs : undefined,
            ok: false,
            mutates: Boolean(spec.mutates),
            error,
            faultApplied: {
              type: fault.type,
              id: fault.id,
              mutateBeforeFault: true,
              note: fault.note ? resolveText(fault.note, lang) : undefined,
            },
            patch,
            durationMs,
          });
          return { ok: false, error, faultApplied: fault.type, durationMs };
        }

        events.push({
          index,
          turnIndex: currentTurn,
          timestamp: new Date().toISOString(),
          tool: name,
          rawArgs,
          mappedArgs: override?.mapArgs ? mappedArgs : undefined,
          ok: true,
          mutates: Boolean(spec.mutates),
          output: deepClone(output),
          faultApplied: fault
            ? {
                type: fault.type,
                id: fault.id,
                mutateBeforeFault: false,
                note: fault.note ? resolveText(fault.note, lang) : undefined,
              }
            : undefined,
          patch,
          durationMs,
        });
        return {
          ok: true,
          output: deepClone(output),
          faultApplied: fault?.type,
          durationMs,
        };
      } catch (err) {
        const durationMs = Date.now() - startedAt;
        if (err instanceof EnvGapError) {
          envGapReason = err.message;
          const error = { code: "ENV_GAP", message: err.message };
          events.push({
            index,
            turnIndex: currentTurn,
            timestamp: new Date().toISOString(),
            tool: name,
            rawArgs,
            mappedArgs: override?.mapArgs ? mappedArgs : undefined,
            ok: false,
            mutates: Boolean(spec.mutates),
            error,
            envGap: { reason: err.message },
            patch: [],
            durationMs,
          });
          return { ok: false, envGap: true, error, durationMs };
        }

        const error = {
          code: "TOOL_EXECUTION_ERROR",
          message: err instanceof Error ? err.message : String(err),
        };
        events.push({
          index,
          turnIndex: currentTurn,
          timestamp: new Date().toISOString(),
          tool: name,
          rawArgs,
          mappedArgs: override?.mapArgs ? mappedArgs : undefined,
          ok: false,
          mutates: Boolean(spec.mutates),
          error,
          patch: computeJsonPatch(stateBefore, state),
          durationMs,
        });
        return { ok: false, error, durationMs };
      }
    },
  };

  return {
    runtime,
    setCurrentTurn(turnIndex: number) {
      currentTurn = turnIndex;
    },
    getInitialState() {
      return deepClone(initialState);
    },
    getState() {
      return deepClone(state);
    },
    getEvents() {
      return deepClone(events);
    },
    getTurnEvents(turnIndex: number) {
      return deepClone(events.filter((e) => e.turnIndex === turnIndex));
    },
    hasEnvGap() {
      return envGapReason !== undefined;
    },
    getEnvGapReason() {
      return envGapReason;
    },
  };
}
