import { useMemo } from 'preact/hooks';
import { useStore } from '../lib/store.tsx';
import { Card, CardHead, Pie } from './ui.tsx';
import { CAUSE_LABEL, fill } from '../lib/i18n.ts';
import { fmtNum, fmtPct } from '../lib/format.ts';
import type { Feature } from '../engine/engine.ts';

// categorical colours from the Vantage palette (lime first = the biggest cause)
const COLORS = ['var(--signal)', 'var(--point-mid)', 'var(--color-ink-2)', 'var(--point-lo)', 'var(--color-rule-2)'];

/** Why visitors buy or leave: SHAP drivers from the shop's own checked visitors, counted by cause. */
export function WhyPies({ i = 0 }: { i?: number }) {
  const { t, lang, history } = useStore();
  const g = useMemo(() => {
    const buy = new Map<Feature, number>(), leave = new Map<Feature, number>();
    const bv = new Set<string>(), lv = new Set<string>();
    for (const r of history) {
      for (const d of r.drivers) {
        const target = r.band !== 'low' && d.shap > 0 ? buy : r.band === 'low' && d.shap < 0 ? leave : null;
        if (!target) continue;
        target.set(d.feature, (target.get(d.feature) ?? 0) + 1);
        (target === buy ? bv : lv).add(r.id);
      }
    }
    const slices = (m: Map<Feature, number>, visitors: number) => {
      const all = [...m.entries()].sort((a, b) => b[1] - a[1]);
      const total = all.reduce((x, [, n]) => x + n, 0);
      const items = all.slice(0, 4).map(([f, n]) => ({ key: f as Feature | 'other', n }));
      const rest = all.slice(4).reduce((x, [, n]) => x + n, 0);
      if (rest) items.push({ key: 'other', n: rest });
      return { total, items, visitors };
    };
    return { buy: slices(buy, bv.size), leave: slices(leave, lv.size) };
  }, [history]);

  return (
    <Card class="rise insight why-card" style={{ '--i': i } as any}>
      <CardHead icon="brain" title={t('why_title')} />
      <div class="pies">
        {([['why_buy', g.buy], ['why_leave', g.leave]] as const).map(([k, s]) => (
          <div class="pie-block" key={k}>
            <div class="section-label" style={{ marginTop: 0 }}>{t(k)}</div>
            {s.total === 0 ? <p class="faint" style={{ fontSize: 13 }}>{t('noData_sub')}</p> : (
              <div class="pie-row">
                <Pie parts={s.items.map((it, j) => ({ value: it.n, color: COLORS[j] }))} />
                <div class="legend">
                  {s.items.map((it, j) => (
                    <div class="legend-item" key={it.key}>
                      <i style={{ background: COLORS[j] }} />
                      <span>{it.key === 'other' ? t('other') : CAUSE_LABEL[lang][it.key]}</span>
                      <b>{fmtPct(lang, it.n / s.total)}</b>
                    </div>
                  ))}
                  <p class="faint" style={{ fontSize: 12 }}>{fill(t('reasons_n'), { n: fmtNum(lang, s.total), v: fmtNum(lang, s.visitors) })}</p>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}
