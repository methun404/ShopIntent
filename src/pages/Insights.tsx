import { Fragment } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { navigate } from '../lib/router.tsx';
import { MONTHS, type Band } from '../engine/engine.ts';
import { useStore } from '../lib/store.tsx';
import { loadInsights } from '../lib/model.ts';
import { Button, Card, CardHead, Empty, LineChart, Segmented, Skeleton } from '../components/ui.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmtDate, fmtFixed, fmtNum, fmtPct } from '../lib/format.ts';
import { useModel } from '../components/PredictionView.tsx';
import { WhyPies } from '../components/WhyPies.tsx';

/** "2026.12.1" → 1 Dec 2026 (model versions are year.month.build). */
const versionDate = (v: string) => { const [y, m] = v.split('.').map(Number); return new Date(y, (m || 1) - 1, 1).getTime(); };
import { FEATURE_LABEL, fill, monthName, type Key } from '../lib/i18n.ts';
import type { Feature } from '../engine/engine.ts';

const METRICS = ['ROC-AUC', 'PR-AUC', 'Accuracy', 'Precision', 'Recall', 'F1', 'Brier'] as const;
const KEY_METRICS = ['ROC-AUC', 'Accuracy', 'Precision', 'Recall'] as const;
type Tab = 'perf' | 'explain' | 'training' | 'data';

