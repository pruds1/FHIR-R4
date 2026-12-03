# Platform contract

Every service and the dashboard are built against this file. Change it only by editing this file in the same pull request as the code that needs the change.

Project root: `ai-cybersecurity-threat-intelligence/` (a folder inside the repository root). All paths below are relative to it.

## Honesty rules

- Synthetic data only. No real exploitation, scanning, or real credentials.
- A model output is a prediction. Use these classifications and never call a prediction a confirmed attack:
  - `ALERT`: a rule or model fired.
  - `SUSPICIOUS_ACTIVITY`: several signals agree, an analyst has not confirmed.
  - `VERIFIED_INCIDENT`: an analyst confirmed it. Only the incident workflow may set this.
- No hardcoded fake model results. Scores come from running code. Tests use deterministic seeds (seed `42`).
- No placeholder services. Each service has working endpoints and tests that were run.
- Secrets come from environment variables. Commit `.env.example` with empty values, never real values.
- AI agents are read-only by default. No offensive or autonomous remediation actions.

## Layout and owners

| Path | Contents |
|---|---|
| `backend/api-gateway` | Spring Cloud Gateway |
| `backend/auth-service` | users, roles, JWT |
| `backend/event-ingestion-service` | REST, batch, JSON, CSV, Kafka ingestion |
| `backend/log-processing-service` | normalization, dedup, Elasticsearch indexing |
| `backend/incident-management-service` | incidents workflow |
| `backend/threat-intelligence-service` | IOCs and feeds |
| `backend/reporting-service` | reports, PDF, CSV, Excel |
| `backend/notification-service` | notifications, SSE |
| `ai-services/threat-detection` | FastAPI: rules, Isolation Forest, XGBoost, risk score |
| `ai-services/anomaly-detection` | FastAPI: behavioral anomalies |
| `ai-services/threat-correlation` | FastAPI: event and alert correlation |
| `ai-services/ai-assistant` | FastAPI: RAG assistant, pgvector |
| `ai-services/ai-agents` | FastAPI: agent orchestration |
| `frontend/security-dashboard` | React, TypeScript, MUI |
| `database/migrations`, `database/seed-data` | Flyway SQL and seed |
| `datasets` | deterministic synthetic log generator and samples |
| `infrastructure/docker`, `docker-compose.yml` | local runtime |
| `infrastructure/kubernetes`, `helm`, `terraform` | deployment |
| `tests/integration`, `tests/e2e` | cross-service tests, Playwright |
| `.github/workflows` (repository root) | CI/CD |

## Ports

| Service | Port | | Service | Port |
|---|---|---|---|---|
| api-gateway | 8080 | | threat-detection | 9001 |
| auth-service | 8081 | | anomaly-detection | 9002 |
| event-ingestion | 8082 | | threat-correlation | 9003 |
| log-processing | 8083 | | ai-assistant | 9004 |
| incident-management | 8084 | | ai-agents | 9005 |
| threat-intelligence | 8085 | | dashboard (dev) | 5173 |
| reporting | 8086 | | postgres / redis / kafka / elasticsearch | 5432 / 6379 / 9092 / 9200 |
| notification | 8087 | | | |

Every service exposes `GET /health/live`, `GET /health/ready`, and Prometheus metrics (`/actuator/prometheus` for Spring, `/metrics` for FastAPI).

## Technology rules

- Java 21, Spring Boot 3.3.x, Maven, one `pom.xml` per service, JUnit 5, Mockito. No Lombok-dependent logic that hides errors.
- Python 3.12, FastAPI, `pyproject.toml` per service, pytest. Pin versions.
- React 18, TypeScript, Vite, MUI, React Query, Axios, Recharts, Vitest, React Testing Library.
- One PostgreSQL 16 database named `threatintel` with the `pgvector` extension. Flyway SQL in `database/migrations` is the only schema authority. Spring services set `spring.flyway.enabled=false` and `spring.jpa.hibernate.ddl-auto=validate`. A `db-migrate` Compose service runs Flyway.
- Elasticsearch 8 index `security-events` for event search.
- Redis for rate limiting, caches, and idempotency keys.
- OpenTelemetry: Spring services use the Java agent or Micrometer tracing, Python services use `opentelemetry-sdk`, all export OTLP to `otel-collector:4317`. Propagate `traceparent` and `X-Correlation-Id`.
- Structured JSON logs. Never log raw event bodies, passwords, tokens, or API keys.

