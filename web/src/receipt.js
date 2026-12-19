// A line's KIFF receipt, checked in the browser as the Mac's `ReceiptCheck` (docs/web.md, "The Record"): the signed
// digest is keccak256(ascii(sha256hex(causal_chain))), and the signer recovered from the 65-byte secp256k1 signature
// must be the receipt's `wallet_address` and KIFF's own. The chain's bytes are taken from the answer as KIFF wrote
// them, never re-encoded. Checking signs nothing: it only reads.

/** KIFF's receipt signer in production: the same address as the iPad's, the Mac's, Windows' and Linux's. */
export const KIFF_SIGNER = "0x2f297affd7b62ef712a1e3158421ccb4bf2efcbe";
export const ALGORITHM = "secp256k1+keccak256";

// ---- The receipt's own bytes, as the Mac's `ReceiptJSON` reads them.

const SPACE = new Set([0x20, 0x09, 0x0a, 0x0d]);
const skip = (b, i) => { while (i < b.length && SPACE.has(b[i])) i++; return i; };
function endOfString(b, start) {
  for (let i = start + 1; i < b.length; i++) {
    if (b[i] === 0x5c) { i++; continue; }
    if (b[i] === 0x22) return i + 1;
  }
  return undefined;
}
function endOfValue(b, start) {
  if (start >= b.length) return undefined;
  if (b[start] === 0x22) return endOfString(b, start);
  if (b[start] === 0x7b || b[start] === 0x5b) {
    let depth = 0;
    for (let i = start; i < b.length; i++) {
      if (b[i] === 0x22) { const end = endOfString(b, i); if (end === undefined) return undefined; i = end - 1; continue; }
      if (b[i] === 0x7b || b[i] === 0x5b) depth++;
      else if (b[i] === 0x7d || b[i] === 0x5d) { depth--; if (depth === 0) return i + 1; }
    }
    return undefined;
  }
  let i = start;
  while (i < b.length && ![0x2c, 0x7d, 0x5d].includes(b[i]) && !SPACE.has(b[i])) i++;
  return i > start ? i : undefined;
}
const keyName = (b, from, to) => { try { const v = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(b.subarray(from, to))); return typeof v === "string" ? v : undefined; } catch { return undefined; } };

/** An object's own members in the order written, each its key and its value's bytes; undefined when it doesn't read to its end. */
function members(b) {
  let i = skip(b, 0);
  if (b[i] !== 0x7b) return undefined;
  i = skip(b, i + 1);
  const out = [];
  if (b[i] === 0x7d) return out;
  for (;;) {
    if (b[i] !== 0x22) return undefined;
    const keyEnd = endOfString(b, i);
    const name = keyEnd === undefined ? undefined : keyName(b, i, keyEnd);
    if (name === undefined) return undefined;
    i = skip(b, keyEnd);
    if (b[i] !== 0x3a) return undefined;
    i = skip(b, i + 1);
    const valueEnd = endOfValue(b, i);
    if (valueEnd === undefined) return undefined;
    out.push({ name, value: b.subarray(i, valueEnd) });
    i = skip(b, valueEnd);
    if (b[i] === 0x7d) return out;
    if (b[i] !== 0x2c) return undefined;
    i = skip(b, i + 1);
  }
}

/** A top-level value's own bytes in a JSON object; undefined when it isn't there or the object doesn't read. */
export const jsonValue = (bytes, key) => members(bytes)?.find((m) => m.name === key)?.value;

/** No key of the object written twice. An object that can't be read isn't unique. */
export function keysAreUnique(bytes) {
  const m = members(bytes);
  return Boolean(m) && new Set(m.map((x) => x.name)).size === m.length;
}

// ---- Keccak-256, as Ethereum and KIFF use it (the original padding, not SHA3-256's).