function TechInsights({ onSimple }: { onSimple?: () => void }) {
  const { t, lang } = useStore();
  const [d, setD] = useState<any>(null);
  const [tab, setTabState] = useState<Tab>(() => (sessionStorage.getItem('si:ins-tab') as Tab) || 'perf');
  const setTab = (v: Tab) => { setTabState(v); sessionStorage.setItem('si:ins-tab', v); };
  const [split, setSplit] = useState<'test' | 'validation'>('test');
  const [imp, setImp] = useState<'shap' | 'perm'>('shap');
  const [more, setMore] = useState(false);
  useEffect(() => { loadInsights().then(setD).catch(() => {}); }, []);

  const head = (
    <div class="page-head rise">
      <div>
        <h1>{t('insights_title')}</h1>
        <p>{t('insights_sub')}</p>
      </div>
      {onSimple && <div class="actions"><Button size="sm" icon="chevronLeft" onClick={onSimple}>{t('hide_tech')}</Button></div>}
    </div>
  );

  if (!d) {
    return (
      <div class="page">
        {head}
        <Card><Skeleton h={240} /></Card>
      </div>
    );
  }

  const test = d.test.find((r: any) => r.name === 'XGBoost (tuned)');
  const val = d.validation.find((r: any) => r.name === 'XGBoost (tuned)');
  const c = d.confusion;
  const impKey = imp === 'shap' ? 'SHAP (mean |value|)' : 'Permutation (ΔROC-AUC)';
  const impRows = [...d.importance].sort((a: any, b: any) => b[impKey] - a[impKey]);
  const impMax = impRows[0][impKey];
  const table = split === 'test' ? d.test : d.validation;
  const colors: Record<string, string> = { xgboost: 'var(--signal)', lightgbm: 'var(--point-mid)', random_forest: 'var(--point-lo)' };
  const names: Record<string, string> = { xgboost: 'XGBoost', lightgbm: 'LightGBM', random_forest: 'Random Forest' };
  const optSeries = Object.entries(d.optuna as Record<string, { trial: number; value: number }[]>).map(([k, pts]) => {
    let best = 0;
    return { name: k, color: colors[k], points: pts.map((p) => ({ x: p.trial, y: (best = Math.max(best, p.value)) })) };
  });
  const metric = (m: string) => (
    <div class="metric" key={m}>
      <span>{m}</span>
      <strong>{fmtFixed(lang, test[m], 3)}</strong>
      <em>{t('validation')} {fmtFixed(lang, val[m], 3)}</em>
    </div>
  );

  return (
    <div class="page">
      {head}

      <div class="page-tabs rise" style={{ '--i': 1 } as any}>
        <Segmented value={tab} onChange={setTab} label={t('insights_title')} options={[
          { value: 'perf', label: t('ins_perf') }, { value: 'explain', label: t('ins_explain') },
          { value: 'training', label: t('ins_training') }, { value: 'data', label: t('ins_data') },
        ]} />
      </div>

      {tab === 'perf' && (
        <div class="cols-2 even" key="perf">
          <Card class="rise">
            <CardHead title={t('test_metrics')} sub={`n = ${fmtNum(lang, d.dataset.test)} · ${t('threshold')} ${fmtFixed(lang, 0.5, 1)}`} />
            <div class="metrics" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
              {KEY_METRICS.map(metric)}
              {more && METRICS.filter((m) => !(KEY_METRICS as readonly string[]).includes(m)).map(metric)}
              {more && <div class="metric"><span>CV ROC-AUC</span><strong>{fmtFixed(lang, d.cvBest.XGBoost, 3)}</strong><em>5-fold · Optuna</em></div>}
            </div>
            <button class={`more-toggle ${more ? 'open' : ''}`} onClick={() => setMore(!more)} aria-expanded={more}>
              {more ? t('less_metrics') : t('more_metrics')} <Icon name="chevronDown" size={16} />
            </button>
          </Card>
          <Card class="rise">
            <CardHead title={t('confusion')} />
            <div class="cm">
              <span />
              <span class="cm-h">{t('pred_no')}</span>
              <span class="cm-h">{t('pred_yes')}</span>
              <span class="cm-h" style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}>{t('act_no')}</span>
              <div class="cm-cell good"><strong>{fmtNum(lang, c.tn)}</strong><span>TN · {fmtPct(lang, c.tn / (c.tn + c.fp))}</span></div>
              <div class="cm-cell bad"><strong>{fmtNum(lang, c.fp)}</strong><span>FP · {fmtPct(lang, c.fp / (c.tn + c.fp))}</span></div>
              <span class="cm-h" style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}>{t('act_yes')}</span>
              <div class="cm-cell bad"><strong>{fmtNum(lang, c.fn)}</strong><span>FN · {fmtPct(lang, c.fn / (c.fn + c.tp))}</span></div>
              <div class="cm-cell good"><strong>{fmtNum(lang, c.tp)}</strong><span>TP · {fmtPct(lang, c.tp / (c.fn + c.tp))}</span></div>
            </div>
          </Card>
        </div>
      )}

      {tab === 'explain' && (
        <div class="cols-2" key="explain">
          <Card class="rise">
            <div class="view-switch">
              <h3 style={{ fontSize: 15 }}>{t('importance')}</h3>
              <Segmented value={imp} onChange={setImp} options={[{ value: 'shap', label: t('shapImp') }, { value: 'perm', label: t('permImp') }]} />
            </div>
            <div class="hbar">
              {impRows.map((r: any) => (
                <div class="hbar-row" key={r.name + imp}>
                  <div class="hbar-top"><span>{FEATURE_LABEL[lang][r.name as Feature]}</span><b>{fmtFixed(lang, r[impKey], 3)}</b></div>
                  <div class="hbar-track"><div class={`hbar-fill ${imp === 'perm' ? 'alt' : ''}`} style={{ width: `${(r[impKey] / impMax) * 100}%` }} /></div>
                </div>
              ))}
            </div>
          </Card>
          <Card class="rise">
            <CardHead title={t('interactions')} sub="mean |SHAP interaction|" />
            <div class="hbar">
              {d.interactions.map((p: any) => (
                <div class="hbar-row" key={p.a + p.b}>
                  <div class="hbar-top"><span>{FEATURE_LABEL[lang][p.a as Feature]} × {FEATURE_LABEL[lang][p.b as Feature]}</span><b>{fmtFixed(lang, p.value, 3)}</b></div>
                  <div class="hbar-track"><div class="hbar-fill" style={{ width: `${(p.value / d.interactions[0].value) * 100}%` }} /></div>
                </div>
              ))}
            </div>
            <p class="faint" style={{ fontSize: 12.5, marginTop: 16 }}>Spearman ρ (SHAP vs permutation) = {fmtFixed(lang, d.spearman, 3)}</p>
          </Card>
        </div>
      )}

      {tab === 'training' && (
        <div class="grid" key="training">
          <Card class="rise">
            <div class="view-switch">
              <h3 style={{ fontSize: 15 }}>{t('comparison')}</h3>
              <Segmented value={split} onChange={setSplit} options={[{ value: 'test', label: t('test') }, { value: 'validation', label: t('validation') }]} />
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>{t('col_model')}</th>{METRICS.map((m) => <th class="r" key={m}>{m}</th>)}</tr></thead>
                <tbody>
                  {table.map((r: any) => (
                    <tr key={r.name} class={r.name === 'XGBoost (tuned)' ? 'best' : ''}>
                      <td>{r.name}{r.name === 'XGBoost (tuned)' && <span class="badge badge-high" style={{ marginLeft: 8 }}>{t('selected')}</span>}</td>
                      {METRICS.map((m) => <td class="r" key={m}>{fmtFixed(lang, r[m], 4)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <div class="cols-2">
            <Card>
              <CardHead title={t('tuning')} sub={t('tuning_sub')} />
              <LineChart series={optSeries} yMin={0.924} yMax={0.932} height={190} yFmt={(v) => fmtFixed(lang, v, 3)} xFmt={(v) => `#${Math.round(v)}`} />
              <div class="legend-inline" style={{ marginTop: 10 }}>
                {optSeries.map((s) => <span key={s.name}><i style={{ background: s.color }} />{names[s.name]}</span>)}
              </div>
            </Card>
            <Card>
              <CardHead title={t('hyper')} />
              <dl class="kv">
                {[['trees', 1240], ['max_depth', 3], ['learning_rate', 0.00859], ['subsample', 0.705], ['colsample_bytree', 0.896]].map(([k, v]) => (
                  <Fragment key={k as string}><dt>{k}</dt><dd>{v}</dd></Fragment>
                ))}
              </dl>
              <div class="section-label">{t('overfit')}</div>
              <dl class="kv">
                {d.overfit.map((r: any) => (
                  <Fragment key={r.split}><dt>{t((r.split === 'Train' ? 'train' : r.split === 'Validation' ? 'validation' : 'test') as Key)}</dt><dd>AUC {fmtFixed(lang, r['ROC-AUC'], 3)}</dd></Fragment>
                ))}
              </dl>
            </Card>
          </div>
        </div>
      )}

      {tab === 'data' && (
        <div class="cols-2 even" key="data">
          <Card class="rise">
            <CardHead title={t('dataset')} />
            <dl class="kv">
              <dt>{t('ds_sessions')}</dt><dd>{fmtNum(lang, d.dataset.rows)}</dd>
              <dt>{t('ds_dedup')}</dt><dd>{fmtNum(lang, d.dataset.rowsAfterDedup)}</dd>
              <dt>{t('ds_split')}</dt><dd>{fmtNum(lang, d.dataset.train)} / {fmtNum(lang, d.dataset.validation)} / {fmtNum(lang, d.dataset.test)}</dd>
              <dt>{t('ds_rate')}</dt><dd>{fmtPct(lang, d.dataset.purchaseRate, 1)}</dd>
              <dt>{t('ds_features')}</dt><dd>{fmtNum(lang, d.dataset.appFeatures)} / {fmtNum(lang, d.dataset.rawFeatures)}</dd>
            </dl>
          </Card>
          <Card class="rise">
            <CardHead title={t('limitations')} />
            <p class="muted" style={{ fontSize: 14.5 }}>{t('limitations_text')}</p>
            <p class="faint" style={{ fontSize: 12, marginTop: 16 }}>scikit-learn 1.6.1 · xgboost 3.4.1 · shap 0.54.1 · optuna 5.1.0</p>
          </Card>
        </div>
      )}
    </div>
  );
}

// ====================================================================== business view
// Everything here is computed from the shop's own checked visitors — no fixed model numbers.
type Rec = ReturnType<typeof useStore>['history'][number];
const avg = (xs: Rec[]) => (xs.length ? xs.reduce((s, r) => s + r.probability, 0) / xs.length : 0);
const MIN_GROUP = 3; // don't compare groups smaller than this
const MIN_RATIO = 1.25; // smaller gaps are not worth acting on

function Compare({ rows, lang }: { rows: { label: string; value: number; n: number; best?: boolean }[]; lang: 'en' | 'bn' }) {
  const max = Math.max(0.0001, ...rows.map((r) => r.value));
  return (
    <div class="cmp">
      {rows.map((r) => (
        <div class={`cmp-row ${r.best ? 'best' : ''}`} key={r.label}>
          <span class="cmp-label">{r.label}</span>
          <div class="hbar-track"><div class="hbar-fill" style={{ width: `${(r.value / max) * 100}%` }} /></div>
          <b>{fmtPct(lang, r.value)}</b>
        </div>
      ))}
    </div>
  );
}

function InsightCard({ icon, title, children, takeaway, action, i }: { icon: any; title: string; children: any; takeaway?: string; action?: string; i: number }) {
  return (
    <Card class="rise insight" style={{ '--i': i } as any}>
      <CardHead icon={icon} title={title} />
      {children}
      {takeaway && <p class="takeaway">{takeaway}</p>}
      {action && <p class="insight-action"><Icon name="arrowRight" size={15} />{action}</p>}
    </Card>
  );
}

function BusinessInsights() {
  const { t, lang, history, historyLoaded } = useStore();
  const model = useModel();
  const fmtX = (a: number, b: number) => (b >= 0.01 ? fmtFixed(lang, a / b, 1) + '×' : null);

  const s = useMemo(() => {
    const H = history;
    // group in place (not [...arr, r], which would copy the whole bucket on every row — O(n^2) on a big history)
    const by = <K extends string>(key: (r: Rec) => K) => {
      const m = new Map<K, Rec[]>();
      for (const r of H) { const k = key(r); let arr = m.get(k); if (!arr) { arr = []; m.set(k, arr); } arr.push(r); }
      return m;
    };
    // expected buyers = sum of probabilities (the model's probabilities are well calibrated)
    const expected = { high: 0, medium: 0, low: 0 } as Record<Band, number>;
    const counts = { high: 0, medium: 0, low: 0 } as Record<Band, number>;
    for (const r of H) { expected[r.band] += r.probability; counts[r.band]++; }
    const months = [...by((r) => r.input.Month).entries()].filter(([, v]) => v.length >= MIN_GROUP)
      .map(([m, v]) => ({ m, p: avg(v), n: v.length })).sort((a, b) => MONTHS.indexOf(a.m as any) - MONTHS.indexOf(b.m as any));
    const wk = by((r) => (r.input.Weekend ? 'we' : 'wd'));
    const vt = by((r) => r.input.VisitorType);
    const sp = by((r) => (r.input.PageValues > 0 ? 'yes' : 'no'));
    const marked = H.filter((r) => r.outcome === 0 || r.outcome === 1);
    const correct = marked.filter((r) => (r.willBuy ? 1 : 0) === r.outcome).length;
    const realBuyers = marked.filter((r) => r.outcome === 1);
    const caught = realBuyers.filter((r) => r.band !== 'low').length;
    return { n: H.length, expected, counts, months, wk, vt, sp, marked, correct, realBuyers, caught };
  }, [history]);

  const head = (
    <div class="page-head rise">
      <div>
        <h1>{t('biz_ins_title')}</h1>
        <p>{fill(t('biz_ins_sub'), { n: fmtNum(lang, s.n) })}</p>
      </div>
    </div>
  );
  if (!historyLoaded && !history.length) return <div class="page">{head}<Card><Skeleton h={200} /></Card></div>;
  if (s.n < 10) {
    return (
      <div class="page">{head}
        <Card><Empty icon="chart" title={t('ins_need_title')} sub={fill(t('ins_need_sub'), { n: fmtNum(lang, 10) })}
          action={<Button variant="primary" icon="spark" onClick={() => navigate('/app/predict')}>{t('newPrediction')}</Button>} /></Card>
      </div>
    );
  }

  const B: Band[] = ['high', 'medium', 'low'];
  const totalExp = B.reduce((a, b) => a + s.expected[b], 0);
  const topBand = B.reduce((a, b) => (s.expected[b] > s.expected[a] ? b : a), 'high' as Band);
  const cards: any[] = [];

  const missing: Key[] = [];
  // 1. why people buy / leave (moved here from the dashboard)
  cards.push(<WhyPies key="why" i={1} />);

  // 2. best month
  if (s.months.length < 2) missing.push('lock_month');
  else {
    const best = s.months.reduce((a, b) => (b.p > a.p ? b : a));
    const worst = s.months.reduce((a, b) => (b.p < a.p ? b : a));
    const x = fmtX(best.p, worst.p);
    const real = worst.p > 0 ? best.p / worst.p >= MIN_RATIO : best.p > 0;
    cards.push(
      <InsightCard key="month" i={2} icon="calendar" title={t('ins_month_title')}
        takeaway={!real ? t('ins_no_diff_month') : x ? fill(t('ins_month_take'), { a: monthName(lang, best.m), b: monthName(lang, worst.m), x })
          : fill(t('ins_far'), { a: monthName(lang, best.m), b: monthName(lang, worst.m), pa: fmtPct(lang, best.p), pb: fmtPct(lang, worst.p) })}
        action={real ? fill(t('ins_month_act'), { a: monthName(lang, best.m) }) : undefined}>
        <Compare lang={lang} rows={s.months.map((m) => ({ label: `${monthName(lang, m.m)} · ${fmtNum(lang, m.n)}`, value: m.p, n: m.n, best: m.m === best.m }))} />
      </InsightCard>,
    );
  }

  // 3–5. two-way comparisons
  const pair = (key: string, icon: any, map: Map<string, Rec[]>, a: string, b: string, la: string, lb: string, takeA: Key, takeB: Key, actA: Key, actB: Key, i: number) => {
    const A = map.get(a) ?? [], Bx = map.get(b) ?? [];
    if (A.length < MIN_GROUP || Bx.length < MIN_GROUP) { missing.push(`lock_${key}` as Key); return; }
    const pa = avg(A), pb = avg(Bx);
    const x = pa >= pb ? fmtX(pa, pb) : fmtX(pb, pa);
    const lo = Math.min(pa, pb), hi = Math.max(pa, pb);
    const real = lo > 0 ? hi / lo >= MIN_RATIO : hi > 0;
    cards.push(
      <InsightCard key={key} i={i} icon={icon} title={t(`ins_${key}_title` as Key)}
        takeaway={!real ? fill(t('ins_no_diff'), { a: la, b: lb }) : x ? fill(t(pa >= pb ? takeA : takeB), { x })
          : fill(t('ins_far'), { a: pa >= pb ? la : lb, b: pa >= pb ? lb : la, pa: fmtPct(lang, Math.max(pa, pb)), pb: fmtPct(lang, Math.min(pa, pb)) })}
        action={real ? t(pa >= pb ? actA : actB) : undefined}>
        <Compare lang={lang} rows={[
          { label: `${la} · ${fmtNum(lang, A.length)}`, value: pa, n: A.length, best: pa >= pb },
          { label: `${lb} · ${fmtNum(lang, Bx.length)}`, value: pb, n: Bx.length, best: pb > pa },
        ]} />
      </InsightCard>,
    );
  };
  pair('sales', 'target', s.sp, 'yes', 'no', t('ins_sales_yes'), t('ins_sales_no'), 'ins_sales_take', 'ins_sales_take_no', 'ins_sales_act', 'ins_sales_act', 3);
  pair('visitor', 'user', s.vt, 'Returning', 'New', t('vt_Returning'), t('vt_New'), 'ins_vt_take_ret', 'ins_vt_take_new', 'ins_vt_act_ret', 'ins_vt_act_new', 4);
  pair('day', 'clock', s.wk, 'wd', 'we', t('weekday'), t('weekend'), 'ins_day_take_wd', 'ins_day_take_we', 'ins_day_act_wd', 'ins_day_act_we', 5);

  // 6. accuracy on the shop's own visitors
  const acc = s.marked.length ? s.correct / s.marked.length : 0;
  cards.push(
    <InsightCard key="real" i={6} icon="check" title={t('ins_real_title')}
      takeaway={s.marked.length >= 5 ? fill(t('ins_real_take'), { c: fmtNum(lang, s.correct), n: fmtNum(lang, s.marked.length), p: fmtPct(lang, acc) }) : undefined}
      action={s.marked.length < 5 ? t('ins_real_how') : s.realBuyers.length ? fill(t('ins_real_caught'), { c: fmtNum(lang, s.caught), n: fmtNum(lang, s.realBuyers.length) }) : undefined}>
      {s.marked.length >= 5
        ? <Compare lang={lang} rows={[{ label: t('ins_real_right'), value: acc, n: s.correct, best: true }, { label: t('ins_real_wrong'), value: 1 - acc, n: s.marked.length - s.correct }]} />
        : <p class="muted" style={{ fontSize: 14 }}>{fill(t('ins_real_empty'), { n: fmtNum(lang, s.marked.length) })}</p>}
    </InsightCard>,
  );

  return (
    <div class="page">
      {head}
      <div class="insight-grid">{cards}</div>
      {missing.length > 0 && (
        <Card class="locked">
          <CardHead icon="lock" title={t('lock_title')} sub={t('lock_sub')} />
          <ul class="lock-list">
            {missing.map((k) => <li key={k}><Icon name="lock" size={14} />{t(k)}</li>)}
          </ul>
          <Button size="sm" icon="spark" onClick={() => navigate('/app/predict')}>{t('newPrediction')}</Button>
        </Card>
      )}
      {model && (
        <p class="faint" style={{ fontSize: 12.5, textAlign: 'center' }}>
          {fill(t('model_ver'), { v: model.meta.version, d: fmtDate(lang, versionDate(model.meta.version), { month: 'long', year: 'numeric' }) })} {t('know_3')}
        </p>
      )}
    </div>
  );
}

export default function Insights() {
  // business mode: only what a shop owner needs; the full technical report lives in Expert mode
  const { expert } = useStore();
  return expert ? <TechInsights /> : <BusinessInsights />;
}
