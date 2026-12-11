/**
 * ShopIntent inference engine.
 *
 * Runs the exported XGBoost model (1240 depth-3 trees, 9 app inputs → 20 encoded columns)
 * and computes exact path-dependent TreeSHAP, the same algorithm XGBoost uses for
 * `pred_contribs=True`. Shared by the browser (offline predictions) and the Node server.
 * `npm run verify:model` checks it against values produced by XGBoost itself.
 *
 * Only erasable TypeScript syntax is used so Node can run this file directly.
 */

export const FEATURES = [
  'ProductRelated',
  'ProductRelated_Duration',
  'BounceRates',
  'ExitRates',
  'PageValues',
  'Month',
  'VisitorType',
  'Weekend',
  'SpecialDay',
] as const;

export type Feature = (typeof FEATURES)[number];
export type Month = 'Jan' | 'Feb' | 'Mar' | 'Apr' | 'May' | 'Jun' | 'Jul' | 'Aug' | 'Sep' | 'Oct' | 'Nov' | 'Dec';
export type VisitorType = 'Returning' | 'New' | 'Other';

export interface VisitorInput {
  ProductRelated: number;
  ProductRelated_Duration: number;
  BounceRates: number;
  ExitRates: number;
  PageValues: number;
  Month: Month;
  VisitorType: VisitorType;
  Weekend: boolean;
  SpecialDay: number;
}

export interface ModelMeta {
  version: string;
  modelName: string;
  nTrees: number;
  nNodes: number;
  baseMargin: number;
  threshold: number;
  features: string[];
  numFeatures: string[];
  catFeatures: string[];
  categories: Record<string, string[]>;
  encoded: string[];
  trainMedians: Record<string, number>;
  bestParams: Record<string, number>;
  validationMetrics: Record<string, number>;
  testMetrics: Record<string, number>;
  versions: Record<string, string>;
}

export interface Model {
  meta: ModelMeta;
  cond: Float32Array;
  cover: Float32Array;
  left: Int16Array;
  right: Int16Array;
  feat: Int8Array;
  offsets: Uint32Array;
  bias: number;
  /** encoded column → index into FEATURES (one-hot columns merge back to their input) */
  colToFeature: Int8Array;
}

export type Band = 'high' | 'medium' | 'low';

export interface Driver {
  feature: Feature;
  shap: number;
  /** 'high' | 'low' for numeric inputs; the raw value for categorical ones */
  level: string;
}

export interface Prediction {
  probability: number;
  margin: number;
  willBuy: boolean;
  band: Band;
  bias: number;
  shap: Record<Feature, number>;
  drivers: Driver[];
  warnings: string[];
}

export const MONTHS: Month[] = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const VISITOR_CODES: Record<VisitorType, string> = {
  Returning: 'Returning_Visitor',
  New: 'New_Visitor',
  Other: 'Other',
};

/** Allowed ranges; used for validation in the UI, API and CSV import. */
export const LIMITS: Record<Exclude<Feature, 'Month' | 'VisitorType' | 'Weekend'>, [number, number]> = {
  ProductRelated: [0, 1000],
  ProductRelated_Duration: [0, 100000],
  BounceRates: [0, 0.2],
  ExitRates: [0, 0.2],
  PageValues: [0, 500],
  SpecialDay: [0, 1],
};

export function loadModel(meta: ModelMeta, buffer: ArrayBuffer): Model {
  const N = meta.nNodes;
  const T = meta.nTrees;
  let o = 0;
  const cond = new Float32Array(buffer, o, N); o += N * 4;
  const cover = new Float32Array(buffer, o, N); o += N * 4;
  const left = new Int16Array(buffer, o, N); o += N * 2;
  const right = new Int16Array(buffer, o, N); o += N * 2;
  const feat = new Int8Array(buffer, o, N); o += N;
  const counts = new Uint8Array(buffer, o, T); o += T;
  if (o !== buffer.byteLength) throw new Error(`model.bin size mismatch (${o} != ${buffer.byteLength})`);

  const offsets = new Uint32Array(T + 1);
  for (let t = 0; t < T; t++) offsets[t + 1] = offsets[t] + counts[t];

  const colToFeature = new Int8Array(meta.encoded.length);
  meta.encoded.forEach((name, j) => {
    const cat = meta.catFeatures.find((c) => name.startsWith(c + '_'));
    colToFeature[j] = FEATURES.indexOf((cat ?? name) as Feature);
  });

  const model: Model = { meta, cond, cover, left, right, feat, offsets, bias: 0, colToFeature };
  // Expected value of the model (SHAP base value) = base margin + Σ cover-weighted tree means.
  let bias = meta.baseMargin;
  for (let t = 0; t < T; t++) bias += nodeMean(model, offsets[t], 0);
  model.bias = bias;
  return model;
}

function nodeMean(m: Model, base: number, n: number): number {
  const i = base + n;
  if (m.left[i] === -1) return m.cond[i];
  const l = base + m.left[i];
  const r = base + m.right[i];
  return (nodeMean(m, base, m.left[i]) * m.cover[l] + nodeMean(m, base, m.right[i]) * m.cover[r]) / m.cover[i];
}

