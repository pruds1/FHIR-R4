# Security architecture

Controls that are implemented:

- Secrets come from the environment. `.env`, `.secrets/`, and private keys are gitignored.
- JWT bearer authentication on the HTTP API, with roles `admin`, `operator`, and `viewer`.
- bcrypt password hashes for local users. An admin is seeded only when `SEED_ADMIN=true` and the password is at least 12 characters.
- Helmet, CORS allow-list, 1 MB body limit, and a request rate limit.
- Subscription notifications require `X-Subscription-Token`, compared with a timing-safe equality check.
- PHI-oriented logging redacts raw messages, tokens, secrets, and bundles. Viewer API responses mask identifiers.
- MLLP has no application authentication. Restrict that port to the interface network.

These controls are not a HIPAA certification and do not make a deployment compliant. Operators still need a BAA where required, encryption in transit terminated at the ingress, key management, backup protection, access review, and a breach process.

Epic private keys are read from `EPIC_PRIVATE_KEY` or `EPIC_PRIVATE_KEY_PATH`. They are not written to logs or to the dashboard.
