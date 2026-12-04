"""In-memory resource store keyed by resource type and id."""

from __future__ import annotations

from typing import Any


class Store:
    def __init__(self) -> None:
        self._rows: dict[str, dict[str, dict[str, Any]]] = {}

    def add(self, resource: dict[str, Any]) -> dict[str, Any]:
        bucket = self._rows.setdefault(resource["resourceType"], {})
        bucket[resource["id"]] = resource
        return resource

    def read(self, resource_type: str, resource_id: str) -> dict[str, Any] | None:
        return self._rows.get(resource_type, {}).get(resource_id)

    def search(self, resource_type: str) -> list[dict[str, Any]]:
        return list(self._rows.get(resource_type, {}).values())
