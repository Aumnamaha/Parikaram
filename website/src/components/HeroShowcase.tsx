import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  Command,
  Download,
  Github,
  Globe,
  Layers,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

const GITHUB_URL = "https://github.com/Aumnamaha/Parikaram";
const RELEASES_URL = `${GITHUB_URL}/releases`;

type Mode = "browse" | "work";

const BROWSE_TABS = [
  { title: "Orbital mechanics — 101", host: "astrophysics.example", active: true },
  { title: "Deep Flow · focus session", host: "parikaram.app", active: false },
  { title: "Rust async book", host: "rust-lang.example", active: false },
];

const WORK_NODES = [
  { id: "lead", label: "Lead Agent", detail: "Plans & delegates", x: 250, y: 40, color: "var(--color-nebula-violet)" },
  { id: "scout", label: "Web Scout", detail: "Reads live pages", x: 70, y: 150, color: "var(--color-sky)" },
  { id: "code", label: "Code Helper", detail: "Writes & explains", x: 250, y: 165, color: "var(--color-aurora)" },
  { id: "research", label: "Research Node", detail: "Compares sources", x: 420, y: 150, color: "var(--color-nova)" },
] as const;

const WORK_LINKS: Array<[string, string]> = [
  ["lead", "scout"],
  ["lead", "code"],
  ["lead", "research"],
  ["scout", "research"],
];

const PALETTE_COMMANDS = [
  { keys: ["Ctrl", "K"], label: "Toggle command palette" },
  { keys: ["Ctrl", "T"], label: "New tab" },
  { keys: ["Ctrl", "Shift", "Space"], label: "Quick Launch" },
  { keys: ["Ctrl", "W"], label: "Switch to Work canvas" },
  { keys: ["Ctrl", "E"], label: "Toggle AI assistant" },
  { keys: ["Ctrl", "D"], label: "Start Deep Flow timer" },
];

const QUICK_LAUNCH = [
  "Search or type a URL",
  "Open Space Scratchpad",
  "Start Deep Flow 30:00",
  "Toggle shield on this site",
];

function formatClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function HeroShowcase() {
  const [mode, setMode] = useState<Mode>("browse");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [flowSeconds, setFlowSeconds] = useState(30 * 60);
  const [flowRunning, setFlowRunning] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  const [activeQuick, setActiveQuick] = useState(0);
  const sectionRef = useRef<HTMLElement | null>(null);

  /* Ctrl+K toggles the command palette; Escape closes it. */
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
      if (e.key === "Escape") setPaletteOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /* Deep Flow countdown */
  useEffect(() => {
    if (!flowRunning) return;
    const id = window.setInterval(() => {
      setFlowSeconds((s) => {
        if (s <= 1) {
          setFlowRunning(false);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [flowRunning]);

  const onQuickKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveQuick((i) => (i + 1) % QUICK_LAUNCH.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveQuick((i) => (i - 1 + QUICK_LAUNCH.length) % QUICK_LAUNCH.length);
    } else if (e.key === "Enter" && quickQuery.trim().length > 0) {
      e.preventDefault();
      setQuickQuery("");
    }
  };

  return (
    <section id="top" ref={sectionRef} className="relative overflow-hidden" style={{ containerType: "inline-size" }}>
      {/* Cosmic horizon glow behind the hero */}
      <div className="cosmic-horizon" aria-hidden="true" />
      <div className="shooting-star" style={{ top: "12%", left: "6%", animationDelay: "1.4s" }} aria-hidden="true" />
      <div className="shooting-star" style={{ top: "26%", left: "58%", animationDelay: "5.6s" }} aria-hidden="true" />

      <div className="container-page relative z-10 flex flex-col items-center pb-20 pt-36 text-center">
        <a href={RELEASES_URL} className="chip fade-up">
          <Sparkles size={13} className="text-[var(--color-star-gold)]" />
          v0.3.2 Public Release · Windows, macOS &amp; Linux
        </a>

        <h1 className="text-display mt-6 max-w-[880px] fade-up" style={{ animationDelay: "0.08s" }}>
          A browser and work environment, <span className="gradient-text">reimagined across the cosmos</span> for you
          and your agents.
        </h1>

        <p className="text-lede mt-5 max-w-[620px] fade-up" style={{ animationDelay: "0.16s" }}>
          Fast, private and fully built in Rust — with a spatial canvas where your agents browse, compare and build
          in the open, and you keep everything.
        </p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3 fade-up" style={{ animationDelay: "0.24s" }}>
          <a href={RELEASES_URL} className="btn-primary">
            <Download size={15} />
            Download v0.3.2
          </a>
          <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="btn-ghost">
            <Github size={15} />
            Star on GitHub
          </a>
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="btn-ghost !px-3"
            aria-label="Open the command palette demo"
          >
            <Command size={14} />
            <span className="kbd">Ctrl</span>
            <span className="kbd">K</span>
          </button>
        </div>

        {/* ── Interactive mock Parikaram window ─────────────────────────── */}
        <div className="glass-strong fade-up relative mt-14 w-full max-w-[980px] rounded-[22px] p-2 text-left shadow-[0_0_80px_rgba(142,155,255,0.14)]" style={{ animationDelay: "0.32s" }}>
          {/* Window chrome */}
          <div className="flex items-center gap-3 px-3 py-2">
            <span className="flex gap-1.5" aria-hidden="true">
              <i className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" />
              <i className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" />
              <i className="h-2.5 w-2.5 rounded-full bg-[#28c840]" />
            </span>
            <div className="glass-control flex h-7 flex-1 items-center gap-2 rounded-[9px] px-3 text-[11.5px] text-[var(--color-faint)]">
              <Lock size={11} className="text-[var(--color-aurora)]" />
              parikaram.app — {mode === "browse" ? "Browse Mode" : "Spatial Work Mode"}
            </div>
            {/* Mode toggle */}
            <div className="glass-control flex rounded-[10px] p-0.5" role="tablist" aria-label="Demo mode">
              {(["browse", "work"] as const).map((m) => (
                <button
                  key={m}
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => setMode(m)}
                  className={`flex items-center gap-1.5 rounded-[8px] px-3 py-1 text-[11.5px] font-semibold transition-all ${
                    mode === m
                      ? "bg-[var(--color-nebula-violet)]/25 text-[var(--color-starlight)] shadow-[0_0_12px_rgba(142,155,255,0.35)]"
                      : "text-[var(--color-faint)] hover:text-[var(--color-text)]"
                  }`}
                >
                  {m === "browse" ? <Globe size={11} /> : <Layers size={11} />}
                  {m === "browse" ? "Browse" : "Work"}
                </button>
              ))}
            </div>
          </div>

          {/* Window body */}
          <div className="relative mt-1 min-h-[380px] overflow-hidden rounded-[16px] border border-white/6 bg-[#0a0b13]/80">
            {mode === "browse" ? (
              <div className="grid grid-cols-1 gap-3 p-3 md:grid-cols-[1fr_240px]">
                {/* Tabs + page */}
                <div className="flex flex-col gap-3">
                  <div className="flex gap-1.5 overflow-x-auto">
                    {BROWSE_TABS.map((tab) => (
                      <span
                        key={tab.title}
                        className={`flex items-center gap-2 whitespace-nowrap rounded-[9px] border px-3 py-1.5 text-[11px] ${
                          tab.active
                            ? "border-[var(--color-nebula-violet)]/40 bg-[var(--color-nebula-violet)]/14 text-[var(--color-text)]"
                            : "border-white/6 bg-white/3 text-[var(--color-faint)]"
                        }`}
                      >
                        <Globe size={10} />
                        {tab.title}
                      </span>
                    ))}
                  </div>
                  <div className="card flex-1 p-5">
                    <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--color-aurora)]">
                      <ShieldCheck size={13} />
                      Shield active · 14 trackers blocked
                    </div>
                    <p className="mt-3 text-[15px] font-semibold">Orbital mechanics, rendered natively</p>
                    <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--color-muted)]">
                      Pages draw through WebView2 on Windows and WKWebView on macOS — the engine your system already
                      ships. No second browser engine to download.
                    </p>
                    <div className="mt-4 space-y-2">
                      {["cdn.tracker-network.example", "ads.telemetry-grid.example", "pixels.social-track.example"].map((d) => (
                        <div key={d} className="flex items-center justify-between rounded-[9px] border border-white/6 bg-white/3 px-3 py-1.5 text-[11px]">
                          <span className="font-mono text-[var(--color-faint)] line-through">{d}</span>
                          <span className="text-[var(--color-aurora)]">blocked</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  {/* Quick Launch */}
                  <div className="card p-3">
                    <div className="glass-control relative flex items-center gap-2 rounded-[10px] px-3 py-2">
                      <Search size={12} className="shrink-0 text-[var(--color-faint)]" />
                      {quickQuery.trim().length === 0 && (
                        <span className="pointer-events-none absolute left-9 text-[12px] text-[var(--color-faint)]">
                          Quick Launch — Ctrl+Shift+Space
                        </span>
                      )}
                      <input
                        value={quickQuery}
                        onChange={(e) => setQuickQuery(e.target.value)}
                        onKeyDown={onQuickKey}
                        aria-label="Quick Launch demo input"
                        className="w-full bg-transparent text-[12px] text-[var(--color-text)] outline-none"
                      />
                    </div>
                    {quickQuery.trim().length > 0 && (
                      <div className="mt-2 space-y-1">
                        {QUICK_LAUNCH.map((q, i) => (
                          <div
                            key={q}
                            className={`rounded-[8px] px-3 py-1.5 text-[11.5px] ${
                              i === activeQuick ? "bg-[var(--color-nebula-violet)]/18 text-[var(--color-starlight)]" : "text-[var(--color-muted)]"
                            }`}
                          >
                            {q}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Right rail: Deep Flow + Scratchpad */}
                <div className="flex flex-col gap-3">
                  <div className="card p-4">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--color-faint)]">Deep Flow</div>
                    <div className="mt-2 font-mono text-[30px] font-semibold tabular-nums tracking-tight text-[var(--color-starlight)]">
                      {formatClock(flowSeconds)}
                    </div>
                    <div className="mt-3 flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setFlowRunning((v) => !v)}
                        className="glass-control flex flex-1 items-center justify-center gap-1.5 rounded-[9px] py-1.5 text-[11px] font-semibold"
                      >
                        {flowRunning ? <Pause size={11} /> : <Play size={11} />}
                        {flowRunning ? "Pause" : "Start"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFlowRunning(false);
                          setFlowSeconds(30 * 60);
                        }}
                        className="glass-control flex items-center justify-center rounded-[9px] px-2.5 py-1.5"
                        aria-label="Reset Deep Flow timer"
                      >
                        <RotateCcw size={11} />
                      </button>
                    </div>
                  </div>
                  <div className="card flex-1 p-4">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--color-faint)]">Space Scratchpad</div>
                    <textarea
                      defaultValue={"· launch checklist\n· compare LM Studio vs Ollama\n· idea: orbital UI motif"}
                      aria-label="Space Scratchpad demo"
                      className="mt-2 h-[120px] w-full resize-none bg-transparent font-mono text-[11px] leading-relaxed text-[var(--color-muted)] outline-none"
                    />
                  </div>
                </div>
              </div>
            ) : (
              /* Spatial Work Mode */
              <div className="relative h-[380px]">
                <svg viewBox="0 0 560 260" className="absolute inset-0 h-full w-full" aria-hidden="true">
                  {WORK_LINKS.map(([a, b]) => {
                    const na = WORK_NODES.find((n) => n.id === a);
                    const nb = WORK_NODES.find((n) => n.id === b);
                    if (!na || !nb) return null;
                    const midY = (na.y + nb.y) / 2 + 26;
                    return (
                      <path
                        key={`${a}-${b}`}
                        className="agent-link"
                        d={`M ${na.x + 70} ${na.y + 26} C ${na.x + 70} ${midY}, ${nb.x + 70} ${midY}, ${nb.x + 70} ${nb.y + 26}`}
                        fill="none"
                        stroke="rgba(142,155,255,0.5)"
                        strokeWidth={1.4}
                      />
                    );
                  })}
                </svg>
                {WORK_NODES.map((n, i) => (
                  <div
                    key={n.id}
                    className="glass-strong float-slow absolute w-[176px] rounded-[14px] p-3"
                    style={{ left: `${(n.x / 560) * 100}%`, top: `${(n.y / 260) * 100}%`, animationDelay: `${i * 0.7}s` }}
                  >
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full twinkle" style={{ background: n.color, boxShadow: `0 0 8px ${n.color}` }} />
                      <span className="text-[11.5px] font-semibold">{n.label}</span>
                    </div>
                    <div className="mt-1 text-[10.5px] text-[var(--color-faint)]">{n.detail}</div>
                    <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/8">
                      <div className="h-full rounded-full" style={{ width: `${64 + i * 9}%`, background: n.color }} />
                    </div>
                  </div>
                ))}
                <div className="glass absolute bottom-3 left-3 right-3 rounded-[12px] px-3 py-2 text-[11px] text-[var(--color-muted)]">
                  <span className="font-semibold text-[var(--color-starlight)]">Task:</span> compare Uptime Kuma, Gatus
                  and OpenStatus — helpers run in parallel, results stay on the canvas.
                </div>
              </div>
            )}

            {/* Ctrl+K command palette overlay */}
            {paletteOpen && (
              <div
                className="absolute inset-0 z-20 flex items-start justify-center bg-black/45 pt-14 backdrop-blur-[6px]"
                onClick={() => setPaletteOpen(false)}
                role="dialog"
                aria-modal="true"
                aria-label="Command palette"
              >
                <div
                  className="glass-strong fade-up w-[420px] max-w-[92%] rounded-[16px] p-2 shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="glass-control flex items-center gap-2 rounded-[10px] px-3 py-2">
                    <Command size={13} className="text-[var(--color-nebula-violet)]" />
                    <span className="text-[12px] text-[var(--color-faint)]">Type a command…</span>
                  </div>
                  <div className="mt-2 space-y-0.5">
                    {PALETTE_COMMANDS.map((c) => (
                      <div
                        key={c.label}
                        className="flex cursor-default items-center justify-between rounded-[9px] px-3 py-2 text-[12px] transition-colors hover:bg-white/6"
                      >
                        <span className="text-[var(--color-text)]">{c.label}</span>
                        <span className="flex gap-1">
                          {c.keys.map((k) => (
                            <span key={k} className="kbd">
                              {k}
                            </span>
                          ))}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-1 border-t border-white/8 px-3 py-2 text-[10.5px] text-[var(--color-faint)]">
                    Press <span className="kbd">Esc</span> or Ctrl+K to close
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}