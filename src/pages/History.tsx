import { Fragment } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { useStore, type PredictionRecord } from '../lib/store.tsx';
import { navigate } from '../lib/router.tsx';
import { Icon } from '../components/Icon.tsx';
import { Button, Card, Chip, Confirm, Empty, Ring, Segmented, Sheet, Skeleton, Gauge, BAND_COLOR } from '../components/ui.tsx';
import { BandBadge, inputDetail, RecCard, ShapPanel } from '../components/PredictionView.tsx';
import { fmtDate, fmtNum, fmtPct, fmtRelative } from '../lib/format.ts';
import { featureLabels, fill, reasonText, type Key } from '../lib/i18n.ts';
import { groupHistory, entryTime, normTag, type BatchGroup, type HistoryEntry } from '../lib/groups.ts';
import { download, toCsv } from '../lib/csv.ts';
import { FEATURES, type Band } from '../engine/engine.ts';

export function DetailSheet({ rec, onClose, onDelete }: { rec: PredictionRecord | null; onClose: () => void; onDelete?: (r: PredictionRecord) => void }) {
  const { t, lang, expert, explain, history, setOutcome, renamePrediction, toast } = useStore();
  const [last, setLast] = useState<PredictionRecord | null>(rec);
  if (rec && rec !== last) setLast(rec);
  const snap = rec ?? last;
  // read the live record so a newly marked outcome shows immediately
  const r = snap ? history.find((h) => h.id === snap.id) ?? snap : null;
  type Oc = 'yes' | 'no' | 'unknown';
  const current: Oc = r?.outcome === 1 ? 'yes' : r?.outcome === 0 ? 'no' : 'unknown';
  // picking an answer only asks; nothing changes until the owner confirms
  const [ask, setAsk] = useState<Oc | null>(null);
  const ocLabel = (v: Oc) => t(v === 'yes' ? 'bought' : v === 'no' ? 'not_bought' : 'unknown');
  const mark = async (v: Oc) => {
    setAsk(null);
    try { await setOutcome(r!.id, v === 'yes' ? 1 : v === 'no' ? 0 : null); toast(t('outcome_saved'), 'ok'); }
    catch { toast(t('err_generic'), 'err'); }
  };
  return (
    <Sheet open={!!rec} onClose={onClose} title={r?.label || t('unlabeled')}>
      {r && (
        <>
          <div class="detail-top">
            <Gauge value={r.probability} band={r.band} size={120} label={fmtPct(lang, r.probability)} />
            <div style={{ display: 'grid', gap: 6 }}>
              <h4>{r.willBuy ? t('likely') : t('unlikely')}</h4>
              <BandBadge band={r.band} />
              <span class="faint" style={{ fontSize: 13 }}>{fmtDate(lang, r.createdAt, { dateStyle: 'medium' } as any)} · {new Date(r.createdAt).toLocaleTimeString(lang === 'bn' ? 'bn-BD' : 'en-US', { hour: 'numeric', minute: '2-digit' })}</span>
            </div>
          </div>
          {!r.pending && (
            <RenameField value={r.label ?? ''} placeholder={t('label_ph')} onSave={(v) => renamePrediction(r.id, v)}
              validate={r.batchId ? undefined : (v) => {
                const k = normTag(v);
                if (!k) return t('tag_required');
                return history.some((h) => h.id !== r.id && !h.batchId && normTag(h.label) === k) ? fill(t('tag_taken'), { t: v.trim() }) : null;
              }} />
          )}
          <p class="reason" style={{ marginBottom: 14 }}>{expert && <span class="faint">{t('reason')}: </span>}<b>{explain(r.drivers)}</b></p>
          <RecCard band={r.band} />
          {!r.pending && (
            <div class="outcome-box">
              <div>
                <strong>{t('did_buy')}</strong>
                <p>{t('did_buy_sub')}</p>
              </div>
              <Segmented value={current} onChange={(v) => { if (v !== current) setAsk(v); }} label={t('did_buy')}
                options={[{ value: 'yes', label: t('bought') }, { value: 'no', label: t('not_bought') }, { value: 'unknown', label: t('unknown') }]} />
            </div>
          )}
          {expert && (
            <>
              <div class="section-label">{t('shap_title')}</div>
              <ShapPanel shap={r.shap} input={r.input} />
            </>
          )}
          <div class="section-label">{t('inputs')}</div>
          <dl class="kv">
            {FEATURES.map((f) => (
              <Fragment key={f}><dt>{featureLabels(lang, expert)[f]}</dt><dd>{inputDetail(lang, f, r.input, t)}</dd></Fragment>
            ))}
          </dl>
          <Confirm open={!!ask} tone="primary"
            text={fill(t('confirm_outcome'), { v: ask ? ocLabel(ask) : '' })}
            sub={fill(t('confirm_outcome_sub'), { from: ocLabel(current) })}
            confirmLabel={t('change')} cancelLabel={t('cancel')}
            onConfirm={() => ask && mark(ask)} onCancel={() => setAsk(null)} />
          <div style={{ display: 'flex', gap: 10, marginTop: 22 }}>
            <Button icon="refresh" block onClick={() => { sessionStorage.setItem('si:form', JSON.stringify(r.input)); onClose(); navigate('/app/predict'); }}>
              {t('predict_title')}
            </Button>
            {onDelete && <Button variant="danger" icon="trash" onClick={() => onDelete(r)}>{t('delete')}</Button>}
          </div>
        </>
      )}
    </Sheet>
  );
}

