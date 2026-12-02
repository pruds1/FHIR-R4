import { parseHl7, sniffMsh } from './parser';
import { segment, ADT_A01, ORU_R01 } from './test-messages';

describe('HL7 parser', () => {
  it('parses MSH field positions, PID, and PV1 for ADT^A01', () => {
    const message = parseHl7(ADT_A01);
    expect(message.msh.sendingApplication).toBe('REGADT');
    expect(message.msh.sendingFacility).toBe('MEMORIAL');
    expect(message.msh.receivingApplication).toBe('FHIRBRIDGE');
    expect(message.msh.receivingFacility).toBe('INTEGRATION');
    expect(message.msh.dateTime).toBe('20261201103000');
    expect(message.msh.messageType).toBe('ADT');
    expect(message.msh.triggerEvent).toBe('A01');
    expect(message.msh.messageStructure).toBe('ADT_A01');
    expect(message.msh.controlId).toBe('MSG00001');
    expect(message.msh.processingId).toBe('P');
    expect(message.msh.version).toBe('2.5.1');
    expect(message.pid?.identifiers[0]).toMatchObject({
      id: 'MRN10001',
      assigningAuthority: 'MEMORIAL',
      identifierType: 'MR',
    });
    expect(message.pid?.name).toMatchObject({ family: 'SAMPLE', given: 'ALEX', middle: 'Q' });
    expect(message.pid?.dateOfBirth).toBe('19850314');
    expect(message.pid?.gender).toBe('M');
    expect(message.pid?.address.city).toBe('TESTVILLE');
    expect(message.pid?.address.state).toBe('TS');
    expect(message.pid?.phone).toBe('5555550100');
    expect(message.pid?.accountNumber).toBe('ACC10001');
    expect(message.pv1?.patientClass).toBe('I');
    expect(message.pv1?.location).toMatchObject({ pointOfCare: 'MED', room: '101', bed: 'A' });
    expect(message.pv1?.attendingDoctor.family).toBe('RIVERA');
    expect(message.pv1?.visitNumber).toBe('VN10001');
    expect(message.pv1?.admitDateTime).toBe('20261201101500');
  });

  it('associates OBX segments with the preceding OBR and reads LOINC values', () => {
    const message = parseHl7(ORU_R01);
    expect(message.msh.triggerEvent).toBe('R01');
    expect(message.obrs).toHaveLength(1);
    expect(message.obrs[0]?.fillerOrderNumber).toBe('FILLER10');
    expect(message.obrs[0]?.serviceId).toMatchObject({ code: '58410-2', system: 'LN' });
    expect(message.obrs[0]?.observations).toHaveLength(2);
    expect(message.obrs[0]?.observations[0]).toMatchObject({
      valueType: 'NM',
      value: '13.4',
      abnormalFlags: 'L',
      resultStatus: 'F',
      referenceRange: '13.5-17.5',
    });
    expect(message.obrs[0]?.observations[0]?.identifier.code).toBe('718-7');
    expect(message.obrs[0]?.observations[0]?.units.code).toBe('g/dL');
    expect(message.obrs[0]?.observations[1]?.identifier.code).toBe('6690-2');
  });

  it('keeps repetitions and unescapes HL7 escape sequences', () => {
    const raw = [
      'MSH|^~\\&|REG|MEM|FHIRBRIDGE|INT|20261201103000||ADT^A08|MSGESC|P|2.5.1',
      'PID|1||MRN1^^^MEM^MR~ALT9^^^LAB^PT||SAMPLE^ALEX||19850314|M|||100 MAIN \\T\\ UNIT 2^^TESTVILLE^TS^00000',
    ].join('\r');
    const message = parseHl7(raw);
    expect(message.pid?.identifiers.map((item) => item.id)).toEqual(['MRN1', 'ALT9']);
    expect(message.pid?.address.line[0]).toBe('100 MAIN & UNIT 2');
  });

  it('does not require every optional segment', () => {
    const message = parseHl7('MSH|^~\\&|REG|MEM|FHIRBRIDGE|INT|20261201103000||ORU^R01|MSGOPT|P|2.5\rPID|1||MRN1^^^MEM^MR||SAMPLE^ALEX');
    expect(message.pv1).toBeUndefined();
    expect(message.obrs).toEqual([]);
  });

  it('rejects messages that do not start with MSH', () => {
    expect(() => parseHl7('PID|1||MRN')).toThrow(/MSH/);
    expect(() => parseHl7('   ')).toThrow(/Empty/);
  });

  it('sniffs a control id from a partial MSH', () => {
    expect(sniffMsh('MSH|^~\\&|REG|MEM|A|B|20260101120000||ADT^A01|CTRL9|P|2.5')).toMatchObject({
      controlId: 'CTRL9',
      sendingFacility: 'MEM',
      triggerEvent: 'A01',
    });
  });

  it('builds PV1-44 with the segment helper used by fixtures', () => {
    const line = segment('PV1', { 2: 'O', 19: 'VN9', 44: '20260101101010' });
    const message = parseHl7(`MSH|^~\\&|A|B|C|D|20260101101010||ADT^A04|M1|P|2.5\r${line}`);
    expect(message.pv1?.visitNumber).toBe('VN9');
    expect(message.pv1?.admitDateTime).toBe('20260101101010');
    expect(message.pv1?.patientClass).toBe('O');
  });
});
