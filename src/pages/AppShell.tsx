import { lazy, Suspense } from 'preact/compat';
import { useEffect } from 'preact/hooks';
import { useStore } from '../lib/store.tsx';
import { Link, navigate } from '../lib/router.tsx';
import { Icon, Logo, type IconName } from '../components/Icon.tsx';
import { Button, Skeleton } from '../components/ui.tsx';
import { loadModel } from '../lib/model.ts';
import { ThemeToggle } from '../components/ThemeToggle.tsx';
import type { Key } from '../lib/i18n.ts';

const Dashboard = lazy(() => import('./Dashboard.tsx'));
const Analyze = lazy(() => import('./Analyze.tsx'));
const History = lazy(() => import('./History.tsx'));
const Insights = lazy(() => import('./Insights.tsx'));
const Account = lazy(() => import('./Account.tsx'));

const TABS: { href: string; icon: IconName; label: Key }[] = [
  { href: '/app', icon: 'home', label: 'nav_home' },
  { href: '/app/history', icon: 'clock', label: 'nav_history' },
  { href: '/app/predict', icon: 'spark', label: 'nav_predict' },
  { href: '/app/insights', icon: 'chart', label: 'nav_insights' },
  { href: '/app/account', icon: 'user', label: 'nav_account' },
];
const SIDE: { href: string; icon: IconName; label: Key }[] = [
  { href: '/app', icon: 'home', label: 'nav_home' },
  { href: '/app/predict', icon: 'spark', label: 'nav_predict' },
  { href: '/app/history', icon: 'clock', label: 'nav_history' },
  { href: '/app/insights', icon: 'chart', label: 'nav_insights' },
];

export const initials = (name: string) => name.split(/\s+/).map((s) => s[0]).join('').slice(0, 2).toUpperCase() || 'U';

function PageSkeleton() {
  return (
    <div class="page">
      <div class="page-head"><div style={{ display: 'grid', gap: 10, width: '100%' }}><Skeleton h={34} w="40%" /><Skeleton h={16} w="60%" /></div></div>
      <div class="kpis">{[0, 1, 2, 3].map((i) => <div class="glass kpi" key={i}><Skeleton h={14} w="50%" /><Skeleton h={30} w="70%" /></div>)}</div>
      <div class="glass card"><Skeleton h={180} /></div>
    </div>
  );
}

export default function AppShell({ path }: { path: string }) {
  const { t, user, online, logout } = useStore();
  // warm the model in the background so Predict opens instantly (and is cached for offline)
  useEffect(() => { loadModel().catch(() => {}); }, []);

  const section = path.replace(/\/$/, '');
  const tabIdx = Math.max(0, TABS.findIndex((x) => x.href === section || (x.href === '/app/predict' && section === '/app/batch')));
  const page = (() => {
    switch (section) {
      case '/app': return <Dashboard />;
      case '/app/predict': return <Analyze mode="one" />;
      case '/app/history': return <History />;
      case '/app/batch': return <Analyze mode="many" />;
      case '/app/insights': return <Insights />;
      case '/app/account': return <Account />;
      default: return <Dashboard />;
    }
  })();

  return (
    <div class="shell">
      <aside class="sidebar glass">
        <Link href="/" class="side-brand"><Logo size={34} /><div>ShopIntent<small>Purchase-intent AI</small></div></Link>
        {SIDE.map((l) => (
          <Link key={l.href} href={l.href} class={`side-link ${section === l.href || (l.href === '/app/predict' && section === '/app/batch') ? 'on' : ''}`} aria-current={section === l.href ? 'page' : undefined}>
            <Icon name={l.icon} /> {t(l.label)}
          </Link>
        ))}
        <div class="side-sep" />
        <Link href="/app/account" class={`side-link ${section === '/app/account' ? 'on' : ''}`}><Icon name="user" /> {t('nav_account')}</Link>
        <div class="side-foot">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span class={`status-pill ${online ? '' : 'off'}`}>
              <span class="dot" /> {online ? t('onDevice') : t('offline')}
            </span>
            <ThemeToggle />
          </div>
          <div class="side-user">
            <span class="avatar">{initials(user!.name)}</span>
            <div><strong>{user!.name}</strong><span>{user!.email ?? 'Guest'}</span></div>
            <button class="icon-btn" aria-label={t('signOut')} onClick={async () => { await logout(); navigate('/'); }}><Icon name="logout" size={18} /></button>
          </div>
        </div>
      </aside>

      <main class="main">
        <div class="topbar">
          <Link href="/app" class="brand"><Logo size={30} /> ShopIntent</Link>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span class={`status-pill ${online ? '' : 'off'}`}><span class="dot" />{online ? 'AI' : t('offline').split(' ')[0]}</span>
            <ThemeToggle />
            <Link href="/app/account" class="avatar" aria-label={t('nav_account')}>{initials(user!.name)}</Link>
          </div>
        </div>
        {user!.guest && section === '/app' && (
          <div class="guest-banner glass" style={{ maxWidth: 1180, margin: '0 auto 16px' }}>
            <Icon name="info" size={18} />
            <p>{t('guest_banner')} <span>{t('guest_cta')}</span></p>
            <Button size="sm" variant="primary" onClick={async () => { await logout(); navigate('/signup'); }}>{t('signUp')}</Button>
          </div>
        )}
        <Suspense fallback={<PageSkeleton />}>{page}</Suspense>
      </main>

      <nav class="tabbar glass" style={{ '--i': tabIdx } as any} aria-label="Main">
        <span class="tab-pill" style={{ opacity: TABS[tabIdx].href === '/app/predict' ? 0 : 1 }} />
        {TABS.map((x, i) => (
          <Link key={x.href} href={x.href} class={`tab ${i === tabIdx ? 'on' : ''} ${x.href === '/app/predict' ? 'tab-predict' : ''}`}
            aria-current={i === tabIdx ? 'page' : undefined} aria-label={t(x.label)}>
            {x.href === '/app/predict' ? <span class="tab-fab"><Icon name="spark" size={22} /></span> : <Icon name={x.icon} size={22} />}
            <span>{t(x.label)}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
