import type { Lang } from './i18n.ts';

const loc = (lang: Lang) => (lang === 'bn' ? 'bn-BD' : 'en-US');
const cache = new Map<string, Intl.NumberFormat>();
function nf(lang: Lang, opts: Intl.NumberFormatOptions) {
  const k = lang + JSON.stringify(opts);
  let f = cache.get(k);
  if (!f) cache.set(k, (f = new Intl.NumberFormat(loc(lang), opts)));
  return f;
}

export const fmtNum = (lang: Lang, n: number, digits = 0) =>
  nf(lang, { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(n);
export const fmtFixed = (lang: Lang, n: number, digits: number) =>
  nf(lang, { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n);
export const fmtPct = (lang: Lang, p: number, digits = 0) =>
  nf(lang, { style: 'percent', maximumFractionDigits: digits, minimumFractionDigits: digits }).format(p);

export function fmtRelative(lang: Lang, ts: number): string {
  const rtf = new Intl.RelativeTimeFormat(loc(lang), { numeric: 'auto' });
  const s = (ts - Date.now()) / 1000;
  const abs = Math.abs(s);
  if (abs < 60) return rtf.format(Math.round(s), 'second');
  if (abs < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(s / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(s / 86400), 'day');
  return new Date(ts).toLocaleDateString(loc(lang), { day: 'numeric', month: 'short', year: 'numeric' });
}

export const fmtDate = (lang: Lang, ts: number, opts: Intl.DateTimeFormatOptions) =>
  new Date(ts).toLocaleDateString(loc(lang), opts);

export function fmtDuration(lang: Lang, sec: number): string {
  if (sec < 60) return `${fmtNum(lang, sec)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return s ? `${fmtNum(lang, m)}m ${fmtNum(lang, s)}s` : `${fmtNum(lang, m)}m`;
}
