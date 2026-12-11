import { useRef, useState } from 'preact/hooks';
import { useStore } from '../lib/store.tsx';
import { navigate } from '../lib/router.tsx';
import { Icon } from '../components/Icon.tsx';
import { Button, Card, CardHead, Donut, BAND_COLOR, Chip } from '../components/ui.tsx';
import { BandBadge, useModel } from '../components/PredictionView.tsx';
import { FEATURES, InputError, normalizeInput, predict, type Band, type Prediction, type VisitorInput } from '../engine/engine.ts';
import { download, parseCsv, toCsv } from '../lib/csv.ts';
import { fmtNum, fmtPct } from '../lib/format.ts';
import { bandKey, featureLabels, fill, reasonText, type Key } from '../lib/i18n.ts';
import { api } from '../lib/api.ts';
import { haptic } from '../lib/haptics.ts';

const MAX_ROWS = 5000;
const reasonMsg = (r: string) => {
  if (r.startsWith('range:')) { const [, lo, hi] = r.split(':'); return `must be between ${lo} and ${hi}`; }
  return r === 'required' ? 'is missing or not a number' : r;
};
interface Scored { row: number; label: string; input: VisitorInput; res: Prediction }
interface Bad { row: number; field: string; reason: string }

const TEMPLATE = [
  ['label', ...FEATURES],
  ['Visitor A', 25, 900, 0.01, 0.02, 15, 'Nov', 'Returning', 'No', 0],
  ['Visitor B', 40, 1800, 0, 0.01, 60, 'Nov', 'Returning', 'No', 0],
  ['Visitor C', 3, 40, 0.15, 0.18, 0, 'Feb', 'New', 'Yes', 0.6],
];

