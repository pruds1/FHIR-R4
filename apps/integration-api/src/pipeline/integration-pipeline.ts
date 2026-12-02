import { randomUUID } from 'crypto';
import { ackFromSniff, buildAck, Hl7ParseError, parseHl7, sniffMsh, validateHl7, ValidationResult } from '@hl7-fhir/hl7-parser';
import { DEFAULT_MAPPING_OPTIONS, mapHl7ToFhir, MappingOptions } from '@hl7-fhir/fhir-mapper';
import { ErrorClass, isRetryableErrorClass, MessageSource, MessageStatus, nextBackoffMs } from '@hl7-fhir/shared-types';
import { FhirSubmitter, JobQueue, MessageRecord, MessageStore, PipelineLogger, SubmitResult } from '../store/types';

const IN_FLIGHT: MessageStatus[] = ['RECEIVED', 'VALIDATING', 'VALIDATED', 'TRANSFORMING', 'TRANSFORMED', 'SUBMITTING', 'RETRYING'];

export interface PipelineOptions {
  receivingApplication: string;
  receivingFacility: string;
  maxRetries: number;
  retryBaseMs: number;
  mode: 'sync' | 'async';
  mapping?: MappingOptions;
}

export interface IngestResult {
  messageId?: string;
  correlationId: string;
  ack: string;
  ackCode: 'AA' | 'AE' | 'AR';
  status: MessageStatus;
  duplicate: boolean;
}

export interface SubscriptionNotifier {
  notify(bundle: unknown, messageId: string): Promise<void>;
}

export class IntegrationPipeline {
  private readonly mapping: MappingOptions;

  constructor(
    private readonly store: MessageStore,
    private readonly fhir: FhirSubmitter,
    private readonly options: PipelineOptions,
    private readonly queue?: JobQueue,
    private readonly subscriptions?: SubscriptionNotifier,
    private readonly sleep: (ms: number) => Promise<void> = delay,
    private readonly logger: PipelineLogger = consoleLogger,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.mapping = options.mapping ?? DEFAULT_MAPPING_OPTIONS;
  }