const RC = [0x1n, 0x8082n, 0x800000000000808an, 0x8000000080008000n, 0x808bn, 0x80000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x8an, 0x88n, 0x80008009n, 0x8000000an, 0x8000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x800an, 0x800000008000000an, 0x8000000080008081n, 0x8000000000008080n, 0x80000001n, 0x8000000080008008n];
const ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
const MASK = (1n << 64n) - 1n;
const rotl = (x, n) => (n === 0 ? x : ((x << BigInt(n)) | (x >> BigInt(64 - n))) & MASK);
function keccakF(a) {
  const c = new Array(5), b = new Array(25);
  for (let round = 0; round < 24; round++) {
    for (let x = 0; x < 5; x++) c[x] = a[x] ^ a[x + 5] ^ a[x + 10] ^ a[x + 15] ^ a[x + 20];
    for (let x = 0; x < 5; x++) {
      const d = c[(x + 4) % 5] ^ rotl(c[(x + 1) % 5], 1);
      for (let y = 0; y < 25; y += 5) a[x + y] ^= d;
    }
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) b[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(a[x + 5 * y], ROT[x + 5 * y]);
    for (let y = 0; y < 25; y += 5) for (let x = 0; x < 5; x++) a[x + y] = b[x + y] ^ (~b[(x + 1) % 5 + y] & MASK & b[(x + 2) % 5 + y]);
    a[0] ^= RC[round];
  }
}
export function keccak256(data) {
  const rate = 136;
  const padded = new Uint8Array(Math.floor(data.length / rate) * rate + rate);
  padded.set(data);
  padded[data.length] ^= 0x01;
  padded[padded.length - 1] ^= 0x80;
  const a = new Array(25).fill(0n);
  for (let off = 0; off < padded.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) {
      let lane = 0n;
      for (let k = 7; k >= 0; k--) lane = (lane << 8n) | BigInt(padded[off + i * 8 + k]);
      a[i] ^= lane;
    }
    keccakF(a);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 4; i++) for (let k = 0; k < 8; k++) out[i * 8 + k] = Number((a[i] >> BigInt(8 * k)) & 0xffn);
  return out;
}

// ---- secp256k1 public-key recovery, as libsecp256k1's: r ‖ s and a recovery id 0–3 give the key's X ‖ Y.

const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const G = [0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n, 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n];
const mod = (a, m) => { const r = a % m; return r < 0n ? r + m : r; };
function inverse(a, m) {
  let [r0, r1, t0, t1] = [mod(a, m), m, 1n, 0n];
  while (r1 !== 0n) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [t0, t1] = [t1, t0 - q * t1]; }
  return r0 === 1n ? mod(t0, m) : undefined;
}
function power(b, e, m) { let r = 1n; b = mod(b, m); while (e > 0n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m; e >>= 1n; } return r; }
// Points are [x, y], or null for the point at infinity.
function add(p1, p2) {
  if (!p1) return p2;
  if (!p2) return p1;
  if (p1[0] === p2[0]) {
    if (mod(p1[1] + p2[1], P) === 0n) return null;
    const l = mod(3n * p1[0] * p1[0] * inverse(2n * p1[1], P), P);
    const x = mod(l * l - 2n * p1[0], P);
    return [x, mod(l * (p1[0] - x) - p1[1], P)];
  }
  const l = mod((p2[1] - p1[1]) * inverse(p2[0] - p1[0], P), P);
  const x = mod(l * l - p1[0] - p2[0], P);
  return [x, mod(l * (p1[0] - x) - p1[1], P)];
}
function times(k, pt) { let r = null; for (let q = pt; k > 0n; k >>= 1n, q = add(q, q)) if (k & 1n) r = add(r, q); return r; }
const big = (bytes) => bytes.reduce((n, x) => (n << 8n) | BigInt(x), 0n);
const bytes32 = (n) => Uint8Array.from({ length: 32 }, (_, i) => Number((n >> BigInt(8 * (31 - i))) & 0xffn));

