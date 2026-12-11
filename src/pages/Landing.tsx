import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useStore } from '../lib/store.tsx';
import { Link, navigate } from '../lib/router.tsx';
import { api } from '../lib/api.ts';
import { Icon, Logo, type IconName } from '../components/Icon.tsx';
import { Button, Gauge, RangeField, Segmented, BAND_COLOR } from '../components/ui.tsx';
import { ThemeToggle } from '../components/ThemeToggle.tsx';
import { PointCloud } from '../components/PointCloud.tsx';
import { useModel, BandBadge } from '../components/PredictionView.tsx';
import { predict, type VisitorInput } from '../engine/engine.ts';
import { fmtFixed, fmtNum, fmtPct } from '../lib/format.ts';
import { reasonText, type Key } from '../lib/i18n.ts';

/** Fade/slide sections in as they scroll into view. */
function useReveal() {
  useEffect(() => {
    const els = document.querySelectorAll('.reveal');
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }, { rootMargin: '0px 0px -8% 0px' });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

export function useGuest() {
  const { setUser, t, toast } = useStore();
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    try {
      const r = await api('/auth/guest', { body: {} });
      setUser(r.user);
      navigate('/app');
    } catch (e: any) {
      toast(e.code === 'network' ? t('err_network') : t(`err_${e.code}` as Key) || t('err_generic'), 'err');
    } finally {
      setBusy(false);
    }
  };
  return { start, busy };
}

const DEMO: VisitorInput = {
  ProductRelated: 25, ProductRelated_Duration: 900, BounceRates: 0.01, ExitRates: 0.02, PageValues: 15,
  Month: 'Nov', VisitorType: 'Returning', Weekend: false, SpecialDay: 0,
};

function LiveDemo() {
  const { t, lang, explain } = useStore();
  const model = useModel();
  const [x, setX] = useState<VisitorInput>(DEMO);
  const r = useMemo(() => (model ? predict(model, x) : null), [model, x]);
  return (
    <div class="live glass reveal" id="live">
      <div>
        <span class="eyebrow">{t('live')}</span>
        <h2 style={{ fontSize: 'clamp(28px,4.5vw,42px)', fontWeight: 760, letterSpacing: '-0.04em', lineHeight: 1.05 }}>{t('live_title')}</h2>
        <p class="muted" style={{ margin: '10px 0 14px' }}>{t('live_sub')}</p>
        <RangeField label="PageValues" value={x.PageValues} min={0} max={150} step={1} onChange={(v) => setX({ ...x, PageValues: v })} />
        <RangeField label="ExitRates" value={x.ExitRates} min={0} max={0.2} step={0.001} onChange={(v) => setX({ ...x, ExitRates: v })} />
        <RangeField label="ProductRelated" value={x.ProductRelated} min={0} max={150} step={1} onChange={(v) => setX({ ...x, ProductRelated: v })} />
        <div style={{ paddingTop: 14 }}>
          <Segmented value={x.VisitorType} onChange={(v) => setX({ ...x, VisitorType: v })}
            options={[{ value: 'Returning', label: t('vt_Returning') }, { value: 'New', label: t('vt_New') }, { value: 'Other', label: t('vt_Other') }]} />
        </div>
      </div>
      <div style={{ display: 'grid', justifyItems: 'center', gap: 14, textAlign: 'center' }}>
        {r ? (
          <>
            <Gauge value={r.probability} band={r.band} size={250} label={fmtPct(lang, r.probability)} sub={t('probability')} />
            <div class="verdict"><h2 style={{ fontSize: 22 }}>{r.willBuy ? t('likely') : t('unlikely')}</h2><BandBadge band={r.band} /></div>
            <p class="muted" style={{ fontSize: 14 }}><b style={{ color: 'var(--text)' }}>{explain(r.drivers)}</b></p>
            <p style={{ fontSize: 14, color: BAND_COLOR[r.band] }}>{t(`rec_${r.band}` as Key)}</p>
          </>
        ) : (
          <div style={{ height: 250, display: 'grid', placeItems: 'center' }}><span class="spinner" /></div>
        )}
      </div>
    </div>
  );
}

