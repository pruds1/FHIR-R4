"""Deterministic synthetic security-event generator.

Same seed gives byte-identical output. Events follow the contract schema in
docs/architecture/CONTRACT.md. Only documentation IP ranges and synthetic names are used.
Run: python generate.py --seed 42 --out synthetic-logs
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
from datetime import datetime, timedelta, timezone
from pathlib import Path

START = datetime(2026, 11, 1, 0, 0, 0, tzinfo=timezone.utc)
USER_COUNT = 30
COUNTRIES = ["US", "CA", "GB", "DE", "FR", "JP", "AU", "BR"]
RESOURCES = ["wiki", "crm", "payroll", "hr-portal", "build-server", "ticketing", "reports"]
APPLICATIONS = ["sso-portal", "payments-api", "crm", "wiki"]
ATTACK_SCENARIOS = ["brute_force", "impossible_travel", "privilege_escalation", "config_change", "data_exfiltration"]


def _iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _event_id(seed: int, index: int) -> str:
    return hashlib.sha256(f"{seed}:{index}".encode()).hexdigest()[:32]


class Generator:
    def __init__(self, seed: int, days: int) -> None:
        self.seed = seed
        self.days = days
        self.rng = random.Random(seed)
        self.events: list[dict] = []
        self.labels: dict[str, str] = {}
        self.users = [
            {
                "name": f"synthetic.user{i:02d}",
                "ip": f"198.51.100.{10 + i}",
                "country": COUNTRIES[i % 3],
                "device": f"dev-{i:04d}",
                "admin": i < 3,
            }
            for i in range(USER_COUNT)
        ]

    def _add(self, when: datetime, source: str, event_type: str, severity: str, user: dict | None,
             ip: str, country: str, application: str, extra: dict | None = None, label: str = "normal") -> None:
        event_id = _event_id(self.seed, len(self.events))
        normalized = {
            "action": event_type.lower(),
            "outcome": "failure" if event_type in ("LOGIN_FAILURE", "FIREWALL_DENY") else "success",
            "resource": application,
            "geo": {"country": country, "city": "Testville"},
        }
        if extra:
            normalized.update(extra)
        self.events.append({
            "eventId": event_id,
            "timestamp": _iso(when),
            "source": source,
            "eventType": event_type,
            "severity": severity,
            "sourceIp": ip,
            "destinationIp": "203.0.113.20",
            "username": user["name"] if user else None,
            "deviceId": user["device"] if user else None,
            "application": application,
            "rawEvent": f"{_iso(when)} {event_type} user={user['name'] if user else '-'} src={ip} app={application}",
            "normalizedEvent": normalized,
            "metadata": {"ingestChannel": "synthetic", "schemaVersion": "1"},
        })
        self.labels[event_id] = label

    def normal_traffic(self) -> None:
        for day in range(self.days):
            for user in self.users:
                for _ in range(self.rng.randint(4, 9)):
                    when = START + timedelta(days=day, hours=self.rng.randint(8, 17), minutes=self.rng.randint(0, 59),
                                             seconds=self.rng.randint(0, 59))
                    roll = self.rng.random()
                    if roll < 0.35:
                        self._add(when, "AUTHENTICATION", "LOGIN_SUCCESS", "INFO", user, user["ip"], user["country"], "sso-portal")
                    elif roll < 0.40:
                        self._add(when, "AUTHENTICATION", "LOGIN_FAILURE", "LOW", user, user["ip"], user["country"], "sso-portal")
                    elif roll < 0.90:
                        resource = self.rng.choice(RESOURCES)
                        self._add(when, "APPLICATION", "RESOURCE_ACCESS", "INFO", user, user["ip"], user["country"], resource)
                    else:
                        self._add(when, "FIREWALL", "FIREWALL_ALLOW", "INFO", user, user["ip"], user["country"], "edge-fw")

    def attacks(self) -> None:
        for day in range(2, self.days, 2):
            base = START + timedelta(days=day, hours=self.rng.randint(1, 4))
            victim = self.users[self.rng.randint(3, USER_COUNT - 1)]
            attacker_ip = f"203.0.113.{self.rng.randint(100, 200)}"
            for i in range(16):  # brute force burst then a success
                self._add(base + timedelta(seconds=7 * i), "AUTHENTICATION", "LOGIN_FAILURE", "MEDIUM", victim,
                          attacker_ip, "ZZ", "sso-portal", label="brute_force")
            self._add(base + timedelta(seconds=7 * 16), "AUTHENTICATION", "LOGIN_SUCCESS", "HIGH", victim,
                      attacker_ip, "ZZ", "sso-portal", label="brute_force")

            traveler = self.users[self.rng.randint(3, USER_COUNT - 1)]
            when = base + timedelta(hours=3)
            self._add(when, "AUTHENTICATION", "LOGIN_SUCCESS", "INFO", traveler, traveler["ip"], traveler["country"], "sso-portal")
            self._add(when + timedelta(minutes=9), "AUTHENTICATION", "LOGIN_SUCCESS", "HIGH", traveler,
                      f"192.0.2.{self.rng.randint(10, 250)}", "JP" if traveler["country"] != "JP" else "BR",
                      "sso-portal", label="impossible_travel")

            low = self.users[self.rng.randint(3, USER_COUNT - 1)]
            self._add(base + timedelta(hours=5), "CLOUD_AUDIT", "PRIVILEGE_CHANGE", "CRITICAL", low, low["ip"], low["country"],
                      "iam", {"actorRole": "user", "newRole": "admin"}, label="privilege_escalation")

            self._add(base.replace(hour=3), "CLOUD_AUDIT", "CONFIG_CHANGE", "HIGH", low, low["ip"], low["country"],
                      "sso-portal", {"change": "mfa_policy_disabled"}, label="config_change")

            thief = self.users[self.rng.randint(3, USER_COUNT - 1)]
            for i in range(80):
                self._add(base + timedelta(hours=7, seconds=3 * i), "APPLICATION", "RESOURCE_ACCESS", "MEDIUM", thief,
                          thief["ip"], thief["country"], self.rng.choice(["payroll", "hr-portal"]), label="data_exfiltration")

    def build(self) -> tuple[list[dict], dict[str, str]]:
        self.normal_traffic()
        self.attacks()
        order = sorted(range(len(self.events)), key=lambda i: (self.events[i]["timestamp"], self.events[i]["eventId"]))
        return [self.events[i] for i in order], self.labels


def dataset_hash(events: list[dict]) -> str:
    digest = hashlib.sha256()
    for event in events:
        digest.update(json.dumps(event, sort_keys=True).encode())
    return digest.hexdigest()


def generate(seed: int = 42, days: int = 14) -> tuple[list[dict], dict[str, str]]:
    return Generator(seed, days).build()


def write(out: Path, seed: int, days: int) -> str:
    events, labels = generate(seed, days)
    out.mkdir(parents=True, exist_ok=True)
    with (out / "events.jsonl").open("w", encoding="utf-8") as handle:
        for event in events:
            handle.write(json.dumps(event, sort_keys=True) + "\n")
    with (out / "labels.json").open("w", encoding="utf-8") as handle:
        json.dump(labels, handle, sort_keys=True)
    return dataset_hash(events)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--days", type=int, default=14)
    parser.add_argument("--out", type=Path, default=Path("synthetic-logs"))
    args = parser.parse_args()
    print(write(args.out, args.seed, args.days))
