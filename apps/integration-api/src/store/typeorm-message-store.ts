import { randomUUID } from 'crypto';
import { In, IsNull, Repository } from 'typeorm';
import { OverviewStats } from '@hl7-fhir/shared-types';
import { summarize } from './memory-message-store';
import {
  AuditRecord,
  DeadLetterRecord,
  ListQuery,
  MessageEventRecord,
  MessageRecord,
  MessageStore,
  TrendPoint,
} from './types';
import { AuditEntity, DeadLetterEntity, MessageEntity, MessageEventEntity } from '../database/entities';

export class TypeOrmMessageStore implements MessageStore {
  constructor(
    private readonly messages: Repository<MessageEntity>,
    private readonly eventsRepo: Repository<MessageEventEntity>,
    private readonly deadLetters: Repository<DeadLetterEntity>,
    private readonly audits: Repository<AuditEntity>,
  ) {}

  async findByControl(facility: string, controlId: string): Promise<MessageRecord | null> {
    const found = await this.messages.findOne({ where: { sendingFacility: facility, messageControlId: controlId } });
    return found ? toRecord(found) : null;
  }

  async insert(message: MessageRecord): Promise<MessageRecord> {
    try {
      await this.messages.insert(toEntity(message));
    } catch (error) {
      if (isUniqueViolation(error)) {
        const duplicate = new Error('duplicate message control id');
        duplicate.name = 'DuplicateMessageError';
        throw duplicate;
      }
      throw error;
    }
    return message;
  }

  async update(id: string, patch: Partial<MessageRecord>, expected?: MessageRecord['status'][]): Promise<MessageRecord | null> {
    const current = await this.messages.findOne({ where: { id } });
    if (!current) {
      return null;
    }
    if (expected && !expected.includes(current.status)) {
      return null;
    }
    const next = { ...toRecord(current), ...patch, updatedAt: new Date().toISOString() };
    const result = await this.messages.update(expected ? { id, status: In(expected) } : { id }, toEntity(next));
    if (!result.affected) {
      return null;
    }
    return next;
  }

  async addEvent(messageId: string, status: string, detail?: string): Promise<void> {
    await this.eventsRepo.insert({
      id: randomUUID(),
      messageId,
      status,
      detail: detail ?? null,
      createdAt: new Date(),
    });
  }

