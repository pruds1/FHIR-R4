import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Public } from '../auth/guards';
import { HapiFhirClient } from '../fhir/hapi-fhir-client';

@Controller('health')
export class HealthController {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly hapi: HapiFhirClient,
  ) {}

  @Public()
  @Get('live')
  live() {
    return { status: 'ok' };
  }

  @Public()
  @Get('ready')
  async ready() {
    try {
      await this.dataSource.query('SELECT 1');
    } catch {
      throw new ServiceUnavailableException('database unavailable');
    }
    let fhir = 'unknown';
    try {
      const metadata = await this.hapi.metadata();
      fhir = metadata.status >= 200 && metadata.status < 300 ? 'ok' : 'unavailable';
    } catch {
      fhir = 'unavailable';
    }
    return { status: 'ok', database: 'ok', fhir };
  }
}