  async ingest(raw: string, source: MessageSource, actor = 'system'): Promise<IngestResult> {
    const correlationId = randomUUID();
    const receivedAt = this.now().toISOString();
    let parsed;
    try {
      parsed = parseHl7(raw);
    } catch (error) {
      const parseError = error instanceof Hl7ParseError ? error : new Hl7ParseError('Unreadable HL7 message', 'AR', '100');
      const sniff = sniffMsh(raw);
      const ack = ackFromSniff(parseError.ackCode, sniff, parseError.message, this.options.receivingApplication, this.options.receivingFacility, parseError.hl7Code);
      if (sniff.controlId && sniff.sendingFacility) {
        const existing = await this.store.findByControl(sniff.sendingFacility, sniff.controlId);
        if (existing) {
          return this.duplicateResult(existing, correlationId);
        }
        const saved = await this.persistFailure({
          raw,
          source,
          correlationId,
          receivedAt,
          ack,
          ackCode: parseError.ackCode,
          errorClass: 'REJECTED',
          errorMessage: parseError.message,
          controlId: sniff.controlId,
          facility: sniff.sendingFacility,
          application: sniff.sendingApplication ?? '',
          trigger: sniff.triggerEvent ?? '',
          messageType: 'UNK',
          receivingApplication: sniff.receivingApplication ?? '',
          receivingFacility: sniff.receivingFacility ?? '',
        });
        return { messageId: saved.id, correlationId, ack, ackCode: parseError.ackCode, status: 'FAILED', duplicate: false };
      }
      this.logger.info('rejected unreadable message', { correlationId, errorClass: 'REJECTED' });
      return { correlationId, ack, ackCode: parseError.ackCode, status: 'FAILED', duplicate: false };
    }

    const validation = validateHl7(parsed);
    const ack = buildAck({
      code: validation.ackCode,
      originalControlId: parsed.msh.controlId,
      triggerEvent: parsed.msh.triggerEvent,
      processingId: parsed.msh.processingId,
      version: parsed.msh.version,
      sendingApplication: parsed.msh.sendingApplication,
      sendingFacility: parsed.msh.sendingFacility,
      receivingApplication: this.options.receivingApplication,
      receivingFacility: this.options.receivingFacility,
      text: validation.valid ? 'Message accepted' : validation.issues.find((issue) => issue.severity === 'error')?.message,
      errors: validation.issues,
      timestamp: this.now(),
    });

    const existing = await this.store.findByControl(parsed.msh.sendingFacility || 'UNKNOWN', parsed.msh.controlId || 'UNKNOWN');
    if (existing) {
      return this.duplicateResult(existing, correlationId);
    }

    if (!validation.valid) {
      const saved = await this.persistFailure({
        raw,
        source,
        correlationId,
        receivedAt,
        ack,
        ackCode: validation.ackCode,
        errorClass: validation.ackCode === 'AR' ? 'REJECTED' : 'VALIDATION',
        errorMessage: validation.issues.filter((issue) => issue.severity === 'error').map((issue) => issue.message).join('; '),
        controlId: parsed.msh.controlId || 'UNKNOWN',
        facility: parsed.msh.sendingFacility || 'UNKNOWN',
        application: parsed.msh.sendingApplication,
        trigger: parsed.msh.triggerEvent,
        messageType: parsed.msh.messageType,
        receivingApplication: parsed.msh.receivingApplication,
        receivingFacility: parsed.msh.receivingFacility,
        parsed,
        validation,
      });
      await this.store.addAudit({
        id: randomUUID(),
        actor,
        action: 'message.rejected',
        resourceType: 'Message',
        resourceId: saved.id,
        correlationId,
        metadata: { ackCode: validation.ackCode, messageType: `${parsed.msh.messageType}^${parsed.msh.triggerEvent}` },
        createdAt: this.now().toISOString(),
      });
      return { messageId: saved.id, correlationId, ack, ackCode: validation.ackCode, status: 'FAILED', duplicate: false };
    }

    const mapped = mapHl7ToFhir(parsed, this.mapping, this.now());
    const record: MessageRecord = {
      id: randomUUID(),
      correlationId,
      messageControlId: parsed.msh.controlId,
      sendingApplication: parsed.msh.sendingApplication,
      sendingFacility: parsed.msh.sendingFacility,
      receivingApplication: parsed.msh.receivingApplication,
      receivingFacility: parsed.msh.receivingFacility,
      messageType: parsed.msh.messageType,
      triggerEvent: parsed.msh.triggerEvent,
      patientIdentifier: mapped.patientIdentifier ?? null,
      source,
      status: 'VALIDATED',
      rawMessage: parsed.raw,
      parsed: parsed.segments,
      validation,
      ackCode: 'AA',
      ackMessage: ack,
      fhirBundle: mapped.bundle ?? null,
      hapiResponse: null,
      errorClass: mapped.errors.length ? 'MAPPING' : null,
      errorMessage: mapped.errors.join('; ') || null,
      retryCount: 0,
      processingTimeMs: null,
      receivedAt,
      updatedAt: receivedAt,
      completedAt: null,
    };
    try {
      await this.store.insert(record);
    } catch (error) {
      if (error instanceof Error && error.name === 'DuplicateMessageError') {
        const winner = await this.store.findByControl(record.sendingFacility, record.messageControlId);
        if (winner) {
          return this.duplicateResult(winner, correlationId);
        }
      }
      throw error;
    }
    await this.store.addEvent(record.id, 'RECEIVED', `Accepted from ${source}`);
    await this.store.addEvent(record.id, 'VALIDATED', 'HL7 validation passed');
    if (mapped.errors.length || !mapped.bundle) {
      await this.failTerminal(record.id, 'MAPPING', mapped.errors.join('; ') || 'FHIR mapping failed', record.retryCount);
      return { messageId: record.id, correlationId, ack, ackCode: 'AA', status: 'DEAD_LETTER', duplicate: false };
    }
    await this.store.addEvent(record.id, 'TRANSFORMED', 'FHIR transaction bundle created');
    this.logger.info('message accepted', {
      correlationId,
      messageControlId: record.messageControlId,
      messageType: `${record.messageType}^${record.triggerEvent}`,
    });
    if (this.options.mode === 'async' && this.queue) {
      await this.queue.enqueue(record.id, 0);
      return { messageId: record.id, correlationId, ack, ackCode: 'AA', status: 'VALIDATED', duplicate: false };
    }
    await this.submit(record.id);
    const current = await this.store.get(record.id);
    return {
      messageId: record.id,
      correlationId,
      ack,
      ackCode: 'AA',
      status: current?.status ?? 'FAILED',
      duplicate: false,
    };
  }

