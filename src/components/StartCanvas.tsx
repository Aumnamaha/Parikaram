import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowUpRight,
  BookOpen,
  Code2,
  Github,
  Newspaper,
  Pause,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Youtube,
  Info,
} from "lucide-react";
import type { BrowserSnapshot } from "../types/browser";
import { getFavicon, getHost } from "../lib/url";
import { isStartUrl } from "../lib/start-page";
import { ShortcutBadge } from "./ShortcutBadge";
import { AboutModal, ParikaramLogo } from "./ParikaramLogo";
import { getDailyWallpaper, onWallpaperUpdated, wallpaperUrl, type WallpaperState } from "../lib/wallpaper";
import { HAS_TAURI } from "../lib/tauri";

interface StartCanvasProps {
  snap: BrowserSnapshot;
  blockedCount: number;
  onRefresh: () => void;
  isActive?: boolean;
  /** New Tab ambient photo backdrop (Settings → Appearance, v0.3.25). */
  wallpaperEnabled?: boolean;
}

const FOCUS_SECONDS = 30 * 60;
const RING_RADIUS = 52;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const QUICK_LINKS = [
  { label: "GitHub", url: "https://github.com", icon: Github },
  { label: "DuckDuckGo", url: "https://duckduckgo.com", icon: Search },
  { label: "Wikipedia", url: "https://wikipedia.org", icon: BookOpen },
  { label: "Hacker News", url: "https://news.ycombinator.com", icon: Newspaper },
  { label: "MDN", url: "https://developer.mozilla.org", icon: Code2 },
  { label: "YouTube", url: "https://youtube.com", icon: Youtube },
];

const SHORTCUTS = [
  { keys: ["Mod", "K"], label: "Command palette" },
  { keys: ["Mod", "T"], label: "New tab" },
  { keys: ["Mod", "B"], label: "Toggle sidebar" },
  { keys: ["Mod", "\\"], label: "Zen mode" },
];

const SCRATCH_PREFIX = "parikaram.scratch.";

function readScratch(spaceId: string): string {
  try {
    return localStorage.getItem(SCRATCH_PREFIX + spaceId) ?? "";
  } catch {
    return "";
  }
}

