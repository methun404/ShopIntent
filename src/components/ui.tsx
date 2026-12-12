import type { ComponentChildren, HTMLAttributes, CSSProperties, ButtonHTMLAttributes, InputHTMLAttributes } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { Icon, type IconName } from './Icon.tsx';
import { haptic } from '../lib/haptics.ts';
import type { Band } from '../engine/engine.ts';

// CSS variables, so the Vantage palette (and light mode) drive every chart mark
export const BAND_COLOR: Record<Band, string> = { high: 'var(--band-high)', medium: 'var(--band-medium)', low: 'var(--band-low)' };
/** Same hues, dark enough to carry small text on light paper. Use for type; BAND_COLOR for shapes. */
export const BAND_INK: Record<Band, string> = { high: 'var(--band-high-ink)', medium: 'var(--band-medium-ink)', low: 'var(--band-low-ink)' };

// ------------------------------------------------------------------ layout primitives
export function Card({ children, class: cls = '', style, interactive, as = 'section', ...rest }:
  { children: ComponentChildren; class?: string; style?: CSSProperties | string; interactive?: boolean; as?: 'section' | 'div' | 'article' } & HTMLAttributes<HTMLElement>) {
  const Tag = as as any;
  return <Tag class={`glass card ${interactive ? 'hl' : ''} ${cls}`} style={style} {...rest}>{children}</Tag>;
}

export function CardHead({ title, sub, icon, action }: { title: ComponentChildren; sub?: ComponentChildren; icon?: IconName; action?: ComponentChildren }) {
  return (
    <header class="card-head">
      {icon && <span class="card-ico"><Icon name={icon} size={18} /></span>}
      <div class="card-titles">
        <h3>{title}</h3>
        {sub && <p>{sub}</p>}
      </div>
      {action && <div class="card-action">{action}</div>}
    </header>
  );
}

type BtnProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'size' | 'loading' | 'icon'> & {
  variant?: 'primary' | 'glass' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  icon?: IconName;
  iconRight?: IconName;
  loading?: boolean;
  type?: 'button' | 'submit';
  disabled?: boolean;
  block?: boolean;
};

export function Button({ variant = 'glass', size = 'md', icon, iconRight, loading, children, class: cls = '', onClick, block, ...rest }: BtnProps) {
  return (
    <button
      type="button"
      class={`btn btn-${variant} btn-${size} ${block ? 'btn-block' : ''} ${loading ? 'is-loading' : ''} ${cls}`}
      onClick={(e) => {
        haptic('tap');
        (onClick as any)?.(e);
      }}
      {...rest}
    >
      {loading ? <span class="spinner" /> : icon && <Icon name={icon} size={size === 'sm' ? 16 : 18} />}
      {children && <span>{children}</span>}
      {iconRight && !loading && <Icon name={iconRight} size={size === 'sm' ? 16 : 18} />}
    </button>
  );
}

