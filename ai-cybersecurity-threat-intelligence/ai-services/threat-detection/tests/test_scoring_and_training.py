import pytest

from app.detector import score_events
from app.models import save, train, load
from app.rules import DEFAULT_RULES
from app.scoring import assess


@pytest.mark.parametrize("probability,strength", [(0.0, 0.0), (0.3, 0.9), (0.95, 0.95), (1.0, 1.0), (0.6, 0.2)])
def test_factor_points_add_up_to_the_score(probability, strength):
    result = assess(list(DEFAULT_RULES[:3]), probability, strength)
    assert 0 <= result.risk_score <= 100
    assert sum(f.contribution for f in result.factors) == pytest.approx(result.risk_score, abs=0.5)
    assert 0.0 <= result.confidence <= 1.0


def test_nothing_is_ever_classified_as_a_verified_incident():
    result = assess(list(DEFAULT_RULES), 1.0, 1.0)
    assert result.classification in {"ALERT", "SUSPICIOUS_ACTIVITY"}
    assert result.classification == "SUSPICIOUS_ACTIVITY"  # three detectors agree


def test_a_single_detector_is_only_an_alert():
    assert assess([DEFAULT_RULES[0]], None, None).classification == "ALERT"


def test_no_signals_gives_a_zero_score():
    result = assess([], 0.0, 0.0)
    assert result.risk_score == 0 and result.factors == []


def test_rules_only_scoring_flags_the_brute_force_burst(dataset):
    events, labels, _ = dataset
    alerts = score_events(events, None, min_score=30)
    flagged = {eid for alert in alerts for eid in alert["eventIds"]}
    brute = {eid for eid, label in labels.items() if label == "brute_force"}
    assert flagged & brute


@pytest.fixture(scope="module")
def trained(dataset):
    events, labels, digest = dataset
    return train(events, labels, seed=42, dataset_hash=digest)


def test_training_reports_real_metrics(trained):
    test = trained.metrics["xgboost"]["test"]
    matrix = test["confusionMatrix"]
    assert matrix["tn"] + matrix["fp"] + matrix["fn"] + matrix["tp"] == test["support"]
    # Floor chosen before any run; raise it once a real run shows the achieved values.
    assert test["f1"] >= 0.6
    assert test["precision"] >= 0.6


def test_training_is_reproducible_for_a_seed(dataset):
    events, labels, digest = dataset
    a = train(events, labels, seed=42, dataset_hash=digest)
    b = train(events, labels, seed=42, dataset_hash=digest)
    assert a.metrics == b.metrics


def test_models_round_trip_through_disk(trained, tmp_path):
    save(trained, tmp_path)
    loaded = load(tmp_path, trained.version)
    assert loaded.metrics == trained.metrics
    assert loaded.dataset_hash == trained.dataset_hash


def test_model_scoring_returns_contract_shaped_alerts(trained, dataset):
    events, _, _ = dataset
    alerts = score_events(events[:2000], trained)
    assert all(a["classification"] in {"ALERT", "SUSPICIOUS_ACTIVITY"} for a in alerts)
    assert all(a["modelVersion"] == trained.version for a in alerts)
