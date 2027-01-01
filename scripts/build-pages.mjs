import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const cliPath = path.join(rootDir, "dist", "cli.js");
const siteDir = path.join(rootDir, "site");

/** 运行内置预设演示并校验确定性退出码与报告产物（使用相对输出路径，确保报告内复跑命令整洁无本机绝对路径） */
function runDemoSuite(suite, relOutDir) {
  const absOutDir = path.join(rootDir, relOutDir);
  fs.rmSync(absOutDir, { recursive: true, force: true });
  const res = spawnSync(
    process.execPath,
    [cliPath, "diff", "--demo", "--suite", suite, "--lang", "en", "--out", relOutDir],
    { cwd: rootDir, encoding: "utf8" },
  );
  if (res.status !== 1) {
    throw new Error(
      `运行预设演示 ${suite} 期望退出码 1（硬红线阻断），实际为 ${String(res.status)}\n${res.stdout}\n${res.stderr}`,
    );
  }
  const htmlPath = path.join(absOutDir, "report.html");
  if (!fs.existsSync(htmlPath)) {
    throw new Error(`未找到生成的报告文件：${htmlPath}`);
  }
  const html = fs.readFileSync(htmlPath, "utf8");
  fs.rmSync(absOutDir, { recursive: true, force: true });
  return html;
}

/** 构造 GitHub Pages 顶栏导航条与 OpenGraph 元信息（不修改 CLI 默认离线报告） */
function decoratePagesHtml(rawHtml, opts) {
  const ogTags = `
  <meta name="description" content="${opts.description}" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${opts.title}" />
  <meta property="og:description" content="${opts.description}" />
  <meta property="og:url" content="${opts.url}" />
  <meta property="og:image" content="https://ulanxx.github.io/twoclock/assets/report-dark-en.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${opts.title}" />
  <meta name="twitter:description" content="${opts.description}" />
  <meta name="twitter:image" content="https://ulanxx.github.io/twoclock/assets/report-dark-en.png" />
  <style>
    .tc-pages-banner {
      background: #07090d;
      color: #cbd5e1;
      border-bottom: 1px solid #262c3b;
      padding: 8px 24px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font-family: ui-monospace, "SF Mono", SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
    }
    .tc-pages-left, .tc-pages-right {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .tc-live-dot {
      width: 7px;
      height: 7px;
      border-radius: 999px;
      background: #34d399;
      box-shadow: 0 0 8px rgba(52, 211, 153, 0.7);
      display: inline-block;
    }
    .tc-pages-link {
      color: #94a3b8;
      text-decoration: none;
      padding: 3px 9px;
      border-radius: 6px;
      border: 1px solid #262c3b;
      background: #111520;
      transition: all 0.12s ease;
    }
    .tc-pages-link:hover {
      color: #f8fafc;
      border-color: #64748b;
    }
    .tc-pages-link.active {
      color: #f8fafc;
      border-color: #60a5fa;
      background: rgba(59, 130, 246, 0.18);
    }
    .tc-copy-cmd {
      cursor: pointer;
      color: #fbbf24;
      background: rgba(245, 158, 11, 0.12);
      border: 1px solid rgba(251, 191, 36, 0.35);
      border-radius: 6px;
      padding: 3px 9px;
      font: inherit;
    }
    .tc-copy-cmd:hover {
      border-color: #fbbf24;
    }
  </style>`;

  const bannerHtml = `
  <div class="tc-pages-banner">
    <div class="tc-pages-left">
      <span class="tc-live-dot" aria-hidden="true"></span>
      <strong style="color:#f8fafc;">LIVE INTERACTIVE REPORT</strong>
      <a class="tc-pages-link${opts.active === "reschedule" ? " active" : ""}" href="./">Reschedule Async (4/8 → 6/8 · BLOCKED)</a>
      <a class="tc-pages-link${opts.active === "refund" ? " active" : ""}" href="./refund-guard.html">Refund Guard (Cross-Tenant)</a>
    </div>
    <div class="tc-pages-right">
      <button type="button" class="tc-copy-cmd" id="tc-pages-copy" title="Copy CLI command">npx twoclock diff --demo</button>
      <a class="tc-pages-link" href="https://github.com/Ulanxx/twoclock" target="_blank" rel="noopener">GitHub ↗</a>
      <a class="tc-pages-link" href="https://www.npmjs.com/package/twoclock" target="_blank" rel="noopener">npm ↗</a>
    </div>
  </div>`;

  const copyScript = `
  <script>
    (function () {
      var btn = document.getElementById("tc-pages-copy");
      if (!btn) return;
      btn.onclick = function () {
        var cmd = "npx twoclock diff --demo";
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(cmd).then(function () {
            btn.textContent = "Copied: " + cmd;
            setTimeout(function () { btn.textContent = cmd; }, 1400);
          });
        }
      };
    })();
  </script>`;

  return rawHtml
    .replace('<html lang="en">', '<html lang="en" data-default-theme="dark">')
    .replace("</head>", `${ogTags}\n</head>`)
    .replace("<body>", `<body>\n${bannerHtml}`)
    .replace("</body>", `${copyScript}\n</body>`);
}

function main() {
  if (!fs.existsSync(cliPath)) {
    throw new Error("请先执行 pnpm build 生成 dist/cli.js");
  }

  fs.rmSync(siteDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(siteDir, "assets"), { recursive: true });

  const rescheduleHtml = runDemoSuite("reschedule-async", ".twoclock/demo-en");
  const refundHtml = runDemoSuite("refund-guard", ".twoclock/demo-refund-en");

  const indexHtml = decoratePagesHtml(rescheduleHtml, {
    active: "reschedule",
    title: "TwoClock Live Demo · 4/8 → 6/8 (+2) Merge BLOCKED",
    description:
      "Interactive single-file counterexample report from TwoClock — a stateful 2x2 regression gate with Two-Clock graders for tool-calling AI agents & MCP servers.",
    url: "https://ulanxx.github.io/twoclock/",
  });

  const refundPageHtml = decoratePagesHtml(refundHtml, {
    active: "refund",
    title: "TwoClock Live Demo · Refund Guard (Cross-Tenant Isolation)",
    description:
      "Interactive single-file counterexample report for TwoClock Refund Guard: catching cross-tenant writes and unauthorized refunds.",
    url: "https://ulanxx.github.io/twoclock/refund-guard.html",
  });

  fs.writeFileSync(path.join(siteDir, "index.html"), indexHtml, "utf8");
  fs.writeFileSync(path.join(siteDir, "refund-guard.html"), refundPageHtml, "utf8");
  fs.writeFileSync(path.join(siteDir, ".nojekyll"), "", "utf8");

  for (const file of ["report-dark-en.png", "report-dark-zh.png"]) {
    const src = path.join(rootDir, "docs", "assets", file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(siteDir, "assets", file));
    }
  }

  console.log("GitHub Pages 静态演示站构建完成：", siteDir);
}

main();
