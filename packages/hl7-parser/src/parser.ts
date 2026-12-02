import { normalizeHl7Newlines } from './mllp';
import {
  CodedElement,
  Hl7Field,
  Hl7ParseError,
  Hl7Segment,
  MshSegment,
  ObrSegment,
  ObxSegment,
  ParsedHl7Message,
  PersonName,
  PidSegment,
  Pv1Segment,
} from './types';

function splitEscaped(input: string, separator: string, escapeChar: string): string[] {
  const parts: string[] = [];
  let current = '';
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (char === escapeChar) {
      const close = input.indexOf(escapeChar, index + 1);
      if (close === -1) {
        current += input.slice(index);
        break;
      }
      current += input.slice(index, close + 1);
      index = close;
      continue;
    }
    if (char === separator) {
      parts.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts;
}

export function unescapeHl7(value: string, fieldSeparator: string, encoding: string): string {
  const component = encoding[0] ?? '^';
  const repetition = encoding[1] ?? '~';
  const escapeChar = encoding[2] ?? '\\';
  const subcomponent = encoding[3] ?? '&';
  const pattern = new RegExp(`${escapeForRegex(escapeChar)}([FSRET]|\\.br)${escapeForRegex(escapeChar)}`, 'g');
  return value.replace(pattern, (_match, token: string) => {
    switch (token) {
      case 'F':
        return fieldSeparator;
      case 'S':
        return component;
      case 'R':
        return repetition;
      case 'T':
        return subcomponent;
      case 'E':
        return escapeChar;
      case '.br':
        return '\n';
      default:
        return _match;
    }
  });
}

function escapeForRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function literalField(raw: string): Hl7Field {
  return { raw, repetitions: [{ raw, components: [[raw]] }] };
}

function parseField(
  raw: string,
  fieldSeparator: string,
  encoding: string,
): Hl7Field {
  const componentSep = encoding[0] ?? '^';
  const repetitionSep = encoding[1] ?? '~';
  const escapeChar = encoding[2] ?? '\\';
  const subSep = encoding[3] ?? '&';
  const repetitions = splitEscaped(raw, repetitionSep, escapeChar).map((repetition) => {
    const components = splitEscaped(repetition, componentSep, escapeChar).map((component) =>
      splitEscaped(component, subSep, escapeChar).map((sub) => unescapeHl7(sub, fieldSeparator, encoding)),
    );
    return { raw: repetition, components };
  });
  return { raw, repetitions };
}

export function getValue(
  segment: Hl7Segment | undefined,
  field: number,
  component = 1,
  repetition = 1,
  subcomponent = 1,
): string {
  const found = segment?.fields[field];
  if (!found) {
    return '';
  }
  const rep = found.repetitions[repetition - 1];
  if (!rep) {
    return '';
  }
  const comp = rep.components[component - 1];
  if (!comp) {
    return '';
  }
  return comp[subcomponent - 1] ?? '';
}

function parseSegment(raw: string, fieldSeparator: string, encoding: string): Hl7Segment {
  const name = raw.slice(0, 3);
  const fields: Hl7Field[] = [];
  if (name === 'MSH') {
    const separator = raw[3] ?? fieldSeparator;
    const mshEncoding = raw.slice(4, 8);
    const rest = raw.slice(8);
    const tail = rest.startsWith(separator) ? rest.slice(1) : rest;
    const parts = tail ? splitEscaped(tail, separator, mshEncoding[2] ?? '\\') : [];
    fields[1] = literalField(separator);
    fields[2] = literalField(mshEncoding);
    parts.forEach((part, index) => {
      fields[index + 3] = parseField(part, separator, mshEncoding);
    });
    return { name, raw, fields };
  }
  const parts = splitEscaped(raw, fieldSeparator, encoding[2] ?? '\\');
  for (let index = 1; index < parts.length; index += 1) {
    fields[index] = parseField(parts[index] ?? '', fieldSeparator, encoding);
  }
  return { name, raw, fields };
}

function coded(segment: Hl7Segment, field: number): CodedElement {
  return {
    code: getValue(segment, field, 1),
    text: getValue(segment, field, 2),
    system: getValue(segment, field, 3),
  };
}

function person(segment: Hl7Segment, field: number): PersonName & { id: string } {
  return {
    id: getValue(segment, field, 1),
    family: getValue(segment, field, 2),
    given: getValue(segment, field, 3),
    middle: getValue(segment, field, 4),
    suffix: getValue(segment, field, 5),
    prefix: getValue(segment, field, 6),
  };
}

function phoneFrom(segment: Hl7Segment, field: number): string {
  const direct = getValue(segment, field, 1);
  if (direct) {
    return direct;
  }
  const unformatted = getValue(segment, field, 12);
  if (unformatted) {
    return unformatted;
  }
  return [getValue(segment, field, 5), getValue(segment, field, 6), getValue(segment, field, 7)]
    .filter(Boolean)
    .join('');
}

function buildPid(segment: Hl7Segment): PidSegment {
  const identifiers = (segment.fields[3]?.repetitions ?? [])
    .map((repetition) => ({
      id: repetition.components[0]?.[0] ?? '',
      checkDigit: repetition.components[1]?.[0] ?? '',
      checkDigitScheme: repetition.components[2]?.[0] ?? '',
      assigningAuthority: repetition.components[3]?.[0] ?? '',
      identifierType: repetition.components[4]?.[0] ?? '',
    }))
    .filter((identifier) => identifier.id.length > 0);
  const line = [getValue(segment, 11, 1), getValue(segment, 11, 2)].filter(Boolean);
  return {
    setId: getValue(segment, 1),
    identifiers,
    name: {
      family: getValue(segment, 5, 1),
      given: getValue(segment, 5, 2),
      middle: getValue(segment, 5, 3),
      suffix: getValue(segment, 5, 4),
      prefix: getValue(segment, 5, 5),
    },
    dateOfBirth: getValue(segment, 7),
    gender: getValue(segment, 8),
    address: {
      line,
      city: getValue(segment, 11, 3),
      state: getValue(segment, 11, 4),
      postalCode: getValue(segment, 11, 5),
      country: getValue(segment, 11, 6),
    },
    phone: phoneFrom(segment, 13),
    email: getValue(segment, 13, 4),
    maritalStatus: getValue(segment, 16),
    accountNumber: getValue(segment, 18),
    deathIndicator: getValue(segment, 30),
  };
}

function buildPv1(segment: Hl7Segment): Pv1Segment {
  const doctor = person(segment, 7);
  return {
    setId: getValue(segment, 1),
    patientClass: getValue(segment, 2),
    location: {
      pointOfCare: getValue(segment, 3, 1),
      room: getValue(segment, 3, 2),
      bed: getValue(segment, 3, 3),
      facility: getValue(segment, 3, 4),
    },
    admissionType: getValue(segment, 4),
    attendingDoctor: doctor,
    visitNumber: getValue(segment, 19),
    admitDateTime: getValue(segment, 44),
    dischargeDateTime: getValue(segment, 45),
  };
}

function buildObx(segment: Hl7Segment): ObxSegment {
  const valueField = segment.fields[5];
  const valueComponents = valueField?.repetitions[0]?.components.map((component) => component[0] ?? '') ?? [];
  return {
    setId: getValue(segment, 1),
    valueType: getValue(segment, 2),
    identifier: coded(segment, 3),
    value: getValue(segment, 5, 1),
    valueComponents,
    units: coded(segment, 6),
    referenceRange: getValue(segment, 7),
    abnormalFlags: getValue(segment, 8),
    resultStatus: getValue(segment, 11),
    observationDateTime: getValue(segment, 14),
  };
}

function buildObr(segment: Hl7Segment): ObrSegment {
  return {
    setId: getValue(segment, 1),
    placerOrderNumber: getValue(segment, 2),
    fillerOrderNumber: getValue(segment, 3),
    serviceId: coded(segment, 4),
    observationDateTime: getValue(segment, 7),
    orderingProvider: person(segment, 16),
    resultsDateTime: getValue(segment, 22),
    resultStatus: getValue(segment, 25),
    observations: [],
  };
}

function rawFieldList(segment: Hl7Segment): string[] {
  const values = [''];
  for (let index = 1; index < segment.fields.length; index += 1) {
    values[index] = segment.fields[index]?.raw ?? '';
  }
  return values;
}

export function parseHl7(input: string): ParsedHl7Message {
  const raw = normalizeHl7Newlines(input).trim();
  if (!raw) {
    throw new Hl7ParseError('Empty HL7 message', 'AR', '100');
  }
  const segmentStrings = raw.split('\r').map((line) => line.trimEnd()).filter((line) => line.length > 0);
  const first = segmentStrings[0];
  if (!first || !first.startsWith('MSH')) {
    throw new Hl7ParseError('Message does not start with an MSH segment', 'AR', '100');
  }
  if (first.length < 8) {
    throw new Hl7ParseError('MSH segment is truncated', 'AR', '100');
  }
  const fieldSeparator = first[3] ?? '';
  if (!fieldSeparator || fieldSeparator === 'M' || fieldSeparator === '\r') {
    throw new Hl7ParseError('MSH field separator is missing', 'AR', '100');
  }
  const encoding = first.split(fieldSeparator)[1] ?? '';
  if (encoding.length < 4) {
    throw new Hl7ParseError('MSH-2 encoding characters are incomplete', 'AR', '102');
  }
  const parsedSegments = segmentStrings.map((line) => parseSegment(line, fieldSeparator, encoding));
  const mshSegment = parsedSegments[0];
  if (!mshSegment) {
    throw new Hl7ParseError('MSH segment is missing', 'AR', '100');
  }
  const messageType = getValue(mshSegment, 9, 1);
  const triggerEvent = getValue(mshSegment, 9, 2);
  const msh: MshSegment = {
    fieldSeparator,
    encodingCharacters: encoding,
    sendingApplication: getValue(mshSegment, 3, 1),
    sendingFacility: getValue(mshSegment, 4, 1),
    receivingApplication: getValue(mshSegment, 5, 1),
    receivingFacility: getValue(mshSegment, 6, 1),
    dateTime: getValue(mshSegment, 7),
    messageType,
    triggerEvent,
    messageStructure: getValue(mshSegment, 9, 3),
    controlId: getValue(mshSegment, 10),
    processingId: getValue(mshSegment, 11, 1),
    version: getValue(mshSegment, 12, 1),
    characterSet: getValue(mshSegment, 18, 1),
  };
  const pidSegment = parsedSegments.find((segment) => segment.name === 'PID');
  const pv1Segment = parsedSegments.find((segment) => segment.name === 'PV1');
  const obrs: ObrSegment[] = [];
  let current: ObrSegment | undefined;
  for (const segment of parsedSegments) {
    if (segment.name === 'OBR') {
      current = buildObr(segment);
      obrs.push(current);
    } else if (segment.name === 'OBX') {
      if (!current) {
        current = {
          setId: '',
          placerOrderNumber: '',
          fillerOrderNumber: '',
          serviceId: { code: '', text: '', system: '' },
          observationDateTime: '',
          orderingProvider: { id: '', family: '', given: '', middle: '', suffix: '', prefix: '' },
          resultsDateTime: '',
          resultStatus: '',
          observations: [],
        };
        obrs.push(current);
      }
      current.observations.push(buildObx(segment));
    }
  }
  return {
    raw,
    segments: parsedSegments.map((segment) => ({ name: segment.name, fields: rawFieldList(segment) })),
    msh,
    pid: pidSegment ? buildPid(pidSegment) : undefined,
    pv1: pv1Segment ? buildPv1(pv1Segment) : undefined,
    obrs,
  };
}

export interface SniffedMsh {
  controlId?: string;
  sendingApplication?: string;
  sendingFacility?: string;
  receivingApplication?: string;
  receivingFacility?: string;
  triggerEvent?: string;
  processingId?: string;
  version?: string;
}

export function sniffMsh(input: string): SniffedMsh {
  const raw = normalizeHl7Newlines(input);
  const first = raw.split('\r').find((line) => line.startsWith('MSH'));
  if (!first || first.length < 8) {
    return {};
  }
  const separator = first[3];
  if (!separator) {
    return {};
  }
  const fields = first.split(separator);
  const type = (fields[8] ?? '').split('^');
  return {
    sendingApplication: fields[2],
    sendingFacility: fields[3],
    receivingApplication: fields[4],
    receivingFacility: fields[5],
    triggerEvent: type[1],
    controlId: fields[9],
    processingId: (fields[10] ?? '').split('^')[0],
    version: (fields[11] ?? '').split('^')[0],
  };
}
