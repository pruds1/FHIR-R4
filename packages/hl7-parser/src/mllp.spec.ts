import * as net from 'net';
import { buildAck } from './ack';
import { frameMllp, MllpFramer, MllpServer, MLLP_CR, MLLP_EB, MLLP_SB, normalizeHl7Newlines } from './mllp';
import { parseHl7 } from './parser';

const SAMPLE = 'MSH|^~\\&|REG|MEM|FHIRBRIDGE|INT|20261201103000||ADT^A01|MSG1|P|2.5.1\rPID|1||MRN1^^^MEM^MR||SAMPLE^ALEX';

describe('MLLP framing', () => {
  it('wraps a message with start block, end block, and carriage return', () => {
    const framed = frameMllp('MSH|^~\\&|A\nPID|1');
    expect(framed[0]).toBe(MLLP_SB);
    expect(framed[framed.length - 2]).toBe(MLLP_EB);
    expect(framed[framed.length - 1]).toBe(MLLP_CR);
    const body = framed.subarray(1, framed.length - 2).toString('utf8');
    expect(body.endsWith('\r')).toBe(true);
    expect(body).toContain('MSH|^~\\&|A\rPID|1\r');
  });

  it('reassembles chunked frames and ignores leading noise', () => {
    const framer = new MllpFramer();
    const framed = frameMllp(SAMPLE);
    expect(framer.push(Buffer.from([0x00, 0x01]))).toEqual([]);
    expect(framer.push(framed.subarray(0, 5))).toEqual([]);
    const messages = framer.push(framed.subarray(5));
    expect(messages).toHaveLength(1);
    expect(parseHl7(messages[0] ?? '').msh.controlId).toBe('MSG1');
  });

  it('extracts two messages from one buffer', () => {
    const framer = new MllpFramer();
    const combined = Buffer.concat([frameMllp(SAMPLE), frameMllp(SAMPLE.replace('MSG1', 'MSG2'))]);
    const messages = framer.push(combined);
    expect(messages.map((message) => parseHl7(message).msh.controlId)).toEqual(['MSG1', 'MSG2']);
  });

  it('normalizes newlines without collapsing HL7 escapes', () => {
    expect(normalizeHl7Newlines('A\r\nB\nC\r')).toBe('A\rB\rC');
  });
});

describe('MLLP server', () => {
  it('accepts a real TCP message and returns a framed ACK', async () => {
    const server = new MllpServer({
      port: 0,
      host: '127.0.0.1',
      onMessage: async (raw) => {
        const parsed = parseHl7(raw);
        return buildAck({
          code: 'AA',
          originalControlId: parsed.msh.controlId,
          triggerEvent: parsed.msh.triggerEvent,
          sendingApplication: parsed.msh.sendingApplication,
          sendingFacility: parsed.msh.sendingFacility,
          receivingApplication: 'FHIRBRIDGE',
          receivingFacility: 'INTEGRATION',
          ackControlId: 'ACKUNIT1',
          timestamp: new Date('2026-12-01T18:00:00Z'),
        });
      },
    });
    const port = await server.start();
    try {
      const response = await sendAndReceive(port, frameMllp(SAMPLE));
      const framer = new MllpFramer();
      const messages = framer.push(response);
      const ack = parseHl7(messages[0] ?? '');
      expect(ack.msh.messageType).toBe('ACK');
      expect(ack.msh.triggerEvent).toBe('A01');
      const msa = ack.segments.find((segment) => segment.name === 'MSA');
      expect(msa?.fields[1]).toBe('AA');
      expect(msa?.fields[2]).toBe('MSG1');
    } finally {
      await server.stop();
    }
  });
});

function sendAndReceive(port: number, payload: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port }, () => {
      socket.write(payload);
    });
    const chunks: Buffer[] = [];
    socket.on('data', (chunk) => {
      chunks.push(chunk);
      const combined = Buffer.concat(chunks);
      if (combined.includes(MLLP_EB)) {
        socket.end();
        resolve(combined);
      }
    });
    socket.setTimeout(5000, () => {
      socket.destroy();
      reject(new Error('timed out waiting for ACK'));
    });
    socket.on('error', reject);
  });
}
