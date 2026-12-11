import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { normTag } from '../lib/groups.ts';
import { useStore } from '../lib/store.tsx';
import { navigate } from '../lib/router.tsx';
import { Icon } from '../components/Icon.tsx';
import { Button, Card, Chip, LineChart, RangeField, Segmented, Sheet, Skeleton, Ring, BAND_COLOR } from '../components/ui.tsx';
import { RecInline, ResultHero, ShapPanel, useModel } from '../components/PredictionView.tsx';
import { FEATURES, MONTHS, predict, sweep, type Month, type VisitorInput, LIMITS } from '../engine/engine.ts';
import { FEATURE_SOURCE, featureHelp, featureLabels, fill, monthShort, type Key } from '../lib/i18n.ts';
import { fmtDuration, fmtNum, fmtPct } from '../lib/format.ts';
import { haptic } from '../lib/haptics.ts';
import { ApiError } from '../lib/api.ts';

const PRESETS: Record<string, VisitorInput> = {
  preset_engaged: { ProductRelated: 25, ProductRelated_Duration: 900, BounceRates: 0.01, ExitRates: 0.02, PageValues: 15, Month: 'Nov', VisitorType: 'Returning', Weekend: false, SpecialDay: 0 },
  preset_high: { ProductRelated: 40, ProductRelated_Duration: 1800, BounceRates: 0, ExitRates: 0.01, PageValues: 60, Month: 'Nov', VisitorType: 'Returning', Weekend: false, SpecialDay: 0 },
  preset_bounce: { ProductRelated: 3, ProductRelated_Duration: 40, BounceRates: 0.15, ExitRates: 0.18, PageValues: 0, Month: 'Feb', VisitorType: 'New', Weekend: true, SpecialDay: 0.6 },
};
const DEFAULT = PRESETS.preset_engaged;
const UNSEEN: Month[] = ['Jan', 'Apr'];

type SweepKey = keyof typeof LIMITS;
const SLIDER: Record<SweepKey, { max: number; step: number }> = {
  ProductRelated: { max: 300, step: 1 },
  ProductRelated_Duration: { max: 7200, step: 10 },
  BounceRates: { max: 0.2, step: 0.001 },
  ExitRates: { max: 0.2, step: 0.001 },
  PageValues: { max: 200, step: 0.5 },
  SpecialDay: { max: 1, step: 0.2 },
};

function randomInput(): VisitorInput {
  const r = Math.random;
  const months = MONTHS.filter((m) => !UNSEEN.includes(m));
  return {
    ProductRelated: Math.round(r() ** 2 * 120),
    ProductRelated_Duration: Math.round(r() ** 2 * 4000),
    BounceRates: +(r() < 0.5 ? 0 : r() * 0.08).toFixed(3),
    ExitRates: +(0.005 + r() ** 2 * 0.15).toFixed(3),
    PageValues: r() < 0.55 ? 0 : +(r() ** 2 * 120).toFixed(1),
    Month: months[Math.floor(r() * months.length)],
    VisitorType: r() < 0.8 ? 'Returning' : r() < 0.9 ? 'New' : 'Other',
    Weekend: r() < 0.25,
    SpecialDay: r() < 0.85 ? 0 : Math.round(r() * 5) / 5,
  };
}

