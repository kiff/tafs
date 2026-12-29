/**
 * Secrets in the text of a page Coach or a taf reads (docs/chat.md, "Coach reads the page you're on"): tafs cloud's own mask,
 * beside the Chrome extension's (`chrome/src/mask.js`, `maskSecrets`) and planque's (`internal/browser`, `MaskSecrets`). The
 * extension already masks them before it sends a page; this keeps the promise at the server too, whatever build sends one.
 * `vectors/text-secret-mask.json` is the rule and its words, and holds the three to the same answers; an address in the text
 * is masked by `vectors/url-mask.json`'s rule (`maskURL`, the extension's and planque's `MaskURL`), a key in its path too.
 *
 * Every rule reads the text folded one character for one (`view`), and what's masked is the text's own stretch.
 */
import words from "../../../vectors/text-secret-mask.json" with { type: "json" };

/** The vector's word tables, each by language. */
const vector = words as unknown as {
  credential_words: Record<string, string[]>;
  joined_languages: string[];
  password_words: Record<string, string[]>;
  password_is: Record<string, string[]>;
  pin_words: Record<string, string[]>;
  pin_is: Record<string, string[]>;
};

/** What a secret is replaced by, as the extension masks one. */
export const SECRET_MASK = "[masked]";

const fold = (s: string) => s.toLowerCase().replace(/ς/g, "σ").replace(/[\p{Cf}\p{M}]/gu, "");

const credentialWords = Object.entries(vector.credential_words).flatMap(([lang, ws]) =>
  ws.map((w) => ({ word: fold(w), joined: vector.joined_languages.includes(lang) })),
);

/** A credential word is in s, folded: anywhere for a joined language's word, else after a non-letter. */
function credentialWordIn(s: string): boolean {
  const f = fold(s);
  return credentialWords.some(({ word, joined }) => {
    for (let at = f.indexOf(word); at >= 0; at = f.indexOf(word, at + 1)) {
      if (joined || at === 0 || !/\p{L}/u.test([...f.slice(0, at)].pop() ?? "")) return true;
    }
    return false;
  });
}

/** The text lower-cased one character for one: a character whose lower case is longer (İ) is kept as it is, unless
 *  dropping its marks makes it one again (İ as i). */
function lowered(v: string): string {
  let out = "";
  for (const c of v) {
    const l = fold(c);
    out += l.length === c.length ? l : c;
  }
  return out;
}

// A password stated in prose ("Your temporary password is Xy7kq2Lm", "Mot de passe : Xy7kq2Lm", "パスワードは Xy7kq2Lm
// です", "Your password has been reset to Xy7kq2Lm", "Password" or "is:" and the value alone on a later line), and a PIN
// ("Your PIN is 4821"). Each word is read with the "is" words of every language that lists it (for a PIN word, its
// language's PIN "is" words too), longest first.
function statedEntries(table: Record<string, string[]>, pinIs: Record<string, string[]> | null) {
  return [...new Set(Object.values(table).flat().map(fold))].map((word) => {
    const langs = Object.entries(table).filter(([, ws]) => ws.some((w) => fold(w) === word)).map(([l]) => l);
    const is = [...new Set(langs.flatMap((l) => [...vector.password_is[l]!, ...(pinIs ? pinIs[l]! : [])].map(fold)))];
    return { word, joined: langs.some((l) => vector.joined_languages.includes(l)), is: is.sort((a, b) => b.length - a.length), pin: !!pinIs };
  });
}
const passwordWords = [...statedEntries(vector.password_words, null), ...statedEntries(vector.pin_words, vector.pin_is)];
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SP = "[ \\t]";
const COLON = "[:\uff1a\u17d6\u055d]";
const PUNCT = "[:\uff1a\u17d6\u055d=\\-\u2013\u2014]";
const LINE_PUNCT = "[:\uff1a\u17d6\u055d\\-\u2013\u2014]";
/** k words of letters, each after one or more spaces. */
const extra = (k: number) => (k ? `(?:${SP}+\\p{L}+){${k}}` : "");
/** The joiners after a password word, in the order they're tried; `line` asks for the value alone on its line. Each
 *  punctuation or "is" joiner is tried with its value on the same line, then alone on a later one. */