export function Landing() {
  const { t, lang, setLang, user, motion, isLight } = useStore();
  const guest = useGuest();
  useReveal();
  const navRef = useRef<HTMLElement>(null);

  const features: [IconName, Key, Key, string?][] = [
    ['cpu', 'f1_t', 'f1_d', 'wide'], ['brain', 'f2_t', 'f2_d'], ['target', 'f3_t', 'f3_d'],
    ['layers', 'f4_t', 'f4_d'], ['phone', 'f5_t', 'f5_d', 'wide'], ['shield', 'f6_t', 'f6_d', 'wide'],
  ];

  const primary = user
    ? <Button variant="primary" size="lg" iconRight="arrowRight" onClick={() => navigate('/app')}>{t('openApp')}</Button>
    : <Button variant="primary" size="lg" iconRight="arrowRight" onClick={() => navigate('/signup')}>{t('getStarted')}</Button>;

  return (
    <div class="land">
      <nav class="nav glass" ref={navRef}>
        <Link href="/" class="brand"><Logo size={28} /> ShopIntent</Link>
        <div class="nav-links">
          <a href="#features">{t('nav_features')}</a>
          <a href="#how">{t('nav_how')}</a>
          <a href="#model">{t('nav_model')}</a>
        </div>
        <ThemeToggle />
        <button class="icon-btn" aria-label={t('language')} onClick={() => setLang(lang === 'en' ? 'bn' : 'en')}
          style={{ width: 'auto', padding: '0 12px', borderRadius: 999, fontSize: 13, fontWeight: 650 }}>
          {lang === 'en' ? 'বাং' : 'EN'}
        </button>
        {user ? (
          <Button variant="primary" size="sm" onClick={() => navigate('/app')}>{t('openApp')}</Button>
        ) : (
          <>
            <Button variant="ghost" size="sm" class="hide-sm" onClick={() => navigate('/login')}>{t('signIn')}</Button>
            <Button variant="primary" size="sm" onClick={() => navigate('/signup')}>{t('getStarted')}</Button>
          </>
        )}
      </nav>

      <header class="hero wrap">
        <PointCloud motion={motion} light={isLight} />
        <div class="hero-grid">
          <div>
            <span class="kicker glass rise"><b>AI</b>{t('hero_kicker')}</span>
            <h1 class="rise" style={{ '--i': 1 } as any}>{t('hero_title_1')}<br /><span class="grad">{t('hero_title_2')}</span></h1>
            <p class="hero-sub rise" style={{ '--i': 2 } as any}>{t('hero_sub')}</p>
            <div class="hero-cta rise" style={{ '--i': 3 } as any}>
              {primary}
              {!user && <Button size="lg" icon="zap" loading={guest.busy} onClick={guest.start}>{t('tryDemo')}</Button>}
            </div>
            <div class="hero-proof rise" style={{ '--i': 4 } as any}>
              <Icon name="shield" size={16} /> XGBoost · SHAP · Optuna
              <span>·</span>
              <Icon name="wifiOff" size={16} /> {t('offlineReady')}
            </div>
          </div>
          <HeroCard />
        </div>
      </header>

      <section class="wrap">
        <div class="stats">
          {[
            [fmtFixed(lang, 0.922, 3), t('stat_auc')],
            [fmtPct(lang, 0.901, 1), t('stat_acc')],
            [fmtNum(lang, 12330), t('stat_sessions')],
            ['<' + fmtNum(lang, 1) + 'ms', t('stat_speed')],
          ].map(([v, l], i) => (
            <div class="stat glass hl reveal" style={{ '--i': i } as any} key={l}><strong>{v}</strong><span>{l}</span></div>
          ))}
        </div>
      </section>

      <section class="section wrap"><LiveDemo /></section>

      <section class="section wrap" id="features">
        <div class="section-head reveal">
          <span class="eyebrow">{t('nav_features')}</span>
          <h2>{t('f_title')}</h2>
        </div>
        <div class="bento">
          {features.map(([icon, ti, d, w], i) => (
            <article class={`feat glass hl reveal ${w ?? ''}`} style={{ '--i': i % 3 } as any} key={ti}>
              <div class="f-ico"><Icon name={icon} size={22} /></div>
              <h3>{t(ti)}</h3>
              <p>{t(d)}</p>
            </article>
          ))}
        </div>
      </section>

      <section class="section wrap" id="how">
        <div class="section-head reveal">
          <span class="eyebrow">{t('nav_how')}</span>
          <h2>{t('how_title')}</h2>
        </div>
        <div class="steps">
          {(['how1', 'how2', 'how3'] as const).map((k, i) => (
            <div class="step glass hl reveal" style={{ '--i': i } as any} key={k}>
              <h3>{t(`${k}_t` as Key)}</h3>
              <p>{t(`${k}_d` as Key)}</p>
            </div>
          ))}
        </div>
      </section>

      <section class="section wrap">
        <div class="section-head reveal"><h2>{t('bands_title')}</h2></div>
        <div class="band-cards">
          {([['high', '≥ 70%', 'cart'], ['medium', '40–69%', 'gift'], ['low', '< 40%', 'bell']] as const).map(([b, pct, icon], i) => (
            <div class="band-card glass hl reveal" style={{ '--i': i } as any} key={b}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span class="pct" style={{ color: BAND_COLOR[b] }}>{pct}</span>
                <Icon name={icon} size={26} />
              </div>
              <BandBadge band={b} />
              <p>{t(`rec_${b}` as Key)}</p>
            </div>
          ))}
        </div>
      </section>

      <section class="section wrap" id="model">
        <div class="model-box glass reveal">
          <div>
            <span class="eyebrow">{t('nav_model')}</span>
            <h3>{t('model_title')}</h3>
            <p>{t('model_sub')}</p>
          </div>
          <div class="metrics">
            {[['ROC-AUC', 0.9223], ['PR-AUC', 0.7353], ['Accuracy', 0.901], ['F1', 0.6742]].map(([k, v]) => (
              <div class="metric" key={k}><span>{k}</span><strong>{fmtFixed(lang, v as number, 3)}</strong><em>{t('test')}</em></div>
            ))}
          </div>
        </div>
      </section>

      <section class="wrap">
        <div class="cta glass glass-red reveal">
          <Logo size={56} />
          <h2>{t('cta_title')}</h2>
          <p>{t('cta_sub')}</p>
          <div class="hero-cta" style={{ justifyContent: 'center', marginTop: 8 }}>
            {primary}
            {!user && <Button size="lg" icon="zap" loading={guest.busy} onClick={guest.start}>{t('continueGuest')}</Button>}
          </div>
        </div>
        <footer class="footer">
          <span>© {new Date().getFullYear()} ShopIntent AI</span>
          <span>{t('footer')}</span>
        </footer>
      </section>
    </div>
  );
}

