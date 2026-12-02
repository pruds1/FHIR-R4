export interface Hl7ComponentRepetition {
  raw: string;
  components: string[][];
}

export interface Hl7Field {
  raw: string;
  repetitions: Hl7ComponentRepetition[];
}

export interface Hl7Segment {
  name: string;
  raw: string;
  fields: Hl7Field[];
}

export interface CodedElement {
  code: string;
  text: string;
  system: string;
}

export interface PersonName {
  family: string;
  given: string;
  middle: string;
  suffix: string;
  prefix: string;
}

export interface PatientIdentifier {
  id: string;
  checkDigit: string;
  checkDigitScheme: string;
  assigningAuthority: string;
  identifierType: string;
}

export interface PidSegment {
  setId: string;
  identifiers: PatientIdentifier[];
  name: PersonName;
  dateOfBirth: string;
  gender: string;
  address: {
    line: string[];
    city: string;
    state: string;
    postalCode: string;
    country: string;
  };
  phone: string;
  email: string;
  maritalStatus: string;
  accountNumber: string;
  deathIndicator: string;
}

export interface Pv1Segment {
  setId: string;
  patientClass: string;
  location: {
    pointOfCare: string;
    room: string;
    bed: string;
    facility: string;
  };
  admissionType: string;
  attendingDoctor: PersonName & { id: string };
  visitNumber: string;
  admitDateTime: string;
  dischargeDateTime: string;
}

export interface ObxSegment {
  setId: string;
  valueType: string;
  identifier: CodedElement;
  value: string;
  valueComponents: string[];
  units: CodedElement;
  referenceRange: string;
  abnormalFlags: string;
  resultStatus: string;
  observationDateTime: string;
}

export interface ObrSegment {
  setId: string;
  placerOrderNumber: string;
  fillerOrderNumber: string;
  serviceId: CodedElement;
  observationDateTime: string;
  orderingProvider: PersonName & { id: string };
  resultsDateTime: string;
  resultStatus: string;
  observations: ObxSegment[];
}

export interface MshSegment {
  fieldSeparator: string;
  encodingCharacters: string;
  sendingApplication: string;
  sendingFacility: string;
  receivingApplication: string;
  receivingFacility: string;
  dateTime: string;
  messageType: string;
  triggerEvent: string;
  messageStructure: string;
  controlId: string;
  processingId: string;
  version: string;
  characterSet: string;
}

export interface ParsedHl7Message {
  raw: string;
  segments: Array<{ name: string; fields: string[] }>;
  msh: MshSegment;
  pid?: PidSegment;
  pv1?: Pv1Segment;
  obrs: ObrSegment[];
}

export class Hl7ParseError extends Error {
  readonly ackCode: 'AE' | 'AR';
  readonly hl7Code: string;

  constructor(message: string, ackCode: 'AE' | 'AR', hl7Code: string) {
    super(message);
    this.name = 'Hl7ParseError';
    this.ackCode = ackCode;
    this.hl7Code = hl7Code;
  }
}

export interface ValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  location: string;
  message: string;
  ackCode: 'AE' | 'AR';
}

export interface ValidationResult {
  valid: boolean;
  ackCode: 'AA' | 'AE' | 'AR';
  issues: ValidationIssue[];
}

export interface ValidationRules {
  supportedMessageTypes: string[];
  requirePidFor: string[];
  requirePv1For: string[];
  requireOrdersFor: string[];
  maxMessageLength: number;
}

export const DEFAULT_VALIDATION_RULES: ValidationRules = {
  supportedMessageTypes: ['ADT^A01', 'ADT^A03', 'ADT^A04', 'ADT^A08', 'ORU^R01'],
  requirePidFor: ['ADT^A01', 'ADT^A03', 'ADT^A04', 'ADT^A08', 'ORU^R01'],
  requirePv1For: ['ADT^A01', 'ADT^A03', 'ADT^A04', 'ADT^A08'],
  requireOrdersFor: ['ORU^R01'],
  maxMessageLength: 1_000_000,
};

export const SUPPORTED_TRIGGERS = ['ADT^A01', 'ADT^A03', 'ADT^A04', 'ADT^A08', 'ORU^R01'] as const;
export type SupportedTrigger = (typeof SUPPORTED_TRIGGERS)[number];
