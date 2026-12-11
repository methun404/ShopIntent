import { createContext, type ComponentChildren } from 'preact';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api, ApiError } from './api.ts';
import { dictionaries, reasonPlain, reasonText, type Key, type Lang } from './i18n.ts';
import type { Band, Driver, Feature, VisitorInput } from '../engine/engine.ts';

export interface User { id: string; email: string | null; name: string; guest: boolean; createdAt: number }

export interface PredictionRecord {
  id: string;
  createdAt: number;
  label: string | null;
  source: string;
  input: VisitorInput;
  probability: number;
  band: Band;
  willBuy: boolean;
  drivers: Driver[];
  shap: Record<Feature, number>;
  pending?: boolean;
  /** what really happened, marked by the shop owner: 1 bought, 0 didn't, null unknown */
  outcome?: 0 | 1 | null;
  /** set when the visitor came from a file upload: all rows of one file share it */
  batchId?: string | null;
  batchName?: string | null;
}

export interface Toast { id: number; text: string; tone?: 'ok' | 'warn' | 'err' }
export type Motion = 'full' | 'reduced';
export type Theme = 'system' | 'light' | 'dark';
export type Mode = 'business' | 'expert';

interface Store {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (k: Key) => string;
  motion: Motion;
  setMotion: (m: Motion) => void;
  theme: Theme;
  setTheme: (t: Theme) => void;
  mode: Mode;
  setMode: (m: Mode) => void;
  expert: boolean;
  /** reason sentence in the current mode's language (plain for business, technical for expert) */
  explain: (drivers: Driver[]) => string;
  isLight: boolean;
  user: User | null | undefined; // undefined = still checking
  setUser: (u: User | null) => void;
  logout: () => Promise<void>;
  online: boolean;
  toasts: Toast[];
  toast: (text: string, tone?: Toast['tone']) => void;
  history: PredictionRecord[];
  historyLoaded: boolean;
  refreshHistory: () => Promise<void>;
  savePrediction: (rec: Omit<PredictionRecord, 'id' | 'createdAt' | 'source'>) => Promise<'synced' | 'queued'>;
  removePrediction: (id: string) => Promise<void>;
  setOutcome: (id: string, outcome: 0 | 1 | null) => Promise<void>;
  removeBatch: (batchId: string) => Promise<void>;
  renamePrediction: (id: string, label: string) => Promise<void>;
  renameBatch: (batchId: string, name: string) => Promise<void>;
  clearHistory: () => Promise<void>;
}

const Ctx = createContext<Store>(null as unknown as Store);
export const useStore = () => useContext(Ctx);

const read = <T,>(k: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* quota */
  }
};

const uuid = () =>
  crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

// one-time cleanup of caches written before the database reset
try {
  for (const k of Object.keys(localStorage)) {
    if (/^si:(history|outbox):(?!v2:)/.test(k)) localStorage.removeItem(k);
  }
} catch { /* storage unavailable */ }

