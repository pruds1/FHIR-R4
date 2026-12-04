"""Synthetic chart. Names and values are invented."""

from __future__ import annotations

from fhir_server.meds import allergy, medication_request
from fhir_server.models import condition, encounter, observation, patient
from fhir_server.store import Store


def load_demo(store: Store) -> Store:
    store.add(patient("pt-100", "Ng", "Amina", "1984-03-12", "female"))
    store.add(patient("pt-200", "Patel", "Rohan", "1971-11-02", "male"))
    store.add(observation("obs-1", "pt-100", "8867-4", "Heart rate", 72, "beats/min", "2026-11-02T09:15:00Z"))
    store.add(observation("obs-2", "pt-100", "8480-6", "Systolic blood pressure", 118, "mmHg", "2026-11-02T09:15:00Z"))
    store.add(observation("obs-3", "pt-200", "2339-0", "Glucose", 96, "mg/dL", "2026-10-18T14:40:00Z"))
    store.add(condition("cond-1", "pt-200", "44054006", "Type 2 diabetes mellitus", "2019-05-01"))
    store.add(encounter("enc-1", "pt-100", "finished", "AMB", "2026-11-02T09:00:00Z"))
    store.add(encounter("enc-2", "pt-200", "finished", "AMB", "2026-10-18T14:10:00Z"))
    store.add(allergy("alg-1", "pt-100", "penicillin", "high"))
    store.add(medication_request("med-1", "pt-200", "metformin", "500 mg oral daily"))
    return store
