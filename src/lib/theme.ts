export type ThemeId = "obsidian" | "oled" | "daylight";

export interface ThemeOption {
  id: ThemeId;
  label: string;
  hint: string;
  /** Three stops used for the picker swatch. */
  swatches: [string, string, string];
}

export const THEMES: ThemeOption[] = [
  {
    id: "obsidian",
    label: "Cosmic Obsidian",
    hint: "Frosted glass over deep nebula",
    swatches: ["#07080d", "#818cf8", "#c084fc"],
  },
  {
    id: "oled",
    label: "Pure OLED",
    hint: "True black, maximum contrast",
    swatches: ["#000000", "#5b5b66", "#a2a2ac"],
  },
  {
    id: "daylight",
    label: "Frosted Daylight",
    hint: "Bright glass for daytime work",
    swatches: ["#e8ecf6", "#5b5bd6", "#ffffff"],
  },
];

const THEME_KEY = "parikaram.theme";

export function isThemeId(value: string | null): value is ThemeId {
  return value === "obsidian" || value === "oled" || value === "daylight";
}

export function readStoredTheme(): ThemeId {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    return isThemeId(stored) ? stored : "obsidian";
  } catch {
    return "obsidian";
  }
}

export function applyTheme(id: ThemeId): void {
  document.documentElement.dataset.theme = id;
  try {
    localStorage.setItem(THEME_KEY, id);
  } catch {
    /* storage can be unavailable; the in-memory theme still applies */
  }
}

export function themeLabel(id: ThemeId): string {
  return THEMES.find((t) => t.id === id)?.label ?? "Cosmic Obsidian";
}

export interface SpaceAura {
  /** Blob colours, most prominent first. */
  primary: string;
  secondary: string;
  tertiary: string;
}

const AURA_KEYWORDS: { match: string[]; aura: SpaceAura }[] = [
  { match: ["dev", "code", "lab", "build", "engineer"], aura: { primary: "#059669", secondary: "#22d3ee", tertiary: "#0f766e" } },
  { match: ["research", "study", "read", "learn", "academic"], aura: { primary: "#f59e0b", secondary: "#fb7185", tertiary: "#be123c" } },
  { match: ["work", "office", "client", "team", "product"], aura: { primary: "#0284c7", secondary: "#6366f1", tertiary: "#0e7490" } },
  { match: ["personal", "home", "life", "journal"], aura: { primary: "#6366f1", secondary: "#a855f7", tertiary: "#7c3aed" } },
];

const FALLBACK_AURA: SpaceAura = { primary: "#6366f1", secondary: "#a855f7", tertiary: "#0ea5e9" };

/**
 * Spaces get their own ambient mesh. Known space names map to curated
 * palettes; anything else falls back to the space accent plus two companions,
 * so a custom emerald space still tints the room emerald.
 */
export function auraForSpace(name?: string | null, accent?: string | null): SpaceAura {
  const normalized = (name ?? "").toLowerCase();
  for (const entry of AURA_KEYWORDS) {
    if (entry.match.some((keyword) => normalized.includes(keyword))) {
      return entry.aura;
    }
  }
  if (accent) {
    return { primary: accent, secondary: FALLBACK_AURA.secondary, tertiary: FALLBACK_AURA.tertiary };
  }
  return FALLBACK_AURA;
}
