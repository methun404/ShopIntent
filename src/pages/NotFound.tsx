import { useStore } from '../lib/store.tsx';
import { navigate } from '../lib/router.tsx';
import { Button } from '../components/ui.tsx';

export default function NotFound() {
  const { t } = useStore();
  return (
    <div class="nf">
      <strong>404</strong>
      <h1 style={{ fontSize: 24, fontWeight: 700 }}>{t('notFound')}</h1>
      <Button variant="primary" icon="home" onClick={() => navigate('/')}>{t('goHome')}</Button>
    </div>
  );
}
