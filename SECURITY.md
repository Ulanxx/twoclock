# Security Policy

## Reporting a Vulnerability

If you discover a security issue (such as secret leakage into `summary.json`/`report.html`, XSS in the single-file HTML report, or unsafe GitHub Actions secret exposure), please report it privately to the repository maintainers via GitHub Security Advisories rather than opening a public issue.

## Security Boundaries

- **API keys**: Model API keys are read strictly from environment variables and stripped by `sanitizeForPersistence` before writing `summary.json`, `baseline.json`, or `report.html`.
- **Single-file HTML report**: Embedded JSON payloads are escaped against `</script>` breakout sequences, and all dynamic DOM rendering escapes untrusted tool arguments and model outputs.
- **GitHub Actions**: The provided workflow template listens to `pull_request` (not `pull_request_target`) so untrusted forks cannot access repository secrets. Always pin third-party and composite Actions to a full commit SHA and set `--budget-usd` caps in CI.
- **Custom adapters**: Built-in `WorldDefinition` tools execute purely in memory without external network access. Users supplying a `custom` adapter are responsible for routing business side effects through the injected `ToolRuntime`.
