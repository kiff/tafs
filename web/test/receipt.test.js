// The browser's check of a KIFF receipt, against the same receipt the other apps check: signed the way KIFF signs and
// written by the receipts endpoint's encoder, with a test key. Its chain has what a re-encoding would change: escaped
// <, > and &, a map's sorted keys, and Go's 1e+21.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sha256 } from "../../chrome/src/crypto.js";
import { checkReceipt, jsonValue, keccak256, keysAreUnique, signerAddress, hex, KIFF_SIGNER } from "../src/receipt.js";

const SIGNED = readFileSync(new URL("./receipt-signed.json", import.meta.url), "utf8");
const TEST_SIGNER = "0x2c7536e3605d9c16a7a3d7b1898e529396a65c23";
const B = (s) => new TextEncoder().encode(s);
const Q = (s) => s.replaceAll("'", '"');
const check = (s, expected = TEST_SIGNER) => checkReceipt(B(s), { sha256, expected });

test("keccak matches the standard vectors, either side of a block", () => {
  assert.equal(hex(keccak256(new Uint8Array())), "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470");
  assert.equal(hex(keccak256(B("abc"))), "4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45");
  assert.equal(hex(keccak256(new Uint8Array(135).fill(0x61))), "34367dc248bbd832f4e3e69dfaac2f92638bd0bbd18f2912ba4ef454919cf446");
  assert.equal(hex(keccak256(new Uint8Array(136).fill(0x61))), "a6c4d403279fe3e0af03729caada8374b5ca54d8065329a3ebcaeb4b60aa386e");
  assert.equal(hex(keccak256(new Uint8Array(300).fill(0x61))), "5b7e0e47a96f32a88b4f14ca177982790807c40e1a105742ba0fc1babe1ef826");
});

test("a receipt KIFF signed checks out; production pins KIFF's own signer", async () => {
  assert.deepEqual(await check(SIGNED), { verified: TEST_SIGNER });
  assert.deepEqual(await checkReceipt(B(SIGNED), { sha256 }), { failed: "receipt.check.not_kiff" });
  assert.equal(KIFF_SIGNER, "0x2f297affd7b62ef712a1e3158421ccb4bf2efcbe");
});

test("the chain is hashed as written, not re-encoded", () => {
  const chain = new TextDecoder().decode(jsonValue(B(SIGNED), "causal_chain"));
  assert.ok(chain.startsWith(Q("[{'sequence':1,'kind':'decision'")));
  assert.ok(chain.includes("\\u003c€100\\u003e \\u0026 more"));
  assert.ok(chain.endsWith(Q("'big':1e+21,'tool':{'status':'done'}}}]")));
  assert.equal(jsonValue(B(SIGNED), "missing"), undefined);
});

test("a receipt that repeats a key is refused, at its top and in its attestation", async () => {
  assert.equal(keysAreUnique(B(Q("{'a':1,'b':{'a':2},'c':[{'a':3}]}"))), true);
  assert.equal(keysAreUnique(B(SIGNED)), true);
  const twice = SIGNED.slice(0, -1) + Q(",'causal_chain':[{'sequence':1,'kind':'decision','message':'refund €5'}]}");
  assert.deepEqual(await check(twice), { failed: "receipt.check.unreadable" });
  const signer = SIGNED.replace(Q("'algorithm':'secp256k1+keccak256',"), Q("'algorithm':'secp256k1+keccak256','wallet_address':'0x0',"));
  assert.notEqual(signer, SIGNED);
  assert.deepEqual(await check(signer), { failed: "receipt.check.unreadable" });
});

test("a changed byte in the chain fails", async () => {
  for (const [from, to] of [["'data_hash':'bb'", "'data_hash':'bc'"], ["'amount':15000", "'amount':95000"]]) {
    const changed = SIGNED.replace(Q(from), Q(to));
    assert.notEqual(changed, SIGNED);
    assert.deepEqual(await check(changed), { failed: "receipt.check.signature_mismatch" });
  }
});

test("not signed yet isn't a failure; a malformed or unknown signature is", async () => {
  const pending = SIGNED.replace(/"attestation":\{[^}]*\}/, '"attestation":null');
  assert.notEqual(pending, SIGNED);
  assert.deepEqual(await check(pending), { notSignedYet: true });
  assert.equal(signerAddress(new Uint8Array(32).fill(1), new Uint8Array(65)), undefined);
  assert.equal(signerAddress(new Uint8Array(32).fill(1), new Uint8Array(65).fill(0xff)), undefined);
  assert.deepEqual(await check(SIGNED.replace(/"signature":"[0-9a-f]+"/, '"signature":"00"')), { failed: "receipt.check.malformed_signature" });
  assert.deepEqual(await check("not json"), { failed: "receipt.check.unreadable" });
  assert.deepEqual(await check(SIGNED.replace("secp256k1+keccak256", "ed25519")), { failed: "receipt.check.unknown_signature" });
  const chain = new TextDecoder().decode(jsonValue(B(SIGNED), "causal_chain"));
  const noChain = SIGNED.replace(`"causal_chain":${chain},`, "");
  assert.notEqual(noChain, SIGNED);
  assert.deepEqual(await check(noChain), { failed: "receipt.check.no_steps" });
});

test("a recovery id outside 0–3 is refused; 27 and up is the same signature written the Ethereum way", async () => {
  const withV = (v) => SIGNED.replace(/"signature":"([0-9a-f]{128})01"/, (_, rs) => `"signature":"${rs}${v}"`);
  assert.notEqual(withV("1c"), SIGNED);
  for (const v of ["04", "1a", "1f"]) assert.deepEqual(await check(withV(v)), { failed: "receipt.check.signature_mismatch" });
  assert.deepEqual(await check(withV("1c")), { verified: TEST_SIGNER });
  for (const v of [4, 26, 31]) {
    const raw = new Uint8Array(65).fill(1);
    raw[64] = v;
    assert.equal(signerAddress(new Uint8Array(32).fill(1), raw), undefined);
  }
});
