from generate import ATTACK_SCENARIOS, dataset_hash, generate

from app.features import build_features
from app.rules import matching_rules


def test_generator_is_deterministic_for_a_seed():
    first, _ = generate(seed=7, days=4)
    second, _ = generate(seed=7, days=4)
    third, _ = generate(seed=8, days=4)
    assert dataset_hash(first) == dataset_hash(second)
    assert dataset_hash(first) != dataset_hash(third)


def test_dataset_follows_the_contract_schema(dataset):
    events, labels, _ = dataset
    required = {"eventId", "timestamp", "source", "eventType", "severity", "sourceIp", "destinationIp", "username",
                "deviceId", "application", "rawEvent", "normalizedEvent", "metadata"}
    assert all(required <= set(event) for event in events)
    assert len({event["eventId"] for event in events}) == len(events)
    assert set(labels.values()) - {"normal"} == set(ATTACK_SCENARIOS)
    assert all(event["sourceIp"].startswith(("198.51.100.", "203.0.113.", "192.0.2.")) for event in events)


def _rule_names_for(scenario, dataset):
    events, labels, _ = dataset
    frame = build_features(events)
    names = set()
    for _, row in frame.iterrows():
        if labels[row["event_id"]] == scenario:
            names.update(rule.name for rule in matching_rules(row))
    return names


def test_brute_force_triggers_the_failed_login_rule(dataset):
    assert "failed-login-burst" in _rule_names_for("brute_force", dataset)


def test_privilege_escalation_triggers_the_privilege_rule(dataset):
    assert "suspicious-privilege-change" in _rule_names_for("privilege_escalation", dataset)


def test_impossible_travel_triggers_the_account_activity_rule(dataset):
    assert "unusual-account-activity" in _rule_names_for("impossible_travel", dataset)


def test_config_change_triggers_the_configuration_rule(dataset):
    assert "unexpected-configuration-change" in _rule_names_for("config_change", dataset)


def test_exfiltration_triggers_the_abnormal_access_rule(dataset):
    assert "abnormal-access-pattern" in _rule_names_for("data_exfiltration", dataset)


def test_normal_traffic_has_a_low_rule_false_positive_rate(dataset):
    events, labels, _ = dataset
    frame = build_features(events)
    normal = frame[frame["event_id"].map(lambda i: labels[i] == "normal")]
    flagged = sum(1 for _, row in normal.iterrows() if matching_rules(row))
    assert flagged / len(normal) < 0.01
