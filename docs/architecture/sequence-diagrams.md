# Sequence diagrams

## Admit

```mermaid
sequenceDiagram
  participant EHR
  participant MLLP
  participant API
  participant DB
  participant HAPI
  EHR->>MLLP: ADT^A01 framed MLLP
  MLLP->>API: raw HL7
  API->>API: validate and map
  API->>DB: insert message
  API->>HAPI: transaction Bundle
  HAPI-->>API: transaction-response
  API->>DB: COMPLETED
  API-->>EHR: ACK AA
```

In async mode the ACK is returned after validation and a BullMQ job performs the FHIR submit.

## Epic read

```mermaid
sequenceDiagram
  participant Dash
  participant API
  participant Epic
  Dash->>API: POST /epic/patients/{id}
  API->>Epic: JWT client assertion
  Epic-->>API: access token
  API->>Epic: GET Patient
  Epic-->>API: FHIR Patient
  API-->>Dash: Patient plus activity row
```

The local mock checks RS384, `iss` equal to `sub`, and a five-minute assertion lifetime. A sandbox application that does not offer SMART Backend Services needs a different adapter. None is pretended here.
