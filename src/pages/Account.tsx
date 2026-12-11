import { useEffect, useState } from 'preact/hooks';
import { useStore } from '../lib/store.tsx';
import { navigate } from '../lib/router.tsx';
import { api } from '../lib/api.ts';
import { Icon, type IconName } from '../components/Icon.tsx';
import { Button, Card, Confirm, Segmented, Toggle } from '../components/ui.tsx';
import { hapticsOn, setHaptics } from '../lib/haptics.ts';
import { initials } from './AppShell.tsx';
import { fmtDate } from '../lib/format.ts';
import type { ComponentChildren } from 'preact';

type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: BIP | null = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as BIP; });

function Row({ icon, title, sub, children, danger, onClick }: { icon: IconName; title: string; sub?: ComponentChildren; children?: ComponentChildren; danger?: boolean; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag class={`set-row ${danger ? 'danger' : ''}`} onClick={onClick} style={onClick ? { width: '100%', textAlign: 'left' } : undefined}>
      <span class="set-ico"><Icon name={icon} size={18} /></span>
      <div class="grow"><strong>{title}</strong>{sub && <span>{sub}</span>}</div>
      {children}
    </Tag>
  );
}

export default function Account() {
  const { t, lang, setLang, theme, setTheme, mode, setMode, user, setUser, logout, toast, history } = useStore();
  const [name, setName] = useState(user!.name);
  const [savingName, setSavingName] = useState(false);
  const [haptics, setH] = useState(hapticsOn());
  const [confirm, setConfirm] = useState(false);
  const [canInstall, setCanInstall] = useState(!!deferred);
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);

  useEffect(() => {
    const on = () => setCanInstall(true);
    addEventListener('beforeinstallprompt', on);
    return () => removeEventListener('beforeinstallprompt', on);
  }, []);

  const saveName = async () => {
    setSavingName(true);
    try {
      const r = await api('/auth/me', { method: 'PATCH', body: { name } });
      setUser(r.user);
      toast(t('saved'), 'ok');
    } catch {
      toast(t('err_generic'), 'err');
    } finally {
      setSavingName(false);
    }
  };

  const install = async () => {
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice;
    deferred = null;
    setCanInstall(false);
  };

  const deleteAccount = async () => {
    setConfirm(false);
    try {
      await api('/auth/me', { method: 'DELETE' });
      await logout();
      navigate('/');
    } catch {
      toast(t('err_generic'), 'err');
    }
  };

  return (
    <div class="page" style={{ maxWidth: 760 }}>
      <div class="page-head rise"><div><h1>{t('account_title')}</h1></div></div>

      <Card class="rise" style={{ '--i': 1 } as any}>
        <div class="profile">
          <span class="avatar">{initials(user!.name)}</span>
          <div style={{ minWidth: 0 }}>
            <h3>{user!.name}</h3>
            <p>{user!.email ?? t('guest_banner')}</p>
            <p>{fmtDate(lang, user!.createdAt, { month: 'long', year: 'numeric' })} · {history.length} {t('kpi_total').toLowerCase()}</p>
          </div>
        </div>
        {!user!.guest && (
          <div class="save-row" style={{ marginTop: 18 }}>
            <input class="text-input glass-inset" value={name} maxLength={60} aria-label={t('name')} onInput={(e) => setName(e.currentTarget.value)} />
            <Button icon="pencil" loading={savingName} disabled={!name.trim() || name === user!.name} onClick={saveName}>{t('saveName')}</Button>
          </div>
        )}
        {user!.guest && (
          <div class="guest-banner glass-inset" style={{ marginTop: 16 }}>
            <Icon name="info" size={18} />
            <p>{t('guest_cta')}</p>
            <Button size="sm" variant="primary" onClick={async () => { await logout(); navigate('/signup'); }}>{t('signUp')}</Button>
          </div>
        )}
      </Card>

      <Card class="rise" style={{ '--i': 2 } as any}>
        <div class="set-list">
          <Row icon="globe" title={t('language')}>
            <Segmented value={lang} onChange={setLang} options={[{ value: 'en', label: 'English' }, { value: 'bn', label: 'বাংলা' }]} />
          </Row>
          <Row icon="sliders" title={t('mode')} sub={mode === 'business' ? t('mode_sub_business') : t('mode_sub_expert')}>
            <Segmented value={mode} onChange={setMode} options={[{ value: 'business', label: t('mode_business') }, { value: 'expert', label: t('mode_expert') }]} />
          </Row>
          <Row icon="sun" title={t('theme')}>
            <Segmented value={theme} onChange={setTheme} options={[
              { value: 'system', label: t('theme_system') }, { value: 'light', label: t('theme_light') }, { value: 'dark', label: t('theme_dark') },
            ]} />
          </Row>
          <Row icon="vibrate" title={t('haptics')}>
            <Toggle checked={haptics} label={t('haptics')} onChange={(v) => { setHaptics(v); setH(v); }} />
          </Row>
          <Row icon="install" title={t('install')} sub={standalone ? t('installed') : ios ? t('ios_install') : t('install_sub')}>
            {standalone ? <Icon name="check" class="red" /> : canInstall && <Button size="sm" variant="primary" onClick={install}>{t('install')}</Button>}
          </Row>
        </div>
      </Card>

      <Card class="rise" style={{ '--i': 3 } as any}>
        <div class="set-list">
          <Row icon="chart" title={t('insights_title')} onClick={() => navigate('/app/insights')}><Icon name="chevronRight" class="faint" /></Row>
        </div>
      </Card>

      <Card class="rise" style={{ '--i': 4 } as any}>
        <div class="set-list">
          <Row icon="logout" title={t('signOut')} onClick={async () => { await logout(); navigate('/'); }} />
          {!user!.guest && <Row icon="trash" title={t('deleteAccount')} danger onClick={() => setConfirm(true)} />}
        </div>
      </Card>

      <Confirm open={confirm} text={t('confirm_delete_account')} confirmLabel={t('delete')} cancelLabel={t('cancel')}
        onConfirm={deleteAccount} onCancel={() => setConfirm(false)} />
    </div>
  );
}
