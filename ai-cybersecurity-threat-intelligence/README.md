# AI Cybersecurity Threat Intelligence Platform

A SIEM and SOC style platform: ingest security events, detect suspicious activity with rules and machine learning, correlate it, and manage incidents. All data is synthetic.

**Status: early build. Nothing in this repository has been executed or tested yet.** The code below was written but not compiled, run, or tested. Treat every claim here as "written", not "verified".

The binding design is [docs/architecture/CONTRACT.md](docs/architecture/CONTRACT.md): ports, Kafka topics, event and alert schemas, roles, routes and tables.

## What exists

| Area | Path | State |
|---|---|---|
| Database | `database/migrations` | Flyway V1 core schema, V2 reference data and support tables, V3 pgvector documents. Written, not applied anywhere yet. |
| Auth service | `backend/auth-service` | Spring Boot 3.3 service: login, refresh with rotation and replay detection, logout, user and role management, lockout, audit log writes, HS256 JWT with the contract claims. Unit and PostgreSQL integration tests written, not run. |
| Synthetic data | `datasets/generate.py` | Seeded generator with five labelled attack scenarios. Not run. |
| Threat detection | `ai-services/threat-detection` | FastAPI service: feature engineering, five rules, Isolation Forest, XGBoost with train/validation/test evaluation, risk score with factors that sum to the score. Tests written, not run. In-memory alert store, no Kafka consumer, no database writes yet. |
| Local runtime | `docker-compose.yml`, `scripts/init-env.sh` | Infrastructure plus the two services above. Not executed. |
| CI | `.github/workflows/cyber-ci.yml` (repository root) | Migrations, auth-service, threat-detection, image builds. Has not run on GitHub. |

## Not built yet

API gateway, event ingestion, log processing, incident management, threat intelligence, reporting, notification, anomaly detection, threat correlation, AI assistant with RAG, AI agents, the React dashboard, Kubernetes, Helm, Terraform, Grafana and OpenTelemetry collector configs, Playwright tests.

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
(cd ai-services/threat-detection && pip install -e ".[dev]" && pytest)
```

## Security notes

Secrets come from environment variables. `.env` is gitignored. The first admin exists only when `SEED_ADMIN=true` and `ADMIN_PASSWORD` has 12 or more characters. The compose file disables Elasticsearch security for local development only. These controls are not a compliance certification.