export default function Predict() {
  const { t, lang, savePrediction, toast, expert, history } = useStore();
  // visitor tag: required, and unique among saved single visitors (case and extra spaces ignored)
  const [tagTried, setTagTried] = useState(false);
  const [tagServerErr, setTagServerErr] = useState<string | null>(null);
  const [introDone, setIntroDone] = useState(() => localStorage.getItem('si:pred-intro') === '1');
  const [guide, setGuide] = useState(false);
  const model = useModel();
  const [x, setX] = useState<VisitorInput>(() => {
    try { return JSON.parse(sessionStorage.getItem('si:form') ?? '') as VisitorInput; } catch { return DEFAULT; }
  });
  const [preset, setPreset] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [wf, setWf] = useState<SweepKey>('PageValues');
  const [tab, setTab] = useState<'why' | 'whatif'>('why');
  const heroRef = useRef<HTMLDivElement>(null);
  const [heroVisible, setHeroVisible] = useState(true);

  useEffect(() => { sessionStorage.setItem('si:form', JSON.stringify(x)); setSavedId(null); }, [x]);
  useEffect(() => {
    if (!heroRef.current) return;
    const io = new IntersectionObserver(([e]) => setHeroVisible(e.isIntersecting), { threshold: 0.15 });
    io.observe(heroRef.current);
    return () => io.disconnect();
  }, [model]);

  const res = useMemo(() => (model ? predict(model, x) : null), [model, x]);
  const curve = useMemo(() => (model ? sweep(model, x, wf, 48, SLIDER[wf].max) : []), [model, x, wf]);

  const set = <K extends keyof VisitorInput>(k: K, v: VisitorInput[K]) => { setPreset(null); setX((p) => ({ ...p, [k]: v })); };

  const tagTaken = useMemo(() => {
    const k = normTag(label);
    return !!k && history.some((r) => !r.batchId && r.label && normTag(r.label) === k);
  }, [label, history]);
  const tagError = tagServerErr ?? (tagTaken ? fill(t('tag_taken'), { t: label.trim() }) : tagTried && !label.trim() ? t('tag_required') : null);

  const save = async () => {
    if (!res) return;
    setTagTried(true);
    if (!label.trim() || tagTaken) { haptic('warn'); document.getElementById('visitor-tag')?.focus(); return; }
    setSaving(true);
    try {
      const st = await savePrediction({
        label: label.trim().replace(/\s+/g, ' '), input: x, probability: res.probability, band: res.band,
        willBuy: res.willBuy, drivers: res.drivers, shap: res.shap,
      });
      haptic('success');
      toast(st === 'synced' ? t('saved') : t('savedOffline'), 'ok');
      setSavedId('1');
      setLabel('');
      setTagTried(false);
    } catch (e) {
      const code = (e as ApiError).code;
      if (code === 'label_taken') setTagServerErr(fill(t('tag_taken'), { t: label.trim() }));
      else if (code === 'label_required') setTagServerErr(t('tag_required'));
      else toast(t('err_generic'), 'err');
    } finally {
      setSaving(false);
    }
  };

  const L = featureLabels(lang, expert);
  const H = featureHelp(lang, expert);
  // how each number is shown in its box: rates as %, time in whole seconds, page value with 1 decimal
  const DISPLAY: Record<SweepKey, { scale?: number; decimals: number; unit?: string; integer?: boolean }> = {
    ProductRelated: { decimals: 0, integer: true },
    ProductRelated_Duration: { decimals: 0, unit: 's', integer: true },
    PageValues: { decimals: 1 },
    ExitRates: { scale: 100, decimals: 1, unit: '%' },
    BounceRates: { scale: 100, decimals: 1, unit: '%' },
    SpecialDay: { decimals: 1 },
  };
  const numMsgs = { only: t('num_only'), whole: t('num_whole'), empty: t('num_empty'), max: t('num_max'), fixed: t('num_fixed') };
  const range = (k: SweepKey, fmt?: (v: number) => string) => (
    <RangeField label={L[k]} help={H[k]} value={x[k]} min={0} max={Math.min(LIMITS[k][1], Math.max(SLIDER[k].max, x[k]))} step={SLIDER[k].step}
      limit={LIMITS[k][1]} integer={DISPLAY[k].integer} msgs={numMsgs}
      onChange={(v) => set(k, v)} format={fmt} unit={DISPLAY[k].unit} scale={DISPLAY[k].scale} decimals={DISPLAY[k].decimals} hintAlways={!expert} />
  );

  return (
    <div class="page-section">

      {!expert && !introDone && (
        <div class="how glass rise">
          <div class="how-head">
            <h3>{t('page_how')}</h3>
            <Button size="sm" onClick={() => { setIntroDone(true); localStorage.setItem('si:pred-intro', '1'); }}>{t('got_it')}</Button>
          </div>
          <ol class="how-steps">
            {([1, 2, 3] as const).map((n) => (
              <li key={n}><span class="how-n">{fmtNum(lang, n)}</span><div><strong>{t(`how_${n}_t` as Key)}</strong><p>{t(`how_${n}_d` as Key)}</p></div></li>
            ))}
          </ol>
        </div>
      )}

      <div class="examples-row">
        <span>{t('examples')}</span>
        {!expert && <Button size="sm" variant="ghost" icon="info" onClick={() => setGuide(true)}>{t('where_data')}</Button>}
      </div>
      <div class="chips scroll rise" style={{ '--i': 1 } as any} role="group" aria-label={t('presets')}>
        {Object.keys(PRESETS).map((k) => (
          <Chip key={k} active={preset === k} onClick={() => { setPreset(k); setX(PRESETS[k]); }}>{t(k as Key)}</Chip>
        ))}
        <Chip icon="dice" active={preset === 'random'} onClick={() => { setPreset('random'); setX(randomInput()); }}>{t('preset_random')}</Chip>
        <Chip icon="refresh" onClick={() => { setPreset(null); setX(DEFAULT); }}>{t('reset')}</Chip>
      </div>
      {!expert && preset && <p class="preset-desc">{t(`${preset === 'random' ? 'preset_random' : preset}_d` as Key)}</p>}

      <div class="predict-grid">
        <Card class="rise" style={{ padding: 0, '--i': 2 } as any}>
          <div class="form-group">
            <div class="group-title"><Icon name="eye" size={15} /> {expert ? t('grp_engagement') : t('grp_q_engagement')}</div>
            {range('ProductRelated')}
            {range('ProductRelated_Duration', (v) => fmtDuration(lang, Math.round(v)))}
          </div>
          <div class="form-group" style={{ borderTop: '1px solid var(--line)' }}>
            <div class="group-title"><Icon name="up" size={15} /> {expert ? t('grp_behaviour') : t('grp_q_behaviour')}</div>
            {range('PageValues')}
            {range('ExitRates')}
            {range('BounceRates')}
          </div>
          <div class="form-group" style={{ borderTop: '1px solid var(--line)', paddingBottom: 20 }}>
            <div class="group-title"><Icon name="calendar" size={15} /> {expert ? t('grp_context') : t('grp_q_context')}</div>
            <div class="field">
              <div class="field-top"><label>{L.Month}</label></div>
              <div class="months" role="radiogroup" aria-label={L.Month}>
                {MONTHS.map((m) => (
                  <button type="button" role="radio" aria-checked={x.Month === m} key={m}
                    class={`chip ${x.Month === m ? 'on' : ''} ${UNSEEN.includes(m) ? 'unseen' : ''}`}
                    onClick={() => { haptic('tap'); set('Month', m); }}>
                    {lang === 'bn' ? monthShort(lang, m).slice(0, 4) : m}
                  </button>
                ))}
              </div>
            </div>
            {!expert && <p class="field-hint-static">{H.Month}</p>}
            <div class="field">
              <div class="field-top"><label>{L.VisitorType}</label></div>
              <Segmented value={x.VisitorType} label={L.VisitorType} onChange={(v) => set('VisitorType', v)}
                options={[{ value: 'Returning', label: t('vt_Returning') }, { value: 'New', label: t('vt_New') }, { value: 'Other', label: t('vt_Other') }]} />
              {!expert && <p class="field-hint-static">{H.VisitorType}</p>}
            </div>
            <div class="field">
              <div class="field-top"><label>{L.Weekend}</label></div>
              <Segmented value={x.Weekend ? 'yes' : 'no'} label={L.Weekend} onChange={(v) => set('Weekend', v === 'yes')}
                options={[{ value: 'no', label: t('weekday') }, { value: 'yes', label: t('weekend') }]} />
              {!expert && <p class="field-hint-static">{H.Weekend}</p>}
            </div>
            {range('SpecialDay')}
          </div>
        </Card>

        <div class="result-col grid">
          {res ? (
            <>
              <div ref={heroRef} class="rise" style={{ '--i': 3 } as any}>
                <ResultHero probability={res.probability} band={res.band} willBuy={res.willBuy} drivers={res.drivers}>
                  <RecInline band={res.band} />
                  {res.warnings.includes('month_unseen') && (
                    <div class="warn"><Icon name="info" size={18} />{t('warn_month_unseen')}</div>
                  )}
                  <label class="tag-label" for="visitor-tag">{t('tag_label')} <span aria-hidden="true">*</span></label>
                  <div class={`save-row ${tagError ? 'has-err' : ''}`}>
                    <input id="visitor-tag" class="text-input glass-inset" placeholder={t('label_ph')} aria-label={t('tag_label')} value={label} maxLength={80}
                      required aria-invalid={!!tagError} aria-describedby="visitor-tag-msg"
                      onInput={(e) => { setLabel(e.currentTarget.value); setTagServerErr(null); }} onKeyDown={(e) => e.key === 'Enter' && save()} />
                    <Button variant="primary" icon={savedId ? 'check' : 'download'} loading={saving} onClick={save} disabled={!!savedId}>
                      {savedId ? t('saved') : t('save')}
                    </Button>
                  </div>
                  {tagError
                    ? <p class="tag-err" id="visitor-tag-msg" role="alert">{tagError}</p>
                    : !savedId && <p class="faint save-hint" id="visitor-tag-msg">{t('single_save_hint')}</p>}
                </ResultHero>
              </div>
              {expert && (
              <Card class="rise">
                <div class="view-switch">
                  <h3 style={{ fontSize: 15 }}>{t('details')}</h3>
                  <Segmented value={tab} onChange={setTab} label={t('details')}
                    options={[{ value: 'why', label: t('tab_why') }, { value: 'whatif', label: t('tab_whatif') }]} />
                </div>
                {tab === 'why' ? (
                  <>
                    <p class="faint" style={{ fontSize: 13, marginBottom: 12 }}>{t('shap_sub')}</p>
                    <ShapPanel shap={res.shap} input={x} />
                  </>
                ) : (
                  <>
                    <p class="faint" style={{ fontSize: 13, marginBottom: 12 }}>{t('whatif_sub')}</p>
                    <div class="chips scroll" style={{ marginBottom: 14 }}>
                      {(['PageValues', 'ExitRates', 'ProductRelated', 'ProductRelated_Duration', 'BounceRates', 'SpecialDay'] as SweepKey[]).map((k) => (
                        <Chip key={k} active={wf === k} onClick={() => setWf(k)}>{L[k]}</Chip>
                      ))}
                    </div>
                    <LineChart
                      series={[{ name: 'p', color: 'var(--signal)', area: true, points: curve.map((c) => ({ x: c.x, y: c.p })) }]}
                      marker={x[wf]} threshold={0.5} height={190}
                      yFmt={(v) => fmtPct(lang, v)}
                      xFmt={(v) => (wf === 'ProductRelated_Duration' ? fmtDuration(lang, v) : fmtNum(lang, v, wf.endsWith('Rates') ? 2 : 1))}
                    />
                    <div class="legend-inline" style={{ marginTop: 10 }}>
                      <span><i style={{ background: 'var(--signal)' }} />{t('probability')}</span>
                      <span><i style={{ background: 'var(--text)', opacity: 0.6 }} />{t('current')}: {fmtNum(lang, x[wf], 3)}</span>
                      <span><i style={{ background: 'rgba(var(--fg),.3)' }} />50%</span>
                    </div>
                  </>
                )}
              </Card>
              )}
            </>
          ) : (
            <Card><div style={{ display: 'grid', justifyItems: 'center', gap: 16, padding: 20 }}><Skeleton h={220} w={220} r={999} /><Skeleton h={22} w="60%" /><Skeleton h={16} w="80%" /></div></Card>
          )}
        </div>
      </div>

      <Sheet open={guide} onClose={() => setGuide(false)} title={t('where_data')}>
        <p class="muted" style={{ fontSize: 14, marginBottom: 14 }}>{t('data_sheet_sub')}</p>
        <div class="guide-list">
          {FEATURES.map((f) => (
            <div class="guide-item" key={f}>
              <strong>{L[f]}</strong>
              <p><span class="faint">{t('meaning')}: </span>{H[f]}</p>
              <p><span class="faint">{t('find_it')}: </span>{FEATURE_SOURCE[lang][f]}</p>
            </div>
          ))}
        </div>
      </Sheet>

      {res && (
        <button class={`mini-result glass ${heroVisible ? 'hide' : ''}`} onClick={() => heroRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>
          <Ring value={res.probability} band={res.band} size={46} />
          <div>
            <strong style={{ color: BAND_COLOR[res.band] }}>{fmtPct(lang, res.probability)}</strong>
            <span>{res.willBuy ? t('likely') : t('unlikely')}</span>
          </div>
          <Icon name="chevronDown" />
        </button>
      )}
    </div>
  );
}
