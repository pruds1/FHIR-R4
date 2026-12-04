"""Collect one patient's chart from the in-memory store."""

from __future__ import annotations

from typing import Any

from fhir_server.models import bundle
from fhir_server.search import apply_search
from fhir_server.store import Store

RELATED = ("Observation", "Condition", "Encounter", "AllergyIntolerance", "MedicationRequest")


def patient_chart(store: Store, patient_id: str) -> dict[str, Any] | None:
    patient = store.read("Patient", patient_id)
    if patient is None:
        return None
    resources = [patient]
    for resource_type in RELATED:
        resources.extend(apply_search(store.search(resource_type), {"patient": patient_id}))
    return bundle(resources)