## Authentication

Auth service issues HS256 JWTs signed with `JWT_SECRET` (at least 32 characters, from the environment). Access token lifetime 30 minutes, refresh token 8 hours stored hashed.

Claims: `sub` (user id UUID), `username`, `roles` (array), `permissions` (array), `iat`, `exp`, `iss=threatintel-auth`.

Passwords use BCrypt cost 12. First admin is created only when `SEED_ADMIN=true` and `ADMIN_PASSWORD` is at least 12 characters.

Internal service-to-service calls send `X-Service-Token: ${SERVICE_TOKEN}` plus the caller's `Authorization` header when acting for a user. Services reject missing or wrong tokens on internal routes. The gateway strips any inbound `X-Service-Token`.

Roles and permissions:

| Permission | ADMIN | SOC_MANAGER | SECURITY_ANALYST | VIEWER |
|---|---|---|---|---|
| `events:read` | yes | yes | yes | masked |
| `events:raw:read` | yes | yes | yes | no |
| `events:ingest` | yes | yes | yes | no |
| `alerts:read` | yes | yes | yes | yes |
| `incidents:read` | yes | yes | yes | yes |
| `incidents:write` | yes | yes | yes | no |
| `incidents:assign` | yes | yes | no | no |
| `incidents:close` | yes | yes | no | no |
| `intel:read` | yes | yes | yes | yes |
| `intel:write` | yes | yes | yes | no |
| `ai:use` | yes | yes | yes | no |
| `agents:run` | yes | yes | yes | no |
| `agents:approve` | yes | yes | no | no |
| `reports:read` | yes | yes | yes | yes |
| `reports:generate` | yes | yes | no | no |
| `users:manage` | yes | no | no | no |
| `config:manage` | yes | no | no | no |
| `audit:read` | yes | yes | no | no |

VIEWER sees events with `username`, `sourceIp`, `destinationIp`, and `deviceId` masked and without `rawEvent`.

## Common enums

- Severity: `INFO`, `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`
- Event source: `APPLICATION`, `AUTHENTICATION`, `NETWORK`, `FIREWALL`, `ENDPOINT`, `CLOUD_AUDIT`
- Alert classification: `ALERT`, `SUSPICIOUS_ACTIVITY`, `VERIFIED_INCIDENT`
- Incident status: `NEW`, `INVESTIGATING`, `ESCALATED`, `RESOLVED`, `CLOSED`. Allowed moves: `NEW` to `INVESTIGATING`, `INVESTIGATING` to `ESCALATED` or `RESOLVED`, `ESCALATED` to `INVESTIGATING` or `RESOLVED`, `RESOLVED` to `CLOSED` or `INVESTIGATING`. Closed is final.
- Indicator type: `IP`, `DOMAIN`, `FILE_HASH`

## Security event schema

JSON, camelCase, ISO-8601 UTC timestamps.

```json
{
  "eventId": "uuid or deterministic sha256 hex of source+sourceEventId+timestamp",
  "timestamp": "2026-12-01T10:15:00Z",
  "source": "AUTHENTICATION",
  "eventType": "LOGIN_FAILURE",
  "severity": "MEDIUM",
  "sourceIp": "203.0.113.10",
  "destinationIp": "198.51.100.20",
  "username": "synthetic.user01",
  "deviceId": "dev-0001",
  "application": "sso-portal",
  "rawEvent": "original payload as string",
  "normalizedEvent": { "action": "login", "outcome": "failure", "resource": "sso-portal", "geo": { "country": "ZZ", "city": "Testville" } },
  "metadata": { "ingestChannel": "rest", "batchId": "optional", "schemaVersion": "1" }
}
```

