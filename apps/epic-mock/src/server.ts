import { createServer, IncomingMessage, Server, ServerResponse } from 'http';
import { createPublicKey, KeyObject } from 'crypto';
import { jwtVerify } from 'jose';

export interface EpicMockOptions {
  publicKey: KeyObject | string;
  port?: number;
  host?: string;
}

export interface EpicMockHandle {
  port: number;
  baseUrl: string;
  fhirBase: string;
  tokenUrl: string;
  close: () => Promise<void>;
}

const PATIENT = {
  resourceType: 'Patient',
  id: 'e1001',
  identifier: [{ system: 'urn:oid:1.2.840.114350.1.13.0.1.7.5.737384.0', value: 'MRN10001' }],
  name: [{ use: 'official', family: 'SAMPLE', given: ['ALEX', 'Q'] }],
  gender: 'male',
  birthDate: '1985-03-14',
};

const OBSERVATIONS = [
  observation('obs-hgb', '718-7', 'Hemoglobin [Mass/volume] in Blood', 13.4, 'g/dL'),
  observation('obs-wbc', '6690-2', 'Leukocytes [#/volume] in Blood', 6.2, '10*3/uL'),
];

export async function startEpicMock(options: EpicMockOptions): Promise<EpicMockHandle> {
  const publicKey = typeof options.publicKey === 'string' ? createPublicKey(options.publicKey) : options.publicKey;
  const tokens = new Set<string>();
  let rateHits = 0;
  const server = createServer(async (request, response) => {
    try {
      await route(request, response, publicKey, tokens, () => {
        rateHits += 1;
        return rateHits === 1 && Boolean(request.url?.includes('rate=1'));
      });
    } catch {
      send(response, 500, { error: 'mock failure' });
    }
  });
  await new Promise<void>((resolve) => {
    server.listen(options.port ?? 0, options.host ?? '127.0.0.1', () => resolve());
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    port,
    baseUrl,
    fhirBase: `${baseUrl}/api/FHIR/R4`,
    tokenUrl: `${baseUrl}/oauth2/token`,
    close: () => closeServer(server),
  };
}

async function route(
  request: IncomingMessage,
  response: ServerResponse,
  publicKey: KeyObject,
  tokens: Set<string>,
  rateLimited: () => boolean,
): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  if (request.method === 'GET' && url.pathname === '/.well-known/smart-configuration') {
    send(response, 200, {
      token_endpoint: `http://${request.headers.host}/oauth2/token`,
      token_endpoint_auth_methods_supported: ['private_key_jwt'],
      token_endpoint_auth_signing_alg_values_supported: ['RS384'],
      scopes_supported: ['system/Patient.read', 'system/Observation.read'],
    });
    return;
  }
  if (request.method === 'GET' && url.pathname === '/api/FHIR/R4/metadata') {
    send(response, 200, {
      resourceType: 'CapabilityStatement',
      fhirVersion: '4.0.1',
      status: 'active',
      rest: [{
        mode: 'server',
        security: {
          extension: [{
            url: 'http://fhir-registry.smarthealthit.org/StructureDefinition/oauth-uris',
            extension: [
              { url: 'token', valueUri: `http://${request.headers.host}/oauth2/token` },
            ],
          }],
        },
      }],
    });
    return;
  }
  if (request.method === 'POST' && url.pathname === '/oauth2/token') {
    const raw = await readBody(request);
    const form = new URLSearchParams(raw);
    if (form.get('grant_type') !== 'client_credentials') {
      send(response, 400, { error: 'unsupported_grant_type' });
      return;
    }
    if (form.get('client_assertion_type') !== 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer') {
      send(response, 400, { error: 'invalid_client' });
      return;
    }
    const assertion = form.get('client_assertion') ?? '';
    try {
      const verified = await jwtVerify(assertion, publicKey, { algorithms: ['RS384'] });
      if (verified.payload.iss !== verified.payload.sub) {
        send(response, 401, { error: 'invalid_client' });
        return;
      }
      const exp = typeof verified.payload.exp === 'number' ? verified.payload.exp : 0;
      if (exp * 1000 - Date.now() > 5 * 60 * 1000) {
        send(response, 401, { error: 'invalid_grant', error_description: 'exp is too far in the future' });
        return;
      }
    } catch {
      send(response, 401, { error: 'invalid_client', error_description: 'JWT verification failed' });
      return;
    }
    const token = `mock-${Date.now()}`;
    tokens.add(token);
    send(response, 200, { access_token: token, token_type: 'Bearer', expires_in: 300, scope: form.get('scope') });
    return;
  }
  if (!url.pathname.startsWith('/api/FHIR/R4/')) {
    send(response, 404, { error: 'not found' });
    return;
  }
  const header = request.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!tokens.has(token)) {
    send(response, 401, { resourceType: 'OperationOutcome', issue: [{ diagnostics: 'invalid token' }] });
    return;
  }
  if (rateLimited()) {
    response.writeHead(429, { 'retry-after': '0', 'content-type': 'application/fhir+json' });
    response.end(JSON.stringify({ resourceType: 'OperationOutcome', issue: [{ diagnostics: 'slow down' }] }));
    return;
  }
  if (request.method === 'GET' && url.pathname === '/api/FHIR/R4/Patient/e1001') {
    send(response, 200, PATIENT);
    return;
  }
  if (request.method === 'GET' && url.pathname === '/api/FHIR/R4/Patient') {
    send(response, 200, { resourceType: 'Bundle', type: 'searchset', total: 1, entry: [{ resource: PATIENT }] });
    return;
  }
  if (request.method === 'GET' && url.pathname === '/api/FHIR/R4/Observation') {
    const page = url.searchParams.get('_page') ?? '1';
    if (page === '1') {
      send(response, 200, {
        resourceType: 'Bundle',
        type: 'searchset',
        entry: [{ resource: OBSERVATIONS[0] }],
        link: [
          { relation: 'self', url: `http://${request.headers.host}${url.pathname}?_page=1` },
          { relation: 'next', url: `http://${request.headers.host}${url.pathname}?patient=${url.searchParams.get('patient') ?? ''}&_page=2` },
        ],
      });
      return;
    }
    send(response, 200, { resourceType: 'Bundle', type: 'searchset', entry: [{ resource: OBSERVATIONS[1] }] });
    return;
  }
  send(response, 404, { resourceType: 'OperationOutcome', issue: [{ diagnostics: 'unknown route' }] });
}

function observation(id: string, code: string, display: string, value: number, unit: string) {
  return {
    resourceType: 'Observation',
    id,
    status: 'final',
    code: { coding: [{ system: 'http://loinc.org', code, display }] },
    subject: { reference: 'Patient/e1001' },
    valueQuantity: { value, unit, system: 'http://unitsofmeasure.org', code: unit },
  };
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/fhir+json' });
  response.end(JSON.stringify(body));
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}
