const TOKEN_KEY = 'hl7fhir.token';

export function getToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) {
    sessionStorage.setItem(TOKEN_KEY, token);
  } else {
    sessionStorage.removeItem(TOKEN_KEY);
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  const token = getToken();
  if (token) {
    headers.set('authorization', `Bearer ${token}`);
  }
  const response = await fetch(path, { ...init, headers });
  if (response.status === 401) {
    setToken(null);
  }
  if (!response.ok) {
    let message = response.statusText;
    try {
      const body = (await response.json()) as { message?: string | string[] };
      if (Array.isArray(body.message)) {
        message = body.message.join('; ');
      } else if (body.message) {
        message = body.message;
      }
    } catch {
      message = response.statusText;
    }
    throw new ApiError(message || `Request failed (${response.status})`, response.status);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export interface AuthUser {
  id: string;
  email: string;
  role: 'admin' | 'operator' | 'viewer';
}

export interface Overview {
  total: number;
  completed: number;
  failed: number;
  awaiting: number;
  deadLetter: number;
  successPercent: number;
  averageProcessingTimeMs: number;
  recent: MessageSummary[];
}

export interface MessageSummary {
  id: string;
  correlationId: string;
  messageControlId: string;
  messageType: string;
  sendingApplication: string;
  sendingFacility: string;
  patientIdentifier: string | null;
  source: string;
  status: string;
  receivedAt: string;
  updatedAt: string;
  completedAt: string | null;
  processingTimeMs: number | null;
  ackCode: string | null;
  retryCount: number;
  errorClass: string | null;
  errorMessage: string | null;
  validation?: unknown;
  rawMessage?: string | null;
  parsed?: unknown;
  ackMessage?: string | null;
  fhirBundle?: unknown;
  hapiResponse?: unknown;
}

export interface MessageDetail extends MessageSummary {
  events: Array<{ id: string; status: string; detail: string | null; createdAt: string }>;
}

export interface TrendPoint {
  bucket: string;
  received: number;
  completed: number;
  failed: number;
}

export interface DeadLetterItem {
  id: string;
  messageId: string;
  reason: string;
  errorClass: string;
  retryCount: number;
  createdAt: string;
  message: MessageSummary | null;
}

export interface EpicStatus {
  configured: boolean;
  authenticated: boolean;
  error?: string;
  mode: string;
}

export interface EpicActivity {
  id: string;
  resourceType: string;
  epicId: string | null;
  status: string;
  detail: string | null;
  createdAt: string;
}
