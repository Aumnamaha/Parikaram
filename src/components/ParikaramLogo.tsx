import { useEffect } from "react";
import type { CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Download, Github, X } from "lucide-react";
import { HAS_TAURI } from "../lib/tauri";
import { ShortcutBadge } from "./ShortcutBadge";

/* ─────────────────────────────────────────────────────────────────────────
   ParikaramLogo — crisp inline SVG replica of the official two-piece
   geometric Parikaram "P" monogram (top angular hook + lower angled stem),
   matching the brand assets in public/logos/parikaram-logo-light.png and
   parikaram-logo-dark.png.
   ───────────────────────────────────────────────────────────────────────── */

export type ParikaramLogoVariant = "dark" | "light";
export type ParikaramLogoSize = "sm" | "md" | "lg";

const LOGO_PX: Record<ParikaramLogoSize, number> = { sm: 20, md: 28, lg: 44 };

/* Exact polygon vertices traced from public/logos/parikaram-logo-dark.png
   (component 1: wide upper-right hexagonal "P" arch; component 2: lower-left
   angled stem with horizontal top-left wing). Normalized to a 0..100 viewBox
   over the mark's tight bounding box so the SVG matches the brand mark 1:1. */
const MARK_ARCH_POINTS =
  "25.7,0.4 12.45,25.2 73.09,25.6 75.9,32.8 63.86,60.8 87.95,60.8 100,32.8 85.94,0.4";
const MARK_STEM_POINTS =
  "0.4,36.4 10.44,60.4 24.1,61.6 7.63,100 35.74,100 55.82,53.2 49,36.4";

interface ParikaramLogoProps {
  size?: ParikaramLogoSize;
  /** "dark" = white mark (dark-mode asset), "light" = black mark (light-mode asset). */
  variant?: ParikaramLogoVariant;
  /** Wrap the mark in a dark obsidian rounded badge with a subtle border glow. */
  framed?: boolean;
  className?: string;
}

