import { useEffect, useState } from 'preact/hooks';
import type { AnchorHTMLAttributes, ComponentChildren } from 'preact';

type Listener = () => void;
const listeners = new Set<Listener>();
const emit = () => listeners.forEach((l) => l());
addEventListener('popstate', emit);

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  if (to === location.pathname + location.search) return;
  const go = () => {
    history[opts.replace ? 'replaceState' : 'pushState'](null, '', to);
    emit();
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };
  // native-feeling crossfade between screens where supported
  type VT = { finished: Promise<void>; ready: Promise<void>; updateCallbackDone: Promise<void> };
  const doc = document as Document & { startViewTransition?: (cb: () => void) => VT };
  if (doc.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const vt = doc.startViewTransition(go);
    // a newer navigation may skip this transition — that's expected, not an error
    for (const p of [vt.finished, vt.ready, vt.updateCallbackDone]) p?.catch(() => {});
  } else go();
}

export function usePath(): string {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const l = () => setPath(location.pathname);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return path;
}

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { href: string; children?: ComponentChildren };

export function Link({ href, onClick, ...rest }: LinkProps) {
  return (
    <a
      href={href}
      onClick={(e) => {
        (onClick as ((e: MouseEvent) => void) | undefined)?.(e as unknown as MouseEvent);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        if (href.startsWith('#')) return;
        e.preventDefault();
        navigate(href);
      }}
      {...(rest as any)}
    />
  );
}
