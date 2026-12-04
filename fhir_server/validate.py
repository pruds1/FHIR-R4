"""Light checks before a resource is stored. Not a full FHIR validator."""

from __future__ import annotations

from typing import Any

REQUIRED = {
    "Patient": ("id", "name"),
    "Observation": ("id", "status", "code", "subject"),
    "Condition": ("id", "subject", "code"),
    "Encounter": ("id", "status", "subject"),
    "AllergyIntolerance": ("id", "patient", "code"),
    "MedicationRequest": ("id", "status", "intent", "subject"),
}


def problems(resource: dict[str, Any]) -> list[str]:
    resource_type = resource.get("resourceType")
    if resource_type not in REQUIRED:
        return [f"Unsupported resourceType {resource_type}"]
    missing = [field for field in REQUIRED[resource_type] if not resource.get(field)]
    return [f"Missing {field}" for field in missing]
