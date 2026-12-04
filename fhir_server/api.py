"""HTTP routes for the sandbox."""

from __future__ import annotations

from fastapi import FastAPI, HTTPException, Request

from fhir_server.chart import patient_chart
from fhir_server.models import bundle, capability
from fhir_server.search import apply_search
from fhir_server.seed import load_demo
from fhir_server.store import Store
from fhir_server.validate import problems

RESOURCE_TYPES = ("Patient", "Observation", "Condition", "Encounter", "AllergyIntolerance", "MedicationRequest")


def create_app() -> FastAPI:
    app = FastAPI(title="FHIR R4 sandbox", version="1.0.0")
    app.state.store = load_demo(Store())

    @app.get("/metadata")
    def metadata() -> dict:
        return capability()

    @app.get("/Patient/{patient_id}/$everything")
    def everything(patient_id: str) -> dict:
        chart = patient_chart(app.state.store, patient_id)
        if chart is None:
            raise HTTPException(status_code=404, detail="Patient not found")
        return chart

    @app.post("/{resource_type}")
    def create(resource_type: str, resource: dict) -> dict:
        if resource_type not in RESOURCE_TYPES:
            raise HTTPException(status_code=404, detail="Unknown resource type")
        resource["resourceType"] = resource_type
        issues = problems(resource)
        if issues:
            raise HTTPException(status_code=400, detail=issues)
        return app.state.store.add(resource)

    @app.get("/{resource_type}")
    def search(resource_type: str, request: Request) -> dict:
        if resource_type not in RESOURCE_TYPES:
            raise HTTPException(status_code=404, detail="Unknown resource type")
        params = {key: value for key, value in request.query_params.items()}
        rows = apply_search(app.state.store.search(resource_type), params)
        return bundle(rows)

    @app.get("/{resource_type}/{resource_id}")
    def read(resource_type: str, resource_id: str) -> dict:
        if resource_type not in RESOURCE_TYPES:
            raise HTTPException(status_code=404, detail="Unknown resource type")
        found = app.state.store.read(resource_type, resource_id)
        if found is None:
            raise HTTPException(status_code=404, detail="Resource not found")
        return found

    return app
