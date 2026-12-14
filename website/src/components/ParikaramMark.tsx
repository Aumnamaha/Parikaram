/* ─────────────────────────────────────────────────────────────────────────
   ParikaramMark — crisp inline SVG replica of the official two-piece
   geometric Parikaram "P" monogram (wide upper-right hexagonal arch +
   lower-left angled stem with top-left wing). Polygon vertices are the
   exact traced coordinates from src/components/ParikaramLogo.tsx in the
   desktop app, normalized to a 0..100 viewBox, so the website mark matches
   the brand assets 1:1.
   ───────────────────────────────────────────────────────────────────────── */

const MARK_ARCH_POINTS =
  "25.7,0.4 12.45,25.2 73.09,25.6 75.9,32.8 63.86,60.8 87.95,60.8 100,32.8 85.94,0.4";
const MARK_STEM_POINTS =
  "0.4,36.4 10.44,60.4 24.1,61.6 7.63,100 35.74,100 55.82,53.2 49,36.4";

interface ParikaramMarkProps {
  /** Rendered edge length in pixels (square). */
  size?: number;
  /** Wrap the mark in an obsidian squircle badge with a subtle nebula glow. */
  framed?: boolean;
  /** Mark fill color. */
  color?: string;
  className?: string;
}

export function ParikaramMark({
  size = 28,
  framed = false,
  color = "#f5f5f7",
  className = "",
}: ParikaramMarkProps) {
  const svg = (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      aria-hidden="true"
      role="img"
      style={{ display: "block" }}
    >
      {/* Component 1: wide upper-right hexagonal P arch */}
      <polygon points={MARK_ARCH_POINTS} fill={color} />
      {/* Component 2: lower-left angled stem with top-left wing */}
      <polygon points={MARK_STEM_POINTS} fill={color} />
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
        width: size + 14,
        height: size + 14,
        background:
          "radial-gradient(120% 120% at 30% 20%, rgba(142,155,255,0.26), transparent 70%), #0a0a12",
        boxShadow: "0 0 0 1px rgba(255,255,255,0.05), 0 0 16px rgba(142,155,255,0.24)",
      }}
    >
      {svg}
    </span>
  );
}