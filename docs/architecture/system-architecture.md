# System architecture

The platform is a monorepo. The integration API accepts HL7 v2, maps it to FHIR R4, and submits a transaction Bundle. The dashboard reads the same API. Epic access is a separate client, backed by SMART Backend Services when configured and by a local mock when it is not.

```mermaid
flowchart LR
  EHR[Hospital EHR] --> Mirth[Mirth Connect]
  Mirth --> MLLP[MLLP listener]
  MLLP --> API[NestJS integration API]
  API --> PG[(PostgreSQL)]
  API --> Redis[(Redis / BullMQ)]
  API --> HAPI[HAPI FHIR R4]
  HAPI --> API
  API --> Dash[React dashboard]
  Epic[Epic or local mock] --> API
```

Boundaries:

- `packages/hl7-parser` owns framing, parsing, validation, and ACK generation.
- `packages/fhir-mapper` owns HL7 to FHIR R4 mapping and conditional update URLs.
- `apps/integration-api` owns persistence, retries, HTTP, MLLP, HAPI, Epic, and subscriptions.
- `apps/dashboard` is a client of the HTTP API.
- `apps/epic-mock` is a local SMART Backend Services stand-in. It is not Epic.

An ACK means the HL7 message was accepted or rejected. It does not mean the FHIR server has stored the resources. `COMPLETED` is recorded only after a FHIR transaction-response whose entries are all successful.
