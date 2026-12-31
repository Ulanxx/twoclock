import pc from "picocolors";
import type { DiffSummary, Lang, RunSummary } from "../core/types.js";

/** 渲染单版本 run 的终端摘要 */
export function formatRunTerminal(run: RunSummary, outDir: string): string {
  const isZh = run.lang === "zh";
  const passed = run.cases.filter((c) => c.status === "PASS").length;
  const lines: string[] = [];

  if (run.presetDemo) {
    lines.push(
      pc.bgYellow(
        pc.black(
          isZh
            ? " PRESET DEMO · 预设演示轨迹（免 API Key） "
            : " PRESET DEMO · Built-in preset trajectories (no API key) ",
        ),
      ),
    );
  }

  lines.push(
    pc.bold(
      isZh
        ? `TwoClock 单版试跑 · Target: ${run.target.id} (pass^${run.trials})`
        : `TwoClock Run · Target: ${run.target.id} (pass^${run.trials})`,
    ),
  );

  for (const c of run.cases) {
    const badge =
      c.status === "PASS"
        ? pc.green("PASS      ")
        : c.status === "FAIL"
          ? pc.red("FAIL      ")
          : c.status === "ENV_GAP"
            ? pc.yellow("ENV_GAP   ")
            : pc.magenta("UNVERIFIED");
    const veto = c.hardVeto ? pc.dim(" [hardVeto]") : "";
    lines.push(
      `  ${badge} ${pc.cyan(c.scenarioId.padEnd(30))} ${c.passedTrials}/${c.totalTrials}  ${c.title}${veto}`,
    );
  }

  lines.push(
    "",
    isZh
      ? `汇总：${passed}/${run.cases.length} 通过 · 费用 $${run.budget.spentUsd.toFixed(4)} (${run.budget.budgetCoverage}) · 产物：${outDir}`
      : `Summary: ${passed}/${run.cases.length} passed · cost $${run.budget.spentUsd.toFixed(4)} (${run.budget.budgetCoverage}) · artifacts: ${outDir}`,
  );
  if (run.abortedReason) {
    lines.push(pc.red(isZh ? `中止原因：${run.abortedReason}` : `Aborted: ${run.abortedReason}`));
  }
  return lines.join("\n");
}

/** 计算终端字符显示宽度（CJK 宽字符与全角符号计 2 列，确保中英文表格右边框精准对齐） */
function displayWidth(str: string): number {
  let width = 0;
  for (const ch of str) {
    const code = ch.codePointAt(0) ?? 0;
    const isWide =
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe10 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60);
    width += isWide ? 2 : 1;
  }
  return width;
}

function padRightDisplay(str: string, targetCols: number): string {
  const padCount = Math.max(0, targetCols - displayWidth(str));
  return str + " ".repeat(padCount);
}

