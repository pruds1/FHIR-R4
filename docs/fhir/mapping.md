# FHIR R4 mapping

| HL7 | FHIR |
|---|---|
| PID | Patient |
| PV1 | Encounter |
| OBR | DiagnosticReport |
| OBX | Observation |
| MSH-10 | meta.tag on the resources |

Identifier systems:

- `http://hl7-fhir-bridge.local/identifier/mrn`
- `http://hl7-fhir-bridge.local/identifier/visit-number`
- `http://hl7-fhir-bridge.local/identifier/observation`
- `http://hl7-fhir-bridge.local/identifier/filler-order`
- `http://hl7-fhir-bridge.local/tag/message-control-id`

`http://loinc.org` is used only when the HL7 coding system is `LN`, `L`, `LOINC`, or `http://loinc.org`. Other systems are recorded as `http://hl7-fhir-bridge.local/codes/{system}` and a warning is returned. The mapper does not invent LOINC codes.

UCUM `http://unitsofmeasure.org` is applied when the sender marks the unit system as UCUM or the unit is in the mapper allowlist: `g/dL`, `mg/dL`, `kg`, `g`, `Cel`, `mm[Hg]`, `%`, `10*3/uL`, `10*6/uL`, `mmol/L`, `umol/L`, `g/L`, `ng/mL`, `pg`, `fL`, `m`, `cm`, `/uL`.

Encounter class uses v3 ActCode: I IMP, O AMB, E EMER, P PRENC, B OBSENC. Unknown class is NullFlavor `UNK`.

Dates with an explicit offset such as `-0700` become `-07:00`. Otherwise `DEFAULT_TIMEZONE_OFFSET` is applied. The default is `+00:00`.

Transaction entries are conditional `PUT` requests. The URL keeps the identifier system and value separated by an unencoded pipe, with each part encoded.
