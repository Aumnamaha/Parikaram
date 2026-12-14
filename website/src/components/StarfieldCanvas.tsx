import { useEffect, useRef } from "react";

/* ─────────────────────────────────────────────────────────────────────────
   StarfieldCanvas — full-viewport HTML5 canvas rendering:
   · 3 parallax layers of twinkling stars (sinusoidal alpha per star)
   · slow-drifting cosmic dust motes
   · occasional diagonal shooting stars with gradient trails
   · gentle pointer parallax (layers shift against the cursor)
   Layered over nebula glow gradients provided by the page backdrop.
   ───────────────────────────────────────────────────────────────────────── */

interface Star {
  x: number;
  y: number;
  r: number;
  base: number;
  speed: number;
  phase: number;
  layer: number;
}

interface Dust {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  a: number;
}

interface Shooter {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  len: number;
}

const LAYER_PARALLAX = [4, 9, 16];
const LAYER_RADIUS = [0.6, 1.0, 1.5];
const STAR_TINTS = ["214,224,255", "201,214,255", "244,244,246"];

export function StarfieldCanvas() {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = 0;
    let h = 0;
    let raf = 0;
    let t = 0;
    let stars: Star[] = [];
    let dust: Dust[] = [];
    let shooters: Shooter[] = [];
    let nextShooterIn = 160;
    const pointer = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };

    const rand = (a: number, b: number) => a + Math.random() * (b - a);

    const build = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const density = Math.min(430, Math.max(160, Math.floor((w * h) / 3600)));
      stars = Array.from({ length: density }, () => {
        const roll = Math.random();
        const layer = roll < 0.52 ? 0 : roll < 0.84 ? 1 : 2;
        return {
          x: Math.random() * w,
          y: Math.random() * h,
          r: LAYER_RADIUS[layer] * rand(0.7, 1.3),
          base: rand(0.22, 0.85),
          speed: rand(0.4, 1.7),
          phase: Math.random() * Math.PI * 2,
          layer,
        };
      });

      dust = Array.from({ length: 72 }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: rand(0.4, 1.1),
        vx: rand(-0.05, 0.05),
        vy: rand(-0.09, -0.015),
        a: rand(0.04, 0.14),
      }));
    };

    build();

    const onPointer = (e: PointerEvent) => {
      pointer.tx = e.clientX / Math.max(w, 1);
      pointer.ty = e.clientY / Math.max(h, 1);
    };
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("resize", build);

    const frame = () => {
      t += 1;
      pointer.x += (pointer.tx - pointer.x) * 0.03;
      pointer.y += (pointer.ty - pointer.y) * 0.03;
      ctx.clearRect(0, 0, w, h);

      const ox = pointer.x - 0.5;
      const oy = pointer.y - 0.5;

      /* Stars with per-star twinkle + layer parallax */
      for (const s of stars) {
        const twinkle = s.base * (0.62 + 0.38 * Math.sin(t * 0.02 * s.speed + s.phase));
        const px = s.x - ox * LAYER_PARALLAX[s.layer];
        const py = s.y - oy * LAYER_PARALLAX[s.layer];
        ctx.beginPath();
        ctx.arc(px, py, s.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${STAR_TINTS[s.layer]},${twinkle.toFixed(3)})`;
        ctx.fill();
      }

      /* Cosmic dust drifting upward */
      for (const d of dust) {
        d.x += d.vx;
        d.y += d.vy;
        if (d.y < -4) {
          d.y = h + 4;
          d.x = Math.random() * w;
        }
        if (d.x < -4) d.x = w + 4;
        if (d.x > w + 4) d.x = -4;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(142,155,255,${d.a.toFixed(3)})`;
        ctx.fill();
      }

      /* Spawn occasional diagonal shooting stars */
      nextShooterIn -= 1;
      if (nextShooterIn <= 0 && shooters.length < 2) {
        const speed = rand(9, 14);
        shooters.push({
          x: rand(w * 0.2, w * 0.98),
          y: rand(0, h * 0.34),
          vx: -speed * 0.82,
          vy: speed * 0.57,
          life: 0,
          max: rand(48, 78),
          len: rand(90, 170),
        });
        nextShooterIn = rand(260, 640);
      }

      shooters = shooters.filter((sh) => sh.life < sh.max);
      for (const sh of shooters) {
        sh.life += 1;
        sh.x += sh.vx;
        sh.y += sh.vy;
        const fade = 1 - sh.life / sh.max;
        const mag = Math.hypot(sh.vx, sh.vy) || 1;
        const tailX = sh.x - (sh.vx / mag) * sh.len;
        const tailY = sh.y - (sh.vy / mag) * sh.len;
        const grad = ctx.createLinearGradient(sh.x, sh.y, tailX, tailY);
        grad.addColorStop(0, `rgba(232,238,255,${(0.9 * fade).toFixed(3)})`);
        grad.addColorStop(0.35, `rgba(142,155,255,${(0.4 * fade).toFixed(3)})`);
        grad.addColorStop(1, "rgba(142,155,255,0)");
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.6;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(sh.x, sh.y);
        ctx.lineTo(tailX, tailY);
        ctx.stroke();
      }

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("resize", build);
    };
  }, []);

  return <canvas ref={ref} aria-hidden="true" className="starfield-canvas" />;
}