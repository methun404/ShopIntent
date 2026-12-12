import { useEffect, useRef, useState } from 'preact/hooks';
import type { Motion } from '../lib/store.tsx';

/**
 * Hero animation, in two acts.
 *
 * Act 1 — the field: a slowly turning survey of points on blue-black paper,
 * coloured by height from point-lo to point-hi. This is the resting state.
 * Act 2 — the sort: the points gather into the three decision groups, each in
 * its own colour, the group tags appear, then the points are released back into
 * the field and the loop starts again.
 *
 * Group sizes are the shares the model produced on the held-out test set
 * (82.6% / 10.1% / 7.3%), so the picture is honest: most visits are just
 * browsing and only a few are worth spending on.
 *
 * Canvas 2D, ~30 fps, paused off screen or hidden; "Still" motion draws the
 * clustered frame once so the meaning survives without movement.
 */
type RGB = [number, number, number];

const PALETTE: Record<'dark' | 'light', { lo: RGB; mid: RGB; hi: RGB }> = {
  dark: { lo: [59, 80, 98], mid: [134, 163, 179], hi: [228, 246, 250] },
  light: { lo: [175, 192, 205], mid: [105, 133, 148], hi: [30, 44, 54] },
};

/** screen-space home of each group while clustered, as a fraction of the box */
export const GROUPS = [
  { key: 'low' as const, share: 0.826, cx: 0.30, cy: 0.44, varName: '--band-low', lift: 1.45 },
  { key: 'medium' as const, share: 0.101, cx: 0.655, cy: 0.56, varName: '--band-medium', lift: 1.2 },
  { key: 'high' as const, share: 0.073, cx: 0.855, cy: 0.35, varName: '--band-high', lift: 1 },
];

/** narrow screens pull the clusters inwards so the tags stay on screen */
export const GROUPS_NARROW = [
  { ...GROUPS[0], cx: 0.30, cy: 0.38 },
  { ...GROUPS[1], cx: 0.62, cy: 0.60 },
  { ...GROUPS[2], cx: 0.80, cy: 0.30 },
];

/** radius of a cluster as a fraction of the box, matching how the dots are laid out */
const kR = 0.25 / Math.max(...GROUPS.map((g) => Math.sqrt(g.share)));
const radiusOf = (share: number) => kR * Math.sqrt(share) + 0.012;
/** where the tag sits: just under the bottom edge of its own cluster */
const tagTop = (g: typeof GROUPS[number]) => g.cy + radiusOf(g.share) * 0.74 + 0.035;

// one loop, in seconds: turn quietly, gather, hold, release
const T_GATHER = 8.5, T_HELD = 11.0, T_RELEASE = 15.0, T_LOOP = 17.0;
const N = 9000;

interface Pt {
  x: number; z: number; y: number; h: number;   // place in the field
  g: number; ox: number; oy: number;            // group, and its offset inside that cluster
  d: number;                                     // own delay, so the gather reads as a flow
}

function field(): Pt[] {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const height = (x: number, z: number) =>
    0.16 * Math.sin(x * 2.1 + 0.4) * Math.cos(z * 1.7) + 0.07 * Math.sin(x * 5.3 + z * 3.1) + 0.03 * Math.cos(z * 9 - x * 4);

  // cluster radius grows with sqrt(count), so every dot keeps the same elbow room
  const pts: Pt[] = [];
  for (let i = 0; i < N; i++) {
    const x = rnd() * 2 - 1;
    const z = rnd() * 2 - 1;
    if (x * x + z * z > 1) continue;            // round survey area
    const y = height(x, z) + (rnd() - 0.5) * 0.012;

    const r = rnd();                            // which group this visit belongs to
    const g = r < GROUPS[0].share ? 0 : r < GROUPS[0].share + GROUPS[1].share ? 1 : 2;
    const a = rnd() * Math.PI * 2;
    const rr = Math.sqrt(rnd()) * radiusOf(GROUPS[g].share);
    pts.push({ x, z, y, h: 0, g, ox: Math.cos(a) * rr, oy: Math.sin(a) * rr * 0.74, d: rnd() });
  }
  let lo = Infinity, hi = -Infinity;
  for (const p of pts) { lo = Math.min(lo, p.y); hi = Math.max(hi, p.y); }
  for (const p of pts) p.h = (p.y - lo) / (hi - lo);
  return pts;
}

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);

