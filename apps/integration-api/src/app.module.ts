import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { getRepositoryToken, TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { Repository } from 'typeorm';
import { DEFAULT_MAPPING_OPTIONS } from '@hl7-fhir/fhir-mapper';
import { AppSettings, SettingsModule } from './config';
import { AuthService } from './auth/auth.service';
import { JwtAuthGuard } from './auth/guards';
import {
  AuditEntity,
  DeadLetterEntity,
  EpicActivityEntity,
  MessageEntity,
  MessageEventEntity,
  NotificationEntity,
  SubscriptionEntity,
  UserEntity,
} from './database/entities';
import { EpicService } from './epic/epic.service';
import { HapiFhirClient } from './fhir/hapi-fhir-client';
import { AuthController, MessagesController, OperationsController } from './http/controllers';
import { HealthController } from './http/health.controller';
import { BullQueueService } from './messaging/bull-queue.service';
import { MllpService } from './mllp/mllp.service';
import { IntegrationPipeline } from './pipeline/integration-pipeline';
import { MESSAGE_STORE, MessageStore } from './store/types';
import { TypeOrmMessageStore } from './store/typeorm-message-store';
import { SubscriptionService } from './subscriptions/subscription.service';

@Module({
  imports: [
    SettingsModule,
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 300 }]),
    TypeOrmModule.forRootAsync({
      imports: [SettingsModule],
      inject: [AppSettings],
      useFactory: (settings: AppSettings) => ({
        type: 'postgres' as const,
        url: settings.env.databaseUrl,
        autoLoadEntities: true,
        synchronize: settings.env.dbSynchronize,
      }),
    }),
    TypeOrmModule.forFeature([
      UserEntity,
      MessageEntity,
      MessageEventEntity,
      DeadLetterEntity,
      AuditEntity,
      SubscriptionEntity,
      NotificationEntity,
      EpicActivityEntity,
    ]),
  ],
  controllers: [AuthController, MessagesController, OperationsController, HealthController],
  providers: [
    AppSettings,
    AuthService,
    SubscriptionService,
    EpicService,
    BullQueueService,
    MllpService,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    {
      provide: HapiFhirClient,
      inject: [AppSettings],
      useFactory: (settings: AppSettings) =>
        new HapiFhirClient({ baseUrl: settings.env.hapiBaseUrl, timeoutMs: settings.env.hapiTimeoutMs }),
    },
    {
      provide: MESSAGE_STORE,
      inject: [
        getRepositoryToken(MessageEntity),
        getRepositoryToken(MessageEventEntity),
        getRepositoryToken(DeadLetterEntity),
        getRepositoryToken(AuditEntity),
      ],
      useFactory: (
        messages: Repository<MessageEntity>,
        events: Repository<MessageEventEntity>,
        deadLetters: Repository<DeadLetterEntity>,
        audits: Repository<AuditEntity>,
      ) => new TypeOrmMessageStore(messages, events, deadLetters, audits),
    },
    {
      provide: IntegrationPipeline,
      inject: [MESSAGE_STORE, HapiFhirClient, AppSettings, SubscriptionService, BullQueueService],
      useFactory: (
        store: MessageStore,
        hapi: HapiFhirClient,
        settings: AppSettings,
        subscriptions: SubscriptionService,
        queue: BullQueueService,
      ) =>
        new IntegrationPipeline(
          store,
          hapi,
          {
            receivingApplication: settings.env.receivingApplication,
            receivingFacility: settings.env.receivingFacility,
            maxRetries: settings.env.maxRetries,
            retryBaseMs: settings.env.retryBaseMs,
            mode: settings.env.processingMode,
            mapping: { ...DEFAULT_MAPPING_OPTIONS, defaultTimezoneOffset: settings.env.timezoneOffset },
          },
          settings.env.processingMode === 'async' ? queue : undefined,
          subscriptions,
        ),
    },
  ],
})
export class AppModule {}
