# Troubleshooting

| Symptom | What to check |
|---|---|
| API exits on startup | `JWT_SECRET` length, `SUBSCRIPTION_SHARED_SECRET` length, and database settings |
| ACK AA but status stays VALIDATED | Async mode with Redis down, or the worker has not run |
| Status DEAD_LETTER after AA | FHIR server rejected the bundle or was unreachable until retries were exhausted. Read `errorMessage`. AA is not FHIR success |
| Duplicate resend returns AE 205 | The first copy failed or is in the dead letter queue. Use replay instead of sending the same MSH-10 again |
| Dashboard shows masked identifiers | The signed-in role is viewer |
| Epic status says not configured | `EPIC_BASE_URL`, token URL, client id, or private key is empty |
| HAPI metadata 404 | The Compose image base path is `/fhir`. HAPI FHIR CLI 9.0.0 cannot host that server |
| Mirth channel import fails | Recreate the TCP Listener on 6661 and TCP Sender to the API port 2575 with MLLP and template `${message.rawData}`. Queue the destination |
