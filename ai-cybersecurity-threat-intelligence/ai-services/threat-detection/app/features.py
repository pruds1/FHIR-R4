"""Feature engineering shared by rules, Isolation Forest and XGBoost."""
from __future__ import annotations

import pandas as pd

FEATURE_COLUMNS = [
    "hour",
    "off_hours",
    "is_failure",
    "is_privilege_change",
    "is_config_change",
    "fail_user_5m",
    "fail_ip_5m",
    "access_user_5m",
    "country_change_1h",
    "actor_not_admin",
]


def events_to_frame(events: list[dict]) -> pd.DataFrame:
    rows = []
    for event in events:
        normalized = event.get("normalizedEvent") or {}
        geo = normalized.get("geo") or {}
        rows.append({
            "event_id": event["eventId"],
            "timestamp": pd.Timestamp(event["timestamp"]),
            "event_type": event["eventType"],
            "username": event.get("username") or "",
            "source_ip": event.get("sourceIp") or "",
            "application": event.get("application") or "",
            "country": geo.get("country") or "",
            "actor_role": normalized.get("actorRole") or "",
        })
    frame = pd.DataFrame(rows)
    if frame.empty:
        return frame
    return frame.sort_values(["timestamp", "event_id"]).reset_index(drop=True)


def _rolling_count(frame: pd.DataFrame, key: str, flag: str, window: str) -> pd.Series:
    out = pd.Series(0.0, index=frame.index)
    for _, group in frame.groupby(key, sort=False):
        counts = group.set_index("timestamp")[flag].rolling(window).sum()
        out.loc[group.index] = counts.to_numpy()
    return out


def build_features(events: list[dict]) -> pd.DataFrame:
    frame = events_to_frame(events)
    if frame.empty:
        return frame
    frame["hour"] = frame["timestamp"].dt.hour
    frame["off_hours"] = ((frame["hour"] < 6) | (frame["hour"] >= 22)).astype(int)
    frame["is_failure"] = (frame["event_type"] == "LOGIN_FAILURE").astype(int)
    frame["is_privilege_change"] = (frame["event_type"] == "PRIVILEGE_CHANGE").astype(int)
    frame["is_config_change"] = (frame["event_type"] == "CONFIG_CHANGE").astype(int)
    frame["is_access"] = (frame["event_type"] == "RESOURCE_ACCESS").astype(int)
    frame["fail_user_5m"] = _rolling_count(frame, "username", "is_failure", "5min")
    frame["fail_ip_5m"] = _rolling_count(frame, "source_ip", "is_failure", "5min")
    frame["access_user_5m"] = _rolling_count(frame, "username", "is_access", "5min")
    frame["actor_not_admin"] = ((frame["is_privilege_change"] == 1) & (frame["actor_role"] != "admin")).astype(int)

    change = pd.Series(0, index=frame.index)
    logins = frame[frame["event_type"] == "LOGIN_SUCCESS"]
    for _, group in logins.groupby("username", sort=False):
        previous_country = group["country"].shift()
        gap = group["timestamp"].diff()
        flagged = (group["country"] != previous_country) & previous_country.notna() & (gap <= pd.Timedelta("1h"))
        change.loc[group.index] = flagged.astype(int).to_numpy()
    frame["country_change_1h"] = change
    return frame
