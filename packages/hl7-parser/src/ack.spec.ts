import { buildAck } from './ack';
import { parseHl7 } from './parser';
import { ADT_A01 } from './test-messages';

describe('ACK generation', () => {
  const base = {
    receivingApplication: 'FHIRBRIDGE',
    receivingFacility: 'INTEGRATION',
    sendingApplication: 'REGADT',
    sendingFacility: 'MEMORIAL',
    triggerEvent: 'A01',
    processingId: 'P',
    version: '2.5.1',
    originalControlId: 'MSG00001',
    ackControlId: 'ACK00001',
    timestamp: new Date('2026-12-01T17:30:00Z'),
  };

  it('returns AA and preserves the original message control ID', () => {
    const ack = parseHl7(buildAck({ ...base, code: 'AA' }));
    expect(ack.msh.messageType).toBe('ACK');
    expect(ack.msh.triggerEvent).toBe('A01');
    expect(ack.msh.sendingApplication).toBe('FHIRBRIDGE');
    expect(ack.msh.receivingApplication).toBe('REGADT');
    expect(ack.msh.controlId).toBe('ACK00001');
    const msa = ack.segments.find((segment) => segment.name === 'MSA');
    expect(msa?.fields[1]).toBe('AA');
    expect(msa?.fields[2]).toBe('MSG00001');
    expect(ack.segments.some((segment) => segment.name === 'ERR')).toBe(false);
  });

  it('returns AE with an ERR segment', () => {
    const ack = parseHl7(
      buildAck({
        ...base,
        code: 'AE',
        text: 'Patient identifier is required',
        errors: [{ severity: 'error', code: '101', location: 'PID-3', message: 'Patient identifier is required', ackCode: 'AE' }],
      }),
    );
    const msa = ack.segments.find((segment) => segment.name === 'MSA');
    const err = ack.segments.find((segment) => segment.name === 'ERR');
    expect(msa?.fields[1]).toBe('AE');
    expect(msa?.fields[2]).toBe('MSG00001');
    expect(err?.fields[3]).toContain('101^');
    expect(err?.fields[4]).toBe('E');
  });

  it('returns AR for unsupported messages and strips separator characters from text', () => {
    const ack = parseHl7(
      buildAck({
        ...base,
        code: 'AR',
        triggerEvent: 'Z99',
        text: 'bad|type^here',
        errors: [{ severity: 'error', code: '201', location: 'MSH-9', message: 'bad|type^here', ackCode: 'AR' }],
      }),
    );
    expect(ack.msh.triggerEvent).toBe('Z99');
    const msa = ack.segments.find((segment) => segment.name === 'MSA');
    expect(msa?.fields[1]).toBe('AR');
    expect(msa?.fields[3]).toBe('bad type here');
  });

  it('can acknowledge the fixture A01 message', () => {
    const original = parseHl7(ADT_A01);
    const ack = parseHl7(
      buildAck({
        ...base,
        originalControlId: original.msh.controlId,
        triggerEvent: original.msh.triggerEvent,
        code: 'AA',
      }),
    );
    expect(ack.segments.find((segment) => segment.name === 'MSA')?.fields[2]).toBe('MSG00001');
  });
});
