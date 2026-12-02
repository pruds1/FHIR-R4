import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EpicActivityEntity } from '../database/entities';
import { AppSettings } from '../config';
import { EpicSmartBackendClient } from './epic-client';

@Injectable()
export class EpicService {
  readonly client: EpicSmartBackendClient;

  constructor(
    settings: AppSettings,
    @InjectRepository(EpicActivityEntity) private readonly activity: Repository<EpicActivityEntity>,
  ) {
    const env = settings.env;
    this.client = new EpicSmartBackendClient({
      baseUrl: env.epicBaseUrl,
      tokenUrl: env.epicTokenUrl,
      clientId: env.epicClientId,
      privateKeyPem: env.epicPrivateKey || readOptional(env.epicPrivateKeyPath),
      privateKeyPassphrase: env.epicPrivateKeyPassphrase || undefined,
      scopes: env.epicScopes,
      keyId: env.epicKeyId || undefined,
      timeoutMs: 15000,
    });
  }

  status(): Promise<{ configured: boolean; authenticated: boolean; error?: string; mode: string }> {
    return this.client.status().then((status) => ({
      ...status,
      mode: 'smart-backend-services',
    }));
  }

  async activityLog(limit = 50): Promise<EpicActivityEntity[]> {
    return this.activity.find({ order: { createdAt: 'DESC' }, take: limit });
  }

  async retrievePatient(id: string): Promise<unknown> {
    return this.record('Patient', id, () => this.client.getPatient(id));
  }

  async retrieveObservations(patientId: string): Promise<unknown[]> {
    return this.record('Observation', patientId, () => this.client.searchObservations(patientId));
  }

  private async record<T>(resourceType: string, epicId: string, work: () => Promise<T>): Promise<T> {
    try {
      const result = await work();
      await this.activity.insert({
        id: randomUUID(),
        resourceType,
        epicId,
        status: 'completed',
        detail: 'Retrieved from Epic FHIR endpoint',
        createdAt: new Date(),
      });
      return result;
    } catch (error) {
      await this.activity.insert({
        id: randomUUID(),
        resourceType,
        epicId,
        status: 'failed',
        detail: error instanceof Error ? error.message : 'Epic request failed',
        createdAt: new Date(),
      });
      throw error;
    }
  }
}

function readOptional(filePath: string): string {
  if (!filePath) {
    return '';
  }
  return readFileSync(filePath, 'utf8');
}