/** The key's X ‖ Y (64 bytes) that signed `digest` (32 bytes), from r ‖ s (64 bytes) and the recovery id 0–3; undefined when none. */
export function recoverKey(digest, compact, id) {
  if (digest.length !== 32 || compact.length !== 64 || !(id >= 0 && id <= 3)) return undefined;
  const r = big(compact.subarray(0, 32)), s = big(compact.subarray(32));
  // r or s at or above the group's order, or zero, isn't read. A high s is taken, as libsecp256k1 takes it.
  if (r === 0n || s === 0n || r >= N || s >= N) return undefined;
  const x = r + (id >> 1 ? N : 0n);
  if (x >= P) return undefined;
  let y = power(mod(x * x * x + 7n, P), (P + 1n) / 4n, P);
  if (mod(y * y - (x * x * x + 7n), P) !== 0n) return undefined;
  if ((y & 1n) !== BigInt(id & 1)) y = P - y;
  const rInv = inverse(r, N), e = mod(big(digest), N);
  const q = add(times(mod(-e * rInv, N), G), times(mod(s * rInv, N), [x, y]));
  if (!q) return undefined;
  const out = new Uint8Array(64);
  out.set(bytes32(q[0]));
  out.set(bytes32(q[1]), 32);
  return out;
}

export const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
export function unhex(s) {
  if (typeof s !== "string") return undefined;
  const t = s.startsWith("0x") ? s.slice(2) : s;
  if (t.length % 2 || !/^[0-9a-fA-F]*$/.test(t)) return undefined;
  return Uint8Array.from({ length: t.length / 2 }, (_, i) => parseInt(t.slice(2 * i, 2 * i + 2), 16));
}

/**
 * The address that signed a receipt: "0x" and the last 20 bytes of keccak256 of the recovered key, or undefined. v is
 * 0–3 or 27–30, as the iPad reads it; any other v is refused before anything is recovered.
 */
export function signerAddress(digest, signature) {
  if (digest.length !== 32 || signature.length !== 65) return undefined;
  let v = signature[64];
  if (v >= 27) v -= 27;
  if (v > 3) return undefined;
  const key = recoverKey(digest, signature.subarray(0, 64), v);
  return key ? "0x" + hex(keccak256(key).subarray(12)) : undefined;
}

/**
 * The receipt in `raw` (its bytes as KIFF answered), checked against `expected`: `{verified: signer}`, `{notSignedYet:
 * true}` or `{failed: <key>}` in the shared words. `sha256` is the browser's (async).
 */
export async function checkReceipt(raw, { sha256, expected = KIFF_SIGNER }) {
  let receipt;
  try { receipt = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)); } catch { return { failed: "receipt.check.unreadable" }; }
  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) return { failed: "receipt.check.unreadable" };
  // A key written twice could be read as one copy here and the other elsewhere: KIFF's encoder never repeats one.
  const att = jsonValue(raw, "attestation");
  const attUnique = !att || skip(att, 0) >= att.length || att[skip(att, 0)] !== 0x7b || keysAreUnique(att);
  if (!keysAreUnique(raw) || !attUnique) return { failed: "receipt.check.unreadable" };
  const a = receipt.attestation;
  if (!a || typeof a !== "object" || Array.isArray(a)) return { notSignedYet: true };
  if (a.algorithm !== ALGORITHM) return { failed: "receipt.check.unknown_signature" };
  const chain = jsonValue(raw, "causal_chain");
  if (!chain) return { failed: "receipt.check.no_steps" };
  const signature = unhex(a.signature);
  if (!signature || signature.length !== 65) return { failed: "receipt.check.malformed_signature" };
  const declared = (typeof a.wallet_address === "string" ? a.wallet_address : "").toLowerCase();
  const digest = keccak256(new TextEncoder().encode(hex(await sha256(chain))));
  const recovered = signerAddress(digest, signature);
  if (!recovered || recovered !== declared) return { failed: "receipt.check.signature_mismatch" };
  if (recovered !== expected.toLowerCase()) return { failed: "receipt.check.not_kiff" };
  return { verified: recovered };
}

