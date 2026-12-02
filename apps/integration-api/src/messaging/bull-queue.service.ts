import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ConnectionOptions, Queue, Worker } from 'bullmq';
import { AppSettings } from '../config';
import { JobQueue } from '../store/types';
import { IntegrationPipeline } from '../pipeline/integration-pipeline';

@Injectable()
export class BullQueueService implements JobQueue, OnModuleInit, OnModuleDestroy {
  private queue?: Queue;
  private worker?: Worker;
  readonly enabled: boolean;

  constructor(
    settings: AppSettings,
    private readonly moduleRef: ModuleRef,
  ) {
    this.env = settings.env;
    this.enabled = Boolean(settings.env.redisUrl) && settings.env.processingMode === 'async';
  }

  private readonly env: AppSettings['env'];

  async onModuleInit(): Promise<void> {
    if (!this.enabled || !this.env.redisUrl) {
      return;
    }
    this.queue = new Queue('hl7-processing', { connection: redisConnection(this.env.redisUrl) });
    this.worker = new Worker(
      'hl7-processing',
      async (job) => {
        const pipeline = this.moduleRef.get(IntegrationPipeline, { strict: false });
        await pipeline.submit(String(job.data.messageId));
      },
      { connection: redisConnection(this.env.redisUrl), concurrency: 4 },
    );
  }

  async enqueue(messageId: string, delayMs: number): Promise<void> {
    if (!this.queue) {
      throw new Error('Queue is not enabled');
    }
    await this.queue.add('process', { messageId }, { delay: delayMs, removeOnComplete: 1000, removeOnFail: 1000, jobId: `${messageId}-${Date.now()}` });
  }

  async counts(): Promise<{ waiting: number; active: number; delayed: number; failed: number } | null> {
    if (!this.queue) {
      return null;
    }
    const counts = await this.queue.getJobCounts('waiting', 'active', 'delayed', 'failed');
    return {
      waiting: counts.waiting ?? 0,
      active: counts.active ?? 0,
      delayed: counts.delayed ?? 0,
      failed: counts.failed ?? 0,
    };
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
  }
}

function redisConnection(redisUrl: string): ConnectionOptions {
  const parsed = new URL(redisUrl);
  const database = parsed.pathname.length > 1 ? Number(parsed.pathname.slice(1)) : undefined;
  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 6379,
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    db: Number.isFinite(database) ? database : undefined,
    maxRetriesPerRequest: null,
    ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
  };
}