function joiners(joined: boolean, is: string[]): { re: RegExp; line: boolean }[] {
  const I = is.map(esc).join("|");
  const after = `${SP}*(?:${COLON}${SP}*)?`;
  const ahead = joined ? "" : `(?=[ \\t\\r\\n\u2028\u2029]|${COLON})`;
  // A line break is LF, CR, U+2028 or U+2029, each one; CR LF reads as a break and a blank line.
  const BR = "[\\r\\n\u2028\u2029]";
  const NL = `${BR}(?:${SP}*${BR})*${SP}*`;
  const ks = [0, 1, 2, 3];
  const both = (src: string): [string, boolean][] => [[src, false], [src + NL, true]];
  const list: [string, boolean][] = [
    ...ks.flatMap((k) => both(`${extra(k)}${SP}*${PUNCT}${SP}*`)),
    ...(I ? ks.flatMap((k) => both(`${extra(k)}${k || !joined ? `${SP}+` : `${SP}*`}(?:${I})${ahead}${after}`)) : []),
    [joined ? `${SP}*` : `${SP}+`, false],
    [`${SP}*(?:${LINE_PUNCT}${SP}*)?${NL}`, true],
  ];
  return list.map(([src, line]) => ({ re: new RegExp(src, "uy"), line }));
}
const QUOTES = "\"'`\u201c\u201d\u2018\u2019\u00ab\u00bb\u201e\u300c\u300d";
const VALUE = /[!#-&(-;=?-_a-~]+/y;
const passwordShaped = (p: string) =>
  (p.length >= 6 && /[0-9]/.test(p)) || (p.length >= 8 && (p.slice(1).match(/[A-Z]/g) ?? []).length >= 2 && /[a-z]/.test(p));

/** The value at q in the view, or null: an optional opening quote, then a run of ASCII (no quotes or <>), less trailing
 *  sentence marks, password-shaped and neither an address nor starting with //; with `line`, nothing but a closing quote and spaces after it. */
function statedValue(v: string, q: number, line: boolean, pin = false): [number, number] | null {
  if (q < v.length && QUOTES.includes(v[q]!)) q++;
  VALUE.lastIndex = q;
  const m = VALUE.exec(v);
  if (!m) return null;
  const end = q + m[0].length;
  const value = m[0].replace(/[.,;:!?)\]}]+$/, "");
  // An address, or the rest of one after its scheme (https: read as a word and a colon), is not a password.
  if (!(pin ? /^[0-9]{4,8}$/.test(value) : passwordShaped(value)) || /^(?:https?:)?\/\//i.test(value)) return null;
  if (line && !new RegExp(`^[${QUOTES}]?[ \\t]*(?:[\\r\\n\u2028\u2029]|$)`).test(v.slice(end))) return null;
  return [q, q + value.length];
}