export function ParikaramLogo({
  size = "md",
  variant = "dark",
  framed = false,
  className = "",
}: ParikaramLogoProps) {
  const px = LOGO_PX[size];
  const mark = variant === "dark" ? "#f5f5f7" : "#0a0a0c";

  const svg = (
    <svg
      width={px}
      height={px}
      viewBox="0 0 100 100"
      fill="none"
      aria-hidden="true"
      role="img"
      style={{ display: "block" }}
    >
      {/* Component 1: wide upper-right hexagonal P arch */}
      <polygon points={MARK_ARCH_POINTS} fill={mark} />
      {/* Component 2: lower-left angled stem with top-left wing */}
      <polygon points={MARK_STEM_POINTS} fill={mark} />
    </svg>
  );

  if (!framed) {
    return (
      <span className={`inline-flex shrink-0 items-center justify-center ${className}`}>{svg}</span>
    );
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-[10px] border border-white/10 ${className}`}
      style={{
        width: px + 14,
        height: px + 14,
        background:
          "radial-gradient(120% 120% at 30% 20%, rgba(99,102,241,0.22), transparent 70%), #0a0a0f",
        boxShadow: "0 0 0 1px rgba(255,255,255,0.04), 0 0 14px rgba(99,102,241,0.18)",
      }}
    >
      {svg}
    </span>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   AboutModal — glassmorphic overlay with the brand mark, release badge,
   stack specs, shortcut cheat-sheet, and GitHub Releases download link.
   Hides native child webviews while open so WebView2 never occludes it.
   ───────────────────────────────────────────────────────────────────────── */

const RELEASES_URL = "https://github.com/Aumnamaha/Parikaram/releases";

const ABOUT_SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ["Mod", "K"], label: "Command palette" },
  { keys: ["Mod", "T"], label: "New tab" },
  { keys: ["Mod", "W"], label: "Close tab" },
  { keys: ["Mod", "L"], label: "Focus address bar" },
  { keys: ["Mod", "B"], label: "Toggle sidebar" },
  { keys: ["Mod", "E"], label: "Toggle AI sidebar" },
  { keys: ["Mod", "Shift", "W"], label: "Spatial work canvas" },
  { keys: ["Mod", "Shift", "H"], label: "History drawer" },
  { keys: ["Mod", "\\"], label: "Zen mode" },
  { keys: ["Escape"], label: "Close overlays" },
];

const STACK_SPECS: Array<[string, string]> = [
  ["Shell", "Tauri v2 · Rust"],
  ["UI", "React 19 · TypeScript · Tailwind v4"],
  ["Storage", "SQLite + FTS5"],
  ["AI", "Local LM Studio / Ollama via SSE"],
  ["Shield", "Native adblock & tracker filter"],
];

export function AboutModal({ onClose }: { onClose: () => void }) {
  // Keep native webviews out of the way while this overlay is mounted.
  useEffect(() => {
    if (!HAS_TAURI) return;
    invoke("set_overlay_hidden", { hidden: true }).catch(console.error);
    return () => {
      invoke("set_overlay_hidden", { hidden: false }).catch(console.error);
    };
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [onClose]);

  return (
    <div
      className="animate-fade fixed inset-0 z-[80] flex items-center justify-center bg-black/55 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="About Parikaram"
      onClick={onClose}
      style={{ WebkitAppRegion: "no-drag" } as CSSProperties}
    >
      <div
        className="glass relative mx-4 flex max-h-[86vh] w-full max-w-[620px] flex-col overflow-y-auto rounded-[18px] border border-white/10 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label="Close About dialog"
          className="icon-btn absolute right-3.5 top-3.5 h-7 min-w-7"
        >
          <X size={14} />
        </button>

        {/* Brand header */}
        <div className="flex items-center gap-3.5">
          <ParikaramLogo size="lg" variant="dark" framed />
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
                Parikaram
              </h2>
              <span className="rounded-full border border-[var(--stroke)] bg-[var(--glass-quiet)] px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[var(--accent)]">
                v0.3.1
              </span>
            </div>
            <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
              Lightweight native desktop browser &amp; spatial AI work environment
            </p>
          </div>
        </div>

        {/* Feature summary */}
        <p className="mt-4 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
          Parikaram pairs a native Rust shell with a fast React front end: multi-space tabbed
          browsing, a built-in adblock shield, FTS5 history, and a local-first AI workspace that
          streams from your own LM Studio or Ollama models.
        </p>

        {/* Stack specs */}
        <div className="mt-4 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {STACK_SPECS.map(([label, value]) => (
            <div
              key={label}
              className="flex items-center justify-between rounded-[10px] border border-[var(--stroke-soft)] bg-[var(--glass-quiet)] px-3 py-1.5"
            >
              <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
                {label}
              </span>
              <span className="text-[11.5px] text-[var(--text-primary)]">{value}</span>
            </div>
          ))}
        </div>

        {/* Shortcut cheat-sheet */}
        <div className="mt-5">
          <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
            Keyboard shortcuts
          </span>
          <div className="mt-2 grid grid-cols-1 gap-x-6 sm:grid-cols-2">
            {ABOUT_SHORTCUTS.map((s) => (
              <div key={s.label} className="flex items-center justify-between py-1">
                <span className="text-[11.5px] text-[var(--text-secondary)]">{s.label}</span>
                <ShortcutBadge keys={s.keys} />
              </div>
            ))}
          </div>
        </div>

        {/* Download link */}
        <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-[var(--stroke-soft)] pt-4">
          <a
            href={RELEASES_URL}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 rounded-[10px] bg-[var(--accent)] px-3.5 py-2 text-[12px] font-semibold text-white transition-opacity hover:opacity-90"
          >
            <Download size={13} />
            Download installers
          </a>
          <a
            href="https://github.com/Aumnamaha/Parikaram"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 rounded-[10px] border border-[var(--stroke)] px-3.5 py-2 text-[12px] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
          >
            <Github size={13} />
            Source on GitHub
          </a>
        </div>
      </div>
    </div>
  );
}