# Post‑commit hook fixes and next steps

## What we changed
- **ESLint version**: Updated to `v9.9.1` (a tag that exists).
- **Rust checks**: Added `--manifest-path src-tauri/Cargo.toml` so `cargo fmt` and `cargo clippy` run against the actual crate located in `src‑tauri`.
- **Removed `cargo‑audit` hook** because the `cargo audit` binary is not installed on the machine. You can reinstall it later (see below).
- **Version‑sync hook**: Changed the entry to `node scripts/sync-version.mjs` (the script already validates the version; the `--check` flag is not a valid argument).
- **Deprecated stage names**: The warnings about `stages: [push]` are still present. Run `pre‑commit migrate-config` later to update them to the new stage format.

## Remaining issues & how to address them
1. **Install `cargo‑audit` (optional)**
   ```powershell
   cargo install cargo-audit
   ```
   After installing, you can re‑add the hook if you want a regular audit.

2. **Install required tools** (if not already present)
   - Node dependencies for the ESLint hook are installed automatically by `pre‑commit`.
   - Rust toolchain (`rustup`, `cargo`, `rustfmt`, `clippy`) must be available. Verify with:
     ```powershell
     rustup component add rustfmt clippy
     ```
   - Ensure `node` is on the PATH for the version‑sync script.

3. **Refresh the pre‑commit environment**
   ```powershell
   pre‑commit clean
   pre‑commit install
   pre‑commit install --hook-type pre‑push   # if you want the pre‑push hook as well
   ```

4. **Run the full suite again**
   ```powershell
   pre‑commit run --all-files
   ```
   You should now see:
   - ESLint (skipped if no TS/JS files).
   - `cargo fmt --manifest-path src‑tauri/Cargo.toml -- --check` **passing**.
   - `cargo clippy --manifest-path src‑tauri/Cargo.toml -- -D warnings` **passing**.
   - `npm audit` **passing**.
   - `node scripts/sync-version.mjs` **passing**.

5. **Migrate deprecated stage names (optional but recommended)**
   ```powershell
   pre‑commit migrate-config
   ```
   This will rewrite the `stages: [push]` entries to the current supported format.

---
If you encounter any further errors, let me know and we can iterate on the configuration or install missing tools.
