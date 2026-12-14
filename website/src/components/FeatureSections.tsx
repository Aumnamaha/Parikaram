import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import {
  Apple,
  ChevronDown,
  Code2,
  Cpu,
  Download,
  FolderOpen,
  Gauge,
  Github,
  ListChecks,
  Monitor,
  NotebookPen,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
  Table2,
  Terminal,
  Timer,
  Zap,
} from "lucide-react";

const GITHUB_URL = "https://github.com/Aumnamaha/Parikaram";
const RELEASES_URL = `${GITHUB_URL}/releases`;

/* ── Shared helpers ────────────────────────────────────────────────────── */

export function Reveal({
  children,
  className = "",
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            el.classList.add("is-visible");
            io.disconnect();
          }
        }
      },
      { threshold: 0.12 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} className={`reveal ${className}`} style={{ transitionDelay: `${delay}s` }}>
      {children}
    </div>
  );
}

export function SectionHead({
  id,
  title,
  lede,
  align = "center",
}: {
  id?: string;
  title: ReactNode;
  lede: string;
  align?: "center" | "left";
}) {
  return (
    <Reveal className={align === "center" ? "text-center" : "text-left"}>
      <h2 id={id} className="text-headline">
        {title}
      </h2>
      <p className={`text-lede mt-4 max-w-[640px] ${align === "center" ? "mx-auto" : ""}`}>{lede}</p>
    </Reveal>
  );
}

/* ── #browser — First, a great browser. ───────────────────────────────── */

const TRACKERS = [
  "cdn.tracker-network.example",
  "static.hotjar-mirror.example",
  "connect.social-pixel.example",
  "www.gtag-manager.example",
  "securepubads.double-grid.example",
  "pixel.reddit-track.example",
];

