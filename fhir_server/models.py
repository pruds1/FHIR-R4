"""Minimal FHIR R4 JSON shapes for the sandbox."""

from __future__ import annotations

from typing import Any


def patient(resource_id: str, family: str, given: str, birth_date: str, gender: str) -> dict[str, Any]:
    return {
        "resourceType": "Patient",
        "id": resource_id,
        "name": [{"use": "official", "family": family, "given": [given]}],
        "gender": gender,
        "birthDate": birth_date,
    }


def observation(
    resource_id: str,
    patient_id: str,
    code: str,
    display: str,
    value: float,
    unit: str,
    effective: str,
) -> dict[str, Any]:
    return {
        "resourceType": "Observation",
        "id": resource_id,
        "status": "final",
        "code": {"coding": [{"system": "http://loinc.org", "code": code, "display": display}]},
        "subject": {"reference": f"Patient/{patient_id}"},
        "effectiveDateTime": effective,
        "valueQuantity": {"value": value, "unit": unit},
    }


def condition(resource_id: str, patient_id: str, code: str, display: str, onset: str) -> dict[str, Any]:
    return {
        "resourceType": "Condition",
        "id": resource_id,
        "clinicalStatus": {"coding": [{"code": "active"}]},
        "code": {"coding": [{"system": "http://snomed.info/sct", "code": code, "display": display}]},
        "subject": {"reference": f"Patient/{patient_id}"},
        "onsetDateTime": onset,
    }


def encounter(resource_id: str, patient_id: str, status: str, class_code: str, start: str) -> dict[str, Any]:
    return {
        "resourceType": "Encounter",
        "id": resource_id,
        "status": status,
        "class": {"code": class_code},
        "subject": {"reference": f"Patient/{patient_id}"},
        "period": {"start": start},
    }


def bundle(resources: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "resourceType": "Bundle",
        "type": "searchset",
        "total": len(resources),
        "entry": [{"fullUrl": f"{item['resourceType']}/{item['id']}", "resource": item} for item in resources],
    }


def capability() -> dict[str, Any]:
    resources = ["Patient", "Observation", "Condition", "Encounter", "AllergyIntolerance", "MedicationRequest"]
    return {
        "resourceType": "CapabilityStatement",
        "status": "active",
        "fhirVersion": "4.0.1",
        "format": ["json"],
        "kind": "instance",
        "rest": [
            {
                "mode": "server",
                "resource": [{"type": name, "interaction": [{"code": "read"}, {"code": "search-type"}]} for name in resources],
            }
        ],
    }
