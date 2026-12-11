"""Export the tuned ShopSense XGBoost model for the ShopIntent AI app.

Reads ../../shopsense_tuned_model_bundle/shopsense_model.joblib (the 9-feature model
trained in the notebook) and writes:

  public/model/model.bin        trees as packed binary arrays (used by the TS engine)
  public/model/model.json       encoder layout, base score, metadata, metrics
  public/model/insights.json    evaluation tables, importance, Optuna history
  model/fixtures.json           reference predictions + SHAP from XGBoost itself,
                                used by `npm run verify:model` to prove the TS engine matches

Run with the exact library versions from the bundle's requirements.txt:
  python export_model.py
"""
from __future__ import annotations

import csv
import json
import os
import struct
import sys
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import xgboost as xgb

HERE = Path(__file__).resolve().parent
APP = HERE.parent
BUNDLE = APP.parent / "shopsense_tuned_model_bundle"
OUT = APP / "public" / "model"
OUT.mkdir(parents=True, exist_ok=True)

sys.path.insert(0, str(BUNDLE))
from predict_utils import prepare_input  # noqa: E402  (the notebook's own input mapping)

bundle = joblib.load(BUNDLE / "shopsense_model.joblib")
pipe = bundle["pipeline"]
prep = pipe.named_steps["prep"]
model = pipe.named_steps["model"]
booster = model.get_booster()
n_trees = model.best_iteration + 1  # sklearn predict_proba uses best_iteration under early stopping

encoded = [n.split("__", 1)[1] for n in prep.get_feature_names_out()]
num_features = list(prep.transformers_[0][2])
cat_features = list(prep.transformers_[1][2])
categories = {f: [str(c) for c in cats]
              for f, cats in zip(cat_features, prep.named_transformers_["cat"].categories_)}

# ---------------------------------------------------------------- trees -> binary
raw = json.loads(booster.save_raw("json"))
trees = raw["learner"]["gradient_booster"]["model"]["trees"][:n_trees]
base_score = float(raw["learner"]["learner_model_param"]["base_score"].strip("[]"))
base_margin = float(np.log(base_score / (1 - base_score)))

counts, conds, covers, lefts, rights, feats = [], [], [], [], [], []
for t in trees:
    n = int(t["tree_param"]["num_nodes"])
    if n > 255:
        raise SystemExit("tree too large for Uint8 node count")
    counts.append(n)
    left, right = t["left_children"], t["right_children"]
    for i in range(n):
        is_leaf = left[i] == -1
        # Leaves store their value in split_conditions; all trees share learning-rate scaling already.
        conds.append(t["split_conditions"][i])
        covers.append(t["sum_hessian"][i])
        lefts.append(left[i])
        rights.append(right[i])
        feats.append(-1 if is_leaf else t["split_indices"][i])
        if not is_leaf and not t["default_left"][i] in (0, 1):
            raise SystemExit("unexpected default_left")

N = len(conds)
blob = b"".join([
    struct.pack(f"<{N}f", *conds),
    struct.pack(f"<{N}f", *covers),
    struct.pack(f"<{N}h", *lefts),
    struct.pack(f"<{N}h", *rights),
    struct.pack(f"<{N}b", *feats),
    struct.pack(f"<{len(counts)}B", *counts),
])
(OUT / "model.bin").write_bytes(blob)

meta = {
    "version": "2026.12.1",
    "project": "ShopIntent AI",
    "modelName": bundle["model_name"],
    "nTrees": n_trees,
    "nNodes": N,
    "baseMargin": base_margin,
    "threshold": bundle["threshold"],
    "features": bundle["features"],
    "numFeatures": num_features,
    "catFeatures": cat_features,
    "categories": categories,
    "encoded": encoded,
    "trainMedians": bundle["train_medians"],
    "bestParams": bundle["best_params"],
    "validationMetrics": bundle["validation_metrics"],
    "testMetrics": bundle["test_metrics"],
    "versions": bundle["versions"],
}
(OUT / "model.json").write_text(json.dumps(meta, indent=1))

# ---------------------------------------------------------------- insights
def read_table(name):
    with open(BUNDLE / name, newline="") as f:
        rows = list(csv.reader(f))
    head = rows[0][1:]
    def num(v):
        try:
            return float(v)
        except ValueError:
            return v or None
    return [{"name": r[0], **{h: num(v) for h, v in zip(head, r[1:])}} for r in rows[1:]]

def optuna_history(name):
    df = pd.read_csv(BUNDLE / f"optuna_trials_{name}.csv")
    df = df[df["state"] == "COMPLETE"]
    return [{"trial": int(r.number), "value": round(float(r.value), 5)} for r in df.itertuples()]

