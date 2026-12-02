import { randomUUID } from 'crypto';
import { ParsedHl7Message, PidSegment, Pv1Segment, parseHl7DateTime } from '@hl7-fhir/hl7-parser';
import {
  DEFAULT_MAPPING_OPTIONS,
  FhirBundle,
  FhirCoding,
  FhirDiagnosticReport,
  FhirEncounter,
  FhirObservation,
  FhirPatient,
  FhirQuantity,
  MappingOptions,
  MappingResult,
} from './types';

const UCUM = 'http://unitsofmeasure.org';
const LOINC = 'http://loinc.org';
const KNOWN_UCUM = new Set([
  'g/dL',
  'mg/dL',
  'kg',
  'g',
  'Cel',
  'mm[Hg]',
  '%',
  '10*3/uL',
  '10*6/uL',
  'mmol/L',
  'umol/L',
  'g/L',
  'ng/mL',
  'pg',
  'fL',
  'm',
  'cm',
  '/uL',
]);

const GENDER: Record<string, FhirPatient['gender']> = {
  M: 'male',
  F: 'female',
  O: 'other',
  A: 'other',
  U: 'unknown',
  N: 'unknown',
};

const CLASS_MAP: Record<string, FhirCoding> = {
  E: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code: 'EMER', display: 'emergency' },
  I: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code: 'IMP', display: 'inpatient encounter' },
  O: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code: 'AMB', display: 'ambulatory' },
  P: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code: 'PRENC', display: 'pre-admission' },
  R: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code: 'AMB', display: 'ambulatory' },
  B: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code: 'OBSENC', display: 'observation encounter' },
};

const OBS_STATUS: Record<string, string> = {
  F: 'final',
  C: 'corrected',
  P: 'preliminary',
  X: 'cancelled',
  I: 'registered',
  R: 'preliminary',
  S: 'preliminary',
  U: 'final',
  D: 'cancelled',
  W: 'entered-in-error',
  N: 'unknown',
};

const INTERPRETATION: Record<string, string> = {
  L: 'Low',
  H: 'High',
  LL: 'Critical low',
  HH: 'Critical high',
  A: 'Abnormal',
  N: 'Normal',
  AA: 'Critical abnormal',
};

export function conditionalUrl(resourceType: string, system: string, value: string): string {
  return `${resourceType}?identifier=${encodeURIComponent(system)}|${encodeURIComponent(value)}`;
}

function primaryMrn(pid: PidSegment): { value: string; systemType: string } | undefined {
  const mrn = pid.identifiers.find((identifier) => identifier.identifierType === 'MR') ?? pid.identifiers[0];
  if (!mrn) {
    return undefined;
  }
  return { value: mrn.id, systemType: mrn.identifierType };
}

function codeSystem(rawSystem: string, options: MappingOptions): { system: string; loinc: boolean } {
  const normalized = rawSystem.trim().toUpperCase();
  if (['LN', 'L', 'LOINC', 'HTTP://LOINC.ORG'].includes(normalized)) {
    return { system: LOINC, loinc: true };
  }
  if (!rawSystem) {
    return { system: options.localCodeSystem, loinc: false };
  }
  if (/^https?:\/\//i.test(rawSystem)) {
    return { system: rawSystem, loinc: rawSystem === LOINC };
  }
  return { system: `${options.localCodeSystem}/${encodeURIComponent(rawSystem)}`, loinc: false };
}

function unit(code: string, text: string, system: string): Pick<FhirQuantity, 'unit' | 'system' | 'code'> {
  const assertedUcum = system.toUpperCase() === 'UCUM' || system === UCUM;
  const known = KNOWN_UCUM.has(code);
  if (!code && !text) {
    return {};
  }
  return {
    unit: text || code,
    code: code || undefined,
    system: assertedUcum || known ? UCUM : undefined,
  };
}

