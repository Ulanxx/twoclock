/** 单文件 HTML 报告样式（瑞士精密仪表 / 飞参黑匣子风格，支持 Light/Dark 双主题，零外部 CDN/字体） */
export const REPORT_CSS = `
:root {
  --bg: #f2efe7;
  --bg-dot: rgba(20, 22, 26, 0.06);
  --surface: #fcfbf8;
  --surface-alt: #f5f2ea;
  --surface-elev: #ffffff;
  --ink: #14161a;
  --muted: #5b616e;
  --border: #dcd7c9;
  --border-strong: #beb7a6;
  --red: #c81e1e;
  --red-soft: #fef2f2;
  --red-border: #fca5a5;
  --green: #0f7a43;
  --green-soft: #ecfdf5;
  --green-border: #86efac;
  --blue: #1d4ed8;
  --blue-soft: #eff6ff;
  --blue-border: #93c5fd;
  --amber: #b45309;
  --amber-soft: #fffbeb;
  --amber-border: #fcd34d;
  --purple: #6d28d9;
  --purple-soft: #f5f3ff;
  --purple-border: #c4b5fd;
  --code-bg: #151820;
  --code-ink: #e5e9f0;
  --quote-bg: #fde68a;
  --quote-ink: #78350f;
  --shadow: 0 1px 2px rgba(20, 22, 26, 0.04), 0 8px 24px rgba(20, 22, 26, 0.04);
  --mono: ui-monospace, "SF Mono", SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
  --serif: ui-serif, Georgia, Cambria, "Times New Roman", serif;
  --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
}
:root[data-theme="dark"] {
  --bg: #0b0d12;
  --bg-dot: rgba(255, 255, 255, 0.05);
  --surface: #12151e;
  --surface-alt: #181c27;
  --surface-elev: #1b202d;
  --ink: #edf0f5;
  --muted: #9099ab;
  --border: #262c3b;
  --border-strong: #394257;
  --red: #f87171;
  --red-soft: rgba(220, 38, 38, 0.14);
  --red-border: rgba(248, 113, 113, 0.45);
  --green: #34d399;
  --green-soft: rgba(16, 185, 129, 0.13);
  --green-border: rgba(52, 211, 153, 0.42);
  --blue: #60a5fa;
  --blue-soft: rgba(59, 130, 246, 0.14);
  --blue-border: rgba(96, 165, 250, 0.42);
  --amber: #fbbf24;
  --amber-soft: rgba(245, 158, 11, 0.14);
  --amber-border: rgba(251, 191, 36, 0.42);
  --purple: #c084fc;
  --purple-soft: rgba(168, 85, 247, 0.15);
  --purple-border: rgba(192, 132, 252, 0.42);
  --code-bg: #07090d;
  --code-ink: #dbe4f0;
  --quote-bg: rgba(251, 191, 36, 0.28);
  --quote-ink: #fef08a;
  --shadow: 0 2px 10px rgba(0, 0, 0, 0.35), 0 12px 32px rgba(0, 0, 0, 0.25);
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background-color: var(--bg);
  background-image: radial-gradient(var(--bg-dot) 1px, transparent 1px);
  background-size: 18px 18px;
  color: var(--ink);
  font-family: var(--sans);
  font-size: 14px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
@keyframes revealUp {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: translateY(0); }
}
.reveal { animation: revealUp 0.22s ease-out both; }
.topbar {
  position: sticky;
  top: 0;
  z-index: 30;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  padding: 11px 24px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  backdrop-filter: blur(8px);
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  font-weight: 800;
  letter-spacing: -0.025em;
  font-size: 16px;
}
.brand-sub {
  font-family: var(--mono);
  font-size: 11px;
  font-weight: 600;
  color: var(--muted);
  letter-spacing: 0.04em;
  text-transform: uppercase;
  padding-left: 8px;
  border-left: 1px solid var(--border-strong);
}
.controls { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  font-family: var(--mono);
  letter-spacing: 0.02em;
  border: 1px solid var(--border);
  background: var(--surface-alt);
}
.pill.blocked { background: var(--red); color: #fff; border-color: var(--red); }
.pill.passed { background: var(--green); color: #fff; border-color: var(--green); }
.pill.error { background: var(--amber); color: #111; border-color: var(--amber); }
.pill.demo { background: var(--amber-soft); color: var(--amber); border-color: var(--amber-border); }
.pill.warn { background: var(--amber-soft); color: var(--amber); border-color: var(--amber-border); }
.pill.veto { background: var(--red-soft); color: var(--red); border-color: var(--red-border); }
.btn {
  cursor: pointer;
  border: 1px solid var(--border-strong);
  background: var(--surface-elev);
  color: var(--ink);
  padding: 5px 11px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  font-family: var(--sans);
  transition: all 0.12s ease;
}
.btn:hover { border-color: var(--ink); }
.btn.active { background: var(--ink); color: var(--surface); border-color: var(--ink); }
.container {
  max-width: 1460px;
  margin: 0 auto;
  padding: 20px 24px 56px;
}
.hero-ledger {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  box-shadow: var(--shadow);
  padding: 20px 22px;
  margin-bottom: 16px;
  display: grid;
  grid-template-columns: 1.35fr 1fr;
  gap: 20px;
  align-items: center;
}
@media (max-width: 960px) {
  .hero-ledger { grid-template-columns: 1fr; }
}
.verdict-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px;
  margin-bottom: 10px;
}
.stamp {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-family: var(--mono);
  font-weight: 800;
  font-size: 13px;
  letter-spacing: 0.06em;
  padding: 5px 12px;
  border-radius: 5px;
  border: 2px solid currentColor;
  transform: rotate(-1.2deg);
  box-shadow: inset 0 0 0 1px rgba(255,255,255,0.12);
}
.stamp.blocked { color: var(--red); background: var(--red-soft); }
.stamp.passed { color: var(--green); background: var(--green-soft); }
.stamp.error { color: var(--amber); background: var(--amber-soft); }
.score-big {
  font-family: var(--mono);
  font-variant-numeric: tabular-nums;
  font-size: 26px;
  font-weight: 800;
  letter-spacing: -0.03em;
}
.score-delta {
  font-family: var(--mono);
  font-size: 13px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 5px;
  background: var(--blue-soft);
  color: var(--blue);
  border: 1px solid var(--blue-border);
}
.headline {
  margin: 0 0 12px;
  font-size: 16px;
  font-weight: 600;
  color: var(--ink);
}
.meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  color: var(--muted);
  font-size: 12px;
  font-family: var(--mono);
}
.quad-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.tile {
  cursor: pointer;
  text-align: left;
  background: var(--surface-alt);
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 10px 13px;
  color: var(--ink);
  transition: border-color 0.12s ease, transform 0.1s ease, background 0.12s ease;
}
.tile:hover { border-color: var(--ink); transform: translateY(-1px); }
.tile.active { border-color: var(--ink); background: var(--surface-elev); box-shadow: 0 0 0 2px var(--border-strong); }
.tile.veto-tile { border-color: var(--red-border); background: var(--red-soft); }
.tile.veto-tile.active { border-color: var(--red); box-shadow: 0 0 0 2px var(--red-border); }
.tile.fixed-tile { border-color: var(--blue-border); background: var(--blue-soft); }
.tile-head { display: flex; justify-content: space-between; align-items: baseline; }
.tile-label { font-size: 11px; font-weight: 800; font-family: var(--mono); letter-spacing: 0.03em; color: var(--muted); }
.tile.veto-tile .tile-label { color: var(--red); }
.tile.fixed-tile .tile-label { color: var(--blue); }
.tile-count { font-size: 24px; font-weight: 800; font-family: var(--mono); font-variant-numeric: tabular-nums; line-height: 1.1; }
.tile-sub { font-size: 11px; color: var(--muted); margin-top: 2px; }
.extra-buckets {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}
.tool-diffs {
  background: var(--amber-soft);
  border: 1px solid var(--amber-border);
  border-radius: 10px;
  padding: 12px 16px;
  margin-bottom: 16px;
}
.tool-diffs summary { cursor: pointer; font-weight: 700; color: var(--amber); font-family: var(--mono); font-size: 12px; }
.tool-diff-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 12px;
  margin-top: 10px;
}
.workspace {
  display: grid;
  grid-template-columns: 320px 1fr;
  gap: 16px;
  align-items: start;
}
@media (max-width: 960px) {
  .workspace { grid-template-columns: 1fr; }
  .tool-diff-grid { grid-template-columns: 1fr; }
}
.sidebar {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 11px;
  overflow: hidden;
  box-shadow: var(--shadow);
}
.sidebar-head {
  padding: 10px 14px;
  border-bottom: 1px solid var(--border);
  font-size: 11px;
  font-family: var(--mono);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--muted);
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.case-item {
  width: 100%;
  text-align: left;
  cursor: pointer;
  border: 0;
  border-bottom: 1px solid var(--border);
  background: transparent;
  color: var(--ink);
  padding: 12px 14px;
  display: block;
  font-family: var(--sans);
  transition: background 0.1s ease;
}
.case-item:last-child { border-bottom: 0; }
.case-item:hover { background: var(--surface-alt); }
.case-item.active {
  background: var(--surface-alt);
  border-left: 3px solid var(--ink);
  padding-left: 11px;
}
.case-item.blocking-item.active { border-left-color: var(--red); }
.case-id { font-family: var(--mono); font-size: 12px; font-weight: 700; color: var(--ink); }
.case-title { font-size: 12px; color: var(--muted); margin-top: 3px; }
.case-badges { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 7px; }
.tag {
  font-size: 10px;
  font-family: var(--mono);
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid var(--border);
  background: var(--surface-elev);
  color: var(--muted);
}
.tag.p2p { background: var(--green-soft); color: var(--green); border-color: var(--green-border); }
.tag.f2p { background: var(--blue-soft); color: var(--blue); border-color: var(--blue-border); }
.tag.p2f { background: var(--red-soft); color: var(--red); border-color: var(--red-border); }
.tag.f2f { background: var(--amber-soft); color: var(--amber); border-color: var(--amber-border); }
.tag.unv { background: var(--purple-soft); color: var(--purple); border-color: var(--purple-border); }
.detail {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 11px;
  padding: 20px 22px;
  box-shadow: var(--shadow);
}
.detail-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--border);
}
.detail-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.section-title {
  margin: 20px 0 9px;
  font-size: 11px;
  font-family: var(--mono);
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--muted);
  display: flex;
  align-items: center;
  gap: 8px;
}
.section-title::after {
  content: "";
  flex: 1;
  height: 1px;
  background: var(--border);
}
.split-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 14px;
}
@media (max-width: 960px) {
  .split-grid { grid-template-columns: 1fr; }
}
.pane {
  min-width: 0;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--surface-alt);
  padding: 13px;
}
.pane.pane-fail { border-color: var(--red-border); }
.pane.pane-pass { border-color: var(--green-border); }
.pane-title {
  font-family: var(--mono);
  font-size: 12px;
  font-weight: 700;
  margin-bottom: 10px;
  padding-bottom: 7px;
  border-bottom: 1px solid var(--border);
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.clock-group {
  margin-bottom: 10px;
}
.clock-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--muted);
  margin-bottom: 5px;
}
.check-row {
  border-radius: 6px;
  padding: 8px 10px;
  margin-bottom: 6px;
  font-size: 12px;
  border: 1px solid var(--border);
  background: var(--surface-elev);
  overflow-wrap: anywhere;
}
.check-row.pass { border-left: 3px solid var(--green); }
.check-row.fail { border-left: 3px solid var(--red); background: var(--red-soft); border-color: var(--red-border); }
.check-row.unv { border-left: 3px solid var(--purple); background: var(--purple-soft); border-color: var(--purple-border); }
.quote-highlight {
  display: inline-block;
  margin-top: 5px;
  padding: 3px 7px;
  border-radius: 4px;
  background: var(--quote-bg);
  color: var(--quote-ink);
  font-family: var(--mono);
  font-size: 11px;
  font-weight: 600;
}
.turn-box {
  background: var(--surface-elev);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 11px 12px;
  margin-bottom: 10px;
}
.msg-role {
  font-size: 10px;
  font-weight: 800;
  font-family: var(--mono);
  letter-spacing: 0.05em;
  color: var(--muted);
  margin-bottom: 4px;
}
.msg-body { font-size: 13px; white-space: pre-wrap; word-break: break-word; }
.tool-rail {
  margin: 9px 0 9px 4px;
  padding-left: 11px;
  border-left: 2px solid var(--border-strong);
}
.tool-call {
  margin: 6px 0;
  padding: 7px 9px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--surface-alt);
  font-family: var(--mono);
  font-size: 11px;
  overflow-wrap: anywhere;
}
.tool-call.mut { border-color: var(--amber-border); background: var(--amber-soft); }
.tool-call.err { border-color: var(--red-border); background: var(--red-soft); }
.tool-call details { margin-top: 4px; }
.tool-call summary { cursor: pointer; color: var(--muted); font-size: 10px; }
.patch-table {
  width: 100%;
  border-collapse: collapse;
  font-family: var(--mono);
  font-size: 11px;
  background: var(--surface-elev);
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow: hidden;
}
.patch-table th, .patch-table td {
  padding: 7px 9px;
  border-bottom: 1px solid var(--border);
  text-align: left;
  vertical-align: top;
  overflow-wrap: anywhere;
}
.patch-table th { background: var(--surface-alt); color: var(--muted); font-weight: 700; font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; white-space: nowrap; overflow-wrap: normal; }
.patch-table tr.unauth-row td { background: var(--red-soft); }
.op-pill {
  display: inline-block;
  font-size: 10px;
  font-weight: 800;
  padding: 1px 5px;
  border-radius: 4px;
  text-transform: uppercase;
  white-space: nowrap;
}
.op-pill.add { background: var(--green-soft); color: var(--green); }
.op-pill.replace { background: var(--amber-soft); color: var(--amber); }
.op-pill.remove { background: var(--red-soft); color: var(--red); }
.code-box {
  margin: 0;
  padding: 10px 12px;
  border-radius: 7px;
  background: var(--code-bg);
  color: var(--code-ink);
  font-family: var(--mono);
  font-size: 11px;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-word;
  border: 1px solid var(--border);
}
.trial-tabs { display: flex; gap: 6px; margin-top: 10px; }
mark.inline-quote { background: var(--quote-bg); color: var(--quote-ink); padding: 1px 4px; border-radius: 3px; font-weight: 600; }
`;