export function Chip({ active, children, onClick, icon }: { active?: boolean; children: ComponentChildren; onClick?: () => void; icon?: IconName }) {
  return (
    <button type="button" class={`chip ${active ? 'on' : ''}`} aria-pressed={active} onClick={() => { haptic('tap'); onClick?.(); }}>
      {icon && <Icon name={icon} size={15} />}
      {children}
    </button>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }:
  { value: T; options: { value: T; label: ComponentChildren }[]; onChange: (v: T) => void; label?: string }) {
  const idx = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div class="seg" role="radiogroup" aria-label={label} style={{ '--n': options.length, '--i': idx } as any}>
      <span class="seg-thumb" />
      {options.map((o) => (
        <button type="button" role="radio" aria-checked={o.value === value} class={o.value === value ? 'on' : ''}
          onClick={() => { haptic('tap'); onChange(o.value); }} key={o.value}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} class={`toggle ${checked ? 'on' : ''}`}
      onClick={() => { haptic('tap'); onChange(!checked); }}>
      <span />
    </button>
  );
}

/** Slider + numeric input pair with a filled red track. */
export type NumMsgs = { only: string; whole: string; empty: string; max: string; fixed: string };

/** Slider + number box. `scale` changes the unit shown in the box (e.g. 100 shows 0.02 as 2 %),
 *  `decimals` rounds what is shown. The box only accepts digits (Bangla digits are converted),
 *  checks the allowed range as you type, and never sends an invalid value to the model. */
export function RangeField({ label, help, value, min, max, step, onChange, format, unit, hintAlways, scale = 1, decimals = 2, limit, integer, msgs }:
  { label: string; help?: string; hintAlways?: boolean; value: number; min: number; max: number; step: number; onChange: (v: number) => void;
    format?: (v: number) => string; unit?: string; scale?: number; decimals?: number; limit?: number; integer?: boolean; msgs?: NumMsgs }) {
  const id = useId();
  const hi = limit ?? max; // hard upper bound in model units
  const hiShown = Number((hi * scale).toFixed(decimals));
  const show = (v: number) => String(Number((v * scale).toFixed(decimals)));
  const [text, setText] = useState(show(value));
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const editing = useRef(false);
  useEffect(() => { if (!editing.current) setText(show(value)); }, [value, scale, decimals]);
  useEffect(() => { if (!note) return; const h = setTimeout(() => setNote(null), 3500); return () => clearTimeout(h); }, [note]);
  const pct = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
  const fillMax = (m?: string) => (m ?? '').replace('{m}', String(hiShown) + (unit ? ' ' + unit : ''));

  /** keep only what a number can contain: digits and one decimal point (none for whole numbers) */
  const clean = (raw: string) => {
    const t = raw.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d))).replace(/[,،٫]/g, '.').replace(/\s/g, '');
    let s = t.replace(/[^0-9.]/g, '');
    const bad = s !== t; // letters, minus signs or other symbols were typed
    const dot = s.indexOf('.');
    let whole = false;
    if (dot >= 0) {
      s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, '');
      if (integer) { whole = true; s = s.slice(0, dot); } // 4.5 -> 4, never 45
      else s = s.slice(0, dot + 1 + Math.max(decimals, 1)); // extra decimals are dropped quietly
    }
    return { s, why: bad ? msgs?.only ?? null : whole ? msgs?.whole ?? null : null };
  };
  const check = (s: string): { v: number | null; e: string | null } => {
    if (s.trim() === '' || s === '.') return { v: null, e: msgs?.empty ?? null };
    const v = Number(s) / scale;
    if (!Number.isFinite(v)) return { v: null, e: msgs?.only ?? null };
    if (v > hi + 1e-9) return { v: null, e: fillMax(msgs?.max) };
    return { v: Math.max(min, v), e: null };
  };
  const onType = (raw: string, el: HTMLInputElement) => {
    editing.current = true;
    const { s, why } = clean(raw);
    if (s !== raw) el.value = s; // drop letters and symbols immediately
    setText(s);
    const c = check(s);
    setErr(why ?? c.e);
    setNote(null);
    if (c.v != null) onChange(c.v); // valid: the result updates while typing
  };
  const commit = () => {
    editing.current = false;
    const c = check(text);
    if (c.v != null) { setErr(null); setText(show(c.v)); return; }
    const v = Number(text) / scale;
    if (text.trim() !== '' && Number.isFinite(v) && v > hi) { onChange(hi); setText(show(hi)); setNote(fillMax(msgs?.fixed)); }
    else setText(show(value)); // empty or unreadable: go back to the last good value
    setErr(null);
  };
  const msg = err ?? note;
  return (
    <div class={`field ${hintAlways ? 'hint-always' : ''} ${err ? 'has-err' : ''}`}>
      <div class="field-top">
        <label for={id}>{label}{format && <span class="field-fmt">{format(value)}</span>}</label>
        <div class="num">
          <input
            inputMode={integer ? 'numeric' : 'decimal'} aria-label={label} value={text} autoComplete="off" spellcheck={false}
            aria-invalid={!!err} aria-describedby={msg ? id + 'e' : help ? id + 'h' : undefined}
            onInput={(e) => onType(e.currentTarget.value, e.currentTarget)}
            onBlur={commit}
            onKeyDown={(e) => { if (e.key === 'Enter') { commit(); e.currentTarget.blur(); } }}
          />
          {unit && <span class="unit">{unit}</span>}
        </div>
      </div>
      <input id={id} type="range" class="range" min={min} max={max} step={step} value={value}
        style={{ '--p': pct + '%' } as any} aria-describedby={help ? id + 'h' : undefined}
        onInput={(e) => { editing.current = false; setErr(null); onChange(Number(e.currentTarget.value)); }} />
      {msg
        ? <p class={err ? 'field-err' : 'field-note'} id={id + 'e'} role={err ? 'alert' : 'status'}>{msg}</p>
        : help && <p class="field-hint" id={id + 'h'}>{help}</p>}
    </div>
  );
}

