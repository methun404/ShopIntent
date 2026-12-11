# ShopIntent AI — purchase-intent PWA

Predicts whether a website visitor will buy. It explains the prediction with SHAP and recommends the next action. The app is an installable Progressive Web App that also works offline. It is built on the tuned **9-feature XGBoost** model from `ShopSense_Purchase_Tuning_Explainability .ipynb`.

```
Result:          Likely to purchase
Probability:     80%
Reason (SHAP):   High PageValues and visit in November
Recommendation:  No discount needed — keep checkout simple and show related products
```

## Run it

Requires Node ≥ 23.6 (built-in TypeScript + SQLite). No Python needed at runtime.

```bash
npm install
npm run build      # typecheck → Vite build → service worker → brotli/gzip precompression
npm start          # http://localhost:8787
```

| Script | What it does |
|---|---|
| `npm run verify:model` | Checks the TypeScript engine against 403 predictions + SHAP values produced by XGBoost itself |
| `npm run dev` | Vite dev server with HMR (proxies `/api` to `npm start` on :8787) |
| `npm run icons` | Regenerates all PWA/iOS icons from the SVG logo |

Server env vars: `PORT` (8787), `HOST`, `DATA_DIR` (`./data`), `ALLOW_GUEST` (`1`), `COOKIE_SECURE=1` behind HTTPS, `TRUST_PROXY=1` behind a reverse proxy.

**Deploy:** any Node host (Fly.io, Render, a VPS). Run `npm ci && npm run build && npm start` behind HTTPS with `COOKIE_SECURE=1`, and put `DATA_DIR` on a persistent volume. A service worker needs HTTPS, except on `localhost`.

## Analysis of the project files

| File | Findings |
|---|---|
| `ShopSense_…ipynb` | Part 2 of the project. Uses the 9 app inputs only (as required), a 70/15/15 stratified split with seed 42, and 11,714 rows after removing duplicates (12,330 raw). XGBoost, LightGBM and Random Forest are tuned with Optuna (TPE, 5-fold CV, pruning, early stopping). **XGBoost** is selected on CV ROC-AUC (0.9305). |
| `shopsense_model.joblib` | `Pipeline(ColumnTransformer → XGBClassifier)`: 7 numeric passthrough columns plus one-hot `Month` (10 levels) and `VisitorType` (3 levels), giving 20 encoded columns. Early-stopped at **1,240 trees**, max_depth 3. Threshold 0.5. |
| `model_info.json`, `*_results.csv` | Test results: ROC-AUC **0.922**, PR-AUC 0.735, accuracy 0.901, precision 0.726, recall 0.629, F1 0.674, Brier 0.073. The train/val/test gap is small (0.945 / 0.925 / 0.922 AUC), so overfitting is limited. |
| `feature_importance.csv` | `PageValues` dominates (mean \|SHAP\| 1.77), followed by `Month` (0.75) and `ExitRates` (0.26). `Weekend` and `SpecialDay` add almost nothing. SHAP and permutation rankings agree (Spearman 0.917). |
| `predict_utils.py` | Input mapping (month names, `Returning`→`Returning_Visitor`, Yes/No→1/0), SHAP drivers via merged one-hot columns, and the 70% / 40% recommendation bands. All of this is reproduced exactly in `src/engine/engine.ts`. |
| Caveats | **January and April never occur in training.** The one-hot encoder ignores them, so the app warns that month has no effect for those visits. Recall is 63%, so about a third of buyers are scored below 50%. The data comes from one retailer over one year. |

## Architecture

```
model/export_model.py      joblib → public/model/model.bin (221 KB, packed trees)
                                   → model.json (encoder layout, metrics) + insights.json
src/engine/engine.ts       XGBoost inference + exact path-dependent TreeSHAP in TypeScript
                           (~0.7 ms per prediction incl. SHAP; shared by browser and server)
server/server.ts           zero-dependency Node server: static files (precompressed, immutable
                           caching, CSP), cookie sessions (scrypt, hashed tokens, rate limits),
                           SQLite history, /api/predict, batch endpoint
src/                       Preact PWA — landing, sign-in/up/guest, dashboard, predict,
                           batch CSV, history, model insights, account
```

