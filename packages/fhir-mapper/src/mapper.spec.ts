import { ADT_A01, ADT_A03, ADT_A04, ADT_A08, ORU_R01, parseHl7 } from '@hl7-fhir/hl7-parser';
import { conditionalUrl, mapHl7ToFhir } from './mapper';
import { FhirDiagnosticReport, FhirEncounter, FhirObservation, FhirPatient } from './types';

describe('HL7 to FHIR mapping', () => {
  it('maps ADT^A01 PID and PV1 into Patient and Encounter', () => {
    const result = mapHl7ToFhir(parseHl7(ADT_A01), undefined, new Date('2026-12-01T18:00:00Z'));
    expect(result.errors).toEqual([]);
    const patient = resource<FhirPatient>(result.bundle, 'Patient');
    const encounter = resource<FhirEncounter>(result.bundle, 'Encounter');
    expect(patient.identifier[0]).toMatchObject({
      system: 'http://hl7-fhir-bridge.local/identifier/mrn',
      value: 'MRN10001',
    });
    expect(patient.gender).toBe('male');
    expect(patient.birthDate).toBe('1985-03-14');
    expect(patient.name[0]).toMatchObject({ family: 'SAMPLE', given: ['ALEX', 'Q'] });
    expect(patient.address?.[0]?.city).toBe('TESTVILLE');
    expect(patient.telecom?.[0]).toMatchObject({ system: 'phone', value: '5555550100' });
    expect(encounter.status).toBe('in-progress');
    expect(encounter.class.code).toBe('IMP');
    expect(encounter.subject.reference).toBe(entry(result.bundle, 'Patient')?.fullUrl);
    expect(encounter.period?.start).toBe('2026-12-01T10:15:00+00:00');
    expect(entry(result.bundle, 'Patient')?.request.url).toBe(
      conditionalUrl('Patient', 'http://hl7-fhir-bridge.local/identifier/mrn', 'MRN10001'),
    );
  });

  it('maps ADT^A03 as a finished encounter and ADT^A04 as an arrived ambulatory encounter', () => {
    const discharge = mapHl7ToFhir(parseHl7(ADT_A03));
    const register = mapHl7ToFhir(parseHl7(ADT_A04));
    expect(resource<FhirEncounter>(discharge.bundle, 'Encounter').status).toBe('finished');
    expect(resource<FhirEncounter>(discharge.bundle, 'Encounter').period?.end).toBe('2026-12-02T15:45:00+00:00');
    expect(resource<FhirPatient>(register.bundle, 'Patient').gender).toBe('female');
    expect(resource<FhirEncounter>(register.bundle, 'Encounter')).toMatchObject({
      status: 'arrived',
      class: { code: 'AMB' },
    });
  });

  it('keeps the same conditional update URL when ADT^A08 changes demographics', () => {
    const admit = mapHl7ToFhir(parseHl7(ADT_A01));
    const update = mapHl7ToFhir(parseHl7(ADT_A08));
    expect(entry(admit.bundle, 'Patient')?.request.url).toBe(entry(update.bundle, 'Patient')?.request.url);
    expect(entry(admit.bundle, 'Encounter')?.request.url).toBe(entry(update.bundle, 'Encounter')?.request.url);
    expect(resource<FhirPatient>(update.bundle, 'Patient').address?.[0]?.line).toEqual(['9 REVISED RD']);
  });

  it('maps ORU observations with the LOINC codes supplied in the message', () => {
    const result = mapHl7ToFhir(parseHl7(ORU_R01));
    expect(result.errors).toEqual([]);
    const observations = (result.bundle?.entry ?? [])
      .map((item) => item.resource)
      .filter((item): item is FhirObservation => item.resourceType === 'Observation');
    expect(observations).toHaveLength(2);
    expect(observations[0]?.code.coding?.[0]).toEqual({
      system: 'http://loinc.org',
      code: '718-7',
      display: 'Hemoglobin [Mass/volume] in Blood',
    });
    expect(observations[0]?.valueQuantity).toMatchObject({
      value: 13.4,
      code: 'g/dL',
      system: 'http://unitsofmeasure.org',
    });
    expect(observations[0]?.interpretation?.[0]?.coding[0]?.code).toBe('L');
    expect(observations[0]?.referenceRange?.[0]?.low?.value).toBe(13.5);
    expect(observations[0]?.referenceRange?.[0]?.high?.value).toBe(17.5);
    expect(observations[0]?.subject.reference).toBe(entry(result.bundle, 'Patient')?.fullUrl);
    expect(observations[0]?.encounter?.reference).toBe(entry(result.bundle, 'Encounter')?.fullUrl);
    expect(observations[1]?.code.coding?.[0]?.code).toBe('6690-2');
    const report = resource<FhirDiagnosticReport>(result.bundle, 'DiagnosticReport');
    expect(report.code.coding?.[0]?.code).toBe('58410-2');
    expect(report.code.coding?.[0]?.system).toBe('http://loinc.org');
    expect(report.result).toHaveLength(2);
  });

  it('does not invent a LOINC system for a local code', () => {
    const raw = ORU_R01.replace('718-7^Hemoglobin [Mass/volume] in Blood^LN', 'LOCAL-HGB^Hemoglobin manual^99LAB');
    const result = mapHl7ToFhir(parseHl7(raw));
    const observation = (result.bundle?.entry ?? [])
      .map((item) => item.resource)
      .find((item): item is FhirObservation => item.resourceType === 'Observation' && item.code.coding?.[0]?.code === 'LOCAL-HGB');
    expect(observation?.code.coding?.[0]?.system).toBe('http://hl7-fhir-bridge.local/codes/99LAB');
    expect(result.warnings.some((warning) => warning.message.includes('not a LOINC'))).toBe(true);
  });

  it('honors an explicit HL7 timezone offset', () => {
    const raw = ADT_A01.replace('20261201101500', '20261201101500-0700');
    const result = mapHl7ToFhir(parseHl7(raw));
    expect(resource<FhirEncounter>(result.bundle, 'Encounter').period?.start).toBe('2026-12-01T10:15:00-07:00');
  });
});

function entry<T extends { resourceType: string }>(bundle: { entry: Array<{ fullUrl: string; resource: { resourceType: string } }> } | undefined, type: T['resourceType']) {
  return bundle?.entry.find((item) => item.resource.resourceType === type) as { fullUrl: string; resource: T; request: { url: string } } | undefined;
}

function resource<T extends { resourceType: string }>(bundle: { entry: Array<{ fullUrl: string; resource: { resourceType: string } }> } | undefined, type: T['resourceType']): T {
  const found = entry<T>(bundle, type);
  if (!found) {
    throw new Error(`missing ${type}`);
  }
  return found.resource;
}