/** Coerce loosely-typed values (CSV, forms, API) into a validated VisitorInput. */
export function normalizeInput(raw: Record<string, unknown>): VisitorInput {
  const num = (k: keyof typeof LIMITS): number => {
    const v = Number(raw[k]);
    if (raw[k] === '' || raw[k] == null || !Number.isFinite(v)) throw new InputError(k, 'required');
    const [lo, hi] = LIMITS[k];
    if (v < lo || v > hi) throw new InputError(k, `range:${lo}:${hi}`);
    return v;
  };
  const monthRaw = String(raw.Month ?? '').trim().toLowerCase().slice(0, 3);
  const month = MONTHS.find((m) => m.toLowerCase() === monthRaw);
  if (!month) throw new InputError('Month', 'required');
  const vt = String(raw.VisitorType ?? '').trim().toLowerCase();
  const visitor: VisitorType = vt.startsWith('return') ? 'Returning' : vt.startsWith('new') ? 'New' : 'Other';
  const w = raw.Weekend;
  const weekend =
    typeof w === 'string' ? ['yes', 'y', 'true', '1'].includes(w.trim().toLowerCase()) : Boolean(w);
  return {
    ProductRelated: num('ProductRelated'),
    ProductRelated_Duration: num('ProductRelated_Duration'),
    BounceRates: num('BounceRates'),
    ExitRates: num('ExitRates'),
    PageValues: num('PageValues'),
    Month: month,
    VisitorType: visitor,
    Weekend: weekend,
    SpecialDay: num('SpecialDay'),
  };
}

export class InputError extends Error {
  field: string;
  code: string;
  constructor(field: string, code: string) {
    super(`${field}: ${code}`);
    this.field = field;
    this.code = code;
  }
}

/** One-hot encode exactly as the notebook's ColumnTransformer (unknown categories → all zeros). */
export function encode(m: Model, x: VisitorInput): Float32Array {
  const v = new Float32Array(m.meta.encoded.length);
  m.meta.encoded.forEach((name, j) => {
    switch (name) {
      case 'Weekend':
        v[j] = x.Weekend ? 1 : 0;
        break;
      case 'ProductRelated':
      case 'ProductRelated_Duration':
      case 'BounceRates':
      case 'ExitRates':
      case 'PageValues':
      case 'SpecialDay':
        v[j] = x[name];
        break;
      default:
        if (name.startsWith('Month_')) v[j] = name === `Month_${x.Month}` ? 1 : 0;
        else if (name.startsWith('VisitorType_')) v[j] = name === `VisitorType_${VISITOR_CODES[x.VisitorType]}` ? 1 : 0;
    }
  });
  return v;
}

export const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/** Fast path: margin only (used by sweeps / what-if curves). */
export function margin(m: Model, v: Float32Array): number {
  const { cond, left, right, feat, offsets } = m;
  let s = m.meta.baseMargin;
  for (let t = 0, T = m.meta.nTrees; t < T; t++) {
    const base = offsets[t];
    let n = 0;
    while (left[base + n] !== -1) {
      const i = base + n;
      n = v[feat[i]] < cond[i] ? left[i] : right[i];
    }
    s += cond[base + n];
  }
  return s;
}

export function probability(m: Model, x: VisitorInput): number {
  return sigmoid(margin(m, encode(m, x)));
}

// ------------------------------------------------------------------ TreeSHAP
// Path-dependent TreeSHAP (Lundberg et al. 2020, Algorithm 2), ported from shap/xgboost.
const MAXP = 512;
const pFeat = new Int32Array(MAXP);
const pZero = new Float64Array(MAXP);
const pOne = new Float64Array(MAXP);
const pW = new Float64Array(MAXP);

function extendPath(p: number, d: number, zero: number, one: number, f: number) {
  pFeat[p + d] = f;
  pZero[p + d] = zero;
  pOne[p + d] = one;
  pW[p + d] = d === 0 ? 1 : 0;
  for (let i = d - 1; i >= 0; i--) {
    pW[p + i + 1] += (one * pW[p + i] * (i + 1)) / (d + 1);
    pW[p + i] = (zero * pW[p + i] * (d - i)) / (d + 1);
  }
}

function unwindPath(p: number, d: number, idx: number) {
  const one = pOne[p + idx];
  const zero = pZero[p + idx];
  let next = pW[p + d];
  for (let i = d - 1; i >= 0; i--) {
    if (one !== 0) {
      const tmp = pW[p + i];
      pW[p + i] = (next * (d + 1)) / ((i + 1) * one);
      next = tmp - (pW[p + i] * zero * (d - i)) / (d + 1);
    } else {
      pW[p + i] = (pW[p + i] * (d + 1)) / (zero * (d - i));
    }
  }
  for (let i = idx; i < d; i++) {
    pFeat[p + i] = pFeat[p + i + 1];
    pZero[p + i] = pZero[p + i + 1];
    pOne[p + i] = pOne[p + i + 1];
  }
}

