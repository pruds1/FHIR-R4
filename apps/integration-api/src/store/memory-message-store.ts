import { randomUUID } from 'crypto';
import { IN_FLIGHT_STATUSES, OverviewStats } from '@hl7-fhir/shared-types';
import {
  AuditRecord,
  DeadLetterRecord,
  ListQuery,
  MessageEventRecord,
  MessageRecord,
  MessageStore,
  TrendPoint,
} from './types';

export class MemoryMessageStore implements MessageStore {
  private readonly messages = new Map<string, MessageRecord>();
  private readonly events: MessageEventRecord[] = [];
  private readonly deadLetters: DeadLetterRecord[] = [];
  private readonly audits: AuditRecord[] = [];
  private chain: Promise<unknown> = Promise.resolve();

  private lock<T>(work: () => Promise<T> | T): Promise<T> {
    const run = this.chain.then(work, work);
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  findByControl(facility: string, controlId: string): Promise<MessageRecord | null> {
    return this.lock(() => {
      for (const message of this.messages.values()) {
        if (message.sendingFacility === facility && message.messageControlId === controlId) {
          return clone(message);
        }
      }
      return null;
    });
  }

  insert(message: MessageRecord): Promise<MessageRecord> {
    return this.lock(() => {
      for (const existing of this.messages.values()) {
        if (existing.sendingFacility === message.sendingFacility && existing.messageControlId === message.messageControlId) {
          const error = new Error('duplicate message control id');
          error.name = 'DuplicateMessageError';
          throw error;
        }
      }
      this.messages.set(message.id, clone(message));
      return clone(message);
    });
  }

  update(id: string, patch: Partial<MessageRecord>, expected?: MessageRecord['status'][]): Promise<MessageRecord | null> {
    return this.lock(() => {
      const current = this.messages.get(id);
      if (!current) {
        return null;
      }
      if (expected && !expected.includes(current.status)) {
        return null;
      }
      const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
      this.messages.set(id, next);
      return clone(next);
    });
  }

  async addEvent(messageId: string, status: string, detail?: string): Promise<void> {
    this.events.push({
      id: randomUUID(),
      messageId,
      status,
      detail: detail ?? null,
      createdAt: new Date().toISOString(),
    });
  }

  async events(messageId: string): Promise<MessageEventRecord[]> {
    return this.events.filter((event) => event.messageId === messageId).map((event) => ({ ...event }));
  }

  async get(id: string): Promise<MessageRecord | null> {
    const found = this.messages.get(id);
    return found ? clone(found) : null;
  }

  async list(query: ListQuery): Promise<{ items: MessageRecord[]; total: number }> {
    let items = [...this.messages.values()];
    if (query.status) {
      items = items.filter((item) => item.status === query.status);
    }
    if (query.messageType) {
      items = items.filter((item) => `${item.messageType}^${item.triggerEvent}` === query.messageType || item.messageType === query.messageType);
    }
    if (query.q) {
      const q = query.q.toLowerCase();
      items = items.filter((item) =>
        [item.messageControlId, item.sendingFacility, item.sendingApplication, item.patientIdentifier ?? '', item.messageType, item.triggerEvent]
          .join(' ')
          .toLowerCase()
          .includes(q),
      );
    }
    items.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    const total = items.length;
    const start = (query.page - 1) * query.pageSize;
    return { items: items.slice(start, start + query.pageSize).map(clone), total };
  }

  async stats(): Promise<OverviewStats & { recent: MessageRecord[] }> {
    const items = [...this.messages.values()];
    return summarize(items);
  }

  async trends(hours: number): Promise<TrendPoint[]> {
    const cutoff = Date.now() - hours * 60 * 60 * 1000;
    const buckets = new Map<string, TrendPoint>();
    for (const message of this.messages.values()) {
      const time = new Date(message.receivedAt).getTime();
      if (time < cutoff) {
        continue;
      }
      const bucket = new Date(message.receivedAt);
      bucket.setUTCMinutes(0, 0, 0);
      const key = bucket.toISOString();
      const point = buckets.get(key) ?? { bucket: key, received: 0, completed: 0, failed: 0 };
      point.received += 1;
      if (message.status === 'COMPLETED') {
        point.completed += 1;
      }
      if (message.status === 'FAILED' || message.status === 'DEAD_LETTER') {
        point.failed += 1;
      }
      buckets.set(key, point);
    }
    return [...buckets.values()].sort((a, b) => a.bucket.localeCompare(b.bucket));
  }

  async addDeadLetter(entry: DeadLetterRecord): Promise<void> {
    this.deadLetters.push({ ...entry });
  }

  async listDeadLetters(): Promise<DeadLetterRecord[]> {
    return this.deadLetters.filter((entry) => !entry.resolvedAt).map((entry) => ({ ...entry }));
  }

  async resolveDeadLetterByMessage(messageId: string): Promise<void> {
    for (const entry of this.deadLetters) {
      if (entry.messageId === messageId && !entry.resolvedAt) {
        entry.resolvedAt = new Date().toISOString();
      }
    }
  }

  async addAudit(entry: AuditRecord): Promise<void> {
    this.audits.push({ ...entry });
  }

  async listAudit(limit: number): Promise<AuditRecord[]> {
    return this.audits.slice(-limit).reverse();
  }

  async purgeOlderThan(iso: string): Promise<number> {
    return this.lock(() => {
      const ids = [...this.messages.values()].filter((message) => message.receivedAt < iso).map((message) => message.id);
      for (const id of ids) {
        this.messages.delete(id);
      }
      for (let index = this.events.length - 1; index >= 0; index -= 1) {
        if (ids.includes(this.events[index]?.messageId ?? '')) {
          this.events.splice(index, 1);
        }
      }
      for (let index = this.deadLetters.length - 1; index >= 0; index -= 1) {
        if (ids.includes(this.deadLetters[index]?.messageId ?? '')) {
          this.deadLetters.splice(index, 1);
        }
      }
      return ids.length;
    });
  }

  async recoverStuck(olderThanIso: string): Promise<string[]> {
    const ids: string[] = [];
    for (const message of this.messages.values()) {
      if (['SUBMITTING', 'TRANSFORMING', 'VALIDATING'].includes(message.status) && message.updatedAt < olderThanIso) {
        message.status = 'RETRYING';
        message.updatedAt = new Date().toISOString();
        ids.push(message.id);
      }
    }
    return ids;
  }
}

function clone(message: MessageRecord): MessageRecord {
  return { ...message };
}

export function summarize(items: MessageRecord[]): OverviewStats & { recent: MessageRecord[] } {
  const completed = items.filter((item) => item.status === 'COMPLETED').length;
  const failed = items.filter((item) => item.status === 'FAILED').length;
  const deadLetter = items.filter((item) => item.status === 'DEAD_LETTER').length;
  const awaiting = items.filter((item) => IN_FLIGHT_STATUSES.includes(item.status)).length;
  const terminal = completed + failed + deadLetter;
  const durations = items.map((item) => item.processingTimeMs).filter((value): value is number => typeof value === 'number');
  const average = durations.length ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length) : 0;
  return {
    total: items.length,
    completed,
    failed,
    awaiting,
    deadLetter,
    successPercent: terminal === 0 ? 0 : Math.round((completed / terminal) * 1000) / 10,
    averageProcessingTimeMs: average,
    recent: [...items].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)).slice(0, 8).map(clone),
  };
}
