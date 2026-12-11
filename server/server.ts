/**
 * ShopIntent AI server — zero runtime dependencies (Node ≥ 23.6: built-in TypeScript + SQLite).
 *
 *  - Serves the built PWA from dist/ (precompressed brotli/gzip, immutable asset caching, SPA fallback)
 *  - Cookie-session auth (scrypt password hashes, hashed session tokens, rate-limited login)
 *  - Prediction API using the same engine the browser runs offline (server result is authoritative)
 *
 * Env: PORT (default 8787), HOST, DATA_DIR (default ./data), ALLOW_GUEST (default "1"),
 *      COOKIE_SECURE ("1" behind HTTPS), TRUST_PROXY ("1" to read X-Forwarded-For)
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { openDb, queries } from './db.ts';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { existsSync, readFileSync, statSync, createReadStream } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import {
  loadModel, normalizeInput, predict, InputError, FEATURES,
  type Model, type ModelMeta, type VisitorInput, type Prediction,
} from '../src/engine/engine.ts';

const ROOT = resolve(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');
const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '0.0.0.0';
const DATA_DIR = resolve(process.env.DATA_DIR ?? join(ROOT, 'data'));
const ALLOW_GUEST = (process.env.ALLOW_GUEST ?? '1') === '1';
const COOKIE_SECURE = process.env.COOKIE_SECURE === '1';
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const SESSION_DAYS = 30;
const GUEST_DAYS = 7;
const MAX_BODY = 4 * 1024 * 1024;
const MAX_BATCH = 5000;

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;

// ------------------------------------------------------------------ model
function readModel(): Model {
  const dir = existsSync(join(DIST, 'model')) ? join(DIST, 'model') : join(ROOT, 'public', 'model');
  const meta = JSON.parse(readFileSync(join(dir, 'model.json'), 'utf8')) as ModelMeta;
  const bin = readFileSync(join(dir, 'model.bin'));
  return loadModel(meta, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) as ArrayBuffer);
}
const model = readModel();

// ------------------------------------------------------------------ database (SQLite, see server/db.ts)
const db = openDb(DATA_DIR);
const q = queries(db);

function cleanup() {
  const now = Date.now();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  db.prepare('DELETE FROM users WHERE guest = 1 AND created_at < ?').run(now - GUEST_DAYS * 864e5);
}
cleanup();
setInterval(cleanup, 3600e3).unref();

// ------------------------------------------------------------------ helpers
class HttpError extends Error {
  status: number;
  code: string;
  extra?: object;
  constructor(status: number, code: string, extra?: object) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [, salt, key] = stored.split('$');
  const expected = Buffer.from(key, 'base64');
  const actual = await scryptAsync(pw, Buffer.from(salt, 'base64'), expected.length, { N: 16384, r: 8, p: 1 });
  return timingSafeEqual(actual, expected);
}
// a fixed hash so unknown emails take the same time as wrong passwords
const DUMMY_HASH = await hashPassword(randomBytes(12).toString('hex'));

function clientIp(req: IncomingMessage): string {
  if (TRUST_PROXY) {
    const xf = req.headers['x-forwarded-for'];
    if (typeof xf === 'string') return xf.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? '?';
}

const attempts = new Map<string, { n: number; reset: number }>();
function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const a = attempts.get(key);
  if (!a || a.reset < now) {
    attempts.set(key, { n: 1, reset: now + windowMs });
    return;
  }
  if (++a.n > max) throw new HttpError(429, 'rate_limited', { retryAfter: Math.ceil((a.reset - now) / 1000) });
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of attempts) if (v.reset < now) attempts.delete(k);
}, 600e3).unref();

function parseCookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

const COOKIE = COOKIE_SECURE ? '__Host-sid' : 'sid';
function setSessionCookie(res: ServerResponse, token: string, days: number) {
  res.setHeader('Set-Cookie',
    `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${days * 86400}${COOKIE_SECURE ? '; Secure' : ''}`);
}

function createSession(res: ServerResponse, userId: string, days = SESSION_DAYS) {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  q.insertSession.run(sha256(token), userId, now, now + days * 864e5);
  setSessionCookie(res, token, days);
}

interface User { id: string; email: string; name: string; guest: number; created_at: number }

function currentUser(req: IncomingMessage): User | null {
  const token = parseCookies(req)[COOKIE];
  if (!token) return null;
  const s = q.session.get(sha256(token)) as unknown as { user_id: string; expires_at: number } | undefined;
  if (!s || s.expires_at < Date.now()) return null;
  return (q.userById.get(s.user_id) as unknown as User | undefined) ?? null;
}

function requireUser(req: IncomingMessage): User {
  const u = currentUser(req);
  if (!u) throw new HttpError(401, 'unauthorized');
  return u;
}

const publicUser = (u: User) => ({ id: u.id, email: u.guest ? null : u.email, name: u.name, guest: !!u.guest, createdAt: u.created_at });

async function readJson(req: IncomingMessage): Promise<any> {
  const type = req.headers['content-type'] ?? '';
  if (!type.includes('application/json')) throw new HttpError(415, 'json_required');
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw new HttpError(413, 'too_large');
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'bad_json');
  }
}

function send(res: ServerResponse, status: number, body: unknown) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(json),
  });
  res.end(res.req?.method === 'HEAD' ? undefined : json);
}

/** A visitor tag: trimmed, inner spaces collapsed, at most 80 characters; null when empty. */
const cleanTag = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, 80) : null);

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

