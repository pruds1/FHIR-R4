import { Injectable, Module } from '@nestjs/common';

export interface AppEnv {
  nodeEnv: string;
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  adminEmail: string;
  adminPassword: string;
  seedAdmin: boolean;
  redisUrl: string;
  mllpHost: string;
  mllpPort: number;
  processingMode: 'sync' | 'async';
  hapiBaseUrl: string;
  hapiTimeoutMs: number;
  maxRetries: number;
  retryBaseMs: number;
  corsOrigins: string[];
  subscriptionSecret: string;
  epicBaseUrl: string;
  epicTokenUrl: string;
  epicClientId: string;
  epicPrivateKey: string;
  epicPrivateKeyPath: string;
  epicPrivateKeyPassphrase: string;
  epicScopes: string;
  epicKeyId: string;
  receivingApplication: string;
  receivingFacility: string;
  timezoneOffset: string;
  retentionDays: number;
  dbSynchronize: boolean;
  trustProxy: boolean;
}

export function readEnv(env: NodeJS.ProcessEnv = process.env): AppEnv {
  const jwtSecret = required(env, 'JWT_SECRET');
  if (jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters');
  }
  const seedAdmin = env.SEED_ADMIN === 'true';
  const adminPassword = env.ADMIN_PASSWORD ?? '';
  if (seedAdmin && adminPassword.length < 12) {
    throw new Error('ADMIN_PASSWORD must be at least 12 characters when SEED_ADMIN=true');
  }
  const subscriptionSecret = required(env, 'SUBSCRIPTION_SHARED_SECRET');
  if (subscriptionSecret.length < 16) {
    throw new Error('SUBSCRIPTION_SHARED_SECRET must be at least 16 characters');
  }
  const timezoneOffset = env.DEFAULT_TIMEZONE_OFFSET || '+00:00';
  if (!/^[+-]\d{2}:\d{2}$/.test(timezoneOffset)) {
    throw new Error('DEFAULT_TIMEZONE_OFFSET must look like +00:00');
  }
  const processingMode: 'sync' | 'async' = env.REDIS_URL && env.PROCESSING_MODE !== 'sync' ? 'async' : 'sync';
  return {
    nodeEnv: env.NODE_ENV || 'development',
    port: numberEnv(env.PORT, 3000),
    databaseUrl: databaseUrl(env),
    jwtSecret,
    adminEmail: (env.ADMIN_EMAIL || 'admin@example.org').toLowerCase(),
    adminPassword,
    seedAdmin,
    redisUrl: env.REDIS_URL || '',
    mllpHost: env.MLLP_HOST || '0.0.0.0',
    mllpPort: numberEnv(env.MLLP_PORT, 2575),
    processingMode,
    hapiBaseUrl: env.HAPI_BASE_URL || 'http://127.0.0.1:8080/fhir',
    hapiTimeoutMs: numberEnv(env.HAPI_TIMEOUT_MS, 15000),
    maxRetries: numberEnv(env.MAX_RETRIES, 5),
    retryBaseMs: numberEnv(env.RETRY_BASE_MS, 2000),
    corsOrigins: (env.CORS_ORIGINS || 'http://localhost:5173').split(',').map((item) => item.trim()).filter(Boolean),
    subscriptionSecret,
    epicBaseUrl: env.EPIC_BASE_URL || '',
    epicTokenUrl: env.EPIC_TOKEN_URL || '',
    epicClientId: env.EPIC_CLIENT_ID || '',
    epicPrivateKey: env.EPIC_PRIVATE_KEY || '',
    epicPrivateKeyPath: env.EPIC_PRIVATE_KEY_PATH || '',
    epicPrivateKeyPassphrase: env.EPIC_PRIVATE_KEY_PASSPHRASE || '',
    epicScopes: env.EPIC_SCOPES || 'system/Patient.read system/Observation.read',
    epicKeyId: env.EPIC_KEY_ID || '',
    receivingApplication: env.RECEIVING_APPLICATION || 'FHIRBRIDGE',
    receivingFacility: env.RECEIVING_FACILITY || 'INTEGRATION',
    timezoneOffset,
    retentionDays: numberEnv(env.RETENTION_DAYS, 90),
    dbSynchronize: env.DB_SYNCHRONIZE === 'true',
    trustProxy: env.TRUST_PROXY === 'true',
  };
}

function databaseUrl(env: NodeJS.ProcessEnv): string {
  const explicit = env.DATABASE_URL?.trim();
  if (explicit) {
    return explicit;
  }
  const user = env.PGUSER?.trim();
  const password = env.PGPASSWORD ?? '';
  const host = env.PGHOST?.trim();
  const database = env.PGDATABASE?.trim();
  if (!user || !password || !host || !database) {
    throw new Error('DATABASE_URL or PGUSER, PGPASSWORD, PGHOST, and PGDATABASE are required');
  }
  const url = new URL('http://localhost');
  url.protocol = 'postgresql:';
  url.username = user;
  url.password = password;
  url.hostname = host;
  url.port = env.PGPORT?.trim() || '5432';
  url.pathname = `/${database}`;
  return url.toString();
}

function required(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key];
  if (!value || !value.trim()) {
    throw new Error(`${key} is required`);
  }
  return value.trim();
}

@Injectable()
export class AppSettings {
  readonly env: AppEnv;

  constructor() {
    this.env = readEnv();
  }
}

@Module({
  providers: [AppSettings],
  exports: [AppSettings],
})
export class SettingsModule {}

function numberEnv(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid number ${value}`);
  }
  return parsed;
}