Use documentation IP ranges only (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`) and synthetic names. Normalized `eventType` values include `LOGIN_SUCCESS`, `LOGIN_FAILURE`, `PRIVILEGE_CHANGE`, `CONFIG_CHANGE`, `RESOURCE_ACCESS`, `NETWORK_CONNECTION`, `FIREWALL_DENY`, `FIREWALL_ALLOW`, `PROCESS_START`, `FILE_ACCESS`, `CLOUD_API_CALL`, `ACCOUNT_CREATED`, `ACCOUNT_LOCKED`.

Duplicate detection: unique on `eventId`. The ingestion service uses a Redis `SETNX` key `evt:{eventId}` with 24 h TTL plus the database unique index.

## Threat alert schema

```json
{
  "alertId": "uuid",
  "detector": "RULE|ISOLATION_FOREST|XGBOOST|ANOMALY",
  "ruleId": "optional detection_rules id",
  "classification": "ALERT",
  "severity": "HIGH",
  "riskScore": 0,
  "confidence": 0.0,
  "title": "short text",
  "factors": [{ "name": "failed_logins_5m", "value": 12, "contribution": 0.4, "description": "plain language" }],
  "eventIds": ["..."],
  "modelVersion": "optional",
  "createdAt": "2026-12-01T10:15:00Z"
}
```

`riskScore` is 0 to 100 and `confidence` is 0.0 to 1.0. Both are computed from `factors`, which must sum to the score within rounding.

## Kafka

Broker `kafka:9092`. JSON values, key is `eventId` or `alertId`. Each topic has a `<topic>.dlq` dead-letter topic. Consumers retry 3 times with exponential backoff before publishing `{ "originalTopic", "key", "payload", "error", "attempts", "failedAt" }` to the DLQ. Consumers are idempotent.

| Topic | Producer | Consumers |
|---|---|---|
| `security.events.raw` | event-ingestion | log-processing |
| `security.events.normalized` | log-processing | threat-detection, anomaly-detection, threat-correlation |
| `security.alerts` | threat-detection, anomaly-detection | threat-correlation, incident-management, notification |
| `security.correlations` | threat-correlation | incident-management |
| `security.incidents` | incident-management | notification, reporting |
| `security.notifications` | notification | (SSE fan-out) |

## REST endpoints

All through the gateway at `http://localhost:8080`, prefix `/api/v1`. Errors use RFC 7807 `application/problem+json` with `type`, `title`, `status`, `detail`, `correlationId`. Lists use `?page=0&size=25&sort=field,desc` and return `{ "content": [], "page": 0, "size": 25, "totalElements": 0, "totalPages": 0 }`.

| Service | Routes |
|---|---|
| auth | `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `GET/POST /users`, `PATCH /users/{id}`, `GET /roles` |
| ingestion | `POST /events`, `POST /events/batch`, `POST /events/csv` (text/csv), `GET /events`, `GET /events/{eventId}`, `GET /events/search?q=` |
| log-processing | `GET /processing/stats` |
| detection | `GET /alerts`, `GET /alerts/{id}`, `GET /detection/rules`, `POST /detection/rules`, `PATCH /detection/rules/{id}`, `GET /detection/models`, `POST /detection/models/train`, `GET /detection/models/{version}/evaluation`, `POST /detection/score` |
| anomaly | `GET /anomalies`, `GET /anomalies/users/top`, `GET /anomalies/trends` |
| correlation | `GET /correlations`, `GET /correlations/{id}` |
| incidents | `GET/POST /incidents`, `GET /incidents/{id}`, `PATCH /incidents/{id}/status`, `POST /incidents/{id}/assign`, `POST /incidents/{id}/notes`, `GET /incidents/{id}/timeline`, `GET /incidents/stats` |
| threat intel | `GET/POST /indicators`, `GET /indicators/{id}`, `POST /indicators/lookup`, `POST /feeds/sync`, `GET /feeds` |
| assistant | `POST /assistant/chat`, `GET /assistant/conversations`, `GET /assistant/conversations/{id}` |
| agents | `POST /agents/runs`, `GET /agents/runs`, `GET /agents/runs/{id}`, `POST /agents/runs/{id}/approve`, `POST /agents/runs/{id}/reject` |
| reporting | `POST /reports`, `GET /reports`, `GET /reports/{id}`, `GET /reports/{id}/download?format=pdf|csv|xlsx` |
| notification | `GET /notifications`, `PATCH /notifications/{id}/read`, `GET /stream` (Server-Sent Events) |
| overview | `GET /overview/summary`, `GET /overview/timeline`, `GET /overview/distribution` (served by ingestion, detection, incidents data, aggregated in the gateway or by incident-management) |
| system | `GET/PUT /config`, `GET /audit-logs` |

## Database tables

`users`, `roles`, `permissions`, `user_roles`, `role_permissions`, `refresh_tokens`, `security_events`, `threat_alerts`, `detection_rules`, `threat_indicators`, `incidents`, `incident_events`, `incident_notes`, `investigation_history`, `ai_analysis`, `ai_agent_executions`, `model_versions`, `audit_logs`, `notifications`, `ai_documents` (pgvector `vector(384)`), `ai_conversations`, `ai_messages`, `reports`, `system_config`.

Primary keys are UUID. Timestamps are `timestamptz`. Add foreign keys, indexes on `(timestamp)`, `(username, timestamp)`, `(source_ip, timestamp)`, `(status, created_at)`, and an ivfflat or hnsw index on `ai_documents.embedding`.

## AI services

- Embeddings: configurable provider. Default `sentence-transformers/all-MiniLM-L6-v2` (384 dimensions). When the model cannot be downloaded, fall back to a deterministic hashing embedder and report `embeddingProvider` in responses. Tests use the deterministic embedder.
- LLM: provider interface with `openai`, `anthropic`, and `local-extractive`. `local-extractive` needs no key and composes answers only from retrieved passages. Provider and key come from `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL`.
- Assistant answers cite sources as `[{ "type": "event|alert|incident|indicator", "id": "..." }]`, refuse when retrieval finds nothing relevant, and only retrieve rows the caller's role may read.
- Agents: Event Analysis, Threat Intelligence, Incident Correlation, Risk Assessment, Investigation Summary, Report Generation. Max 6 iterations per run, tool allow-list per agent, output validated against a schema, every step written to `ai_agent_executions` and `audit_logs`, human approval required before any write action.

## Environment variables

`JWT_SECRET`, `SERVICE_TOKEN`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB=threatintel`, `REDIS_URL`, `KAFKA_BOOTSTRAP_SERVERS`, `ELASTICSEARCH_URL`, `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL`, `ABUSEIPDB_API_KEY` (optional), `OTX_API_KEY` (optional), `OTEL_EXPORTER_OTLP_ENDPOINT`, `CORS_ORIGINS`, `SEED_ADMIN`, `ADMIN_PASSWORD`. `.env.example` lists them with empty values.

## Deviations from this contract (current build)

- **Ingestion persists events.** `event-ingestion-service` normalizes, deduplicates, writes `security_events`, and publishes straight to `security.events.normalized`. `security.events.raw` and `log-processing-service` (enrichment and Elasticsearch indexing) are not built yet. `GET /events/search` uses PostgreSQL, not Elasticsearch.
- **Dead-letter records.** Spring consumers use the standard dead-letter recoverer: the original message goes to `<topic>.dlq` and the failure reason is in the record headers, not in a wrapper object.
- **Extra routes.** `POST /incidents/{id}/confirm` (analyst confirmation, the only way to reach `VERIFIED_INCIDENT`) and `POST /incidents/{id}/ai-summary` (needs `agents:approve`).
- **Correlation message.** `security.correlations` carries `{ correlationId, title, severity, riskScore, rationale, eventIds[] }`.
- **Database host variables.** Services read `POSTGRES_HOST` and `POSTGRES_PORT` in addition to the variables listed above.