  async submit(id: string): Promise<void> {
    const claimed = await this.store.update(id, { status: 'SUBMITTING' }, ['VALIDATED', 'TRANSFORMED', 'RETRYING']);
    if (!claimed) {
      return;
    }
    const bundle = claimed.fhirBundle;
    if (!bundle) {
      await this.failTerminal(id, 'MAPPING', 'FHIR bundle is missing', claimed.retryCount);
      return;
    }
    await this.store.addEvent(id, 'SUBMITTING', 'Submitting FHIR transaction');
    let result: SubmitResult;
    try {
      result = await this.fhir.submitTransaction(bundle);
    } catch (error) {
      result = {
        ok: false,
        status: 0,
        body: null,
        errorClass: 'TRANSIENT',
        message: error instanceof Error ? error.message : 'FHIR client failure',
      };
    }
    if (result.ok) {
      const completedAt = this.now();
      const processingTimeMs = completedAt.getTime() - new Date(claimed.receivedAt).getTime();
      const saved = await this.store.update(
        id,
        {
          status: 'COMPLETED',
          hapiResponse: result.body,
          errorClass: 'NONE',
          errorMessage: null,
          completedAt: completedAt.toISOString(),
          processingTimeMs,
        },
        ['SUBMITTING'],
      );
      if (!saved) {
        this.logger.error('refused to complete message because status changed', { messageId: id });
        return;
      }
      await this.store.addEvent(id, 'COMPLETED', `FHIR transaction accepted (${result.status})`);
      await this.store.resolveDeadLetterByMessage(id);
      await this.subscriptions?.notify(bundle, id);
      this.logger.info('message completed', { messageId: id, correlationId: claimed.correlationId, processingTimeMs });
      return;
    }
    await this.handleDownstreamFailure(claimed, result);
  }