// ------------------------------------------------------------------ predictions
interface Row {
  id: string; created_at: number; label: string | null; source: string; input: string;
  probability: number; band: string; will_buy: number; drivers: string; shap: string; outcome: number | null; batch_id: string | null; batch_name: string | null;
}

const toRecord = (r: Row) => ({
  id: r.id, createdAt: r.created_at, label: r.label, source: r.source,
  input: JSON.parse(r.input), probability: r.probability, band: r.band, willBuy: !!r.will_buy,
  drivers: JSON.parse(r.drivers), shap: JSON.parse(r.shap), outcome: r.outcome ?? null, batchId: r.batch_id ?? null, batchName: r.batch_name ?? null,
});

function store(userId: string, input: VisitorInput, p: Prediction, opts: { id?: string; label?: string; createdAt?: number; source?: string; batchId?: string; batchName?: string | null }) {
  const id = typeof opts.id === 'string' && /^[\w-]{8,64}$/.test(opts.id) ? opts.id : randomUUID();
  const now = Date.now();
  // clients may replay offline predictions; accept their timestamp within a sane window
  const createdAt = Number.isFinite(opts.createdAt) && opts.createdAt! <= now && opts.createdAt! > now - 30 * 864e5
    ? Math.round(opts.createdAt!) : now;
  const label = typeof opts.label === 'string' ? opts.label.slice(0, 80) : null;
  const shap = Object.fromEntries(FEATURES.map((f) => [f, Math.round(p.shap[f] * 1e4) / 1e4]));
  q.insertPred.run(id, userId, createdAt, label, opts.source ?? 'single', JSON.stringify(input),
    p.probability, p.band, p.willBuy ? 1 : 0, JSON.stringify(p.drivers), JSON.stringify(shap),
    opts.batchId ?? null);
  return { id, createdAt, label, source: opts.source ?? 'single', batchId: opts.batchId ?? null, batchName: opts.batchName ?? null, input, probability: p.probability,
    band: p.band, willBuy: p.willBuy, drivers: p.drivers, shap, warnings: p.warnings };
}

function score(raw: unknown) {
  try {
    const input = normalizeInput((raw ?? {}) as Record<string, unknown>);
    return { input, prediction: predict(model, input) };
  } catch (e) {
    if (e instanceof InputError) throw new HttpError(422, 'invalid_input', { field: e.field, reason: e.code });
    throw e;
  }
}

// ------------------------------------------------------------------ routes
type Handler = (req: IncomingMessage, res: ServerResponse, params: string[]) => Promise<void> | void;
const routes: [string, RegExp, Handler][] = [];
const route = (method: string, path: string, h: Handler) =>
  routes.push([method, new RegExp('^' + path.replace(/:\w+/g, '([\\w-]+)') + '$'), h]);

const healthHandler: Handler = (_req, res) => {
  db.prepare('SELECT 1').get();
  send(res, 200, {
    ok: true,
    status: 'alive',
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    model: model.meta.modelName,
    version: model.meta.version,
  });
};

route('GET', '/api/health', healthHandler);
route('GET', '/api/ping', healthHandler);

