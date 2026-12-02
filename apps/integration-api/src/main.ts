import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import express from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AppSettings } from './config';
import { IntegrationPipeline, writeLog } from './pipeline/integration-pipeline';
import { MESSAGE_STORE, MessageStore } from './store/types';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  const settings = app.get(AppSettings);
  if (settings.env.trustProxy) {
    app.getHttpAdapter().getInstance().set('trust proxy', 1);
  }
  app.use(helmet());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.text({ type: ['text/plain', 'application/hl7-v2', 'x-application/hl7-v2+er7'], limit: '1mb' }));
  app.enableCors({ origin: settings.env.corsOrigins, allowedHeaders: ['authorization', 'content-type', 'x-subscription-token', 'x-event-id'] });
  app.setGlobalPrefix('api/v1', {
    exclude: [
      { path: 'metrics', method: RequestMethod.GET },
      { path: 'docs', method: RequestMethod.GET },
      { path: 'docs-json', method: RequestMethod.GET },
      { path: 'health/live', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
    ],
  });
  const store = app.get<MessageStore>(MESSAGE_STORE);
  app.getHttpAdapter().get('/metrics', async (_req: unknown, res: { type: (value: string) => { send: (body: string) => void } }) => {
    const stats = await store.stats();
    const body = [
      '# HELP hl7_messages_total Stored messages by status',
      '# TYPE hl7_messages_total gauge',
      `hl7_messages_total{status="total"} ${stats.total}`,
      `hl7_messages_total{status="completed"} ${stats.completed}`,
      `hl7_messages_total{status="failed"} ${stats.failed}`,
      `hl7_messages_total{status="dead_letter"} ${stats.deadLetter}`,
      `hl7_messages_total{status="awaiting"} ${stats.awaiting}`,
      '# HELP hl7_success_percent Success percentage of terminal messages',
      '# TYPE hl7_success_percent gauge',
      `hl7_success_percent ${stats.successPercent}`,
      '# HELP hl7_processing_time_ms_average Average processing time',
      '# TYPE hl7_processing_time_ms_average gauge',
      `hl7_processing_time_ms_average ${stats.averageProcessingTimeMs}`,
      '',
    ].join('\n');
    res.type('text/plain; version=0.0.4').send(body);
  });
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('HL7 FHIR Integration API')
      .setDescription('Receive HL7 v2 messages, validate them, map them to FHIR R4, and submit transaction Bundles.')
      .setVersion('1.0.0')
      .addBearerAuth()
      .build(),
  );
  SwaggerModule.setup('docs', app, document);
  const pipeline = app.get(IntegrationPipeline);
  if (settings.env.retentionDays > 0) {
    const cutoff = new Date(Date.now() - settings.env.retentionDays * 24 * 60 * 60 * 1000).toISOString();
    const removed = await store.purgeOlderThan(cutoff);
    writeLog('info', 'retention sweep completed', { removed, retentionDays: settings.env.retentionDays });
  }
  const stuck = await store.recoverStuck(new Date(Date.now() - 5 * 60 * 1000).toISOString());
  for (const id of stuck) {
    await pipeline.submit(id);
  }
  await app.listen(settings.env.port);
  writeLog('info', 'integration api listening', { port: settings.env.port, mode: settings.env.processingMode });
}

void bootstrap();
