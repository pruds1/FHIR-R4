import { randomUUID } from 'crypto';
import { formatHl7Timestamp } from './dates';
import type { SniffedMsh } from './parser';
import { ValidationIssue } from './types';

export interface AckBuildInput {
  code: 'AA' | 'AE' | 'AR';
  originalControlId?: string;
  triggerEvent?: string;
  processingId?: string;
  version?: string;
  sendingApplication?: string;
  sendingFacility?: string;
  receivingApplication: string;
  receivingFacility: string;
  text?: string;
  errors?: ValidationIssue[];
  timestamp?: Date;
  ackControlId?: string;
}

function sanitize(value: string): string {
  return value.replace(/[|\r\n^~\\&]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}

function defaultText(code: AckBuildInput['code']): string {
  if (code === 'AA') {
    return 'Message accepted';
  }
  if (code === 'AE') {
    return 'Application error';
  }
  return 'Application reject';
}

export function buildAck(input: AckBuildInput): string {
  const timestamp = formatHl7Timestamp(input.timestamp ?? new Date());
  const trigger = input.triggerEvent || 'A01';
  const controlId = input.ackControlId || `ACK${randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;
  const original = sanitize(input.originalControlId || 'UNKNOWN') || 'UNKNOWN';
  const text = sanitize(input.text || defaultText(input.code)) || defaultText(input.code);
  const lines = [
    [
      'MSH',
      '^~\\&',
      sanitize(input.receivingApplication) || 'FHIRBRIDGE',
      sanitize(input.receivingFacility) || 'INTEGRATION',
      sanitize(input.sendingApplication || '') || 'UNKNOWN',
      sanitize(input.sendingFacility || '') || 'UNKNOWN',
      timestamp,
      '',
      `ACK^${sanitize(trigger) || 'A01'}`,
      controlId,
      sanitize(input.processingId || 'P') || 'P',
      sanitize(input.version || '2.5.1') || '2.5.1',
    ].join('|'),
    `MSA|${input.code}|${original}|${text}`,
  ];
  if (input.code !== 'AA') {
    const errors = input.errors?.filter((item) => item.severity === 'error') ?? [];
    const rendered = errors.length > 0 ? errors : [{ code: input.code === 'AR' ? '200' : '207', message: text, location: 'MSH', severity: 'error' as const, ackCode: input.code }];
    for (const error of rendered) {
      const diagnostic = sanitize(error.message);
      lines.push(`ERR|||${sanitize(error.code) || '207'}^${diagnostic}^HL70357|E||||${diagnostic}`);
    }
  }
  return `${lines.join('\r')}\r`;
}

export function ackFromSniff(code: 'AE' | 'AR', sniff: SniffedMsh, text: string, receivingApplication: string, receivingFacility: string, hl7Code = '207'): string {
  return buildAck({
    code,
    originalControlId: sniff.controlId,
    triggerEvent: sniff.triggerEvent,
    processingId: sniff.processingId,
    version: sniff.version,
    sendingApplication: sniff.sendingApplication,
    sendingFacility: sniff.sendingFacility,
    receivingApplication,
    receivingFacility,
    text,
    errors: [{ severity: 'error', code: hl7Code, location: 'MSH', message: text, ackCode: code }],
  });
}
