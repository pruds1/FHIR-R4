import { createPrivateKey, KeyObject } from 'crypto';
import { randomUUID } from 'crypto';
import { SignJWT } from 'jose';

export interface EpicClientConfig {
  baseUrl: string;
  tokenUrl: string;
  clientId: string;
  privateKeyPem: string;
  privateKeyPassphrase?: string;
  scopes: string;
  keyId?: string;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
}

export class EpicClientError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'EpicClientError';
  }
}

interface CachedToken {
  accessToken: string;
  expiresAt: number;
}

export class EpicSmartBackendClient {
  private token?: CachedToken;
  private readonly fetchImpl: typeof fetch;
  private key?: KeyObject;

  constructor(private readonly config: EpicClientConfig) {
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  configured(): boolean {
    return Boolean(this.config.baseUrl && this.config.tokenUrl && this.config.clientId && this.config.privateKeyPem);
  }

  async authenticate(force = false): Promise<string> {
    if (!this.configured()) {
      throw new EpicClientError('Epic SMART Backend Services is not configured', 0, false);
    }
    if (!force && this.token && this.token.expiresAt > Date.now() + 30_000) {
      return this.token.accessToken;
    }
    const assertion = await this.clientAssertion();
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
      client_assertion: assertion,
      scope: this.config.scopes,
    });
    const response = await this.fetchImpl(this.config.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body,
      signal: AbortSignal.timeout(this.config.timeoutMs),
    });
    const payload = await readJson(response);
    if (!response.ok) {
      this.token = undefined;
      throw new EpicClientError(errorText(payload) || 'Epic token request failed', response.status, response.status === 429 || response.status >= 500);
    }
    const accessToken = stringField(payload, 'access_token');
    const expiresIn = numberField(payload, 'expires_in') ?? 300;
    if (!accessToken) {
      throw new EpicClientError('Epic token response did not include an access token', response.status, false);
    }
    this.token = { accessToken, expiresAt: Date.now() + expiresIn * 1000 };
    return accessToken;
  }

  async getPatient(id: string): Promise<unknown> {
    return this.authorizedGet(`/Patient/${encodeURIComponent(id)}`);
  }

  async searchPatients(identifier: string): Promise<unknown> {
    return this.authorizedGet(`/Patient?identifier=${encodeURIComponent(identifier)}`);
  }

  async searchObservations(patientId: string, pageLimit = 5): Promise<unknown[]> {
    const pages: unknown[] = [];
    let next: string | undefined = `/Observation?patient=${encodeURIComponent(patientId)}&_count=50`;
    for (let page = 0; page < pageLimit && next; page += 1) {
      const bundle = await this.authorizedGet(next);
      pages.push(bundle);
      next = nextLink(bundle);
    }
    return pages;
  }

  async status(): Promise<{ configured: boolean; authenticated: boolean; error?: string }> {
    if (!this.configured()) {
      return { configured: false, authenticated: false };
    }
    try {
      await this.authenticate();
      return { configured: true, authenticated: true };
    } catch (error) {
      return { configured: true, authenticated: false, error: error instanceof Error ? error.message : 'authentication failed' };
    }
  }

  private async authorizedGet(pathOrUrl: string, refreshed = false): Promise<unknown> {
    const token = await this.authenticate(refreshed);
    const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${this.config.baseUrl.replace(/\/$/, '')}${pathOrUrl}`;
    const response = await this.fetchImpl(url, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/fhir+json' },
      signal: AbortSignal.timeout(this.config.timeoutMs),
    });
    if (response.status === 401 && !refreshed) {
      this.token = undefined;
      return this.authorizedGet(pathOrUrl, true);
    }
    if (response.status === 429) {
      const retryAfter = Number(response.headers.get('retry-after') ?? '1');
      await new Promise((resolve) => setTimeout(resolve, Math.min(retryAfter, 2) * 1000));
      const retried = await this.fetchImpl(url, {
        headers: { authorization: `Bearer ${token}`, accept: 'application/fhir+json' },
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
      if (!retried.ok) {
        throw new EpicClientError('Epic rate limit persisted', retried.status, true);
      }
      return readJson(retried);
    }
    if (!response.ok) {
      const body = await readJson(response);
      throw new EpicClientError(errorText(body) || `Epic request failed with ${response.status}`, response.status, response.status >= 500);
    }
    return readJson(response);
  }

  private async clientAssertion(): Promise<string> {
    if (!this.key) {
      this.key = createPrivateKey({ key: this.config.privateKeyPem, passphrase: this.config.privateKeyPassphrase });
    }
    const header: { alg: 'RS384'; typ: 'JWT'; kid?: string } = { alg: 'RS384', typ: 'JWT' };
    if (this.config.keyId) {
      header.kid = this.config.keyId;
    }
    return new SignJWT({})
      .setProtectedHeader(header)
      .setIssuer(this.config.clientId)
      .setSubject(this.config.clientId)
      .setAudience(this.config.tokenUrl)
      .setJti(randomUUID())
      .setIssuedAt()
      .setExpirationTime('4m')
      .sign(this.key);
  }
}

function nextLink(bundle: unknown): string | undefined {
  const links = (bundle as { link?: Array<{ relation?: string; url?: string }> }).link ?? [];
  return links.find((link) => link.relation === 'next')?.url;
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) {
    return {};
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { raw: text.slice(0, 300) };
  }
}

function stringField(value: unknown, key: string): string | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const found = (value as Record<string, unknown>)[key];
  return typeof found === 'string' ? found : undefined;
}

function numberField(value: unknown, key: string): number | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const found = (value as Record<string, unknown>)[key];
  return typeof found === 'number' ? found : undefined;
}

function errorText(value: unknown): string {
  return stringField(value, 'error_description') || stringField(value, 'error') || stringField(value, 'message') || '';
}
