import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { MllpServer } from '@hl7-fhir/hl7-parser';
import { AppSettings } from '../config';
import { IntegrationPipeline } from '../pipeline/integration-pipeline';
import { writeLog } from '../pipeline/integration-pipeline';

@Injectable()
export class MllpService implements OnModuleInit, OnModuleDestroy {
  private server?: MllpServer;

  private readonly env: AppSettings['env'];

  constructor(
    settings: AppSettings,
    private readonly pipeline: IntegrationPipeline,
  ) {
    this.env = settings.env;
  }

  async onModuleInit(): Promise<void> {
    if (this.env.mllpPort < 0) {
      return;
    }
    this.server = new MllpServer({
      port: this.env.mllpPort,
      host: this.env.mllpHost,
      idleTimeoutMs: 120000,
      onMessage: async (raw, context) => {
        const result = await this.pipeline.ingest(raw, 'mllp', context.remoteAddress ?? 'mllp');
        writeLog('info', 'mllp ack', {
          correlationId: result.correlationId,
          ackCode: result.ackCode,
          status: result.status,
          duplicate: result.duplicate,
          remoteAddress: context.remoteAddress,
        });
        return result.ack;
      },
    });
    const port = await this.server.start();
    writeLog('info', 'mllp listener started', { port, host: this.env.mllpHost });
  }

  connectionCount(): number {
    return this.server?.connectionCount ?? 0;
  }

  async onModuleDestroy(): Promise<void> {
    await this.server?.stop();
  }
}
