import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useStore } from '../lib/store.tsx';
import { Link, navigate } from '../lib/router.tsx';
import { api } from '../lib/api.ts';
import { Icon, Logo, type IconName } from '../components/Icon.tsx';
import { Button, Gauge, RangeField, Segmented, BAND_INK } from '../components/ui.tsx';
import { ThemeToggle } from '../components/ThemeToggle.tsx';
import { VisitorSort } from '../components/VisitorSort.tsx';
import { useModel, BandBadge } from '../components/PredictionView.tsx';
import { predict, type VisitorInput } from '../engine/engine.ts';
import { fmtFixed, fmtNum, fmtPct } from '../lib/format.ts';
import { featureLabels, featureHelp, reasonText, type Key } from '../lib/i18n.ts';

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
  // plain-language labels on the landing page, never the raw column names
  const L = featureLabels(lang, false);
  const H = featureHelp(lang, false);
  const [x, setX] = useState<VisitorInput>(DEMO);
  const r = useMemo(() => (model ? predict(model, x) : null), [model, x]);
  return (
    <div class="live glass reveal" id="live">
      <div>
        <span class="eyebrow">{t('live')}</span>
        <h2 style={{ fontSize: 'clamp(28px,4.5vw,42px)', fontWeight: 760, letterSpacing: '-0.04em', lineHeight: 1.05 }}>{t('live_title')}</h2>
        <p class="muted" style={{ margin: '10px 0 14px' }}>{t('live_sub')}</p>
        <RangeField label={L.PageValues} help={H.PageValues} hintAlways value={x.PageValues} min={0} max={150} step={1}
          decimals={1} onChange={(v) => setX({ ...x, PageValues: v })} />
        <RangeField label={L.ExitRates} help={H.ExitRates} hintAlways value={x.ExitRates} min={0} max={0.2} step={0.001}
          scale={100} decimals={1} unit="%" onChange={(v) => setX({ ...x, ExitRates: v })} />
        <RangeField label={L.ProductRelated} help={H.ProductRelated} hintAlways value={x.ProductRelated} min={0} max={150} step={1}
          decimals={0} integer onChange={(v) => setX({ ...x, ProductRelated: v })} />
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
            <p style={{ fontSize: 14, color: BAND_INK[r.band] }}>{t(`rec_${r.band}` as Key)}</p>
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

  // wide cards sit at 1, 4 and 5 so each row of the 3-column grid fills exactly (2+1 / 1+2 / 2+1)
  const features: [IconName, Key, Key, string?][] = [
    ['shield', 'f1_t', 'f1_d', 'wide'], ['gift', 'f2_t', 'f2_d'], ['brain', 'f3_t', 'f3_d'],
    ['layers', 'f4_t', 'f4_d', 'wide'], ['phone', 'f5_t', 'f5_d', 'wide'], ['lock', 'f6_t', 'f6_d'],
  ];

  const primary = user
    ? <Button variant="primary" size="lg" iconRight="arrowRight" onClick={() => navigate('/app')}>{t('openApp')}</Button>
    : <Button variant="primary" size="lg" iconRight="arrowRight" onClick={() => navigate('/signup')}>{t('getStarted')}</Button>;

  return (
    <div class="land">
      <nav class="nav glass" ref={navRef}>
        <Link href="/" class="brand"><Logo size={28} /> ShopIntent</Link>
        <div class="nav-links">
          <a href="#who">{t('who_title')}</a>
          <a href="#features">{t('f_title')}</a>
          <a href="#how">{t('nav_how')}</a>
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
        <VisitorSort motion={motion} light={isLight} tags={[
          { name: t('band_low'), pct: '83%' },
          { name: t('band_medium'), pct: '10%' },
          { name: t('band_high'), pct: '7%' },
        ]} />
        <div class="hero-grid">
          <div>
            <span class="kicker glass rise"><b>AI</b>{t('hero_kicker')}</span>
            <h1 class="rise" style={{ '--i': 1 } as any}><span>{t('hero_title_1')}</span><span class="grad">{t('hero_title_2')}</span></h1>
            <p class="hero-sub rise" style={{ '--i': 2 } as any}>{t('hero_sub')}</p>
            <div class="hero-cta rise" style={{ '--i': 3 } as any}>
              {primary}
              {!user && <Button size="lg" icon="zap" loading={guest.busy} onClick={guest.start}>{t('tryDemo')}</Button>}
            </div>
            <ul class="hero-proof rise" style={{ '--i': 4 } as any}>
              <li><Icon name="zap" size={15} />{t('hero_p1')}</li>
              <li><Icon name="check" size={15} />{t('hero_p2')}</li>
              <li><Icon name="shield" size={15} />{t('hero_p3')}</li>
            </ul>
          </div>
          <div class="hero-visual">
            <p class="hero-visual-cap">{t('hero_viz_cap')}</p>
          </div>
        </div>
        <a class="hero-scroll" href="#who"><span>{t('hero_scroll')}</span><Icon name="chevronDown" size={16} /></a>
      </header>

      <section class="wrap">
        <p class="trust-head reveal">{t('proof_title')}</p>
        <div class="stats">
          {([['trust_1v', 'trust_1l'], ['trust_2v', 'trust_2l'], ['trust_3v', 'trust_3l'], ['trust_4v', 'trust_4l']] as const).map(([v, l], i) => (
            <div class="stat glass hl reveal" style={{ '--i': i } as any} key={l}><strong>{t(v)}</strong><span>{t(l)}</span></div>
          ))}
        </div>
      </section>

      <section class="section wrap" id="who">
        <div class="section-head reveal">
          <h2>{t('who_title')}</h2>
          <p class="section-sub">{t('who_sub')}</p>
        </div>
        <div class="who-grid">
          {([['cart', 'who1_t', 'who1_d'], ['target', 'who2_t', 'who2_d'], ['user', 'who3_t', 'who3_d']] as const).map(([icon, ti, d], i) => (
            <article class="who-card glass hl reveal" style={{ '--i': i } as any} key={ti}>
              <div class="f-ico"><Icon name={icon as IconName} size={22} /></div>
              <h3>{t(ti)}</h3>
              <p>{t(d)}</p>
            </article>
          ))}
        </div>
      </section>

      <section class="section wrap"><LiveDemo /></section>

      <section class="section wrap" id="features">
        <div class="section-head reveal">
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

      <section class="section wrap" id="impact">
        <div class="section-head reveal">
          <h2>{t('impact_title')}</h2>
          <p class="section-sub">{t('impact_sub')}</p>
        </div>
        <div class="band-cards">
          {([['high', '≥ 70%', 'cart'], ['medium', '40–69%', 'gift'], ['low', '< 40%', 'bell']] as const).map(([b, pct, icon], i) => (
            <div class="band-card glass hl reveal" style={{ '--i': i } as any} key={b}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span class="pct" style={{ color: BAND_INK[b] }}>{pct}</span>
                <Icon name={icon} size={26} />
              </div>
              <BandBadge band={b} />
              <p>{t(`rec_${b}` as Key)}</p>
              <div class="band-eff">
                <span>{t('impact_eff')}</span>
                <p>{t(`eff_${b}` as Key)}</p>
              </div>
            </div>
          ))}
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
