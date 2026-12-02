# ADR-001: Modular TypeScript integration engine

## Status

Accepted

## Decision

Build one NestJS process that owns MLLP, validation, mapping, FHIR submission, retries, and the dashboard API. Keep the parser and mapper as plain TypeScript packages so they can be tested without Nest, PostgreSQL, or HAPI.

Use PostgreSQL for message state and Redis plus BullMQ when `REDIS_URL` is set and `PROCESSING_MODE` is not `sync`. Without Redis the engine submits to FHIR before returning the ACK, so a caller still learns whether the downstream call succeeded.

Use conditional FHIR updates on business identifiers for idempotency. Duplicate `MSH-10` values from the same sending facility do not create a second FHIR transaction.

Epic uses SMART Backend Services with RS384 client assertions, matching Epic's backend-services profile. The sandbox was not called. `apps/epic-mock` implements that profile for local tests.

## Consequences

HAPI FHIR JPA Server `hapiproject/hapi:v8.12.0-2` is the Compose target because that line documents rest-hook subscription configuration. Image v9.0.0-1 also exists and was not pulled here. HAPI FHIR CLI 9.0.0 was checked on this machine and does not include a server command, so it is not a substitute for the Docker image.

Mirth Connect `nextgenhealthcare/connect:4.5.2` is MPL-2.0 and publishes an arm64 image. Channel import is an Administrator XML file. The image does not auto-import that file, and its upstream initial login is `admin` / `admin`, which must be rotated. That password is the image default, not a secret created by this project.
