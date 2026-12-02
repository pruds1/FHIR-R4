import { AckCode, ErrorClass, MessageSource, MessageStatus, OverviewStats } from '@hl7-fhir/shared-types';

export interface MessageRecord {
  id: string;
  correlationId: string;
  messageControlId: string;
  sendingApplication: string;
  sendingFacility: string;
  receivingApplication: string;
  receivingFacility: string;
  messageType: string;
  triggerEvent: string;
  patientIdentifier: string | null;
  source: MessageSource;
  status: MessageStatus;
  rawMessage: string;
  parsed: unknown;
  validation: unknown;
  ackCode: AckCode | null;
  ackMessage: string | null;
  fhirBundle: unknown;
  hapiResponse: unknown;
  errorClass: ErrorClass | null;
  errorMessage: string | null;
  retryCount: number;
  processingTimeMs: number | null;
  receivedAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface MessageEventRecord {
  id: string;
  messageId: string;
  status: string;
  detail: string | null;
  createdAt: string;
}

export interface DeadLetterRecord {
  id: string;
  messageId: string;
  reason: string;
  errorClass: ErrorClass;
  retryCount: number;
  createdAt: string;
  resolvedAt: string | null;
}

export interface AuditRecord {
  id: string;
  actor: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  correlationId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface ListQuery {
  status?: MessageStatus;
  messageType?: string;
  q?: string;
  page: number;
  pageSize: number;
}

export interface TrendPoint {
  bucket: string;
  received: number;
  completed: number;
  failed: number;
}

export const MESSAGE_STORE = Symbol('MESSAGE_STORE');

export interface MessageStore {
  findByControl(facility: string, controlId: string): Promise<MessageRecord | null>;
  insert(message: MessageRecord): Promise<MessageRecord>;
  update(id: string, patch: Partial<MessageRecord>, expected?: MessageStatus[]): Promise<MessageRecord | null>;
  addEvent(messageId: string, status: string, detail?: string): Promise<void>;
  events(messageId: string): Promise<MessageEventRecord[]>;
  get(id: string): Promise<MessageRecord | null>;
  list(query: ListQuery): Promise<{ items: MessageRecord[]; total: number }>;
  stats(): Promise<OverviewStats & { recent: MessageRecord[] }>;
  trends(hours: number): Promise<TrendPoint[]>;
  addDeadLetter(entry: DeadLetterRecord): Promise<void>;
  listDeadLetters(): Promise<DeadLetterRecord[]>;
  resolveDeadLetterByMessage(messageId: string): Promise<void>;
  addAudit(entry: AuditRecord): Promise<void>;
  listAudit(limit: number): Promise<AuditRecord[]>;
  recoverStuck(olderThanIso: string): Promise<string[]>;
  purgeOlderThan(iso: string): Promise<number>;
}

export interface SubmitResult {
  ok: boolean;
  status: number;
  body: unknown;
  errorClass: ErrorClass;
  message?: string;
}

export interface FhirSubmitter {
  submitTransaction(bundle: unknown): Promise<SubmitResult>;
}

export interface JobQueue {
  enqueue(messageId: string, delayMs: number): Promise<void>;
}

export interface PipelineLogger {
  info(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}
