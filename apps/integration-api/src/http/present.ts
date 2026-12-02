import { maskIdentifier, UserRole } from '@hl7-fhir/shared-types';
import { MessageRecord } from '../store/types';

export function presentMessage(message: MessageRecord, role: UserRole, includeBody: boolean) {
  const restricted = role === 'viewer';
  return {
    id: message.id,
    correlationId: message.correlationId,
    messageControlId: message.messageControlId,
    messageType: `${message.messageType}^${message.triggerEvent}`,
    sendingApplication: message.sendingApplication,
    sendingFacility: message.sendingFacility,
    patientIdentifier: restricted ? maskIdentifier(message.patientIdentifier) : message.patientIdentifier,
    source: message.source,
    status: message.status,
    receivedAt: message.receivedAt,
    updatedAt: message.updatedAt,
    completedAt: message.completedAt,
    processingTimeMs: message.processingTimeMs,
    ackCode: message.ackCode,
    retryCount: message.retryCount,
    errorClass: message.errorClass,
    errorMessage: message.errorMessage,
    validation: message.validation,
    rawMessage: includeBody && !restricted ? message.rawMessage : null,
    parsed: includeBody && !restricted ? message.parsed : null,
    ackMessage: includeBody && !restricted ? message.ackMessage : null,
    fhirBundle: includeBody && !restricted ? message.fhirBundle : null,
    hapiResponse: includeBody && !restricted ? message.hapiResponse : null,
  };
}
