// Lazily loads the engine + model weights (cached by the service worker for offline use).
import { loadModel as build, type Model } from '../engine/engine.ts';

let promise: Promise<Model> | null = null;
let ready: Model | null = null;

export function loadModel(): Promise<Model> {
  if (!promise) {
    promise = (async () => {
      const [meta, bin] = await Promise.all([
        fetch('/model/model.json').then((r) => r.json()),
        fetch('/model/model.bin').then((r) => r.arrayBuffer()),
      ]);
      ready = build(meta, bin);
      return ready;
    })();
    promise.catch(() => (promise = null));
  }
  return promise;
}

export const modelIfReady = () => ready;

let insights: Promise<any> | null = null;
export const loadInsights = () => (insights ??= fetch('/model/insights.json').then((r) => r.json()));
