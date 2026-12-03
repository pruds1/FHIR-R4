"""Runs rules plus the loaded models over a batch of events and returns contract-shaped alerts."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from app.features import FEATURE_COLUMNS, build_features
from app.models import TrainedModels, anomaly_strength
from app.rules import DEFAULT_RULES, Rule, matching_rules
from app.scoring import assess

MIN_ALERT_SCORE = 40


def score_events(events: list[dict], models: TrainedModels | None, rules: list[Rule] | None = None,
                 min_score: int = MIN_ALERT_SCORE) -> list[dict]:
    frame = build_features(events)
    if frame.empty:
        return []
    xgb_probs = forest_strengths = None
    if models is not None:
        matrix = frame[FEATURE_COLUMNS].astype(float)
        xgb_probs = models.xgboost.predict_proba(matrix)[:, 1]
        forest_strengths = anomaly_strength(models.isolation_forest, matrix)

    alerts = []
    for position, row in frame.iterrows():
        hits = matching_rules(row, rules or DEFAULT_RULES)
        result = assess(
            hits,
            float(xgb_probs[position]) if xgb_probs is not None else None,
            float(forest_strengths[position]) if forest_strengths is not None else None,
        )
        if result.risk_score < min_score:
            continue
        alerts.append({
            "alertId": str(uuid.uuid4()),
            "detector": "RULE" if not result.detectors or result.detectors[0] == "RULE" else result.detectors[0],
            "detectors": result.detectors,
            "classification": result.classification,
            "severity": result.severity,
            "riskScore": result.risk_score,
            "confidence": result.confidence,
            "title": _title(row["event_type"], hits),
            "factors": [
                {"name": f.name, "value": f.value, "contribution": f.contribution, "description": f.description}
                for f in result.factors
            ],
            "eventIds": [row["event_id"]],
            "modelVersion": models.version if models else None,
            "createdAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        })
    return alerts


def _title(event_type: str, hits: list[Rule]) -> str:
    if hits:
        return f"{hits[0].name.replace('-', ' ')} ({event_type})"
    return f"Unusual {event_type.lower().replace('_', ' ')} activity"
