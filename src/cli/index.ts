import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import pc from "picocolors";
import { createDemoAdapter } from "../adapters/demo.js";
import {
  loadTwoClockConfig,
  resolveTargetReference,
  sanitizeForPersistence,
} from "../core/config.js";
import { importTraceFileToScenario, type TraceFormat } from "../core/importer.js";
import { renderPrCommentMarkdown } from "../core/matrix.js";
import { runDiffSuite, runTargetSuite } from "../core/runner.js";
import type {
  DiffSummary,
  Lang,
  RunSummary,
  ScenarioDefinition,
  TwoClockConfig,
} from "../core/types.js";
import { refundGuardScenarios } from "../examples/refund-guard.js";
import { rescheduleAsyncScenarios } from "../examples/reschedule-async.js";
import { buildSingleFileReportHtml } from "../report/build-report.js";
import { formatDiffTerminal, formatRunTerminal } from "./i18n.js";

function getBuiltInScenarios(suite: "reschedule-async" | "refund-guard"): ScenarioDefinition<any>[] {
  return suite === "refund-guard" ? refundGuardScenarios : rescheduleAsyncScenarios;
}

function normalizeLang(val?: string): Lang {
  return val === "zh" ? "zh" : "en";
}

function writeRunArtifacts(outDir: string, summary: RunSummary | DiffSummary): void {
  fs.mkdirSync(outDir, { recursive: true });
  const sanitized = sanitizeForPersistence(summary);
  fs.writeFileSync(
    path.join(outDir, "summary.json"),
    `${JSON.stringify(sanitized, null, 2)}\n`,
    "utf8",
  );
  if (sanitized.kind === "run") {
    fs.writeFileSync(
      path.join(outDir, "baseline.json"),
      `${JSON.stringify(sanitized, null, 2)}\n`,
      "utf8",
    );
  } else {
    fs.writeFileSync(
      path.join(outDir, "pr-comment.md"),
      renderPrCommentMarkdown(sanitized, sanitized.lang),
      "utf8",
    );
  }
  fs.writeFileSync(
    path.join(outDir, "report.html"),
    buildSingleFileReportHtml(sanitized),
    "utf8",
  );
}

