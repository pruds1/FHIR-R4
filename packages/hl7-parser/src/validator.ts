import { parseHl7DateTime } from './dates';
import { DEFAULT_VALIDATION_RULES, ParsedHl7Message, ValidationIssue, ValidationResult, ValidationRules } from './types';

const HL7_TS = /^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?(?:\.\d+)?([+-]\d{4})?$/;

export function isHl7Timestamp(value: string): boolean {
  if (!value) {
    return false;
  }
  return HL7_TS.test(value.trim());
}

function issue(
  ackCode: 'AE' | 'AR',
  code: string,
  location: string,
  message: string,
): ValidationIssue {
  return { severity: 'error', ackCode, code, location, message };
}

function warning(code: string, location: string, message: string): ValidationIssue {
  return { severity: 'warning', ackCode: 'AE', code, location, message };
}

function messageKey(message: ParsedHl7Message): string {
  return `${message.msh.messageType}^${message.msh.triggerEvent}`;
}

const VALUE_REQUIRED_STATUSES = new Set(['F', 'C', 'P', 'R', 'S', 'U']);

export function validateHl7(
  message: ParsedHl7Message,
  rules: ValidationRules = DEFAULT_VALIDATION_RULES,
): ValidationResult {
  const issues: ValidationIssue[] = [];
  const key = messageKey(message);
  if (message.raw.length > rules.maxMessageLength) {
    issues.push(issue('AR', '100', 'MSH', 'Message exceeds the configured maximum length'));
  }
  if (!message.msh.sendingFacility) {
    issues.push(issue('AE', '101', 'MSH-4', 'Sending facility is required'));
  }
  if (!message.msh.dateTime) {
    issues.push(issue('AE', '101', 'MSH-7', 'Message date/time is required'));
  } else if (!isHl7Timestamp(message.msh.dateTime)) {
    issues.push(issue('AE', '102', 'MSH-7', 'Message date/time is not a valid HL7 timestamp'));
  }
  if (!message.msh.messageType || !message.msh.triggerEvent) {
    issues.push(issue('AR', '200', 'MSH-9', 'Message type and trigger event are required'));
  } else if (!rules.supportedMessageTypes.includes(key)) {
    issues.push(issue('AR', '201', 'MSH-9', `Unsupported message type ${key}`));
  }
  if (!message.msh.controlId) {
    issues.push(issue('AR', '101', 'MSH-10', 'Message control ID is required'));
  }
  if (!message.msh.processingId) {
    issues.push(issue('AE', '101', 'MSH-11', 'Processing ID is required'));
  } else if (!['P', 'T', 'D'].includes(message.msh.processingId)) {
    issues.push(issue('AR', '202', 'MSH-11', `Unsupported processing ID ${message.msh.processingId}`));
  }
  if (!message.msh.version || !/^2\.\d/.test(message.msh.version)) {
    issues.push(issue('AR', '203', 'MSH-12', 'Only HL7 v2 versions are supported'));
  }
  if (!message.msh.sendingApplication) {
    issues.push(warning('101', 'MSH-3', 'Sending application is empty'));
  }

  if (rules.requirePidFor.includes(key)) {
    if (!message.pid) {
      issues.push(issue('AE', '101', 'PID', 'PID segment is required'));
    } else {
      if (message.pid.identifiers.length === 0) {
        issues.push(issue('AE', '101', 'PID-3', 'At least one patient identifier is required'));
      }
      if (!message.pid.name.family) {
        issues.push(issue('AE', '101', 'PID-5', 'Patient family name is required'));
      }
      if (message.pid.dateOfBirth && !isHl7Timestamp(message.pid.dateOfBirth)) {
        issues.push(issue('AE', '102', 'PID-7', 'Date of birth is not a valid HL7 timestamp'));
      }
      if (message.pid.gender && !['M', 'F', 'O', 'U', 'A', 'N'].includes(message.pid.gender)) {
        issues.push(warning('103', 'PID-8', `Unrecognized administrative sex ${message.pid.gender}`));
      }
    }
  }

  if (rules.requirePv1For.includes(key)) {
    if (!message.pv1) {
      issues.push(issue('AE', '101', 'PV1', 'PV1 segment is required for ADT messages'));
    } else {
      if (!message.pv1.patientClass) {
        issues.push(issue('AE', '101', 'PV1-2', 'Patient class is required'));
      }
      if (message.pv1.admitDateTime && !isHl7Timestamp(message.pv1.admitDateTime)) {
        issues.push(issue('AE', '102', 'PV1-44', 'Admit date/time is not a valid HL7 timestamp'));
      }
      if (message.pv1.dischargeDateTime && !isHl7Timestamp(message.pv1.dischargeDateTime)) {
        issues.push(issue('AE', '102', 'PV1-45', 'Discharge date/time is not a valid HL7 timestamp'));
      }
      if (!message.pv1.visitNumber && !message.pid?.accountNumber) {
        issues.push(warning('101', 'PV1-19', 'Visit number is empty; account number will be used when present'));
      }
    }
  }

  if (rules.requireOrdersFor.includes(key)) {
    if (message.obrs.length === 0) {
      issues.push(issue('AE', '101', 'OBR', 'At least one OBR segment is required'));
    }
    const observations = message.obrs.flatMap((obr) => obr.observations);
    if (observations.length === 0) {
      issues.push(issue('AE', '101', 'OBX', 'At least one OBX segment is required'));
    }
    message.obrs.forEach((obr, obrIndex) => {
      if (!obr.serviceId.code && !obr.fillerOrderNumber && !obr.placerOrderNumber) {
        issues.push(issue('AE', '101', `OBR[${obrIndex + 1}]-4`, 'OBR requires a service identifier or order number'));
      }
      if (obr.observationDateTime && !isHl7Timestamp(obr.observationDateTime)) {
        issues.push(issue('AE', '102', `OBR[${obrIndex + 1}]-7`, 'Observation date/time is invalid'));
      }
      obr.observations.forEach((obx, obxIndex) => {
        const location = `OBX[${obrIndex + 1}.${obxIndex + 1}]`;
        if (!obx.identifier.code) {
          issues.push(issue('AE', '101', `${location}-3`, 'Observation identifier is required'));
        }
        const status = obx.resultStatus || 'F';
        if (VALUE_REQUIRED_STATUSES.has(status) && obx.value.trim() === '' && obx.valueComponents.every((part) => part === '')) {
          issues.push(issue('AE', '101', `${location}-5`, 'Observation value is required for this result status'));
        }
        if ((obx.valueType || 'NM') === 'NM' && obx.value.trim() !== '' && Number.isNaN(Number(obx.value.replace(/^[<>]=?/, '')))) {
          issues.push(issue('AE', '102', `${location}-5`, 'Numeric observation value is not a number'));
        }
        if (obx.observationDateTime && !isHl7Timestamp(obx.observationDateTime)) {
          issues.push(issue('AE', '102', `${location}-14`, 'Observation date/time is invalid'));
        }
        if (obx.identifier.code && !['LN', 'L', 'LOINC'].includes(obx.identifier.system.toUpperCase())) {
          issues.push(warning('103', `${location}-3`, 'Observation code is not marked as LOINC and will be mapped as a local code'));
        }
      });
    });
  }

  const errors = issues.filter((item) => item.severity === 'error');
  const ackCode = errors.some((item) => item.ackCode === 'AR') ? 'AR' : errors.length > 0 ? 'AE' : 'AA';
  return { valid: errors.length === 0, ackCode, issues };
}

export function timestampPreview(value: string, offset = '+00:00'): string | undefined {
  return parseHl7DateTime(value, offset)?.dateTime ?? parseHl7DateTime(value, offset)?.date;
}