/** Each password stated in prose, as [from, to) in the view, in order. */
function statedPasswords(v: string): [number, number][] {
  const lv = lowered(v);
  const found: [number, number][] = [];
  for (const { word, joined, is, pin } of passwordWords) {
    const alts = joiners(joined, is);
    for (let at = lv.indexOf(word); at >= 0; at = lv.indexOf(word, at + 1)) {
      const p = at + word.length;
      if (!joined && at > 0 && /\p{L}/u.test([...lv.slice(Math.max(0, at - 2), at)].pop() ?? "")) continue;
      if (!joined && p < lv.length && /\p{L}/u.test(String.fromCodePoint(lv.codePointAt(p)!))) continue;
      for (const { re, line } of alts) {
        re.lastIndex = p;
        const m = re.exec(lv);
        if (!m) continue;
        const span = statedValue(v, p + m[0].length, line, pin);
        if (span) {
          found.push(span);
          break;
        }
      }
    }
  }
  return found.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/** The line [from, to) is in, and the last line before it with anything on it. */
function linesAround(s: string, from: number, to: number): string {
  // A line break is LF, CR, U+2028 or U+2029.
  const isBreak = (c: string) => /[\r\n\u2028\u2029]/.test(c);
  let start = from;
  while (start > 0 && !isBreak(s[start - 1]!)) start--;
  let end = to;
  while (end < s.length && !isBreak(s[end]!)) end++;
  const line = s.slice(start, end);
  const prev = s.slice(0, Math.max(start - 1, 0)).split(/[\r\n\u2028\u2029]/).reverse().find((l) => l.trim() !== "");
  return prev === undefined ? line : prev + "\n" + line;
}

function ibanValid(s: string): boolean {
  if (s.length < 15 || s.length > 34) return false;
  const digits = [...(s.slice(4) + s.slice(0, 4))].map((c) => (/[0-9]/.test(c) ? c : String(c.charCodeAt(0) - 55))).join("");
  let r = 0;
  for (const d of digits) r = (r * 10 + Number(d)) % 97;
  return r === 1;
}

const KEY_PREFIX = new RegExp(
  String.raw`\b(?:(?:sk_live_|sk_test_|rk_live_|rk_test_|whsec_|AKIA|ASIA|ghp_|gho_|ghs_|ghu_|github_pat_|glpat-|xox[abposr]-|AIza|ya29\.|SG\.|eyJ[A-Za-z0-9_-]{8,}\.)[A-Za-z0-9_.-]{8,}` +
    String.raw`|sk-ant-[A-Za-z0-9_-]{20,}|sk-proj-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_-]{40,}|npm_[A-Za-z0-9]{36,}|pypi-[A-Za-z0-9_-]{50,}` +
    String.raw`|hf_[A-Za-z0-9]{30,}|xapp-[0-9]-[A-Za-z0-9-]{20,}|shp(?:at|ss|ca|pa)_[A-Fa-f0-9]{32})`,
  "g",
);
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g;
const PEM = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$(?![\s\S]))/g;
const AUTH = /\b(?:bearer|basic|token)\s+([A-Za-z0-9._~+/-]{8,}=*)/giu;
const SCHEME_USER_INFO = /\b[a-z][a-z0-9+.-]*:\/\/([^\s/?#@"'<>:]*:[^\s"'<>]*)@/gi;
const LABEL_WORDS =
  "password|passwd|pwd|passcode|pin|secret[_ -]?access[_ -]?key|secret|client[_ -]?secret|secret[_ -]?key|private[_ -]?key|api[_ -]?key|access[_ -]?key|access[_ -]?token|refresh[_ -]?token|auth[_ -]?token|token|cookie|session[_ -]?id";
// The name is a word alone, or ends an env-style name (its parts letters and digits, any empty, each followed by _), or
// ends a camelCase name (the word's first letter upper case after letters and digits; before pin and pwd, ones with a
// lower case letter among them, so SPIN= isn't S and PIN). JS has no inline flags, so the word is matched
// case-insensitively letter by letter, and the camelCase start case-sensitively.
// As planque's (?i) folds: s is also ſ (U+017F) and k the Kelvin sign (U+212A), in the words and the env-style parts.
const anyCase = (w: string) => w.replace(/[a-z]/g, (c) => `[${c}${c.toUpperCase()}${c === "s" ? "\u017f" : c === "k" ? "\u212a" : ""}]`);
const WORDS = LABEL_WORDS.split("|");
const SHORT_WORDS = ["pin", "pwd"];
const camelOf = (ws: string[]) => ws.map((w) => w[0]!.toUpperCase() + anyCase(w.slice(1))).join("|");
const CAMEL_WORDS = camelOf(WORDS.filter((w) => !SHORT_WORDS.includes(w)));
const CAMEL_SHORT = camelOf(SHORT_WORDS);
const NAME_PART = "[A-Za-z0-9\u017f\u212a]*_";
const LABELLED = new RegExp(
  `(^|[^A-Za-z0-9_\u017f\u212a])(?:(?:${NAME_PART})*(?:${anyCase(LABEL_WORDS)}|[A-Za-z0-9]+(?:${CAMEL_WORDS})|[A-Za-z0-9]*[a-z][A-Z0-9]*(?:${CAMEL_SHORT}))|(?:${NAME_PART})+${anyCase("pass")})` +
    `\\s*[:=]\\s*("[^"\\n]{4,}"[^\\s"',;<>]*|'[^'\\n]{4,}'[^\\s"',;<>]*|[^\\s"',;<>]{4,})`,
  "g",
);
const IBAN = /\b[A-Z]{2}[0-9]{2}(?:[ .-]?[A-Z0-9]){11,30}\b/gi;
const RUN = /[A-Za-z0-9_-]{32,}/g;
const URL_IN_TEXT = /\bhttps?:\/\/[^\s"'<>]+/gi;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const tokenShaped = (v: string) => /[0-9]/.test(v) || v.endsWith("=") || (/[A-Z]/.test(v.slice(1)) && /[a-z]/.test(v.slice(1)));

// Query parameters that carry a credential, by name, compared after percent-decoding.
const CREDENTIAL_PARAMS = /^(token|access_token|id_token|refresh_token|auth|authorization|code|state|signature|sig|key|api_key|apikey|password|pass|passcode|pwd|pw|pin|secret|session|sessionid|sid|otp|x-amz-signature|x-amz-credential|x-goog-signature)$/i;
// And one whose name carries a credential word anywhere in it (reset_token, jwt, x_api_key, client_secret,
// code_verifier, SAMLResponse): planque's `credentialInName` (internal/browser) matches the same.
const CREDENTIAL_IN_NAME = /((?:^|[_-])key(?:$|[_-])|magic|bearer|refresh|hmac|hash|token|secret|passw(or)?d|jwt|api[_-]?key|auth[_-]?(key|code)|private[_-]?key|verifier|ticket|saml|credential|nonce|login[_-]?hash|signature|session|otp)/i;
// A sign-in's token or code among a fragment's parameters: that pair's value is masked, at the end of any name.
const CREDENTIAL_FRAGMENT = /(access_token|id_token|token|code)=/i;
// A parameter that brings somebody's sign-in back in a fragment: any token, or a code by that name alone (an area_code or a
// zip-code is a place's). What stands beside it may be the session itself, under any name. planque's `signInFragment` matches.
const SIGN_IN_FRAGMENT = /(token|auth[a-z]*[_-]?code|(?:^|[^a-z0-9_-])code)=/i;
function bringsSignIn(frag: string): boolean {
  if (SIGN_IN_FRAGMENT.test(frag)) return true;
  try {
    return SIGN_IN_FRAGMENT.test(decodeURIComponent(frag));
  } catch {
    return false;
  }
}

/** Whether a parameter's name is a credential's: the whole name, or any one of its words (client.key, data[key], accessKey,
 *  resetCode), is one of the exact names, or a credential word is anywhere in it. planque's `credentialName` matches. */
function credentialName(name: string): boolean {
  if (CREDENTIAL_PARAMS.test(name) || CREDENTIAL_IN_NAME.test(name)) return true;
  // Words where a small letter or digit meets a capital (accessKey), an acronym meets a word (SSHKey), a letter meets a
  // digit (key2), and on anything but a letter or digit.
  const spaced = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z])(?=[A-Z][a-z])/g, "$1 ").replace(/([A-Za-z])([0-9])/g, "$1 $2");
  return spaced.split(/[^A-Za-z0-9]+/).some((w) => w && CREDENTIAL_PARAMS.test(w));
}