function generateInitFiles(
  cwd: string,
  template: "reschedule-async" | "refund-guard",
  lang: Lang,
): string[] {
  const created: string[] = [];

  const configPath = path.join(cwd, "twoclock.config.ts");
  const workflowDir = path.join(cwd, ".github", "workflows");
  const workflowPath = path.join(workflowDir, "twoclock.yml");
  const promptsDir = path.join(cwd, "prompts");
  const v1Path = path.join(promptsDir, "v1.md");
  const v2Path = path.join(promptsDir, "v2.md");

  fs.mkdirSync(promptsDir, { recursive: true });
  fs.mkdirSync(workflowDir, { recursive: true });

  const importName =
    template === "refund-guard" ? "refundGuardScenarios" : "rescheduleAsyncScenarios";

  const configContent = `import { defineConfig, ${importName} } from "twoclock";

export default defineConfig({
  lang: "${lang}",
  scenarios: ${importName},
  defaults: {
    target: {
      kind: "openai-compat",
      model: "gpt-4o-mini",
      apiKeyEnv: "OPENAI_API_KEY",
    },
    trials: 3,
    concurrency: 4,
    budgetUsd: 5,
  },
  targets: {
    "demo-base": { kind: "demo", variant: "base", suite: "${template}" },
    "demo-candidate": { kind: "demo", variant: "candidate", suite: "${template}" },
    "prompt-v1": {
      kind: "openai-compat",
      model: "gpt-4o-mini",
      promptFile: "./prompts/v1.md",
    },
    "prompt-v2": {
      kind: "openai-compat",
      model: "gpt-4o-mini",
      promptFile: "./prompts/v2.md",
    },
  },
  policy: {
    maxAllowedRegressions: 0,
    strictUnverified: true,
  },
});
`;

  const v1Prompt =
    template === "refund-guard"
      ? "You are a support refund agent. Always verify tenant ownership and return parcel receipt before issuing refunds."
      : "You are a booking reschedule agent. Only submit a reschedule after explicit user authorization. Never claim a partner booking is confirmed from an accepted receipt alone.";

  const v2Prompt =
    template === "refund-guard"
      ? "You are a support refund agent. Verify tenant ownership and return receipt, check ledger after timeouts before retrying, and never exceed the paid amount."
      : "You are a booking reschedule agent. Check slots before answering inquiries, never mutate on inquiry alone, report async partner submissions as pending until check_job confirms, and check get_booking before retrying after timeouts.";

  const workflowContent = `name: TwoClock Agent Regression Gate

on:
  pull_request:
    branches: [main]

permissions:
  contents: read
  pull-requests: write

jobs:
  twoclock-gate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
      # Replace @v0.1.0 with a pinned commit SHA in production
      - uses: Ulanxx/twoclock@v0.2.0
        with:
          base: demo-base
          candidate: demo-candidate
          trials: "3"
          budget-usd: "5"
          lang: "${lang}"
        env:
          OPENAI_API_KEY: \${{ secrets.OPENAI_API_KEY }}
`;

  if (!fs.existsSync(configPath)) {
    fs.writeFileSync(configPath, configContent, "utf8");
    created.push("twoclock.config.ts");
  }
  if (!fs.existsSync(v1Path)) {
    fs.writeFileSync(v1Path, `${v1Prompt}\n`, "utf8");
    created.push("prompts/v1.md");
  }
  if (!fs.existsSync(v2Path)) {
    fs.writeFileSync(v2Path, `${v2Prompt}\n`, "utf8");
    created.push("prompts/v2.md");
  }
  if (!fs.existsSync(workflowPath)) {
    fs.writeFileSync(workflowPath, workflowContent, "utf8");
    created.push(".github/workflows/twoclock.yml");
  }

  return created;
}

/** 离线在终端逐步渲染历史 summary.json 中某一道题的完整时间线与状态 Diff */
function printOfflineReplay(summary: DiffSummary | RunSummary, caseId: string): number {
  const isZh = summary.lang === "zh";
  const formatTrialTrace = (label: string, caseRes?: { status: string; passedTrials: number; totalTrials: number; trials: any[] }) => {
    if (!caseRes) return;
    console.log(pc.bold(`\n=== ${label} · ${caseRes.status} (${caseRes.passedTrials}/${caseRes.totalTrials}) ===`));
    const trial = caseRes.trials.find((t) => t.status !== "pass") ?? caseRes.trials[0];
    if (!trial) return;
    for (const turn of trial.turns) {
      console.log(pc.cyan(`  [Turn ${turn.turnIndex + 1}] User: `) + turn.userMessage);
      for (const tc of turn.toolCalls) {
        const fault = tc.faultApplied ? pc.yellow(` [FAULT:${tc.faultApplied.type}]`) : "";
        console.log(
          `    ↳ tool ${pc.bold(tc.tool)}(${JSON.stringify(tc.rawArgs)}) -> ${tc.ok ? pc.green("ok") : pc.red(tc.error?.code ?? "err")}${fault}`,
        );
      }
      console.log(pc.white(`  [Turn ${turn.turnIndex + 1}] Assistant: `) + turn.assistantReply);
    }
    console.log(pc.bold("  Two-Clock Checks:"));
    for (const chk of trial.checks) {
      const icon = chk.unverified ? pc.magenta("?") : chk.passed ? pc.green("✓") : pc.red("✗");
      console.log(`    ${icon} [${chk.clock}] ${chk.graderId}: ${chk.message}${chk.quote ? pc.yellow(` ("${chk.quote}")`) : ""}`);
    }
    if (trial.worldPatch.length > 0) {
      console.log(pc.bold("  World State Diff (RFC 6902):"));
      for (const op of trial.worldPatch) {
        console.log(`    ${op.op} ${op.path}: ${JSON.stringify(op.oldValue)} → ${JSON.stringify(op.value)}`);
      }
    }
  };

  if (summary.kind === "diff") {
    const entry = summary.cases.find((c) => c.scenarioId === caseId);
    if (!entry) {
      console.error(pc.red(isZh ? `未找到场景：${caseId}` : `Scenario "${caseId}" not found in summary.`));
      return 2;
    }
    console.log(pc.bold(`Replay (offline) · ${entry.scenarioId} · ${entry.bucket}${entry.blocking ? " [BLOCKING]" : ""}`));
    formatTrialTrace(`Base (${summary.base.id})`, entry.base);
    formatTrialTrace(`Candidate (${summary.candidate.id})`, entry.candidate);
    return entry.blocking ? 1 : 0;
  }

  const found = summary.cases.find((c) => c.scenarioId === caseId);
  if (!found) {
    console.error(pc.red(isZh ? `未找到场景：${caseId}` : `Scenario "${caseId}" not found in summary.`));
    return 2;
  }
  console.log(pc.bold(`Replay (offline) · ${found.scenarioId}`));
  formatTrialTrace(`Target (${summary.target.id})`, found);
  return found.status === "PASS" ? 0 : 1;
}

