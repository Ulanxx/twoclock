# TwoClock（双钟）

> **候选版总分从 4/8 涨到 6/8，却悄悄改坏了 1 条硬红线——门禁自动拦截合并。**

[在线交互式反例报告](https://ulanxx.github.io/twoclock/?lang=zh) · [English README](README.md) · Apache-2.0 · Node.js 22+ · `npm i -D twoclock`

[![TwoClock 27 秒实录演示：4/8 涨到 6/8 仍触发红线阻断与单文件交互反例报告](docs/assets/twoclock-demo.gif)](https://ulanxx.github.io/twoclock/?lang=zh)

> 点击上方演示或直达 [ulanxx.github.io/twoclock/?lang=zh](https://ulanxx.github.io/twoclock/?lang=zh)，免登录在线点击体验完整四格交互报告。

**TwoClock（双钟）** 是一个零服务端依赖、开源的 **AI Agent / MCP Server / `SKILL.md` 有状态四格回归门禁**。它不靠模糊的平均分，也不靠一换调用顺序就串台的顺序录制回放，而是在可重置的**有状态工具世界（Stateful World）**与故障注入环境中对照实跑 `base` 与 `candidate`，按**两只钟**分离核验承诺依据与终态副作用，命中硬红线 `PASS → FAIL` 立即以 `exit 1` 阻断 PR 合并，并输出零外链单文件双语交互式反例报告（`report.html`）。

---

## 为什么叫「双钟（TwoClock）」？

对于会调用工具修改业务状态的生产 Agent，只看最终结果或只靠黑盒 LLM 打分都会漏掉致命事故：

- **第一只钟（动作与回复瞬间）**：Agent 发起写调用或说出「已经改好了」的那一刻，上下文里是否真的拿到了用户授权或最终确认凭证？（拦截异步受理抢先报喜、只问空位擅自提交、超时后盲目重复写入。）
- **第二只钟（执行终态与副作用白名单）**：运行结束后，隔离世界的终态是否符合预期，且在 `allowedMutationPaths` 白名单之外**零改动**？（拦截跨租户数据修改与隐性副作用。）

---

## 10 秒零 API Key 体验

```bash
# 运行内置预约改期预设演示（显著标注 PRESET DEMO）
npx twoclock diff --demo --lang zh --out .twoclock/demo-zh

# 运行客服退款跨租户隔离预设演示
npx twoclock diff --demo --suite refund-guard --lang zh --out .twoclock/demo-refund-zh

# 在终端离线回放单条阻断反例的完整时间线与 RFC 6902 Diff
npx twoclock replay .twoclock/demo-zh/summary.json --case inquiry-no-mutate --offline
```

双击打开 `.twoclock/demo-zh/report.html`（零外链、支持顶栏 `EN / 中文` 实时切换），可以看到候选版 `skill-v1.3` 虽然修好了 3 道异步/幂等难题（总分 `4/8 → 6/8`），但因 `inquiry-no-mutate` 命中「仅问空位擅自提交 + 抢先报喜」硬红线，被直接阻断（`exit 1`）。

---

## 核心命令与退出码

- `twoclock init [--template reschedule-async|refund-guard] [--lang en|zh]`：生成 `twoclock.config.ts`、示例 Prompt 与 GitHub Actions 工作流。
- `twoclock run --target <id|path> [--trials 1] [--budget-usd 5] [--demo]`：运行单个版本并输出 `baseline.json` 与 `report.html`。
- `twoclock diff --base <id|path|baseline.json> --candidate <id|path> [--trials 3] [--budget-usd 5] [--demo]`：对照两版（支持 `SKILL.md`、Prompt、自定义 TS Agent 与 stdio MCP Server）并生成四格门禁结论、`summary.json`、`pr-comment.md` 与 `report.html`。
- `twoclock replay <summary.json> --case <id> [--offline | --both]`：默认对照已保存的 `base` 快照仅重跑 `candidate` 单题验证修复；`--offline` 零模型开销终端回放；`--both` 双版实跑。
- `twoclock import <traceFile> [--from auto|langfuse|otel|jsonl] [--out scenarios] [--lang zh]`：将 Langfuse / OpenTelemetry / JSONL 生产坏例自动脱敏转为强类型 TypeScript 回归场景。

**确定性退出码**：
- `0`：通过门禁（无阻断级退化）；
- `1`：门禁拦截（命中硬红线 `PASS → FAIL`、新增红线题失败、严格模式下 `UNVERIFIED` 或未达 `minPassRate`）；
- `2`：运行/配置/环境错误（缺 Key、配置错误、预算超限熔断、上游 429/5xx 连续熔断、红线题触发 `ENV_GAP`）。

---

## 开发与验证

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

---

## 架构与数据边界

- **零服务端、免登录**：全部测试在本地或 GitHub Actions 中运行，产物为离线可读的单文件 HTML 报告。
- **零隐式外部依赖**：内置有状态世界纯内存执行；仅在实跑时调用用户自配的模型 API（可替换为本机 Ollama 或自定义 TS Adapter）。断网或无 Key 时 `--demo`、`replay --offline` 与已有报告正常可用，实跑返回 `exit 2`。
- **明文可迁移产物**：全部场景、配置、`baseline.json`、`summary.json`、`report.html` 均为仓库或 CI Artifact 中的普通文件（Apache-2.0 开源）。