insights = {
    "validation": read_table("validation_results.csv"),
    "test": read_table("test_results.csv"),
    "importance": read_table("feature_importance.csv"),
    "optuna": {k: optuna_history(k) for k in ["xgboost", "lightgbm", "random_forest"]},
    "cvBest": {r["name"]: r["CV ROC-AUC"] for r in read_table("best_hyperparameters.csv")},
    # Values below are printed in the notebook (sections 2, 7, 8.4, 8.5).
    "dataset": {"rows": 12330, "rowsAfterDedup": 11714, "train": 8199, "validation": 1757,
                "test": 1758, "purchaseRate": 0.1628, "rawFeatures": 17, "appFeatures": 9},
    "confusion": {"tn": 1404, "fp": 68, "fn": 106, "tp": 180},
    "interactions": [
        {"a": "Month", "b": "PageValues", "value": 0.2927},
        {"a": "PageValues", "b": "ProductRelated", "value": 0.0932},
        {"a": "Month", "b": "ProductRelated", "value": 0.0603},
        {"a": "ExitRates", "b": "PageValues", "value": 0.0489},
        {"a": "PageValues", "b": "ProductRelated_Duration", "value": 0.0488},
    ],
    "overfit": [
        {"split": "Train", "ROC-AUC": 0.9446, "PR-AUC": 0.7982, "Accuracy": 0.9085, "F1": 0.6961},
        {"split": "Validation", "ROC-AUC": 0.9253, "PR-AUC": 0.7619, "Accuracy": 0.9101, "F1": 0.7019},
        {"split": "Test", "ROC-AUC": 0.9223, "PR-AUC": 0.7353, "Accuracy": 0.9010, "F1": 0.6742},
    ],
    "spearman": 0.917,
}
(OUT / "insights.json").write_text(json.dumps(insights))

# ---------------------------------------------------------------- reference fixtures
rng = np.random.default_rng(7)
months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
samples = [
    {"ProductRelated": 25, "ProductRelated_Duration": 900, "BounceRates": 0.01, "ExitRates": 0.02,
     "PageValues": 15, "Month": "Nov", "VisitorType": "Returning", "Weekend": "No", "SpecialDay": 0},
    {"ProductRelated": 40, "ProductRelated_Duration": 1800, "BounceRates": 0.0, "ExitRates": 0.01,
     "PageValues": 60, "Month": "Nov", "VisitorType": "Returning", "Weekend": "No", "SpecialDay": 0},
    {"ProductRelated": 3, "ProductRelated_Duration": 40, "BounceRates": 0.15, "ExitRates": 0.18,
     "PageValues": 0, "Month": "Feb", "VisitorType": "New", "Weekend": "Yes", "SpecialDay": 0.6},
]
for _ in range(400):
    samples.append({
        "ProductRelated": int(rng.integers(0, 200)),
        "ProductRelated_Duration": round(float(rng.exponential(1200)), 3),
        "BounceRates": round(float(rng.uniform(0, 0.2)) * (rng.random() > 0.4), 5),
        "ExitRates": round(float(rng.uniform(0, 0.2)), 5),
        "PageValues": round(float(rng.exponential(25)) * (rng.random() > 0.5), 4),
        "Month": months[int(rng.integers(0, 12))],
        "VisitorType": ["Returning", "New", "Other"][int(rng.integers(0, 3))],
        "Weekend": ["Yes", "No"][int(rng.integers(0, 2))],
        "SpecialDay": float(rng.choice([0, 0, 0, 0.2, 0.4, 0.6, 0.8, 1.0])),
    })

X = pd.concat([prepare_input(bundle, s) for s in samples], ignore_index=True)
proba = pipe.predict_proba(X)[:, 1]
Xt = prep.transform(X)
contribs = booster.predict(xgb.DMatrix(Xt), pred_contribs=True, iteration_range=(0, n_trees))
fixtures = []
for s, p, c in zip(samples, proba, contribs):
    agg = {f: 0.0 for f in bundle["features"]}
    for j, name in enumerate(encoded):
        feat = next((cf for cf in cat_features if name.startswith(cf + "_")), name)
        agg[feat] += float(c[j])
    fixtures.append({"input": s, "probability": float(p), "shap": agg, "bias": float(c[-1])})
(HERE / "fixtures.json").write_text(json.dumps(fixtures))

size = os.path.getsize(OUT / "model.bin")
print(f"trees={n_trees} nodes={N} base_score={base_score:.6f} model.bin={size/1024:.1f} KB "
      f"fixtures={len(fixtures)}")
