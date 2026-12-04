"""Tiny FHIR search over the fields this sandbox actually stores."""

from __future__ import annotations

from typing import Any


def _patient_id(resource: dict[str, Any]) -> str | None:
    if resource["resourceType"] == "Patient":
        return resource["id"]
    for key in ("subject", "patient"):
        reference = (resource.get(key) or {}).get("reference", "")
        if reference.startswith("Patient/"):
            return reference.split("/", 1)[1]
    return None


def _name_text(resource: dict[str, Any]) -> str:
    parts: list[str] = []
    for name in resource.get("name") or []:
        parts.extend(name.get("given") or [])
        if name.get("family"):
            parts.append(name["family"])
    return " ".join(parts).lower()


def apply_search(resources: list[dict[str, Any]], params: dict[str, str]) -> list[dict[str, Any]]:
    results = resources
    if params.get("_id"):
        results = [item for item in results if item["id"] == params["_id"]]
    if params.get("patient"):
        wanted = params["patient"].removeprefix("Patient/")
        results = [item for item in results if _patient_id(item) == wanted]
    if params.get("name"):
        needle = params["name"].lower()
        results = [item for item in results if needle in _name_text(item)]
    return results
