# DevOps / Release Guide

## Branching model

| Ref | Purpose |
| --- | --- |
| `main` | Always releasable. Protect it: require CI to pass, block direct pushes, require PR reviews. |
| `feat/*`, `fix/*` | Short-lived branches; open a PR into `main` to run the fast validation pipeline. |
| `v*.*.*` tag | Pushing a semver tag (e.g. `v0.1.3`) rebuilds all desktop installers for that exact version. |

A push to `main` runs CI only (frontend build and Rust checks). A release starts when you push a `v*.*.*` tag: the pipeline syncs the manifests to that version, builds the desktop installers and publishes them as a draft GitHub Release. To release, bump the version, push `main`, then push the tag.

## Workflows

| Workflow | Trigger | What it does |
| --- | --- | --- |
| `.github/workflows/ci.yml` | Push to `main`, PR into `main` | Frontend build; Rust fmt, clippy (`-D warnings`), unit/integration tests. |
| `.github/workflows/release.yml` | Push of a `v*` tag | Builds macOS arm64, Windows (`.msi` + `-setup.exe`) and Linux (`.AppImage` + `.deb`) installers via `tauri-action` and publishes a draft release. |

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

`bundle.createUpdaterArtifacts` is `false` in `src-tauri/tauri.conf.json` until the `TAURI_SIGNING_PRIVATE_KEY` repository secret is configured: with the flag on and no signing key available, `tauri build` aborts (exit code 1), which broke every runner of the `v0.3.4` and `v0.3.5` release workflows. Once the secret is set, flip the flag back to `true` and `tauri-action` will write `latest.json` next to the installers. The app reads that file from:

```text
https://github.com/Aumnamaha/Parikaram/releases/latest/download/latest.json
```

## Platform signing (required before public distribution)

- **macOS**: Apple Developer ID certificate + notarization. Add `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` and `APPLE_TEAM_ID` as `env:` entries in the `tauri-action` step of `release.yml`. Without this, Gatekeeper will reject the app.
- **Windows**: EV or Azure Trusted Signing certificate to avoid SmartScreen warnings on the WebView2 bootstrapper installer.

## Notes

- Rust tests use an in-memory keyring backend (`AiState::use_memory_keyring = cfg!(test)`), so headless CI does not need GNOME Keyring / D-Bus Secret Service.
- `get_app_info()` now reports `ad_blocking`, `ai_sidebar` and `spatial_canvas` as `true`, and a unit test guards those flags against drift.
