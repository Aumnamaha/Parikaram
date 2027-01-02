import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

/**
 * Loads src/lib/updater.ts in a fresh VM context (module state is per-load,
 * so the singleton store never leaks between tests). Mirrors the
 * ai-stream.test.mjs transpile-and-run convention.
 */
function loadUpdater({ invokeImpl, hasTauri = true }) {
  const source = readFileSync(new URL("../../src/lib/updater.ts", import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(js, {
    exports,
    require: (name) => {
      if (name === "react") return { useSyncExternalStore: () => null };
      if (name === "@tauri-apps/api/core") return { invoke: invokeImpl };
      if (name === "./tauri") return { HAS_TAURI: hasTauri };
      if (name === "@tauri-apps/plugin-updater") {
        return { check: () => Promise.reject(new Error("no signed latest.json")) };
      }
      throw new Error(`Unexpected import: ${name}`);
    },
    console,
    fetch: () => Promise.reject(new Error("fetch should not be used when the Rust command succeeds")),
  });
  return exports;
}

function windowsInvoke(releaseTagName, assets = []) {
  return async (command) => {
    if (command === "get_app_info") {
      return { version: "0.3.23", target_os: "windows", arch: "x86_64" };
    }
    if (command === "check_github_release_update") {
      return {
        tagName: releaseTagName,
        latestVersion: releaseTagName.replace(/^v/i, ""),
        currentVersion: "0.3.23",
        updateAvailable: true,
        htmlUrl: "https://github.com/Aumnamaha/Parikaram/releases/latest",
        publishedAt: null,
        assets,
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  };
}

test("isNewer compares semantic versions correctly", () => {
  const { isNewer } = loadUpdater({ invokeImpl: async () => { throw new Error("unused"); } });
  assert.equal(isNewer("0.3.24", "0.3.23"), true);
  assert.equal(isNewer("v0.3.24", "0.3.23"), true);
  assert.equal(isNewer("0.3.23", "0.3.24"), false);
  assert.equal(isNewer("0.3.23", "0.3.23"), false);
  assert.equal(isNewer("10.0.0", "9.9.9"), true);
  assert.equal(isNewer("0.4.0", "0.3.99"), true);
});

test("TopBar pill stays hidden while up to date, checking, or erroring", () => {
  const { topBarUpdateVisibility } = loadUpdater({ invokeImpl: async () => { throw new Error("unused"); } });
  assert.equal(topBarUpdateVisibility({ kind: "checking" }, false), "hidden");
  assert.equal(topBarUpdateVisibility({ kind: "current", current: "0.3.23", latest: "0.3.23" }, false), "hidden");
  assert.equal(topBarUpdateVisibility({ kind: "error", message: "boom" }, false), "hidden");
  assert.equal(topBarUpdateVisibility({ kind: "current", current: "0.3.23", latest: "0.3.24" }, true), "pill");
});

test("TopBar pill shows when a newer release is available or installing", () => {
  const { topBarUpdateVisibility } = loadUpdater({ invokeImpl: async () => { throw new Error("unused"); } });
  const available = {
    kind: "available",
    current: "0.3.23",
    release: { tag_name: "v0.3.24", html_url: "https://example.test", assets: [] },
  };
  assert.equal(topBarUpdateVisibility(available, false), "pill");
  // Active install keeps the pill visible even if the check state moved on.
  assert.equal(topBarUpdateVisibility({ kind: "checking" }, true), "pill");
});

test("checkForUpdates resolves to 'current' (hidden pill) when up to date", async () => {
  const updater = loadUpdater({ invokeImpl: windowsInvoke("v0.3.23") });
  await updater.checkForUpdates();
  const state = updater.getUpdaterState();
  assert.equal(state.update.kind, "current");
  assert.equal(updater.topBarUpdateVisibility(state.update, state.installing), "hidden");
});

test("checkForUpdates resolves to 'available' (visible pill) for a newer tag", async () => {
  const assets = [
    { name: "Parikaram_0.3.24_x64-setup.exe", browser_download_url: "https://example.test/setup.exe" },
    { name: "Parikaram_0.3.24.dmg", browser_download_url: "https://example.test/app.dmg" },
  ];
  const updater = loadUpdater({ invokeImpl: windowsInvoke("v0.3.24", assets) });
  await updater.checkForUpdates();
  const state = updater.getUpdaterState();
  assert.equal(state.update.kind, "available");
  assert.equal(updater.topBarUpdateVisibility(state.update, state.installing), "pill");
  // The Windows installer asset is matched for the pill's fallback download.
  assert.equal(state.update.asset.name, "Parikaram_0.3.24_x64-setup.exe");
});

test("matchInstaller prefers the platform-matching Windows exe", () => {
  const { matchInstaller } = loadUpdater({ invokeImpl: async () => { throw new Error("unused"); } });
  const release = {
    tag_name: "v0.3.24",
    html_url: "https://example.test",
    assets: [
      { name: "app.deb", browser_download_url: "https://example.test/app.deb" },
      { name: "app_x64-setup.exe", browser_download_url: "https://example.test/app.exe" },
      { name: "app.dmg", browser_download_url: "https://example.test/app.dmg" },
    ],
  };
  const asset = matchInstaller(release, { version: "0.3.23", target_os: "windows", arch: "x86_64" });
  assert.equal(asset?.name, "app_x64-setup.exe");
});