export function BrowserSection() {
  const [blocked, setBlocked] = useState<boolean[]>(() => TRACKERS.map(() => false));
  const [scanning, setScanning] = useState(false);
  const blockedCount = blocked.filter(Boolean).length;
  const done = !scanning && blockedCount === TRACKERS.length;

  const runScan = () => {
    if (scanning) return;
    if (done) {
      setBlocked(TRACKERS.map(() => false));
      return;
    }
    setScanning(true);
  };

  useEffect(() => {
    if (!scanning) return;
    const id = window.setInterval(() => {
      setBlocked((prev) => {
        const nextIdx = prev.findIndex((b) => !b);
        if (nextIdx === -1) {
          setScanning(false);
          return prev;
        }
        const next = [...prev];
        next[nextIdx] = true;
        return next;
      });
    }, 420);
    return () => window.clearInterval(id);
  }, [scanning]);

  return (
    <section id="browser" className="section">
      <div className="container-page">
        <SectionHead
          id="browser-title"
          title={<>First, a great browser.</>}
          lede="Fast, private and fully featured — a native Rust shield, the engine your system already ships, and everything one shortcut away."
        />

        <div className="mt-14 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Ad & tracker shield demo */}
          <Reveal className="lg:col-span-2">
            <div className="card h-full p-6">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--color-aurora)]">
                <ShieldCheck size={14} />
                Native Rust shield
              </div>
              <h3 className="mt-2 text-[20px] font-semibold tracking-tight">Ads and trackers, gone at the network layer.</h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--color-muted)]">
                A pure-Rust Adblock-Plus filter engine turns requests away before a page can load them. Watch the
                scan block trackers one by one.
              </p>

              <div className="mt-5 flex items-center gap-3">
                <button type="button" onClick={runScan} className="btn-primary !py-2 !text-[12.5px]">
                  <Zap size={13} />
                  {scanning ? "Blocking…" : done ? "Reset scan" : "Run shield scan"}
                </button>
                <div className="glass-control rounded-[12px] px-4 py-2 font-mono text-[13px] tabular-nums">
                  <span className="text-[var(--color-aurora)]">{blockedCount}</span>
                  <span className="text-[var(--color-faint)]"> / {TRACKERS.length} blocked</span>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {TRACKERS.map((domain, i) => (
                  <div
                    key={domain}
                    className={`flex items-center justify-between rounded-[10px] border px-3 py-2 font-mono text-[11px] transition-all duration-300 ${
                      blocked[i]
                        ? "border-[var(--color-aurora)]/30 bg-[var(--color-aurora)]/8 text-[var(--color-faint)]"
                        : "border-white/7 bg-white/3 text-[var(--color-muted)]"
                    }`}
                  >
                    <span className={blocked[i] ? "line-through" : ""}>{domain}</span>
                    <span className={blocked[i] ? "text-[var(--color-aurora)]" : "text-[var(--color-faint)]"}>
                      {blocked[i] ? "blocked" : "pending"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </Reveal>

          {/* Engine speed card */}
          <Reveal delay={0.08}>
            <div className="card h-full p-6">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--color-starlight)]">
                <Gauge size={14} />
                System engine rendering
              </div>
              <h3 className="mt-2 text-[20px] font-semibold tracking-tight">WebView2 &amp; WKWebView, natively.</h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--color-muted)]">
                Pages draw through WebView2 on Windows and WKWebView on macOS — no second browser engine to download,
                hold in memory, or patch.
              </p>
              <ul className="mt-4 space-y-2 text-[12.5px]">
                {["Instant to start", "Lighter on memory", "Longer on battery"].map((b) => (
                  <li key={b} className="flex items-center gap-2 text-[var(--color-text)]">
                    <Sparkles size={12} className="text-[var(--color-star-gold)]" />
                    {b}
                  </li>
                ))}
              </ul>
              <div className="mt-5 flex items-baseline gap-2">
                <span className="font-mono text-[34px] font-semibold tracking-tight text-[var(--color-nebula-violet)]">~18.5 MB</span>
                <span className="text-[11.5px] text-[var(--color-faint)]">binary footprint</span>
              </div>
            </div>
          </Reveal>

          {/* Launcher card */}
          <Reveal className="lg:col-span-3" delay={0.05}>
            <div className="card flex flex-col items-start justify-between gap-4 p-6 sm:flex-row sm:items-center">
              <div>
                <h3 className="text-[20px] font-semibold tracking-tight">Everything, one shortcut away.</h3>
                <p className="mt-1.5 max-w-[520px] text-[13px] leading-relaxed text-[var(--color-muted)]">
                  Tabs, tasks, notes, history and downloads — Quick Launch works from anywhere on your desktop.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="kbd">Ctrl</span>
                <span className="kbd">Shift</span>
                <span className="kbd">Space</span>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* ── #work — Work, on an infinite canvas. ─────────────────────────────── */

interface BoardCard {
  id: string;
  title: string;
  kind: "table" | "code" | "note";
  x: number;
  y: number;
}

const INITIAL_CARDS: BoardCard[] = [
  { id: "table", title: "Status page comparison", kind: "table", x: 24, y: 24 },
  { id: "code", title: "docker-compose.yml", kind: "code", x: 356, y: 60 },
  { id: "note", title: "Research note", kind: "note", x: 160, y: 250 },
];

