// Starts the app with an empty database. The current database is moved (not deleted) to data/backups/.
// Stop the server first:  npm run db:reset   then   npm start
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dir = resolve(process.env.DATA_DIR ?? join(import.meta.dirname, '..', 'data'));
const file = join(dir, 'shopintent.db');
if (!existsSync(file)) {
  console.log('No database yet — nothing to reset.');
  process.exit(0);
}
const backups = join(dir, 'backups');
mkdirSync(backups, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
for (const ext of ['', '-wal', '-shm']) {
  if (existsSync(file + ext)) renameSync(file + ext, join(backups, `shopintent-${stamp}.db${ext}`));
}
console.log(`Old database moved to ${join(backups, `shopintent-${stamp}.db`)}`);
console.log('A new, empty database is created the next time the server starts.');
