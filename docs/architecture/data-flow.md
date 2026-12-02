# Data flow

```mermaid
flowchart TD
  A[MLLP or HTTP HL7] --> B[Parse MSH PID PV1 OBR OBX]
  B --> C{Valid?}
  C -->|no| D[Persist FAILED and return AE or AR]
  C -->|yes| E{Same facility and MSH-10 already stored?}
  E -->|completed or in flight| F[AA duplicate ignored]
  E -->|failed or dead letter| G[AE code 205]
  E -->|new| H[Map to transaction Bundle]
  H --> I[Persist VALIDATED]
  I --> J[Submit to HAPI]
  J -->|2xx transaction-response| K[COMPLETED]
  J -->|transient| L[RETRYING with backoff]
  J -->|fatal or retries exhausted| M[DEAD_LETTER]
```

Conditional updates use business identifiers. Replaying a completed message updates the same Patient and Encounter search URLs instead of allocating new business identifiers.

Original HL7 is stored for operators and administrators. Viewer responses mask identifiers and omit the raw message, parsed segments, ACK body, FHIR bundle, and HAPI response. Logs omit the raw message.