function encounterStatus(trigger: string, discharge?: string): FhirEncounter['status'] {
  if (trigger === 'A03' || discharge) {
    return 'finished';
  }
  if (trigger === 'A04') {
    return 'arrived';
  }
  if (trigger === 'A01' || trigger === 'A08') {
    return 'in-progress';
  }
  return 'unknown';
}

function mapPatient(message: ParsedHl7Message, options: MappingOptions, patientUrn: string): { patient: FhirPatient; mrn: string } | { error: string } {
  const pid = message.pid;
  if (!pid) {
    return { error: 'Cannot map Patient without PID' };
  }
  const mrn = primaryMrn(pid);
  if (!mrn) {
    return { error: 'Cannot map Patient without an identifier' };
  }
  const birth = pid.dateOfBirth ? parseHl7DateTime(pid.dateOfBirth, options.defaultTimezoneOffset) : undefined;
  if (pid.dateOfBirth && !birth?.date) {
    return { error: 'Patient birth date could not be converted' };
  }
  const telecom: Array<{ system: string; value: string; use?: string }> = [];
  if (pid.phone) {
    telecom.push({ system: 'phone', value: pid.phone, use: 'home' });
  }
  if (pid.email) {
    telecom.push({ system: 'email', value: pid.email });
  }
  const patient: FhirPatient = {
    resourceType: 'Patient',
    identifier: pid.identifiers.map((identifier) => ({
      system: options.mrnSystem,
      value: identifier.id,
      type: identifier.identifierType
        ? { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/v2-0203', code: identifier.identifierType }] }
        : undefined,
    })),
    active: true,
    name: [
      {
        use: 'official',
        family: pid.name.family || undefined,
        given: [pid.name.given, pid.name.middle].filter(Boolean),
      },
    ],
    gender: GENDER[pid.gender] ?? 'unknown',
    birthDate: birth?.date,
    deceasedBoolean: pid.deathIndicator.toUpperCase() === 'Y' ? true : undefined,
    address: pid.address.line.length || pid.address.city
      ? [
          {
            use: 'home',
            line: pid.address.line,
            city: pid.address.city || undefined,
            state: pid.address.state || undefined,
            postalCode: pid.address.postalCode || undefined,
            country: pid.address.country || undefined,
          },
        ]
      : undefined,
    telecom: telecom.length > 0 ? telecom : undefined,
    meta: { tag: [{ system: options.messageTagSystem, code: message.msh.controlId }] },
  };
  void patientUrn;
  return { patient, mrn: mrn.value };
}

function mapEncounter(
  message: ParsedHl7Message,
  pv1: Pv1Segment,
  options: MappingOptions,
  patientUrn: string,
): { encounter: FhirEncounter; visit: string } | { error: string } {
  const visit = pv1.visitNumber || message.pid?.accountNumber || '';
  if (!visit) {
    return { error: 'Encounter identifier is missing' };
  }
  const start = pv1.admitDateTime ? parseHl7DateTime(pv1.admitDateTime, options.defaultTimezoneOffset) : undefined;
  const end = pv1.dischargeDateTime ? parseHl7DateTime(pv1.dischargeDateTime, options.defaultTimezoneOffset) : undefined;
  if (pv1.admitDateTime && !start?.dateTime && !start?.date) {
    return { error: 'Admit date/time could not be converted' };
  }
  const encounter: FhirEncounter = {
    resourceType: 'Encounter',
    identifier: [{ system: options.encounterIdentifierSystem, value: visit }],
    status: encounterStatus(message.msh.triggerEvent, pv1.dischargeDateTime),
    class: CLASS_MAP[pv1.patientClass] ?? {
      system: 'http://terminology.hl7.org/CodeSystem/v3-NullFlavor',
      code: 'UNK',
      display: `Unmapped patient class ${pv1.patientClass || 'blank'}`,
    },
    type: pv1.admissionType ? [{ text: pv1.admissionType }] : undefined,
    subject: { reference: patientUrn },
    period: start || end ? { start: start?.dateTime ?? start?.date, end: end?.dateTime ?? end?.date } : undefined,
    meta: { tag: [{ system: options.messageTagSystem, code: message.msh.controlId }] },
  };
  return { encounter, visit };
}

function parseRange(raw: string, quantity: Pick<FhirQuantity, 'unit' | 'system' | 'code'>): FhirObservation['referenceRange'] {
  const text = raw.trim();
  if (!text) {
    return undefined;
  }
  const between = /^(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)$/.exec(text);
  if (between) {
    return [{
      low: { ...quantity, value: Number(between[1]) },
      high: { ...quantity, value: Number(between[2]) },
    }];
  }
  return [{ text }];
}

function mapObservationValue(valueType: string, raw: string, components: string[], units: Pick<FhirQuantity, 'unit' | 'system' | 'code'>): Pick<FhirObservation, 'valueQuantity' | 'valueString' | 'valueCodeableConcept'> | { error: string } {
  if (valueType === 'NM' || valueType === 'SN' || valueType === '') {
    const comparator = /^([<>]=?)/.exec(raw)?.[1] as FhirQuantity['comparator'] | undefined;
    const numeric = Number((comparator ? raw.slice(comparator.length) : raw).trim());
    if (Number.isNaN(numeric)) {
      return { error: `Observation value ${raw} is not numeric` };
    }
    return { valueQuantity: { ...units, value: numeric, comparator } };
  }
  if (valueType === 'ST' || valueType === 'TX' || valueType === 'FT') {
    return { valueString: raw };
  }
  if (valueType === 'CE' || valueType === 'CWE') {
    return {
      valueCodeableConcept: {
        coding: [{ code: components[0], display: components[1], system: components[2] || undefined }],
        text: components[1] || components[0],
      },
    };
  }
  return { valueString: raw };
}

export function mapHl7ToFhir(message: ParsedHl7Message, options: MappingOptions = DEFAULT_MAPPING_OPTIONS, now = new Date()): MappingResult {
  const warnings: MappingResult['warnings'] = [];
  const errors: string[] = [];
  const patientUrn = `urn:uuid:${randomUUID()}`;
  const mappedPatient = mapPatient(message, options, patientUrn);
  if ('error' in mappedPatient) {
    return { errors: [mappedPatient.error], warnings };
  }
  const entries: FhirBundle['entry'] = [
    {
      fullUrl: patientUrn,
      resource: mappedPatient.patient,
      request: { method: 'PUT', url: conditionalUrl('Patient', options.mrnSystem, mappedPatient.mrn) },
    },
  ];
  let encounterUrn: string | undefined;
  if (message.pv1) {
    const mappedEncounter = mapEncounter(message, message.pv1, options, patientUrn);
    if ('error' in mappedEncounter) {
      errors.push(mappedEncounter.error);
    } else {
      encounterUrn = `urn:uuid:${randomUUID()}`;
      entries.push({
        fullUrl: encounterUrn,
        resource: mappedEncounter.encounter,
        request: {
          method: 'PUT',
          url: conditionalUrl('Encounter', options.encounterIdentifierSystem, mappedEncounter.visit),
        },
      });
    }
  }
  for (const obr of message.obrs) {
    const observationRefs: string[] = [];
    for (const obx of obr.observations) {
      const coding = codeSystem(obx.identifier.system, options);
      if (!coding.loinc) {
        warnings.push({
          location: `OBX-${obx.setId || '?'}`,
          message: `Code ${obx.identifier.code || '(blank)'} is not a LOINC-coded identifier and uses ${coding.system}`,
        });
      }
      if (!obx.identifier.code) {
        errors.push('Observation is missing a code');
        continue;
      }
      const units = unit(obx.units.code, obx.units.text, obx.units.system);
      if (obx.units.code && !units.system) {
        warnings.push({ location: `OBX-${obx.setId || '?'}-6`, message: `Unit ${obx.units.code} was not asserted as UCUM` });
      }
      const value = mapObservationValue(obx.valueType || 'ST', obx.value, obx.valueComponents, units);
      if ('error' in value) {
        errors.push(value.error);
        continue;
      }
      const effective = parseHl7DateTime(obx.observationDateTime || obr.observationDateTime, options.defaultTimezoneOffset);
      const key = [obr.fillerOrderNumber || obr.placerOrderNumber || obr.setId || 'obr', obx.setId || '1', obx.identifier.code].join('-');
      const observationUrn = `urn:uuid:${randomUUID()}`;
      const observation: FhirObservation = {
        resourceType: 'Observation',
        identifier: [{ system: options.observationIdentifierSystem, value: key }],
        status: OBS_STATUS[obx.resultStatus] ?? 'unknown',
        code: {
          coding: [{ system: coding.system, code: obx.identifier.code, display: obx.identifier.text || undefined }],
          text: obx.identifier.text || undefined,
        },
        subject: { reference: patientUrn },
        encounter: encounterUrn ? { reference: encounterUrn } : undefined,
        effectiveDateTime: effective?.dateTime ?? effective?.date,
        ...value,
        interpretation: obx.abnormalFlags && INTERPRETATION[obx.abnormalFlags]
          ? [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation', code: obx.abnormalFlags, display: INTERPRETATION[obx.abnormalFlags] }] }]
          : undefined,
        referenceRange: parseRange(obx.referenceRange, units),
        meta: { tag: [{ system: options.messageTagSystem, code: message.msh.controlId }] },
      };
      observationRefs.push(observationUrn);
      entries.push({
        fullUrl: observationUrn,
        resource: observation,
        request: { method: 'PUT', url: conditionalUrl('Observation', options.observationIdentifierSystem, key) },
      });
    }
    if (obr.serviceId.code || obr.fillerOrderNumber) {
      const service = codeSystem(obr.serviceId.system, options);
      const reportId = obr.fillerOrderNumber || obr.placerOrderNumber;
      if (!reportId) {
        warnings.push({ location: 'OBR-3', message: 'DiagnosticReport has no filler or placer number and was omitted' });
      } else {
        const effective = parseHl7DateTime(obr.observationDateTime, options.defaultTimezoneOffset);
        const issued = parseHl7DateTime(obr.resultsDateTime, options.defaultTimezoneOffset);
        const report: FhirDiagnosticReport = {
          resourceType: 'DiagnosticReport',
          identifier: [{ system: options.reportIdentifierSystem, value: reportId }],
          status: OBS_STATUS[obr.resultStatus] ?? 'final',
          code: {
            coding: obr.serviceId.code ? [{ system: service.system, code: obr.serviceId.code, display: obr.serviceId.text || undefined }] : [],
            text: obr.serviceId.text || undefined,
          },
          subject: { reference: patientUrn },
          encounter: encounterUrn ? { reference: encounterUrn } : undefined,
          effectiveDateTime: effective?.dateTime ?? effective?.date,
          issued: issued?.dateTime,
          result: observationRefs.map((reference) => ({ reference })),
          meta: { tag: [{ system: options.messageTagSystem, code: message.msh.controlId }] },
        };
        entries.push({
          fullUrl: `urn:uuid:${randomUUID()}`,
          resource: report,
          request: { method: 'PUT', url: conditionalUrl('DiagnosticReport', options.reportIdentifierSystem, reportId) },
        });
      }
    }
  }
  if (errors.length > 0) {
    return { errors, warnings, patientIdentifier: mappedPatient.mrn };
  }
  return {
    bundle: { resourceType: 'Bundle', type: 'transaction', timestamp: now.toISOString(), entry: entries },
    errors,
    warnings,
    patientIdentifier: mappedPatient.mrn,
  };
}