  async replay(id: string, actor: string): Promise<IngestResult> {
    const message = await this.store.get(id);
    if (!message) {
      throw new PipelineError('Message not found', 404);
    }
    if (IN_FLIGHT.includes(message.status) && message.status !== 'RETRYING' && message.status !== 'VALIDATED') {
      throw new PipelineError('Message is already processing', 409);
    }
    await this.store.addAudit({
      id: randomUUID(),
      actor,
      action: 'message.replay',
      resourceType: 'Message',
      resourceId: id,
      correlationId: message.correlationId,
      metadata: { previousStatus: message.status },
      createdAt: this.now().toISOString(),
    });
    let parsed;
    try {
      parsed = parseHl7(message.rawMessage);
    } catch (error) {
      const messageText = error instanceof Error ? error.message : 'Unreadable HL7 message';
      await this.failTerminal(id, 'REJECTED', messageText, message.retryCount);
      return {
        messageId: id,
        correlationId: message.correlationId,
        ack: message.ackMessage ?? '',
        ackCode: 'AR',
        status: 'DEAD_LETTER',
        duplicate: false,
      };
    }
    const validation = validateHl7(parsed);
    if (!validation.valid) {
      await this.store.update(id, {
        status: 'FAILED',
        validation,
        errorClass: validation.ackCode === 'AR' ? 'REJECTED' : 'VALIDATION',
        errorMessage: validation.issues.filter((issue) => issue.severity === 'error').map((issue) => issue.message).join('; '),
      });
      await this.store.addEvent(id, 'FAILED', 'Replay failed validation');
      return {
        messageId: id,
        correlationId: message.correlationId,
        ack: message.ackMessage ?? '',
        ackCode: validation.ackCode,
        status: 'FAILED',
        duplicate: false,
      };
    }
    const mapped = mapHl7ToFhir(parsed, this.mapping, this.now());
    if (mapped.errors.length || !mapped.bundle) {
      await this.failTerminal(id, 'MAPPING', mapped.errors.join('; '), message.retryCount);
      return {
        messageId: id,
        correlationId: message.correlationId,
        ack: message.ackMessage ?? '',
        ackCode: 'AA',
        status: 'DEAD_LETTER',
        duplicate: false,
      };
    }
    const claimed = await this.store.update(
      id,
      { status: 'RETRYING', fhirBundle: mapped.bundle, validation, errorMessage: null, errorClass: null },
      ['COMPLETED', 'FAILED', 'DEAD_LETTER', 'RETRYING', 'VALIDATED'],
    );
    if (!claimed) {
      throw new PipelineError('Message could not be replayed from its current status', 409);
    }
    await this.store.addEvent(id, 'RETRYING', `Replay requested by ${actor}`);
    if (this.options.mode === 'async' && this.queue) {
      await this.queue.enqueue(id, 0);
    } else {
      await this.submit(id);
    }
    const current = await this.store.get(id);
    return {
      messageId: id,
      correlationId: message.correlationId,
      ack: message.ackMessage ?? '',
      ackCode: 'AA',
      status: current?.status ?? 'RETRYING',
      duplicate: false,
    };
  }

  private async handleDownstreamFailure(message: MessageRecord, result: SubmitResult): Promise<void> {
    const nextRetry = message.retryCount + 1;
    const retryable = isRetryableErrorClass(result.errorClass) && nextRetry < this.options.maxRetries;
    await this.store.update(
      message.id,
      {
        hapiResponse: result.body,
        errorClass: result.errorClass,
        errorMessage: result.message ?? 'FHIR submission failed',
        retryCount: nextRetry,
        status: retryable ? 'RETRYING' : 'DEAD_LETTER',
      },
      ['SUBMITTING'],
    );
    if (retryable) {
      const delayMs = nextBackoffMs(message.retryCount, this.options.retryBaseMs);
      await this.store.addEvent(message.id, 'RETRYING', `Retry ${nextRetry} scheduled in ${delayMs}ms`);
      this.logger.info('scheduling retry', { messageId: message.id, retryCount: nextRetry, errorClass: result.errorClass });
      if (this.queue && this.options.mode === 'async') {
        await this.queue.enqueue(message.id, delayMs);
      } else {
        await this.sleep(delayMs);
        await this.submit(message.id);
      }
      return;
    }
    await this.store.addEvent(message.id, 'DEAD_LETTER', result.message ?? 'Downstream failure');
    await this.store.addDeadLetter({
      id: randomUUID(),
      messageId: message.id,
      reason: result.message ?? 'Downstream failure',
      errorClass: result.errorClass,
      retryCount: nextRetry,
      createdAt: this.now().toISOString(),
      resolvedAt: null,
    });
    this.logger.error('message moved to dead letter', {
      messageId: message.id,
      correlationId: message.correlationId,
      errorClass: result.errorClass,
    });
  }

  private async failTerminal(id: string, errorClass: ErrorClass, message: string, retryCount: number): Promise<void> {
    await this.store.update(id, { status: 'DEAD_LETTER', errorClass, errorMessage: message });
    await this.store.addEvent(id, 'DEAD_LETTER', message);
    await this.store.addDeadLetter({
      id: randomUUID(),
      messageId: id,
      reason: message,
      errorClass,
      retryCount,
      createdAt: this.now().toISOString(),
      resolvedAt: null,
    });
  }