route('POST', '/api/auth/signup', async (req, res) => {
  rateLimit('signup:' + clientIp(req), 10, 3600e3);
  const b = await readJson(req);
  const email = String(b.email ?? '').trim().toLowerCase();
  const name = String(b.name ?? '').trim().slice(0, 60);
  const password = String(b.password ?? '');
  if (!name) throw new HttpError(422, 'name_required');
  if (!EMAIL_RE.test(email)) throw new HttpError(422, 'email_invalid');
  if (password.length < 8 || password.length > 200) throw new HttpError(422, 'password_weak');
  if (q.userByEmail.get(email)) throw new HttpError(409, 'email_taken');
  const id = randomUUID();
  q.insertUser.run(id, email, name, await hashPassword(password), 0, Date.now());
  createSession(res, id);
  send(res, 201, { user: publicUser(q.userById.get(id) as unknown as User) });
});

route('POST', '/api/auth/login', async (req, res) => {
  const b = await readJson(req);
  const email = String(b.email ?? '').trim().toLowerCase();
  rateLimit('login:' + clientIp(req), 30, 900e3);
  rateLimit('login:' + email, 8, 900e3);
  const u = q.userByEmail.get(email) as unknown as (User & { pass: string }) | undefined;
  const ok = await verifyPassword(String(b.password ?? ''), u?.pass ?? DUMMY_HASH);
  if (!u || !ok || u.guest) throw new HttpError(401, 'bad_credentials');
  createSession(res, u.id);
  send(res, 200, { user: publicUser(u) });
});

route('POST', '/api/auth/guest', async (req, res) => {
  if (!ALLOW_GUEST) throw new HttpError(403, 'guest_disabled');
  rateLimit('guest:' + clientIp(req), 20, 3600e3);
  await readJson(req);
  const id = randomUUID();
  q.insertUser.run(id, `guest-${id}@guest.local`, 'Guest', 'x$x$x', 1, Date.now());
  createSession(res, id, GUEST_DAYS);
  send(res, 201, { user: publicUser(q.userById.get(id) as unknown as User) });
});

route('POST', '/api/auth/logout', async (req, res) => {
  const token = parseCookies(req)[COOKIE];
  if (token) q.deleteSession.run(sha256(token));
  setSessionCookie(res, '', 0);
  send(res, 200, { ok: true });
});

route('GET', '/api/auth/me', (req, res) => send(res, 200, { user: publicUser(requireUser(req)) }));

route('PATCH', '/api/auth/me', async (req, res) => {
  const u = requireUser(req);
  const b = await readJson(req);
  const name = String(b.name ?? '').trim().slice(0, 60);
  if (!name) throw new HttpError(422, 'name_required');
  q.updateName.run(name, u.id);
  send(res, 200, { user: publicUser(q.userById.get(u.id) as unknown as User) });
});

route('DELETE', '/api/auth/me', (req, res) => {
  const u = requireUser(req);
  q.deleteUser.run(u.id);
  setSessionCookie(res, '', 0);
  send(res, 200, { ok: true });
});

route('POST', '/api/predict', async (req, res) => {
  // stateless scoring, no account needed (rate limited)
  rateLimit('predict:' + clientIp(req), 600, 60e3);
  const b = await readJson(req);
  const { input, prediction } = score(b.input ?? b);
  send(res, 200, { input, ...prediction });
});

route('GET', '/api/predictions', (req, res) => {
  const u = requireUser(req);
  const limit = Math.min(20000, Math.max(1, Number(new URL(req.url!, 'http://x').searchParams.get('limit')) || 500));
  send(res, 200, { items: (q.listPred.all(u.id, limit) as unknown as Row[]).map(toRecord) });
});

route('POST', '/api/predictions', async (req, res) => {
  const u = requireUser(req);
  const b = await readJson(req);
  const label = cleanTag(b.label);
  if (!label) throw new HttpError(422, 'label_required');
  if (q.labelTaken.get(u.id, label, String(b.id ?? ''))) throw new HttpError(409, 'label_taken');
  const { input, prediction } = score(b.input);
  send(res, 201, { item: store(u.id, input, prediction, { id: b.id, label, createdAt: b.createdAt, source: 'single' }) });
});

