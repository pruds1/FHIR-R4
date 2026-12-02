# HL7 v2 messages

Supported triggers: `ADT^A01`, `ADT^A03`, `ADT^A04`, `ADT^A08`, `ORU^R01`.

MLLP framing is `0x0B` + message + `0x1C` + `0x0D`. The parser accepts `\n` and `\r\n` and normalizes segment breaks to `\r`.

ACK messages contain `MSH` and `MSA`. `ERR` is added for `AE` and `AR`. `MSA-2` echoes the original `MSH-10`. The ACK control id is new.

| Code | Meaning in this engine |
|---|---|
| AA | Accepted, or duplicate of a message that already completed or is in flight |
| AE | Missing clinical data, bad data type, or duplicate of a message that did not complete (HL7 0357 code 205) |
| AR | Malformed structure, unsupported type or event, or unsupported version |

Sample messages live in `packages/hl7-parser/src/test-messages.ts`. Patients are synthetic: SAMPLE^ALEX^Q, MRN10001, and SAMPLE^BLAKE^R, MRN10002.

Known LOINC codes used in the ORU fixture, taken from the sender rather than invented by the mapper:

- `58410-2` CBC panel - Blood by Automated count
- `718-7` Hemoglobin [Mass/volume] in Blood
- `6690-2` Leukocytes [#/volume] in Blood