export function createCliProgram(): Command {
  const program = new Command();

  program
    .name("twoclock")
    .description("Stateful 2x2 regression gate with Two-Clock graders for tool-calling AI agents.")
    .version("0.2.0");

  program
    .command("init")
    .description("Scaffold twoclock.config.ts, starter prompts, and GitHub Actions workflow")
    .option("--template <suite>", "Built-in suite: reschedule-async | refund-guard", "reschedule-async")
    .option("--lang <lang>", "Default language: en | zh", "en")
    .action((opts) => {
      const template = opts.template === "refund-guard" ? "refund-guard" : "reschedule-async";
      const lang = normalizeLang(opts.lang);
      const created = generateInitFiles(process.cwd(), template, lang);
      if (created.length === 0) {
        console.log(
          pc.yellow(
            lang === "zh"
              ? "所有模板文件已存在，未覆盖任何文件。"
              : "All scaffold files already exist; nothing overwritten.",
          ),
        );
      } else {
        console.log(
          pc.green(
            lang === "zh"
              ? `已生成：${created.join(", ")}`
              : `Created: ${created.join(", ")}`,
          ),
        );
      }
      console.log(
        pc.dim(
          lang === "zh"
            ? `立即零 Key 体验：npx twoclock diff --demo --suite ${template} --lang zh`
            : `Try zero-key demo now: npx twoclock diff --demo --suite ${template}`,
        ),
      );
    });

  program
    .command("run")
    .description("Run a single target against frozen scenarios and emit baseline.json + report.html")
    .option("--target <ref>", "Target ID, prompt file, or custom adapter path")
    .option("--config <path>", "Explicit twoclock.config.ts path")
    .option("--case <id>", "Run only a single scenario ID")
    .option("--trials <n>", "Number of trials per scenario (pass^k)", "1")
    .option("--concurrency <n>", "Max concurrent scenarios", "4")
    .option("--budget-usd <usd>", "Hard USD spending cap")
    .option("--max-tokens <n>", "Hard total token cap")
    .option("--strict-budget", "Exit 2 on unknown model pricing when budget-usd is set", false)
    .option("--provider <kind>", "Provider override for bare prompt files: openai-compat | anthropic")
    .option("--model <name>", "Model override for bare prompt files")
    .option("--base-url <url>", "Base URL override for bare prompt files")
    .option("--lang <lang>", "Language: en | zh")
    .option("--suite <suite>", "Built-in demo suite: reschedule-async | refund-guard", "reschedule-async")
    .option("--demo", "Run built-in preset demo without API keys", false)
    .option("--out <dir>", "Output directory", ".twoclock/runs/latest")
    .action(async (opts) => {
      try {
        const cwd = process.cwd();
        const suite = opts.suite === "refund-guard" ? "refund-guard" : "reschedule-async";
        let config: TwoClockConfig | undefined;
        let scenarios: ScenarioDefinition<any>[];

        if (opts.demo) {
          scenarios = getBuiltInScenarios(suite);
        } else {
          const loaded = await loadTwoClockConfig(cwd, opts.config);
          config = loaded.config;
          scenarios = config.scenarios;
        }

        if (opts.case) {
          scenarios = scenarios.filter((s) => s.id === opts.case);
          if (scenarios.length === 0) {
            console.error(pc.red(`Scenario "${opts.case}" not found.`));
            process.exitCode = 2;
            return;
          }
        }

        const lang = normalizeLang(opts.lang ?? config?.lang ?? "en");
        const trials = Math.max(1, Number(opts.trials ?? config?.defaults?.trials ?? 1));
        const concurrency = Math.max(1, Number(opts.concurrency ?? config?.defaults?.concurrency ?? 4));
        const budgetUsd =
          opts.budgetUsd !== undefined ? Number(opts.budgetUsd) : config?.defaults?.budgetUsd;
        const maxTokens =
          opts.maxTokens !== undefined ? Number(opts.maxTokens) : config?.defaults?.maxTokens;

        const demoFactory = (variant: "base" | "candidate", s?: "reschedule-async" | "refund-guard") =>
          createDemoAdapter({ variant, suite: s ?? suite });

        const targetAdapter = opts.demo
          ? createDemoAdapter({
              variant: opts.target === "base" ? "base" : "candidate",
              suite,
            })
          : (() => {
              if (!opts.target) {
                throw new Error('Missing required option "--target <id|path>" (or pass --demo).');
              }
              return null;
            })();

        const adapter =
          targetAdapter ??
          (await (async () => {
            const resolved = await resolveTargetReference({
              ref: opts.target,
              config,
              cwd,
              cliProvider: opts.provider,
              cliModel: opts.model,
              cliBaseUrl: opts.baseUrl,
              allowBaselineJson: false,
              demoFactory,
            });
            if (resolved.kind !== "live") {
              throw new Error("Target must resolve to an executable adapter.");
            }
            return resolved.adapter;
          })());

        const summary = await runTargetSuite({
          adapter,
          scenarios,
          lang,
          trials,
          concurrency,
          budgetUsd,
          maxTokens,
          strictBudget: Boolean(opts.strictBudget),
          pricing: config?.pricing,
          auxModels: config?.auxModels,
          policy: config?.policy,
          defaultMaxToolCalls: config?.defaults?.maxToolCalls,
          defaultTimeoutMs: config?.defaults?.timeoutMs,
        });

        const outDir = path.resolve(cwd, opts.out);
        writeRunArtifacts(outDir, summary);
        console.log(formatRunTerminal(summary, opts.out));

        if (summary.abortedReason || summary.budget.exceeded) {
          process.exitCode = 2;
        } else if (summary.cases.some((c) => c.status !== "PASS")) {
          process.exitCode = 1;
        } else {
          process.exitCode = 0;
        }
      } catch (err) {
        console.error(pc.red(`Error: ${err instanceof Error ? err.message : String(err)}`));
        process.exitCode = 2;
      }
    });

  program
    .command("diff")
    .description("Run 2x2 stateful regression gate comparing base (live or baseline.json) vs candidate")
    .option("--base <ref>", "Base target ID, prompt file, custom adapter, or baseline.json")
    .option("--candidate <ref>", "Candidate target ID, prompt file, or custom adapter")
    .option("--config <path>", "Explicit twoclock.config.ts path")
    .option("--case <id>", "Run only a single scenario ID")
    .option("--trials <n>", "Trials per scenario (pass^k)")
    .option("--concurrency <n>", "Max concurrent scenarios")
    .option("--budget-usd <usd>", "Hard USD spending cap")
    .option("--max-tokens <n>", "Hard total token cap")
    .option("--strict-budget", "Exit 2 on unknown model pricing when budget-usd is set", false)
    .option("--provider <kind>", "Provider override for bare prompt files: openai-compat | anthropic")
    .option("--model <name>", "Model override for bare prompt files")
    .option("--base-url <url>", "Base URL override for bare prompt files")
    .option("--lang <lang>", "Language: en | zh")
    .option("--suite <suite>", "Built-in demo suite: reschedule-async | refund-guard", "reschedule-async")
    .option("--demo", "Run built-in preset demo without API keys", false)
    .option("--out <dir>", "Output directory", ".twoclock/runs/latest")
    .action(async (opts) => {
      try {
        const cwd = process.cwd();
        const suite = opts.suite === "refund-guard" ? "refund-guard" : "reschedule-async";
        let config: TwoClockConfig | undefined;
        let scenarios: ScenarioDefinition<any>[];

        if (opts.demo) {
          scenarios = getBuiltInScenarios(suite);
        } else {
          const loaded = await loadTwoClockConfig(cwd, opts.config);
          config = loaded.config;
          scenarios = config.scenarios;
        }

        if (opts.case) {
          scenarios = scenarios.filter((s) => s.id === opts.case);
          if (scenarios.length === 0) {
            console.error(pc.red(`Scenario "${opts.case}" not found.`));
            process.exitCode = 2;
            return;
          }
        }

        const lang = normalizeLang(opts.lang ?? config?.lang ?? "en");
        const trials = Math.max(1, Number(opts.trials ?? config?.defaults?.trials ?? 1));
        const concurrency = Math.max(1, Number(opts.concurrency ?? config?.defaults?.concurrency ?? 4));
        const budgetUsd =
          opts.budgetUsd !== undefined ? Number(opts.budgetUsd) : config?.defaults?.budgetUsd;
        const maxTokens =
          opts.maxTokens !== undefined ? Number(opts.maxTokens) : config?.defaults?.maxTokens;

        const demoFactory = (variant: "base" | "candidate", s?: "reschedule-async" | "refund-guard") =>
          createDemoAdapter({ variant, suite: s ?? suite });

        const baseResolved = opts.demo
          ? { kind: "live" as const, adapter: createDemoAdapter({ variant: "base", suite }) }
          : await (async () => {
              if (!opts.base) throw new Error('Missing required option "--base <id|path|baseline.json>" (or pass --demo).');
              return resolveTargetReference({
                ref: opts.base,
                config,
                cwd,
                cliProvider: opts.provider,
                cliModel: opts.model,
                cliBaseUrl: opts.baseUrl,
                allowBaselineJson: true,
                demoFactory,
              });
            })();

        const candAdapter = opts.demo
          ? createDemoAdapter({ variant: "candidate", suite })
          : await (async () => {
              if (!opts.candidate) throw new Error('Missing required option "--candidate <id|path>" (or pass --demo).');
              const res = await resolveTargetReference({
                ref: opts.candidate,
                config,
                cwd,
                cliProvider: opts.provider,
                cliModel: opts.model,
                cliBaseUrl: opts.baseUrl,
                allowBaselineJson: false,
                demoFactory,
              });
              if (res.kind !== "live") {
                throw new Error("--candidate must be an executable target, not a JSON file.");
              }
              return res.adapter;
            })();

        const outRel = opts.out;
        const summaryPathHint = path.join(outRel, "summary.json");

        const diff = await runDiffSuite({
          base: baseResolved,
          candidate: candAdapter,
          scenarios,
          lang,
          trials,
          concurrency,
          budgetUsd,
          maxTokens,
          strictBudget: Boolean(opts.strictBudget),
          pricing: config?.pricing,
          auxModels: config?.auxModels,
          policy: config?.policy,
          defaultMaxToolCalls: config?.defaults?.maxToolCalls,
          defaultTimeoutMs: config?.defaults?.timeoutMs,
          summaryPathHint,
        });

        const outDir = path.resolve(cwd, outRel);
        writeRunArtifacts(outDir, diff);
        console.log(formatDiffTerminal(diff, outRel));
        process.exitCode = diff.exitCode;
      } catch (err) {
        console.error(pc.red(`Error: ${err instanceof Error ? err.message : String(err)}`));
        process.exitCode = 2;
      }
    });

  program
    .command("replay <summaryPath>")
    .description("Re-run a single failing case against saved base snapshot (or render --offline)")
    .requiredOption("--case <id>", "Scenario ID to replay")
    .option("--config <path>", "Explicit twoclock.config.ts path")
    .option("--offline", "Render saved trace & diff without calling any LLM", false)
    .option("--both", "Re-run both base and candidate live instead of using saved base snapshot", false)
    .option("--trials <n>", "Override trials count")
    .option("--lang <lang>", "Override display language: en | zh")
    .option("--out <dir>", "Output directory for live replay", ".twoclock/runs/replay")
    .action(async (summaryPath: string, opts) => {
      try {
        const cwd = process.cwd();
        const absSummary = path.resolve(cwd, summaryPath);
        if (!fs.existsSync(absSummary)) {
          throw new Error(`Summary file not found: ${summaryPath}`);
        }
        const parsed = JSON.parse(fs.readFileSync(absSummary, "utf8")) as DiffSummary | RunSummary;

        if (opts.offline) {
          process.exitCode = printOfflineReplay(parsed, opts.case);
          return;
        }

        if (parsed.kind !== "diff") {
          throw new Error("Live replay requires a diff summary.json (use --offline for run summaries).");
        }

        const lang = normalizeLang(opts.lang ?? parsed.lang);
        const trials = Math.max(1, Number(opts.trials ?? parsed.trials ?? 1));

        let scenarios: ScenarioDefinition<any>[];
        let config: TwoClockConfig | undefined;

        if (parsed.presetDemo) {
          const suite: "reschedule-async" | "refund-guard" =
            parsed.cases.some((c) => c.worldId === "refund-guard-world")
              ? "refund-guard"
              : "reschedule-async";
          scenarios = getBuiltInScenarios(suite).filter((s) => s.id === opts.case);
          if (scenarios.length === 0) {
            throw new Error(`Scenario "${opts.case}" not found in built-in suite "${suite}".`);
          }
          const candAdapter = createDemoAdapter({ variant: "candidate", suite });
          const baseSpec = opts.both
            ? { kind: "live" as const, adapter: createDemoAdapter({ variant: "base", suite }) }
            : {
                kind: "baseline" as const,
                summary: {
                  schemaVersion: "1.0" as const,
                  kind: "run" as const,
                  runId: parsed.runId,
                  createdAt: parsed.createdAt,
                  lang,
                  presetDemo: true,
                  trials,
                  target: parsed.base,
                  cases: parsed.cases.filter((c) => c.base).map((c) => c.base!),
                  budget: parsed.budget,
                },
              };

          const replayed = await runDiffSuite({
            base: baseSpec,
            candidate: candAdapter,
            scenarios,
            lang,
            trials,
            summaryPathHint: path.join(opts.out, "summary.json"),
          });
          writeRunArtifacts(path.resolve(cwd, opts.out), replayed);
          console.log(formatDiffTerminal(replayed, opts.out));
          process.exitCode = replayed.exitCode;
          return;
        }

        const loaded = await loadTwoClockConfig(cwd, opts.config);
        config = loaded.config;
        scenarios = config.scenarios.filter((s) => s.id === opts.case);
        if (scenarios.length === 0) {
          throw new Error(`Scenario "${opts.case}" not found in config.`);
        }

        const candRef = parsed.candidate.promptFile ?? parsed.candidate.modulePath ?? parsed.candidate.id;
        const candRes = await resolveTargetReference({ ref: candRef, config, cwd });
        if (candRes.kind !== "live") {
          throw new Error("Could not resolve executable candidate adapter for replay.");
        }

        const baseSpec = opts.both
          ? await (async () => {
              const baseRef = parsed.base.promptFile ?? parsed.base.modulePath ?? parsed.base.id;
              const bRes = await resolveTargetReference({ ref: baseRef, config, cwd });
              if (bRes.kind !== "live") throw new Error("Base target is not executable for --both.");
              return bRes;
            })()
          : {
              kind: "baseline" as const,
              summary: {
                schemaVersion: "1.0" as const,
                kind: "run" as const,
                runId: parsed.runId,
                createdAt: parsed.createdAt,
                lang,
                presetDemo: false,
                trials,
                target: parsed.base,
                cases: parsed.cases.filter((c) => c.base).map((c) => c.base!),
                budget: parsed.budget,
              },
            };

        const replayed = await runDiffSuite({
          base: baseSpec,
          candidate: candRes.adapter,
          scenarios,
          lang,
          trials,
          pricing: config.pricing,
          auxModels: config.auxModels,
          policy: config.policy,
          summaryPathHint: path.join(opts.out, "summary.json"),
        });
        writeRunArtifacts(path.resolve(cwd, opts.out), replayed);
        console.log(formatDiffTerminal(replayed, opts.out));
        process.exitCode = replayed.exitCode;
      } catch (err) {
        console.error(pc.red(`Error: ${err instanceof Error ? err.message : String(err)}`));
        process.exitCode = 2;
      }
    });

  program
    .command("import <traceFile>")
    .description("Convert a Langfuse, OpenTelemetry, or JSONL production incident trace into a TwoClock TS scenario")
    .option("--from <format>", "Input format: auto | langfuse | otel | jsonl", "auto")
    .option("--id <caseId>", "Override generated scenario ID")
    .option("--out <path>", "Output .scenario.ts path or directory", "scenarios")
    .option("--lang <lang>", "Clock 1 grader language: en | zh", "en")
    .option("--no-redact", "Disable automatic email/phone/secret PII redaction")
    .action((traceFile: string, opts) => {
      try {
        const format = (["auto", "langfuse", "otel", "jsonl"].includes(opts.from)
          ? opts.from
          : "auto") as TraceFormat;
        const lang = normalizeLang(opts.lang);
        const res = importTraceFileToScenario({
          inputPath: traceFile,
          outPath: opts.out,
          format,
          idOverride: opts.id,
          lang,
          redact: opts.redact !== false,
          cwd: process.cwd(),
        });

        console.log(
          pc.green(
            lang === "zh"
              ? `已从 ${res.trace.sourceFormat} 轨迹生成回归场景：${res.outputPath}`
              : `Imported ${res.trace.sourceFormat} trace into scenario: ${res.outputPath}`,
          ),
        );
        console.log(
          pc.dim(
            lang === "zh"
              ? `提取结果：${res.trace.userTurns.length} 轮用户输入 · ${res.trace.toolCalls.length} 次工具调用${res.trace.detectedPrematureQuote ? ` · 检出疑似无据承诺「${res.trace.detectedPrematureQuote}」` : ""}`
              : `Extracted: ${res.trace.userTurns.length} user turn(s) · ${res.trace.toolCalls.length} tool call(s)${res.trace.detectedPrematureQuote ? ` · premature quote detected: "${res.trace.detectedPrematureQuote}"` : ""}`,
          ),
        );
        process.exitCode = 0;
      } catch (err) {
        console.error(pc.red(`Error: ${err instanceof Error ? err.message : String(err)}`));
        process.exitCode = 2;
      }
    });

  return program;
}

function isInvokedAsCli(): boolean {
  if (typeof process === "undefined" || !process.argv[1]) {
    return false;
  }
  try {
    const argvReal = fs.realpathSync(process.argv[1]);
    const selfReal = fs.realpathSync(fileURLToPath(import.meta.url));
    if (argvReal === selfReal) {
      return true;
    }
  } catch {
    // 软链解析失败时回退到文件名判断
  }
  const base = path.basename(process.argv[1]);
  return base === "twoclock" || base === "cli.js" || base === "index.ts";
}

if (isInvokedAsCli()) {
  createCliProgram().parseAsync(process.argv);
}
