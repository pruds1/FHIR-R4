import * as net from 'net';

export const MLLP_SB = 0x0b;
export const MLLP_EB = 0x1c;
export const MLLP_CR = 0x0d;

export function normalizeHl7Newlines(input: string): string {
  return input.replace(/^\uFEFF/, '').replace(/\r\n/g, '\r').replace(/\n/g, '\r').replace(/\r+$/g, '');
}

export function frameMllp(message: string): Buffer {
  const normalized = normalizeHl7Newlines(message);
  const body = `${normalized}\r`;
  return Buffer.concat([Buffer.from([MLLP_SB]), Buffer.from(body, 'utf8'), Buffer.from([MLLP_EB, MLLP_CR])]);
}

export function sniffCharset(message: string): 'utf8' | 'latin1' | 'ascii' {
  const first = message.split('\r')[0] ?? '';
  if (!first.startsWith('MSH') || first.length < 4) {
    return 'utf8';
  }
  const separator = first[3];
  const fields = first.split(separator);
  const charset = (fields[17] ?? '').toUpperCase();
  if (charset.includes('UTF-8') || charset.includes('UNICODE')) {
    return 'utf8';
  }
  if (charset.includes('8859') || charset.includes('LATIN')) {
    return 'latin1';
  }
  if (charset.includes('ASCII')) {
    return 'ascii';
  }
  return 'utf8';
}

export function decodePayload(payload: Buffer): string {
  const latin = payload.toString('latin1');
  const charset = sniffCharset(latin.replace(/\n/g, '\r'));
  if (charset === 'latin1') {
    return latin;
  }
  if (charset === 'ascii') {
    return payload.toString('ascii');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(payload);
  } catch {
    return latin;
  }
}

export class MllpFramer {
  private buffer: Buffer = Buffer.alloc(0);

  constructor(private readonly maxBytes = 5_000_000) {}

  push(chunk: Buffer): string[] {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    if (this.buffer.length > this.maxBytes) {
      this.buffer = Buffer.alloc(0);
      throw new Error('MLLP buffer exceeded maximum message size');
    }
    const messages: string[] = [];
    while (this.buffer.length > 0) {
      const start = this.buffer.indexOf(MLLP_SB);
      if (start === -1) {
        if (this.buffer.length > 1024) {
          this.buffer = this.buffer.subarray(this.buffer.length - 8);
        }
        break;
      }
      if (start > 0) {
        this.buffer = this.buffer.subarray(start);
      }
      const end = this.buffer.indexOf(MLLP_EB, 1);
      if (end === -1) {
        break;
      }
      if (this.buffer.length <= end + 1) {
        break;
      }
      if (this.buffer[end + 1] !== MLLP_CR) {
        this.buffer = this.buffer.subarray(1);
        continue;
      }
      const payload = this.buffer.subarray(1, end);
      messages.push(decodePayload(payload));
      this.buffer = this.buffer.subarray(end + 2);
    }
    return messages;
  }

  reset(): void {
    this.buffer = Buffer.alloc(0);
  }
}

export interface MllpConnectionContext {
  remoteAddress?: string;
  remotePort?: number;
}

export interface MllpServerOptions {
  port: number;
  host?: string;
  maxMessageBytes?: number;
  idleTimeoutMs?: number;
  onMessage: (raw: string, context: MllpConnectionContext) => Promise<string>;
}

export class MllpServer {
  private server?: net.Server;
  private readonly sockets = new Set<net.Socket>();
  private boundPort = 0;

  constructor(private readonly options: MllpServerOptions) {}

  get connectionCount(): number {
    return this.sockets.size;
  }

  get port(): number {
    return this.boundPort;
  }

  start(): Promise<number> {
    return new Promise((resolve, reject) => {
      const server = net.createServer((socket) => this.handleConnection(socket));
      server.once('error', reject);
      server.listen(this.options.port, this.options.host ?? '0.0.0.0', () => {
        const address = server.address();
        this.boundPort = typeof address === 'object' && address ? address.port : this.options.port;
        this.server = server;
        resolve(this.boundPort);
      });
    });
  }

  stop(): Promise<void> {
    for (const socket of this.sockets) {
      socket.destroy();
    }
    this.sockets.clear();
    return new Promise((resolve, reject) => {
      if (!this.server) {
        resolve();
        return;
      }
      this.server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        this.server = undefined;
        resolve();
      });
    });
  }

  private handleConnection(socket: net.Socket): void {
    this.sockets.add(socket);
    socket.setNoDelay(true);
    const framer = new MllpFramer(this.options.maxMessageBytes);
    let idle: NodeJS.Timeout | undefined;
    const armIdle = (): void => {
      if (!this.options.idleTimeoutMs) {
        return;
      }
      if (idle) {
        clearTimeout(idle);
      }
      idle = setTimeout(() => socket.destroy(), this.options.idleTimeoutMs);
    };
    armIdle();
    let chain: Promise<void> = Promise.resolve();
    socket.on('data', (chunk: Buffer) => {
      armIdle();
      let messages: string[] = [];
      try {
        messages = framer.push(chunk);
      } catch (error) {
        const ack = buildTransportNack(error instanceof Error ? error.message : 'MLLP framing error');
        socket.write(frameMllp(ack));
        socket.destroy();
        return;
      }
      for (const message of messages) {
        chain = chain.then(async () => {
          try {
            const ack = await this.options.onMessage(message, {
              remoteAddress: socket.remoteAddress,
              remotePort: socket.remotePort,
            });
            if (!socket.destroyed) {
              socket.write(frameMllp(ack));
            }
          } catch (error) {
            const ack = buildTransportNack(error instanceof Error ? error.message : 'Processing failure');
            if (!socket.destroyed) {
              socket.write(frameMllp(ack));
            }
          }
        });
      }
    });
    const cleanup = (): void => {
      if (idle) {
        clearTimeout(idle);
      }
      this.sockets.delete(socket);
    };
    socket.on('close', cleanup);
    socket.on('error', cleanup);
  }
}

function buildTransportNack(reason: string): string {
  const safe = reason.replace(/[|\r\n^~\\&]/g, ' ').slice(0, 180);
  const now = new Date();
  const stamp = now.toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  return [
    `MSH|^~\\&|FHIRBRIDGE|INTEGRATION|UNKNOWN|UNKNOWN|${stamp}||ACK|NACK${stamp}|P|2.5.1`,
    `MSA|AR|UNKNOWN|${safe}`,
    `ERR|||207^${safe}^HL70357|E||||${safe}`,
  ].join('\r');
}
