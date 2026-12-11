import type { PredictionRecord } from './store.tsx';
import type { Band } from '../engine/engine.ts';

export interface BatchGroup {
  kind: 'batch';
  id: string;
  name: string | null;
  createdAt: number;
  items: PredictionRecord[];
  counts: Record<Band, number>;
}
export type HistoryEntry = { kind: 'single'; rec: PredictionRecord } | BatchGroup;

/** One entry per single check, and one per uploaded file (all its rows together), newest first. */
export function groupHistory(history: PredictionRecord[]): HistoryEntry[] {
  const out: HistoryEntry[] = [];
  const batches = new Map<string, BatchGroup>();
  for (const r of history) {
    if (!r.batchId) {
      out.push({ kind: 'single', rec: r });
      continue;
    }
    let g = batches.get(r.batchId);
    if (!g) {
      g = { kind: 'batch', id: r.batchId, name: r.batchName ?? null, createdAt: r.createdAt, items: [], counts: { high: 0, medium: 0, low: 0 } };
      batches.set(r.batchId, g);
      out.push(g);
    }
    g.items.push(r);
    g.counts[r.band]++;
    g.createdAt = Math.max(g.createdAt, r.createdAt);
  }
  return out.sort((a, b) => (b.kind === 'single' ? b.rec.createdAt : b.createdAt) - (a.kind === 'single' ? a.rec.createdAt : a.createdAt));
}

export const entryTime = (e: HistoryEntry) => (e.kind === 'single' ? e.rec.createdAt : e.createdAt);

/** Compare visitor tags the way the server does: trimmed, single spaces, case-insensitive. */
export const normTag = (v: string | null | undefined) => (v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
