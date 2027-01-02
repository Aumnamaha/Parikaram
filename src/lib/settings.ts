/* ─────────────────────────────────────────────────────────────────────────
   settings.ts — user customization preferences (v0.3.25).

   Persists app-level preferences (accent theme, default search engine, new
   tab wallpaper, sidebar density, shield default) in localStorage and exposes
   pure helpers shared by the Settings modal, the omnibox and the unit tests.
   `resolveOmniboxInput` mirrors the Rust `normalize_input_to_url` behaviour
   but lets the chosen search engine wrap plain-text queries.
   ───────────────────────────────────────────────────────────────────────── */

export const SETTINGS_KEY = "parikaram.settings";

/* ── Search engines ─────────────────────────────────────────────────────── */

export type SearchEngineId = "duckduckgo" | "google" | "brave" | "perplexity";

export interface SearchEngine {
  id: SearchEngineId;
  label: string;
  /** Query template: the encoded query is appended to this prefix. */
  queryUrl: (encodedQuery: string) => string;
}

export const SEARCH_ENGINES: SearchEngine[] = [
  {
    id: "duckduckgo",
    label: "DuckDuckGo",
    queryUrl: (q) => `https://duckduckgo.com/?q=${q}`,
  },
  {
    id: "google",
    label: "Google",
    queryUrl: (q) => `https://www.google.com/search?q=${q}`,
  },
  {
    id: "brave",
    label: "Brave Search",
    queryUrl: (q) => `https://search.brave.com/search?q=${q}`,
  },
  {
    id: "perplexity",
    label: "Perplexity",
    queryUrl: (q) => `https://www.perplexity.ai/search?q=${q}`,
  },
];

export function isSearchEngineId(value: unknown): value is SearchEngineId {
  return SEARCH_ENGINES.some((engine) => engine.id === value);
}

export function searchEngineById(id: SearchEngineId): SearchEngine {
  return SEARCH_ENGINES.find((engine) => engine.id === id) ?? SEARCH_ENGINES[0];
}

/* ── Omnibox resolution ─────────────────────────────────────────────────── */

/**
 * Resolves omnibox input to the URL that should be navigated to:
 * - empty / `about:blank` input falls back to the start surface,
 * - `http(s):`/`about:`/any `://` scheme passes through unchanged (Rust
 *   re-validates schemes on the native side),
 * - a bare domain (no spaces, contains a dot) becomes `https://<input>`,
 * - anything else is encoded as a search query for the selected engine.
 */
export function resolveOmniboxInput(raw: string, engineId: SearchEngineId): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed === "about:blank") return "";
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed;
  if (trimmed.startsWith("about:")) return trimmed;
  if (trimmed.includes("://")) return trimmed;
  if (!trimmed.includes(" ") && trimmed.includes(".")) return `https://${trimmed}`;
  return searchEngineById(engineId).queryUrl(encodeURIComponent(trimmed));
}

/* ── Accent themes ──────────────────────────────────────────────────────── */

export type AccentId = "indigo" | "emerald" | "cyan" | "amber" | "rose";

export interface AccentPreset {
  id: AccentId;
  label: string;
  accent: string;
  accent2: string;
}

export const ACCENTS: AccentPreset[] = [
  { id: "indigo", label: "Indigo", accent: "#6366f1", accent2: "#818cf8" },
  { id: "emerald", label: "Emerald", accent: "#10b981", accent2: "#34d399" },
  { id: "cyan", label: "Cyan", accent: "#06b6d4", accent2: "#22d3ee" },
  { id: "amber", label: "Amber", accent: "#f59e0b", accent2: "#fbbf24" },
  { id: "rose", label: "Rose", accent: "#f43f5e", accent2: "#fb7185" },
];

export function isAccentId(value: unknown): value is AccentId {
  return ACCENTS.some((preset) => preset.id === value);
}

/** Derives an rgba() soft variant from a hex accent (alpha 0.16). */
export function accentSoft(hex: string): string {
  const cleaned = hex.replace("#", "");
  const full =
    cleaned.length === 3
      ? cleaned
          .split("")
          .map((c) => c + c)
          .join("")
      : cleaned;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if ([r, g, b].some((n) => Number.isNaN(n))) return "rgba(99, 102, 241, 0.16)";
  return `rgba(${r}, ${g}, ${b}, 0.16)`;
}

/** Applies an accent preset as inline CSS variables on <html> + persists it. */
export function applyAccent(id: AccentId): void {
  const preset = ACCENTS.find((p) => p.id === id) ?? ACCENTS[0];
  const root = document.documentElement;
  root.style.setProperty("--accent", preset.accent);
  root.style.setProperty("--accent-2", preset.accent2);
  root.style.setProperty("--accent-soft", accentSoft(preset.accent));
  root.style.setProperty("--accent-glow", accentSoft(preset.accent2));
}

/* ── App settings store ─────────────────────────────────────────────────── */

export type SidebarDensity = "comfortable" | "compact";

export interface AppSettings {
  searchEngine: SearchEngineId;
  /** New Tab ambient photo backdrop (Daily Spotlight wallpaper). */
  newTabWallpaper: boolean;
  sidebarDensity: SidebarDensity;
  accent: AccentId;
  /** Default tracker-blocking state applied on launch. */
  shieldDefault: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  searchEngine: "duckduckgo",
  newTabWallpaper: true,
  sidebarDensity: "comfortable",
  accent: "indigo",
  shieldDefault: true,
};

export function normalizeSettings(raw: unknown): AppSettings {
  const source = (raw ?? {}) as Partial<AppSettings>;
  return {
    searchEngine: isSearchEngineId(source.searchEngine) ? source.searchEngine : DEFAULT_SETTINGS.searchEngine,
    newTabWallpaper:
      typeof source.newTabWallpaper === "boolean" ? source.newTabWallpaper : DEFAULT_SETTINGS.newTabWallpaper,
    sidebarDensity:
      source.sidebarDensity === "compact" || source.sidebarDensity === "comfortable"
        ? source.sidebarDensity
        : DEFAULT_SETTINGS.sidebarDensity,
    accent: isAccentId(source.accent) ? source.accent : DEFAULT_SETTINGS.accent,
    shieldDefault:
      typeof source.shieldDefault === "boolean" ? source.shieldDefault : DEFAULT_SETTINGS.shieldDefault,
  };
}

export function readSettings(): AppSettings {
  try {
    const stored = localStorage.getItem(SETTINGS_KEY);
    if (!stored) return { ...DEFAULT_SETTINGS };
    return normalizeSettings(JSON.parse(stored));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* storage can be unavailable; the in-memory settings still apply */
  }
}

/* ── Shared validation guards (mirror src-tauri/src/store.rs) ───────────── */

/** Trims a display name and rejects names that are empty after trimming. */
export function validateDisplayName(raw: string): string | null {
  const trimmed = raw.trim();
  return trimmed.length === 0 ? "Name cannot be empty" : null;
}

/** Guards profile deletion: `default` and the last remaining profile go. */
export function canDeleteProfile(totalProfiles: number, requestedId: string): string | null {
  if (totalProfiles <= 1) return "Cannot delete the last remaining profile";
  if (requestedId === "default") return "The Default profile cannot be deleted";
  return null;
}

/** Guards space deletion: at least one Space must always remain. */
export function canDeleteSpace(totalSpaces: number): string | null {
  if (totalSpaces <= 1) return "Cannot delete the only remaining Space";
  return null;
}