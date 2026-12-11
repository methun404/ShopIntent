// Writes .br and .gz siblings for text assets in dist/ so the server streams them without CPU work.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync, constants } from 'node:zlib';

const exts = /\.(js|css|html|json|svg|webmanifest|bin|txt|csv)$/;
let saved = 0, files = 0;
function walk(dir: string) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!exts.test(name)) continue;
    const buf = readFileSync(p);
    if (buf.length < 1024) continue;
    const br = brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: buf.length } });
    writeFileSync(p + '.br', br);
    writeFileSync(p + '.gz', gzipSync(buf, { level: 9 }));
    saved += buf.length - br.length;
    files++;
  }
}
walk('dist');
console.log(`precompressed ${files} files, brotli saves ${(saved / 1024).toFixed(0)} KB`);
