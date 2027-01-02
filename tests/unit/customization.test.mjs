import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

/**
 * Loads src/lib/settings.ts in a fresh VM context with mocked browser globals
 * (localStorage + document), mirroring the updater-ui.test.mjs convention.
 */
function loadSettings({ storage = new Map(), styleVars = {} } = {}) {
  const source = readFileSync(new URL("../../src/lib/settings.ts", import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  const localStorage = {
    getItem: (key) => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key),
  };
  const document = {
    documentElement: {
      style: {
        setProperty: (name, value) => {
          styleVars[name] = value;
        },
      },
    },
  };
  vm.runInNewContext(js, { exports, require: () => { throw new Error("unexpected import"); }, localStorage, document, console });
  return { exports, storage, styleVars };
}

/**
 * VM-context objects/arrays have foreign prototypes, which fail
 * `assert.deepStrictEqual` against host literals even when structurally
 * identical. JSON round-trips a value into the host realm for comparison.
 */
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

/* ── Omnibox resolution ─────────────────────────────────────────────────── */

test("resolveOmniboxInput routes plain-text queries to the selected engine", () => {
  const { resolveOmniboxInput } = loadSettings().exports;
  assert.equal(
    resolveOmniboxInput("rust tauri v2", "duckduckgo"),
    "https://duckduckgo.com/?q=rust%20tauri%20v2",
  );
  assert.equal(
    resolveOmniboxInput("rust tauri v2", "google"),
    "https://www.google.com/search?q=rust%20tauri%20v2",
  );
  assert.equal(
    resolveOmniboxInput("rust tauri v2", "brave"),
    "https://search.brave.com/search?q=rust%20tauri%20v2",
  );
  assert.equal(
    resolveOmniboxInput("rust tauri v2", "perplexity"),
    "https://www.perplexity.ai/search?q=rust%20tauri%20v2",
  );
});

test("resolveOmniboxInput passes URLs and domains through unchanged", () => {
  const { resolveOmniboxInput } = loadSettings().exports;
  assert.equal(resolveOmniboxInput("https://example.com/a?b=1", "google"), "https://example.com/a?b=1");
  assert.equal(resolveOmniboxInput("http://example.com", "google"), "http://example.com");
  assert.equal(resolveOmniboxInput("example.com", "duckduckgo"), "https://example.com");
  assert.equal(resolveOmniboxInput("about:settings", "brave"), "about:settings");
  assert.equal(resolveOmniboxInput("file:///C:/tmp/x.html", "perplexity"), "file:///C:/tmp/x.html");
});

test("resolveOmniboxInput maps empty and about:blank to the start surface", () => {
  const { resolveOmniboxInput } = loadSettings().exports;
  assert.equal(resolveOmniboxInput("", "duckduckgo"), "");
  assert.equal(resolveOmniboxInput("   ", "google"), "");
  assert.equal(resolveOmniboxInput("about:blank", "brave"), "");
});

test("resolveOmniboxInput trims surrounding whitespace before resolving", () => {
  const { resolveOmniboxInput } = loadSettings().exports;
  assert.equal(resolveOmniboxInput("  https://example.com  ", "google"), "https://example.com");
  assert.equal(resolveOmniboxInput("  hello world  ", "duckduckgo"), "https://duckduckgo.com/?q=hello%20world");
});

/* ── Settings persistence & defaults ────────────────────────────────────── */

test("DEFAULT_SETTINGS exposes the documented defaults", () => {
  const { DEFAULT_SETTINGS } = loadSettings().exports;
  assert.deepEqual(plain(DEFAULT_SETTINGS), {
    searchEngine: "duckduckgo",
    newTabWallpaper: true,
    sidebarDensity: "comfortable",
    accent: "indigo",
    shieldDefault: true,
  });
});

test("normalizeSettings repairs unknown or malformed values", () => {
  const { normalizeSettings, DEFAULT_SETTINGS } = loadSettings().exports;
  assert.deepEqual(plain(normalizeSettings(null)), plain(DEFAULT_SETTINGS));
  assert.deepEqual(plain(normalizeSettings({ searchEngine: "bing" })), plain(DEFAULT_SETTINGS));
  assert.deepEqual(
    plain(normalizeSettings({ searchEngine: "google", sidebarDensity: "compact", accent: "rose", newTabWallpaper: false, shieldDefault: false })),
    {
      searchEngine: "google",
      sidebarDensity: "compact",
      accent: "rose",
      newTabWallpaper: false,
      shieldDefault: false,
    },
  );
  assert.deepEqual(
    plain(normalizeSettings({ sidebarDensity: "spartan", accent: 42, newTabWallpaper: "yes" })),
    plain(DEFAULT_SETTINGS),
  );
});

test("readSettings/saveSettings round-trip through localStorage", () => {
  const storage = new Map();
  const first = loadSettings({ storage });
  first.exports.saveSettings({
    searchEngine: "brave",
    newTabWallpaper: false,
    sidebarDensity: "compact",
    accent: "emerald",
    shieldDefault: false,
  });
  const second = loadSettings({ storage });
  assert.deepEqual(plain(second.exports.readSettings()), {
    searchEngine: "brave",
    newTabWallpaper: false,
    sidebarDensity: "compact",
    accent: "emerald",
    shieldDefault: false,
  });
  assert.ok(storage.has("parikaram.settings"));
});

test("readSettings falls back to defaults when storage holds garbage", () => {
  const storage = new Map([["parikaram.settings", "{not json"]]);
  const { readSettings, DEFAULT_SETTINGS } = loadSettings({ storage }).exports;
  assert.deepEqual(plain(readSettings()), plain(DEFAULT_SETTINGS));
});

test("applyAccent writes the accent CSS variables on the document root", () => {
  const { exports, styleVars } = loadSettings();
  exports.applyAccent("emerald");
  assert.equal(styleVars["--accent"], "#10b981");
  assert.equal(styleVars["--accent-2"], "#34d399");
  assert.equal(styleVars["--accent-soft"], "rgba(16, 185, 129, 0.16)");
  assert.equal(styleVars["--accent-glow"], "rgba(52, 211, 153, 0.16)");
});

/* ── Shared validation guards (mirror the Rust store) ───────────────────── */

test("validateDisplayName rejects empty and whitespace-only names", () => {
  const { validateDisplayName } = loadSettings().exports;
  assert.ok(validateDisplayName(""));
  assert.ok(validateDisplayName("   "));
  assert.equal(validateDisplayName("Research"), null);
  assert.equal(validateDisplayName("  Space 42  "), null);
});

test("canDeleteProfile protects the default and last remaining profile", () => {
  const { canDeleteProfile } = loadSettings().exports;
  assert.ok(canDeleteProfile(1, "abc"));
  assert.ok(canDeleteProfile(2, "default"));
  assert.equal(canDeleteProfile(2, "abc"), null);
});

test("canDeleteSpace refuses to remove the only remaining Space", () => {
  const { canDeleteSpace } = loadSettings().exports;
  assert.ok(canDeleteSpace(1));
  assert.equal(canDeleteSpace(2), null);
});

test("SEARCH_ENGINES lists exactly the four supported engines", () => {
  const { SEARCH_ENGINES, isSearchEngineId } = loadSettings().exports;
  assert.deepEqual(Array.from(SEARCH_ENGINES, (engine) => engine.id), ["duckduckgo", "google", "brave", "perplexity"]);
  assert.equal(isSearchEngineId("brave"), true);
  assert.equal(isSearchEngineId("bing"), false);
});