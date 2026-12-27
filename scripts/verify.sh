#!/usr/bin/env bash
# Run all repository CI checks, continuing after failures so none are hidden.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
failures=0
run_check() {
  local label="$1"
  shift
  printf '\n==> %s\n' "$label"
  if "$@"; then
    printf 'PASS: %s\n' "$label"
  else
    local status=$?
    printf 'FAIL: %s (exit %s)\n' "$label" "$status"
    failures=$((failures + 1))
  fi
}
run_check 'TypeScript' ./node_modules/.bin/tsc --noEmit
run_check 'ESLint' ./node_modules/.bin/eslint .
run_check 'Frontend unit tests' node --test tests/unit/*.test.mjs
run_check 'Frontend production build' npm run build
run_check 'Rust formatting' cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
run_check 'Rust clippy' cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
run_check 'Rust tests' cargo test --manifest-path src-tauri/Cargo.toml -- --test-threads=1
printf '\nVerification: %s check(s) failed.\n' "$failures"
if (( failures > 0 )); then exit 1; fi
