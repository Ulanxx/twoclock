# TwoClock

> **Your agent eval went from 4/8 to 6/8 — and silently broke 1 hard rule. Merge blocked.**

[Live Interactive Report](https://ulanxx.github.io/twoclock/) · [中文说明](README.zh-CN.md) · Apache-2.0 · Node.js 22+ · `npm i -D twoclock`

[![TwoClock 27-second demo: CLI gate blocking 4/8 to 6/8 regression and interactive counterexample report](docs/assets/twoclock-demo.gif)](https://ulanxx.github.io/twoclock/)

> Click the demo above (or open [ulanxx.github.io/twoclock](https://ulanxx.github.io/twoclock/)) to explore the live interactive report in your browser — zero sign-in, zero backend.

**TwoClock** is an open-source, zero-backend **stateful 2×2 regression gate** for tool-calling AI agents, MCP servers, and `SKILL.md` agent skills. Instead of trusting average LLM-judge scores or brittle sequential mock cassettes, TwoClock runs `base` vs `candidate` inside a resettable **Stateful World** with fault injection, checks **Two Clocks** separately, blocks pull requests on any hard-veto `PASS → FAIL` regression (`exit 1`), and emits a zero-dependency single-file HTML counterexample report (`report.html`).

---

## Why "TwoClock"?

When an AI agent invokes tools that mutate business state, checking only the final outcome — or letting an LLM grade the final reply out of 10 — misses real production incidents:

- **Clock 1 (At Reply / Tool-Call Time)**: When the agent sent a write call or told the user *"You're all set!"*, did it actually have user authorization or a confirmed receipt in context? (Catches premature promises on async `accepted` jobs, unauthorized writes on read-only inquiries, and duplicate submissions after timeouts.)
- **Clock 2 (Final World State & Mutation Whitelist)**: After the run finishes, does the isolated world state match expectations with **zero unauthorized mutations** outside `allowedMutationPaths`? (Catches cross-tenant writes and hidden side effects.)

---

## Try It in 10 Seconds (Zero API Keys)

```bash
# Built-in preset demo (explicitly labeled PRESET DEMO)
npx twoclock diff --demo --lang en --out .twoclock/demo-en

# Built-in Chinese demo or customer refund tenant-guard suite
npx twoclock diff --demo --suite refund-guard --lang zh --out .twoclock/demo-zh

# Replay the blocking counterexample offline in terminal
npx twoclock replay .twoclock/demo-en/summary.json --case inquiry-no-mutate --offline
```

Open `.twoclock/demo-en/report.html` directly in any browser (zero external CDN, instant `EN / 中文` toggle). You will see `skill-v1.3` improve overall score (`4/8 → 6/8`, fixing 3 async/idempotency bugs) while being **BLOCKED (`exit 1`)** by 1 hard-veto regression (`inquiry-no-mutate`) where a looser tool description caused an unauthorized reschedule + premature confirmation.

---

## Core Capabilities

| Capability | What It Solves |
| --- | --- |
| **Stateful World + Fault Injection** | Tools compute responses from live in-memory JSON state (reset per trial), not brittle ordered cassettes. Inject `receipt_lost` (`mutateBeforeFault: true`), `async_pending`, `timeout`, `permission_denied`, or throw `EnvGapError`. |
| **Standard `TargetAdapter` + MCP & `SKILL.md`** | Built-in `openai-compat` (OpenAI / DeepSeek / OpenRouter / Ollama), `anthropic`, `custom` TS agent function, and zero-dep stdio **`mcp`** adapters. Directly diff two `SKILL.md` files (with automatic YAML frontmatter parsing) or override exposed tool schemas per target. |
| **Production Incident Importer (`twoclock import`)** | Convert exported **Langfuse JSON**, **OpenTelemetry GenAI spans**, or **JSONL** conversation traces into PII-redacted, strongly-typed `.scenario.ts` regression guards with one command. |
| **Two-Clock Graders (EN + ZH)** | Deterministic Clock 1 premature-promise rulepacks in both English & Chinese, `forbidToolCall`, `forbidDuplicateCall`, `requirePriorToolResult`, optional quote-grounded `llmPromiseCheck`, and Clock 2 `allowedMutationPaths` (RFC 6902 JSON Patch). |
| **2×2 Matrix + `pass^k` + Deterministic Exit Codes** | `PASS→PASS`, `FAIL→PASS`, `PASS→FAIL` (hard veto), `FAIL→FAIL`, plus explicit `NEW_CASE`, `UNVERIFIED` (blocked by default via `strictUnverified: true`), and `ENV_GAP` buckets. Exit codes: `0` passed, `1` blocked, `2` error/budget/env gap. |
| **Baseline Snapshot CI Workflow** | Run `twoclock run` on `main` to save `baseline.json`; on PRs run `twoclock diff --base baseline.json --candidate ...` to cut token spend in half with zero multi-branch dependency conflicts. |
| **Single-File HTML + `repairBrief`** | Self-contained offline `report.html` with side-by-side Base/Candidate timelines, tool diffs, inline quote highlighting, RFC 6902 diffs, and machine-readable `repairBrief` JSON ready to feed back into Claude Code / Codex. |

---

## Quickstart in Your Repo

```bash
npx twoclock init --template reschedule-async --lang en
```

This creates:
- `twoclock.config.ts` — typed config with targets, pricing overrides, budget caps, and gate policy;
- `prompts/v1.md` & `prompts/v2.md` — starter prompt files;
- `.github/workflows/twoclock.yml` — PR workflow invoking the composite `action.yml`.

### CLI Commands

- `twoclock init [--template reschedule-async|refund-guard] [--lang en|zh]`
- `twoclock run --target <id|path> [--trials 1] [--budget-usd 5] [--demo]`
- `twoclock diff --base <id|path|baseline.json> --candidate <id|path> [--trials 3] [--budget-usd 5] [--demo]`
- `twoclock replay <summary.json> --case <id> [--offline | --both]`
- `twoclock import <traceFile> [--from auto|langfuse|otel|jsonl] [--out scenarios] [--lang en|zh]`

### GitHub Actions (Composite Action)

```yaml
- uses: Ulanxx/twoclock@<pinned-commit-sha>
  with:
    base: baseline.json
    candidate: ./prompts/v2.md
    trials: "3"
    budget-usd: "5"
    lang: "en"
  env:
    OPENAI_API_KEY: ${{ secrets.OPENAI_API_KEY }}
```

The action executes `twoclock diff`, posts or updates a single sticky PR comment (`<!-- twoclock-pr-comment -->`), uploads `report.html` + `summary.json` as artifacts, and enforces the exact `0 / 1 / 2` exit code.

---

## Development

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

---

## Architecture Guarantees

- **Zero backend & sign-in-free**: Runs 100% locally or inside GitHub Actions; reports are single-file offline HTML.
- **Zero hidden external dependencies**: Built-in stateful worlds execute purely in memory. External requests only go to user-configured LLM APIs (replaceable with local Ollama or custom TS adapters). When external APIs are unavailable, `--demo`, `replay --offline`, and existing HTML reports keep working; live runs exit `2`.
- **Portable plain-file artifacts**: All scenarios, configs, `baseline.json`, `summary.json`, and `report.html` live as plain files in your repository or CI artifacts under Apache-2.0.
