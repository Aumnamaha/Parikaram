# Repository guide

- `src/`: React 19 and TypeScript UI; `src/lib/` contains shared frontend helpers.
- `src-tauri/src/`: Rust, Tauri v2 commands, native webviews, persistence and AI.
- `tests/e2e/`: Playwright UI tests with mocked Tauri; `src-tauri/tests/`: Rust integration tests.
- `website/`: separate Vite/React website. `scripts/` and `.github/workflows/` contain build tooling.
- There is currently no `copper/` sidecar in this checkout.

Install Node dependencies with `npm ci`; install Rust and the platform Tauri development prerequisites. Before finishing changes, run:

```sh
./scripts/verify.sh
```

The script reports every check and exits nonzero if any fail. The separate website can be checked with `cd website && npm ci && npm run build`. Playwright currently requires an independently installed `@playwright/test` and browser; it is not yet part of the verification gate.

## Engineering invariants

- New Rust commands should return actionable errors rather than panic or silently fall back on critical state.
- Keep IPC payloads and return values typed and consistent on both sides of the boundary.
- Release Tauri event listeners, including when registration races cleanup or fails partially.
- Log or surface errors; do not introduce silent catches.
- Keep changes focused and add regression tests for behavior changed.
