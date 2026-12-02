# HL7 v2 to FHIR R4 integration platform

This repository receives HL7 v2 ADT and ORU messages, validates them, maps them to FHIR R4 transaction Bundles, stores processing state, and submits the Bundles to a FHIR server. A React dashboard reads that state from the API. Epic on FHIR is implemented as SMART Backend Services, with a local mock so the client can be tested without sandbox credentials.

## Architecture

```mermaid
flowchart LR
  EHR[EHR or Mirth] --> MLLP[MLLP 2575]
  MLLP --> API[Integration API]
  API --> PG[(PostgreSQL)]
  API --> Redis[(Redis)]
  API --> HAPI[HAPI FHIR]
  API --> Dash[Dashboard]
  Epic[Epic or local mock] --> API
```

Parser and mapper packages do not import Nest or a database. The API owns the message lifecycle. See `docs/architecture/system-architecture.md`.

## Technology

Node.js 22, NestJS 10, TypeScript, PostgreSQL, Redis, BullMQ, HAPI FHIR JPA Server, React 18, Vite, Material UI, React Query, Recharts. Docker Compose and Kubernetes manifests are included. Tests run through `scripts/test-unit.mjs` because Jest can deadlock on this Node build; Jest configs remain in the packages.

## Supported HL7

`ADT^A01`, `ADT^A03`, `ADT^A04`, `ADT^A08`, `ORU^R01`. Details and synthetic samples are in `docs/hl7/messages.md`.

## FHIR mapping

PID to Patient, PV1 to Encounter, OBR to DiagnosticReport, OBX to Observation. Conditional updates use business identifiers. LOINC is applied only when the sender names a LOINC system. See `docs/fhir/mapping.md`.

## Epic

SMART Backend Services with RS384 client assertions. No sandbox call has been made from this workspace. Configure `EPIC_*` or use the local mock. See `docs/epic/integration.md`.

## Authentication

`POST /api/v1/auth/login` returns an 8-hour HS256 JWT. Roles are `admin`, `operator`, and `viewer`. Viewer responses mask patient identifiers and hide raw HL7. MLLP is not authenticated at the application layer; keep port 2575 on a private network. Subscription delivery uses `X-Subscription-Token`.

## Local installation

```shell
node scripts/init-env.mjs
npm ci --ignore-scripts
npm run build:libs
npm run build -w @hl7-fhir/integration-api
npm run build -w @hl7-fhir/epic-mock
```

`scripts/init-env.mjs` writes gitignored `.env` and `.secrets/*.pem`. It does not print the secrets.

Start PostgreSQL and Redis, then:

```shell
node apps/integration-api/dist/main.js
npm run dev -w @hl7-fhir/dashboard
```

The dashboard is `http://127.0.0.1:5173`. The API is `http://127.0.0.1:3000`. OpenAPI is `/docs`. Liveness is `/health/live`.

## Environment

Copy `.env.example`. Required values are a database (`DATABASE_URL` or `PGHOST`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`), `JWT_SECRET` of at least 32 characters, and `SUBSCRIPTION_SHARED_SECRET` of at least 16 characters. `scripts/init-env.mjs` fills a local `.env`.

`DB_SYNCHRONIZE=true` creates tables on startup and is appropriate for local development only.

## Docker Compose

```shell
node scripts/init-env.mjs
docker compose up --build
```

Services: integration API, dashboard, PostgreSQL, Redis, HAPI FHIR `hapiproject/hapi:v8.12.0-2`, Mirth Connect `nextgenhealthcare/connect:4.5.2`, Epic mock, Prometheus. Compose was not executed in this workspace because Docker is not installed. The HAPI image base path is `/fhir`.

## Database

PostgreSQL database `integration` holds message state. Database `hapi` is created by `infrastructure/postgres/init.sql` for the HAPI container. Table responsibilities are in `docs/architecture/database-design.md`.

## API

Authenticated routes live under `/api/v1`. Import `postman/hl7-fhir-integration.postman_collection.json`. Swagger UI is `/docs`.

## Mirth

Import `infrastructure/mirth/hl7-to-integration.xml` from the Mirth Administrator (`https://localhost:8443`). The selected image does not auto-import channels. Rotate the image's initial `admin` / `admin` login. The channel listens on 6661 and sends MLLP to `integration-api:2575`.

## HAPI FHIR

Compose sets the JDBC URL and mounts `infrastructure/hapi/application.yaml`, including `hapi.fhir.subscription.resthook_enabled: true`. Whether that image delivers rest-hook notifications to an external endpoint was not verified here. This engine also records its own subscription deliveries and stores a payload digest.

`node scripts/hapi-roundtrip.mjs` talks to whatever `HAPI_BASE_URL` points at. It does not start a server. HAPI FHIR CLI 9.0.0 has no server command, so the supported local server is the Compose image.

## Tests

```shell
npm test
```

That compiles the libraries, runs the unit specs, and runs the dashboard Vitest suite. Integration tests that need PostgreSQL, Redis, and a running HAPI server are not part of that command. Run `scripts/hapi-roundtrip.mjs` against a live server before claiming HAPI persistence.

## Troubleshooting

`docs/troubleshooting/common.md`.

## Security

`docs/architecture/security-architecture.md`. Do not treat this repository as a compliance certification. Fixtures use synthetic names only.

## Dashboard

Sign in with the seeded admin from `.env` when `SEED_ADMIN=true`. Overview, message explorer, message detail, FHIR explorer, dead letter, Epic, and monitoring pages call the API. Empty, loading, and error states are rendered from those responses. Counts are not hardcoded.

Screenshots were not captured because the dashboard was not run against a live authenticated session in this workspace. After the API and a seeded user are up, sign in at `http://127.0.0.1:5173/login`.
