# Epic on FHIR

Backend services use the SMART Backend Services profile:

- `grant_type=client_credentials`
- `client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer`
- JWT signed with RS384
- `iss` and `sub` are the client id
- `aud` is the token URL
- `exp` is four minutes out, inside Epic's five-minute limit

The public Epic sandbox R4 base is `https://fhir.epic.com/interconnect-fhir-oauth/api/FHIR/R4/` and the token endpoint commonly published for that sandbox is `https://fhir.epic.com/interconnect-fhir-oauth/oauth2/token`. Confirm both from the sandbox application's SMART configuration before use. Not every sandbox application enables Backend Services. This repository does not claim a successful sandbox call. No Epic credentials are stored here.

Set `EPIC_BASE_URL`, `EPIC_TOKEN_URL`, `EPIC_CLIENT_ID`, and either `EPIC_PRIVATE_KEY` or `EPIC_PRIVATE_KEY_PATH`.

`node scripts/init-env.mjs` generates a local RSA key pair under `.secrets/` and points the API at `apps/epic-mock` on port 4100. The mock serves Patient `e1001` and two LOINC observations. Start it with `EPIC_PUBLIC_KEY_PATH` set to the generated public key.
