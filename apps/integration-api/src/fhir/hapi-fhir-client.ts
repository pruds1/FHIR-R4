import { ErrorClass } from '@hl7-fhir/shared-types';
import { FhirBundle } from '@hl7-fhir/fhir-mapper';
import { SubmitResult } from '../store/types';

export function classifyHttpStatus(status: number): ErrorClass {
  if (status === 408 || status === 429 || status >= 500 || status === 0) {
    return 'TRANSIENT';
  }
  return 'FATAL';
}

export function transactionAccepted(body: unknown): boolean {
  if (!body || typeof body !== 'object') {
    return false;
  }
  const bundle = body as { resourceType?: string; type?: string; entry?: Array<{ response?: { status?: string } }> };
  if (bundle.resourceType !== 'Bundle' || bundle.type !== 'transaction-response') {
    return false;
  }
  const entries = bundle.entry ?? [];
  if (entries.length === 0) {
    return false;
  }
  return entries.every((entry) => {
    const code = Number.parseInt(entry.response?.status ?? '', 10);
    return code >= 200 && code < 300;
  });
}

export interface FhirClientOptions {
  baseUrl: string;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
}

export class HapiFhirClient {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: FhirClientOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async metadata(): Promise<{ status: number; fhirVersion?: string; software?: string }> {
    const response = await this.request('GET', '/metadata');
    const body = response.body as { fhirVersion?: string; software?: { name?: string } } | null;
    return {
      status: response.httpStatus,
      fhirVersion: body?.fhirVersion,
      software: body?.software?.name,
    };
  }

  async submitTransaction(bundle: unknown): Promise<SubmitResult> {
    const response = await this.request('POST', '', bundle);
    if (!response.ok) {
      return {
        ok: false,
        status: response.httpStatus,
        body: response.body,
        errorClass: classifyHttpStatus(response.httpStatus),
        message: outcomeMessage(response.body) || `FHIR server returned ${response.httpStatus}`,
      };
    }
    if (!transactionAccepted(response.body)) {
      return {
        ok: false,
        status: response.httpStatus,
        body: response.body,
        errorClass: 'FATAL',
        message: 'FHIR transaction response contained a failed entry',
      };
    }
    return { ok: true, status: response.httpStatus, body: response.body, errorClass: 'NONE' };
  }

  async search(resourceType: string, params: Record<string, string>): Promise<unknown> {
    const query = new URLSearchParams(params).toString();
    const response = await this.request('GET', `/${resourceType}${query ? `?${query}` : ''}`);
    if (!response.ok) {
      throw new Error(outcomeMessage(response.body) || `FHIR search failed with ${response.httpStatus}`);
    }
    return response.body;
  }

  async read(resourceType: string, id: string): Promise<unknown> {
    const response = await this.request('GET', `/${resourceType}/${encodeURIComponent(id)}`);
    if (!response.ok) {
      throw new Error(outcomeMessage(response.body) || `FHIR read failed with ${response.httpStatus}`);
    }
    return response.body;
  }

  private async request(method: string, path: string, body?: unknown): Promise<{ ok: boolean; httpStatus: number; body: unknown }> {
    const base = this.options.baseUrl.replace(/\/$/, '');
    const url = `${base}${path}`;
    try {
      const response = await this.fetchImpl(url, {
        method,
        headers: {
          accept: 'application/fhir+json',
          ...(body ? { 'content-type': 'application/fhir+json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(this.options.timeoutMs),
      });
      const text = await response.text();
      let parsed: unknown = null;
      if (text) {
        try {
          parsed = JSON.parse(text) as unknown;
        } catch {
          parsed = { raw: text.slice(0, 500) };
        }
      }
      return { ok: response.ok, httpStatus: response.status, body: parsed };
    } catch (error) {
      return {
        ok: false,
        httpStatus: 0,
        body: { message: error instanceof Error ? error.message : 'network failure' },
      };
    }
  }
}

export function outcomeMessage(body: unknown): string {
  if (!body || typeof body !== 'object') {
    return '';
  }
  const outcome = body as {
    resourceType?: string;
    issue?: Array<{ diagnostics?: string; details?: { text?: string } }>;
  };
  if (outcome.resourceType !== 'OperationOutcome') {
    return '';
  }
  return outcome.issue?.map((issue) => issue.diagnostics || issue.details?.text).filter(Boolean).join('; ') ?? '';
}

export function assertBundle(value: unknown): FhirBundle {
  return value as FhirBundle;
}
