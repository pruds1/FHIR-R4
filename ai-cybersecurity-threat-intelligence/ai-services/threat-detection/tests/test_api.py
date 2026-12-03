import time
import uuid

import jwt
import pytest
from fastapi.testclient import TestClient

SECRET = uuid.uuid4().hex + uuid.uuid4().hex


@pytest.fixture()
def client(monkeypatch, tmp_path):
    monkeypatch.setenv("JWT_SECRET", SECRET)
    monkeypatch.setenv("MODEL_DIR", str(tmp_path))
    import importlib

    import app.main as main

    importlib.reload(main)
    return TestClient(main.app)


def token(permissions):
    now = int(time.time())
    claims = {"sub": str(uuid.uuid4()), "iss": "threatintel-auth", "iat": now, "exp": now + 600,
              "username": "tester", "roles": [], "permissions": permissions}
    return {"Authorization": "Bearer " + jwt.encode(claims, SECRET, algorithm="HS256")}


def test_health_is_open(client):
    assert client.get("/health/live").json() == {"status": "UP"}
    assert client.get("/health/ready").status_code == 200


def test_scoring_requires_authentication_and_permission(client):
    assert client.post("/api/v1/detection/score", json={"events": [{}]}).status_code == 401
    assert client.post("/api/v1/detection/score", json={"events": [{}]}, headers=token([])).status_code == 403


def test_a_token_signed_with_another_key_is_rejected(client):
    forged = jwt.encode({"sub": "x", "iss": "threatintel-auth", "exp": int(time.time()) + 60, "permissions": ["alerts:read"]},
                        "z" * 40, algorithm="HS256")
    response = client.post("/api/v1/detection/score", json={"events": [{}]}, headers={"Authorization": "Bearer " + forged})
    assert response.status_code == 401


def test_scoring_a_burst_returns_alerts(client, dataset):
    events, labels, _ = dataset
    burst = [e for e in events if labels[e["eventId"]] == "brute_force"][:20]
    response = client.post("/api/v1/detection/score", json={"events": burst}, headers=token(["alerts:read"]))
    assert response.status_code == 200
    body = response.json()
    assert body["rulesOnly"] is True
    assert any(alert["riskScore"] >= 40 for alert in body["alerts"])


def test_training_needs_config_permission(client):
    assert client.post("/api/v1/detection/models/train", json={}, headers=token(["alerts:read"])).status_code == 403