function unwoundSum(p: number, d: number, idx: number): number {
  const one = pOne[p + idx];
  const zero = pZero[p + idx];
  let next = pW[p + d];
  let total = 0;
  for (let i = d - 1; i >= 0; i--) {
    if (one !== 0) {
      const tmp = (next * (d + 1)) / ((i + 1) * one);
      total += tmp;
      next = pW[p + i] - (tmp * zero * (d - i)) / (d + 1);
    } else if (zero !== 0) {
      total += pW[p + i] / zero / ((d - i) / (d + 1));
    }
  }
  return total;
}

function shapRecurse(
  m: Model, base: number, v: Float32Array, phi: Float64Array,
  node: number, d: number, parentP: number, zero: number, one: number, f: number,
) {
  // each depth level gets its own copy of the path, laid out after the parent's
  const p = parentP + d + 1;
  for (let i = 0; i < d; i++) {
    pFeat[p + i] = pFeat[parentP + i];
    pZero[p + i] = pZero[parentP + i];
    pOne[p + i] = pOne[parentP + i];
    pW[p + i] = pW[parentP + i];
  }
  extendPath(p, d, zero, one, f);

  const i = base + node;
  if (m.left[i] === -1) {
    const leaf = m.cond[i];
    for (let k = 1; k <= d; k++) {
      const w = unwoundSum(p, d, k);
      phi[pFeat[p + k]] += w * (pOne[p + k] - pZero[p + k]) * leaf;
    }
    return;
  }
  const split = m.feat[i];
  const hot = v[split] < m.cond[i] ? m.left[i] : m.right[i];
  const cold = hot === m.left[i] ? m.right[i] : m.left[i];
  const w = m.cover[i];
  const hotZero = m.cover[base + hot] / w;
  const coldZero = m.cover[base + cold] / w;
  let inZero = 1;
  let inOne = 1;
  let dd = d;
  let k = 0;
  for (; k <= dd; k++) if (pFeat[p + k] === split) break;
  if (k !== dd + 1) {
    inZero = pZero[p + k];
    inOne = pOne[p + k];
    unwindPath(p, dd, k);
    dd -= 1;
  }
  shapRecurse(m, base, v, phi, hot, dd + 1, p, hotZero * inZero, inOne, split);
  shapRecurse(m, base, v, phi, cold, dd + 1, p, coldZero * inZero, 0, split);
}

/** SHAP values in log-odds, per encoded column (last entry = bias). */
export function shapEncoded(m: Model, v: Float32Array): Float64Array {
  const phi = new Float64Array(v.length + 1);
  for (let t = 0, T = m.meta.nTrees; t < T; t++) {
    shapRecurse(m, m.offsets[t], v, phi, 0, 0, 0, 1, 1, -1);
  }
  phi[v.length] = m.bias;
  return phi;
}

export function bandOf(p: number): Band {
  return p >= 0.7 ? 'high' : p >= 0.4 ? 'medium' : 'low';
}

export function predict(m: Model, x: VisitorInput, topK = 2): Prediction {
  const v = encode(m, x);
  const z = margin(m, v);
  const p = sigmoid(z);
  const phiEnc = shapEncoded(m, v);

  const shap = Object.fromEntries(FEATURES.map((f) => [f, 0])) as Record<Feature, number>;
  for (let j = 0; j < v.length; j++) shap[FEATURES[m.colToFeature[j]]] += phiEnc[j];

  const willBuy = p >= m.meta.threshold;
  // Same rule as predict_utils.py: strongest contributions that push toward the decision.
  const dir = willBuy ? 1 : -1;
  const ranked = [...FEATURES].sort((a, b) => Math.abs(shap[b]) - Math.abs(shap[a]));
  let chosen = ranked.filter((f) => dir * shap[f] > 0).slice(0, topK);
  if (!chosen.length) chosen = ranked.slice(0, topK);
  const drivers = chosen.map((f) => ({ feature: f, shap: shap[f], level: levelOf(m, f, x) }));

  const warnings: string[] = [];
  if (!m.meta.categories.Month.includes(x.Month)) warnings.push('month_unseen');

  return { probability: p, margin: z, willBuy, band: bandOf(p), bias: phiEnc[v.length], shap, drivers, warnings };
}

export function levelOf(m: Model, f: Feature, x: VisitorInput): string {
  if (f === 'Month') return x.Month;
  if (f === 'VisitorType') return x.VisitorType;
  if (f === 'Weekend') return x.Weekend ? 'weekend' : 'weekday';
  return (x[f] as number) > m.meta.trainMedians[f] ? 'high' : 'low';
}

/** Probability curve while sweeping one numeric input (what-if simulator). */
export function sweep(m: Model, x: VisitorInput, f: keyof typeof LIMITS, steps = 40, max?: number) {
  const [lo, hiLimit] = LIMITS[f];
  const hi = max ?? hiLimit;
  const v = encode(m, x);
  const j = m.meta.encoded.indexOf(f);
  const out: { x: number; p: number }[] = [];
  for (let s = 0; s <= steps; s++) {
    const val = lo + ((hi - lo) * s) / steps;
    v[j] = val;
    out.push({ x: val, p: sigmoid(margin(m, v)) });
  }
  return out;
}
