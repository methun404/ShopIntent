import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Band, Driver, Feature, Model, VisitorInput } from '../engine/engine.ts';
import { loadModel, modelIfReady } from '../lib/model.ts';
import { useStore } from '../lib/store.tsx';
import { bandKey, FEATURE_LABEL, featureLabels, monthName, reasonText, recKey, type Key, type Lang } from '../lib/i18n.ts';
import { fmtDuration, fmtFixed, fmtNum, fmtPct } from '../lib/format.ts';
import { BAND_COLOR, Gauge, ShapBars } from './ui.tsx';
import { Icon, type IconName } from './Icon.tsx';

export function useModel(): Model | null {
  const [m, setM] = useState<Model | null>(modelIfReady());
  useEffect(() => {
    if (!m) loadModel().then(setM).catch(() => {});
  }, []);
  return m;
}

export function BandBadge({ band }: { band: Band }) {
  const { t } = useStore();
  return <span class={`badge badge-${band}`}><span class="badge-dot" />{t(bandKey(band))}</span>;
}

export function ResultHero({ probability, band, willBuy, drivers, compact, children }: { probability: number; band: Band; willBuy: boolean; drivers: Driver[]; compact?: boolean; children?: ComponentChildren }) {
  const { t, lang, expert, explain } = useStore();
  return (
    <div class="result-hero glass card" style={{ '--gc': BAND_COLOR[band] } as any}>
      <div class="result-glow" />
      <Gauge value={probability} band={band} size={compact ? 180 : 230} label={fmtPct(lang, probability)} sub={expert ? t('probability') : t('chance')} />
      <div class="verdict">
        <h2>{willBuy ? t('likely') : t('unlikely')}</h2>
        <BandBadge band={band} />
      </div>
      <p class="reason">
        {expert && <span class="faint">{t('reason')}: </span>}
        {expert ? <b>{explain(drivers)}</b> : explain(drivers)}
      </p>
      {children && <div class="result-meta">{children}</div>}
    </div>
  );
}

/** Recommendation as one compact row (used inside the result card). */
export function RecInline({ band }: { band: Band }) {
  const { t } = useStore();
  return (
    <div class={`result-rec ${band}`}>
      <div class={`rec-ico ${band === 'high' ? 'is-high' : ''}`}><Icon name={REC_ICON[band]} size={18} /></div>
      <div>
        <strong>{t(`rec_${band}_t` as Key)}</strong>
        <p>{t(recKey(band))}</p>
      </div>
    </div>
  );
}

const REC_ICON: Record<Band, IconName> = { high: 'cart', medium: 'gift', low: 'bell' };

export function RecCard({ band }: { band: Band }) {
  const { t } = useStore();
  return (
    <div class={`rec-card glass ${band}`}>
      <div class="rec-ico"><Icon name={REC_ICON[band]} size={22} /></div>
      <div>
        <small>{t('recommendation')}</small>
        <strong>{t(`rec_${band}_t` as Key)}</strong>
        <p>{t(recKey(band))}</p>
      </div>
    </div>
  );
}

export function inputDetail(lang: Lang, f: Feature, x: VisitorInput, t: (k: Key) => string): string {
  switch (f) {
    case 'Month': return monthName(lang, x.Month);
    case 'VisitorType': return t(`vt_${x.VisitorType}` as Key);
    case 'Weekend': return x.Weekend ? t('weekend') : t('weekday');
    case 'ProductRelated_Duration': return fmtDuration(lang, x.ProductRelated_Duration);
    case 'BounceRates': case 'ExitRates': return fmtFixed(lang, x[f], 3);
    case 'SpecialDay': return fmtFixed(lang, x.SpecialDay, 1);
    default: return fmtNum(lang, x[f] as number, 2);
  }
}

export function ShapPanel({ shap, input }: { shap: Record<Feature, number>; input: VisitorInput }) {
  const { t, lang, expert } = useStore();
  const items = (Object.keys(shap) as Feature[]).map((f) => ({ key: f, value: shap[f], detail: inputDetail(lang, f, input, t) }));
  return (
    <ShapBars
      items={items}
      labels={featureLabels(lang, expert)}
      upLabel={t('pushes_up') + ' →'}
      downLabel={'← ' + t('pushes_down')}
      fmt={(v) => (v >= 0 ? '+' : '−') + fmtFixed(lang, Math.abs(v), 2)}
    />
  );
}
