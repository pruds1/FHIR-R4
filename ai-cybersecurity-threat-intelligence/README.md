# AI Cybersecurity Threat Intelligence Platform

A SIEM and SOC style platform: ingest security events, detect suspicious activity with rules and machine learning, correlate it, and manage incidents. All data is synthetic.

**Status: early build.** Only the auth service and the V1 and V2 migrations have been run. A local `mvn test` of the auth service ran 20 tests against an embedded PostgreSQL with the real migrations: 19 passed and 1 failed. The failure was a test bug (`jwt.getIssuer()` cannot parse a non-URL issuer); it is fixed but the suite has not been re-run. Everything else below was written but not compiled, run, or tested. Treat those claims as "written", not "verified".

The binding design is [docs/architecture/CONTRACT.md](docs/architecture/CONTRACT.md): ports, Kafka topics, event and alert schemas, roles, routes and tables.

## What exists

| Area | Path | State |
|---|---|---|
| Database | `database/migrations` | Flyway V1 core schema, V2 reference data and support tables, V3 pgvector documents. V1 and V2 applied to a real PostgreSQL by the auth tests. V3 not applied (needs pgvector). |
| Auth service | `backend/auth-service` | Spring Boot 3.3 service: login, refresh with rotation and replay detection, logout, user and role management, lockout, audit log writes, HS256 JWT with the contract claims. 19 of 20 tests passed locally; the 20th is fixed and not re-run. |
| Event ingestion | `backend/event-ingestion-service` | Spring Boot: REST, batch and CSV ingestion, timestamp and field normalization, deterministic event ids, duplicate detection (Redis fast path plus database unique index), persistence to `security_events`, Kafka publish with rollback on failure, masked identifiers and no raw event for callers without `events:raw:read`. Tests written (unit and PostgreSQL integration), not run. Elasticsearch is not used yet: search is PostgreSQL. |
| Incident management | `backend/incident-management-service` | Spring Boot: incident workflow with the contract's state machine, close-permission rule, assignment checks, notes, timeline, optimistic locking, analyst-only confirmation (`VERIFIED_INCIDENT`), Kafka consumers for alerts and correlations with retries and a dead-letter topic, dashboard aggregations. Tests written (state machine, API and ingestion against PostgreSQL), not run. |
| Synthetic data | `datasets/generate.py` | Seeded generator with five labelled attack scenarios. Not run. |
| Threat detection | `ai-services/threat-detection` | FastAPI service: feature engineering, five rules, Isolation Forest, XGBoost with train/validation/test evaluation, risk score with factors that sum to the score. Tests written, not run. In-memory alert store, no Kafka consumer, no database writes yet. |
| Local runtime | `docker-compose.yml`, `scripts/init-env.sh` | Infrastructure plus the two services above. Not executed. |
| CI | `.github/workflows/cyber-ci.yml` (repository root) | Migrations, auth-service, threat-detection, image builds. Has not run on GitHub. |

## Not built yet

API gateway, log processing (enrichment and Elasticsearch indexing), threat intelligence, reporting, notification, anomaly detection, threat correlation, AI assistant with RAG, AI agents, the React dashboard, Kubernetes, Helm, Terraform, Grafana and OpenTelemetry collector configs, Playwright tests. See "Deviations" at the end of the contract for where the current build differs from it.

## Classification

Model and rule output is an `ALERT` or `SUSPICIOUS_ACTIVITY`. `VERIFIED_INCIDENT` is reserved for an analyst's confirmation in the incident workflow. No component sets it automatically.

## Try it (once you have Docker, JDK 21 and Python 3.12)

```shell
./scripts/init-env.sh
docker compose up --build
```

Run the tests directly:

```shell
(cd backend/auth-service && mvn test)
(cd backend/event-ingestion-service && mvn test)
(cd backend/incident-management-service && mvn test)
(cd ai-services/threat-detection && pip install -e ".[dev]" && pytest)
```

## Security notes

Secrets come from environment variables. `.env` is gitignored. The first admin exists only when `SEED_ADMIN=true` and `ADMIN_PASSWORD` has 12 or more characters. The compose file disables Elasticsearch security for local development only. These controls are not a compliance certification.
