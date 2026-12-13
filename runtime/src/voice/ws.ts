import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

/**
 * The app's socket to the relay: a small WebSocket server (RFC 6455), only what a call needs. Whole frames only (no
 * fragments), masked from the app as the RFC requires, at most MAX_FRAME bytes each, text and binary, ping, pong and
 * close. Anything else closes the socket. Nothing here logs a frame's contents.
 */

export const MAX_FRAME = 64 << 10;
const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

export type Frame = { kind: "text"; text: string } | { kind: "binary"; data: Buffer };

export interface Socket {
  sendText(text: string): void;
  sendBinary(data: Buffer): void;
  close(code?: number): void;
  /** A ping: an app's WebSocket answers it on its own, so an app still there is heard within a check. */
  ping(): void;
  readonly closed: boolean;
  /** When anything last came from the app (a frame, a pong), in ms since the epoch: a socket left open with no app behind it goes quiet. */
  readonly heardAt: number;
}

export interface SocketHandlers {
  onFrame(f: Frame): void;
  onClose(code: number): void;
}

/** The upgrade's answer, or the status that refuses it. A browser's origin is refused: apps send none. */
export function acceptUpgrade(req: IncomingMessage): { accept: string } | { status: number } {
  if (req.method !== "GET") return { status: 405 };
  if (String(req.headers.upgrade ?? "").toLowerCase() !== "websocket") return { status: 426 };
  if (req.headers["sec-websocket-version"] !== "13") return { status: 426 };
  if (req.headers.origin !== undefined) return { status: 403 };
  const key = String(req.headers["sec-websocket-key"] ?? "");
  if (!/^[A-Za-z0-9+/]{22}==$/.test(key)) return { status: 400 };
  return { accept: createHash("sha1").update(key + GUID).digest("base64") };
}

function frame(opcode: number, payload: Buffer): Buffer {
  const n = payload.length;
  const head = n < 126 ? Buffer.from([0x80 | opcode, n]) : n < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
  if (n >= 126 && n < 65536) {
    head[0] = 0x80 | opcode;
    head[1] = 126;
    head.writeUInt16BE(n, 2);
  } else if (n >= 65536) {
    head[0] = 0x80 | opcode;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(n), 2);
  }
  return Buffer.concat([head, payload]);
}

/** Frames as they arrive, parsed from a stream of bytes. Returns the parser; it calls back for each whole frame. */
export function frameParser(on: (opcode: number, payload: Buffer) => void, fail: (code: number) => void) {
  let buf: Buffer = Buffer.alloc(0);
  return (chunk: Buffer) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    for (;;) {
      if (buf.length < 2) return;
      const b0 = buf[0]!, b1 = buf[1]!;
      const fin = (b0 & 0x80) !== 0, opcode = b0 & 0x0f, masked = (b1 & 0x80) !== 0;
      if ((b0 & 0x70) !== 0) return fail(1002); // no extensions
      if (!fin || opcode === 0) return fail(1003); // whole frames only
      if (!masked) return fail(1002); // the RFC: a client masks every frame
      let len = b1 & 0x7f;
      let at = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        at = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        const big = buf.readBigUInt64BE(2);
        if (big > BigInt(MAX_FRAME)) return fail(1009);
        len = Number(big);
        at = 10;
      }
      if (len > MAX_FRAME) return fail(1009);
      if (buf.length < at + 4 + len) return;
      const mask = buf.subarray(at, at + 4);
      const payload = Buffer.from(buf.subarray(at + 4, at + 4 + len));
      for (let i = 0; i < payload.length; i++) payload[i]! ^= mask[i & 3]!;
      buf = buf.subarray(at + 4 + len);
      on(opcode, payload);
    }
  };
}

/** The socket on an accepted upgrade. */
export function openSocket(stream: Duplex, accept: string, h: SocketHandlers): Socket {
  let closed = false;
  let heardAt = Date.now();
  stream.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const write = (b: Buffer) => {
    if (!closed && stream.writable) stream.write(b);
  };
  const end = (code: number) => {
    if (closed) return;
    const p = Buffer.alloc(2);
    p.writeUInt16BE(code, 0);
    write(frame(0x8, p));
    closed = true;
    stream.end();
    h.onClose(code);
  };
  const parse = frameParser((opcode, payload) => {
    if (closed) return;
    switch (opcode) {
      case 0x1: {
        const text = payload.toString("utf8");
        if (Buffer.byteLength(text) !== payload.length || text.includes("�")) return end(1007);
        return h.onFrame({ kind: "text", text });
      }
      case 0x2:
        return h.onFrame({ kind: "binary", data: payload });
      case 0x8:
        return end(payload.length >= 2 ? payload.readUInt16BE(0) : 1000);
      case 0x9:
        return write(frame(0xa, payload.subarray(0, 125)));
      case 0xa:
        return;
      default:
        return end(1003);
    }
  }, end);
  stream.on("data", (c: Buffer) => {
    heardAt = Date.now();
    parse(c);
  });
  stream.on("error", () => {
    if (!closed) {
      closed = true;
      h.onClose(1006);
    }
  });
  stream.on("close", () => {
    if (!closed) {
      closed = true;
      h.onClose(1006);
    }
  });
  return {
    sendText: (text) => write(frame(0x1, Buffer.from(text, "utf8"))),
    sendBinary: (data) => write(frame(0x2, data)),
    close: (code = 1000) => end(code),
    ping: () => write(frame(0x9, Buffer.alloc(0))),
    get closed() {
      return closed;
    },
    get heardAt() {
      return heardAt;
    },
  };
}
