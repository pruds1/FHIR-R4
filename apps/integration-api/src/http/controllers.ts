import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Headers,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthService, AuthUser } from '../auth/auth.service';
import { Public, Roles } from '../auth/guards';
import { EpicClientError } from '../epic/epic-client';
import { EpicService } from '../epic/epic.service';
import { HapiFhirClient } from '../fhir/hapi-fhir-client';
import { IntegrationPipeline, PipelineError } from '../pipeline/integration-pipeline';
import { MESSAGE_STORE, MessageStore } from '../store/types';
import { SubscriptionError, SubscriptionService } from '../subscriptions/subscription.service';
import { BullQueueService } from '../messaging/bull-queue.service';
import { MllpService } from '../mllp/mllp.service';
import { presentMessage } from './present';
import { MessageStatus } from '@hl7-fhir/shared-types';

interface RequestWithUser {
  user?: AuthUser;
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  login(@Body() body: { email?: string; password?: string }) {
    if (!body?.email || !body.password) {
      throw new BadRequestException('Email and password are required');
    }
    return this.auth.login(body.email, body.password).catch(() => {
      throw new UnauthorizedException('Invalid credentials');
    });
  }

  @ApiBearerAuth()
  @Get('me')
  me(@Req() request: RequestWithUser) {
    return request.user;
  }
}

@ApiTags('messages')
@ApiBearerAuth()
@Controller('messages')
export class MessagesController {
  constructor(
    private readonly pipeline: IntegrationPipeline,
    @Inject(MESSAGE_STORE) private readonly store: MessageStore,
  ) {}

  @Get()
  async list(
    @Req() request: RequestWithUser,
    @Query('status') status?: MessageStatus,
    @Query('messageType') messageType?: string,
    @Query('q') q?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '25',
  ) {
    const result = await this.store.list({
      status,
      messageType,
      q,
      page: clamp(page, 1, 10000),
      pageSize: clamp(pageSize, 1, 100),
    });
    const role = request.user?.role ?? 'viewer';
    return { ...result, items: result.items.map((item) => presentMessage(item, role, false)) };
  }

  @Get(':id')
  async detail(@Param('id') id: string, @Req() request: RequestWithUser) {
    const message = await this.store.get(id);
    if (!message) {
      throw new NotFoundException('Message not found');
    }
    const role = request.user?.role ?? 'viewer';
    await this.store.addAudit({
      id: crypto.randomUUID(),
      actor: request.user?.email ?? 'unknown',
      action: 'message.view',
      resourceType: 'Message',
      resourceId: id,
      correlationId: message.correlationId,
      metadata: { role },
      createdAt: new Date().toISOString(),
    });
    return { ...presentMessage(message, role, true), events: await this.store.events(id) };
  }

  @Roles('admin', 'operator')
  @Post('ingest')
  ingest(@Body() body: unknown, @Req() request: RequestWithUser) {
    if (typeof body !== 'string' || !body.includes('MSH')) {
      throw new BadRequestException('Send the raw HL7 message as text/plain');
    }
    return this.pipeline.ingest(body, 'http', request.user?.email ?? 'operator');
  }

  @Roles('admin', 'operator')
  @Post(':id/replay')
  replay(@Param('id') id: string, @Req() request: RequestWithUser) {
    return this.run(() => this.pipeline.replay(id, request.user?.email ?? 'operator'));
  }
}

@ApiTags('operations')
@ApiBearerAuth()
@Controller()
export class OperationsController {
  constructor(
    @Inject(MESSAGE_STORE) private readonly store: MessageStore,
    private readonly pipeline: IntegrationPipeline,
    private readonly hapi: HapiFhirClient,
    private readonly epic: EpicService,
    private readonly subscriptions: SubscriptionService,
    private readonly queue: BullQueueService,
    private readonly mllp: MllpService,
  ) {}

  @Get('monitoring/overview')
  async overview() {
    const stats = await this.store.stats();
    return {
      ...stats,
      recent: stats.recent.map((item) => presentMessage(item, 'viewer', false)),
    };
  }

  @Get('monitoring/trends')
  trends(@Query('hours') hours = '24') {
    return this.store.trends(clamp(hours, 1, 168));
  }

  @Get('monitoring/queue')
  async queueStatus() {
    return {
      mode: this.queue.enabled ? 'async' : 'sync',
      redisEnabled: this.queue.enabled,
      counts: await this.queue.counts(),
      mllpConnections: this.mllp.connectionCount(),
    };
  }

