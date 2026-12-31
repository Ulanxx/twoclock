import type { DiffSummary, RunSummary } from "../core/types.js";
import { REPORT_CSS, REPORT_SCRIPT } from "./template.js";

/** 将 JSON 安全嵌入 HTML script 标签，防止 </script> 闭合注入与行分隔符破坏 */
export function escapeJsonForHtmlScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/** 构建零外链、离线可打开的单文件双语交互式反例报告 */
export function buildSingleFileReportHtml(summary: DiffSummary | RunSummary): string {
  const payload = escapeJsonForHtmlScript(summary);
  const titleText =
    summary.kind === "diff"
      ? `TwoClock · ${summary.verdict} · ${summary.base.id} → ${summary.candidate.id}`
      : `TwoClock Run · ${summary.target.id}`;
  const safeTitle = titleText
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  return `<!doctype html>
<html lang="${summary.lang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
  <style>${REPORT_CSS}</style>
</head>
<body>
  <div id="root"></div>
  <script id="twoclock-data" type="application/json">${payload}</script>
  <script>${REPORT_SCRIPT}</script>
</body>
</html>
`;
}
