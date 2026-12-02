const base = (process.env.HAPI_BASE_URL || 'http://127.0.0.1:8080/fhir').replace(/\/$/, '');
const mrn = `MRN-ROUNDTRIP-${Date.now()}`;
const visit = `VN-ROUNDTRIP-${Date.now()}`;
const system = 'http://hl7-fhir-bridge.local/identifier/mrn';
const visitSystem = 'http://hl7-fhir-bridge.local/identifier/visit-number';

async function request(method, path, body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { accept: 'application/fhir+json', 'content-type': 'application/fhir+json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text.slice(0, 500) };
  }
  return { status: response.status, json };
}

function patient(active) {
  return {
    resourceType: 'Patient',
    identifier: [{ system, value: mrn }],
    active,
    name: [{ family: 'SAMPLE', given: ['ALEX'] }],
    gender: 'male',
    birthDate: '1985-03-14',
  };
}

const metadata = await request('GET', '/metadata');
if (metadata.status !== 200) {
  console.error(JSON.stringify({ step: 'metadata', status: metadata.status }));
  process.exit(1);
}

const bundle = {
  resourceType: 'Bundle',
  type: 'transaction',
  entry: [
    {
      fullUrl: 'urn:uuid:patient',
      resource: patient(true),
      request: { method: 'PUT', url: `Patient?identifier=${encodeURIComponent(system)}|${encodeURIComponent(mrn)}` },
    },
    {
      fullUrl: 'urn:uuid:encounter',
      resource: {
        resourceType: 'Encounter',
        status: 'in-progress',
        class: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code: 'IMP' },
        subject: { reference: 'urn:uuid:patient' },
        identifier: [{ system: visitSystem, value: visit }],
      },
      request: { method: 'PUT', url: `Encounter?identifier=${encodeURIComponent(visitSystem)}|${encodeURIComponent(visit)}` },
    },
    {
      fullUrl: 'urn:uuid:observation',
      resource: {
        resourceType: 'Observation',
        status: 'final',
        code: { coding: [{ system: 'http://loinc.org', code: '718-7', display: 'Hemoglobin [Mass/volume] in Blood' }] },
        subject: { reference: 'urn:uuid:patient' },
        encounter: { reference: 'urn:uuid:encounter' },
        valueQuantity: { value: 13.4, unit: 'g/dL', system: 'http://unitsofmeasure.org', code: 'g/dL' },
      },
      request: { method: 'POST', url: 'Observation' },
    },
  ],
};

const created = await request('POST', '', bundle);
const replay = await request('POST', '', {
  ...bundle,
  entry: bundle.entry.slice(0, 2).map((entry, index) => (index === 0 ? { ...entry, resource: patient(false) } : entry)),
});
const search = await request('GET', `/Patient?identifier=${encodeURIComponent(`${system}|${mrn}`)}`);
const total = search.json?.total ?? search.json?.entry?.length ?? 0;
const ok = created.status >= 200 && created.status < 300 && replay.status >= 200 && replay.status < 300 && total === 1;
console.log(JSON.stringify({
  base,
  fhirVersion: metadata.json?.fhirVersion,
  createStatus: created.status,
  replayStatus: replay.status,
  patientMatches: total,
  idempotent: total === 1,
  ok,
}, null, 2));
process.exit(ok ? 0 : 1);