/** Inline rename: a text field with a Save button that appears once the name changes. */
function RenameField({ value, placeholder, onSave, validate }: { value: string; placeholder: string; onSave: (v: string) => Promise<void>; validate?: (v: string) => string | null }) {
  const { t, toast } = useStore();
  const [serverErr, setServerErr] = useState<string | null>(null);
  const [v, setV] = useState(value);
  const [busy, setBusy] = useState(false);
  const [base, setBase] = useState(value);
  if (value !== base) { setBase(value); setV(value); }
  const dirty = v.trim() !== value.trim();
  const err = serverErr ?? (dirty && validate ? validate(v) : null);
  const save = async () => {
    if (err) return;
    setBusy(true);
    try { await onSave(v); toast(t('renamed'), 'ok'); }
    catch (e: any) {
      if (e?.code === 'label_taken') setServerErr(fill(t('tag_taken'), { t: v.trim() }));
      else if (e?.code === 'label_required') setServerErr(t('tag_required'));
      else toast(t('err_generic'), 'err');
    }
    finally { setBusy(false); }
  };
  return (
    <div class="rename-wrap">
      <div class={`save-row rename-row ${err ? 'has-err' : ''}`}>
        <input class="text-input glass-inset" value={v} placeholder={placeholder} maxLength={120} aria-label={t('name_label')} aria-invalid={!!err}
          onInput={(e) => { setV(e.currentTarget.value); setServerErr(null); }} onKeyDown={(e) => e.key === 'Enter' && dirty && save()} />
        {dirty && <Button size="sm" variant="primary" icon="check" loading={busy} disabled={!!err} onClick={save}>{t('saveName')}</Button>}
      </div>
      {err && <p class="tag-err" role="alert">{err}</p>}
    </div>
  );
}

/** One line for a whole uploaded file. */
export function BatchRow({ g, onClick }: { g: BatchGroup; onClick: () => void }) {
  const { t, lang } = useStore();
  const n = g.items.length;
  return (
    <button class="row batch-row" onClick={onClick}>
      <span class="batch-ico"><Icon name="file" size={18} /></span>
      <div class="row-main">
        <strong>{g.name || t('file_default')}</strong>
        <span>{fill(t('n_visitors'), { n: fmtNum(lang, n) })} · {fmtRelative(lang, g.createdAt)}</span>
      </div>
      <div class="row-end batch-end">
        <div class="stacked" aria-hidden="true">
          {(['high', 'medium', 'low'] as Band[]).map((b) => g.counts[b] > 0 && <span key={b} style={{ flex: g.counts[b], background: BAND_COLOR[b] }} />)}
        </div>
        <span class="batch-counts">
          {(['high', 'medium', 'low'] as Band[]).map((b) => <span key={b} title={t(`band_${b}` as Key)}><i style={{ background: BAND_COLOR[b] }} />{fmtNum(lang, g.counts[b])}</span>)}
        </span>
      </div>
      <Icon name="chevronRight" size={18} class="chev" />
    </button>
  );
}

