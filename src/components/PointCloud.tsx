import { useEffect, useRef } from 'preact/hooks';
import type { Motion } from '../lib/store.tsx';

/**
 * Vantage hero material: a measured field of points on blue-black paper.
 * Points only (no lines, no glow), sized by distance, coloured by height from
 * point-lo to point-hi, a sweep that passes every ~7 s and lifts what it touches,
 * and one lime cluster for what was found. Turns once every two minutes.
 * Canvas 2D, ~30 fps, paused off screen / hidden; "Still" motion draws one frame.
 */
type RGB = [number, number, number];
const PALETTE: Record<'dark' | 'light', { lo: RGB; mid: RGB; hi: RGB; found: RGB; sweep: RGB }> = {
  dark: { lo: [59, 80, 98], mid: [134, 163, 179], hi: [228, 246, 250], found: [188, 240, 83], sweep: [246, 252, 253] },
  light: { lo: [175, 192, 205], mid: [105, 133, 148], hi: [30, 44, 54], found: [98, 146, 0], sweep: [10, 20, 26] },
};

interface Pt { x: number; y: number; z: number; h: number; found: boolean }

function field(): Pt[] {
  // deterministic pseudo-random so the scene is the same on every visit
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const height = (x: number, z: number) =>
    0.16 * Math.sin(x * 2.1 + 0.4) * Math.cos(z * 1.7) + 0.07 * Math.sin(x * 5.3 + z * 3.1) + 0.03 * Math.cos(z * 9 - x * 4);
  const pts: Pt[] = [];
  const N = 16000;
  for (let i = 0; i < N; i++) {
    const x = rnd() * 2 - 1;
    const z = rnd() * 2 - 1;
    if (x * x + z * z > 1) continue; // round survey area
    const y = height(x, z) + (rnd() - 0.5) * 0.012;
    pts.push({ x, y, z, h: 0, found: false });
  }
  // the found cluster: one small mound, partly marked as found
  const cx = 0.38, cz = -0.22;
  for (let i = 0; i < 900; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * 0.2;
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r * 0.75;
    const y = height(x, z) + 0.09 * (1 - r / 0.2) ** 1.5 + (rnd() - 0.5) * 0.01;
    pts.push({ x, y, z, h: 0, found: rnd() < 0.55 });
  }
  let lo = Infinity, hi = -Infinity;
  for (const p of pts) { lo = Math.min(lo, p.y); hi = Math.max(hi, p.y); }
  for (const p of pts) p.h = (p.y - lo) / (hi - lo);
  return pts;
}

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function PointCloud({ motion, light }: { motion: Motion; light: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;
    const pts = field();
    const pal = PALETTE[light ? 'light' : 'dark'];
    // 24 colour buckets by height (+ sweep / found) so each frame is a handful of fills
    const BUCKETS = 24;
    const ramp: string[] = [];
    for (let i = 0; i < BUCKETS; i++) {
      const t = i / (BUCKETS - 1);
      const c = t < 0.5 ? mix(pal.lo, pal.mid, t * 2) : mix(pal.mid, pal.hi, (t - 0.5) * 2);
      ramp.push(`rgb(${c.map(Math.round).join(',')})`);
    }
    const sweepCol = `rgb(${pal.sweep.join(',')})`;
    const foundCol = `rgb(${pal.found.join(',')})`;
    const groups: number[][] = Array.from({ length: BUCKETS + 2 }, () => []);

    let w = 0, h = 0, dpr = 1;
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      dpr = Math.min(1.5, devicePixelRatio || 1);
      w = Math.max(1, Math.round(r.width * dpr));
      h = Math.max(1, Math.round(r.height * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    };

    let tiltX = 0, tiltY = 0, tx = 0, ty = 0;
    const onMove = (e: PointerEvent) => { tx = (e.clientX / innerWidth - 0.5) * 0.08; ty = (e.clientY / innerHeight - 0.5) * 0.05; };
    const start = performance.now();

    const draw = (now: number, sweepAt?: number) => {
      resize();
      tiltX += (tx - tiltX) * 0.03;
      tiltY += (ty - tiltY) * 0.03;
      const t = (now - start) / 1000;
      const rot = 0.6 + (t / 120) * Math.PI * 2 + tiltX;
      const pitch = 0.5 + tiltY;
      const cr = Math.cos(rot), sr = Math.sin(rot), cp = Math.cos(pitch), sp = Math.sin(pitch);
      // sweep: a plane across world x, every 7 s, eased; parked mid-scene when still
      const phase = sweepAt ?? ((t % 7) / 7);
      const sx = -1.25 + 2.5 * ease(Math.min(1, phase * 1.25));
      const scale = Math.min(w * 0.7, h) * 0.56;
      const cx = w * 0.52, cy = h * 0.6;
      for (const g of groups) g.length = 0;
      const proj = new Float32Array(pts.length * 3);
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const x1 = p.x * cr - p.z * sr;
        const z1 = p.x * sr + p.z * cr;
        const y2 = p.y * cp - z1 * sp;
        const z2 = p.y * sp + z1 * cp;
        const persp = 2.6 / (2.6 + z2);
        proj[i * 3] = cx + x1 * scale * persp;
        proj[i * 3 + 1] = cy - y2 * scale * persp;
        proj[i * 3 + 2] = persp;
        const g = p.found ? BUCKETS + 1 : Math.abs(p.x - sx) < 0.035 ? BUCKETS : Math.min(BUCKETS - 1, Math.round(p.h * (BUCKETS - 1)));
        groups[g].push(i);
      }
      ctx.clearRect(0, 0, w, h);
      groups.forEach((idx, g) => {
        ctx.fillStyle = g === BUCKETS + 1 ? foundCol : g === BUCKETS ? sweepCol : ramp[g];
        for (const i of idx) {
          const persp = proj[i * 3 + 2];
          const s = (1.1 + 1.4 * (persp - 0.7)) * dpr * (g >= BUCKETS ? 1.2 : 1);
          ctx.globalAlpha = Math.max(0.35, Math.min(1, 0.35 + (persp - 0.72) * 1.6)); // soft depth fade
          ctx.fillRect(proj[i * 3] - s / 2, proj[i * 3 + 1] - s / 2, s, s);
        }
      });
      ctx.globalAlpha = 1;
    };

    const still = motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0, last = 0, visible = true;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 31) return;
      last = now;
      draw(now);
    };
    draw(start + 20000, 0.5);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      cancelAnimationFrame(raf);
      if (visible && !still && !document.hidden) raf = requestAnimationFrame(loop);
    });
    io.observe(wrap.current!);
    const onVis = () => {
      cancelAnimationFrame(raf);
      if (visible && !still && !document.hidden) raf = requestAnimationFrame(loop);
    };
    const onResize = () => still && draw(start + 20000, 0.5);
    document.addEventListener('visibilitychange', onVis);
    addEventListener('resize', onResize);
    if (!still) addEventListener('pointermove', onMove, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      removeEventListener('resize', onResize);
      removeEventListener('pointermove', onMove);
    };
  }, [motion, light]);

  return (
    <div class="point-cloud" ref={wrap} aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
}
