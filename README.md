# FHIR R4 sandbox

In-memory FHIR R4 style API for synthetic patients. Resources: Patient, Observation, Condition, Encounter, and a CapabilityStatement. Search supports `_id`, `patient`, and `name`. Nothing here is connected to a hospital system.

```bash
pip install -e .
uvicorn fhir_server.main:app --port 8000
```

`GET /metadata` returns the capability statement. `GET /Patient` returns a Bundle. This is an interoperability demo, not a medical device and not for clinical use.