export function VisitorSort({ motion, light, tags }: {
  motion: Motion; light: boolean; tags: { name: string; pct: string }[];
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLCanvasElement>(null);
  const [shown, setShown] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const shownRef = useRef(false);
  const narrowRef = useRef(false);

  useEffect(() => {
    const canvas = ref.current!;
    const box = wrap.current!;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    // read the band colours out of CSS so both themes just work
    const probe = document.createElement('span');
    probe.style.display = 'none';
    box.appendChild(probe);
    const swatch = document.createElement('canvas');
    swatch.width = swatch.height = 1;
    const sctx = swatch.getContext('2d', { willReadFrequently: true })!;
    const rgbOf = (v: string): RGB => {
      probe.style.color = `var(${v})`;
      sctx.clearRect(0, 0, 1, 1);
      sctx.fillStyle = getComputedStyle(probe).color;   // works for oklch and friends
      sctx.fillRect(0, 0, 1, 1);
      const d = sctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2]];
    };
    const band = GROUPS.map((g) => rgbOf(g.varName));
    box.removeChild(probe);

    const pal = PALETTE[light ? 'light' : 'dark'];
    const pts = field();
    const still = motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches;

    let w = 0, h = 0, dpr = 1, home = GROUPS;
    const measure = () => {
      const r = box.getBoundingClientRect();
      dpr = Math.min(devicePixelRatio || 1, 2);
      w = Math.max(1, Math.round(r.width));
      h = Math.max(1, Math.round(r.height));
      const isNarrow = w < 620;
      home = isNarrow ? GROUPS_NARROW : GROUPS;
      if (isNarrow !== narrowRef.current) { narrowRef.current = isNarrow; setNarrow(isNarrow); }
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) { canvas.width = w * dpr; canvas.height = h * dpr; }
    };
    measure();

    const draw = (time: number) => {
      const t = still ? T_HELD + 1 : time % T_LOOP;

      // 0 = loose field, 1 = gathered into groups
      const sort = t < T_GATHER ? 0
        : t < T_HELD ? clamp01((t - T_GATHER) / (T_HELD - T_GATHER))
        : t < T_RELEASE ? 1
        : 1 - clamp01((t - T_RELEASE) / (T_LOOP - T_RELEASE));
      const clustered = still || (t >= T_HELD && t < T_RELEASE);
      if (clustered !== shownRef.current) { shownRef.current = clustered; setShown(clustered); }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const rot = still ? 0.6 : time * 0.055;    // the field keeps turning
      const cos = Math.cos(rot), sin = Math.sin(rot);
      const cx = w * 0.5, cy = h * 0.46;
      const spread = Math.min(w * 0.34, h * 0.78);
      const dot = Math.max(1, Math.min(w, h) * 0.0034);

      for (const p of pts) {
        // act 1 — the turning field, in perspective
        const xr = p.x * cos - p.z * sin;
        const zr = p.x * sin + p.z * cos;
        const persp = 1 / (1.75 + zr * 0.5);
        const fx = cx + xr * spread * persp * 2.5;
        const fy = cy + (p.y * 3.4 - zr * 0.78) * spread * persp;

        // act 2 — its place in the group, each dot leaving on its own beat
        const k = sort <= 0 ? 0 : sort >= 1 ? 1 : easeInOut(clamp01((sort - p.d * 0.3) / 0.7));
        const gx = (home[p.g].cx + p.ox) * w;
        const gy = (home[p.g].cy + p.oy) * h;
        const x = k <= 0 ? fx : fx + (gx - fx) * k;
        const y = k <= 0 ? fy : fy + (gy - fy) * k;

        const fieldCol = p.h < 0.5 ? mix(pal.lo, pal.mid, p.h * 2) : mix(pal.mid, pal.hi, (p.h - 0.5) * 2);
        const c = k <= 0 ? fieldCol : mix(fieldCol, band[p.g], k);
        let a = (0.3 + p.h * 0.5) * (0.5 + persp * 1.0);
        a *= 1 + (GROUPS[p.g].lift - 1) * k;
        if (a > 1) a = 1;

        ctx.globalAlpha = a;
        ctx.fillStyle = `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
        ctx.fillRect(x, y, dot, dot);
      }
      ctx.globalAlpha = 1;
    };

    let raf = 0, last = 0, running = true;
    const t0 = performance.now();
    const loop = (now: number) => {
      if (!running) return;
      raf = requestAnimationFrame(loop);
      if (now - last < 33) return;
      last = now;
      draw((now - t0) / 1000);
    };
    const start = () => { if (!running) { running = true; last = 0; raf = requestAnimationFrame(loop); } };
    const stop = () => { running = false; cancelAnimationFrame(raf); };

    if (still) draw(0); else raf = requestAnimationFrame(loop);

    const io = new IntersectionObserver(([e]) => (e.isIntersecting ? (still ? draw(0) : start()) : stop()), { threshold: 0 });
    io.observe(box);
    const onVis = () => (document.hidden ? stop() : still ? draw(0) : start());
    document.addEventListener('visibilitychange', onVis);
    const ro = new ResizeObserver(() => { measure(); if (still) draw(0); });
    ro.observe(box);

    return () => { stop(); io.disconnect(); ro.disconnect(); document.removeEventListener('visibilitychange', onVis); };
  }, [motion, light]);

  return (
    <div class="visitor-sort" ref={wrap}>
      <canvas ref={ref} aria-hidden="true" />
      <div class={`sort-tags ${shown ? 'on' : ''}`}>
        {(narrow ? GROUPS_NARROW : GROUPS).map((g, i) => (
          <span class="sort-tag" key={g.key}
            style={{ left: `${g.cx * 100}%`, top: `${tagTop(g) * 100}%`, '--c': `var(${g.varName})`, '--i': i } as any}>
            <b>{tags[i]?.pct}</b>{tags[i]?.name}
          </span>
        ))}
      </div>
    </div>
  );
}
