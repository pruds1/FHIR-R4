"""AllergyIntolerance and MedicationRequest shapes. Synthetic only."""

from __future__ import annotations

from typing import Any


def allergy(resource_id: str, patient_id: str, substance: str, criticality: str = "low") -> dict[str, Any]:
    return {
        "resourceType": "AllergyIntolerance",
        "id": resource_id,
        "clinicalStatus": {"coding": [{"code": "active"}]},
        "criticality": criticality,
        "code": {"text": substance},
        "patient": {"reference": f"Patient/{patient_id}"},
    }


def medication_request(resource_id: str, patient_id: str, drug: str, dose: str) -> dict[str, Any]:
    return {
        "resourceType": "MedicationRequest",
        "id": resource_id,
        "status": "active",
        "intent": "order",
        "medicationCodeableConcept": {"text": drug},
        "subject": {"reference": f"Patient/{patient_id}"},
        "dosageInstruction": [{"text": dose}],
    }