/** Whether a parameter's value, as written or percent-decoded up to three times, holds a credential parameter: a piece
 *  at its start or after ? # & or ; whose name, before its =, is a credential's (next=%2Freset%3Ftoken%3D…, a return
 *  address carrying a code). planque's `holdsCredential` matches. */
function holdsCredential(value: string): boolean {
  let d = value;
  for (let k = 0; k < 4; k++) {
    for (const piece of d.split(/[?#&;]/)) {
      const eq = piece.indexOf("=");
      if (eq > 0 && credentialName(piece.slice(0, eq))) return true;
    }
    let next: string;
    try {
      next = decodeURIComponent(d);
    } catch {
      return false;
    }
    if (next === d) return false;
    d = next;
  }
  return false;
}

/** A raw query with each credential parameter's value masked: pairs split on & and on ; (which some servers read as
 *  &), every other pair kept as written, and a name that doesn't decode masked too. */
function maskQuery(raw: string): string {
  return raw.replace(/[^&;]+/g, (pair) => {
    // A pair that is one key, padded or not, with no value of its own (?<key>==&lang=en, #<key>&x=1), is masked whole.
    if (fragmentWholeKey(pair)) return encodeURIComponent(SECRET_MASK);
    const eq = pair.indexOf("=");
    if (eq < 0) return fragmentKey(pair) ? encodeURIComponent(SECRET_MASK) : pair;
    const name = pair.slice(0, eq);
    let plain: string | null;
    try {
      plain = decodeURIComponent(name.replace(/\+/g, " "));
    } catch {
      plain = null;
    }
    if (plain === null || credentialName(plain) || holdsCredential(pair.slice(eq + 1))) return `${name}=${encodeURIComponent(SECRET_MASK)}`;
    return pair;
  });
}

// A path segment that reads as a key is masked whole: 32+ hex; 32+ base64url with a digit, a capital and a small letter
// (a product's slug, in small letters, stays); a JSON web token; or 16+ base64url with a digit after a segment that
// names a one-time link (/reset/, /magic/, /verify/…). A UUID is an id, never masked. planque's `maskPath` matches.
const PATH_HEX = /^[A-Fa-f0-9]{32,}$/;
const PATH_BASE64 = /^[A-Za-z0-9_-]{32,}={0,2}$/;
const PATH_SHORT_KEY = /^[A-Za-z0-9_-]{16,}$/;
const PATH_JWT = /^eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]*$/;
const PATH_ONE_TIME = /(?:reset|magic|verify|verification|confirm|activate|activation|invite|token|login|signin|password|unsubscribe|auth|sso|callback|share|download)/i;
const PATH_JOINED = /^(?:reset|magic|verify|verification|confirm|activate|activation|invite|token|login|signin|password|unsubscribe|auth|sso|callback|share|download|email|account|forgot|new|set|change|user|link)+$/i;
const PATH_WORD = /^(?:[A-Z]?[a-z]*|[0-9]+|[A-Z]+|[0-9]+[A-Za-z]{1,3}|[A-Z]{1,4}[0-9]{1,4})$/;
// A slug: every part between - and _ shaped as a word (Blue, 12, QLED, 4K, PS5). A random key's parts mix cases and digits.
const slug = (seg: string) => seg.split(/[-_]/).filter(Boolean).every((p) => PATH_WORD.test(p));
const PATH_EXT = /^(.+?)(?:\.[A-Za-z0-9]{1,5}){1,2}$/;

function pathKey(seg: string, prev: string): boolean {
  if (PATH_JWT.test(seg)) return true;
  // A key with a file's extension (<key>.pdf) is still a key.
  const ext = PATH_EXT.exec(seg);
  if (ext) seg = ext[1]!;
  // The segment before, split into its words: on -, _ and ., and where a small letter meets a capital (ResetPassword).
  const oneTime = prev.replace(/([a-z])([A-Z])/g, "$1-$2").split(/[-_.]/).some((part) => PATH_JOINED.test(part) && PATH_ONE_TIME.test(part));
  if (PATH_HEX.test(seg)) return true;
  // A UUID is an id, but after a one-time word (/reset/<uuid>) it's the link's key.
  if (UUID.test(seg)) return oneTime;
  if (!/[0-9]/.test(seg)) return false;
  // Long base64url with both cases, unless it's a slug.
  if (PATH_BASE64.test(seg) && /[A-Z]/.test(seg) && /[a-z]/.test(seg) && !slug(seg)) return true;
  return oneTime && PATH_SHORT_KEY.test(seg);
}

// A plain fragment's piece that reads as a key: a path segment's key with no segment before it, or 16+ base64url with
// both cases that is neither a slug nor a run of whole words (#ProductDetails). planque's `fragmentKey` matches.
const FRAGMENT_KEY = /^[A-Za-z0-9_-]{16,}$/;
// A whole fragment that is one key in base64 or base64url, padded or not (#<key>==, #ab+c/d…): read before it could pass
// as a route or as parameters; with a /, unless every part of it is a word. planque's `fragmentWholeKey` matches.
const FRAGMENT_WHOLE_KEY = /^[A-Za-z0-9+/_-]{16,}={0,2}$/;
function fragmentWholeKey(route: string): boolean {
  if (route.startsWith("!")) return false;
  let plain: string | null;
  try {
    plain = decodeURIComponent(route);
  } catch {
    return false;
  }
  // = padding or a + is base64's own mark: a route never has one. Without either, it needs a digit or a /, and a
  // leading / is a route's (#/reset/<key>).
  const marked = /=$|\+/.test(plain);
  if (!marked && (plain.startsWith("/") || !/[0-9/]/.test(plain))) return false;
  if (!(FRAGMENT_WHOLE_KEY.test(plain) && /[A-Z]/.test(plain) && /[a-z]/.test(plain))) return false;
  if (marked) return true;
  // With a /, it's a route, not a key, only when every part of it is a word (#docs/getting-started).
  return !plain.includes("/") || !plain.replace(/=+$/, "").split("/").filter(Boolean).every((part) => slug(part));
}
const FRAGMENT_WORDS = /^[a-z]*(?:[A-Z][a-z]{2,})+$/;
function fragmentKey(piece: string): boolean {
  if (!piece) return false;
  let plain: string | null;
  try {
    plain = decodeURIComponent(piece);
  } catch {
    return true;
  }
  if (pathKey(plain, "")) return true;
  return FRAGMENT_KEY.test(plain) && /[A-Z]/.test(plain) && /[a-z]/.test(plain) && !slug(plain) && !FRAGMENT_WORDS.test(plain);
}

/** A raw path with each segment that reads as a key masked whole, and each credential matrix parameter's value masked
 *  (/p;jsessionid=…), as a query's is. A segment that doesn't decode is masked too. */
function maskPath(raw: string): string {
  let prev = "";
  return raw
    .split("/")
    .map((seg) => {
      const semi = seg.indexOf(";");
      let name = semi < 0 ? seg : seg.slice(0, semi);
      let plain: string | null;
      try {
        plain = decodeURIComponent(name);
      } catch {
        plain = null;
      }
      if (plain === null || pathKey(plain, prev)) name = encodeURIComponent(SECRET_MASK);
      prev = plain ?? "";
      return semi < 0 ? name : name + ";" + maskQuery(seg.slice(semi + 1));
    })
    .join("/");
}

/** What stands after an address's #, read value by value as the rest of the address is: a route (#/reset/<key>,
 *  #!/reset/<key>) as a path, parameters (#state=…, and after a ? of its own) as a query, and a plain piece that reads as a
 *  key (a file share's #<key>, #!<id>!<key>) masked whole, so #reviews and #area_type=offices stay. Beside a sign-in's token
 *  or code every value is masked. planque's `maskFragment` answers the same. */
function maskFragment(frag: string): string {
  const all = bringsSignIn(frag);
  const q = frag.indexOf("?");
  let route = q < 0 ? frag : frag.slice(0, q);
  // A whole key comes first: its = padding or a / in it would otherwise send it down the parameter or route path.
  if (fragmentWholeKey(route)) route = encodeURIComponent(SECRET_MASK);
  else route = route.includes("=") ? maskFragmentPairs(route, all) : maskPlace(route);
  return q < 0 ? route : route + "?" + maskFragmentPairs(frag.slice(q + 1), all);
}

/** maskQuery on a fragment's parameters, where a name can stand at a route's end (#/cb/code=…), a piece with no value can
 *  be a route, and each pair with a sign-in's token or code in it has its value masked. With all, each value is masked
 *  whatever its name, and so is a piece with no name that isn't a route. */
function maskFragmentPairs(raw: string, all: boolean): string {
  return raw
    .split(/([&;])/)
    .map((pair, i) => {
      if (i % 2 === 1) return pair;
      const eq = pair.indexOf("=");
      if (all && eq < 0 && pair && !pair.includes("/")) return encodeURIComponent(SECRET_MASK);
      const masked = CREDENTIAL_FRAGMENT.test(pair) || (all && eq >= 0 && eq < pair.length - 1) ? pair.slice(0, eq + 1) + encodeURIComponent(SECRET_MASK) : maskQuery(pair);
      const at = masked.indexOf("=");
      return at < 0 ? maskPlace(masked) : maskPlace(masked.slice(0, at)) + masked.slice(at);
    })
    .join("");
}

/** A fragment's piece that holds no value: a path where it has a /, and else each part between ! or &. */
function maskPlace(piece: string): string {
  if (piece.includes("/")) return piece.startsWith("!") ? "!" + maskPath(piece.slice(1)) : maskPath(piece);
  return piece.split(/([!&])/).map((p, i) => (i % 2 === 0 && fragmentKey(p) ? encodeURIComponent(SECRET_MASK) : p)).join("");
}

/** A link's URL with any user info removed and each credential parameter's value masked, in the query and in a
 *  fragment that holds parameters (`#/reset?key=…`, `#state=…`); a plain fragment's pieces that read as keys are masked
 *  (`#<key>`, `#!<id>!<key>`). "" when it isn't https. planque's `MaskURL` answers the same, case for case (vectors/url-mask.json). */
export function maskURL(raw: string): string {
  const cut = String(raw).indexOf("#");
  const base = cut < 0 ? String(raw) : String(raw).slice(0, cut);
  const frag = cut < 0 ? null : String(raw).slice(cut + 1);
  let u: URL;
  try {
    u = new URL(base);
  } catch {
    return "";
  }
  if (u.protocol !== "https:") return "";
  let out = `${u.protocol}//${u.host}${maskPath(u.pathname)}${u.search ? "?" + maskQuery(u.search.slice(1)) : ""}`;
  if (frag) out += "#" + maskFragment(frag);
  return out;
}

/** An address in the text with its credential masked (maskURL's rule), or null when it carries none. */
function addressMasked(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const plain = u.protocol === "http:";
  const masked = maskURL(plain ? "https" + raw.slice(4) : raw);
  // It carries a credential when maskURL masks a piece of it.
  if (!masked || (!u.username && !u.password && !masked.includes(encodeURIComponent(SECRET_MASK)))) return null;
  return plain ? "http" + masked.slice(5) : masked;
}

/** Unicode's decimal digit runs: a digit's value is its distance from its run's first, mod ten. */
function digitValue(c: string): number {
  if (!/\p{Nd}/u.test(c)) return -1;
  let cp = c.codePointAt(0)!;
  let zero = cp;
  while (zero > cp - 100 && /\p{Nd}/u.test(String.fromCodePoint(zero - 1))) zero--;
  return (cp - zero) % 10;
}

/** The text as every rule reads it, and for each of its UTF-16 units the index in the text of the character it came
 *  from: a format character or a mark dropped, a fullwidth letter and any decimal digit as ASCII, any space separator a
 *  space, line breaks kept. */
function view(s: string): { v: string; back: number[] } {
  let v = "";
  const back: number[] = [];
  for (let i = 0; i < s.length; ) {
    const cp = s.codePointAt(i)!;
    const c = String.fromCodePoint(cp);
    const n = c.length;
    let out = c;
    if (cp >= 0x80) {
      if (/[\p{Cf}\p{M}]/u.test(c)) out = "";
      else if (cp >= 0xff21 && cp <= 0xff3a) out = String.fromCharCode(65 + cp - 0xff21);
      else if (cp >= 0xff41 && cp <= 0xff5a) out = String.fromCharCode(97 + cp - 0xff41);
      else if (/\p{Zs}/u.test(c)) out = " ";
      else if (digitValue(c) >= 0) out = String(digitValue(c));
    }
    for (let k = 0; k < out.length; k++) back.push(i);
    v += out;
    i += n;
  }
  return { v, back };
}

/**
 * Text with each secret the vector names masked: by its shape wherever it is, a bare key-shaped run only near a credential
 * word (in its line, the last line before it with anything on it, or `label`).
 */
export function maskSecrets(s: string, label = "", mask = SECRET_MASK): string {
  const { v, back } = view(s);
  const spans: { from: number; to: number; with: string }[] = [];
  const add = (from: number, to: number, w: string) => {
    if (!spans.some((sp) => from < sp.to && sp.from < to)) spans.push({ from, to, with: w });
  };
  for (const m of v.matchAll(PEM)) add(m.index, m.index + m[0].length, mask);
  // Labelled values that aren't an address: one that runs into a credential address goes whole, through its end.
  const labels = [...v.matchAll(LABELLED)]
    .map((m) => ({ value: m[2]!, from: m.index + m[0].length - m[2]!.length, to: m.index + m[0].length }))
    .filter((l) => !/^https?:\/\//i.test(l.value));
  let li = 0; // both in text order: one pointer finds the label an address runs out of
  for (const m of v.matchAll(URL_IN_TEXT)) {
    let u = m[0].replace(/[.,;:!?)\]}]+$/, "");
    const end = m.index + u.length;
    // A password with / ? # or @ in it reads to the last @: cut the user info first, then read the rest.
    const info = new RegExp(SCHEME_USER_INFO.source, "i").exec(u);
    let cut = false;
    if (info && info.index === 0 && /[/?#@]/.test(info[1]!)) {
      u = u.slice(0, info[0].length - 1 - info[1]!.length) + u.slice(info[0].length);
      cut = true;
    }
    const w = addressMasked(u) ?? (cut ? u : null);
    if (w !== null) {
      while (li < labels.length && labels[li]!.to <= m.index) li++;
      const into = li < labels.length && labels[li]!.from < m.index ? labels[li]! : null;
      if (into) add(into.from, Math.max(into.to, end), mask);
      else add(m.index, end, w);
      continue;
    }
  }
  for (const m of v.matchAll(SCHEME_USER_INFO)) {
    const from = m.index + m[0].length - 1 - m[1]!.length;
    add(from, from + m[1]!.length, mask);
  }
  for (const re of [KEY_PREFIX, JWT]) for (const m of v.matchAll(re)) add(m.index, m.index + m[0].length, mask);
  for (const m of v.matchAll(AUTH)) {
    const from = m.index + m[0].length - m[1]!.length;
    if (tokenShaped(m[1]!)) add(from, from + m[1]!.length, mask);
  }
  for (const l of labels) add(l.from, l.to, mask);
  for (const m of v.matchAll(IBAN)) {
    const chars = [...m[0]].map((c, i) => ({ c: c.toUpperCase(), end: m.index + i + 1 })).filter(({ c }) => /[A-Z0-9]/.test(c));
    for (let n = Math.min(chars.length, 34); n >= 15; n--) {
      const end = chars[n - 1]!.end;
      if (end < v.length && /[A-Za-z0-9]/.test(v[end]!)) continue;
      const id = chars.slice(0, n).map(({ c }) => c).join("");
      if (ibanValid(id)) {
        add(m.index, end, "•••• " + id.slice(-4));
        break;
      }
    }
  }
  for (const [from, to] of statedPasswords(v)) add(from, to, mask);
  for (const m of v.matchAll(RUN)) {
    const run = m[0];
    if (UUID.test(run) || !/[0-9]/.test(run) || !/[A-Za-z]/.test(run)) continue;
    if (credentialWordIn(label + "\n" + linesAround(v, m.index, m.index + run.length))) add(m.index, m.index + run.length, mask);
  }
  spans.sort((a, b) => a.from - b.from);
  let out = "";
  let at = 0;
  for (const sp of spans) {
    // The text's own stretch: from the first unit's character to the end of the last one's, dropped characters inside.
    const from = back[sp.from]!;
    const last = back[sp.to - 1]!;
    out += s.slice(at, from) + sp.with;
    at = last + String.fromCodePoint(s.codePointAt(last)!).length;
  }
  return out + s.slice(at);
}

