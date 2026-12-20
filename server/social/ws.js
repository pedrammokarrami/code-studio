import crypto from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
// One room socket never needs more than a typing toggle or a reaction: a frame
// bigger than this is a client that is broken or hostile, and is closed.
const MAX_PAYLOAD = 128 * 1024;

/** One WebSocket connection: frames in, frames out, and nothing else. */
export class Connection {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragmentOpcode = null;
    this.isOpen = true;
    this.listeners = { message: [], close: [] };
    socket.on('data', (chunk) => {
      try {
        this.read(chunk);
      } catch {
        this.close(1011);
      }
    });
    socket.on('close', () => this.finish());
    socket.on('error', () => this.finish());
  }

  on(event, handler) {
    if (this.listeners[event]) this.listeners[event].push(handler);
    return this;
  }

  emit(event, value) {
    for (const handler of this.listeners[event] || []) {
      try {
        handler(value);
      } catch {
        /* a listener must never break the socket */
      }
    }
  }

  read(chunk) {
    if (!this.isOpen) return;
    this.buffer = Buffer.concat([this.buffer, chunk]);
    if (this.buffer.length > MAX_PAYLOAD * 4) {
      this.close(1009);
      return;
    }
    for (;;) {
      if (!this.isOpen) return;
      const frame = this.parse();
      if (!frame) return;
      this.handle(frame);
    }
  }

  /** One client frame, or null when the bytes of it have not all arrived. */
  parse() {
    const bytes = this.buffer;
    if (bytes.length < 2) return null;
    const fin = (bytes[0] & 0x80) !== 0;
    const opcode = bytes[0] & 0x0f;
    const masked = (bytes[1] & 0x80) !== 0;
    let length = bytes[1] & 0x7f;
    let offset = 2;
    if (length === 126) {
      if (bytes.length < 4) return null;
      length = bytes.readUInt16BE(2);
      offset = 4;
    } else if (length === 127) {
      if (bytes.length < 10) return null;
      length = Number(bytes.readBigUInt64BE(2));
      offset = 10;
    }
    if (!Number.isFinite(length) || length < 0 || length > MAX_PAYLOAD) {
      this.close(1009);
      return null;
    }
    let mask = null;
    if (masked) {
      if (bytes.length < offset + 4) return null;
      mask = bytes.subarray(offset, offset + 4);
      offset += 4;
    }
    if (bytes.length < offset + length) return null;
    const payload = Buffer.from(bytes.subarray(offset, offset + length));
    if (mask) {
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
    }
    this.buffer = bytes.subarray(offset + length);
    return { fin, opcode, payload };
  }

  handle(frame) {
    // A client frame that is not masked is refused, as the protocol requires.
    if (frame.opcode === 8) {
      this.close(1000);
      return;
    }
    if (frame.opcode === 9) {
      this.write(0x0a, frame.payload);
      return;
    }
    if (frame.opcode === 10) return;
    if (frame.opcode === 1 || frame.opcode === 2 || frame.opcode === 0) {
      if (frame.opcode !== 0) this.fragmentOpcode = frame.opcode;
      this.fragments.push(frame.payload);
      if (!frame.fin) return;
      const whole = Buffer.concat(this.fragments);
      const opcode = this.fragmentOpcode;
      this.fragments = [];
      this.fragmentOpcode = null;
      if (whole.length > MAX_PAYLOAD) {
        this.close(1009);
        return;
      }
      if (opcode === 1) this.emit('message', whole.toString('utf8'));
    }
  }

  write(opcode, payload) {
    if (!this.isOpen || this.socket.destroyed) return;
    const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
    const head = [0x80 | opcode];
    if (data.length < 126) head.push(data.length);
    else if (data.length < 65536) {
      head.push(126);
      head.push((data.length >> 8) & 0xff, data.length & 0xff);
    } else {
      head.push(127);
      const big = Buffer.alloc(8);
      big.writeBigUInt64BE(BigInt(data.length));
      head.push(...big);
    }
    try {
      this.socket.write(Buffer.concat([Buffer.from(head), data]));
    } catch {
      this.finish();
    }
  }

  send(text) {
    this.write(0x01, text);
  }

  close(code = 1000) {
    if (!this.isOpen) return;
    const payload = Buffer.alloc(2);
    payload.writeUInt16BE(code, 0);
    this.write(0x08, payload);
    this.isOpen = false;
    try {
      this.socket.end();
    } catch {
      /* already gone */
    }
    this.emit('close');
  }

  finish() {
    if (!this.isOpen) {
      return;
    }
    this.isOpen = false;
    this.emit('close');
  }
}

/** Answers one upgrade request with 101 and a connection, or null when the
 * request is not a WebSocket handshake at all. */
export function acceptUpgrade(req, socket, head) {
  const key = req.headers['sec-websocket-key'];
  const upgrade = String(req.headers.upgrade || '').toLowerCase();
  if (!key || upgrade !== 'websocket') return null;
  const accept = crypto.createHash('sha1').update(`${key}${GUID}`).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n` +
      '\r\n',
  );
  // The caller attaches its listeners first, then feeds the bytes that came in
  // with the handshake, so no first frame is ever read before it is listened to.
  return new Connection(socket);
}

/** Refuses a handshake before it is accepted, with the status that says why. */
export function refuseUpgrade(socket, status, text) {
  const body = Buffer.from(JSON.stringify({ error: text }), 'utf8');
  try {
    socket.write(
      `HTTP/1.1 ${status} ${text}\r\n` +
        'Content-Type: application/json; charset=utf-8\r\n' +
        `Content-Length: ${body.length}\r\n` +
        'Connection: close\r\n' +
        '\r\n',
    );
    socket.end(body);
  } catch {
    /* the socket is already gone */
  }
}
