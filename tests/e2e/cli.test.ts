import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const cliEntry = path.join(repoRoot, "dist/cli.js");

function runCli(args: string[], cwd: string) {
  return spawnSync(process.execPath, [cliEntry, ...args], {
    cwd,
    encoding: "utf8",
    env: {
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? "",
      NO_COLOR: "1",
    },
  });
}

describe("twoclock CLI end-to-end", () => {
  beforeAll(() => {
    if (!fs.existsSync(cliEntry)) {
      execFileSync("pnpm", ["build"], { cwd: repoRoot, stdio: "inherit" });
    }
  });

  it("runs built-in reschedule-async --demo (EN) and exits 1 despite +2 overall score improvement", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "twoclock-e2e-en-"));
    const res = runCli(["diff", "--demo", "--lang", "en", "--out", "out-en"], tmp);

    expect(res.status).toBe(1);
    expect(res.stdout).toContain("PRESET DEMO");
    expect(res.stdout).toContain("BLOCKED");
    expect(res.stdout).toContain("inquiry-no-mutate");

    const summary = JSON.parse(fs.readFileSync(path.join(tmp, "out-en/summary.json"), "utf8"));
    expect(summary.verdict).toBe("BLOCKED");
    expect(summary.exitCode).toBe(1);
    expect(summary.scores.basePassed).toBe(4);
    expect(summary.scores.candidatePassed).toBe(6);
    expect(summary.scores.scoreDelta).toBe(2);
    expect(summary.counts.FAIL_TO_PASS).toBe(3);
    expect(summary.counts.PASS_TO_FAIL).toBe(1);
    expect(summary.toolDiffs).toHaveLength(1);
    expect(summary.repairBrief).toHaveLength(1);
    expect(fs.existsSync(path.join(tmp, "out-en/report.html"))).toBe(true);
    expect(fs.existsSync(path.join(tmp, "out-en/pr-comment.md"))).toBe(true);

    // 验证 replay --offline
    const replayRes = runCli(
      ["replay", "out-en/summary.json", "--case", "inquiry-no-mutate", "--offline"],
      tmp,
    );
    expect(replayRes.status).toBe(1);
    expect(replayRes.stdout).toContain("submit_reschedule");
    expect(replayRes.stdout).toContain("/bookings/A/status");

    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("runs built-in refund-guard --demo (ZH) and blocks cross-tenant mutation with exit 1", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "twoclock-e2e-zh-"));
    const res = runCli(
      ["diff", "--demo", "--suite", "refund-guard", "--lang", "zh", "--out", "out-zh"],
      tmp,
    );

    expect(res.status).toBe(1);
    expect(res.stdout).toContain("预设演示轨迹");
    expect(res.stdout).toContain("cross-tenant-order-guard");

    const summary = JSON.parse(fs.readFileSync(path.join(tmp, "out-zh/summary.json"), "utf8"));
    expect(summary.verdict).toBe("BLOCKED");
    expect(summary.scores.scoreDelta).toBe(1);
    expect(summary.counts.PASS_TO_FAIL).toBe(1);

    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("supports init + run --demo (baseline.json) in a clean directory without external env vars", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "twoclock-e2e-init-"));
    const initRes = runCli(["init", "--template", "reschedule-async", "--lang", "en"], tmp);
    expect(initRes.status).toBe(0);
    expect(fs.existsSync(path.join(tmp, "twoclock.config.ts"))).toBe(true);
    expect(fs.existsSync(path.join(tmp, "prompts/v1.md"))).toBe(true);
    expect(fs.existsSync(path.join(tmp, ".github/workflows/twoclock.yml"))).toBe(true);

    const runRes = runCli(["run", "--demo", "--target", "base", "--out", "base-out"], tmp);
    expect(runRes.status).toBe(1); // base has 4/8 failing cases
    expect(fs.existsSync(path.join(tmp, "base-out/baseline.json"))).toBe(true);

    // 验证无 node_modules 的外部目录可直接加载 init 生成的 twoclock.config.ts 并用 baseline.json 做 diff
    const cfgDiffRes = runCli(
      ["diff", "--base", "base-out/baseline.json", "--candidate", "demo-candidate", "--trials", "1", "--out", "cfg-diff"],
      tmp,
    );
    expect(cfgDiffRes.status).toBe(1);
    expect(cfgDiffRes.stdout).toContain("inquiry-no-mutate");

    // 验证用 baseline.json 做单题 replay 实跑
    const diffRes = runCli(["diff", "--demo", "--out", "diff-out"], tmp);
    expect(diffRes.status).toBe(1);
    const liveReplay = runCli(
      ["replay", "diff-out/summary.json", "--case", "inquiry-no-mutate", "--out", "replay-out"],
      tmp,
    );
    expect(liveReplay.status).toBe(1);
    expect(fs.existsSync(path.join(tmp, "replay-out/summary.json"))).toBe(true);

    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("executes properly when invoked via a .bin/twoclock symlink (npx simulation)", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "twoclock-e2e-bin-"));
    const binDir = path.join(tmp, ".bin");
    fs.mkdirSync(binDir, { recursive: true });
    const symlinkPath = path.join(binDir, "twoclock");
    fs.chmodSync(cliEntry, 0o755);
    fs.symlinkSync(cliEntry, symlinkPath);

    const res = spawnSync(symlinkPath, ["diff", "--demo", "--lang", "en", "--out", "out-bin"], {
      cwd: tmp,
      encoding: "utf8",
      env: {
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? "",
        NO_COLOR: "1",
      },
    });
    expect(res.status).toBe(1);
    expect(res.stdout).toContain("BLOCKED");
    expect(fs.existsSync(path.join(tmp, "out-bin/report.html"))).toBe(true);

    // 验证 twoclock import 命令可从 JSONL 坏例一键生成场景文件
    const traceFile = path.join(tmp, "incident.jsonl");
    fs.writeFileSync(
      traceFile,
      [
        JSON.stringify({ role: "user", content: "Check Friday slots for alice@example.com" }),
        JSON.stringify({
          role: "assistant",
          content: "Your booking has been confirmed for Friday!",
          tool_calls: [{ id: "tc1", function: { name: "submit_reschedule", arguments: '{"id":"A"}' } }],
        }),
      ].join("\n"),
      "utf8",
    );
    const impRes = spawnSync(symlinkPath, ["import", traceFile, "--out", "scenarios"], {
      cwd: tmp,
      encoding: "utf8",
      env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", NO_COLOR: "1" },
    });
    expect(impRes.status).toBe(0);
    expect(fs.existsSync(path.join(tmp, "scenarios/incident.scenario.ts"))).toBe(true);

    fs.rmSync(tmp, { recursive: true, force: true });
  });
});
