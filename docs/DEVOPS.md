# DevOps / Release Guide

## Branching model

| Ref | Purpose |
| --- | --- |
| `main` | Always releasable. Protect it: require CI to pass, block direct pushes, require PR reviews. |
| `feat/*`, `fix/*` | Short-lived branches; open a PR into `main` to run the fast validation pipeline. |
| `v*.*.*` tag | Pushing a semver tag (e.g. `v0.1.3`) rebuilds all desktop & mobile installers for that exact version. |

Every push to `main` that modifies application code (`src/**`, `src-tauri/**`, manifests, or release workflows) automatically runs the change-aware release pipeline: it bumps the version from Conventional Commits, syncs all manifests, pushes the `vX.Y.Z` tag, validates TypeScript/Rust/tests, rebuilds all desktop installers + mobile artifacts, and publishes them to GitHub Releases. Docs-only pushes skip installer rebuilds automatically.

## Workflows

| Workflow | Trigger | What it does |
| --- | --- | --- |
| `.github/workflows/ci.yml` | PR / push to any branch | Frontend types + build; Rust fmt, clippy (`-D warnings`), unit/integration tests. |
| `.github/workflows/release.yml` | Push to `main`, `v*` tag, or manual dispatch | Change detection + auto-semver tag bump (`scripts/release-bump.mjs`), verify gate, native macOS (arm64 + x86_64), Windows (`.msi` + `-setup.exe`), and Linux (`.AppImage` + `.deb`) builds via `tauri-action`, plus mobile artifact attachment. |
| `.github/workflows/audit.yml` | Weekly cron, lockfile changes, manual dispatch | `cargo audit` for Rust CVEs and `npm audit --audit-level=high` for npm vulnerabilities. |
| `.github/workflows/mobile.yml` | `v*` tag, `workflow_call` from `release.yml`, or manual dispatch | Android AAB and iOS IPA validation builds; uploads artifacts (unsigned). |

CI deliberately does **not** set `RUSTFLAGS="-Dwarnings"` globally because that would also fail on warnings from third-party crates. Clippy enforces warnings-as-errors for Parikaram itself.

## Version synchronization

`package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json` are kept in sync by `scripts/sync-version.mjs`.

```bash
# Recommended: npm bumps package.json and the hook propagates the version
npm version patch

# Or set an explicit version everywhere
npm run version:sync -- 1.2.3

# Or just re-sync from the current package.json version
npm run version:sync
```

Then commit and tag:

```bash
git push origin main
git tag v0.1.1
git push origin v0.1.1
```

## Updater signing keys

Tauri's updater requires signed artifacts. A keypair was generated locally:

- Public key: embedded in `src-tauri/tauri.conf.json` → `plugins.updater.pubkey` (safe to commit).
- Private key: `C:\Users\knk\.tauri\parikaram.key` — **never commit this**. It has no password.
- Keep the private key safe: losing it prevents future updates for already-installed users.

### Required GitHub secret

Add the **contents** of the private key file as a repository secret:

```text
TAURI_SIGNING_PRIVATE_KEY
```

If you later regenerate the key with a password, also add:

```text
TAURI_SIGNING_PRIVATE_KEY_PASSWORD
```

`tauri-action` generates `latest.json` alongside the installers when that secret is present, which is what the configured endpoint consumes:

```text
https://github.com/Aumnamaha/Parikaram/releases/latest/download/latest.json
```

## Platform signing (required before public distribution)

- **macOS**: Apple Developer ID certificate + notarization. Add `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` secrets and uncomment them in `release.yml`. Without this, Gatekeeper will reject the app.
- **Windows**: EV or Azure Trusted Signing certificate to avoid SmartScreen warnings on the WebView2 bootstrapper installer.
- **Mobile**: `mobile.yml` builds unsigned validation artifacts. Store submission needs Apple signing (`IOS_CERTIFICATE`, `IOS_CERTIFICATE_PASSWORD`, `IOS_MOBILE_PROVISION`) and Android keystore signing.

## Notes

- Rust tests use an in-memory keyring backend (`AiState::use_memory_keyring = cfg!(test)`), so headless CI does not need GNOME Keyring / D-Bus Secret Service.
- `get_app_info()` now reports `ad_blocking`, `ai_sidebar` and `spatial_canvas` as `true`, and a unit test guards those flags against drift.