export function StoreProvider({ children }: { children: ComponentChildren }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const saved = localStorage.getItem('si:lang') as Lang | null;
    return saved ?? (navigator.language?.startsWith('bn') ? 'bn' : 'en');
  });
  const [motion, setMotionState] = useState<Motion>(() => {
    const saved = localStorage.getItem('si:motion') as Motion | null;
    if (saved) return saved;
    const lowEnd = (navigator.hardwareConcurrency ?? 8) <= 2 || (navigator as any).connection?.saveData;
    return matchMedia('(prefers-reduced-motion: reduce)').matches || lowEnd ? 'reduced' : 'full';
  });
  const [theme, setThemeState] = useState<Theme>(() => (localStorage.getItem('si:theme') as Theme | null) ?? 'system');
  const [systemLight, setSystemLight] = useState(() => matchMedia('(prefers-color-scheme: light)').matches);
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: light)');
    const on = () => setSystemLight(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const isLight = theme === 'light' || (theme === 'system' && systemLight);
  useEffect(() => {
    const root = document.documentElement;
    if (isLight) root.setAttribute('data-theme', 'light');
    else root.removeAttribute('data-theme');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isLight ? '#f3f7f9' : '#04090c');
  }, [isLight]);
  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    localStorage.setItem('si:theme', t);
  }, []);
  const cachedUser = read<User | null>('si:user', null);
  const [user, setUserState] = useState<User | null | undefined>(cachedUser ?? undefined);
  const [online, setOnline] = useState(navigator.onLine);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [history, setHistory] = useState<PredictionRecord[]>(() => (cachedUser ? read(`si:history:v2:${cachedUser.id}`, []) : []));
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const toastId = useRef(0);

  const [mode, setModeState] = useState<Mode>(() => (localStorage.getItem('si:mode') as Mode | null) ?? 'business');
  const setMode = useCallback((m: Mode) => { setModeState(m); localStorage.setItem('si:mode', m); }, []);
  const expert = mode === 'expert';
  // business mode speaks in customer segments instead of "intent" bands
  const t = useCallback((k: Key) => {
    const key = !expert && typeof k === 'string' && k.startsWith('band_') ? (('seg_' + k.slice(5)) as Key) : k;
    return dictionaries[lang][key] ?? dictionaries.en[key] ?? k;
  }, [lang, expert]);
  const explain = useCallback((drivers: Driver[]) => (expert ? reasonText(lang, drivers) : reasonPlain(lang, drivers)), [lang, expert]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    localStorage.setItem('si:lang', l);
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setMotion = useCallback((m: Motion) => {
    setMotionState(m);
    localStorage.setItem('si:motion', m);
  }, []);

  const toast = useCallback((text: string, tone?: Toast['tone']) => {
    const id = ++toastId.current;
    setToasts((ts) => [...ts.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), 3200);
  }, []);

  const setUser = useCallback((u: User | null) => {
    setUserState(u);
    if (u) {
      write('si:user', u);
      setHistory(read(`si:history:v2:${u.id}`, []));
    } else {
      localStorage.removeItem('si:user');
      setHistory([]);
    }
    setHistoryLoaded(false);
  }, []);

  // verify session with the server (keeps cached user when offline)
  useEffect(() => {
    api<{ user: User }>('/auth/me')
      .then((r) => setUser(r.user))
      .catch((e: ApiError) => {
        if (e.status === 401) setUser(null);
        else if (!cachedUser) setUserState(null);
      });
  }, []);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    addEventListener('online', on);
    addEventListener('offline', off);
    return () => {
      removeEventListener('online', on);
      removeEventListener('offline', off);
    };
  }, []);

  const outboxKey = user ? `si:outbox:v2:${user.id}` : '';
  const historyKey = user ? `si:history:v2:${user.id}` : '';

  const persist = useCallback(
    (items: PredictionRecord[]) => {
      if (historyKey) write(historyKey, items.slice(0, 1000));
    },
    [historyKey],
  );

  const flushOutbox = useCallback(async () => {
    if (!outboxKey) return 0;
    const box = read<PredictionRecord[]>(outboxKey, []);
    let sent = 0;
    for (const rec of box) {
      try {
        await api('/predictions', { body: { id: rec.id, label: rec.label, createdAt: rec.createdAt, input: rec.input } });
        sent++;
      } catch (e) {
        if ((e as ApiError).status === 0) break; // still offline
        sent++; // invalid on server: drop it
      }
    }
    write(outboxKey, box.slice(sent));
    return sent;
  }, [outboxKey]);

  const refreshHistory = useCallback(async () => {
    if (!user) return;
    try {
      await flushOutbox();
      const r = await api<{ items: PredictionRecord[] }>('/predictions?limit=20000');
      const pending = read<PredictionRecord[]>(outboxKey, []).map((p) => ({ ...p, pending: true }));
      const items = [...pending, ...r.items];
      setHistory(items);
      persist(items);
    } catch (e) {
      if ((e as ApiError).status === 401) setUser(null);
    } finally {
      setHistoryLoaded(true);
    }
  }, [user, flushOutbox, outboxKey, persist]);

  useEffect(() => {
    if (user) refreshHistory();
  }, [user?.id]);

  // sync queued offline predictions as soon as we're back online
  const wasOffline = useRef(!navigator.onLine);
  useEffect(() => {
    if (!online) {
      wasOffline.current = true;
      return;
    }
    if (wasOffline.current && user) {
      wasOffline.current = false;
      refreshHistory().then(() => toast(dictionaries[lang].back_online, 'ok'));
    }
  }, [online]);

  const savePrediction: Store['savePrediction'] = useCallback(
    async (rec) => {
      const full: PredictionRecord = { ...rec, id: uuid(), createdAt: Date.now(), source: 'single' };
      try {
        const r = await api<{ item: PredictionRecord }>('/predictions', {
          body: { id: full.id, label: full.label, createdAt: full.createdAt, input: full.input },
        });
        setHistory((h) => {
          const items = [r.item, ...h];
          persist(items);
          return items;
        });
        return 'synced';
      } catch (e) {
        if ((e as ApiError).status !== 0) throw e;
        write(outboxKey, [...read<PredictionRecord[]>(outboxKey, []), full]);
        setHistory((h) => {
          const items = [{ ...full, pending: true }, ...h];
          persist(items);
          return items;
        });
        return 'queued';
      }
    },
    [outboxKey, persist],
  );

  const setOutcome = useCallback(
    async (id: string, outcome: 0 | 1 | null) => {
      await api(`/predictions/${id}`, { method: 'PATCH', body: { outcome } });
      setHistory((h) => {
        const items = h.map((x) => (x.id === id ? { ...x, outcome } : x));
        persist(items);
        return items;
      });
    },
    [persist],
  );

  const renamePrediction = useCallback(
    async (id: string, label: string) => {
      await api(`/predictions/${id}`, { method: 'PATCH', body: { label } });
      const clean = label.trim().slice(0, 80) || null;
      setHistory((h) => {
        const items = h.map((x) => (x.id === id ? { ...x, label: clean } : x));
        persist(items);
        return items;
      });
    },
    [persist],
  );

  const renameBatch = useCallback(
    async (batchId: string, name: string) => {
      await api(`/batches/${batchId}`, { method: 'PATCH', body: { name } });
      const clean = name.trim().slice(0, 120) || null;
      setHistory((h) => {
        const items = h.map((x) => (x.batchId === batchId ? { ...x, batchName: clean } : x));
        persist(items);
        return items;
      });
    },
    [persist],
  );

  const removeBatch = useCallback(
    async (batchId: string) => {
      await api(`/batches/${batchId}`, { method: 'DELETE' });
      setHistory((h) => {
        const items = h.filter((x) => x.batchId !== batchId);
        persist(items);
        return items;
      });
    },
    [persist],
  );

  const removePrediction = useCallback(
    async (id: string) => {
      const box = read<PredictionRecord[]>(outboxKey, []);
      if (box.some((b) => b.id === id)) write(outboxKey, box.filter((b) => b.id !== id));
      else await api(`/predictions/${id}`, { method: 'DELETE' });
      setHistory((h) => {
        const items = h.filter((x) => x.id !== id);
        persist(items);
        return items;
      });
    },
    [outboxKey, persist],
  );

  const clearHistory = useCallback(async () => {
    await api('/predictions', { method: 'DELETE' });
    write(outboxKey, []);
    setHistory([]);
    persist([]);
  }, [outboxKey, persist]);

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { body: {} });
    } catch {
      /* offline: still clear local state */
    }
    if (user) {
      localStorage.removeItem(`si:history:v2:${user.id}`);
      localStorage.removeItem(`si:outbox:v2:${user.id}`);
    }
    setUser(null);
  }, [user, setUser]);

  const value = useMemo<Store>(
    () => ({
      lang, setLang, t, motion, setMotion, theme, setTheme, mode, setMode, expert, explain, isLight, user, setUser, logout, online, toasts, toast,
      history, historyLoaded, refreshHistory, savePrediction, removePrediction, setOutcome, removeBatch, renamePrediction, renameBatch, clearHistory,
    }),
    [lang, t, motion, theme, mode, expert, explain, isLight, user, online, toasts, history, historyLoaded, refreshHistory, savePrediction, removePrediction, setOutcome, removeBatch, renamePrediction, renameBatch, clearHistory, logout],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
