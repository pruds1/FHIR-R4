import { createHash, randomUUID, timingSafeEqual } from 'crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NotificationEntity, SubscriptionEntity } from '../database/entities';
import { AppSettings } from '../config';
import { FhirBundle } from '@hl7-fhir/fhir-mapper';

export interface SubscriptionNotifier {
  notify(bundle: unknown, messageId: string): Promise<void>;
}

@Injectable()
export class SubscriptionService implements SubscriptionNotifier {
  private readonly secret: string;

  constructor(
    @InjectRepository(SubscriptionEntity) private readonly subscriptions: Repository<SubscriptionEntity>,
    @InjectRepository(NotificationEntity) private readonly notifications: Repository<NotificationEntity>,
    settings: AppSettings,
  ) {
    this.secret = settings.env.subscriptionSecret;
  }

  async create(criteria: string, endpoint: string): Promise<SubscriptionEntity> {
    const row = this.subscriptions.create({
      id: randomUUID(),
      criteria,
      endpoint,
      status: 'active',
      hapiSubscriptionId: null,
      createdAt: new Date(),
    });
    await this.subscriptions.insert(row);
    return row;
  }

  list(): Promise<SubscriptionEntity[]> {
    return this.subscriptions.find({ order: { createdAt: 'DESC' } });
  }

  async notify(bundle: unknown, messageId: string): Promise<void> {
    const typed = bundle as FhirBundle;
    const resourceTypes = new Set((typed.entry ?? []).map((entry) => entry.resource.resourceType));
    const subscriptions = await this.list();
    for (const subscription of subscriptions) {
      if (subscription.status !== 'active') {
        continue;
      }
      const criteria = subscription.criteria.split('?')[0] ?? subscription.criteria;
      if (![...resourceTypes].some((type) => criteria === type || criteria.startsWith(`${type}?`) || criteria === '*')) {
        continue;
      }
      const eventId = `${subscription.id}:${messageId}:${criteria}`;
      const payload = {
        resourceType: 'Bundle',
        type: 'history',
        id: eventId,
        entry: (typed.entry ?? [])
          .filter((entry) => criteria === '*' || entry.resource.resourceType === criteria || criteria.startsWith(`${entry.resource.resourceType}?`))
          .map((entry) => ({ fullUrl: entry.fullUrl, resource: entry.resource, request: { method: 'PUT', url: entry.request.url } })),
      };
      await this.deliver(subscription, eventId, payload);
    }
  }

  async receive(eventId: string, payload: unknown, providedSecret: string | undefined): Promise<{ duplicate: boolean }> {
    this.assertSecret(providedSecret);
    if (!eventId) {
      throw new SubscriptionError('Missing event id', 400);
    }
    const existing = await this.notifications.findOne({ where: { eventId } });
    if (existing) {
      return { duplicate: true };
    }
    try {
      await this.notifications.insert({
        id: randomUUID(),
        subscriptionId: null,
        eventId,
        payload: {
          digest: createHash('sha256').update(JSON.stringify(payload)).digest('hex'),
        },
        status: 'received',
        createdAt: new Date(),
      });
    } catch (error) {
      if (typeof error === 'object' && error && 'code' in error && (error as { code?: string }).code === '23505') {
        return { duplicate: true };
      }
      throw error;
    }
    return { duplicate: false };
  }

  assertSecret(provided: string | undefined): void {
    const left = Buffer.from(provided ?? '');
    const right = Buffer.from(this.secret);
    if (left.length !== right.length || !timingSafeEqual(left, right)) {
      throw new SubscriptionError('Invalid subscription token', 401);
    }
  }

  private async deliver(subscription: SubscriptionEntity, eventId: string, payload: unknown): Promise<void> {
    const existing = await this.notifications.findOne({ where: { eventId } });
    if (existing) {
      return;
    }
    let status = 'delivered';
    try {
      const response = await fetch(subscription.endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/fhir+json',
          'x-subscription-token': this.secret,
          'x-event-id': eventId,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        status = `failed:${response.status}`;
      }
    } catch {
      status = 'failed:network';
    }
    await this.notifications.insert({
      id: randomUUID(),
      subscriptionId: subscription.id,
      eventId,
      payload: { digest: createHash('sha256').update(JSON.stringify(payload)).digest('hex'), resourceCount: Array.isArray((payload as { entry?: unknown[] }).entry) ? (payload as { entry: unknown[] }).entry.length : 0 },
      status,
      createdAt: new Date(),
    });
  }
}

export class SubscriptionError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = 'SubscriptionError';
  }
}