export function WorkSection() {
  const [cards, setCards] = useState<BoardCard[]>(INITIAL_CARDS);
  const [selected, setSelected] = useState<string | null>("table");
  const dragRef = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      const board = boardRef.current;
      if (!drag || !board) return;
      const rect = board.getBoundingClientRect();
      const x = Math.min(Math.max(e.clientX - rect.left - drag.dx, 0), rect.width - 120);
      const y = Math.min(Math.max(e.clientY - rect.top - drag.dy, 0), rect.height - 48);
      setCards((prev) => prev.map((c) => (c.id === drag.id ? { ...c, x, y } : c)));
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, []);

  const startDrag = (e: ReactPointerEvent, card: BoardCard) => {
    const board = boardRef.current;
    if (!board) return;
    const rect = board.getBoundingClientRect();
    dragRef.current = { id: card.id, dx: e.clientX - rect.left - card.x, dy: e.clientY - rect.top - card.y };
    setSelected(card.id);
  };

  return (
    <section id="work" className="section">
      <div className="container-page">
        <SectionHead
          id="work-title"
          title={<>Work, on an infinite canvas.</>}
          lede="Describe the outcome. Agents open real pages, compare and build in parallel — and leave you something to keep. Drag the cards below."
        />

        <Reveal className="mt-6 text-center">
          <span className="chip">
            <Sparkles size={12} className="text-[var(--color-nebula-violet)]" />
            “Compare Uptime Kuma, Gatus and OpenStatus, then build the one that fits.”
          </span>
        </Reveal>

        {/* Draggable spatial board */}
        <Reveal className="mt-10">
          <div
            ref={boardRef}
            className="card relative h-[440px] w-full overflow-hidden"
            style={{
              backgroundImage:
                "radial-gradient(rgba(142,155,255,0.14) 1px, transparent 1px)",
              backgroundSize: "26px 26px",
            }}
          >
            {cards.map((card) => (
              <div
                key={card.id}
                onPointerDown={(e) => startDrag(e, card)}
                className={`glass-strong absolute w-[300px] cursor-grab select-none rounded-[16px] p-4 transition-shadow active:cursor-grabbing ${
                  selected === card.id ? "shadow-[0_0_0_1.5px_rgba(142,155,255,0.7),0_0_28px_rgba(142,155,255,0.3)]" : ""
                }`}
                style={{ left: card.x, top: card.y, touchAction: "none" }}
              >
                <div className="flex items-center gap-2 text-[12px] font-semibold">
                  {card.kind === "table" && <Table2 size={13} className="text-[var(--color-starlight)]" />}
                  {card.kind === "code" && <Code2 size={13} className="text-[var(--color-aurora)]" />}
                  {card.kind === "note" && <NotebookPen size={13} className="text-[var(--color-nova)]" />}
                  {card.title}
                </div>

                {card.kind === "table" && (
                  <table className="mt-3 w-full text-[11px]">
                    <thead>
                      <tr className="text-left text-[var(--color-faint)]">
                        <th className="pb-1 font-medium">Tool</th>
                        <th className="pb-1 font-medium">Setup</th>
                        <th className="pb-1 font-medium">Fits</th>
                      </tr>
                    </thead>
                    <tbody className="text-[var(--color-muted)]">
                      <tr className="border-t border-white/7"><td className="py-1.5">Uptime Kuma</td><td>Easy</td><td className="text-[var(--color-aurora)]">✓ picked</td></tr>
                      <tr className="border-t border-white/7"><td className="py-1.5">Gatus</td><td>Config</td><td>—</td></tr>
                      <tr className="border-t border-white/7"><td className="py-1.5">OpenStatus</td><td>Hosted</td><td>—</td></tr>
                    </tbody>
                  </table>
                )}

                {card.kind === "code" && (
                  <pre className="mt-3 overflow-hidden rounded-[10px] bg-black/40 p-3 font-mono text-[10.5px] leading-relaxed text-[var(--color-muted)]">
{`services:
  uptime-kuma:
    image: louislam/uptime-kuma
    ports: ["3001:3001"]
    volumes: ["./data:/app/data"]
    restart: unless-stopped`}
                  </pre>
                )}

                {card.kind === "note" && (
                  <p className="mt-3 text-[11.5px] leading-relaxed text-[var(--color-muted)]">
                    Uptime Kuma wins on setup time and alert channels. Agents wrote the compose file, tested the
                    endpoint, and left the tasks below — everything stays on the canvas.
                  </p>
                )}
              </div>
            ))}

            <div className="glass absolute bottom-3 left-3 right-3 flex flex-wrap items-center gap-2 rounded-[12px] px-3 py-2 text-[11px] text-[var(--color-muted)]">
              <span className="flex items-center gap-1.5"><Terminal size={11} className="text-[var(--color-aurora)]" /> MCP servers</span>
              <span className="flex items-center gap-1.5"><FolderOpen size={11} className="text-[var(--color-star-gold)]" /> Local folders you grant</span>
              <span className="flex items-center gap-1.5"><Github size={11} className="text-[var(--color-starlight)]" /> GitHub CLI</span>
              <span className="flex items-center gap-1.5"><NotebookPen size={11} className="text-[var(--color-nova)]" /> Tabs, history &amp; notes as context</span>
            </div>
          </div>
        </Reveal>

        <Reveal className="mt-8" delay={0.05}>
          <div className="grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
            {[
              ["Live pages", "Helpers browse real sites while you watch"],
              ["Parallel runs", "The lead splits the goal across helpers"],
              ["Your files", "Reads and edits only the folders you grant"],
              ["Results that last", "Tables, charts and plans stay on the canvas"],
            ].map(([title, detail]) => (
              <div key={title} className="card p-4">
                <div className="text-[13px] font-semibold">{title}</div>
                <div className="mt-1 text-[11.5px] leading-relaxed text-[var(--color-faint)]">{detail}</div>
              </div>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ── #everyday — Your day, beside the page. ───────────────────────────── */

const DEFAULT_SCRATCHPAD = [
  "# Launch plan",
  "",
  "- **Ship** the v0.3.1 release notes",
  "- Compare `LM Studio` vs `Ollama` latency",
  "- Draft the orbital UI concept for Parikaram",
].join("\n");

function renderScratchpad(md: string): string {
  const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return md
    .split("\n")
    .map((line) => {
      const esc = escape(line);
      const inline = (s: string) =>
        s
          .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
          .replace(/`(.+?)`/g, '<code class="rounded bg-white/10 px-1 py-0.5 text-[10.5px]">$1</code>');
      if (esc.startsWith("# ")) return `<div class="text-[15px] font-semibold">${inline(esc.slice(2))}</div>`;
      if (esc.startsWith("- ")) return `<div class="pl-3">• ${inline(esc.slice(2))}</div>`;
      if (esc.trim() === "") return `<div class="h-2"></div>`;
      return `<div>${inline(esc)}</div>`;
    })
    .join("");
}

export function EverydaySection() {
  const [flowSeconds, setFlowSeconds] = useState(25 * 60);
  const [flowRunning, setFlowRunning] = useState(false);
  const [scratchpad, setScratchpad] = useState(DEFAULT_SCRATCHPAD);
  const [tasks, setTasks] = useState([
    { label: "Record the launch walkthrough", done: false },
    { label: "Reply to the design review", done: true },
    { label: "Book flights to San Francisco", done: false },
  ]);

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

  const total = 25 * 60;
  const progress = 1 - flowSeconds / total;

  return (
    <section id="everyday" className="section">
      <div className="container-page">
        <SectionHead
          id="everyday-title"
          title={<>Your day, beside the page.</>}
          lede="Deep Flow focus, a Markdown Space Scratchpad, and tasks in the sidebar — and your agents can use them whenever you let them."
        />

        <div className="mt-14 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Deep Flow timer */}
          <Reveal>
            <div className="card flex h-full flex-col items-center p-6 text-center">
              <div className="flex items-center gap-2 self-start text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--color-nebula-violet)]">
                <Timer size={14} />
                Deep Flow
              </div>
              <div className="relative mt-6 flex h-[168px] w-[168px] items-center justify-center">
                <svg viewBox="0 0 120 120" className="absolute inset-0 -rotate-90">
                  <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="6" />
                  <circle
                    cx="60"
                    cy="60"
                    r="52"
                    fill="none"
                    stroke="var(--color-nebula-violet)"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={2 * Math.PI * 52}
                    strokeDashoffset={2 * Math.PI * 52 * (1 - progress)}
                    style={{ transition: "stroke-dashoffset 1s linear", filter: "drop-shadow(0 0 6px rgba(142,155,255,0.6))" }}
                  />
                </svg>
                <span className="font-mono text-[32px] font-semibold tabular-nums tracking-tight">
                  {String(Math.floor(flowSeconds / 60)).padStart(2, "0")}:{String(flowSeconds % 60).padStart(2, "0")}
                </span>
              </div>
              <div className="mt-5 flex gap-2">
                <button type="button" onClick={() => setFlowRunning((v) => !v)} className="btn-primary !py-2 !text-[12.5px]">
                  {flowRunning ? <Pause size={13} /> : <Play size={13} />}
                  {flowRunning ? "Pause" : "Start focus"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFlowRunning(false);
                    setFlowSeconds(total);
                  }}
                  className="btn-ghost !px-3 !py-2"
                  aria-label="Reset focus timer"
                >
                  <RotateCcw size={13} />
                </button>
              </div>
              <p className="mt-3 text-[11.5px] text-[var(--color-faint)]">Distractions blocked while the ring runs.</p>
            </div>
          </Reveal>

          {/* Space Scratchpad */}
          <Reveal delay={0.07}>
            <div className="card flex h-full flex-col p-6">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--color-nova)]">
                <NotebookPen size={14} />
                Space Scratchpad
              </div>
              <p className="mt-2 text-[12.5px] text-[var(--color-muted)]">Markdown files you own — edit on the left, rendered on the right.</p>
              <div className="mt-4 grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
                <textarea
                  value={scratchpad}
                  onChange={(e) => setScratchpad(e.target.value)}
                  aria-label="Scratchpad Markdown source"
                  className="h-[210px] w-full resize-none rounded-[12px] border border-white/7 bg-black/30 p-3 font-mono text-[11px] leading-relaxed text-[var(--color-muted)] outline-none focus:border-[var(--color-nebula-violet)]/50"
                />
                <div
                  className="h-[210px] overflow-y-auto rounded-[12px] border border-white/7 bg-white/3 p-3 text-[12px] leading-relaxed text-[var(--color-text)]"
                  dangerouslySetInnerHTML={{ __html: renderScratchpad(scratchpad) }}
                />
              </div>
            </div>
          </Reveal>

          {/* Tasks sidebar */}
          <Reveal delay={0.14}>
            <div className="card flex h-full flex-col p-6">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--color-star-gold)]">
                <ListChecks size={14} />
                Tasks
              </div>
              <p className="mt-2 text-[12.5px] text-[var(--color-muted)]">In your own words — they land on the right day.</p>
              <div className="mt-4 space-y-2">
                {tasks.map((task, i) => (
                  <label
                    key={task.label}
                    className="flex cursor-pointer items-center gap-3 rounded-[12px] border border-white/7 bg-white/3 px-3 py-2.5 transition-colors hover:bg-white/6"
                  >
                    <input
                      type="checkbox"
                      checked={task.done}
                      onChange={() =>
                        setTasks((prev) => prev.map((t, j) => (j === i ? { ...t, done: !t.done } : t)))
                      }
                      className="h-3.5 w-3.5 accent-[var(--color-nebula-violet)]"
                    />
                    <span className={`text-[12.5px] ${task.done ? "text-[var(--color-faint)] line-through" : "text-[var(--color-text)]"}`}>
                      {task.label}
                    </span>
                  </label>
                ))}
              </div>
              <div className="mt-auto pt-4 text-[11px] text-[var(--color-faint)]">
                Agents can read and update these when you allow it — nothing silent, ever.
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* ── #engine — Native, all the way through. ───────────────────────────── */

const ENGINE_CARDS = [
  {
    icon: Cpu,
    title: "Rust",
    detail: "A native core, fast and memory safe. Browser state, the shield and storage are all first-party Rust.",
    accent: "var(--color-nebula-violet)",
  },
  {
    icon: Monitor,
    title: "WebView2 on Windows",
    detail: "The engine your system already ships and keeps up to date — no bundled Chromium.",
    accent: "var(--color-sky)",
  },
  {
    icon: Apple,
    title: "WKWebView on macOS",
    detail: "Safari's engine, native on your Mac. One less browser engine to hold in memory.",
    accent: "var(--color-starlight)",
  },
  {
    icon: Smartphone,
    title: "Desktop-first (Windows & macOS)",
    detail: "Windows and macOS are device-tested. iOS, Android and Linux Tauri targets are experimental CI-verified scaffolding.",
    accent: "var(--color-aurora)",
  },
];

export function EngineSection() {
  return (
    <section id="engine" className="section">
      <div className="container-page">
        <SectionHead
          id="engine-title"
          title={<>Native, all the way through.</>}
          lede="Parikaram is not a browser fork. We built the shell ourselves in Rust with Tauri v2, and pages render in the engine your system already keeps current."
        />

        <div className="mt-14 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {ENGINE_CARDS.map((card, i) => (
            <Reveal key={card.title} delay={i * 0.06}>
              <div className="card h-full p-5">
                <span
                  className="glass-control flex h-10 w-10 items-center justify-center rounded-[12px]"
                  style={{ color: card.accent, boxShadow: `0 0 18px color-mix(in srgb, ${card.accent} 25%, transparent)` }}
                >
                  <card.icon size={17} />
                </span>
                <h3 className="mt-4 text-[15.5px] font-semibold tracking-tight">{card.title}</h3>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--color-muted)]">{card.detail}</p>
              </div>
            </Reveal>
          ))}
        </div>

        <Reveal className="mt-6">
          <div className="card flex flex-col items-center justify-between gap-5 p-6 sm:flex-row">
            <div className="flex items-baseline gap-3">
              <span className="font-mono text-[40px] font-semibold tracking-tight text-[var(--color-nebula-violet)]">~18.5 MB</span>
              <span className="text-[13px] text-[var(--color-muted)]">release binary footprint</span>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {["Instant to start", "Lighter on memory", "Longer on battery"].map((b) => (
                <span key={b} className="chip !text-[11.5px]">
                  <Zap size={11} className="text-[var(--color-star-gold)]" />
                  {b}
                </span>
              ))}
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ── #faq — Questions, answered. ──────────────────────────────────────── */

