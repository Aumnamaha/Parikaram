import { useState } from "react";
import { Cpu, KeyRound, ShieldCheck, Timer } from "lucide-react";

/* ─────────────────────────────────────────────────────────────────────────
   OrbitalModelWheel — interactive orbital planet selector for AI providers.
   Planets sit on two glowing SVG orbital rings around a central telemetry
   star; clicking a planet updates Endpoint / Privacy Mode / Key Storage /
   Latency for the selected provider.
   ───────────────────────────────────────────────────────────────────────── */

interface ModelPlanet {
  name: string;
  ring: 0 | 1;
  angle: number; // degrees
  color: string;
  glow: string;
  radius: number;
  endpoint: string;
  privacy: string;
  keys: string;
  latency: string;
}

const CENTER = 280;
const RING_RADII = [118, 208];

const PLANETS: ModelPlanet[] = [
  {
    name: "LM Studio",
    ring: 0,
    angle: 45,
    color: "#8e9bff",
    glow: "rgba(142,155,255,0.55)",
    radius: 24,
    endpoint: "http://127.0.0.1:1234/v1",
    privacy: "Fully local — nothing leaves the device",
    keys: "No key required",
    latency: "~40 ms",
  },
  {
    name: "Ollama",
    ring: 0,
    angle: 135,
    color: "#4fdcaa",
    glow: "rgba(79,220,170,0.55)",
    radius: 22,
    endpoint: "http://127.0.0.1:11434",
    privacy: "Fully local — nothing leaves the device",
    keys: "No key required",
    latency: "~60 ms",
  },
  {
    name: "Claude",
    ring: 0,
    angle: 225,
    color: "#ff8fbd",
    glow: "rgba(255,143,189,0.5)",
    radius: 21,
    endpoint: "api.anthropic.com",
    privacy: "Cloud — your key, your account",
    keys: "OS Keychain",
    latency: "~180 ms",
  },
  {
    name: "GPT",
    ring: 0,
    angle: 315,
    color: "#ffc76b",
    glow: "rgba(255,199,107,0.5)",
    radius: 21,
    endpoint: "api.openai.com",
    privacy: "Cloud — your key, your account",
    keys: "OS Keychain",
    latency: "~160 ms",
  },
  {
    name: "Gemini",
    ring: 1,
    angle: 20,
    color: "#8db9f2",
    glow: "rgba(141,185,242,0.5)",
    radius: 22,
    endpoint: "generativelanguage.googleapis.com",
    privacy: "Cloud — your key, your account",
    keys: "OS Keychain",
    latency: "~210 ms",
  },
  {
    name: "DeepSeek",
    ring: 1,
    angle: 110,
    color: "#5b7dff",
    glow: "rgba(91,125,255,0.55)",
    radius: 21,
    endpoint: "api.deepseek.com",
    privacy: "Cloud — your key, your account",
    keys: "OS Keychain",
    latency: "~190 ms",
  },
  {
    name: "OpenRouter",
    ring: 1,
    angle: 200,
    color: "#c9d6ff",
    glow: "rgba(201,214,255,0.5)",
    radius: 20,
    endpoint: "openrouter.ai/api/v1",
    privacy: "Router — forwards to your chosen model",
    keys: "OS Keychain",
    latency: "~140 ms",
  },
  {
    name: "Off",
    ring: 1,
    angle: 290,
    color: "#71717c",
    glow: "rgba(113,113,124,0.4)",
    radius: 19,
    endpoint: "— disabled —",
    privacy: "Zero AI requests. Parikaram stays a full browser.",
    keys: "—",
    latency: "—",
  },
];

function planetPosition(p: ModelPlanet): { x: number; y: number } {
  const r = RING_RADII[p.ring];
  const rad = (p.angle * Math.PI) / 180;
  return { x: CENTER + r * Math.cos(rad), y: CENTER + r * Math.sin(rad) };
}

