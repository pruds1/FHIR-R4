import { classifyHttpStatus, HapiFhirClient, transactionAccepted } from './hapi-fhir-client';

describe('FHIR client classification', () => {
  it('classifies retryable and fatal HTTP statuses', () => {
    expect(classifyHttpStatus(503)).toBe('TRANSIENT');
    expect(classifyHttpStatus(429)).toBe('TRANSIENT');
    expect(classifyHttpStatus(0)).toBe('TRANSIENT');
    expect(classifyHttpStatus(400)).toBe('FATAL');
    expect(classifyHttpStatus(422)).toBe('FATAL');
  });

  it('accepts only successful transaction-response entries', () => {
    expect(transactionAccepted({
      resourceType: 'Bundle',
      type: 'transaction-response',
      entry: [{ response: { status: '201 Created' } }, { response: { status: '200 OK' } }],
    })).toBe(true);
    expect(transactionAccepted({
      resourceType: 'Bundle',
      type: 'transaction-response',
      entry: [{ response: { status: '400 Bad Request' } }],
    })).toBe(false);
  });

  it('posts a transaction bundle and surfaces a server error without marking it successful', async () => {
    const calls: Array<{ url: string; method?: string; body?: string }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), method: init?.method, body: typeof init?.body === 'string' ? init.body : undefined });
      return new Response(JSON.stringify({ resourceType: 'OperationOutcome', issue: [{ diagnostics: 'nope' }] }), { status: 500 });
    };
    const client = new HapiFhirClient({ baseUrl: 'http://hapi.test/fhir', timeoutMs: 1000, fetchImpl });
    const result = await client.submitTransaction({ resourceType: 'Bundle', type: 'transaction', entry: [] });
    expect(result.ok).toBe(false);
    expect(result.errorClass).toBe('TRANSIENT');
    expect(result.message).toContain('nope');
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url).toBe('http://hapi.test/fhir');
  });
});
