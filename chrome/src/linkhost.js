// How a host shows on the side panel's step line, the same as every app shows a link's host (vectors/link-hosts.json):
// read as the browser reads it (URL: UTS 46, nontransitional, folded, punycode serialized). An ASCII host shows as it is. A
// host whose every label is in one script of SCRIPTS shows as its letters, with its punycode in brackets beside. A host with
// any label that mixes scripts, or holds a character in no script and not NEUTRAL, shows as punycode alone.

/** The scripts a label is read by (vectors/link-hosts.json `scripts`): inclusive code point ranges. */
export const SCRIPTS = {
  Latin: [[0x41, 0x5a], [0x61, 0x7a], [0xc0, 0x24f], [0x1e00, 0x1eff]],
  Greek: [[0x370, 0x3ff], [0x1f00, 0x1fff]],
  Cyrillic: [[0x400, 0x52f]],
  Armenian: [[0x530, 0x58f]],
  Hebrew: [[0x590, 0x5ff]],
  Arabic: [[0x600, 0x6ff], [0x750, 0x77f]],
  Devanagari: [[0x900, 0x97f]],
  Bengali: [[0x980, 0x9ff]],
  Thai: [[0xe00, 0xe7f]],
  Georgian: [[0x10a0, 0x10ff]],
  "Han, kana and Hangul": [[0x3040, 0x30ff], [0x3400, 0x4dbf], [0x4e00, 0x9fff], [0xac00, 0xd7af]],
};

/** ASCII that isn't a letter (digits, the hyphen): it goes with any script (vectors/link-hosts.json `neutral`). */
export const NEUTRAL = [[0x0, 0x40], [0x5b, 0x60], [0x7b, 0x7f]];

const within = (c, ranges) => ranges.some(([a, b]) => c >= a && c <= b);

/** The one script every character of `label` is in, neutral ones aside; null when it mixes, or holds one in no script. */
function scriptOf(label) {
  let found = "";
  for (const ch of label) {
    const c = ch.codePointAt(0);
    if (within(c, NEUTRAL)) continue;
    const name = Object.keys(SCRIPTS).find((s) => within(c, SCRIPTS[s]));
    if (!name || (found && found !== name)) return null;
    found = name;
  }
  return found || "neutral";
}

// RFC 3492's parameters.
const BASE = 36, TMIN = 1, TMAX = 26, SKEW = 38, DAMP = 700, INITIAL_BIAS = 72, INITIAL_N = 128;

function adapt(delta, points, first) {
  delta = first ? Math.floor(delta / DAMP) : delta >> 1;
  delta += Math.floor(delta / points);
  let k = 0;
  while (delta > ((BASE - TMIN) * TMAX) >> 1) {
    delta = Math.floor(delta / (BASE - TMIN));
    k += BASE;
  }
  return k + Math.floor(((BASE - TMIN + 1) * delta) / (delta + SKEW));
}

/** A label's letters: an `xn--` label decoded (RFC 3492), any other as it is; null when it isn't valid punycode. */
export function decodeLabel(label) {
  if (!label.startsWith("xn--")) return label;
  const input = label.slice(4);
  if (!input || /[^\x00-\x7f]/.test(input)) return null;
  const dash = input.lastIndexOf("-");
  const out = dash > 0 ? [...input.slice(0, dash)].map((c) => c.codePointAt(0)) : [];
  let n = INITIAL_N, i = 0, bias = INITIAL_BIAS;
  for (let pos = dash > 0 ? dash + 1 : 0; pos < input.length; ) {
    const old = i;
    for (let w = 1, k = BASE; ; k += BASE) {
      if (pos >= input.length) return null;
      const c = input.charCodeAt(pos++);
      const digit = c >= 0x30 && c <= 0x39 ? c - 22 : c >= 0x41 && c <= 0x5a ? c - 0x41 : c >= 0x61 && c <= 0x7a ? c - 0x61 : BASE;
      if (digit >= BASE) return null;
      i += digit * w;
      if (i > 0x7fffffff) return null;
      const t = k <= bias ? TMIN : k >= bias + TMAX ? TMAX : k - bias;
      if (digit < t) break;
      w *= BASE - t;
      if (w > 0x7fffffff) return null;
    }
    bias = adapt(i - old, out.length + 1, old === 0);
    n += Math.floor(i / (out.length + 1));
    if (n > 0x10ffff) return null;
    i %= out.length + 1;
    out.splice(i++, 0, n);
  }
  return String.fromCodePoint(...out);
}

/**
 * A step's site as the line shows it: `مثال.example (xn--mgbh0fb.example)`, `shop.example`, or `xn--pypal-4ve.com`; "" when
 * its address can't be read, so a line never throws.
 */
export function hostShown(url) {
  let host;
  try {
    host = url ? new URL(url).hostname : "";
  } catch {
    return "";
  }
  if (!host || !host.split(".").some((l) => l.startsWith("xn--"))) return host;
  const labels = host.split(".");
  const letters = labels.map(decodeLabel);
  // An xn-- label must decode to at least one character past ASCII: one that decodes to ASCII alone (xn--paypal-, read as
  // "paypal") would show letters the host doesn't have, so the host shows as punycode alone.
  const ascii = (l, i) => labels[i].startsWith("xn--") && ![...l].some((c) => c.codePointAt(0) > 0x7f);
  if (letters.some((l, i) => l === null || scriptOf(l) === null || ascii(l, i))) return host;
  return `${letters.join(".")} (${host})`;
}