route('POST', '/api/predictions/batch', async (req, res) => {
  const u = requireUser(req);
  const b = await readJson(req);
  const rows = Array.isArray(b.rows) ? b.rows : [];
  if (!rows.length) throw new HttpError(422, 'empty_batch');
  if (rows.length > MAX_BATCH) throw new HttpError(413, 'batch_too_large', { max: MAX_BATCH });
  const items: unknown[] = [];
  const errors: { row: number; field: string; reason: string }[] = [];
  const batchId = randomUUID();
  const batchName = typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 120) : null;
  const at = Date.now();
  db.exec('BEGIN');
  q.insertBatch.run(batchId, u.id, batchName, at, 0);
  try {
    rows.forEach((r: any, i: number) => {
      try {
        const { input, prediction } = score(r.input ?? r);
        items.push(store(u.id, input, prediction, { label: r.label ?? `Row ${i + 1}`, source: 'batch', batchId, batchName, createdAt: at }));
      } catch (e) {
        if (e instanceof HttpError && e.extra) errors.push({ row: i + 1, ...(e.extra as { field: string; reason: string }) });
        else throw e;
      }
    });
    if (!items.length) throw new HttpError(422, 'empty_batch', { errors });
    q.setBatchCount.run(items.length, batchId);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  send(res, 201, { saved: items.length, errors, batchId });
});

route('PATCH', '/api/predictions/:id', async (req, res, [id]) => {
  const u = requireUser(req);
  const b = await readJson(req);
  let changed = 0;
  if ('outcome' in b) {
    const o = b.outcome === 1 || b.outcome === 0 ? b.outcome : null;
    changed += Number(q.setOutcome.run(o, id, u.id).changes);
  }
  if ('label' in b) {
    const label = cleanTag(b.label);
    const row = q.predBatch.get(id, u.id) as { batch_id: string | null } | undefined;
    if (!row) throw new HttpError(404, 'not_found');
    // single visitors keep a required, unique tag; rows from a file may be renamed freely
    if (!row.batch_id) {
      if (!label) throw new HttpError(422, 'label_required');
      if (q.labelTaken.get(u.id, label, id)) throw new HttpError(409, 'label_taken');
    }
    changed += Number(q.setLabel.run(label, id, u.id).changes);
  }
  if (!changed) throw new HttpError(404, 'not_found');
  send(res, 200, { ok: true });
});

route('PATCH', '/api/batches/:id', async (req, res, [id]) => {
  const u = requireUser(req);
  const b = await readJson(req);
  const name = typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 120) : null;
  if (!q.renameBatch.run(name, id, u.id).changes) throw new HttpError(404, 'not_found');
  send(res, 200, { ok: true, name });
});

route('DELETE', '/api/predictions/:id', (req, res, [id]) => {
  const u = requireUser(req);
  const r = q.deletePred.run(id, u.id);
  if (!r.changes) throw new HttpError(404, 'not_found');
  send(res, 200, { ok: true });
});

route('DELETE', '/api/batches/:id', (req, res, [id]) => {
  const u = requireUser(req);
  db.exec('BEGIN');
  const rows = q.deleteBatchRows.run(id, u.id).changes;
  const batch = q.deleteBatch.run(id, u.id).changes;
  db.exec('COMMIT');
  if (!rows && !batch) throw new HttpError(404, 'not_found');
  send(res, 200, { ok: true, deleted: Number(rows) });
});

route('DELETE', '/api/predictions', (req, res) => {
  const u = requireUser(req);
  q.clearPred.run(u.id);
  q.clearBatches.run(u.id);
  send(res, 200, { ok: true });
});

route('GET', '/api/stats', (req, res) => {
  const u = requireUser(req);
  const rows = q.statsRows.all(u.id) as unknown as { created_at: number; probability: number; band: string; drivers: string }[];
  const bands = { high: 0, medium: 0, low: 0 } as Record<string, number>;
  const drivers: Record<string, number> = {};
  const days = 14;
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const startMs = start.getTime() - (days - 1) * 864e5;
  const daily = Array.from({ length: days }, (_, i) => ({ day: startMs + i * 864e5, count: 0, avg: 0 }));
  let sum = 0;
  for (const r of rows) {
    bands[r.band]++;
    sum += r.probability;
    for (const d of JSON.parse(r.drivers)) drivers[d.feature] = (drivers[d.feature] ?? 0) + 1;
    const i = Math.floor((r.created_at - startMs) / 864e5);
    if (i >= 0 && i < days) { daily[i].count++; daily[i].avg += r.probability; }
  }
  for (const d of daily) d.avg = d.count ? d.avg / d.count : 0;
  send(res, 200, {
    total: rows.length,
    avgProbability: rows.length ? sum / rows.length : 0,
    likely: rows.filter((r) => r.probability >= model.meta.threshold).length,
    bands, daily,
    topDrivers: Object.entries(drivers).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([feature, count]) => ({ feature, count })),
  });
});

