# TwoClock

> **Your agent eval went from 4/8 to 6/8 — and silently broke 1 hard rule. Merge blocked.**

[中文说明](README.zh-CN.md) · Apache-2.0 · Node.js 22+

**TwoClock** is an open-source, zero-backend **stateful 2×2 regression gate** for tool-calling AI agents. Instead of trusting average LLM-judge scores or brittle sequential mock cassettes, TwoClock runs `base` vs `candidate` inside a resettable **Stateful World** with fault injection, checks **Two Clocks** separately, blocks pull requests on any hard-veto `PASS → FAIL` regression (`exit 1`), and emits a zero-dependency single-file HTML counterexample report (`report.html`).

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
| **Standard `TargetAdapter` + `toolOverrides`** | Built-in `openai-compat` (OpenAI / DeepSeek / OpenRouter / Ollama), `anthropic`, and `custom` TS agent function adapters. Override exposed tool descriptions/schemas per target to test tool-definition changes cleanly. |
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

### GitHub Actions (Composite Action)

```yaml
- uses: twoclock-dev/twoclock@<pinned-commit-sha>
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

## Independent Product Architecture Record

| Item | TwoClock Answer |
| --- | --- |
| Core task & sign-in-free path | Developers run stateful 2×2 regression diffs locally or in GitHub Actions and inspect offline single-file HTML reports. MVP is 100% sign-in-free and server-free. |
| Identity, permissions & entitlements | N/A in MVP (no accounts, no hosted backend, no billing). Any future V2 hosted report service will maintain its own workspace IDs, OIDC mapping, and billing state independently. |
| Shared dependencies & replacement | Zero internal ZMZAI dependencies. External runtime calls only go to user-configured LLM APIs (replaceable with local Ollama or custom TS adapters). When external APIs are unavailable, `--demo`, `replay --offline`, and existing HTML reports continue working; live runs exit `2`. |
| Data & portability | All scenarios, configs, `baseline.json`, `summary.json`, and `report.html` live as plain files in the user's repository or CI artifacts. |
| Release, handover & shutdown | Standalone Git repo, npm package, and Composite GitHub Action under Apache-2.0. Can be transferred or retired without impacting any other product. |
| Verification & exceptions | Verified with `pnpm typecheck && pnpm test && pnpm build` and clean-environment CLI smoke runs (`init`, `run --demo`, `diff --demo`, `replay --offline`) with no external service env vars. No exceptions. |