const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
/** RFC 3339, with or without fractional seconds, as Go writes times; undefined otherwise. */
export function receiptDate(s) {
  if (typeof s !== "string" || !RFC3339.test(s)) return undefined;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

const isObject = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const wholeNumber = (n) => (Number.isInteger(n) ? n : undefined);

/**
 * KIFF's own words for a receipt's steps, sent beside it and outside its signature (`step_words`: `[{sequence, code,
 * words}]`, in the reader's language), as the Mac's `ReceiptStepWords`: only a whole-number sequence with words that
 * aren't blank counts.
 */
export function stepWords(receipt) {
  const out = new Map();
  for (const e of Array.isArray(receipt?.step_words) ? receipt.step_words : []) {
    const n = wholeNumber(e?.sequence);
    const text = typeof e?.words === "string" ? e.words.trim() : "";
    if (n !== undefined && text) out.set(n, text);
  }
  return out;
}

/**
 * A receipt's signed steps and its facts, as the sheet shows them (the Mac's `ReceiptSteps`): `{steps, issuedAt,
 * signature}`, each step `{words, message, at, hash, kind, amount, answer, onHash}`. The steps are the chain as KIFF
 * wrote it; none when it can't be read.
 */
export function receiptSteps(raw) {
  let receipt;
  try { receipt = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)); } catch { receipt = undefined; }
  const issuedAt = receiptDate(receipt?.issued_at);
  const signature = isObject(receipt?.attestation) && typeof receipt.attestation.signature === "string" ? receipt.attestation.signature : undefined;
  let list;
  try { const chain = raw && jsonValue(raw, "causal_chain"); list = chain && JSON.parse(new TextDecoder().decode(chain)); } catch { list = undefined; }
  if (!Array.isArray(list) || !list.every(isObject)) return { steps: [], issuedAt, signature };
  const words = stepWords(receipt);
  const steps = list.map((s) => {
    const kind = typeof s.kind === "string" ? s.kind : "";
    const message = typeof s.message === "string" && s.message ? s.message : kind.replaceAll("_", " ");
    const hash = typeof s.data_hash === "string" ? s.data_hash : "";
    const data = isObject(s.data) ? s.data : undefined;
    const a = isObject(data?.amount) && typeof data.amount.value === "string" ? data.amount : undefined;
    const n = wholeNumber(s.sequence);
    return {
      words: (n !== undefined && words.get(n)) || message, message, at: receiptDate(s.occurred_at),
      hash: hash.length > 8 ? `${hash.slice(0, 4)}…${hash.slice(-4)}` : hash, kind,
      amount: a && { value: a.value, unit: typeof a.unit === "string" ? a.unit : undefined },
      answer: typeof data?.answer === "string" ? data.answer : undefined,
      onHash: typeof data?.on_hash === "string" ? data.on_hash : undefined,
    };
  });
  return { steps, issuedAt, signature };
}

/** A plain decimal ("150", "-3.50"), as a sign, digits and scale-free digits, never a prefix of something else. */
function decimal(s) {
  const m = /^(-?)([0-9]+)(?:\.([0-9]+))?$/.exec(s);
  if (!m) return undefined;
  const whole = m[2].replace(/^0+(?=.)/, "");
  const frac = (m[3] ?? "").replace(/0+$/, "");
  const zero = /^0*$/.test(whole) && !frac;
  return `${zero ? "" : m[1]}${whole}.${frac}`;
}

/** The same amount: the same number whatever its trailing zeros, in the same unit whatever its case (the Mac's `same`). */
export function sameAmount(a, b) {
  if ((a.unit ?? "").toUpperCase() !== (b.unit ?? "").toUpperCase()) return false;
  const x = decimal(a.value), y = decimal(b.value);
  return x === undefined || y === undefined ? a.value === b.value : x === y;
}

/**
 * The first way the line isn't what KIFF signed, in the iPad's order (its payment, then its amount, then its answer), as
 * the shared key the sheet says it in; undefined when it matches. `isOn(value, hash)` is async (SHA-256).
 */
export async function mismatchKey({ steps }, { onValue, amount, answer }, isOn) {
  const onHash = steps.find((s) => s.onHash)?.onHash;
  if (onValue !== undefined && onHash && !(await isOn(onValue, onHash))) return "receipt.check.payment_mismatch";
  const signedAmount = steps.find((s) => s.amount)?.amount;
  if (amount && signedAmount && !sameAmount(amount, signedAmount)) return "receipt.check.amount_mismatch";
  const settled = steps.find((s) => s.kind === "hold_settled")?.answer;
  if (answer && settled !== undefined && (answer === "refused") !== (settled === "reject")) return "receipt.check.answer_mismatch";
  return undefined;
}

/** "What happened" is drawn only once the receipt checked out as KIFF's and matches the line. */
export const showsWhatHappened = (check, mismatch) => Boolean(check?.verified) && !mismatch;