const FAQS: Array<[string, string]> = [
  [
    "Is Parikaram built on Chromium?",
    "No. Parikaram is written in Rust on Tauri v2 and draws pages with the engine your system already has: WebView2 on Windows and WKWebView on macOS. The interface, the shield, the agents and the storage are all first-party.",
  ],
  [
    "Do I need AI to use it?",
    "No. Parikaram is a complete browser with AI switched off. When you want agents, run a local model through LM Studio or Ollama, bring your own key for Claude, GPT, Gemini, DeepSeek or OpenRouter — or stay off entirely.",
  ],
  [
    "How does the ad blocking work?",
    "A pure-Rust Adblock-Plus filter engine intercepts requests at the network layer and turns trackers away before a page can load them. You can toggle the shield per site and watch the blocked counter live.",
  ],
  [
    "What leaves my device?",
    "Nothing about how you browse. There is zero telemetry, your history, notes and tasks live in a local SQLite + FTS5 store on your device, and you never need an account to browse.",
  ],
  [
    "Can agents act without me?",
    "Agents work in pages and cards you can see on the Work canvas, and you can stop a run at any time. They ask before changing your files, and you decide which folders they can reach.",
  ],
  [
    "Is Parikaram open source?",
    "Yes — the browser and this website are open source. Every line of the source lives on GitHub, where you can read it, file issues, send fixes, and track releases.",
  ],
  [
    "Which platforms can I download?",
    "Windows (.exe and .msi) and macOS (.dmg) are device-tested and available in the v0.3.1 release. Linux (.AppImage and .deb) packages are CI-verified but experimental; iOS and Android targets are scaffolding only, not device-tested apps.",
  ],
];

