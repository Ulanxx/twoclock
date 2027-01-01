import { describe, expect, it } from "vitest";
import { createDemoAdapter } from "../../src/adapters/demo.js";
import { runDiffSuite } from "../../src/core/runner.js";
import { rescheduleAsyncScenarios } from "../../src/examples/reschedule-async.js";
import { buildSingleFileReportHtml, escapeJsonForHtmlScript } from "../../src/report/build-report.js";

describe("single-file bilingual HTML report", () => {
  it("escapes script-closing sequences and XSS payloads safely", () => {
    const escaped = escapeJsonForHtmlScript({
      reply: '</script><img src=x onerror="alert(1)">',
    });
    expect(escaped).not.toContain("</script>");
    expect(escaped).toContain("\\u003c/script\\u003e");
  });

  it("produces a zero-external-dependency self-contained HTML report with EN/ZH toggle", async () => {
    const diff = await runDiffSuite({
      base: { kind: "live", adapter: createDemoAdapter({ variant: "base" }) },
      candidate: createDemoAdapter({ variant: "candidate" }),
      scenarios: rescheduleAsyncScenarios,
      lang: "en",
      trials: 1,
    });

    const html = buildSingleFileReportHtml(diff);
    expect(html).toContain("<!doctype html>");
    expect(html).toContain('id="twoclock-data"');
    expect(html).toContain("TwoClock");
    expect(html).toContain("inquiry-no-mutate");
    expect(html).toContain("URLSearchParams");
    expect(html).toContain("data-default-theme");
    // 严格校验零外部 CDN / 远程脚本 / 远程字体链接
    expect(html).not.toMatch(/<script[^>]+src=/i);
    expect(html).not.toMatch(/<link[^>]+href=["']https?:/i);
    // 保持轻量单文件体积
    expect(Buffer.byteLength(html, "utf8")).toBeLessThan(120 * 1024);
  });
});
