import { test } from "vitest";
import assert from "node:assert/strict";
import type { IncomingMessage } from "node:http";
import { MAX_FRAME, acceptUpgrade, frameParser } from "../../src/voice/ws.js";

const req = (headers: Record<string, string>, method = "GET") => ({ method, headers }) as unknown as IncomingMessage;
// RFC 6455's own example: the key is "the sample nonce" in base64.
const good = { upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": Buffer.from("the sample nonce").toString("base64") };

test("the upgrade: the RFC's accept; a browser's origin, another version or a bad key is refused", () => {
  assert.deepEqual(acceptUpgrade(req(good)), { accept: "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=" });
  assert.deepEqual(acceptUpgrade(req({ ...good, origin: "https://evil.example" })), { status: 403 });
  assert.deepEqual(acceptUpgrade(req({ ...good, "sec-websocket-version": "8" })), { status: 426 });
  assert.deepEqual(acceptUpgrade(req({ ...good, "sec-websocket-key": "short" })), { status: 400 });
  assert.deepEqual(acceptUpgrade(req(good, "POST")), { status: 405 });
});

function masked(opcode: number, payload: Buffer, fin = true): Buffer {
  const mask = Buffer.from([1, 2, 3, 4]);
  const body = Buffer.from(payload.map((b, i) => b ^ mask[i & 3]!));
  const len = payload.length;
  const head = len < 126 ? Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | len]) : Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | 126, len >> 8, len & 255]);
  return Buffer.concat([head, mask, body]);
}

test("frames split across chunks come out whole and unmasked", () => {
  const got: [number, string][] = [];
  const parse = frameParser((op, p) => got.push([op, p.toString()]), () => assert.fail("no failure"));
  const f = masked(1, Buffer.from('{"type":"stop"}'));
  parse(f.subarray(0, 3));
  parse(Buffer.concat([f.subarray(3), masked(2, Buffer.from("ab"))]));
  assert.deepEqual(got, [[1, '{"type":"stop"}'], [2, "ab"]]);
});

test("an unmasked frame, a fragment or a frame past the cap closes the socket", () => {
  const fails: number[] = [];
  const parser = () => frameParser(() => undefined, (c) => fails.push(c));
  parser()(Buffer.from([0x81, 0x01, 0x61]));
  parser()(masked(1, Buffer.from("a"), false));
  const big = Buffer.alloc(10);
  big[0] = 0x82;
  big[1] = 0x80 | 127;
  big.writeBigUInt64BE(BigInt(MAX_FRAME + 1), 2);
  parser()(big);
  assert.deepEqual(fails, [1002, 1003, 1009]);
});