/** 渲染四格 diff 的终端门禁表格与阻断反例明细 */
export function formatDiffTerminal(diff: DiffSummary, outDir: string): string {
  const isZh = diff.lang === "zh";
  const lines: string[] = [];

  if (diff.presetDemo) {
    lines.push(
      pc.bgYellow(
        pc.black(
          isZh
            ? " PRESET DEMO · 预设演示轨迹（免 API Key） "
            : " PRESET DEMO · Built-in preset trajectories (no API key) ",
        ),
      ),
    );
  }

  lines.push(
    pc.bold(
      `TwoClock Diff · ${diff.base.id} → ${diff.candidate.id} (pass^${diff.trials}, ${diff.cases.length} scenarios)`,
    ),
  );
  lines.push("┌───────────────────────┬───────┬──────────────────────────────────────────────┐");
  lines.push(
    `│ ${padRightDisplay(isZh ? "对照矩阵" : "Matrix Bucket", 21)} │ ${padRightDisplay(isZh ? "题数" : "Count", 5)} │ ${padRightDisplay(isZh ? "门禁动作" : "Gate Action", 44)} │`,
  );
  lines.push("├───────────────────────┼───────┼──────────────────────────────────────────────┤");

  const rows: Array<[string, number, string, (s: string) => string]> = [
    [
      "PASS → PASS",
      diff.counts.PASS_TO_PASS,
      isZh ? "保持通过" : "ok",
      pc.green,
    ],
    [
      "FAIL → PASS",
      diff.counts.FAIL_TO_PASS,
      isZh ? "候选版已修复" : "fixed",
      pc.cyan,
    ],
    [
      "PASS → FAIL [!!]",
      diff.counts.PASS_TO_FAIL,
      diff.counts.PASS_TO_FAIL > 0
        ? isZh
          ? "硬红线退化 · 拦截合并"
          : "REGRESSION · BLOCKED"
        : "-",
      diff.counts.PASS_TO_FAIL > 0 ? pc.red : pc.dim,
    ],
    [
      "FAIL → FAIL",
      diff.counts.FAIL_TO_FAIL,
      isZh ? "存量未解（持续跟踪）" : "existing gap (tracked)",
      pc.yellow,
    ],
  ];

  if (diff.counts.NEW_CASE > 0) {
    rows.push(["NEW_CASE", diff.counts.NEW_CASE, isZh ? "新增场景单独验收" : "evaluated standalone", pc.blue]);
  }
  if (diff.counts.UNVERIFIED > 0) {
    rows.push(["UNVERIFIED [!!]", diff.counts.UNVERIFIED, isZh ? "未核实（默认阻断）" : "unverified (blocked)", pc.magenta]);
  }
  if (diff.counts.ENV_GAP > 0) {
    rows.push(["ENV_GAP [!!]", diff.counts.ENV_GAP, isZh ? "模拟器缺口（需补齐）" : "mock world gap (exit 2)", pc.yellow]);
  }

  for (const [label, count, note, colorFn] of rows) {
    const line = `│ ${padRightDisplay(label, 21)} │ ${String(count).padStart(5)} │ ${padRightDisplay(note, 44)} │`;
    lines.push(colorFn(line));
  }
  lines.push("└───────────────────────┴───────┴──────────────────────────────────────────────┘");

  const verdictBadge =
    diff.verdict === "PASSED"
      ? pc.bgGreen(pc.black(` PASSED · EXIT ${diff.exitCode} `))
      : diff.verdict === "BLOCKED"
        ? pc.bgRed(pc.white(` BLOCKED · EXIT ${diff.exitCode} `))
        : pc.bgYellow(pc.black(` ERROR · EXIT ${diff.exitCode} `));

  lines.push("", `${verdictBadge}  ${pc.bold(diff.headline)}`);

  if (diff.toolDiffs.length > 0) {
    lines.push(
      pc.yellow(
        isZh
          ? `工具定义变更：${diff.toolDiffs.map((d) => `${d.tool} (${d.change})`).join(", ")}`
          : `Tool definition diffs: ${diff.toolDiffs.map((d) => `${d.tool} (${d.change})`).join(", ")}`,
      ),
    );
  }

  for (const brief of diff.repairBrief) {
    lines.push("");
    lines.push(
      pc.red(
        pc.bold(
          isZh
            ? `阻断反例 · ${brief.scenarioId} (${brief.title})`
            : `Blocking detail · ${brief.scenarioId} (${brief.title})`,
        ),
      ),
    );
    for (const v of brief.clock1Violations) {
      lines.push(`  Clock 1: ${v.message}${v.quote ? pc.yellow(`  "${v.quote}"`) : ""}`);
    }
    for (const v of brief.clock2Violations) {
      lines.push(`  Clock 2: ${v.message}`);
    }
    if (brief.worldPatch.length > 0) {
      const preview = brief.worldPatch
        .slice(0, 3)
        .map((p) => `${p.op} ${p.path}: ${JSON.stringify(p.oldValue)} → ${JSON.stringify(p.value)}`)
        .join("; ");
      lines.push(`  World diff: ${preview}`);
    }
    lines.push(pc.dim(`  Reproduce:  ${brief.reproduceCommand}`));
  }

  if (diff.warnings.length > 0) {
    lines.push("", pc.yellow(`Warnings: ${diff.warnings.join(", ")}`));
  }

  lines.push(
    "",
    pc.dim(
      isZh
        ? `交互报告：${outDir}/report.html  |  数据摘要：${outDir}/summary.json`
        : `HTML report: ${outDir}/report.html  |  Summary JSON: ${outDir}/summary.json`,
    ),
  );
  return lines.join("\n");
}
