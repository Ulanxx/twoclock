import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { createAnthropicAdapter } from "../adapters/anthropic.js";
import { loadCustomAdapter } from "../adapters/custom.js";
import { createMcpAdapter } from "../adapters/mcp.js";
import { createOpenAiCompatAdapter } from "../adapters/openai-compat.js";
import type {
  DiffSummary,
  RunSummary,
  TargetAdapter,
  TargetConfig,
  TwoClockConfig,
} from "./types.js";

/** 解析当前 twoclock 运行入口，让任意目录下通过 npx/node 运行时无需单独安装即可 import "twoclock" */
export function resolveSelfPackageEntry(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, "index.js"),
    path.resolve(here, "../index.js"),
    path.resolve(here, "../index.ts"),
    path.resolve(here, "../../dist/index.js"),
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? "twoclock";
}

/** 强类型配置辅助函数 */
export function defineConfig(config: TwoClockConfig): TwoClockConfig {
  return config;
}

const SENSITIVE_KEY_PATTERN = /(api[_-]?key|secret|authorization|bearer|password|token)/i;

/** 深度脱敏输出产物，防止任何密钥字段意外写入 summary.json 或 report.html */
export function sanitizeForPersistence<T>(input: T): T {
  if (input === null || input === undefined || typeof input !== "object") {
    return input;
  }
  if (Array.isArray(input)) {
    return input.map((item) => sanitizeForPersistence(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
    // 保留 Token 计数类无害字段（inputTokens / outputTokens / totalInputTokens / maxTokens）
    const isTokenMetric = /(input|output|max|total)tokens?$/i.test(key);
    if (SENSITIVE_KEY_PATTERN.test(key) && !isTokenMetric && typeof val === "string") {
      out[key] = "[REDACTED]";
    } else {
      out[key] = sanitizeForPersistence(val);
    }
  }
  return out as T;
}

/** 从当前工作目录加载 twoclock.config.ts / .mjs / .js */
export async function loadTwoClockConfig(
  cwd: string,
  explicitPath?: string,
): Promise<{ config: TwoClockConfig; configPath: string }> {
  const candidates = explicitPath
    ? [path.resolve(cwd, explicitPath)]
    : [
        path.join(cwd, "twoclock.config.ts"),
        path.join(cwd, "twoclock.config.mts"),
        path.join(cwd, "twoclock.config.mjs"),
        path.join(cwd, "twoclock.config.js"),
      ];

  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) {
    throw new Error(
      `No twoclock config file found (searched: ${candidates.map((c) => path.basename(c)).join(", ")}). Run "twoclock init" or pass --demo.`,
    );
  }

  const jiti = createJiti(import.meta.url, {
    interopDefault: false,
    moduleCache: false,
    alias: { twoclock: resolveSelfPackageEntry() },
  });
  const mod = (await jiti.import(found)) as Record<string, unknown>;
  const config = (mod.default ?? mod.config ?? mod) as TwoClockConfig;
  if (!config || !Array.isArray(config.scenarios)) {
    throw new Error(`Invalid twoclock config in ${found}: missing "scenarios" array.`);
  }
  return { config, configPath: found };
}

/** 将 TargetConfig 实例化为标准 TargetAdapter（不含 demo 适配器，demo 由 CLI/examples 显式注入） */
export async function instantiateTargetConfig(
  id: string,
  cfg: TargetConfig,
  cwd: string,
  demoFactory?: (variant: "base" | "candidate", suite?: "reschedule-async" | "refund-guard") => TargetAdapter,
): Promise<TargetAdapter> {
  if (cfg.kind === "openai-compat") {
    return createOpenAiCompatAdapter({
      id,
      model: cfg.model,
      baseUrl: cfg.baseUrl,
      apiKeyEnv: cfg.apiKeyEnv,
      promptFile: cfg.promptFile,
      systemPrompt: cfg.systemPrompt,
      temperature: cfg.temperature,
      toolOverrides: cfg.toolOverrides,
      cwd,
    });
  }
  if (cfg.kind === "anthropic") {
    return createAnthropicAdapter({
      id,
      model: cfg.model,
      baseUrl: cfg.baseUrl,
      apiKeyEnv: cfg.apiKeyEnv,
      promptFile: cfg.promptFile,
      systemPrompt: cfg.systemPrompt,
      maxTokens: cfg.maxTokens,
      temperature: cfg.temperature,
      toolOverrides: cfg.toolOverrides,
      cwd,
    });
  }
  if (cfg.kind === "custom") {
    return loadCustomAdapter({
      id,
      modulePath: cfg.modulePath,
      exportName: cfg.exportName,
      options: cfg.options,
      toolOverrides: cfg.toolOverrides,
      cwd,
    });
  }
  if (cfg.kind === "mcp") {
    return createMcpAdapter({
      id,
      command: cfg.command,
      args: cfg.args,
      env: cfg.env,
      llm: cfg.llm,
      skillFile: cfg.skillFile,
      promptFile: cfg.promptFile,
      systemPrompt: cfg.systemPrompt,
      preferWorldSandbox: cfg.preferWorldSandbox,
      toolOverrides: cfg.toolOverrides,
      cwd,
    });
  }
  if (cfg.kind === "demo") {
    if (!demoFactory) {
      throw new Error(`Demo adapter factory not available for target "${id}".`);
    }
    return demoFactory(cfg.variant, cfg.suite);
  }
  throw new Error(`Unsupported target kind for "${id}".`);
}

/** 解析命令行传入的 Target 引用：支持配置具名 ID、已保存的 baseline.json、裸 Prompt 文件路径与自定义模块路径 */
export async function resolveTargetReference(options: {
  ref: string;
  config?: TwoClockConfig;
  cwd: string;
  cliProvider?: "openai-compat" | "anthropic";
  cliModel?: string;
  cliBaseUrl?: string;
  allowBaselineJson?: boolean;
  demoFactory?: (variant: "base" | "candidate", suite?: "reschedule-async" | "refund-guard") => TargetAdapter;
}): Promise<
  | { kind: "live"; adapter: TargetAdapter }
  | { kind: "baseline"; summary: RunSummary }
> {
  const { ref, config, cwd, cliProvider, cliModel, cliBaseUrl, allowBaselineJson, demoFactory } = options;

  // 1. 具名 Target
  if (config?.targets && config.targets[ref]) {
    const adapter = await instantiateTargetConfig(ref, config.targets[ref]!, cwd, demoFactory);
    return { kind: "live", adapter };
  }

  // 2. 本地文件路径检测
  const resolved = path.resolve(cwd, ref);
  if (!fs.existsSync(resolved)) {
    throw new Error(
      `Target "${ref}" is neither a configured target ID nor an existing local file path.`,
    );
  }

  const ext = path.extname(resolved).toLowerCase();

  // 2a. 已保存的 baseline.json / summary.json
  if (ext === ".json") {
    if (!allowBaselineJson) {
      throw new Error(`JSON baseline file "${ref}" can only be passed to --base in diff mode.`);
    }
    const parsed = JSON.parse(fs.readFileSync(resolved, "utf8")) as RunSummary | DiffSummary;
    if (parsed.kind === "run") {
      return { kind: "baseline", summary: parsed };
    }
    if (parsed.kind === "diff") {
      // 允许直接复用历史 diff 摘要中的 candidate 作为新基线
      const synthesized: RunSummary = {
        schemaVersion: "1.0",
        kind: "run",
        runId: parsed.runId,
        createdAt: parsed.createdAt,
        lang: parsed.lang,
        presetDemo: parsed.presetDemo,
        trials: parsed.trials,
        target: parsed.candidate,
        cases: parsed.cases.map((c) => c.candidate),
        budget: parsed.budget,
      };
      return { kind: "baseline", summary: synthesized };
    }
    throw new Error(`File "${ref}" is not a valid TwoClock run or diff summary JSON.`);
  }

  // 2b. 自定义 TS/JS Adapter 模块路径
  if (ext === ".ts" || ext === ".mts" || ext === ".mjs" || ext === ".js") {
    const adapter = await loadCustomAdapter({
      id: path.basename(resolved),
      modulePath: resolved,
      cwd,
    });
    return { kind: "live", adapter };
  }

  // 2c. 裸 Prompt / Skill 文件路径（.md / .txt），继承 defaults.target 与 CLI 覆写
  const defaults = config?.defaults?.target;
  const provider = cliProvider ?? defaults?.kind;
  const model = cliModel ?? defaults?.model;
  if (!provider || !model) {
    throw new Error(
      `Bare prompt file "${ref}" requires defaults.target (kind & model) in twoclock.config.ts or --provider / --model flags.`,
    );
  }

  const baseUrl = cliBaseUrl ?? defaults?.baseUrl;
  const apiKeyEnv = defaults?.apiKeyEnv;
  const temperature = defaults?.temperature;

  const adapter =
    provider === "anthropic"
      ? createAnthropicAdapter({
          id: path.basename(resolved),
          model,
          baseUrl,
          apiKeyEnv,
          promptFile: resolved,
          temperature,
          cwd,
        })
      : createOpenAiCompatAdapter({
          id: path.basename(resolved),
          model,
          baseUrl,
          apiKeyEnv,
          promptFile: resolved,
          temperature,
          cwd,
        });

  return { kind: "live", adapter };
}
