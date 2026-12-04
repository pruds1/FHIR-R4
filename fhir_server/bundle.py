"""Build a transaction Bundle from a list of resources."""

from __future__ import annotations

from typing import Any


def transaction(resources: list[dict[str, Any]]) -> dict[str, Any]:
    entries = []
    for resource in resources:
        entries.append(
            {
                "resource": resource,
                "request": {"method": "PUT", "url": f"{resource['resourceType']}/{resource['id']}"},
            }
        )
    return {"resourceType": "Bundle", "type": "transaction", "entry": entries}
