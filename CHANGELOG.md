# Changelog

All notable changes to **TwoClock** are documented in this file.

## [0.2.0] - 2026-12-31

### Added
- **Stdio MCP Adapter & `SKILL.md` Support** (`createMcpAdapter`, `McpStdioClient`, `parseSkillMarkdown`): connect directly to stdio MCP servers over JSON-RPC 2.0, intercept protected write tools inside TwoClock's stateful world while recording live MCP read calls in the timeline, and diff Claude Code / Agent `SKILL.md` files with YAML frontmatter parsing.
- **Production Incident Importer (`twoclock import`)**: convert Langfuse JSON, OpenTelemetry GenAI spans, or JSONL traces into PII-redacted, strongly-typed `.scenario.ts` regression guards (with `z` re-exported from `twoclock` for zero extra dependencies).
- **Dark-Mode Retina Product Screenshots** embedded in both English and Chinese READMEs, with collapsed 1-line tool-diff summary bar so the Two-Clock audit appears cleanly above the fold.
- **GitHub Actions npm OIDC Publish Workflow** (`.github/workflows/publish.yml`) supporting Trusted Publishing (`--provenance`).

## [0.1.1] - 2026-12-31

### Fixed
- Resolve symlinked CLI bin invocation (`npx twoclock` / `.bin/twoclock`) via `fs.realpathSync(process.argv[1])` so `npx twoclock diff --demo` executes properly instead of exiting silently.
- Add symlink bin E2E regression test simulating `npx` execution.

## [0.1.0] - 2026-12-31

### Added
- **Stateful World Sandbox & Fault Injector** (`defineWorld`, `defineTool`, `defineScenario`, `EnvGapError`): per-trial isolated JSON state reset, Zod argument validation, RFC 6902 JSON Patch recording, target-level `toolOverrides` + `mapArgs`, and built-in `receipt_lost` (`mutateBeforeFault`), `async_pending`, `timeout`, `permission_denied`, and `stale_read` fault hooks.
- **Two-Clock Graders (EN + ZH)**: Clock 1 deterministic premature-promise rulepacks (English & Simplified Chinese), `forbidToolCall`, `forbidDuplicateCall`, `requirePriorToolResult`, quote-grounded `llmPromiseCheck`, and Clock 2 `expectWorldState` + `allowedMutationPaths` mutation whitelist.
- **2×2 Regression Gate & `pass^k` Stability**: `PASS→PASS`, `FAIL→PASS`, `PASS→FAIL` (hard veto), `FAIL→FAIL`, plus `NEW_CASE`, `UNVERIFIED` (`strictUnverified: true` default), and `ENV_GAP` buckets with deterministic `0 / 1 / 2` exit codes and machine-readable `repairBrief`.
- **Standard `TargetAdapter` Layer**: native `fetch` `openai-compat` and `anthropic` tool-calling loops, `jiti`-backed `custom` TS adapter loader, zero-key `demo` adapter, plus shared `BudgetTracker` with partial coverage warnings and `--strict-budget`.
- **CLI & Bilingual Built-In Suites**: `init`, `run`, `diff` (live or `--base baseline.json`), and `replay` (`--offline` / `--both`) with `reschedule-async` (8 cases) and `refund-guard` (6 cases).
- **Single-File Bilingual Interactive Report**: zero-CDN offline `report.html` featuring Light/Dark theme switch, live `EN / 中文` toggle, interactive 2×2 quadrant filter, side-by-side Base/Candidate timelines, tool diffs, inline quote highlighting, and RFC 6902 unauthorized-mutation badges.
- **Composite GitHub Action (`action.yml`)**: pinnable action with sticky PR comment updates, artifact uploads, and strict exit-code enforcement.
