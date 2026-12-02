import { ADT_A01, ADT_A08, ADT_MISSING_PID, ADT_UNSUPPORTED, ORU_R01 } from '@hl7-fhir/hl7-parser';
import { MemoryMessageStore } from '../store/memory-message-store';
import { FhirSubmitter, SubmitResult } from '../store/types';
import { IntegrationPipeline } from './integration-pipeline';

class ScriptedFhir implements FhirSubmitter {
  readonly submitted: unknown[] = [];
  readonly keys = new Set<string>();
  failTimes = 0;
  errorClass: SubmitResult['errorClass'] = 'TRANSIENT';

  async submitTransaction(bundle: unknown): Promise<SubmitResult> {
    this.submitted.push(bundle);
    if (this.failTimes > 0) {
      this.failTimes -= 1;
      return { ok: false, status: this.errorClass === 'TRANSIENT' ? 503 : 400, body: { resourceType: 'OperationOutcome' }, errorClass: this.errorClass, message: 'downstream unavailable' };
    }
    const typed = bundle as { entry?: Array<{ request?: { url?: string } }> };
    for (const entry of typed.entry ?? []) {
      if (entry.request?.url) {
        this.keys.add(entry.request.url);
      }
    }
    return {
      ok: true,
      status: 200,
      errorClass: 'NONE',
      body: {
        resourceType: 'Bundle',
        type: 'transaction-response',
        entry: (typed.entry ?? []).map((entry) => ({ response: { status: '200 OK', location: entry.request?.url } })),
      },
    };
  }
}

function pipeline(fhir: ScriptedFhir, mode: 'sync' | 'async' = 'sync', maxRetries = 3): IntegrationPipeline {
  return new IntegrationPipeline(new MemoryMessageStore(), fhir, {
    receivingApplication: 'FHIRBRIDGE',
    receivingFacility: 'INTEGRATION',
    maxRetries,
    retryBaseMs: 1,
    mode,
  }, undefined, undefined, async () => undefined);
}

describe('integration pipeline', () => {
  it('accepts ADT^A01, submits one bundle, and ignores a duplicate resend', async () => {
    const fhir = new ScriptedFhir();
    const engine = pipeline(fhir);
    const first = await engine.ingest(ADT_A01, 'mllp');
    expect(first.ackCode).toBe('AA');
    expect(first.status).toBe('COMPLETED');
    expect(first.ack).toContain('MSA|AA|MSG00001');
    const second = await engine.ingest(ADT_A01, 'mllp');
    expect(second.duplicate).toBe(true);
    expect(second.ackCode).toBe('AA');
    expect(fhir.submitted).toHaveLength(1);
    expect([...fhir.keys].some((key) => key.startsWith('Patient?identifier='))).toBe(true);
  });

  it('updates the same patient and encounter identifiers for ADT^A08', async () => {
    const fhir = new ScriptedFhir();
    const engine = pipeline(fhir);
    await engine.ingest(ADT_A01, 'mllp');
    const update = await engine.ingest(ADT_A08, 'http');
    expect(update.status).toBe('COMPLETED');
    expect(update.duplicate).toBe(false);
    const patientUrls = fhir.keys;
    expect([...patientUrls].filter((key) => key.startsWith('Patient?'))).toHaveLength(1);
    expect([...patientUrls].filter((key) => key.startsWith('Encounter?'))).toHaveLength(1);
  });

  it('creates observations for ORU^R01', async () => {
    const fhir = new ScriptedFhir();
    const engine = pipeline(fhir);
    const result = await engine.ingest(ORU_R01, 'mllp');
    expect(result.status).toBe('COMPLETED');
    expect([...fhir.keys].filter((key) => key.startsWith('Observation?'))).toHaveLength(2);
    expect([...fhir.keys].some((key) => key.startsWith('DiagnosticReport?'))).toBe(true);
  });

  it('returns AE for a missing PID and AR for an unsupported trigger', async () => {
    const fhir = new ScriptedFhir();
    const engine = pipeline(fhir);
    const missing = await engine.ingest(ADT_MISSING_PID, 'mllp');
    const unsupported = await engine.ingest(ADT_UNSUPPORTED, 'mllp');
    expect(missing.ackCode).toBe('AE');
    expect(missing.status).toBe('FAILED');
    expect(missing.ack).toContain('ERR|');
    expect(unsupported.ackCode).toBe('AR');
    expect(fhir.submitted).toHaveLength(0);
  });

  it('does not mark a message complete when the FHIR server fails', async () => {
    const fhir = new ScriptedFhir();
    fhir.failTimes = 5;
    const engine = pipeline(fhir, 'sync', 3);
    const result = await engine.ingest(ADT_A01, 'mllp');
    expect(result.ackCode).toBe('AA');
    expect(result.status).toBe('DEAD_LETTER');
    expect(fhir.submitted.length).toBeGreaterThan(1);
    const stats = await (engine as unknown as { store: MemoryMessageStore }).store.stats();
    expect(stats.completed).toBe(0);
    expect(stats.deadLetter).toBe(1);
  });

  it('retries a transient failure and then completes', async () => {
    const fhir = new ScriptedFhir();
    fhir.failTimes = 1;
    const engine = pipeline(fhir, 'sync', 3);
    const result = await engine.ingest(ADT_A01, 'mllp');
    expect(result.status).toBe('COMPLETED');
    expect(fhir.submitted).toHaveLength(2);
  });

  it('replay uses conditional updates instead of a second patient identity', async () => {
    const fhir = new ScriptedFhir();
    const engine = pipeline(fhir);
    const first = await engine.ingest(ADT_A01, 'mllp');
    const replayed = await engine.replay(first.messageId ?? '', 'operator@example.org');
    expect(replayed.status).toBe('COMPLETED');
    expect([...fhir.keys].filter((key) => key.startsWith('Patient?'))).toHaveLength(1);
  });

  it('lets only one of two concurrent identical messages submit downstream', async () => {
    const fhir = new ScriptedFhir();
    const engine = pipeline(fhir);
    const [left, right] = await Promise.all([engine.ingest(ADT_A01, 'mllp'), engine.ingest(ADT_A01, 'http')]);
    const duplicates = [left, right].filter((result) => result.duplicate).length;
    expect(duplicates).toBe(1);
    expect(fhir.submitted).toHaveLength(1);
  });
});
