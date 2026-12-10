/**
 * The marks of what a sealed fill typed, made by the worker for the whole run (docs/chrome.md, "What the extension does with
 * one"): a random key of the run's own, a keyed SHA-256 digest of each value, and a keyed rolling hash of it by length, never the
 * value. They go to each document of the run's tabs with the page script (`page.js` `keepMarks`), so a field or a line of text
 * that shows a filled value reads as sealed on every page of the run, the next one included. Kept in the worker's memory with the
 * run: they end with it, or when the worker starts again.
 */

/** Under this many characters a value isn't looked for in text, only in fields (it would hide ordinary words). */
export const SEALED_MIN = 3;
/** A prime under 2^26: a hash times the base stays exact in a double. The page script uses the same. */
export const ROLL_P = 67108859;

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** New marks for a run: its own key and base, nothing marked yet. */
export function newMarks(random = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  const r = random(4);
  const base = 256 + ((((r[0] << 24) | (r[1] << 16) | (r[2] << 8) | r[3]) >>> 0) % (ROLL_P - 512));
  return { key: hex(random(32)), base, digests: [], rolls: [] };
}

/** The rolling hash the page script slides over text: over UTF-16 code units, mod ROLL_P. */
export function rollOf(text, base) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * base + text.charCodeAt(i)) % ROLL_P;
  return h;
}

/** The keyed digest of [value]: SHA-256 over the key's bytes, then the value's UTF-8, as hex. */
export async function digestOf(keyHex, value) {
  const key = Uint8Array.from(keyHex.match(/../g), (h) => parseInt(h, 16));
  const v = new TextEncoder().encode(String(value));
  const all = new Uint8Array(key.length + v.length);
  all.set(key);
  all.set(v, key.length);
  const out = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", all)));
  v.fill(0);
  all.fill(0);
  key.fill(0);
  return out;
}

/**
 * Adds [value]'s marks to [marks]: as typed, and as a page shows it in text, its runs of white space folded to one space (the
 * browser's own rendering does that), trimmed too.
 */
export async function addMarks(marks, value) {
  const s = String(value);
  const folded = s.replace(/\s+/g, " ");
  for (const v of new Set([s, folded, folded.trim()])) {
    const d = await digestOf(marks.key, v);
    if (!marks.digests.includes(d)) marks.digests.push(d);
    if (v.length < SEALED_MIN) continue;
    const roll = [v.length, rollOf(v, marks.base)];
    if (!marks.rolls.some(([n, h]) => n === roll[0] && h === roll[1])) marks.rolls.push(roll);
  }
  return marks;
}