export function OrbitalModelWheel() {
  const [selected, setSelected] = useState<ModelPlanet>(PLANETS[0]);

  return (
    <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[1fr_360px]">
      {/* Orbital SVG */}
      <div className="relative mx-auto w-full max-w-[560px]">
        <svg viewBox="0 0 560 560" className="w-full" role="group" aria-label="AI model orbital selector">
          <defs>
            <radialGradient id="core-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(201,214,255,0.9)" />
              <stop offset="45%" stopColor="rgba(142,155,255,0.35)" />
              <stop offset="100%" stopColor="rgba(142,155,255,0)" />
            </radialGradient>
          </defs>

          {/* Orbital rings */}
          {RING_RADII.map((r, i) => (
            <circle
              key={r}
              className="orbit-ring"
              cx={CENTER}
              cy={CENTER}
              r={r}
              fill="none"
              stroke={i === 0 ? "rgba(142,155,255,0.3)" : "rgba(201,214,255,0.2)"}
              strokeWidth={1.2}
            />
          ))}

          {/* Central star */}
          <circle cx={CENTER} cy={CENTER} r={64} fill="url(#core-glow)" />
          <circle cx={CENTER} cy={CENTER} r={17} fill="#eef1ff">
            <animate attributeName="r" values="17;19;17" dur="3.4s" repeatCount="indefinite" />
          </circle>
          <text x={CENTER} y={CENTER + 44} textAnchor="middle" fill="var(--color-faint)" fontSize="11" fontFamily="Geist, sans-serif">
            your device
          </text>

          {/* Planets */}
          {PLANETS.map((p) => {
            const { x, y } = planetPosition(p);
            const active = selected.name === p.name;
            return (
              <g
                key={p.name}
                transform={`translate(${x} ${y})`}
                onClick={() => setSelected(p)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelected(p);
                  }
                }}
                tabIndex={0}
                role="button"
                aria-pressed={active}
                aria-label={`Select ${p.name}`}
                style={{ cursor: "pointer", outline: "none" }}
              >
                {active && <circle r={p.radius + 9} fill={p.glow} opacity={0.35} className="twinkle" />}
                <circle
                  r={p.radius}
                  fill={p.color}
                  opacity={active ? 1 : 0.82}
                  stroke={active ? "#ffffff" : "rgba(255,255,255,0.25)"}
                  strokeWidth={active ? 2 : 1}
                  style={{ filter: active ? `drop-shadow(0 0 14px ${p.glow})` : undefined, transition: "all .25s var(--ease-out)" }}
                />
                {/* ring shadow band for depth */}
                <ellipse rx={p.radius} ry={p.radius * 0.34} fill="rgba(6,7,13,0.35)" opacity={0.5} />
                <text
                  y={p.radius + 17}
                  textAnchor="middle"
                  fill={active ? "var(--color-text)" : "var(--color-muted)"}
                  fontSize="12"
                  fontWeight={active ? 700 : 500}
                  fontFamily="Geist, sans-serif"
                >
                  {p.name}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Telemetry card */}
      <div className="glass-strong panel fade-up relative p-6" key={selected.name}>
        <div className="flex items-center gap-3">
          <span
            className="h-3.5 w-3.5 rounded-full"
            style={{ background: selected.color, boxShadow: `0 0 12px ${selected.glow}` }}
          />
          <h3 className="text-[19px] font-semibold tracking-tight">{selected.name}</h3>
          <span className="chip ml-auto !px-2.5 !py-1 !text-[10.5px]">
            {selected.ring === 0 ? "inner orbit" : "outer orbit"}
          </span>
        </div>

        <dl className="mt-5 space-y-3">
          <div className="flex items-start gap-3 rounded-[14px] border border-white/7 bg-white/3 px-4 py-3">
            <Cpu size={15} className="mt-0.5 shrink-0 text-[var(--color-starlight)]" />
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--color-faint)]">Endpoint</dt>
              <dd className="mt-0.5 break-all font-mono text-[12.5px] text-[var(--color-text)]">{selected.endpoint}</dd>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-[14px] border border-white/7 bg-white/3 px-4 py-3">
            <ShieldCheck size={15} className="mt-0.5 shrink-0 text-[var(--color-aurora)]" />
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--color-faint)]">Privacy Mode</dt>
              <dd className="mt-0.5 text-[12.5px] text-[var(--color-text)]">{selected.privacy}</dd>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-[14px] border border-white/7 bg-white/3 px-4 py-3">
            <KeyRound size={15} className="mt-0.5 shrink-0 text-[var(--color-star-gold)]" />
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--color-faint)]">Key Storage</dt>
              <dd className="mt-0.5 text-[12.5px] text-[var(--color-text)]">{selected.keys}</dd>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-[14px] border border-white/7 bg-white/3 px-4 py-3">
            <Timer size={15} className="mt-0.5 shrink-0 text-[var(--color-nova)]" />
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--color-faint)]">Latency</dt>
              <dd className="mt-0.5 text-[12.5px] text-[var(--color-text)]">{selected.latency}</dd>
            </div>
          </div>
        </dl>

        <p className="mt-4 text-[11.5px] leading-relaxed text-[var(--color-faint)]">
          Click any planet on the orbital rings to inspect its telemetry. Local models never leave your machine;
          cloud keys are stored in the OS Keychain, never in plaintext.
        </p>
      </div>
    </div>
  );
}