export function TextField({ label, icon, error, right, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'label' | 'icon'> & { label: string; icon?: IconName; error?: string; right?: ComponentChildren } & Record<string, any>) {
  const id = useId();
  return (
    <div class={`tfield ${error ? 'has-err' : ''}`}>
      <label for={id}>{label}</label>
      <div class="tfield-box glass-inset">
        {icon && <Icon name={icon} size={18} />}
        <input id={id} {...(rest as any)} aria-invalid={!!error} />
        {right}
      </div>
      {error && <p class="tfield-err" role="alert">{error}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ data viz
export function useCountUp(target: number, ms = 700) {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      const cur = a + (target - a) * e;
      setV(cur);
      from.current = cur;
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return v;
}

export function Gauge({ value, band, size = 220, label, sub }: { value: number; band: Band; size?: number; label: string; sub?: ComponentChildren }) {
  const v = useCountUp(value, 650);
  const r = 84;
  const c = 2 * Math.PI * r;
  const color = BAND_COLOR[band];
  return (
    <div class="gauge" style={{ width: size, height: size, '--gc': color, '--fs': `${Math.round(size * 0.24)}px` } as any}>
      <svg viewBox="0 0 200 200">
        <circle cx="100" cy="100" r={r} class="gauge-track" />
        <circle cx="100" cy="100" r={r} class="gauge-arc" style={{ stroke: color }}
          stroke-dasharray={`${c * v} ${c}`} transform="rotate(-90 100 100)" />
</svg>
      <div class="gauge-center">
        <strong>{label.endsWith('%') ? <>{label.slice(0, -1)}<span class="u">%</span></> : label}</strong>
        {sub && size >= 150 && <span>{sub}</span>}
      </div>
    </div>
  );
}

export function Ring({ value, band, size = 44 }: { value: number; band: Band; size?: number }) {
  const r = 18;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox="0 0 44 44" class="ring" aria-hidden="true">
      <circle cx="22" cy="22" r={r} fill="none" style={{ stroke: 'rgba(var(--fg), .1)' }} stroke-width="4" />
      <circle cx="22" cy="22" r={r} fill="none" style={{ stroke: BAND_COLOR[band] }} stroke-width="4" stroke-linecap="butt"
        stroke-dasharray={`${c * value} ${c}`} transform="rotate(-90 22 22)" />
    </svg>
  );
}

/** Diverging SHAP bars around zero. */
export function ShapBars({ items, labels, upLabel, downLabel, fmt }: {
  items: { key: string; value: number; detail?: string }[];
  labels: Record<string, string>;
  upLabel: string; downLabel: string;
  fmt: (v: number) => string;
}) {
  const sorted = [...items].sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  const max = Math.max(0.05, ...sorted.map((i) => Math.abs(i.value)));
  return (
    <div class="shap">
      <div class="shap-legend"><span class="dn">{downLabel}</span><span class="up">{upLabel}</span></div>
      {sorted.map((it, i) => {
        const w = (Math.abs(it.value) / max) * 50;
        const pos = it.value >= 0;
        return (
          <div class="shap-row" key={it.key} style={{ '--d': `${i * 35}ms` } as any}>
            <div class="shap-name">
              <span>{labels[it.key] ?? it.key}</span>
              {it.detail && <em>{it.detail}</em>}
            </div>
            <div class="shap-track">
              <span class="shap-zero" />
              <span class={`shap-bar ${pos ? 'pos' : 'neg'}`} style={{ width: w + '%', [pos ? 'left' : 'right']: '50%' }} />
            </div>
            <div class={`shap-val ${pos ? 'pos' : 'neg'}`}>{fmt(it.value)}</div>
          </div>
        );
      })}
    </div>
  );
}

export function LineChart({ series, height = 180, yMin = 0, yMax = 1, marker, yFmt, xFmt, threshold }: {
  series: { name: string; color: string; points: { x: number; y: number }[]; area?: boolean }[];
  height?: number; yMin?: number; yMax?: number; marker?: number; threshold?: number;
  yFmt?: (v: number) => string; xFmt?: (v: number) => string;
}) {
  const W = 600;
  const H = height;
  const pad = { l: 44, r: 12, t: 10, b: 24 };
  const xs = series.flatMap((s) => s.points.map((p) => p.x));
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const sx = (x: number) => pad.l + ((x - x0) / (x1 - x0 || 1)) * (W - pad.l - pad.r);
  const sy = (y: number) => pad.t + (1 - (y - yMin) / (yMax - yMin || 1)) * (H - pad.t - pad.b);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((k) => yMin + (yMax - yMin) * k);
  const uid = useId().replace(/[^\w-]/g, '');
  return (
    <svg class="linechart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height }}>
      <defs>
        {series.map((s, i) => (
          <linearGradient key={i} id={`${uid}-a${i}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: s.color, stopOpacity: 0.18 }} />
            <stop offset="1" style={{ stopColor: s.color, stopOpacity: 0 }} />
          </linearGradient>
        ))}
      </defs>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={W - pad.r} y1={sy(t)} y2={sy(t)} class="grid" />
          <text x={pad.l - 8} y={sy(t) + 4} class="axis" text-anchor="end">{yFmt ? yFmt(t) : t.toFixed(2)}</text>
        </g>
      ))}
      {threshold != null && <line x1={pad.l} x2={W - pad.r} y1={sy(threshold)} y2={sy(threshold)} class="thr" />}
      {xFmt && [x0, (x0 + x1) / 2, x1].map((x, i) => (
        <text key={i} x={sx(x)} y={H - 6} class="axis" text-anchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'}>{xFmt(x)}</text>
      ))}
      {series.map((s, i) => {
        const d = s.points.map((p, j) => `${j ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join('');
        return (
          <g key={s.name}>
            {s.area && <path d={`${d}L${sx(s.points[s.points.length - 1].x)},${sy(yMin)}L${sx(s.points[0].x)},${sy(yMin)}Z`} fill={`url(#${uid}-a${i})`} />}
            <path d={d} fill="none" style={{ stroke: s.color }} stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round" />
          </g>
        );
      })}
      {marker != null && marker >= x0 && marker <= x1 && <line x1={sx(marker)} x2={sx(marker)} y1={pad.t} y2={H - pad.b} class="marker" />}
    </svg>
  );
}

export function Donut({ parts, size = 150, center }: { parts: { value: number; color: string }[]; size?: number; center?: ComponentChildren }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  const r = 52;
  const c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <div class="donut" style={{ width: size, height: size }}>
      <svg viewBox="0 0 140 140">
        <circle cx="70" cy="70" r={r} fill="none" style={{ stroke: 'rgba(var(--fg), .07)' }} stroke-width="16" />
        {parts.map((p, i) => {
          const len = (p.value / total) * c;
          const el = len > 0 && (
            <circle key={i} cx="70" cy="70" r={r} fill="none" style={{ stroke: p.color }} stroke-width="16"
              stroke-dasharray={`${Math.max(0, len - 3)} ${c}`} stroke-dashoffset={-acc} transform="rotate(-90 70 70)" class="donut-seg" />
          );
          acc += len;
          return el;
        })}
      </svg>
      {center && <div class="donut-center">{center}</div>}
    </div>
  );
}

/** Filled pie (thick-stroke technique) with thin gaps between slices. */
export function Pie({ parts, size = 132 }: { parts: { value: number; color: string }[]; size?: number }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  const r = 30;
  const c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <svg class="pie" width={size} height={size} viewBox="0 0 140 140" aria-hidden="true">
      <circle cx="70" cy="70" r="62" fill="none" style={{ stroke: 'rgba(var(--fg), .06)' }} stroke-width="1" />
      {parts.map((p, i) => {
        const len = (p.value / total) * c;
        const el = len > 0 && (
          <circle key={i} cx="70" cy="70" r={r} fill="none" style={{ stroke: p.color }} stroke-width="60"
            stroke-dasharray={`${parts.filter((x) => x.value > 0).length > 1 ? Math.max(0, len - 0.9) : len} ${c}`}
            stroke-dashoffset={-acc} transform="rotate(-90 70 70)" class="donut-seg" />
        );
        acc += len;
        return el;
      })}
    </svg>
  );
}

export function Bars({ values, labels, fmt, highlightLast = true }: { values: number[]; labels?: string[]; fmt?: (v: number) => string; highlightLast?: boolean }) {
  const max = Math.max(1, ...values);
  return (
    <div class="bars">
      {values.map((v, i) => (
        <div class="bar-col" key={i} title={fmt ? fmt(v) : String(v)}>
          <div class={`bar ${highlightLast && i === values.length - 1 ? 'last' : ''}`} style={{ height: `${Math.max(3, (v / max) * 100)}%`, '--d': `${i * 25}ms` } as any} />
          {labels && <span>{labels[i]}</span>}
        </div>
      ))}
    </div>
  );
}

export function Sparkline({ values, color = 'var(--signal)' }: { values: number[]; color?: string }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 0.0001);
  const min = Math.min(...values, 0);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${30 - ((v - min) / (max - min || 1)) * 26 - 2}`).join(' ');
  return (
    <svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none">
      <polyline points={pts} fill="none" style={{ stroke: color }} stroke-width="1.4" vector-effect="non-scaling-stroke" stroke-linejoin="round" />
    </svg>
  );
}

// ------------------------------------------------------------------ overlays
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: ComponentChildren; children: ComponentChildren }) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; dy: number } | null>(null);

  useEffect(() => {
    if (open) {
      setMounted(true);
      requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
      document.documentElement.classList.add('modal-open');
      const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
      addEventListener('keydown', esc);
      return () => removeEventListener('keydown', esc);
    }
    setShown(false);
    document.documentElement.classList.remove('modal-open');
    const t = setTimeout(() => setMounted(false), 380);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => () => document.documentElement.classList.remove('modal-open'), []);
  useEffect(() => { if (shown) panel.current?.focus(); }, [shown]);

  if (!mounted) return null;
  // swipe-down to dismiss (mobile bottom-sheet behaviour)
  const onDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('.sheet-grab')) {
      drag.current = { y: e.clientY, dy: 0 };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
  };
  const onMove = (e: PointerEvent) => {
    if (!drag.current) return;
    drag.current.dy = Math.max(0, e.clientY - drag.current.y);
    panel.current!.style.transform = `translateY(${drag.current.dy}px)`;
  };
  const onUp = () => {
    if (!drag.current) return;
    const dy = drag.current.dy;
    drag.current = null;
    panel.current!.style.transform = '';
    if (dy > 110) onClose();
  };
  return createPortal(
    <div class={`sheet-wrap ${shown ? 'in' : ''}`}>
      <div class="sheet-scrim" onClick={onClose} />
      <div class="sheet glass" role="dialog" aria-modal="true" tabIndex={-1} ref={panel}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <div class="sheet-grab"><span /></div>
        <div class="sheet-head">
          <h3>{title}</h3>
          <button class="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </div>
        <div class="sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Confirmation popup. tone "danger" for deletes (default), "primary" for ordinary changes. */
export function Confirm({ open, text, sub, confirmLabel, cancelLabel, onConfirm, onCancel, tone = 'danger' }:
  { open: boolean; text: string; sub?: string; confirmLabel: string; cancelLabel: string; onConfirm: () => void; onCancel: () => void; tone?: 'danger' | 'primary' }) {
  const danger = tone === 'danger';
  return (
    <Sheet open={open} onClose={onCancel} title={<span class={`warn-title ${danger ? '' : 'calm'}`}><Icon name={danger ? 'alert' : 'info'} size={18} /> {text}</span>}>
      {sub && <p class="confirm-sub">{sub}</p>}
      <div class="confirm-actions">
        <Button onClick={onCancel}>{cancelLabel}</Button>
        <Button variant={danger ? 'danger' : 'primary'} icon={danger ? 'trash' : 'check'}
          onClick={() => { haptic(danger ? 'warn' : 'tap'); onConfirm(); }}>{confirmLabel}</Button>
      </div>
    </Sheet>
  );
}

export function Empty({ icon, title, sub, action }: { icon: IconName; title: string; sub?: string; action?: ComponentChildren }) {
  return (
    <div class="empty">
      <div class="empty-ico glass"><Icon name={icon} size={28} /></div>
      <h4>{title}</h4>
      {sub && <p>{sub}</p>}
      {action}
    </div>
  );
}

export function Skeleton({ h = 16, w = '100%', r = 10 }: { h?: number; w?: number | string; r?: number }) {
  return <span class="skel" style={{ height: h, width: w, borderRadius: r }} />;
}