function writeScratch(spaceId: string, value: string): void {
  try {
    localStorage.setItem(SCRATCH_PREFIX + spaceId, value);
  } catch {
    /* storage is best-effort */
  }
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function StartCanvas({ snap, blockedCount, onRefresh, isActive = true, wallpaperEnabled = true }: StartCanvasProps) {
  const activeSpace = snap.spaces.find((s) => s.id === snap.active_space_id);
  const spaceId = snap.active_space_id;
  const accent = activeSpace?.color ?? "var(--accent)";

  const [remaining, setRemaining] = useState(FOCUS_SECONDS);
  const [running, setRunning] = useState(false);
  const [scratch, setScratch] = useState(() => readScratch(spaceId));
  const [sessionSeconds, setSessionSeconds] = useState(0);
  const [heapMb, setHeapMb] = useState(0);
  const [aboutOpen, setAboutOpen] = useState(false);

  // Daily Spotlight wallpaper: one image, refreshed once a day by the backend.
  // `previous` stays mounted underneath so a refresh cross-fades.
  const [wallpaper, setWallpaper] = useState<{
    current: WallpaperState;
    previous: WallpaperState | null;
  } | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!HAS_TAURI) return;
    let alive = true;

    const apply = (next: WallpaperState) =>
      setWallpaper((slot) =>
        slot && wallpaperUrl(slot.current) === wallpaperUrl(next)
          ? slot
          : { current: next, previous: slot?.current ?? null },
      );

    getDailyWallpaper()
      .then((state) => {
        if (alive && state) apply(state);
      })
      .catch((err) => console.error("wallpaper: failed to load", err));

    const stop = onWallpaperUpdated((state) => {
      if (alive) apply(state);
    });

    return () => {
      alive = false;
      stop();
    };
  }, []);

  const scratchTimerRef = useRef<number | null>(null);
  const scratchValueRef = useRef(scratch);

  useEffect(() => () => {
    if (scratchTimerRef.current !== null) window.clearTimeout(scratchTimerRef.current);
    writeScratch(spaceId, scratchValueRef.current);
  }, [spaceId]);

  // Countdown that also samples renderer heap for the telemetry card.
  useEffect(() => {
    if (!running || remaining <= 0) return;
    const timer = window.setTimeout(() => setRemaining(remaining - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [running, remaining]);

  useEffect(() => {
    if (!isActive) return;
    const timer = window.setInterval(() => {
      setSessionSeconds((s) => s + 1);
      const memory = (performance as Performance & { memory?: { usedJSHeapSize?: number } }).memory;
      if (memory?.usedJSHeapSize) setHeapMb(Math.round(memory.usedJSHeapSize / (1024 * 1024)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isActive]);

  const progress = remaining / FOCUS_SECONDS;
  const elapsed = FOCUS_SECONDS - remaining;
  const finished = remaining === 0;

  const openUrl = (url: string) => {
    invoke("create_tab", { url, pinned: false }).then(onRefresh).catch(console.error);
  };

  const activate = (tabId: string) => {
    invoke("activate_tab", { tabId }).then(onRefresh).catch(console.error);
  };

  const recentTabs = snap.tabs
    .filter((t) => !isStartUrl(t.url))
    .slice(-4)
    .reverse();

  const handleScratch = (value: string) => {
    setScratch(value);
    scratchValueRef.current = value;
    if (scratchTimerRef.current !== null) window.clearTimeout(scratchTimerRef.current);
    scratchTimerRef.current = window.setTimeout(() => {
      writeScratch(spaceId, value);
      scratchTimerRef.current = null;
    }, 250);
  };

  const wallpaperSrc = wallpaperEnabled && wallpaper ? wallpaperUrl(wallpaper.current) : null;

  return (
    <div className={`relative h-full w-full overflow-hidden ${wallpaperSrc ? "wallpaper-surface" : ""}`}>
      {/* ── Daily Spotlight wallpaper: full-bleed, cross-fades on refresh ── */}
      {wallpaper && wallpaperSrc && (
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          {wallpaper.previous && (
            <img
              src={wallpaperUrl(wallpaper.previous)}
              alt=""
              className="absolute inset-0 h-full w-full object-cover"
            />
          )}
          <img
            key={wallpaperSrc}
            src={wallpaperSrc}
            alt=""
            onLoad={() => setLoadedSrc(wallpaperSrc)}
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${
              loadedSrc === wallpaperSrc ? "opacity-100" : "opacity-0"
            }`}
          />
          <div className="absolute inset-0 bg-black/35" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-black/5 to-black/45" />
        </div>
      )}

      <div className="relative h-full w-full overflow-y-auto">
        <div className="mx-auto max-w-5xl px-6 py-7">
        {/* ── Hero ── */}
        <header className="animate-rise flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="mb-2 flex items-center gap-2">
              <ParikaramLogo size="sm" variant="dark" framed />
              <span className="text-[10px] font-semibold uppercase tracking-[0.28em] text-[var(--text-muted)]">
                Spatial workspace
              </span>
            </div>
            <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)]">
              Welcome to Parikaram
            </h1>
            <p className="mt-1.5 max-w-lg text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
              You’re in{" "}
              <span className="font-medium" style={{ color: accent }}>
                {activeSpace?.name ?? "Personal"}
              </span>
              . Press <ShortcutBadge keys={["Mod", "K"]} /> for anything, or start with a surface below.
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="glass-soft mono flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] text-[var(--text-secondary)]">
              <span className="status-dot" aria-hidden="true" />
              local first
            </span>
            <span className="glass-soft mono rounded-full px-2.5 py-1 text-[10px] text-[var(--text-secondary)]">
              {snap.tabs.length} tabs
            </span>
            <button
              onClick={() => setAboutOpen(true)}
              className="glass-soft mono flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
              aria-label="About Parikaram"
            >
              <Info size={10} aria-hidden="true" />
              About Parikaram
            </button>
          </div>
        </header>

        {/* ── Bento grid ── */}
        <div className="mt-5 grid grid-cols-12 gap-3 pb-2">
          {/* Deep Flow timer */}
          <section className="bento-card col-span-12 sm:col-span-5 lg:col-span-4" aria-label="Deep Flow focus timer">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Deep Flow
              </span>
              <span className="mono text-[9.5px] text-[var(--text-muted)]">30 min</span>
            </div>

            <div className="relative mx-auto mt-3 flex h-[136px] w-[136px] items-center justify-center">
              <svg viewBox="0 0 120 120" className="absolute inset-0 -rotate-90" aria-hidden="true">
                <circle cx="60" cy="60" r={RING_RADIUS} fill="none" stroke="var(--stroke)" strokeWidth="4" />
                <circle
                  cx="60"
                  cy="60"
                  r={RING_RADIUS}
                  fill="none"
                  stroke={accent}
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={RING_CIRCUMFERENCE}
                  strokeDashoffset={RING_CIRCUMFERENCE * (1 - progress)}
                  style={{
                    transition: "stroke-dashoffset 1s linear",
                    filter: `drop-shadow(0 0 6px color-mix(in srgb, ${accent} 60%, transparent))`,
                  }}
                />
              </svg>
              <div className="text-center">
                <div className="mono text-[26px] font-medium tracking-tight text-[var(--text-primary)]">
                  {formatClock(remaining)}
                </div>
                <div className="mono mt-0.5 text-[9px] uppercase tracking-widest text-[var(--text-muted)]">
                  {finished ? "cycle complete" : running ? "in flow" : `${formatClock(elapsed)} elapsed`}
                </div>
              </div>
            </div>

            <div className="mt-3 flex gap-1.5">
              <button
                onClick={() => setRunning((p) => !p)}
                disabled={finished}
                className="btn-accent flex-1 !text-[11px]"
                aria-label={running ? "Pause focus session" : "Start focus session"}
              >
                {running ? <Pause size={12} /> : <Play size={12} />}
                {running ? "Pause" : "Start"}
              </button>
              <button
                onClick={() => {
                  setRunning(false);
                  setRemaining(FOCUS_SECONDS);
                }}
                className="btn-soft"
                aria-label="Reset focus session"
                title="Reset"
              >
                <RotateCcw size={12} />
              </button>
            </div>
          </section>

          {/* Space scratchpad */}
          <section className="bento-card col-span-12 flex flex-col sm:col-span-7 lg:col-span-8" aria-label="Space scratchpad">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Space scratchpad
              </span>
              <span className="mono text-[9.5px] text-[var(--text-muted)]">
                {activeSpace?.name ?? "Personal"} · auto-saved
              </span>
            </div>
            <textarea
              value={scratch}
              onChange={(e) => handleScratch(e.target.value)}
              placeholder="Park a thought, a URL, or the next three moves…"
              aria-label="Scratchpad for this space"
              className="mono mt-3 min-h-[136px] flex-1 resize-none bg-transparent text-[12px] leading-relaxed text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
              spellCheck={false}
            />
          </section>

          {/* Quick launch */}
          <section className="bento-card col-span-12 lg:col-span-7" aria-label="Quick launch">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Quick launch
              </span>
              <ArrowUpRight size={12} className="text-[var(--text-muted)]" aria-hidden="true" />
            </div>
            <div className="mt-3 grid grid-cols-3 gap-1.5">
              {QUICK_LINKS.map((link) => {
                const Icon = link.icon;
                return (
                  <button
                    key={link.url}
                    onClick={() => openUrl(link.url)}
                    className="group flex flex-col items-start gap-2 rounded-[11px] border border-[var(--stroke-soft)] bg-[var(--glass-quiet)] px-2.5 py-2.5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--stroke-strong)] hover:bg-[var(--glass-hover)]"
                  >
                    <Icon size={14} className="text-[var(--text-secondary)] transition-colors group-hover:text-[var(--text-primary)]" />
                    <span className="text-[11px] font-medium text-[var(--text-primary)]">{link.label}</span>
                    <span className="mono w-full truncate text-[9px] text-[var(--text-muted)]">{getHost(link.url)}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Telemetry */}
          <section className="bento-card col-span-12 sm:col-span-6 lg:col-span-5" aria-label="Session telemetry">
            <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
              Session telemetry
            </span>
            <div className="mt-3 grid grid-cols-2 gap-1.5">
              {[
                { label: "Session", value: formatClock(sessionSeconds) },
                { label: "Heap", value: heapMb > 0 ? `${heapMb} MB` : "—" },
                { label: "Open tabs", value: String(snap.tabs.length) },
                { label: "Shielded", value: String(blockedCount) },
              ].map((stat) => (
                <div key={stat.label} className="glass-soft px-2.5 py-2">
                  <div className="mono text-[15px] tabular-nums text-[var(--text-primary)]">{stat.value}</div>
                  <div className="mt-0.5 text-[9px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
                    {stat.label}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Recent tabs */}
          <section className="bento-card col-span-12 sm:col-span-6 lg:col-span-7" aria-label="Recent tabs">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Resume
              </span>
              <span className="mono text-[9.5px] text-[var(--text-muted)]">{recentTabs.length} recent</span>
            </div>

            <div className="mt-2.5 space-y-0.5">
              {recentTabs.length === 0 && (
                <p className="py-4 text-center text-[11.5px] text-[var(--text-muted)]">
                  Nothing open yet — launch a site above.
                </p>
              )}
              {recentTabs.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => activate(tab.id)}
                  className="group flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors duration-200 hover:bg-[var(--glass-quiet)]"
                >
                  {getFavicon(tab.url) ? (
                    <img src={getFavicon(tab.url)} alt="" className="h-3.5 w-3.5 flex-shrink-0 rounded-[3px]" />
                  ) : (
                    <span className="h-3.5 w-3.5 flex-shrink-0 rounded-[3px] bg-[var(--glass-hover)]" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11.5px] text-[var(--text-primary)]">
                      {tab.title || "Untitled"}
                    </span>
                    <span className="mono block truncate text-[9px] text-[var(--text-muted)]">{getHost(tab.url)}</span>
                  </span>
                  <ArrowUpRight
                    size={12}
                    className="flex-shrink-0 text-[var(--text-muted)] opacity-0 transition-opacity group-hover:opacity-100"
                    aria-hidden="true"
                  />
                </button>
              ))}
            </div>
          </section>

          {/* Shortcuts */}
          <section className="bento-card col-span-12 sm:col-span-6 lg:col-span-5" aria-label="Keyboard shortcuts">
            <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
              Muscle memory
            </span>
            <div className="mt-2.5 space-y-1">
              {SHORTCUTS.map((shortcut) => (
                <div key={shortcut.keys.join("+")} className="flex items-center justify-between py-0.5">
                  <span className="text-[11px] text-[var(--text-secondary)]">{shortcut.label}</span>
                  <ShortcutBadge keys={shortcut.keys} />
                </div>
              ))}
            </div>
            <div className="mt-3 flex items-center gap-1.5 border-t border-[var(--stroke-soft)] pt-2.5">
              <Sparkles size={11} style={{ color: accent }} aria-hidden="true" />
              <span className="text-[10px] text-[var(--text-muted)]">
                Ambient palette follows your Space
              </span>
            </div>
          </section>
        </div>

        {/* ── Brand footer ── */}
        <footer className="mt-6 flex items-center justify-between border-t border-[var(--stroke-soft)] pt-4">
          <div className="flex items-center gap-2">
            <ParikaramLogo size="sm" variant="dark" />
            <span className="text-[10px] text-[var(--text-muted)]">Parikaram v0.3.2</span>
          </div>
          <button
            onClick={() => setAboutOpen(true)}
            className="text-[10.5px] text-[var(--text-muted)] underline-offset-2 transition-colors hover:text-[var(--text-primary)] hover:underline"
          >
            About Parikaram
          </button>
        </footer>
      </div>

        {aboutOpen && <AboutModal onClose={() => setAboutOpen(false)} />}
      </div>

      {/* ── Spotlight credit, bottom-right ── */}
      {wallpaper && (
        <div className="pointer-events-none absolute bottom-3 right-3 z-10 max-w-[60%] rounded-[12px] border border-white/15 bg-black/35 px-3 py-1.5 text-right backdrop-blur-xl">
          <div className="truncate text-[11px] font-medium text-white/95">{wallpaper.current.title}</div>
          {wallpaper.current.copyright && (
            <div className="mono truncate text-[9px] text-white/60">{wallpaper.current.copyright}</div>
          )}
        </div>
      )}
    </div>
  );
}