export default function Batch() {
  const { t, lang, toast, refreshHistory, online, expert, explain } = useStore();
  const [showRows, setShowRows] = useState(false);
  const model = useModel();
  const [over, setOver] = useState(false);
  const [file, setFile] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [scored, setScored] = useState<Scored[]>([]);
  const [bad, setBad] = useState<Bad[]>([]);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [savedCount, setSavedCount] = useState(0);
  const [filter, setFilter] = useState<Band | 'all'>('all');
  const inputRef = useRef<HTMLInputElement>(null);

  const handle = async (f: File) => {
    if (!model) return;
    setFile(f.name);
    setBusy(true);
    setScored([]);
    setBad([]);
    setProgress(0);
    setSaveState('idle');
    const rows = parseCsv(await f.text());
    if (rows.length < 2) { setBusy(false); toast(t('err_generic'), 'err'); return; }
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const idx = Object.fromEntries(FEATURES.map((k) => [k, head.indexOf(k.toLowerCase())]));
    const missing = FEATURES.filter((k) => idx[k] < 0);
    if (missing.length) {
      setBusy(false);
      setBad([{ row: 1, field: missing.join(', '), reason: 'missing column(s) in header' }]);
      return;
    }
    const labelIdx = head.findIndex((h) => h === 'label' || h === 'id' || h === 'name');
    const body = rows.slice(1, MAX_ROWS + 1);
    const out: Scored[] = [];
    const errs: Bad[] = [];
    // score in slices so the UI (progress bar) stays responsive
    for (let i = 0; i < body.length; i += 250) {
      for (const [j, r] of body.slice(i, i + 250).entries()) {
        const n = i + j + 2;
        const raw = Object.fromEntries(FEATURES.map((k) => [k, r[idx[k]]?.trim()]));
        try {
          const input = normalizeInput(raw);
          out.push({ row: n, label: labelIdx >= 0 ? r[labelIdx] : `Row ${n - 1}`, input, res: predict(model, input) });
        } catch (e) {
          if (e instanceof InputError) errs.push({ row: n, field: e.field, reason: e.code });
        }
      }
      setProgress((i + 250) / body.length);
      await new Promise((r) => setTimeout(r, 0));
    }
    setScored(out);
    setBad(errs);
    setBusy(false);
    haptic('success');
    // uploading a file means "check and keep these": save to the account automatically
    if (out.length) saveAll(out, f.name);
  };

  const counts: Record<Band, number> = { high: 0, medium: 0, low: 0 };
  scored.forEach((s) => counts[s.res.band]++);
  const avg = scored.length ? scored.reduce((a, s) => a + s.res.probability, 0) / scored.length : 0;
  const shown = scored.filter((s) => filter === 'all' || s.res.band === filter);

  const exportResults = () => {
    const header = ['label', ...FEATURES, 'probability', 'result', 'band', 'reason', 'recommendation'];
    download(`shopintent-scored-${Date.now()}.csv`, toCsv(header, scored.map((s) => [
      s.label, ...FEATURES.map((f) => (f === 'Weekend' ? (s.input.Weekend ? 'Yes' : 'No') : s.input[f])),
      s.res.probability.toFixed(4), s.res.willBuy ? 'Likely to purchase' : 'Unlikely to purchase', s.res.band,
      reasonText('en', s.res.drivers), t(`rec_${s.res.band}` as Key),
    ])));
  };

  const exportGroup = (b: Band) => {
    download(`shopintent-${b}-${Date.now()}.csv`, toCsv(['label', 'chance', 'group', 'why', 'what to do'],
      scored.filter((s) => s.res.band === b).map((s) => [s.label, Math.round(s.res.probability * 100) + '%', t(`band_${b}` as Key), explain(s.res.drivers), t(`act_${b}` as Key)])));
  };

  const saveAll = async (list: Scored[] = scored, name: string | null = file) => {
    setSaveState('saving');
    try {
      const r = await api('/predictions/batch', { body: { name, rows: list.map((s) => ({ label: String(s.label).slice(0, 80), input: s.input })) } });
      setSavedCount(r.saved);
      setSaveState('saved');
      await refreshHistory();
    } catch (e: any) {
      setSaveState('error');
      toast(e.code === 'network' ? t('err_network') : t('err_generic'), 'err');
    }
  };

  return (
    <div class="page-section">
      <div class="sub-toolbar">
        <span>{t('batch_sub')}</span>
        <Button size="sm" variant="ghost" icon="download" onClick={() => download('shopintent-template.csv', toCsv(TEMPLATE[0] as string[], TEMPLATE.slice(1)))}>{t('template')}</Button>
      </div>

      {!file || (!busy && !scored.length && !bad.length) ? (
        <Card class="rise" style={{ '--i': 1, padding: 10 } as any}>
          <label
            class={`drop ${over ? 'over' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer?.files[0]; if (f) handle(f); }}
          >
            <div class="empty-ico glass"><Icon name="upload" size={28} /></div>
            <h3>{t('drop')}</h3>
            <p>{t('drop_sub')}</p>
            <input ref={inputRef} type="file" accept=".csv,text/csv" class="sr-only" onChange={(e) => { const f = e.currentTarget.files?.[0]; if (f) handle(f); e.currentTarget.value = ''; }} />
            <div style={{ marginTop: 14 }}>
              <p class="faint" style={{ fontSize: 12.5, marginBottom: 10, maxWidth: 520, marginInline: 'auto' }}>{t('batch_cols')}</p>
              <div class="cols-list" style={{ justifyContent: 'center' }}>{FEATURES.map((f) => <code key={f} title={featureLabels(lang, expert)[f]}>{f}</code>)}</div>
            </div>
          </label>
        </Card>
      ) : (
        <>
          <Card class="rise">
            <CardHead icon="file" title={file} sub={busy ? t('scoring') : `${fmtNum(lang, scored.length)} ${t('rows')}${bad.length ? ` · ${fmtNum(lang, bad.length)} ${t('invalidRows')}` : ''}`}
              action={!busy && <Button size="sm" icon="upload" onClick={() => { setFile(null); setScored([]); setBad([]); }}>{t('newFile')}</Button>} />
            {busy && <div class="progress"><span style={{ width: `${Math.min(100, progress * 100)}%` }} /></div>}
            {!busy && scored.length > 0 && (
              <div class="cols-2 even" style={{ alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
                  <Donut parts={(['high', 'medium', 'low'] as Band[]).map((b) => ({ value: counts[b], color: BAND_COLOR[b] }))}
                    center={expert ? <><strong>{fmtPct(lang, avg)}</strong><span>{t('avgProb')}</span></> : <><strong>{fmtNum(lang, scored.length)}</strong><span>{t('checked')}</span></>} />
                  <div class="legend">
                    {(['high', 'medium', 'low'] as Band[]).map((b) => (
                      <div class="legend-item" key={b}><i style={{ background: BAND_COLOR[b] }} /><span>{t(bandKey(b))}</span><b>{fmtNum(lang, counts[b])}</b></div>
                    ))}
                  </div>
                </div>
                <div style={{ display: 'grid', gap: 10 }}>
                  <Button variant="primary" icon="download" block onClick={exportResults}>{t('download')}</Button>
                  {saveState === 'saving' && <div class="save-status"><span class="spinner" />{t('saving_hist')}</div>}
                  {saveState === 'saved' && (
                    <div class="save-status ok">
                      <Icon name="check" size={18} />
                      <span>{fill(t('saved_hist'), { n: fmtNum(lang, savedCount) })}</span>
                      <Button size="sm" variant="ghost" iconRight="arrowRight" onClick={() => navigate('/app/history')}>{t('view_history')}</Button>
                    </div>
                  )}
                  {saveState === 'error' && (
                    <div class="save-status err">
                      <Icon name="alert" size={18} />
                      <span>{t('not_saved')}</span>
                      <Button size="sm" icon="refresh" disabled={!online} onClick={() => saveAll()}>{t('try_again')}</Button>
                    </div>
                  )}
                </div>
              </div>
            )}
            {bad.length > 0 && (
              <div class="warn" style={{ marginTop: 14 }}>
                <Icon name="alert" size={18} />
                <div>{bad.slice(0, 5).map((b) => <div key={b.row}>{b.row > 1 ? `Row ${b.row - 1}: ` : ''}{b.field} — {reasonMsg(b.reason)}</div>)}{bad.length > 5 && <div>…</div>}</div>
              </div>
            )}
          </Card>

          {!expert && !busy && scored.length > 0 && (
            <div class="seg-cards">
              {(['high', 'medium', 'low'] as Band[]).map((b) => (
                <div class={`seg-card glass ${b}`} key={b}>
                  <div class="seg-card-top"><span class="seg-name">{t(`band_${b}` as Key)}</span></div>
                  <strong class="seg-count">{fmtNum(lang, counts[b])}</strong>
                  <p class="seg-act">{t(`act_${b}` as Key)}</p>
                  <Button size="sm" icon="download" disabled={!counts[b]} onClick={() => exportGroup(b)}>{t('download_list')}</Button>
                </div>
              ))}
            </div>
          )}

          {!expert && scored.length > 0 && !showRows && (
            <button class="more-toggle" style={{ justifySelf: 'center' }} onClick={() => setShowRows(true)}>{t('all_rows')} <Icon name="chevronDown" size={16} /></button>
          )}

          {scored.length > 0 && (expert || showRows) && (
            <Card>
              <CardHead icon="layers" title={t('preview')} action={
                <div class="chips">
                  {(['all', 'high', 'medium', 'low'] as const).map((b) => (
                    <Chip key={b} active={filter === b} onClick={() => setFilter(b)}>{b === 'all' ? t('all') : t(`band_${b}` as Key)}</Chip>
                  ))}
                </div>
              } />
              <div class="table-wrap">
                <table>
                  <thead>
                    {expert
                      ? <tr><th>#</th><th>Label</th><th class="r">{t('probability')}</th><th>{t('result')}</th><th>{t('reason')}</th><th class="r">PageValues</th><th class="r">ExitRates</th><th>Month</th></tr>
                      : <tr><th>#</th><th>{t('col_visitor')}</th><th class="r">{t('col_chance')}</th><th>{t('col_group')}</th><th>{t('col_why')}</th></tr>}
                  </thead>
                  <tbody>
                    {shown.slice(0, 300).map((s) => (
                      <tr key={s.row}>
                        <td class="faint">{s.row - 1}</td>
                        <td>{s.label}</td>
                        <td class="r"><b>{fmtPct(lang, s.res.probability, 1)}</b></td>
                        <td><BandBadge band={s.res.band} /></td>
                        <td class="muted">{explain(s.res.drivers)}</td>
                        {expert && <td class="r mono">{s.input.PageValues}</td>}
                        {expert && <td class="r mono">{s.input.ExitRates}</td>}
                        {expert && <td>{s.input.Month}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
