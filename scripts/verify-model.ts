// Proves the TypeScript engine reproduces XGBoost: probability and per-input SHAP values
// for 403 sessions exported by model/export_model.py.
import { readFileSync } from 'node:fs';
import { loadModel, normalizeInput, predict, FEATURES } from '../src/engine/engine.ts';

const root = new URL('../', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('public/model/model.json', root), 'utf8'));
const bin = readFileSync(new URL('public/model/model.bin', root));
const model = loadModel(meta, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
const fixtures = JSON.parse(readFileSync(new URL('model/fixtures.json', root), 'utf8'));

let maxP = 0, maxS = 0, maxB = 0, agree = 0;
const t0 = performance.now();
for (const fx of fixtures) {
  const r = predict(model, normalizeInput(fx.input));
  maxP = Math.max(maxP, Math.abs(r.probability - fx.probability));
  maxB = Math.max(maxB, Math.abs(r.bias - fx.bias));
  for (const f of FEATURES) maxS = Math.max(maxS, Math.abs(r.shap[f] - fx.shap[f]));
  if ((r.probability >= 0.5) === (fx.probability >= 0.5)) agree++;
}
const ms = (performance.now() - t0) / fixtures.length;
console.log(`samples=${fixtures.length}  decisions agree=${agree}/${fixtures.length}`);
console.log(`max |Δprob|=${maxP.toExponential(2)}  max |ΔSHAP|=${maxS.toExponential(2)}  |Δbias|=${maxB.toExponential(2)}`);
console.log(`avg time per prediction incl. SHAP: ${ms.toFixed(2)} ms`);
const ex = predict(model, normalizeInput(fixtures[0].input));
console.log(`demo: p=${(ex.probability * 100).toFixed(1)}% drivers=${ex.drivers.map((d) => `${d.level} ${d.feature}`).join(', ')}`);
if (maxP > 1e-4 || maxS > 2e-3 || agree !== fixtures.length) { console.error('MISMATCH'); process.exit(1); }
console.log('OK — engine matches XGBoost');
