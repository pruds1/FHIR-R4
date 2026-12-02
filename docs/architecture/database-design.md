# Database design

PostgreSQL stores integration state. HAPI uses a separate `hapi` database. Redis stores BullMQ jobs only.

| Table | Purpose |
|---|---|
| users | Local dashboard accounts and bcrypt password hashes |
| messages | Original HL7, status, ACK, FHIR bundle, HAPI response |
| message_events | Status timeline |
| dead_letters | Unresolved terminal downstream failures |
| audit_logs | Sign-in-adjacent views, replays, and other audited actions |
| fhir_subscriptions | Rest-hook endpoints registered with this engine |
| subscription_notifications | Delivery status and a SHA-256 digest, not the full payload |
| epic_activity | Epic retrieval attempts without tokens |

`messages` has a unique index on `(sending_facility, message_control_id)`. Concurrent inserts rely on that constraint.

Local Compose sets `DB_SYNCHRONIZE=true` so TypeORM creates the integration tables. Production should set it to `false` and apply a reviewed migration. `infrastructure/postgres/init.sql` only creates the empty HAPI database.

Retention deletes messages, their events, and dead letters older than `RETENTION_DAYS` when the API starts.
