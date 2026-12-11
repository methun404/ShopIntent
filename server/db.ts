/**
 * ShopIntent AI — SQLite database (Node's built-in node:sqlite, no extra dependency).
 *
 * File:   $DATA_DIR/shopintent.db  (default app/data/shopintent.db)
 * Schema: versioned with PRAGMA user_version; each migration runs once, in order.
 *
 *   users        accounts (scrypt password hash; guest = temporary workspace)
 *   sessions     login sessions (only the SHA-256 of the token is stored)
 *   batches      one row per uploaded CSV file (name, row count)
 *   predictions  one row per checked visitor: inputs, result, SHAP, real outcome,
 *                and batch_id when it came from a file upload
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export function openDb(dataDir: string): DatabaseSync {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, 'shopintent.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  migrate(db);
  return db;
}

const hasColumn = (db: DatabaseSync, table: string, col: string) =>
  (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === col);

const MIGRATIONS: ((db: DatabaseSync) => void)[] = [
  // 1 — accounts, sessions, predictions
  (db) => db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      pass TEXT NOT NULL,
      guest INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS predictions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      label TEXT,
      source TEXT NOT NULL DEFAULT 'single',
      input TEXT NOT NULL,
      probability REAL NOT NULL,
      band TEXT NOT NULL,
      will_buy INTEGER NOT NULL,
      drivers TEXT NOT NULL,
      shap TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pred_user_time ON predictions(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  `),
  // 2 — real outcome marked by the shop owner (1 bought, 0 didn't, NULL unknown)
  (db) => { if (!hasColumn(db, 'predictions', 'outcome')) db.exec('ALTER TABLE predictions ADD COLUMN outcome INTEGER'); },
  // 3 — file uploads as batches
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS batches (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT,
        created_at INTEGER NOT NULL,
        row_count INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_batches_user_time ON batches(user_id, created_at DESC);
    `);
    if (!hasColumn(db, 'predictions', 'batch_id')) db.exec('ALTER TABLE predictions ADD COLUMN batch_id TEXT REFERENCES batches(id) ON DELETE CASCADE');
    db.exec('CREATE INDEX IF NOT EXISTS idx_pred_batch ON predictions(batch_id)');
    // older databases: upload rows without a batch get one per user and day
    db.exec(`UPDATE predictions SET batch_id = 'legacy-' || user_id || '-' || date(created_at / 1000, 'unixepoch')
             WHERE source = 'batch' AND batch_id IS NULL`);
    const nameCol = hasColumn(db, 'predictions', 'batch_name') ? 'MAX(batch_name)' : 'NULL';
    db.exec(`INSERT OR IGNORE INTO batches (id, user_id, name, created_at, row_count)
             SELECT batch_id, user_id, ${nameCol}, MIN(created_at), COUNT(*) FROM predictions
             WHERE batch_id IS NOT NULL GROUP BY batch_id, user_id`);
  },
];

function migrate(db: DatabaseSync) {
  let version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  while (version < MIGRATIONS.length) {
    db.exec('BEGIN');
    try {
      MIGRATIONS[version](db);
      version++;
      db.exec(`PRAGMA user_version = ${version}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}

export function queries(db: DatabaseSync) {
  return {
    userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    userById: db.prepare('SELECT id, email, name, guest, created_at FROM users WHERE id = ?'),
    insertUser: db.prepare('INSERT INTO users (id, email, name, pass, guest, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
    updateName: db.prepare('UPDATE users SET name = ? WHERE id = ?'),
    deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
    insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'),
    session: db.prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?'),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),

    insertPred: db.prepare(`INSERT OR IGNORE INTO predictions
      (id, user_id, created_at, label, source, input, probability, band, will_buy, drivers, shap, batch_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    listPred: db.prepare(`SELECT p.*, b.name AS batch_name FROM predictions p
      LEFT JOIN batches b ON b.id = p.batch_id
      WHERE p.user_id = ? ORDER BY p.created_at DESC LIMIT ?`),
    deletePred: db.prepare('DELETE FROM predictions WHERE id = ? AND user_id = ?'),
    setOutcome: db.prepare('UPDATE predictions SET outcome = ? WHERE id = ? AND user_id = ?'),
    setLabel: db.prepare('UPDATE predictions SET label = ? WHERE id = ? AND user_id = ?'),
    // tags of single visitors are unique per user (case-insensitive, trimmed); file rows are not checked
    labelTaken: db.prepare(`SELECT id FROM predictions WHERE user_id = ? AND batch_id IS NULL
      AND lower(trim(label)) = lower(?) AND id != ? LIMIT 1`),
    predBatch: db.prepare('SELECT batch_id FROM predictions WHERE id = ? AND user_id = ?'),
    clearPred: db.prepare('DELETE FROM predictions WHERE user_id = ?'),
    statsRows: db.prepare('SELECT created_at, probability, band, drivers FROM predictions WHERE user_id = ?'),

    insertBatch: db.prepare('INSERT INTO batches (id, user_id, name, created_at, row_count) VALUES (?, ?, ?, ?, ?)'),
    setBatchCount: db.prepare('UPDATE batches SET row_count = ? WHERE id = ?'),
    renameBatch: db.prepare('UPDATE batches SET name = ? WHERE id = ? AND user_id = ?'),
    deleteBatchRows: db.prepare('DELETE FROM predictions WHERE batch_id = ? AND user_id = ?'),
    deleteBatch: db.prepare('DELETE FROM batches WHERE id = ? AND user_id = ?'),
    clearBatches: db.prepare('DELETE FROM batches WHERE user_id = ?'),
  };
}
