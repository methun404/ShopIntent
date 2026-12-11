import { render } from 'preact';
import { lazy, Suspense } from 'preact/compat';
import { useEffect, useState } from 'preact/hooks';
import './styles/fonts.css';
import './styles/app.css';
import { StoreProvider, useStore } from './lib/store.tsx';
import { navigate, usePath } from './lib/router.tsx';
import { Icon } from './components/Icon.tsx';
import { Button } from './components/ui.tsx';
import { Landing } from './pages/Landing.tsx';

const Auth = lazy(() => import('./pages/Auth.tsx'));
const AppShell = lazy(() => import('./pages/AppShell.tsx'));
const NotFound = lazy(() => import('./pages/NotFound.tsx'));

function Router() {
  const path = usePath();
  const { user } = useStore();

  useEffect(() => {
    if (path.startsWith('/app') && user === null) navigate(`/login?next=${encodeURIComponent(path)}`, { replace: true });
    if ((path === '/login' || path === '/signup') && user) {
      const next = new URLSearchParams(location.search).get('next');
      navigate(next && next.startsWith('/app') ? next : '/app', { replace: true });
    }
  }, [path, user]);

  if (path === '/' || path === '') return <Landing />;
  if (path === '/login' || path === '/signup') return <Auth mode={path === '/signup' ? 'up' : 'in'} />;
  if (path === '/app' || path.startsWith('/app/')) return user ? <AppShell path={path} /> : <Splash />;
  return <NotFound />;
}

function Splash() {
  return <div class="nf" aria-busy="true"><span class="spinner" /></div>;
}

function Toasts() {
  const { toasts } = useStore();
  return (
    <div class="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} class={`toast glass ${t.tone ?? ''}`}>
          <Icon name={t.tone === 'ok' ? 'check' : t.tone === 'err' ? 'alert' : 'info'} size={18} />
          {t.text}
        </div>
      ))}
    </div>
  );
}

/** Service worker: precaches the app + model for offline use; prompts when an update is ready. */
function UpdatePrompt() {
  const { t } = useStore();
  const [update, setUpdate] = useState<null | (() => void)>(null);
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    import('virtual:pwa-register').then(({ registerSW }) => {
      const reload = registerSW({
        onNeedRefresh: () => setUpdate(() => () => reload(true)),
        onRegisteredSW: (_url, reg) => reg && setInterval(() => reg.update(), 60 * 60 * 1000),
      });
    });
  }, []);
  if (!update) return null;
  return (
    <div class="update-bar glass">
      <Icon name="refresh" size={18} /> {t('update_ready')}
      <Button size="sm" variant="primary" onClick={update}>{t('reload')}</Button>
    </div>
  );
}

function App() {
  useEffect(() => {
    const boot = document.getElementById('boot');
    if (boot) {
      boot.style.opacity = '0';
      setTimeout(() => boot.remove(), 450);
    }
  }, []);
  return (
    <>
      <div class="ambient" aria-hidden="true" />
      <Suspense fallback={<Splash />}>
        <Router />
      </Suspense>
      <Toasts />
      <UpdatePrompt />
    </>
  );
}

document.documentElement.classList.remove('no-js');
render(
  <StoreProvider>
    <App />
  </StoreProvider>,
  document.getElementById('root')!,
);
