# Contributing to TwoClock

Thank you for your interest in improving **TwoClock**!

## Development Setup

Requirements: Node.js `>=22.0.0` and `pnpm 10`.

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

## Architecture Principles

1. **Deterministic first, LLM-judge second**: Prefer code assertions over world state patches (`Clock 2`) and visible tool evidence (`Clock 1`). Any LLM judge check must return grounded verbatim quotes and mark failures as `unverified` rather than silently passing.
2. **Zero hidden network or heavy backend dependencies**: Built-in `WorldDefinition` tools must run purely in-memory with deterministic RFC 6902 patches.
3. **Bilingual parity**: Built-in Clock 1 deterministic rulepacks and built-in example suites maintain both English (`en`) and Simplified Chinese (`zh`) fixtures and false-positive tests.

## Submitting Changes

- Keep pull requests focused and include unit tests under `tests/unit/` or CLI smoke tests under `tests/e2e/`.
- Ensure `pnpm typecheck && pnpm test && pnpm build` passes cleanly before opening a PR.
- Run the zero-key demo gate (`node dist/cli.js diff --demo`) to verify both terminal formatting and single-file HTML report output.
