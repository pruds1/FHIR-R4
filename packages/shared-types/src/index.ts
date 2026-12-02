export const MESSAGE_STATUSES = [
  'RECEIVED',
  'VALIDATING',
  'VALIDATED',
  'TRANSFORMING',
  'TRANSFORMED',
  'SUBMITTING',
  'COMPLETED',
  'FAILED',
  'RETRYING',
  'DEAD_LETTER',
] as const;

export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

export const TERMINAL_STATUSES: MessageStatus[] = ['COMPLETED', 'FAILED', 'DEAD_LETTER'];

export const IN_FLIGHT_STATUSES: MessageStatus[] = [
  'RECEIVED',
  'VALIDATING',
  'VALIDATED',
  'TRANSFORMING',
  'TRANSFORMED',
  'SUBMITTING',
  'RETRYING',
];

export type AckCode = 'AA' | 'AE' | 'AR';

export type UserRole = 'admin' | 'operator' | 'viewer';

export type ErrorClass = 'NONE' | 'VALIDATION' | 'MAPPING' | 'TRANSIENT' | 'REJECTED' | 'FATAL';

export type MessageSource = 'mllp' | 'http' | 'replay' | 'mirth';

export interface OverviewStats {
  total: number;
  completed: number;
  failed: number;
  awaiting: number;
  deadLetter: number;
  successPercent: number;
  averageProcessingTimeMs: number;
}

export function maskIdentifier(value: string | null | undefined): string {
  if (!value) {
    return '';
  }
  const trimmed = value.trim();
  if (trimmed.length <= 4) {
    return '••••';
  }
  return `${'•'.repeat(Math.min(4, trimmed.length - 4))}${trimmed.slice(-4)}`;
}

export function isRetryableErrorClass(errorClass: ErrorClass): boolean {
  return errorClass === 'TRANSIENT';
}

export function nextBackoffMs(attempt: number, baseMs = 2000, capMs = 60000): number {
  const exponent = Math.max(0, attempt);
  const delay = baseMs * 2 ** exponent;
  return Math.min(capMs, delay);
}