/** A whole uploaded file: summary per group, its visitors, download and delete. */
export function BatchSheet({ g, onClose, onOpenVisitor, onDelete }: { g: BatchGroup | null; onClose: () => void; onOpenVisitor: (r: PredictionRecord) => void; onDelete?: (g: BatchGroup) => void }) {
  const { t, lang, explain, renameBatch, history } = useStore();
  const [last, setLast] = useState<BatchGroup | null>(g);
  const STEP = 100;
  const [shown, setShown] = useState(50);
  const [group, setGroup] = useState<Band | 'all'>('all');
  if (g && g !== last) { setLast(g); setShown(50); setGroup('all'); }
  const x = g ?? last;
  const pick = (b: Band | 'all') => { setGroup(b); setShown(50); };
  const filtered = x ? (group === 'all' ? x.items : x.items.filter((r) => r.band === group)) : [];
  const exportFile = () => {
    if (!x) return;
    const base = (x.name || 'file').replace(/\.csv$/i, '');
    download(`shopintent-${base}-${group === 'all' ? 'results' : group}.csv`, toCsv(['visitor', 'chance', 'group', 'why', 'what to do'],
      filtered.map((r) => [r.label ?? '', Math.round(r.probability * 100) + '%', t(`band_${r.band}` as Key), explain(r.drivers), t(`act_${r.band}` as Key)])));
  };
  const list = filtered.slice(0, shown);
  return (
    <Sheet open={!!g} onClose={onClose} title={x ? x.name || t('file_default') : ''}>
      {x && (
        <>
          <RenameField value={history.find((h) => h.batchId === x.id)?.batchName ?? x.name ?? ''} placeholder={t('file_default')} onSave={(v) => renameBatch(x.id, v)} />
          <p class="faint" style={{ fontSize: 13, marginBottom: 14 }}>{fill(t('n_visitors'), { n: fmtNum(lang, x.items.length) })} · {fmtDate(lang, x.createdAt, { dateStyle: 'medium' } as any)}</p>
          <div class="batch-summary">
            {(['high', 'medium', 'low'] as Band[]).map((b) => (
              <button type="button" class={`batch-sum ${b} ${group === b ? 'on' : ''}`} key={b} aria-pressed={group === b}
                onClick={() => pick(group === b ? 'all' : b)}>
                <span>{t(`band_${b}` as Key)}</span>
                <strong>{fmtNum(lang, x.counts[b])}</strong>
                <p>{t(`act_${b}` as Key)}</p>
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 10, margin: '14px 0 6px', flexWrap: 'wrap' }}>
            <Button variant="primary" icon="download" onClick={exportFile} disabled={!filtered.length}>
              {group === 'all' ? t('download') : `${t('download_list')} · ${t(`band_${group}` as Key)}`}
            </Button>
            {onDelete && <Button variant="danger" icon="trash" onClick={() => onDelete(x)}>{t('delete_file')}</Button>}
          </div>
          <div class="file-list-head">
            <div class="section-label" style={{ margin: 0 }}>{t('visitors_in_file')} <span class="faint">· {fmtNum(lang, filtered.length)}</span></div>
            <div class="chips">
              {(['all', 'high', 'medium', 'low'] as const).map((b) => (
                <Chip key={b} active={group === b} onClick={() => pick(b)}>
                  {b === 'all' ? t('all') : t(`band_${b}` as Key)}
                </Chip>
              ))}
            </div>
          </div>
          {!filtered.length && <p class="faint" style={{ fontSize: 13.5, padding: '12px 0' }}>{t('no_match')}</p>}
          <div class="list">
            {list.map((r) => (
              <button class="row" key={r.id} onClick={() => onOpenVisitor(r)}>
                <Ring value={r.probability} band={r.band} size={36} />
                <div class="row-main">
                  <strong>{r.label || t('unlabeled')}</strong>
                  <span>{explain(r.drivers)}</span>
                </div>
                <div class="row-end">
                  <strong>{fmtPct(lang, r.probability)}</strong>
                  <BandBadge band={r.band} />
                </div>
              </button>
            ))}
          </div>
          {filtered.length > shown && (
            <button class="more-toggle" style={{ display: 'flex', margin: '12px auto 0' }} onClick={() => setShown(shown + STEP)}>
              {fill(t('show_more'), { n: fmtNum(lang, filtered.length - shown) })} <Icon name="chevronDown" size={16} />
            </button>
          )}
        </>
      )}
    </Sheet>
  );
}

type Kind = 'all' | 'single' | 'batch';
type Sort = 'new' | 'old' | 'high';
type Range = 'any' | 'today' | '7' | '30';
const PAGE = 40;
const chanceOf = (e: HistoryEntry) => (e.kind === 'single' ? e.rec.probability : e.items.reduce((a, r) => a + r.probability, 0) / e.items.length);

export default function History() {
  const { t, lang, history, historyLoaded, removePrediction, removeBatch, clearHistory, toast, explain } = useStore();
  const [q, setQ] = useState('');
  const [band, setBand] = useState<Band | 'all'>('all');
  const [kind, setKind] = useState<Kind>('all');
  const [sort, setSort] = useState<Sort>('new');
  const [range, setRange] = useState<Range>('any');
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<PredictionRecord | null>(null);
  const [openBatch, setOpenBatch] = useState<BatchGroup | null>(null);
  const [confirm, setConfirm] = useState<null | { kind: 'one'; rec: PredictionRecord } | { kind: 'all' } | { kind: 'batch'; g: BatchGroup }>(null);

  const entries = useMemo(() => {
    const s = q.trim().toLowerCase();
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const cutoff = range === 'today' ? start.getTime() : range === '7' ? Date.now() - 7 * 864e5 : range === '30' ? Date.now() - 30 * 864e5 : 0;
    const list = groupHistory(history).filter((e) => {
      if (entryTime(e) < cutoff) return false;
      if (e.kind === 'single') {
        return kind !== 'batch' && (band === 'all' || e.rec.band === band) && (!s || (e.rec.label ?? '').toLowerCase().includes(s));
      }
      return kind !== 'single' && (band === 'all' || e.counts[band] > 0)
        && (!s || (e.name ?? '').toLowerCase().includes(s) || e.items.some((r) => (r.label ?? '').toLowerCase().includes(s)));
    });
    if (sort === 'old') list.reverse();
    if (sort === 'high') list.sort((a, b) => chanceOf(b) - chanceOf(a));
    return list;
  }, [history, q, band, kind, sort, range]);
  // back to the first page whenever the filters change
  const sig = `${q}|${band}|${kind}|${sort}|${range}`;
  const [lastSig, setLastSig] = useState(sig);
  if (sig !== lastSig) { setLastSig(sig); setShown(PAGE); }
  const visible = entries.slice(0, shown);

  const exportCsv = () => {
    const header = ['id', 'created_at', 'file', 'label', ...FEATURES, 'probability', 'band', 'will_buy', 'reason', 'recommendation'];
    const rows = entries.flatMap((e) => (e.kind === 'single' ? [e.rec] : e.items)).map((r) => [
      r.id, new Date(r.createdAt).toISOString(), r.batchId ? r.batchName ?? 'file upload' : '', r.label ?? '',
      ...FEATURES.map((f) => (f === 'Weekend' ? (r.input.Weekend ? 'Yes' : 'No') : r.input[f])),
      r.probability.toFixed(4), r.band, r.willBuy ? 'Yes' : 'No', reasonText('en', r.drivers), t(`rec_${r.band}` as Key),
    ]);
    download(`shopintent-history-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(header, rows));
  };

  const doConfirm = async () => {
    const c = confirm;
    setConfirm(null);
    try {
      if (c?.kind === 'one') { await removePrediction(c.rec.id); setOpen(null); }
      if (c?.kind === 'batch') { await removeBatch(c.g.id); setOpenBatch(null); }
      if (c?.kind === 'all') await clearHistory();
    } catch {
      toast(t('err_generic'), 'err');
    }
  };

  // group by day for a native "list with section headers" feel
  const days = useMemo(() => {
    const g: { day: string; items: HistoryEntry[] }[] = [];
    for (const e of visible) {
      // sorted by chance: one flat list, no day headers
      const day = sort === 'high' ? '' : fmtDate(lang, entryTime(e), { weekday: 'long', day: 'numeric', month: 'long' });
      if (g.length && g[g.length - 1].day === day) g[g.length - 1].items.push(e);
      else g.push({ day, items: [e] });
    }
    return g;
  }, [visible, lang, sort]);

  return (
    <div class="page">
      <div class="page-head rise">
        <div>
          <h1>{t('history_title')}</h1>
          <p>{t('history_sub')}</p>
        </div>
        <div class="actions">
          <Button icon="download" onClick={exportCsv} disabled={!entries.length}>{t('exportCsv')}</Button>
          <Button variant="ghost" icon="trash" onClick={() => setConfirm({ kind: 'all' })} disabled={!history.length}>{t('clearAll')}</Button>
        </div>
      </div>

      <div class="toolbar rise" style={{ '--i': 1 } as any}>
        <label class="search glass-inset">
          <Icon name="search" size={18} />
          <input type="search" placeholder={t('search')} value={q} onInput={(e) => setQ(e.currentTarget.value)} aria-label={t('search')} />
        </label>
        <Segmented value={kind} onChange={(k) => { setKind(k); if (k !== 'single') setBand('all'); }} label={t('history_title')}
          options={[{ value: 'all', label: t('all') }, { value: 'single', label: t('mode_one_t') }, { value: 'batch', label: t('type_files') }]} />
      </div>
      <div class="toolbar rise" style={{ '--i': 1 } as any}>
        {kind === 'single' && (
          <div class="chips">
            {(['all', 'high', 'medium', 'low'] as const).map((b) => (
              <Chip key={b} active={band === b} onClick={() => setBand(b)}>
                {b === 'all' ? t('all') : t(`band_${b}` as Key)}
              </Chip>
            ))}
          </div>
        )}
        <div class="selects">
          <label class="select glass-inset"><Icon name="calendar" size={15} />
            <select value={range} onChange={(e) => setRange(e.currentTarget.value as Range)} aria-label={t('range_label')}>
              <option value="any">{t('range_any')}</option>
              <option value="today">{t('range_today')}</option>
              <option value="7">{t('range_7')}</option>
              <option value="30">{t('range_30')}</option>
            </select>
          </label>
          <label class="select glass-inset"><Icon name="sliders" size={15} />
            <select value={sort} onChange={(e) => setSort(e.currentTarget.value as Sort)} aria-label={t('sort_label')}>
              <option value="new">{t('sort_new')}</option>
              <option value="old">{t('sort_old')}</option>
              <option value="high">{t('sort_high')}</option>
            </select>
          </label>
        </div>
      </div>

      <Card class="rise" style={{ '--i': 2 } as any}>
        {!historyLoaded && !history.length ? (
          <div style={{ display: 'grid', gap: 14 }}>{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} h={48} />)}</div>
        ) : entries.length ? (
          <>
            <p class="faint" style={{ fontSize: 12.5, marginBottom: 6 }}>{fmtNum(lang, entries.length)} {entries.length === 1 && lang === 'en' ? 'result' : t('results')}</p>
            {days.map((g) => (
              <div key={g.day}>
                {g.day && <div class="section-label" style={{ margin: '14px 0 4px' }}>{g.day}</div>}
                <div class="list">
                  {g.items.map((e) => e.kind === 'batch' ? <BatchRow key={e.id} g={e} onClick={() => setOpenBatch(e)} /> : (
                    <button class="row" key={e.rec.id} onClick={() => setOpen(e.rec)}>
                      <Ring value={e.rec.probability} band={e.rec.band} />
                      <div class="row-main">
                        <strong>{e.rec.label || t('unlabeled')}</strong>
                        <span>{fmtRelative(lang, e.rec.createdAt)} · {explain(e.rec.drivers)}</span>
                      </div>
                      <div class="row-end">
                        <strong>{fmtPct(lang, e.rec.probability)}</strong>
                        {e.rec.pending ? <span class="badge badge-pending">{t('pending_sync')}</span> : <BandBadge band={e.rec.band} />}
                        {e.rec.outcome != null && <span class={`badge ${e.rec.outcome ? 'badge-high' : 'badge-low'}`} style={{ marginTop: 4 }}>{e.rec.outcome ? t('bought') : t('not_bought')}</span>}
                      </div>
                      <Icon name="chevronRight" size={18} class="chev" />
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {entries.length > shown && (
              <button class="more-toggle" style={{ display: 'flex', margin: '14px auto 0' }} onClick={() => setShown(shown + PAGE)}>
                {fill(t('show_more'), { n: fmtNum(lang, entries.length - shown) })} <Icon name="chevronDown" size={16} />
              </button>
            )}
          </>
        ) : history.length ? (
          <Empty icon="search" title={t('no_match')} sub={t('no_match_sub')} />
        ) : (
          <Empty icon="clock" title={t('noData')} sub={t('noData_sub')}
            action={<Button variant="primary" icon="spark" onClick={() => navigate('/app/predict')}>{t('newPrediction')}</Button>} />
        )}
      </Card>

      <BatchSheet g={openBatch} onClose={() => setOpenBatch(null)} onOpenVisitor={(r) => { setOpenBatch(null); setOpen(r); }}
        onDelete={(g) => setConfirm({ kind: 'batch', g })} />
      <DetailSheet rec={open} onClose={() => setOpen(null)} onDelete={(rec) => setConfirm({ kind: 'one', rec })} />
      <Confirm open={!!confirm}
        text={confirm?.kind === 'all' ? t('confirm_clear') : confirm?.kind === 'batch' ? fill(t('confirm_delete_file'), { n: fmtNum(lang, confirm.g.items.length) }) : t('confirm_delete')}
        confirmLabel={t('delete')} cancelLabel={t('cancel')} onConfirm={doConfirm} onCancel={() => setConfirm(null)} />
    </div>
  );
}
