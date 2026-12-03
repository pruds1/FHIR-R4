from __future__ import annotations

import json
import os
import threading
from collections import deque
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException
from prometheus_client import make_asgi_app
from pydantic import BaseModel, Field

from app.auth import require
from app.detector import score_events
from app.models import TrainedModels, load, save, train
from app.rules import DEFAULT_RULES

MODEL_DIR = Path(os.environ.get("MODEL_DIR", "models"))

app = FastAPI(title="threat-detection", version="1.0.0")
app.mount("/metrics", make_asgi_app())

_lock = threading.Lock()
_active: TrainedModels | None = None
_alerts: deque[dict] = deque(maxlen=5000)


class ScoreRequest(BaseModel):
    events: list[dict] = Field(min_length=1, max_length=5000)


class TrainRequest(BaseModel):
    seed: int = 42
    days: int = Field(default=14, ge=3, le=60)


def _activate_latest() -> None:
    global _active
    if _active is not None or not MODEL_DIR.exists():
        return
    versions = sorted(p.name for p in MODEL_DIR.iterdir() if (p / "metadata.json").exists())
    if versions:
        _active = load(MODEL_DIR, versions[-1])


@app.get("/health/live")
def live() -> dict:
    return {"status": "UP"}


@app.get("/health/ready")
def ready() -> dict:
    _activate_latest()
    return {"status": "UP", "modelLoaded": _active is not None, "modelVersion": _active.version if _active else None}


@app.post("/api/v1/detection/score", dependencies=[Depends(require("alerts:read"))])
def score(request: ScoreRequest) -> dict:
    _activate_latest()
    alerts = score_events(request.events, _active)
    _alerts.extend(alerts)
    return {"alerts": alerts, "modelVersion": _active.version if _active else None, "rulesOnly": _active is None}


@app.get("/api/v1/alerts", dependencies=[Depends(require("alerts:read"))])
def list_alerts(page: int = 0, size: int = 25, severity: str | None = None) -> dict:
    items = [a for a in reversed(_alerts) if severity is None or a["severity"] == severity]
    size = max(1, min(size, 100))
    start = max(page, 0) * size
    return {"content": items[start:start + size], "page": page, "size": size, "totalElements": len(items),
            "totalPages": (len(items) + size - 1) // size}


@app.get("/api/v1/alerts/{alert_id}", dependencies=[Depends(require("alerts:read"))])
def get_alert(alert_id: str) -> dict:
    for alert in _alerts:
        if alert["alertId"] == alert_id:
            return alert
    raise HTTPException(status_code=404, detail="Alert not found")


@app.get("/api/v1/detection/rules", dependencies=[Depends(require("alerts:read"))])
def rules() -> list[dict]:
    return [{"name": r.name, "ruleType": r.rule_type, "severity": r.severity, "definition": r.definition, "enabled": r.enabled}
            for r in DEFAULT_RULES]


@app.post("/api/v1/detection/models/train", dependencies=[Depends(require("config:manage"))])
def train_models(request: TrainRequest) -> dict:
    global _active
    from generate import dataset_hash, generate  # datasets/ is added to sys.path by app.models

    events, labels = generate(request.seed, request.days)
    models = train(events, labels, seed=request.seed, dataset_hash=dataset_hash(events))
    save(models, MODEL_DIR)
    with _lock:
        _active = models
    return {"version": models.version, "datasetHash": models.dataset_hash, "seed": models.seed, "metrics": models.metrics}


@app.get("/api/v1/detection/models", dependencies=[Depends(require("alerts:read"))])
def list_models() -> list[dict]:
    if not MODEL_DIR.exists():
        return []
    result = []
    for path in sorted(MODEL_DIR.iterdir()):
        meta = path / "metadata.json"
        if meta.exists():
            data = json.loads(meta.read_text())
            result.append({"version": data["version"], "datasetHash": data["datasetHash"], "trainedAt": data["trainedAt"],
                           "active": _active is not None and _active.version == data["version"]})
    return result


@app.get("/api/v1/detection/models/{version}/evaluation", dependencies=[Depends(require("alerts:read"))])
def evaluation(version: str) -> dict:
    if "/" in version or ".." in version:
        raise HTTPException(status_code=400, detail="Invalid version")
    meta = MODEL_DIR / version / "metadata.json"
    if not meta.exists():
        raise HTTPException(status_code=404, detail="Model version not found")
    return json.loads(meta.read_text())["metrics"]
