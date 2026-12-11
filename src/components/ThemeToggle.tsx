import { useStore } from '../lib/store.tsx';
import { Icon } from './Icon.tsx';
import { haptic } from '../lib/haptics.ts';

/** One-tap light/dark switch (the Account page also offers "System"). */
export function ThemeToggle() {
  const { isLight, setTheme, t } = useStore();
  return (
    <button
      type="button"
      class="icon-btn theme-toggle"
      aria-label={isLight ? t('theme_dark') : t('theme_light')}
      title={isLight ? t('theme_dark') : t('theme_light')}
      onClick={() => { haptic('tap'); setTheme(isLight ? 'dark' : 'light'); }}
    >
      <Icon name={isLight ? 'moon' : 'sun'} size={18} />
    </button>
  );
}
