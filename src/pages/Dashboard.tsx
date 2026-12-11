import { Fragment } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { useStore, type PredictionRecord } from '../lib/store.tsx';
import { navigate } from '../lib/router.tsx';
import { Icon } from '../components/Icon.tsx';
import { Bars, Button, Card, CardHead, Donut, Empty, Pie, Ring, Segmented, BAND_COLOR, Skeleton } from '../components/ui.tsx';
import { BandBadge } from '../components/PredictionView.tsx';
import { fmtDate, fmtNum, fmtPct, fmtRelative } from '../lib/format.ts';
import { bandKey, FEATURE_LABEL, CAUSE_LABEL, fill, type Key } from '../lib/i18n.ts';
import { download, toCsv } from '../lib/csv.ts';
import { BatchRow, BatchSheet, DetailSheet } from './History.tsx';
import { groupHistory, type BatchGroup } from '../lib/groups.ts';
import type { Band, Feature } from '../engine/engine.ts';

type View = 'activity' | 'intent' | 'drivers';

function ExpertDashboard() {
  const { t, lang, user, history, historyLoaded } = useStore();
  const [open, setOpen] = useState<PredictionRecord | null>(null);
  const [openBatch, setOpenBatch] = useState<BatchGroup | null>(null);
  const [view, setView] = useState<View>(() => (sessionStorage.getItem('si:dash-view') as View) || 'intent');
  const pick = (v: View) => { setView(v); sessionStorage.setItem('si:dash-view', v); };

  const s = useMemo(() => {
    const days = 14;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const startMs = start.getTime() - (days - 1) * 864e5;
    const daily = Array.from({ length: days }, (_, i) => ({ day: startMs + i * 864e5, n: 0 }));
    const bands: Record<Band, number> = { high: 0, medium: 0, low: 0 };
    const drivers: Partial<Record<Feature, number>> = {};
    let sum = 0;
    for (const r of history) {
      bands[r.band]++;
      sum += r.probability;
      r.drivers.forEach((d) => (drivers[d.feature] = (drivers[d.feature] ?? 0) + 1));
      const i = Math.floor((r.createdAt - startMs) / 864e5);
      if (i >= 0 && i < days) daily[i].n++;
    }
    const n = history.length;
    return {
      n, avg: n ? sum / n : 0, likely: history.filter((r) => r.willBuy).length, bands, daily,
      drivers: (Object.entries(drivers) as [Feature, number][]).sort((a, b) => b[1] - a[1]).slice(0, 5),
    };
  }, [history]);
  // top-5 recent list, grouped: computed once per history change, not on every render
  const recent = useMemo(() => groupHistory(history).slice(0, 5), [history]);

  const h = new Date().getHours();
  const greet = h < 12 ? t('greet_morning') : h < 17 ? t('greet_afternoon') : t('greet_evening');
  const loading = !historyLoaded && !history.length;
  const BANDS: Band[] = ['high', 'medium', 'low'];

  return (
    <div class="page">
      <div class="page-head rise">
        <div>
          <h1>{greet}, {user!.name.split(' ')[0]}</h1>
          <p>{fmtDate(lang, Date.now(), { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
        <div class="actions">
          <button class="icon-btn" aria-label={t('quick_batch')} title={t('quick_batch')} onClick={() => navigate('/app/batch')}><Icon name="layers" size={18} /></button>
          <Button variant="primary" icon="spark" onClick={() => navigate('/app/predict')}>{t('newPrediction')}</Button>
        </div>
      </div>

      {/* the three numbers that matter */}
      <div class="kpis three">
        {[
          { label: t('kpi_total'), value: fmtNum(lang, s.n) },
          { label: t('kpi_avg'), value: fmtPct(lang, s.avg) },
          { label: t('kpi_likely'), value: s.n ? fmtPct(lang, s.likely / s.n) : '—' },
        ].map((k, i) => (
          <div class="kpi glass rise" style={{ '--i': i } as any} key={k.label}>
            <div class="kpi-top">{k.label}</div>
            {loading ? <Skeleton h={28} w="60%" /> : <strong>{k.value}</strong>}
          </div>
        ))}
      </div>

      {s.n === 0 && !loading ? (
        <Card>
          <Empty icon="spark" title={t('noData')} sub={t('noData_sub')}
            action={<Button variant="primary" icon="spark" onClick={() => navigate('/app/predict')}>{t('newPrediction')}</Button>} />
        </Card>
      ) : (
        <div class="cols-2 even">
          {/* one view at a time */}
          <Card class="rise" style={{ '--i': 2 } as any}>
            <div class="view-switch">
              <h3 style={{ fontSize: 15 }}>{t('overview')}</h3>
              <Segmented value={view} onChange={pick} label={t('overview')}
                options={[{ value: 'intent', label: t('tab_intent') }, { value: 'activity', label: t('tab_activity') }, { value: 'drivers', label: t('tab_drivers') }]} />
            </div>

            {view === 'intent' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 24, flexWrap: 'wrap' }}>
                <Donut parts={BANDS.map((b) => ({ value: s.bands[b], color: BAND_COLOR[b] }))}
                  center={<><strong>{fmtNum(lang, s.n)}</strong><span>{t('kpi_total')}</span></>} />
                <div class="legend">
                  {BANDS.map((b) => (
                    <div class="legend-item" key={b}>
                      <i style={{ background: BAND_COLOR[b] }} />
                      <span>{t(bandKey(b))}</span>
                      <b>{fmtNum(lang, s.bands[b])}</b>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {view === 'activity' && (
              <>
                <p class="faint" style={{ fontSize: 13, marginBottom: 10 }}>{t('last14')}</p>
                <Bars values={s.daily.map((d) => d.n)} labels={s.daily.map((d, i) => (i % 3 === 0 || i === 13 ? fmtDate(lang, d.day, { day: 'numeric' }) : ''))} fmt={(v) => fmtNum(lang, v)} />
              </>
            )}

            {view === 'drivers' && (
              s.drivers.length ? (
                <div class="hbar">
                  {s.drivers.map(([f, c]) => (
                    <div class="hbar-row" key={f}>
                      <div class="hbar-top"><span>{FEATURE_LABEL[lang][f]}</span><b>{fmtNum(lang, c)}</b></div>
                      <div class="hbar-track"><div class="hbar-fill" style={{ width: `${(c / s.drivers[0][1]) * 100}%` }} /></div>
                    </div>
                  ))}
                </div>
              ) : <p class="faint">{t('noData_sub')}</p>
            )}
          </Card>

          <Card class="rise" style={{ '--i': 3 } as any}>
            <CardHead title={t('recent')}
              action={history.length > 5 && <Button size="sm" variant="ghost" iconRight="chevronRight" onClick={() => navigate('/app/history')}>{t('viewAll')}</Button>} />
            {loading ? (
              <div style={{ display: 'grid', gap: 14 }}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} h={44} />)}</div>
            ) : (
              <div class="list">
                {recent.map((e) => e.kind === 'batch' ? <BatchRow key={e.id} g={e} onClick={() => setOpenBatch(e)} /> : ((r: PredictionRecord) => (
                  <button class="row" key={r.id} onClick={() => setOpen(r)}>
                    <Ring value={r.probability} band={r.band} size={38} />
                    <div class="row-main">
                      <strong>{r.label || t('unlabeled')}</strong>
                      <span>{fmtRelative(lang, r.createdAt)}</span>
                    </div>
                    <div class="row-end">
                      <strong>{fmtPct(lang, r.probability)}</strong>
                      {r.pending ? <span class="badge badge-pending">{t('pending_sync')}</span> : <BandBadge band={r.band} />}
                    </div>
                  </button>
                ))(e.rec))}
              </div>
            )}
          </Card>
        </div>
      )}
      <BatchSheet g={openBatch} onClose={() => setOpenBatch(null)} onOpenVisitor={(r) => { setOpenBatch(null); setOpen(r); }} />
      <DetailSheet rec={open} onClose={() => setOpen(null)} />
    </div>
  );
}


// ====================================================================== business view
const SEG_ICON = { high: 'cart', medium: 'gift', low: 'bell' } as const;
// categorical colours from the Vantage palette (lime first = the biggest cause)
const CAUSE_COLORS = ['var(--signal)', 'var(--point-mid)', 'var(--color-ink-2)', 'var(--point-lo)', 'var(--color-rule-2)'];

function BusinessDashboard() {
  const { t, lang, user, history, historyLoaded, explain } = useStore();
  const [open, setOpen] = useState<PredictionRecord | null>(null);
  const [openBatch, setOpenBatch] = useState<BatchGroup | null>(null);
  const BANDS: Band[] = ['high', 'medium', 'low'];

  const s = useMemo(() => {
    const now = Date.now();
    const bands: Record<Band, PredictionRecord[]> = { high: [], medium: [], low: [] };
    const week = { now: { high: 0, medium: 0, low: 0 } as Record<Band, number>, prev: { high: 0, medium: 0, low: 0 } as Record<Band, number> };
    // count every SHAP driver by cause: toward buying (ready + undecided) and away (just browsing)
    const buy = new Map<Feature, number>();
    const leave = new Map<Feature, number>();
    const buyVisitors = new Set<string>(), leaveVisitors = new Set<string>();
    for (const r of history) {
      bands[r.band].push(r);
      const age = now - r.createdAt;
      if (age < 7 * 864e5) week.now[r.band]++;
      else if (age < 14 * 864e5) week.prev[r.band]++;
      for (const d of r.drivers) {
        const target = r.band !== 'low' && d.shap > 0 ? buy : r.band === 'low' && d.shap < 0 ? leave : null;
        if (!target) continue;
        target.set(d.feature, (target.get(d.feature) ?? 0) + 1);
        (target === buy ? buyVisitors : leaveVisitors).add(r.id);
      }
    }
    // top 4 causes + "other", as shares
    const slices = (m: Map<Feature, number>) => {
      const all = [...m.entries()].sort((a, b) => b[1] - a[1]);
      const total = all.reduce((x, [, n]) => x + n, 0);
      const top = all.slice(0, 4).map(([f, n]) => ({ key: f as Feature | 'other', n }));
      const rest = all.slice(4).reduce((x, [, n]) => x + n, 0);
      if (rest) top.push({ key: 'other', n: rest });
      return { total, items: top };
    };
    return { bands, week, buy: { ...slices(buy), visitors: buyVisitors.size }, leave: { ...slices(leave), visitors: leaveVisitors.size }, n: history.length };
  }, [history]);
  // top-5 recent list, grouped: computed once per history change, not on every render
  const recent = useMemo(() => groupHistory(history).slice(0, 5), [history]);

  const loading = !historyLoaded && !history.length;
  const h = new Date().getHours();
  const greet = h < 12 ? t('greet_morning') : h < 17 ? t('greet_afternoon') : t('greet_evening');

  const downloadGroup = (b: Band) => {
    const rows = s.bands[b].map((r) => [
      r.label ?? '', new Date(r.createdAt).toLocaleString(), Math.round(r.probability * 100) + '%',
      t(`band_${b}` as Key), explain(r.drivers), t(`act_${b}` as Key),
    ]);
    download(`shopintent-${b}-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(['visitor', 'date', 'chance', 'group', 'why', 'what to do'], rows));
  };

  const trend = (b: Band) => {
    const a = s.week.now[b], p = s.week.prev[b];
    if (!a && !p) return null;
    if (!p) return { cls: 'up', text: t('trend_new') };
    const diff = a - p;
    if (!diff) return { cls: '', text: t('trend_same') };
    return { cls: diff > 0 ? 'up' : 'down', text: `${diff > 0 ? '▲' : '▼'} ${fmtNum(lang, Math.abs(diff))}` };
  };

  return (
    <div class="page">
      <div class="page-head rise">
        <div>
          <h1>{greet}, {user!.name.split(' ')[0]}</h1>
          <p>{fmtNum(lang, s.n)} {t('checked').toLowerCase()}</p>
        </div>
        <div class="actions">
          <button class="icon-btn" aria-label={t('quick_batch')} title={t('quick_batch')} onClick={() => navigate('/app/batch')}><Icon name="layers" size={18} /></button>
          <Button variant="primary" icon="spark" onClick={() => navigate('/app/predict')}>{t('newPrediction')}</Button>
        </div>
      </div>

      {s.n === 0 && !loading ? (
        <Card>
          <Empty icon="spark" title={t('noData')} sub={t('noData_sub')}
            action={<Button variant="primary" icon="spark" onClick={() => navigate('/app/predict')}>{t('newPrediction')}</Button>} />
        </Card>
      ) : (
        <>
          <div>
            <h2 class="block-title">{t('todo_title')}</h2>
            <p class="block-sub">{t('todo_sub')}</p>
          </div>
          <div class="seg-cards">
            {BANDS.map((b, i) => {
              const n = s.bands[b].length;
              return (
                <div class={`seg-card glass rise ${b}`} style={{ '--i': i } as any} key={b}>
                  <div class="seg-card-top">
                    <span class="seg-ico"><Icon name={SEG_ICON[b]} size={18} /></span>
                    <span class="seg-name">{t(`band_${b}` as Key)}</span>
                    {b === 'medium' && n > 0 && <span class="badge badge-high seg-flag">{t('opportunity')}</span>}
                  </div>
                  {loading ? <Skeleton h={34} w="40%" /> : <strong class="seg-count">{fmtNum(lang, n)}</strong>}
                  <div class="seg-share">
                    <div class="hbar-track"><div class="hbar-fill" style={{ width: `${s.n ? (n / s.n) * 100 : 0}%`, background: BAND_COLOR[b] }} /></div>
                    <span>{s.n ? fmtPct(lang, n / s.n) : '—'} {fill(t('of_visitors'), { n: fmtNum(lang, s.n) })}</span>
                  </div>
                  <p class="seg-act">{t(`act_${b}` as Key)}</p>
                  <Button size="sm" icon="download" disabled={!n} onClick={() => downloadGroup(b)}>{t('download_list')}</Button>
                </div>
              );
            })}
          </div>

          <div class="cols-2 even">
            <Card>
              <CardHead title={t('trend_title')} />
              {BANDS.every((b) => !s.week.now[b] && !s.week.prev[b]) ? <p class="faint">{t('no_week')}</p> : (
                <div class="trend-table">
                  <span class="th" />
                  <span class="th tnum">{t('this_week')}</span>
                  <span class="th tnum">{t('last_week')}</span>
                  <span class="th tnum">{t('change_col')}</span>
                  {BANDS.map((b) => {
                    const now = s.week.now[b], prev = s.week.prev[b], diff = now - prev;
                    const cls = !prev && now ? 'up' : diff > 0 ? 'up' : diff < 0 ? 'down' : '';
                    const txt = !now && !prev ? '—' : !prev ? t('new_label') : diff === 0 ? '0' : `${diff > 0 ? '▲' : '▼'} ${fmtNum(lang, Math.abs(diff))}`;
                    return (
                      <Fragment key={b}>
                        <span class="name"><i style={{ background: BAND_COLOR[b] }} />{t(`band_${b}` as Key)}</span>
                        <span class="tnum now">{fmtNum(lang, now)}</span>
                        <span class="tnum prev">{fmtNum(lang, prev)}</span>
                        <span class={`tnum chg ${cls}`}>{txt}</span>
                      </Fragment>
                    );
                  })}
                </div>
              )}
            </Card>

          <Card>
            <CardHead title={t('recent')}
              action={history.length > 5 && <Button size="sm" variant="ghost" iconRight="chevronRight" onClick={() => navigate('/app/history')}>{t('viewAll')}</Button>} />
            <div class="list">
              {recent.map((e) => e.kind === 'batch' ? <BatchRow key={e.id} g={e} onClick={() => setOpenBatch(e)} /> : ((r: PredictionRecord) => (
                <button class="row" key={r.id} onClick={() => setOpen(r)}>
                  <Ring value={r.probability} band={r.band} size={38} />
                  <div class="row-main">
                    <strong>{r.label || t('unlabeled')}</strong>
                    <span>{t(`act_${r.band}` as Key)}</span>
                  </div>
                  <div class="row-end">
                    {r.pending ? <span class="badge badge-pending">{t('pending_sync')}</span> : <BandBadge band={r.band} />}
                  </div>
                </button>
              ))(e.rec))}
            </div>
          </Card>
          </div>
          <button class="more-toggle insights-link" onClick={() => navigate('/app/insights')}>{t('see_patterns')} <Icon name="arrowRight" size={15} /></button>
        </>
      )}
      <BatchSheet g={openBatch} onClose={() => setOpenBatch(null)} onOpenVisitor={(r) => { setOpenBatch(null); setOpen(r); }} />
      <DetailSheet rec={open} onClose={() => setOpen(null)} />
    </div>
  );
}

export default function Dashboard() {
  const { expert } = useStore();
  return expert ? <ExpertDashboard /> : <BusinessDashboard />;
}
