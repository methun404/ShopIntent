import { useStore } from '../lib/store.tsx';
import { navigate } from '../lib/router.tsx';
import { Icon, type IconName } from '../components/Icon.tsx';
import { haptic } from '../lib/haptics.ts';
import Predict from './Predict.tsx';
import Batch from './Batch.tsx';
import type { Key } from '../lib/i18n.ts';

export type CheckMode = 'one' | 'many';

const OPTIONS: { mode: CheckMode; icon: IconName; href: string }[] = [
  { mode: 'one', icon: 'user', href: '/app/predict' },
  { mode: 'many', icon: 'layers', href: '/app/batch' },
];

/** One feature, two ways in: a single visitor (form) or multiple visitors (CSV upload). */
export default function Analyze({ mode }: { mode: CheckMode }) {
  const { t } = useStore();
  return (
    <div class="page">
      <div class="page-head rise">
        <div>
          <h1>{t('analyze_title')}</h1>
          <p>{t('analyze_sub')}</p>
        </div>
      </div>

      <div class="mode-pick rise" role="radiogroup" aria-label={t('analyze_title')} style={{ '--i': 1 } as any}>
        {OPTIONS.map((o) => (
          <button
            type="button" role="radio" aria-checked={mode === o.mode} key={o.mode}
            class={`mode-card glass ${mode === o.mode ? 'on' : ''}`}
            onClick={() => { if (mode !== o.mode) { haptic('tap'); navigate(o.href, { replace: true }); } }}
          >
            <span class="mode-ico"><Icon name={o.icon} size={20} /></span>
            <span class="mode-text">
              <strong>{t(`mode_${o.mode}_t` as Key)}</strong>
              <span>{t(`mode_${o.mode}_d` as Key)}</span>
            </span>
            <span class="mode-radio" aria-hidden="true" />
          </button>
        ))}
      </div>

      {mode === 'one' ? <Predict /> : <Batch />}
    </div>
  );
}
