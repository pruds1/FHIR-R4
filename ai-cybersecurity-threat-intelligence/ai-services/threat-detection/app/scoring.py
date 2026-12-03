"""Risk scoring: 0-100 score, 0-1 confidence, and factors whose points add up to the score."""
from __future__ import annotations

from dataclasses import dataclass, field

from app.rules import SEVERITY_POINTS, Rule

RULE_CAP = 60.0
XGB_MAX_POINTS = 40.0
FOREST_MAX_POINTS = 25.0
XGB_AGREE_AT = 0.5
FOREST_AGREE_AT = 0.5


@dataclass
class Factor:
    name: str
    value: float | int | str
    contribution: float
    description: str


@dataclass
class Assessment:
    risk_score: int
    confidence: float
    severity: str
    classification: str
    factors: list[Factor] = field(default_factory=list)
    detectors: list[str] = field(default_factory=list)


def severity_for(score: int) -> str:
    if score >= 85:
        return "CRITICAL"
    if score >= 65:
        return "HIGH"
    if score >= 40:
        return "MEDIUM"
    if score >= 15:
        return "LOW"
    return "INFO"


def assess(rule_hits: list[Rule], xgb_probability: float | None, forest_strength: float | None) -> Assessment:
    """Combines detector outputs. A prediction is an ALERT or SUSPICIOUS_ACTIVITY, never a verified incident."""
    parts: list[Factor] = []
    detectors: list[str] = []

    if rule_hits:
        raw = min(RULE_CAP, sum(SEVERITY_POINTS[rule.severity] for rule in rule_hits))
        parts.append(Factor("rules", ",".join(rule.name for rule in rule_hits), raw,
                            "Detection rules that matched this event."))
        detectors.append("RULE")
    if xgb_probability is not None and xgb_probability > 0:
        parts.append(Factor("xgboost_probability", round(xgb_probability, 3), xgb_probability * XGB_MAX_POINTS,
                            "Supervised model probability that the event resembles known attack patterns."))
        if xgb_probability >= XGB_AGREE_AT:
            detectors.append("XGBOOST")
    if forest_strength is not None and forest_strength > 0:
        parts.append(Factor("isolation_forest_anomaly", round(forest_strength, 3), forest_strength * FOREST_MAX_POINTS,
                            "How unusual the event is compared with normal behaviour."))
        if forest_strength >= FOREST_AGREE_AT:
            detectors.append("ISOLATION_FOREST")

    total = sum(part.contribution for part in parts)
    score = int(round(min(100.0, total)))
    if total > 100.0:  # scale so the listed points still add up to the score
        factor = score / total
        for part in parts:
            part.contribution *= factor
    rounded = [round(part.contribution) for part in parts]
    if parts:
        rounded[rounded.index(max(rounded))] += score - sum(rounded)
        for part, points in zip(parts, rounded):
            part.contribution = float(points)

    agreeing = len(detectors)
    confidence = round(min(1.0, 0.25 + 0.25 * agreeing), 3) if agreeing else 0.2 if score else 0.0
    classification = "SUSPICIOUS_ACTIVITY" if agreeing >= 2 else "ALERT"
    return Assessment(score, confidence, severity_for(score), classification, parts, detectors)
