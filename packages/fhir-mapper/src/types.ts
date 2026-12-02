export interface FhirCoding {
  system?: string;
  code?: string;
  display?: string;
}

export interface FhirIdentifier {
  system?: string;
  value: string;
  type?: { coding?: FhirCoding[] };
}

export interface FhirReference {
  reference: string;
}

export interface FhirMeta {
  tag?: FhirCoding[];
}

export interface FhirPatient {
  resourceType: 'Patient';
  identifier: FhirIdentifier[];
  active: boolean;
  name: Array<{ use: string; family?: string; given?: string[] }>;
  gender: 'male' | 'female' | 'other' | 'unknown';
  birthDate?: string;
  deceasedBoolean?: boolean;
  address?: Array<{
    use: string;
    line?: string[];
    city?: string;
    state?: string;
    postalCode?: string;
    country?: string;
  }>;
  telecom?: Array<{ system: string; value: string; use?: string }>;
  meta?: FhirMeta;
}

export interface FhirEncounter {
  resourceType: 'Encounter';
  identifier: FhirIdentifier[];
  status: 'planned' | 'arrived' | 'triaged' | 'in-progress' | 'onleave' | 'finished' | 'cancelled' | 'entered-in-error' | 'unknown';
  class: FhirCoding;
  type?: Array<{ text?: string }>;
  subject: FhirReference;
  period?: { start?: string; end?: string };
  meta?: FhirMeta;
}

export interface FhirQuantity {
  value?: number;
  comparator?: '<' | '<=' | '>=' | '>';
  unit?: string;
  system?: string;
  code?: string;
}

export interface FhirObservation {
  resourceType: 'Observation';
  identifier: FhirIdentifier[];
  status: string;
  code: { coding?: FhirCoding[]; text?: string };
  subject: FhirReference;
  encounter?: FhirReference;
  effectiveDateTime?: string;
  valueQuantity?: FhirQuantity;
  valueString?: string;
  valueCodeableConcept?: { coding?: FhirCoding[]; text?: string };
  interpretation?: Array<{ coding: FhirCoding[] }>;
  referenceRange?: Array<{ low?: FhirQuantity; high?: FhirQuantity; text?: string }>;
  meta?: FhirMeta;
}

export interface FhirDiagnosticReport {
  resourceType: 'DiagnosticReport';
  identifier: FhirIdentifier[];
  status: string;
  code: { coding?: FhirCoding[]; text?: string };
  subject: FhirReference;
  encounter?: FhirReference;
  effectiveDateTime?: string;
  issued?: string;
  result?: FhirReference[];
  meta?: FhirMeta;
}

export type FhirResource = FhirPatient | FhirEncounter | FhirObservation | FhirDiagnosticReport;

export interface FhirBundleEntry {
  fullUrl: string;
  resource: FhirResource;
  request: {
    method: 'PUT';
    url: string;
  };
}

export interface FhirBundle {
  resourceType: 'Bundle';
  type: 'transaction';
  timestamp: string;
  entry: FhirBundleEntry[];
}

export interface MappingOptions {
  mrnSystem: string;
  encounterIdentifierSystem: string;
  observationIdentifierSystem: string;
  reportIdentifierSystem: string;
  messageTagSystem: string;
  localCodeSystem: string;
  defaultTimezoneOffset: string;
}

export const DEFAULT_MAPPING_OPTIONS: MappingOptions = {
  mrnSystem: 'http://hl7-fhir-bridge.local/identifier/mrn',
  encounterIdentifierSystem: 'http://hl7-fhir-bridge.local/identifier/visit-number',
  observationIdentifierSystem: 'http://hl7-fhir-bridge.local/identifier/observation',
  reportIdentifierSystem: 'http://hl7-fhir-bridge.local/identifier/filler-order',
  messageTagSystem: 'http://hl7-fhir-bridge.local/tag/message-control-id',
  localCodeSystem: 'http://hl7-fhir-bridge.local/codes',
  defaultTimezoneOffset: '+00:00',
};

export interface MappingWarning {
  location: string;
  message: string;
}

export interface MappingResult {
  bundle?: FhirBundle;
  errors: string[];
  warnings: MappingWarning[];
  patientIdentifier?: string;
}
