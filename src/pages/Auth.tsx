import { useState } from 'preact/hooks';
import { useStore } from '../lib/store.tsx';
import { api, ApiError } from '../lib/api.ts';
import { Link, navigate } from '../lib/router.tsx';
import { Icon, Logo } from '../components/Icon.tsx';
import { Button, Segmented, TextField, Gauge } from '../components/ui.tsx';
import { useGuest } from './Landing.tsx';
import { ThemeToggle } from '../components/ThemeToggle.tsx';
import { haptic } from '../lib/haptics.ts';
import { fmtPct } from '../lib/format.ts';
import type { Key } from '../lib/i18n.ts';

export default function Auth({ mode }: { mode: 'in' | 'up' }) {
  const { t, lang, setLang, setUser } = useStore();
  const guest = useGuest();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [field, setField] = useState<string | null>(null);

  const submit = async (e: Event) => {
    e.preventDefault();
    setErr(null);
    setField(null);
    // client-side checks mirror the server's
    if (mode === 'up' && !name.trim()) return fail('name_required', 'name');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return fail('email_invalid', 'email');
    if (mode === 'up' && password.length < 8) return fail('password_weak', 'password');
    setBusy(true);
    try {
      const r = await api(mode === 'up' ? '/auth/signup' : '/auth/login', { body: { name, email, password } });
      haptic('success');
      setUser(r.user);
      const next = new URLSearchParams(location.search).get('next');
      navigate(next && next.startsWith('/app') ? next : '/app', { replace: true });
    } catch (e) {
      const code = (e as ApiError).code;
      fail(code, code === 'email_taken' || code === 'email_invalid' ? 'email' : code === 'password_weak' ? 'password' : null);
    } finally {
      setBusy(false);
    }
  };
  const fail = (code: string, f: string | null) => {
    haptic('warn');
    const k = `err_${code}` as Key;
    setErr(t(k) === k ? t('err_generic') : t(k));
    setField(f);
  };

  return (
    <div class="auth">
      <aside class="auth-art glass glass-red">
        <Link href="/" class="brand" style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 750, fontSize: 18 }}><Logo size={34} /> ShopIntent AI</Link>
        <div>
          <h2>{t('hero_title_1')}<br /><span>{t('hero_title_2')}</span></h2>
          <p>{t('hero_sub')}</p>
          <div class="auth-mock">
            <div class="glass card" style={{ display: 'flex', alignItems: 'center', gap: 18, padding: 18 }}>
              <Gauge value={0.78} band="high" size={110} label={fmtPct(lang, 0.78)} />
              <div>
                <strong style={{ fontSize: 17 }}>{t('likely')}</strong>
                <p style={{ fontSize: 13.5, margin: '4px 0 0' }}>{t('rec_high')}</p>
              </div>
            </div>
          </div>
        </div>
        <p class="faint" style={{ fontSize: 13 }}>XGBoost · SHAP · Optuna · ROC-AUC 0.922</p>
      </aside>

      <div class="auth-side">
        <div class="auth-card glass rise">
          <div class="auth-top">
            <button class="icon-btn" aria-label={t('goHome')} onClick={() => navigate('/')}><Icon name="chevronLeft" /></button>
            <div style={{ display: 'flex', gap: 8 }}>
              <ThemeToggle />
              <button class="icon-btn" aria-label={t('language')} onClick={() => setLang(lang === 'en' ? 'bn' : 'en')}
                style={{ width: 'auto', padding: '0 12px', borderRadius: 999, fontSize: 13, fontWeight: 650 }}>{lang === 'en' ? 'বাং' : 'EN'}</button>
            </div>
          </div>
          <div>
            <Logo size={44} />
            <h1 style={{ marginTop: 14 }}>{mode === 'in' ? t('welcome_back') : t('create_title')}</h1>
            <p class="sub">{mode === 'in' ? t('auth_sub_in') : t('auth_sub_up')}</p>
          </div>
          <Segmented value={mode} onChange={(m) => { setErr(null); navigate(m === 'up' ? '/signup' + location.search : '/login' + location.search, { replace: true }); }}
            options={[{ value: 'in', label: t('signIn') }, { value: 'up', label: t('signUp') }]} />
          {err && <div class="auth-err" role="alert" key={err + Date.now()}><Icon name="alert" size={18} />{err}</div>}
          <form class="auth-form" onSubmit={submit} noValidate>
            {mode === 'up' && (
              <TextField label={t('name')} icon="user" autoComplete="name" value={name} error={field === 'name' ? ' ' : undefined}
                onInput={(e: any) => setName(e.currentTarget.value)} />
            )}
            <TextField label={t('email')} icon="mail" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellcheck={false}
              value={email} error={field === 'email' ? ' ' : undefined} onInput={(e: any) => setEmail(e.currentTarget.value)} />
            <TextField label={t('password')} icon="lock" type={showPw ? 'text' : 'password'}
              autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password}
              placeholder={mode === 'up' ? t('pw_hint') : ''} error={field === 'password' ? ' ' : undefined}
              onInput={(e: any) => setPassword(e.currentTarget.value)}
              right={<button type="button" class="pw-toggle" onClick={() => setShowPw(!showPw)}>{showPw ? t('hide') : t('show')}</button>} />
            <Button variant="primary" size="lg" type="submit" block loading={busy} iconRight="arrowRight">
              {mode === 'in' ? t('signIn') : t('signUp')}
            </Button>
          </form>
          <div class="divider">{t('or')}</div>
          <Button size="lg" block icon="zap" loading={guest.busy} onClick={guest.start}>{t('continueGuest')}</Button>
          <p class="auth-note">{t('guest_note')}</p>
        </div>
      </div>
    </div>
  );
}