  @Get('dead-letters')
  async deadLetters(@Req() request: RequestWithUser) {
    const role = request.user?.role ?? 'viewer';
    const rows = await this.store.listDeadLetters();
    const items = [];
    for (const row of rows) {
      const message = await this.store.get(row.messageId);
      items.push({
        ...row,
        message: message ? presentMessage(message, role, false) : null,
      });
    }
    return { items };
  }

  @Roles('admin', 'operator')
  @Post('dead-letters/:messageId/replay')
  replay(@Param('messageId') messageId: string, @Req() request: RequestWithUser) {
    return this.run(() => this.pipeline.replay(messageId, request.user?.email ?? 'operator'));
  }

  @Get('fhir/connectivity')
  async connectivity() {
    try {
      const metadata = await this.hapi.metadata();
      return { connected: metadata.status >= 200 && metadata.status < 300, ...metadata };
    } catch (error) {
      throw new ServiceUnavailableException(error instanceof Error ? error.message : 'FHIR server unavailable');
    }
  }

  @Get('fhir/:resourceType')
  async search(@Param('resourceType') resourceType: string, @Query('patient') patient?: string, @Query('identifier') identifier?: string, @Query('name') name?: string) {
    if (!['Patient', 'Encounter', 'Observation'].includes(resourceType)) {
      throw new BadRequestException('Unsupported resource type');
    }
    const params: Record<string, string> = { _count: '25' };
    if (patient) {
      params.patient = patient;
    }
    if (identifier) {
      params.identifier = identifier;
    }
    if (name && resourceType === 'Patient') {
      params.name = name;
    }
    try {
      return await this.hapi.search(resourceType, params);
    } catch (error) {
      throw new ServiceUnavailableException(error instanceof Error ? error.message : 'FHIR search failed');
    }
  }

  @Get('epic/status')
  epicStatus() {
    return this.epic.status();
  }

  @Get('epic/activity')
  async epicActivity() {
    const items = await this.epic.activityLog();
    return {
      items: items.map((item) => ({
        id: item.id,
        resourceType: item.resourceType,
        epicId: item.epicId,
        status: item.status,
        detail: item.detail,
        createdAt: item.createdAt,
      })),
    };
  }

  @Roles('admin', 'operator')
  @Post('epic/patients/:id')
  patient(@Param('id') id: string) {
    return this.epicCall(() => this.epic.retrievePatient(id));
  }

  @Roles('admin', 'operator')
  @Post('epic/patients/:id/observations')
  observations(@Param('id') id: string) {
    return this.epicCall(() => this.epic.retrieveObservations(id));
  }

  @Get('subscriptions')
  async subscriptionsList() {
    const items = await this.subscriptions.list();
    return { items };
  }

  @Roles('admin', 'operator')
  @Post('subscriptions')
  createSubscription(@Body() body: { criteria?: string; endpoint?: string }) {
    if (!body?.criteria || !body.endpoint || !/^https?:\/\//.test(body.endpoint)) {
      throw new BadRequestException('criteria and an http(s) endpoint are required');
    }
    return this.subscriptions.create(body.criteria, body.endpoint);
  }

  @Public()
  @Post('subscriptions/notify')
  notify(
    @Body() body: unknown,
    @Headers('x-subscription-token') token?: string,
    @Headers('x-event-id') eventId?: string,
  ) {
    const id = eventId || (body && typeof body === 'object' && 'id' in body ? String((body as { id?: string }).id ?? '') : '');
    return this.subscriptions.receive(id, body ?? {}, token).catch((error: unknown) => {
      if (error instanceof SubscriptionError) {
        if (error.statusCode === 401) {
          throw new UnauthorizedException(error.message);
        }
        throw new BadRequestException(error.message);
      }
      throw error;
    });
  }

  @Roles('admin')
  @Get('audit')
  audit() {
    return this.store.listAudit(100);
  }

  private async run<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof PipelineError) {
        if (error.statusCode === 404) {
          throw new NotFoundException(error.message);
        }
        if (error.statusCode === 409) {
          throw new ConflictException(error.message);
        }
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  private async epicCall<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof EpicClientError) {
        throw new ServiceUnavailableException(error.message);
      }
      throw error;
    }
  }
}

function clamp(value: string, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return min;
  }
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}