function HeroCard() {
  const { t, lang } = useStore();
  // looping showcase: animates between three real-looking sessions
  const frames = [
    { p: 0.78, band: 'high' as const, reason: lang === 'bn' ? 'PageValues বেশি এবং ExitRates কম' : 'High PageValues and low ExitRates' },
    { p: 0.58, band: 'medium' as const, reason: lang === 'bn' ? 'PageValues বেশি এবং নভেম্বর মাসে ভিজিট' : 'High PageValues and visit in November' },
    { p: 0.04, band: 'low' as const, reason: lang === 'bn' ? 'PageValues কম এবং ExitRates বেশি' : 'Low PageValues and high ExitRates' },
  ];
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setI((n) => (n + 1) % frames.length), 3600);
    return () => clearInterval(id);
  }, []);
  const f = frames[i];
  return (
    <div style={{ position: 'relative' }} class="rise">
      <div class="hero-card glass hl" style={{ '--i': 2 } as any}>
        <div class="hc-top">
          <span>{t('result')}</span>
          <span class="live-dot">{t('live')}</span>
        </div>
        <Gauge value={f.p} band={f.band} size={240} label={fmtPct(lang, f.p)} sub={t('probability')} />
        <div class="verdict"><h2 style={{ fontSize: 21 }}>{f.p >= 0.5 ? t('likely') : t('unlikely')}</h2><BandBadge band={f.band} /></div>
        <p class="reason" style={{ textAlign: 'center', justifySelf: 'center' }}><span class="faint">{t('reason')}: </span><b>{f.reason}</b></p>
        <div class="rec-card glass" style={{ padding: 14 }}>
          <div class="rec-ico" style={{ width: 38, height: 38, borderRadius: 13 }}><Icon name={f.band === 'high' ? 'cart' : f.band === 'medium' ? 'gift' : 'bell'} size={18} /></div>
          <p style={{ fontSize: 13.5, alignSelf: 'center' }}>{t(`rec_${f.band}` as Key)}</p>
        </div>
      </div>
    </div>
  );
}