  private duplicateResult(existing: MessageRecord, correlationId: string): IngestResult {
    if (existing.status === 'FAILED' || existing.status === 'DEAD_LETTER') {
      const ack = buildAck({
        code: 'AE',
        originalControlId: existing.messageControlId,
        triggerEvent: existing.triggerEvent,
        sendingApplication: existing.sendingApplication,
        sendingFacility: existing.sendingFacility,
        receivingApplication: this.options.receivingApplication,
        receivingFacility: this.options.receivingFacility,
        text: 'Duplicate of a message that did not complete',
        errors: [{ severity: 'error', code: '205', location: 'MSH-10', message: 'Duplicate of a message that did not complete', ackCode: 'AE' }],
        timestamp: this.now(),
      });
      return { messageId: existing.id, correlationId, ack, ackCode: 'AE', status: existing.status, duplicate: true };
    }
    const ack = buildAck({
      code: 'AA',
      originalControlId: existing.messageControlId,
      triggerEvent: existing.triggerEvent,
      sendingApplication: existing.sendingApplication,
      sendingFacility: existing.sendingFacility,
      receivingApplication: this.options.receivingApplication,
      receivingFacility: this.options.receivingFacility,
      text: 'Duplicate message ignored',
      timestamp: this.now(),
    });
    return { messageId: existing.id, correlationId, ack, ackCode: 'AA', status: existing.status, duplicate: true };
  }

  private async persistFailure(input: {
    raw: string;
    source: MessageSource;
    correlationId: string;
    receivedAt: string;
    ack: string;
    ackCode: 'AE' | 'AR';
    errorClass: ErrorClass;
    errorMessage: string;
    controlId: string;
    facility: string;
    application: string;
    trigger: string;
    messageType: string;
    receivingApplication: string;
    receivingFacility: string;
    parsed?: unknown;
    validation?: ValidationResult;
  }): Promise<MessageRecord> {
    const record: MessageRecord = {
      id: randomUUID(),
      correlationId: input.correlationId,
      messageControlId: input.controlId,
      sendingApplication: input.application,
      sendingFacility: input.facility,
      receivingApplication: input.receivingApplication,
      receivingFacility: input.receivingFacility,
      messageType: input.messageType,
      triggerEvent: input.trigger,
      patientIdentifier: null,
      source: input.source,
      status: 'FAILED',
      rawMessage: input.raw,
      parsed: input.parsed ?? null,
      validation: input.validation ?? null,
      ackCode: input.ackCode,
      ackMessage: input.ack,
      fhirBundle: null,
      hapiResponse: null,
      errorClass: input.errorClass,
      errorMessage: input.errorMessage,
      retryCount: 0,
      processingTimeMs: null,
      receivedAt: input.receivedAt,
      updatedAt: input.receivedAt,
      completedAt: null,
    };
    await this.store.insert(record);
    await this.store.addEvent(record.id, 'FAILED', input.errorMessage);
    return record;
  }
}

export class PipelineError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = 'PipelineError';
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const consoleLogger: PipelineLogger = {
  info(message, meta) {
    writeLog('info', message, meta);
  },
  error(message, meta) {
    writeLog('error', message, meta);
  },
};

export function writeLog(level: string, message: string, meta?: Record<string, unknown>): void {
  const payload = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...redact(meta ?? {}),
  };
  console.log(JSON.stringify(payload));
}

function redact(meta: Record<string, unknown>): Record<string, unknown> {
  const blocked = ['raw', 'rawmessage', 'password', 'authorization', 'token', 'privatekey', 'secret', 'fhirbundle'];
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (blocked.includes(key.toLowerCase())) {
      clean[key] = '[redacted]';
    } else {
      clean[key] = value;
    }
  }
  return clean;
}
