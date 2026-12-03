"""Training and evaluation for Isolation Forest and XGBoost. Nothing here returns canned results."""
from __future__ import annotations

import json
import sys
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.metrics import confusion_matrix, f1_score, precision_score, recall_score, roc_auc_score
from sklearn.model_selection import train_test_split
from xgboost import XGBClassifier

from app.features import FEATURE_COLUMNS, build_features

_DATASETS = Path(__file__).resolve().parents[3] / "datasets"
if _DATASETS.exists() and str(_DATASETS) not in sys.path:
    sys.path.insert(0, str(_DATASETS))


@dataclass
class TrainedModels:
    version: str
    isolation_forest: IsolationForest
    xgboost: XGBClassifier
    metrics: dict
    dataset_hash: str
    seed: int


def _metrics(y_true, y_pred, y_prob) -> dict:
    matrix = confusion_matrix(y_true, y_pred, labels=[0, 1])
    return {
        "precision": float(precision_score(y_true, y_pred, zero_division=0)),
        "recall": float(recall_score(y_true, y_pred, zero_division=0)),
        "f1": float(f1_score(y_true, y_pred, zero_division=0)),
        "rocAuc": float(roc_auc_score(y_true, y_prob)) if len(set(y_true)) > 1 else None,
        "confusionMatrix": {"tn": int(matrix[0][0]), "fp": int(matrix[0][1]), "fn": int(matrix[1][0]), "tp": int(matrix[1][1])},
        "support": int(len(y_true)),
    }


def train(events: list[dict], labels: dict[str, str], seed: int = 42, dataset_hash: str = "") -> TrainedModels:
    frame = build_features(events)
    frame["label"] = frame["event_id"].map(lambda event_id: 0 if labels.get(event_id, "normal") == "normal" else 1)
    features = frame[FEATURE_COLUMNS].astype(float)
    target = frame["label"].to_numpy()

    x_train, x_test, y_train, y_test = train_test_split(features, target, test_size=0.25, random_state=seed, stratify=target)
    x_fit, x_val, y_fit, y_val = train_test_split(x_train, y_train, test_size=0.2, random_state=seed, stratify=y_train)

    positives = max(int(y_fit.sum()), 1)
    classifier = XGBClassifier(
        n_estimators=120,
        max_depth=4,
        learning_rate=0.1,
        subsample=0.9,
        random_state=seed,
        scale_pos_weight=(len(y_fit) - positives) / positives,
        eval_metric="logloss",
        n_jobs=1,
    )
    classifier.fit(x_fit, y_fit)

    forest = IsolationForest(n_estimators=200, contamination=0.02, random_state=seed, n_jobs=1)
    forest.fit(x_fit[y_fit == 0])  # learn "normal" only; labels are not used for this detector

    xgb_val = classifier.predict_proba(x_val)[:, 1]
    xgb_test = classifier.predict_proba(x_test)[:, 1]
    forest_test = forest.predict(x_test) == -1
    forest_score = -forest.score_samples(x_test)

    metrics = {
        "xgboost": {
            "validation": _metrics(y_val, (xgb_val >= 0.5).astype(int), xgb_val),
            "test": _metrics(y_test, (xgb_test >= 0.5).astype(int), xgb_test),
        },
        "isolationForest": {"test": _metrics(y_test, forest_test.astype(int), forest_score)},
        "split": {"train": int(len(y_fit)), "validation": int(len(y_val)), "test": int(len(y_test)), "positiveRate": float(target.mean())},
    }
    version = f"{datetime.now(timezone.utc):%Y%m%d%H%M%S}-{dataset_hash[:8] or 'nodata'}"
    return TrainedModels(version, forest, classifier, metrics, dataset_hash, seed)


def save(models: TrainedModels, directory: Path) -> Path:
    target = directory / models.version
    target.mkdir(parents=True, exist_ok=True)
    joblib.dump(models.isolation_forest, target / "isolation_forest.joblib")
    joblib.dump(models.xgboost, target / "xgboost.joblib")
    meta = {"version": models.version, "datasetHash": models.dataset_hash, "seed": models.seed, "metrics": models.metrics,
            "trainedAt": datetime.now(timezone.utc).isoformat()}
    (target / "metadata.json").write_text(json.dumps(meta, indent=2))
    return target


def load(directory: Path, version: str) -> TrainedModels:
    meta = json.loads((directory / version / "metadata.json").read_text())
    return TrainedModels(
        version=version,
        isolation_forest=joblib.load(directory / version / "isolation_forest.joblib"),
        xgboost=joblib.load(directory / version / "xgboost.joblib"),
        metrics=meta["metrics"],
        dataset_hash=meta["datasetHash"],
        seed=meta["seed"],
    )


def anomaly_strength(forest: IsolationForest, features) -> np.ndarray:
    """Maps IsolationForest scores to 0..1 where larger means more unusual."""
    raw = -forest.score_samples(features)
    return np.clip((raw - 0.4) / 0.3, 0.0, 1.0)
