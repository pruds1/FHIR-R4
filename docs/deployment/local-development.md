# Local development

1. Install Node.js 22 and, for Compose, Docker.
2. `node scripts/init-env.mjs`
3. `npm ci --ignore-scripts`
4. `npm run build:libs && npm run build -w @hl7-fhir/integration-api`
5. Start PostgreSQL and Redis, or use Compose.
6. `node apps/integration-api/dist/main.js`
7. `npm run dev -w @hl7-fhir/dashboard` and open `http://127.0.0.1:5173`

Without Redis, leave `PROCESSING_MODE=sync` or unset `REDIS_URL`. The API then submits to HAPI before it returns the ACK.

HAPI FHIR CLI 9.0.0 does not provide a `run-server` command. Use the Compose image `hapiproject/hapi:v8.12.0-2`, which serves FHIR at `http://127.0.0.1:8080/fhir`. That image was not started here because Docker is not installed.

When a server is already running, `node scripts/hapi-roundtrip.mjs` creates a Patient, Encounter, and Observation, replays the conditional updates, and checks that one Patient remains. Set `HAPI_BASE_URL` to the server's actual base.

Mirth is optional. Import `infrastructure/mirth/hl7-to-integration.xml` in the Administrator at `https://localhost:8443`. Rotate the upstream image's initial `admin` / `admin` login. The channel listens on 6661 and forwards to `integration-api:2575`.