  async events(messageId: string): Promise<MessageEventRecord[]> {
    const rows = await this.eventsRepo.find({ where: { messageId }, order: { createdAt: 'ASC' } });
    return rows.map((row) => ({
      id: row.id,
      messageId: row.messageId,
      status: row.status,
      detail: row.detail,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async get(id: string): Promise<MessageRecord | null> {
    const found = await this.messages.findOne({ where: { id } });
    return found ? toRecord(found) : null;
  }

  async list(query: ListQuery): Promise<{ items: MessageRecord[]; total: number }> {
    const qb = this.messages.createQueryBuilder('m');
    if (query.status) {
      qb.andWhere('m.status = :status', { status: query.status });
    }
    if (query.messageType) {
      qb.andWhere(`(m.message_type || '^' || m.trigger_event = :messageType OR m.message_type = :messageType)`, {
        messageType: query.messageType,
      });
    }
    if (query.q) {
      qb.andWhere(
        `(m.message_control_id ILIKE :q OR m.sending_facility ILIKE :q OR m.sending_application ILIKE :q OR COALESCE(m.patient_identifier, '') ILIKE :q OR m.message_type ILIKE :q OR m.trigger_event ILIKE :q)`,
        { q: `%${query.q.replace(/[%_]/g, '')}%` },
      );
    }
    qb.orderBy('m.received_at', 'DESC').skip((query.page - 1) * query.pageSize).take(query.pageSize);
    const [rows, total] = await qb.getManyAndCount();
    return { items: rows.map(toRecord), total };
  }

  async stats(): Promise<OverviewStats & { recent: MessageRecord[] }> {
    const rows = await this.messages.find();
    return summarize(rows.map(toRecord));
  }

  async trends(hours: number): Promise<TrendPoint[]> {
    const safeHours = Math.min(168, Math.max(1, Math.floor(hours)));
    const rows = await this.messages.query(
      `SELECT to_char(date_trunc('hour', received_at), 'YYYY-MM-DD"T"HH24:00:00"Z"') AS bucket,
              COUNT(*)::int AS received,
              COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS completed,
              COUNT(*) FILTER (WHERE status IN ('FAILED', 'DEAD_LETTER'))::int AS failed
         FROM messages
        WHERE received_at > NOW() - make_interval(hours => $1)
        GROUP BY 1
        ORDER BY 1`,
      [safeHours],
    );
    return rows.map((row: { bucket: string; received: number; completed: number; failed: number }) => ({
      bucket: row.bucket,
      received: Number(row.received),
      completed: Number(row.completed),
      failed: Number(row.failed),
    }));
  }

  async addDeadLetter(entry: DeadLetterRecord): Promise<void> {
    await this.deadLetters.insert({
      ...entry,
      createdAt: new Date(entry.createdAt),
      resolvedAt: entry.resolvedAt ? new Date(entry.resolvedAt) : null,
    });
  }

  async listDeadLetters(): Promise<DeadLetterRecord[]> {
    const rows = await this.deadLetters.find({ where: { resolvedAt: IsNull() }, order: { createdAt: 'DESC' } });
    return rows.map((row) => ({
      id: row.id,
      messageId: row.messageId,
      reason: row.reason,
      errorClass: row.errorClass,
      retryCount: row.retryCount,
      createdAt: row.createdAt.toISOString(),
      resolvedAt: null,
    }));
  }

  async resolveDeadLetterByMessage(messageId: string): Promise<void> {
    await this.deadLetters
      .createQueryBuilder()
      .update()
      .set({ resolvedAt: new Date() })
      .where('message_id = :messageId AND resolved_at IS NULL', { messageId })
      .execute();
  }

  async addAudit(entry: AuditRecord): Promise<void> {
    await this.audits.insert({
      ...entry,
      createdAt: new Date(entry.createdAt),
    });
  }

  async listAudit(limit: number): Promise<AuditRecord[]> {
    const rows = await this.audits.find({ order: { createdAt: 'DESC' }, take: limit });
    return rows.map((row) => ({
      id: row.id,
      actor: row.actor,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      correlationId: row.correlationId,
      metadata: row.metadata,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async purgeOlderThan(iso: string): Promise<number> {
    const rows = await this.messages.query(`SELECT id FROM messages WHERE received_at < $1`, [iso]);
    const ids = rows.map((row: { id: string }) => row.id);
    if (ids.length === 0) {
      return 0;
    }
    await this.messages.query(`DELETE FROM message_events WHERE message_id = ANY($1::uuid[])`, [ids]);
    await this.messages.query(`DELETE FROM dead_letters WHERE message_id = ANY($1::uuid[])`, [ids]);
    await this.messages.query(`DELETE FROM messages WHERE id = ANY($1::uuid[])`, [ids]);
    return ids.length;
  }

  async recoverStuck(olderThanIso: string): Promise<string[]> {
    const rows = await this.messages.query(
      `UPDATE messages
          SET status = 'RETRYING', updated_at = NOW()
        WHERE status IN ('SUBMITTING', 'TRANSFORMING', 'VALIDATING')
          AND updated_at < $1
        RETURNING id`,
      [olderThanIso],
    );
    return rows.map((row: { id: string }) => row.id);
  }
}

function toRecord(entity: MessageEntity): MessageRecord {
  return {
    id: entity.id,
    correlationId: entity.correlationId,
    messageControlId: entity.messageControlId,
    sendingApplication: entity.sendingApplication,
    sendingFacility: entity.sendingFacility,
    receivingApplication: entity.receivingApplication,
    receivingFacility: entity.receivingFacility,
    messageType: entity.messageType,
    triggerEvent: entity.triggerEvent,
    patientIdentifier: entity.patientIdentifier,
    source: entity.source,
    status: entity.status,
    rawMessage: entity.rawMessage,
    parsed: entity.parsed,
    validation: entity.validation,
    ackCode: entity.ackCode,
    ackMessage: entity.ackMessage,
    fhirBundle: entity.fhirBundle,
    hapiResponse: entity.hapiResponse,
    errorClass: entity.errorClass,
    errorMessage: entity.errorMessage,
    retryCount: entity.retryCount,
    processingTimeMs: entity.processingTimeMs,
    receivedAt: entity.receivedAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
    completedAt: entity.completedAt ? entity.completedAt.toISOString() : null,
  };
}

function toEntity(record: MessageRecord): MessageEntity {
  return {
    ...record,
    receivedAt: new Date(record.receivedAt),
    updatedAt: new Date(record.updatedAt),
    completedAt: record.completedAt ? new Date(record.completedAt) : null,
  };
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === '23505';
}