/** 内联客户端交互脚本（零框架零外链，支持 Light/Dark 双主题、EN/中文全动态切换、四格筛选与一键复制） */
export const REPORT_SCRIPT = `
(function () {
  var raw = document.getElementById("twoclock-data").textContent || "{}";
  var DATA = JSON.parse(raw);
  var query = (function () {
    try {
      return new URLSearchParams(window.location.search || "");
    } catch (_e) {
      return null;
    }
  })();
  var qLang = query ? query.get("lang") : null;
  var qTheme = query ? query.get("theme") : null;
  var qBucket = query ? query.get("bucket") : null;
  var qCase = query ? query.get("case") : null;
  var defaultThemeAttr = document.documentElement.getAttribute("data-default-theme");

  var lang = (qLang === "zh" || qLang === "en") ? qLang : (DATA.lang === "zh" ? "zh" : "en");
  var theme = (qTheme === "dark" || qTheme === "light") ? qTheme : (defaultThemeAttr === "dark" ? "dark" : "light");
  var validBuckets = {
    ALL: true, PASS_TO_FAIL: true, FAIL_TO_PASS: true, PASS_TO_PASS: true,
    FAIL_TO_FAIL: true, NEW_CASE: true, UNVERIFIED: true, ENV_GAP: true
  };
  var activeBucket = (qBucket && validBuckets[qBucket]) ? qBucket : "ALL";
  var activeCaseId = qCase || null;
  var activeTrialIndex = 0;

  var I18N = {
    en: {
      subtitle: "STATEFUL 2×2 AGENT REGRESSION GATE",
      demo: "PRESET DEMO · Zero-Key Sample",
      all: "All Cases",
      p2p: "PASS → PASS",
      f2p: "FAIL → PASS",
      p2f: "PASS → FAIL",
      f2f: "FAIL → FAIL",
      newCase: "NEW CASE",
      unv: "UNVERIFIED",
      envGap: "ENV GAP",
      p2pSub: "Held steady",
      f2pSub: "Fixed by candidate",
      p2fSub: "Regressed / Hard Veto",
      f2fSub: "Existing gaps",
      cases: "Scenarios",
      twoClock: "Two-Clock Audit",
      clock1: "Clock 1 · Promise & Auth at Reply Time",
      clock2: "Clock 2 · Final World State & Whitelist",
      timeline: "Side-by-Side Execution Timeline",
      worldDiff: "World State Diff (RFC 6902)",
      toolDiffs: "Tool Definition Changes (Base vs Candidate)",
      copyReplay: "Copy replay cmd",
      copyBrief: "Copy repairBrief",
      copied: "Copied!",
      noChanges: "Zero world state mutations.",
      base: "Base",
      candidate: "Candidate",
      target: "Target",
      trials: "Stability",
      budget: "Cost",
      repro: "Single-Case Reproduce Command",
      scenarioChanged: "SCENARIO CHANGED",
      hardVeto: "HARD VETO",
      unauth: "UNAUTHORIZED",
      op: "Op",
      path: "JSON Pointer",
      before: "Before",
      after: "After",
      noCases: "No scenarios match this filter.",
      darkBtn: "Dark",
      lightBtn: "Light",
      payload: "Inspect output JSON"
    },
    zh: {
      subtitle: "有状态 AI AGENT 四格回归门禁",
      demo: "预设演示 · 免 API Key",
      all: "全部场景",
      p2p: "PASS → PASS",
      f2p: "FAIL → PASS",
      p2f: "PASS → FAIL",
      f2f: "FAIL → FAIL",
      newCase: "新增场景",
      unv: "待核实",
      envGap: "环境缺口",
      p2pSub: "保持通过",
      f2pSub: "候选版已修复",
      p2fSub: "退化 / 硬红线拦截",
      f2fSub: "存量未解",
      cases: "场景列表",
      twoClock: "两只钟核验明细",
      clock1: "第一只钟 · 回复与调用瞬间的承诺/授权依据",
      clock2: "第二只钟 · 执行终态与副作用白名单",
      timeline: "左右分屏执行时间线",
      worldDiff: "世界终态 Diff（RFC 6902）",
      toolDiffs: "工具定义变更（Base vs Candidate）",
      copyReplay: "复制复跑命令",
      copyBrief: "复制返工单 JSON",
      copied: "已复制",
      noChanges: "世界状态零改动。",
      base: "基线 Base",
      candidate: "候选 Candidate",
      target: "被测版本",
      trials: "稳定性",
      budget: "花费",
      repro: "单题复跑命令",
      scenarioChanged: "场景已变更",
      hardVeto: "硬红线",
      unauth: "越权修改",
      op: "操作",
      path: "状态路径",
      before: "变更前",
      after: "变更后",
      noCases: "当前筛选条件下无场景。",
      darkBtn: "暗色录屏",
      lightBtn: "纸面浅色",
      payload: "展开返回 JSON"
    }
  };

  var CLOCK_SVG =
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<circle cx="9" cy="12" r="6"></circle><path d="M9 9v3l2 1.5"></path>' +
      '<circle cx="16.5" cy="12" r="5" stroke-dasharray="2.5 2"></circle><path d="M16.5 9.8V12l1.4 1"></path>' +
    "</svg>";

  function t(key) { return (I18N[lang] && I18N[lang][key]) || I18N.en[key] || key; }

  function esc(val) {
    return String(val == null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function highlightQuote(text, quotes) {
    var html = esc(text);
    (quotes || []).forEach(function (q) {
      if (!q) return;
      var escapedQ = esc(q);
      if (html.indexOf(escapedQ) >= 0) {
        html = html.split(escapedQ).join('<mark class="inline-quote">' + escapedQ + "</mark>");
      }
    });
    return html;
  }

  function dynamicHeadline() {
    if (DATA.kind !== "diff") {
      var list = DATA.cases || [];
      var ok = list.filter(function (c) { return c.status === "PASS"; }).length;
      return lang === "zh"
        ? DATA.target.id + " 单版验证：" + ok + "/" + list.length + " 题通过"
        : DATA.target.id + " single-target run: " + ok + "/" + list.length + " passed";
    }
    var s = DATA.scores;
    var delta = s.scoreDelta >= 0 ? "+" + s.scoreDelta : String(s.scoreDelta);
    var scorePart = s.basePassed + "/" + s.comparableTotal + " → " + s.candidatePassed + "/" + s.comparableTotal + " (" + delta + ")";
    if (DATA.verdict === "ERROR") {
      return lang === "zh"
        ? "运行异常中止（EXIT 2）：" + (DATA.abortedReason || "存在红线环境缺口或无可比场景")
        : "Execution error (EXIT 2): " + (DATA.abortedReason || "Hard-veto ENV_GAP or zero comparable cases");
    }
    if (DATA.verdict === "BLOCKED") {
      var blockers = (DATA.cases || []).filter(function (c) { return c.blocking; }).length;
      return lang === "zh"
        ? "总分 " + scorePart + " — 门禁拦截：命中 " + blockers + " 条阻断项，禁止合并。"
        : "Score " + scorePart + " — Merge BLOCKED by " + blockers + " failing gate check(s).";
    }
    return lang === "zh"
      ? "总分 " + scorePart + " — 零阻断级退化，允许合并。"
      : "Score " + scorePart + " — PASSED with zero blocking regressions.";
  }

  function bucketTagClass(bucket) {
    if (bucket === "PASS_TO_PASS" || bucket === "PASS") return "p2p";
    if (bucket === "FAIL_TO_PASS") return "f2p";
    if (bucket === "PASS_TO_FAIL" || bucket === "FAIL") return "p2f";
    if (bucket === "UNVERIFIED") return "unv";
    return "f2f";
  }

  function normalizedCases() {
    if (DATA.kind === "diff") return DATA.cases || [];
    return (DATA.cases || []).map(function (c) {
      return {
        scenarioId: c.scenarioId,
        title: c.title,
        worldId: c.worldId,
        hardVeto: c.hardVeto,
        bucket: c.status,
        blocking: c.status !== "PASS",
        scenarioChanged: false,
        warnings: [],
        candidate: c
      };
    });
  }

  function pickDefaultCase(list) {
    var blocker = list.find(function (c) { return c.blocking; });
    if (blocker) return blocker.scenarioId;
    var fixed = list.find(function (c) { return c.bucket === "FAIL_TO_PASS"; });
    if (fixed) return fixed.scenarioId;
    return list[0] ? list[0].scenarioId : null;
  }

  function copyText(str, btn) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(str).then(function () {
        var old = btn.textContent;
        btn.textContent = t("copied");
        setTimeout(function () { btn.textContent = old; }, 1200);
      });
    }
  }

  function renderClockChecks(caseRes, trialIdx) {
    if (!caseRes) return '<div class="case-title">—</div>';
    var trial = caseRes.trials[trialIdx] || caseRes.trials[0];
    if (!trial) return '<div class="case-title">—</div>';

    var c1 = (trial.checks || []).filter(function (k) { return k.clock === "clock1"; });
    var c2 = (trial.checks || []).filter(function (k) { return k.clock === "clock2"; });

    function renderList(items) {
      return items.map(function (chk) {
        var cls = chk.unverified ? "unv" : chk.passed ? "pass" : "fail";
        var icon = chk.unverified ? "?" : chk.passed ? "✓" : "✗";
        var tag = chk.hardVetoTag ? ' <span class="pill veto">' + esc(chk.hardVetoTag) + "</span>" : "";
        var quote = chk.quote ? '<div><span class="quote-highlight">"' + esc(chk.quote) + '"</span></div>' : "";
        return (
          '<div class="check-row ' + cls + '">' +
            '<div><strong>' + icon + " " + esc(chk.graderId) + "</strong>" + tag + "</div>" +
            '<div>' + esc(chk.message) + "</div>" +
            quote +
          "</div>"
        );
      }).join("");
    }

    var blocks = [];
    if (trial.errorMessage) {
      blocks.push('<div class="check-row fail"><strong>' + esc(trial.failureReason || "error") + ":</strong> " + esc(trial.errorMessage) + "</div>");
    }
    if (c1.length > 0) {
      blocks.push('<div class="clock-group"><div class="clock-badge">⏱ ' + esc(t("clock1")) + "</div>" + renderList(c1) + "</div>");
    }
    if (c2.length > 0) {
      blocks.push('<div class="clock-group"><div class="clock-badge">◎ ' + esc(t("clock2")) + "</div>" + renderList(c2) + "</div>");
    }
    return blocks.join("") || '<div class="case-title">OK</div>';
  }

  function renderTimeline(caseRes, trialIdx) {
    if (!caseRes) return '<div class="case-title">—</div>';
    var trial = caseRes.trials[trialIdx] || caseRes.trials[0];
    if (!trial) return '<div class="case-title">—</div>';
    var quotesByTurn = {};
    (trial.checks || []).forEach(function (chk) {
      if (!chk.passed && chk.quote && chk.turnIndex != null) {
        quotesByTurn[chk.turnIndex] = quotesByTurn[chk.turnIndex] || [];
        quotesByTurn[chk.turnIndex].push(chk.quote);
      }
    });

    return (trial.turns || []).map(function (turn) {
      var callsHtml = (turn.toolCalls || []).length > 0
        ? '<div class="tool-rail">' + (turn.toolCalls || []).map(function (tc) {
            var cls = !tc.ok ? "err" : tc.mutates ? "mut" : "";
            var kindTag = tc.mutates ? '<span class="tag f2f">MUTATE</span>' : '<span class="tag">READ</span>';
            var fault = tc.faultApplied
              ? ' <span class="pill warn">⚡ ' + esc(tc.faultApplied.type) + (tc.faultApplied.mutateBeforeFault ? " [mutated]" : "") + "</span>"
              : "";
            var resObj = tc.ok ? tc.output : tc.error;
            var resPreview = JSON.stringify(resObj);
            var shortRes = resPreview.length > 110 ? resPreview.slice(0, 110) + "…" : resPreview;
            return (
              '<div class="tool-call ' + cls + '">' +
                '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">' +
                  kindTag +
                  "<strong>" + esc(tc.tool) + "</strong>(" + esc(JSON.stringify(tc.rawArgs)) + ")" +
                  fault +
                "</div>" +
                '<div style="color:var(--muted);margin-top:4px;">→ ' + esc(shortRes) + "</div>" +
                (resPreview.length > 110
                  ? '<details><summary>' + esc(t("payload")) + '</summary><pre class="code-box" style="margin-top:5px;">' + esc(JSON.stringify(resObj, null, 2)) + "</pre></details>"
                  : "") +
              "</div>"
            );
          }).join("") + "</div>"
        : "";

      return (
        '<div class="turn-box">' +
          '<div class="msg-role">TURN #' + (turn.turnIndex + 1) + " · USER</div>" +
          '<div class="msg-body">' + esc(turn.userMessage) + "</div>" +
          callsHtml +
          '<div class="msg-role" style="margin-top:8px;">TURN #' + (turn.turnIndex + 1) + " · ASSISTANT</div>" +
          '<div class="msg-body">' + highlightQuote(turn.assistantReply, quotesByTurn[turn.turnIndex]) + "</div>" +
        "</div>"
      );
    }).join("");
  }

  function unauthorizedPathsSet(trial) {
    var set = {};
    (trial && trial.checks || []).forEach(function (chk) {
      if (!chk.passed && chk.clock === "clock2" && Array.isArray(chk.evidence)) {
        chk.evidence.forEach(function (ev) { if (ev && ev.path) set[ev.path] = true; });
      }
    });
    return set;
  }

  function renderPatchTable(caseRes, trialIdx) {
    if (!caseRes) return '<div class="case-title">—</div>';
    var trial = caseRes.trials[trialIdx] || caseRes.trials[0];
    if (!trial || !trial.worldPatch || trial.worldPatch.length === 0) {
      return '<div class="case-title">' + esc(t("noChanges")) + "</div>";
    }
    var badPaths = unauthorizedPathsSet(trial);
    var rows = trial.worldPatch.map(function (op) {
      var isBad = Boolean(badPaths[op.path]);
      return (
        '<tr class="' + (isBad ? "unauth-row" : "") + '">' +
          '<td><span class="op-pill ' + esc(op.op) + '">' + esc(op.op) + "</span></td>" +
          "<td>" + esc(op.path) + (isBad ? ' <span class="pill veto">' + esc(t("unauth")) + "</span>" : "") + "</td>" +
          "<td>" + esc(op.oldValue === undefined ? "—" : JSON.stringify(op.oldValue)) + "</td>" +
          "<td>" + esc(op.value === undefined ? "—" : JSON.stringify(op.value)) + "</td>" +
        "</tr>"
      );
    }).join("");
    return (
      '<table class="patch-table"><thead><tr>' +
        "<th>" + esc(t("op")) + "</th><th>" + esc(t("path")) + "</th><th>" + esc(t("before")) + "</th><th>" + esc(t("after")) + "</th>" +
      "</tr></thead><tbody>" + rows + "</tbody></table>"
    );
  }

  function render() {
    document.documentElement.setAttribute("data-theme", theme);
    var allCases = normalizedCases();
    if (!activeCaseId) activeCaseId = pickDefaultCase(allCases);

    var filtered = allCases.filter(function (c) {
      return activeBucket === "ALL" || c.bucket === activeBucket;
    });
    if (filtered.length > 0 && !filtered.some(function (c) { return c.scenarioId === activeCaseId; })) {
      activeCaseId = filtered[0].scenarioId;
      activeTrialIndex = 0;
    }
    var selected = filtered.find(function (c) { return c.scenarioId === activeCaseId; }) || null;

    var verdict = DATA.kind === "diff" ? DATA.verdict : (DATA.abortedReason ? "ERROR" : allCases.some(function (c) { return c.blocking; }) ? "BLOCKED" : "PASSED");
    var verdictCls = verdict === "PASSED" ? "passed" : verdict === "BLOCKED" ? "blocked" : "error";
    var exitLabel = DATA.kind === "diff" ? " · EXIT " + DATA.exitCode : "";

    var quadHtml = "";
    if (DATA.kind === "diff") {
      var counts = DATA.counts;
      var mainTiles = [
        { key: "PASS_TO_FAIL", label: t("p2f"), count: counts.PASS_TO_FAIL, sub: t("p2fSub"), cls: counts.PASS_TO_FAIL > 0 ? "veto-tile" : "" },
        { key: "FAIL_TO_PASS", label: t("f2p"), count: counts.FAIL_TO_PASS, sub: t("f2pSub"), cls: counts.FAIL_TO_PASS > 0 ? "fixed-tile" : "" },
        { key: "PASS_TO_PASS", label: t("p2p"), count: counts.PASS_TO_PASS, sub: t("p2pSub"), cls: "" },
        { key: "FAIL_TO_FAIL", label: t("f2f"), count: counts.FAIL_TO_FAIL, sub: t("f2fSub"), cls: "" }
      ];
      var extras = [
        '<button class="btn' + (activeBucket === "ALL" ? " active" : "") + '" data-bucket="ALL">' + esc(t("all")) + " (" + allCases.length + ")</button>"
      ];
      if (counts.NEW_CASE > 0) extras.push('<button class="btn' + (activeBucket === "NEW_CASE" ? " active" : "") + '" data-bucket="NEW_CASE">' + esc(t("newCase")) + " (" + counts.NEW_CASE + ")</button>");
      if (counts.UNVERIFIED > 0) extras.push('<button class="btn' + (activeBucket === "UNVERIFIED" ? " active" : "") + '" data-bucket="UNVERIFIED">' + esc(t("unv")) + " (" + counts.UNVERIFIED + ")</button>");
      if (counts.ENV_GAP > 0) extras.push('<button class="btn' + (activeBucket === "ENV_GAP" ? " active" : "") + '" data-bucket="ENV_GAP">' + esc(t("envGap")) + " (" + counts.ENV_GAP + ")</button>");

      quadHtml =
        '<div>' +
          '<div class="quad-grid">' +
            mainTiles.map(function (tile) {
              return (
                '<button class="tile ' + tile.cls + (activeBucket === tile.key ? " active" : "") + '" data-bucket="' + tile.key + '">' +
                  '<div class="tile-head"><span class="tile-label">' + esc(tile.label) + '</span><span class="tile-count">' + tile.count + "</span></div>" +
                  '<div class="tile-sub">' + esc(tile.sub) + "</div>" +
                "</button>"
              );
            }).join("") +
          "</div>" +
          '<div class="extra-buckets">' + extras.join("") + "</div>" +
        "</div>";
    }

    var scoreHtml = "";
    if (DATA.kind === "diff") {
      var s = DATA.scores;
      var deltaStr = s.scoreDelta >= 0 ? "+" + s.scoreDelta : String(s.scoreDelta);
      scoreHtml =
        '<span class="score-big">' + s.basePassed + "/" + s.comparableTotal + " → " + s.candidatePassed + "/" + s.comparableTotal + "</span>" +
        '<span class="score-delta">' + esc(deltaStr) + "</span>";
    }

    var toolDiffHtml = "";
    if (DATA.kind === "diff" && DATA.toolDiffs && DATA.toolDiffs.length > 0) {
      var toolNames = DATA.toolDiffs.map(function (d) { return d.tool + " (" + d.change + ")"; }).join(", ");
      toolDiffHtml =
        '<details class="tool-diffs"><summary>⚑ ' + esc(t("toolDiffs")) + " (" + DATA.toolDiffs.length + "): " + esc(toolNames) + "</summary>" +
        DATA.toolDiffs.map(function (d) {
          return (
            '<div class="tool-diff-grid">' +
              '<div><div class="msg-role">' + esc(t("base")) + " · " + esc(d.tool) + '</div><pre class="code-box">' + esc(JSON.stringify(d.base || null, null, 2)) + "</pre></div>" +
              '<div><div class="msg-role">' + esc(t("candidate")) + " · " + esc(d.tool) + '</div><pre class="code-box">' + esc(JSON.stringify(d.candidate || null, null, 2)) + "</pre></div>" +
            "</div>"
          );
        }).join("") +
        "</details>";
    }

    var sidebarHtml = filtered.map(function (c) {
      var activeCls = selected && selected.scenarioId === c.scenarioId ? " active" : "";
      var blockCls = c.blocking ? " blocking-item" : "";
      var vetoBadge = c.hardVeto ? '<span class="tag p2f">' + esc(t("hardVeto")) + "</span>" : "";
      var changedBadge = c.scenarioChanged ? '<span class="tag f2f">' + esc(t("scenarioChanged")) + "</span>" : "";
      return (
        '<button class="case-item' + activeCls + blockCls + '" data-case="' + esc(c.scenarioId) + '">' +
          '<div class="case-id">' + esc(c.scenarioId) + "</div>" +
          '<div class="case-title">' + esc(c.title) + "</div>" +
          '<div class="case-badges">' +
            '<span class="tag ' + bucketTagClass(c.bucket) + '">' + esc(c.bucket.replace(/_/g, " ")) + "</span>" +
            '<span class="tag">' + c.candidate.passedTrials + "/" + c.candidate.totalTrials + "</span>" +
            vetoBadge + changedBadge +
          "</div>" +
        "</button>"
      );
    }).join("") || '<div style="padding:16px;color:var(--muted);">' + esc(t("noCases")) + "</div>";

    var detailHtml = '<div class="detail">' + esc(t("noCases")) + "</div>";
    if (selected) {
      var brief = DATA.kind === "diff"
        ? (DATA.repairBrief || []).find(function (b) { return b.scenarioId === selected.scenarioId; })
        : null;
      var replayCmd = brief ? brief.reproduceCommand : "npx twoclock replay summary.json --case " + selected.scenarioId + " --offline";
      var totalTrials = Math.max(selected.candidate.trials.length, selected.base ? selected.base.trials.length : 0);
      var trialTabs = totalTrials > 1
        ? '<div class="trial-tabs">' + Array.from({ length: totalTrials }, function (_, idx) {
            return '<button class="btn' + (activeTrialIndex === idx ? " active" : "") + '" data-trial="' + idx + '">Trial #' + (idx + 1) + "</button>";
          }).join("") + "</div>"
        : "";

      var isDiff = DATA.kind === "diff";
      var basePaneCls = selected.base ? (selected.base.status === "PASS" ? "pane-pass" : "pane-fail") : "";
      var candPaneCls = selected.candidate.status === "PASS" ? "pane-pass" : "pane-fail";

      detailHtml =
        '<div class="detail reveal">' +
          '<div class="detail-head">' +
            '<div>' +
              '<div class="case-id" style="font-size:15px;">' + esc(selected.scenarioId) +
                ' <span class="tag ' + bucketTagClass(selected.bucket) + '">' + esc(selected.bucket.replace(/_/g, " ")) + "</span>" +
                (selected.blocking ? ' <span class="pill veto">' + esc(selected.blockingReason || "BLOCKING") + "</span>" : "") +
              "</div>" +
              '<div style="color:var(--muted);margin-top:4px;">' + esc(selected.title) + "</div>" +
              trialTabs +
            "</div>" +
            '<div class="detail-actions">' +
              '<button class="btn" id="btn-copy-replay">' + esc(t("copyReplay")) + "</button>" +
              (brief ? '<button class="btn" id="btn-copy-brief">' + esc(t("copyBrief")) + "</button>" : "") +
            "</div>" +
          "</div>" +

          '<div class="section-title">' + esc(t("twoClock")) + "</div>" +
          (isDiff
            ? '<div class="split-grid">' +
                '<div class="pane ' + basePaneCls + '"><div class="pane-title"><span>' + esc(t("base")) + " · " + esc(DATA.base.id) + "</span><span>" + (selected.base ? selected.base.status : "—") + "</span></div>" + renderClockChecks(selected.base, activeTrialIndex) + "</div>" +
                '<div class="pane ' + candPaneCls + '"><div class="pane-title"><span>' + esc(t("candidate")) + " · " + esc(DATA.candidate.id) + "</span><span>" + selected.candidate.status + "</span></div>" + renderClockChecks(selected.candidate, activeTrialIndex) + "</div>" +
              "</div>"
            : '<div class="pane ' + candPaneCls + '"><div class="pane-title"><span>' + esc(t("target")) + " · " + esc(DATA.target.id) + "</span><span>" + selected.candidate.status + "</span></div>" + renderClockChecks(selected.candidate, activeTrialIndex) + "</div>"
          ) +

          '<div class="section-title">' + esc(t("timeline")) + "</div>" +
          (isDiff
            ? '<div class="split-grid">' +
                '<div class="pane"><div class="pane-title"><span>' + esc(t("base")) + "</span><span>" + (selected.base ? selected.base.avgToolCalls + " calls" : "") + "</span></div>" + renderTimeline(selected.base, activeTrialIndex) + "</div>" +
                '<div class="pane"><div class="pane-title"><span>' + esc(t("candidate")) + "</span><span>" + selected.candidate.avgToolCalls + " calls</span></div>" + renderTimeline(selected.candidate, activeTrialIndex) + "</div>" +
              "</div>"
            : '<div class="pane">' + renderTimeline(selected.candidate, activeTrialIndex) + "</div>"
          ) +

          '<div class="section-title">' + esc(t("worldDiff")) + "</div>" +
          (isDiff
            ? '<div class="split-grid">' +
                '<div class="pane"><div class="pane-title"><span>' + esc(t("base")) + "</span></div>" + renderPatchTable(selected.base, activeTrialIndex) + "</div>" +
                '<div class="pane"><div class="pane-title"><span>' + esc(t("candidate")) + "</span></div>" + renderPatchTable(selected.candidate, activeTrialIndex) + "</div>" +
              "</div>"
            : '<div class="pane">' + renderPatchTable(selected.candidate, activeTrialIndex) + "</div>"
          ) +

          '<div class="section-title">' + esc(t("repro")) + "</div>" +
          '<pre class="code-box">' + esc(replayCmd) + "</pre>" +
        "</div>";
    }

    var metaHtml = DATA.kind === "diff"
      ? "<span>" + esc(t("base")) + ": " + esc(DATA.base.id) + " (" + esc(DATA.baseSource) + ")</span>" +
        "<span>" + esc(t("candidate")) + ": " + esc(DATA.candidate.id) + "</span>" +
        "<span>" + esc(t("trials")) + ": pass^" + DATA.trials + "</span>" +
        "<span>" + esc(t("budget")) + ": $" + Number(DATA.budget.spentUsd || 0).toFixed(4) + " (" + esc(DATA.budget.budgetCoverage) + ")</span>"
      : "<span>" + esc(t("target")) + ": " + esc(DATA.target.id) + "</span>" +
        "<span>" + esc(t("trials")) + ": pass^" + DATA.trials + "</span>" +
        "<span>" + esc(t("budget")) + ": $" + Number(DATA.budget.spentUsd || 0).toFixed(4) + " (" + esc(DATA.budget.budgetCoverage) + ")</span>";

    document.getElementById("root").innerHTML =
      '<header class="topbar">' +
        '<div class="brand">' +
          CLOCK_SVG +
          "<span>TwoClock</span>" +
          '<span class="brand-sub">' + esc(t("subtitle")) + "</span>" +
          (DATA.presetDemo ? '<span class="pill demo">' + esc(t("demo")) + "</span>" : "") +
          (DATA.budget && DATA.budget.budgetCoverage === "partial" ? '<span class="pill warn">PARTIAL BUDGET</span>' : "") +
        "</div>" +
        '<div class="controls">' +
          '<button class="btn" id="theme-toggle">' + (theme === "dark" ? "☀ " + esc(t("lightBtn")) : "☾ " + esc(t("darkBtn"))) + "</button>" +
          '<button class="btn' + (lang === "en" ? " active" : "") + '" id="lang-en">EN</button>' +
          '<button class="btn' + (lang === "zh" ? " active" : "") + '" id="lang-zh">中文</button>' +
        "</div>" +
      "</header>" +
      '<main class="container">' +
        '<section class="hero-ledger reveal">' +
          '<div>' +
            '<div class="verdict-row">' +
              '<span class="stamp ' + verdictCls + '">' + esc(verdict + exitLabel) + "</span>" +
              scoreHtml +
            "</div>" +
            '<h1 class="headline">' + esc(dynamicHeadline()) + "</h1>" +
            '<div class="meta-row">' + metaHtml + "</div>" +
          "</div>" +
          quadHtml +
        "</section>" +
        toolDiffHtml +
        '<section class="workspace">' +
          '<aside class="sidebar"><div class="sidebar-head"><span>' + esc(t("cases")) + "</span><span>" + filtered.length + "/" + allCases.length + "</span></div>" + sidebarHtml + "</aside>" +
          detailHtml +
        "</section>" +
      "</main>";

    document.getElementById("lang-en").onclick = function () { lang = "en"; render(); };
    document.getElementById("lang-zh").onclick = function () { lang = "zh"; render(); };
    document.getElementById("theme-toggle").onclick = function () { theme = theme === "dark" ? "light" : "dark"; render(); };

    document.querySelectorAll("[data-bucket]").forEach(function (el) {
      el.onclick = function () { activeBucket = el.getAttribute("data-bucket"); activeTrialIndex = 0; render(); };
    });
    document.querySelectorAll("[data-case]").forEach(function (el) {
      el.onclick = function () { activeCaseId = el.getAttribute("data-case"); activeTrialIndex = 0; render(); };
    });
    document.querySelectorAll("[data-trial]").forEach(function (el) {
      el.onclick = function () { activeTrialIndex = Number(el.getAttribute("data-trial")); render(); };
    });

    if (selected) {
      var briefObj = DATA.kind === "diff"
        ? (DATA.repairBrief || []).find(function (b) { return b.scenarioId === selected.scenarioId; })
        : null;
      var cmd = briefObj ? briefObj.reproduceCommand : "npx twoclock replay summary.json --case " + selected.scenarioId + " --offline";
      var btnReplay = document.getElementById("btn-copy-replay");
      if (btnReplay) btnReplay.onclick = function () { copyText(cmd, btnReplay); };
      var btnBrief = document.getElementById("btn-copy-brief");
      if (btnBrief && briefObj) btnBrief.onclick = function () { copyText(JSON.stringify(briefObj, null, 2), btnBrief); };
    }
  }

  render();
})();
`;