export function FaqSection() {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <section id="faq" className="section">
      <div className="container-page max-w-[820px]">
        <SectionHead id="faq-title" title={<>Questions, answered.</>} lede="Everything about the architecture, privacy and downloads — in seven answers." />

        <div className="mt-12 space-y-2.5">
          {FAQS.map(([q, a], i) => {
            const isOpen = open === i;
            return (
              <Reveal key={q} delay={i * 0.03}>
                <div className={`card transition-colors ${isOpen ? "border-[var(--color-nebula-violet)]/35" : ""}`}>
                  <button
                    type="button"
                    onClick={() => setOpen(isOpen ? null : i)}
                    aria-expanded={isOpen}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left"
                  >
                    <span className="text-[14.5px] font-semibold tracking-tight">{q}</span>
                    <ChevronDown
                      size={16}
                      className={`shrink-0 text-[var(--color-faint)] transition-transform duration-300 ${isOpen ? "rotate-180 text-[var(--color-nebula-violet)]" : ""}`}
                    />
                  </button>
                  <div
                    className="grid transition-[grid-template-rows] duration-300 ease-out"
                    style={{ gridTemplateRows: isOpen ? "1fr" : "0fr" }}
                  >
                    <div className="overflow-hidden">
                      <p className="px-5 pb-5 text-[13px] leading-relaxed text-[var(--color-muted)]">{a}</p>
                    </div>
                  </div>
                </div>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/* ── #community — Built in the open. ──────────────────────────────────── */

const CONSTELLATION_NODES = [
  { label: "Source", x: 90, y: 60 },
  { label: "Releases", x: 250, y: 34 },
  { label: "Issues", x: 420, y: 70 },
  { label: "You", x: 545, y: 40 },
  { label: "v0.3.1", x: 340, y: 118 },
];

const CONSTELLATION_EDGES: Array<[number, number]> = [
  [0, 1],
  [1, 2],
  [1, 4],
  [2, 3],
  [4, 3],
  [0, 4],
];

export function CommunitySection() {
  return (
    <section id="community" className="section">
      <div className="container-page">
        <Reveal className="text-center">
          <h2 id="community-title" className="text-headline">
            Built in the open.
          </h2>
          <p className="text-lede mx-auto mt-4 max-w-[600px]">
            Parikaram is made in public, under a dense star cluster of contributors. Read the code, send a fix, or
            come and say hello.
          </p>
        </Reveal>

        {/* Constellation */}
        <Reveal className="mt-12">
          <div className="card relative overflow-hidden p-6">
            <svg viewBox="0 0 620 160" className="w-full" role="img" aria-label="Constellation of Parikaram project hubs">
              {CONSTELLATION_EDGES.map(([a, b]) => {
                const na = CONSTELLATION_NODES[a];
                const nb = CONSTELLATION_NODES[b];
                return (
                  <line
                    key={`${a}-${b}`}
                    x1={na.x}
                    y1={na.y}
                    x2={nb.x}
                    y2={nb.y}
                    stroke="rgba(142,155,255,0.3)"
                    strokeWidth={1}
                    strokeDasharray="2 6"
                  />
                );
              })}
              {CONSTELLATION_NODES.map((n, i) => (
                <g key={n.label}>
                  <circle cx={n.x} cy={n.y} r={10} fill="rgba(142,155,255,0.18)" className="twinkle" style={{ animationDelay: `${i * 0.4}s` }} />
                  <circle cx={n.x} cy={n.y} r={3.4} fill="#eef1ff" />
                  <text x={n.x} y={n.y + 24} textAnchor="middle" fill="var(--color-muted)" fontSize="11.5" fontFamily="Geist, sans-serif">
                    {n.label}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        </Reveal>

        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Reveal>
            <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="card block h-full p-6 transition-colors hover:border-[var(--color-nebula-violet)]/40">
              <Github size={18} className="text-[var(--color-starlight)]" />
              <h3 className="mt-3 text-[15.5px] font-semibold">Every line of the source</h3>
              <p className="mt-1 text-[12.5px] text-[var(--color-muted)]">Read the Rust core, the React UI and this website on GitHub.</p>
            </a>
          </Reveal>
          <Reveal delay={0.07}>
            <a href={RELEASES_URL} target="_blank" rel="noreferrer" className="card block h-full p-6 transition-colors hover:border-[var(--color-nebula-violet)]/40">
              <Star size={18} className="text-[var(--color-star-gold)]" />
              <h3 className="mt-3 text-[15.5px] font-semibold">Releases as they ship</h3>
              <p className="mt-1 text-[12.5px] text-[var(--color-muted)]">v0.3.1 is out now — Windows, macOS and Linux builds on every release.</p>
            </a>
          </Reveal>
          <Reveal delay={0.14}>
            <div className="card h-full p-6">
              <Sparkles size={18} className="text-[var(--color-aurora)]" />
              <h3 className="mt-3 text-[15.5px] font-semibold">Verified, not promised</h3>
              <p className="mt-1 text-[12.5px] text-[var(--color-muted)]">41 Rust tests and a clean TypeScript build gate every change before it lands.</p>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* ── Footer CTA — Your next browser. Your last AI workspace. ──────────── */

export function FooterCta() {
  return (
    <footer className="relative z-10">
      {/* Cosmic orbital CTA */}
      <div className="container-page pb-10">
        <Reveal>
          <div className="glass-strong panel relative overflow-hidden p-10 text-center sm:p-14">
            {/* orbital geometry rings */}
            <svg
              viewBox="0 0 800 300"
              className="pointer-events-none absolute left-1/2 top-1/2 h-[130%] w-[130%] -translate-x-1/2 -translate-y-1/2 opacity-40"
              aria-hidden="true"
            >
              <ellipse className="orbit-ring" cx="400" cy="150" rx="330" ry="105" fill="none" stroke="rgba(142,155,255,0.35)" strokeWidth="1" />
              <ellipse className="orbit-ring" cx="400" cy="150" rx="240" ry="76" fill="none" stroke="rgba(201,214,255,0.25)" strokeWidth="1" style={{ animationDirection: "reverse" }} />
            </svg>

            <h2 id="cta-title" className="text-headline relative">
              Your next browser. <span className="gradient-text">Your last AI workspace.</span>
            </h2>
            <p className="text-lede relative mx-auto mt-4 max-w-[520px]">
              Free and open source, with a release binary of about 18.5 MB. iOS and Android are on the way.
            </p>
            <div className="relative mt-8 flex flex-wrap items-center justify-center gap-3">
              <a href={RELEASES_URL} className="btn-primary">
                <Download size={15} />
                Download v0.3.1
              </a>
              <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="btn-ghost">
                <Github size={15} />
                Star on GitHub
              </a>
            </div>
          </div>
        </Reveal>
      </div>

      {/* Footer bar */}
      <div className="border-t border-white/7">
        <div className="container-page flex flex-col items-center justify-between gap-4 py-8 text-center sm:flex-row sm:text-left">
          <div>
            <div className="text-[14px] font-semibold tracking-tight">Parikaram</div>
            <p className="mt-1 max-w-[380px] text-[11.5px] leading-relaxed text-[var(--color-faint)]">
              A browser and work environment, reimagined across the cosmos for you and your agents.
            </p>
          </div>
          <nav className="flex flex-wrap items-center justify-center gap-4 text-[12px] text-[var(--color-muted)]" aria-label="Footer">
            <a href="#browser" className="transition-colors hover:text-[var(--color-text)]">Browser</a>
            <a href="#privacy" className="transition-colors hover:text-[var(--color-text)]">AI Orbit</a>
            <a href="#work" className="transition-colors hover:text-[var(--color-text)]">Work Canvas</a>
            <a href="#faq" className="transition-colors hover:text-[var(--color-text)]">FAQ</a>
            <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 transition-colors hover:text-[var(--color-text)]">
              <Github size={12} /> Source
            </a>
          </nav>
          <div className="text-[11.5px] text-[var(--color-faint)]">© 2026 Parikaram · Built in the open</div>
        </div>
      </div>
    </footer>
  );
}