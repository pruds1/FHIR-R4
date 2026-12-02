import { parseHl7 } from './parser';
import { validateHl7 } from './validator';
import { ADT_A01, ADT_A03, ADT_A04, ADT_A08, ADT_BAD_VERSION, ADT_MISSING_PID, ADT_UNSUPPORTED, ORU_R01 } from './test-messages';

describe('HL7 validation', () => {
  it.each([
    ['A01', ADT_A01],
    ['A03', ADT_A03],
    ['A04', ADT_A04],
    ['A08', ADT_A08],
    ['R01', ORU_R01],
  ])('accepts %s', (_label, raw) => {
    const result = validateHl7(parseHl7(raw));
    expect(result.ackCode).toBe('AA');
    expect(result.valid).toBe(true);
  });

  it('returns AE when PID is missing', () => {
    const result = validateHl7(parseHl7(ADT_MISSING_PID));
    expect(result.ackCode).toBe('AE');
    expect(result.issues.some((item) => item.location === 'PID')).toBe(true);
  });

  it('returns AR for an unsupported trigger', () => {
    const result = validateHl7(parseHl7(ADT_UNSUPPORTED));
    expect(result.ackCode).toBe('AR');
    expect(result.issues.some((item) => item.code === '201')).toBe(true);
  });

  it('returns AR for a non-v2 version', () => {
    const result = validateHl7(parseHl7(ADT_BAD_VERSION));
    expect(result.ackCode).toBe('AR');
    expect(result.issues.some((item) => item.location === 'MSH-12')).toBe(true);
  });

  it('returns AE for a non-numeric OBX value', () => {
    const raw = ORU_R01.replace('|13.4|', '|not-a-number|');
    const result = validateHl7(parseHl7(raw));
    expect(result.ackCode).toBe('AE');
    expect(result.issues.some((item) => item.code === '102' && item.location.includes('OBX'))).toBe(true);
  });

  it('warns and still accepts a local observation code', () => {
    const raw = ORU_R01.replace('718-7^Hemoglobin [Mass/volume] in Blood^LN', 'LOCAL1^Custom panel^99LAB');
    const result = validateHl7(parseHl7(raw));
    expect(result.ackCode).toBe('AA');
    expect(result.issues.some((item) => item.severity === 'warning')).toBe(true);
  });
});