**Why the model runs in TypeScript.** Exporting the trees lets every prediction run on the device: it's instant, works offline, and the app is fully usable as an installed PWA. The server runs the same engine, so saved history is scored on the server rather than trusted from the client. `npm run verify:model` proves it matches XGBoost on 403 sessions (max |Δprobability| 3.5e-7, max |ΔSHAP| 2.8e-6, all decisions agree).

To retrain or replace the model, put the new bundle in `../shopsense_tuned_model_bundle/` and run `python model/export_model.py` with the bundle's `requirements.txt` versions (Python ≥ 3.12, `brew install libomp` on macOS). Then run `npm run verify:model && npm run build`.

## Design — Vantage theme (Hallmark)

The UI uses the **Vantage** theme from [Hallmark](https://github.com/Nutlope/hallmark) (MIT). The skill is imported at `.claude/skills/hallmark`.

- Blue-black paper and pale steel ink (OKLCH tokens in `src/styles/app.css`). **One lime signal** marks primary actions, likely buyers, "live" and switched-on states.
- **Geologica** light, with sharpened corners on headings, self-hosted (`src/styles/fonts.css`) so it works offline. Figures use tabular numbers with their units a step smaller.
- Flat panels with hairline frames marked only at their corners, 4 px radius, and no blur, glow or shadow. Labels are sentence case and never monospace.
- Hero: a point cloud of measured terrain (`src/components/PointCloud.tsx`). It turns once every two minutes, with a sweep every ~7 s and one lime "found" cluster. It stays clear of running text, pauses off screen, and shows a still frame for "Still" motion or reduced-motion settings.
- Light mode is a re-derived Vantage palette; the hue never moves.
- Native feel kept: tab bar, bottom sheets, view transitions, haptics, safe areas, offline mode, English / বাংলা.

## Database

SQLite, through Node's built-in `node:sqlite` (no extra dependency). The file is `data/shopintent.db`, or `$DATA_DIR/shopintent.db` if set; it is git-ignored. `server/db.ts` defines the schema and versioned migrations (`PRAGMA user_version`), which run automatically on start.

| Table | Contents |
|---|---|
| `users` | accounts; passwords hashed with scrypt; guest workspaces deleted after 7 days |
| `sessions` | login sessions; only a SHA-256 of the token is stored |
| `batches` | one row per uploaded CSV file (name, row count) |
| `predictions` | one row per checked visitor: inputs, result, SHAP, real outcome, `batch_id` for file uploads |

`npm run db:reset` (with the server stopped) moves the current database to `data/backups/`, and the next start creates an empty one. The browser keeps only an offline cache of the history; the server database is the source of truth.

## Business vs Expert mode

- **Business mode** (the default) shows plain language and decisions. Insights here are computed from the shop's own checked visitors: where the buyers are, best months, reaching sales pages, new vs returning, weekday vs weekend. Each card has a takeaway and an action. Gaps under 1.25× are reported as "no real difference" rather than turned into advice.
- **Accuracy on your own store:** in History, mark whether a visitor really bought. Insights then shows how often the AI was right on those visitors. This is stored in the `outcome` column via `PATCH /api/predictions/:id`.
- **Expert mode** (Account → View mode) keeps the full technical report: metrics, SHAP, model comparison, tuning and data.

## Verified

- Engine vs XGBoost: 403/403 decisions agree (`npm run verify:model`).
- Notebook demos reproduced: engaged returning 58%, high-value 80%, quick bounce 1%, with the same SHAP reasons.
- Headless Chrome: service worker activates and precaches 26 files including the model. **Offline**, the app opens, predicts and queues saves, which sync automatically on reconnect.
- Mobile (375 px) and desktop (1440 px): no horizontal overflow on any page.

