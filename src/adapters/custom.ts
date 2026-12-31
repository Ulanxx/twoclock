import path from "node:path";
import { createJiti } from "jiti";
import type {
  AgentSession,
  Lang,
  TargetAdapter,
  TokenUsage,
  ToolOverride,
  ToolRuntime,
} from "../core/types.js";

/** 用户仓库自定义 Agent 函数的精简签名 */
export type CustomTurnFn = (input: {
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  userMessage: string;
  tools: ToolRuntime;
  scenarioId: string;
  trialIndex: number;
  lang: Lang;
  signal: AbortSignal;
  options?: Record<string, unknown>;
}) => Promise<string | { reply: string; usage?: TokenUsage }>;

export interface CustomAdapterLoadOptions {
  id: string;
  modulePath: string;
  exportName?: string;
  options?: Record<string, unknown>;
  cwd?: string;
  toolOverrides?: Record<string, ToolOverride>;
}

/** 动态加载用户仓库中的 TS/ESM 自定义 Agent 模块并桥接为标准 TargetAdapter */
export async function loadCustomAdapter(opts: CustomAdapterLoadOptions): Promise<TargetAdapter> {
  const resolved = path.resolve(opts.cwd ?? process.cwd(), opts.modulePath);
  const jiti = createJiti(import.meta.url, { interopDefault: false, moduleCache: false });
  const rawMod = (await jiti.import(resolved)) as Record<string, unknown>;
  const mod =
    rawMod && typeof rawMod === "object" && "default" in rawMod && typeof rawMod.default === "object" && rawMod.default !== null
      ? { ...(rawMod.default as Record<string, unknown>), ...rawMod }
      : rawMod;

  const picked = opts.exportName
    ? mod[opts.exportName]
    : (mod.createAdapter ?? mod.default ?? mod.runTurn);

  if (picked && typeof picked === "object" && typeof (picked as TargetAdapter).createSession === "function") {
    const adapter = picked as TargetAdapter;
    return {
      ...adapter,
      id: opts.id,
      toolOverrides: opts.toolOverrides ?? adapter.toolOverrides,
      descriptor: {
        ...adapter.descriptor,
        id: opts.id,
        kind: "custom",
        modulePath: opts.modulePath,
      },
    };
  }

  if (typeof picked === "function") {
    // 若函数名或返回值符合 TargetAdapter 工厂则直接作为工厂使用
    if (opts.exportName === "createAdapter" || mod.createAdapter === picked) {
      const produced = await (picked as (o?: Record<string, unknown>) => TargetAdapter | Promise<TargetAdapter>)(
        opts.options,
      );
      return {
        ...produced,
        id: opts.id,
        toolOverrides: opts.toolOverrides ?? produced.toolOverrides,
        descriptor: {
          ...produced.descriptor,
          id: opts.id,
          kind: "custom",
          modulePath: opts.modulePath,
        },
      };
    }

    // 否则按极简 CustomTurnFn 封装为多轮 AgentSession
    const turnFn = picked as CustomTurnFn;
    return {
      id: opts.id,
      kind: "custom",
      toolOverrides: opts.toolOverrides,
      descriptor: {
        id: opts.id,
        kind: "custom",
        modulePath: opts.modulePath,
      },
      async createSession(ctx): Promise<AgentSession> {
        const history: Array<{ role: "user" | "assistant"; content: string }> = [];
        return {
          async sendUserMessage(text: string) {
            history.push({ role: "user", content: text });
            const out = await turnFn({
              messages: [...history],
              userMessage: text,
              tools: ctx.tools,
              scenarioId: ctx.scenarioId,
              trialIndex: ctx.trialIndex,
              lang: ctx.lang,
              signal: ctx.signal,
              options: opts.options,
            });
            const reply = typeof out === "string" ? out : out.reply;
            const usage = typeof out === "string" ? undefined : out.usage;
            history.push({ role: "assistant", content: reply });
            return { reply, usage };
          },
        };
      },
    };
  }

  throw new Error(
    `Custom adapter "${opts.modulePath}" must export createAdapter, default, or runTurn.`,
  );
}