// ------------------------------------------------------------------ static files
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.bin': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2', '.webp': 'image/webp', '.csv': 'text/csv; charset=utf-8',
};

const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "connect-src 'self'", "worker-src 'self'", "manifest-src 'self'", "font-src 'self'",
  "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'", "object-src 'none'",
].join('; ');

function securityHeaders(res: ServerResponse) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  if (COOKIE_SECURE) res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
}

function serveStatic(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url!, 'http://x');
  let rel = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  let file = join(DIST, rel);
  if (!file.startsWith(DIST)) throw new HttpError(400, 'bad_path');
  let isFile = existsSync(file) && statSync(file).isFile();
  if (!isFile) {
    // SPA fallback for navigations; real 404 for missing assets
    if (extname(rel) && !rel.endsWith('.html')) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not found');
    }
    rel = '/index.html';
    file = join(DIST, rel);
    isFile = existsSync(file);
    if (!isFile) {
      res.writeHead(503, { 'Content-Type': 'text/plain' });
      return res.end('App not built. Run: npm run build');
    }
  }
  const st = statSync(file);
  const etag = `"${st.size.toString(36)}-${st.mtimeMs.toString(36)}"`;
  const immutable = rel.startsWith('/assets/');
  res.setHeader('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
  res.setHeader('ETag', etag);
  res.setHeader('Vary', 'Accept-Encoding');
  res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
  if (rel.endsWith('.html')) res.setHeader('Content-Security-Policy', CSP);
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304);
    return res.end();
  }
  const accept = String(req.headers['accept-encoding'] ?? '');
  let path = file;
  if (accept.includes('br') && existsSync(file + '.br')) { path = file + '.br'; res.setHeader('Content-Encoding', 'br'); }
  else if (accept.includes('gzip') && existsSync(file + '.gz')) { path = file + '.gz'; res.setHeader('Content-Encoding', 'gzip'); }
  res.setHeader('Content-Length', statSync(path).size);
  res.writeHead(200);
  if (req.method === 'HEAD') return res.end();
  createReadStream(path).pipe(res);
}

// ------------------------------------------------------------------ server
const server = createServer(async (req, res) => {
  securityHeaders(res);
  const url = new URL(req.url ?? '/', 'http://x');
  const method = req.method ?? 'GET';
  try {
    if (url.pathname.startsWith('/api/')) {
      // CSRF defence in depth: cookies are SameSite=Lax and every write needs JSON + same origin
      if (method !== 'GET' && method !== 'HEAD') {
        const origin = req.headers.origin;
        if (origin && new URL(origin).host !== req.headers.host) throw new HttpError(403, 'bad_origin');
      }
      for (const [m, re, h] of routes) {
        const match = (m === method || (m === 'GET' && method === 'HEAD')) && re.exec(url.pathname);
        if (match) return await h(req, res, match.slice(1));
      }
      throw new HttpError(404, 'not_found');
    }
    if ((method === 'GET' || method === 'HEAD') && (url.pathname === '/health' || url.pathname === '/healthz')) {
      return await healthHandler(req, res, []);
    }
    if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'method_not_allowed');
    serveStatic(req, res);
  } catch (e) {
    if (e instanceof HttpError) {
      if (e.status === 429) res.setHeader('Retry-After', String((e.extra as any)?.retryAfter ?? 60));
      return send(res, e.status, { error: e.code, ...e.extra });
    }
    console.error(e);
    if (!res.headersSent) send(res, 500, { error: 'server_error' });
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`ShopIntent AI → http://localhost:${PORT}  (model: ${model.meta.modelName}, ${model.meta.nTrees} trees)`);
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    server.close();
    db.close();
    process.exit(0);
  });
}
