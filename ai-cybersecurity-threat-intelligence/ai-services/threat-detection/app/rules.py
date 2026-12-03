"""Rule engine. Rule definitions mirror the rows seeded into detection_rules."""
from __future__ import annotations

from dataclasses import dataclass

import pandas as pd

SEVERITY_POINTS = {"INFO": 5, "LOW": 10, "MEDIUM": 20, "HIGH": 35, "CRITICAL": 45}


@dataclass(frozen=True)
class Rule:
    name: str
    rule_type: str
    severity: str
    definition: dict
    enabled: bool = True


DEFAULT_RULES = [
    Rule("failed-login-burst", "FAILED_LOGIN_BURST", "HIGH", {"threshold": 8}),
    Rule("suspicious-privilege-change", "PRIVILEGE_CHANGE", "HIGH", {}),
    Rule("unusual-account-activity", "UNUSUAL_ACCOUNT_ACTIVITY", "MEDIUM", {}),
    Rule("abnormal-access-pattern", "ABNORMAL_ACCESS", "MEDIUM", {"threshold": 30}),
    Rule("unexpected-configuration-change", "CONFIG_CHANGE", "HIGH",
         {"protectedApplications": ["sso-portal", "payments-api"]}),
]


def evaluate_rule(rule: Rule, row: pd.Series) -> bool:
    if not rule.enabled:
        return False
    definition = rule.definition
    if rule.rule_type == "FAILED_LOGIN_BURST":
        threshold = definition.get("threshold", 8)
        return row["is_failure"] == 1 and max(row["fail_user_5m"], row["fail_ip_5m"]) >= threshold
    if rule.rule_type == "PRIVILEGE_CHANGE":
        return bool(row["actor_not_admin"])
    if rule.rule_type == "UNUSUAL_ACCOUNT_ACTIVITY":
        return bool(row["country_change_1h"])
    if rule.rule_type == "ABNORMAL_ACCESS":
        return row["event_type"] == "RESOURCE_ACCESS" and row["access_user_5m"] >= definition.get("threshold", 30)
    if rule.rule_type == "CONFIG_CHANGE":
        protected = definition.get("protectedApplications", [])
        return row["is_config_change"] == 1 and row["application"] in protected and bool(row["off_hours"])
    return False


def matching_rules(row: pd.Series, rules: list[Rule] | None = None) -> list[Rule]:
    return [rule for rule in (rules or DEFAULT_RULES) if evaluate_rule(rule, row)]
