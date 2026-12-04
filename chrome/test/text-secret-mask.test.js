// vectors/text-secret-mask.json: a secret written in a page's text (a key, a token, a private key, an address carrying a
// credential, an IBAN, a bare key-shaped run near a credential word), masked the same by the owner's Chrome and by planque
// (internal/browser MaskShown). A secret one masks and the other shows fails one of the two suites.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "../src/mask.js";

const { maskText, maskSecrets, secretSpans, CREDENTIAL_WORDS, JOINED_LANGUAGES, labelled, userInfos } = globalThis.TafsMask;
const v = JSON.parse(readFileSync(new URL("../../vectors/text-secret-mask.json", import.meta.url), "utf8"));
const RUN = "AbCdEf0123456789AbCdEf0123456789xy";

test("the credential words and joined languages are the vector's", () => {
  assert.deepEqual(CREDENTIAL_WORDS, v.credential_words, "CREDENTIAL_WORDS: write it again from the vector's credential_words");
  assert.deepEqual(JOINED_LANGUAGES, v.joined_languages, "JOINED_LANGUAGES: write it again from the vector's joined_languages");
  assert.equal(v.mask, "[masked]");
});

test("every case reads as the vector says, through the page's own masking", () => {
  for (const c of v.cases) {
    assert.equal(maskSecrets(c.text, c.label ?? ""), c.masked, `${c.name} (maskSecrets)`);
    assert.equal(maskText(c.text, c.label ?? ""), c.masked, `${c.name} (maskText)`);
  }
});

test("every credential word masks a key-shaped run beside it and as its field's label", () => {
  for (const [lang, ws] of Object.entries(v.credential_words)) {
    for (const w of ws) {
      assert.ok(!maskText(`${w}: ${RUN}`).includes(RUN), `${lang} ${w}`);
      assert.equal(maskText(RUN, w), "[masked]", `${lang} ${w} as a label`);
    }
  }
});

test("a picture hides what the text masks: each masked case has a span over its secret", () => {
  for (const c of v.cases) {
    if (c.masked === c.text || c.label) continue;
    const spans = secretSpans(c.text);
    assert.ok(spans.length > 0, c.name);
  }
});

test("Chrome keeps masking more than the vector where it already did", () => {
  // A value after an Authorization header, token-shaped or not; a labelled password the vector's shapes don't reach.
  assert.equal(maskText("Authorization: Bearer abcdefghijklmnop"), "Authorization: Bearer [masked]");
  assert.equal(maskText("use Bearer abcdefghijklmnop for it"), "use Bearer [masked] for it", "16 letters, no header");
  assert.equal(maskText("Bearer authentication"), "Bearer authentication", "a short word stays");
  assert.equal(maskText("password: hunter2"), "password: [masked]");
  // An address after a label isn't the secret: only its credential is masked.
  assert.equal(maskText("password: https://shop.example/help"), "password: https://shop.example/help");
});

test("a long page full of runs stays one pass, on many lines or one", () => {
  const pages = [
    `Reference ${RUN}\n\n\n`.repeat(Math.ceil(1_000_000 / (RUN.length + 13))),
    `${RUN} `.repeat(Math.ceil(1_000_000 / (RUN.length + 1))),
    "token " + `${RUN} `.repeat(Math.ceil(1_000_000 / (RUN.length + 1))),
    "x " + `Ab\u200b${RUN.slice(2)} `.repeat(Math.ceil(1_000_000 / (RUN.length + 2))), // folded, one line
  ];
  for (const [i, page] of pages.entries()) {
    const started = performance.now();
    const out = maskSecrets(page, "");
    const took = performance.now() - started;
    assert.equal(out === page, i !== 2, `page ${i}`);
    assert.ok(took < 3000, `page ${i} took ${Math.round(took)} ms`);
  }
});

test("a picture's span covers the text's own stretch, a hidden character inside a key included", () => {
  const text = "key: Ab\u200bCdEf0123456789AbCdEf0123456789xy.";
  const spans = secretSpans(text);
  assert.deepEqual(spans, [[5, text.length - 1]]);
  assert.equal(maskText(text), "key: [masked].");
});

test("round 2: labelled values, env-style names, and a password with / # ? @ in an address", () => {
  const cases = [
    ["password=hunter2pass", "password=[masked]"],
    ["Password: hunter2pass", "Password: [masked]"],
    ["client_secret=Xk9mQ2vL7pR4tN8wZ3yB", "client_secret=[masked]"],
    ["host=db user=admin password=hunter2pass dbname=app", "host=db user=admin password=[masked] dbname=app"],
    ["AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", "AWS_SECRET_ACCESS_KEY=[masked]"],
    ["STRIPE_SECRET=Xk9mQ2vL7pR4tN8wZ3yB", "STRIPE_SECRET=[masked]"],
    ["DATABASE_PASSWORD=hunter2pass", "DATABASE_PASSWORD=[masked]"],
    ["DB_PASS=hunter2pass", "DB_PASS=[masked]"],
    ["github_token: ghx9mQ2vL7pR4", "github_token: [masked]"],
    ["postgres://admin:ab/cd+ef==@db/app", "postgres://[masked]@db/app"],
    ["mysql://root:p#ss?word9@db/app", "mysql://[masked]@db/app"],
    ["postgres://admin:hunt@r2pass@db/app", "postgres://[masked]@db/app"],
    // Stays as written: "pass" alone is a label only as an env name's end, and an address with no user info.
    ["Boarding pass: AF1234 at gate", "Boarding pass: AF1234 at gate"],
    ["COMPASS_X: 1234 ok", "COMPASS_X: 1234 ok"],
    ["mail ana@shop.example or see https://shop.example/a?x=1", "mail ana@shop.example or see https://shop.example/a?x=1"],
  ];
  for (const [text, want] of cases) {
    assert.equal(maskText(text), want, text);
    if (want !== text) assert.ok(secretSpans(text).length > 0, `${text}: a picture hides it too`);
  }
});

test("hostile lines for the address and label rules stay one pass", () => {
  // Each took seconds when a rule was a regex with unbounded runs: "a://b:" repeated is 4.8 s at 240 KB.
  const pages = [
    "a://b:".repeat(40_000),
    "a://b:".repeat(40_000) + "@x",
    "x://" + "a:".repeat(100_000),
    "A1_".repeat(80_000) + "=x",
    "password password ".repeat(20_000),
    "A1_".repeat(80_000) + "PASSWORD=hunter22zz",
    "a1_".repeat(40_000) + "_pass: x ".repeat(20_000),
    "a.".repeat(100_000) + "://u:p",
    "s://" + "u".repeat(100_000) + ":" + "p".repeat(100_000),
    "x://u:p@".repeat(30_000),
    "ab_pass=".repeat(30_000),
    "pass=".repeat(50_000),
    'pass:"'.repeat(50_000),
    "__x_pass=".repeat(25_000),
    'pin:"ab '.repeat(30_000),
  ];
  for (const [i, page] of pages.entries()) {
    const started = performance.now();
    maskText(page);
    const took = performance.now() - started;
    assert.ok(took < 1500, `page ${i} took ${Math.round(took)} ms`);
  }
});

test("a name or an address past any length still has its secret masked", () => {
  // A bound that ended the match left the secret showing: an env-style name of 9 parts or with a part over 32 characters,
  // a user or a password over 256 characters, a scheme over 32. planque masks them all.
  const cases = [
    ["A_B_C_D_E_F_G_H_I_PASSWORD=hunter22zz", "A_B_C_D_E_F_G_H_I_PASSWORD=[masked]"],
    ["X" + "Y".repeat(40) + "_PASS=hunter22zz", "X" + "Y".repeat(40) + "_PASS=[masked]"],
    ["see https://" + "u".repeat(300) + ":p@ss/w0rd@db.example.com/x ok", "see https://db.example.com/x ok"],
    ["see https://u:" + "p".repeat(300) + "/@db.example.com/x ok", "see https://db.example.com/x ok"],
    ["x" + "s".repeat(40) + "://u:pw@h ok", "x" + "s".repeat(40) + "://[masked]@h ok"],
    ["redis://" + "u".repeat(300) + ":" + "p".repeat(300) + "@h ok", "redis://[masked]@h ok"],
  ];
  for (const [text, masked] of cases) {
    assert.equal(maskSecrets(text, ""), masked, text.slice(0, 40));
    assert.equal(maskText(text, ""), masked, text.slice(0, 40));
  }
  // An env-style name's parts may be empty, and a camelCase name ends at its word.
  for (const name of ["__x_password", "a__b_pass", "_PASSWORD", "dbPassword", "myDBPassword", "x_db2Password", "apiToken", "DBPassword", "IDToken", "SPINPassword", "MaxPin", "dbPwd"]) {
    assert.equal(maskText(name + "=hunter22zz", ""), name + "=[masked]", name);
  }
  // What the rules still leave: a bare "pass", and a word inside another (in lower case, or pin and pwd after a start
  // with no lower case letter).
  for (const text of ["pass=hunter22zz", "bypass=hunter22zz", "xpassword=hunter22zz", "SPIN=12345", "MAXPIN=12345", "SPWD=hunter22zz", "Spin: 12345", "dbPass=hunter22zz"]) {
    assert.equal(maskText(text, ""), text, text);
  }
  assert.equal(maskText("xaccess_token=hunter22zz", ""), "xaccess_token=[masked]");
});

test("a label that isn't one leaves the label after it to be read", () => {
  // A bare "pass" or a word inside a word is dropped; what follows it is read again, as the vector's regex reads it.
  const cases = [
    ["pass://PASSWORD=hunter22zz", "pass://PASSWORD=[masked]"],
    ["pass=pin:/hunter2pass", "pass=pin:[masked]"],
    ["pass=pin:/PASSWORD=hunter22zz", "pass=pin:[masked]"],
    ["xpass=api_key=hunter22zz", "xpass=api_key=[masked]"],
    ["SPIN=api_key=hunter22zz", "SPIN=api_key=[masked]"],
    ['token="abc"def password=hunter22zz', 'token="abc"def password=[masked]'],
    ['pin:"ab password=hunter22zz', 'pin:"ab password=[masked]'],
  ];
  for (const [text, masked] of cases) {
    assert.equal(maskSecrets(text, ""), masked, text);
    assert.equal(maskText(text, ""), masked, text);
  }
});

test("the label and user-info scanners agree with the vector's regexes", () => {
  // The vector's reference (runtime/test/text-secret-mask.test.ts) reads both rules as these regexes; the scanners do the
  // same in one pass. Each random line is short, so the regexes stay quick here.
  const words = "password|passwd|pwd|passcode|pin|secret[_ -]?access[_ -]?key|secret|client[_ -]?secret|secret[_ -]?key|private[_ -]?key|api[_ -]?key|access[_ -]?key|access[_ -]?token|refresh[_ -]?token|auth[_ -]?token|token|cookie|session[_ -]?id";
  // As planque's (?i) folds: s is also ſ (U+017F) and k the Kelvin sign (U+212A), in the words and the env-style parts.
  const anyCase = (w) => w.replace(/[a-z]/g, (c) => `[${c}${c.toUpperCase()}${c === "s" ? "\u017f" : c === "k" ? "\u212a" : ""}]`);
  const camelOf = (ws) => ws.map((w) => w[0].toUpperCase() + anyCase(w.slice(1))).join("|");
  const camel = camelOf(words.split("|").filter((w) => w !== "pin" && w !== "pwd"));
  const short = camelOf(["pin", "pwd"]);
  const LABELLED = new RegExp(
    `(^|[^A-Za-z0-9_\u017f\u212a])(?:(?:[A-Za-z0-9\u017f\u212a]*_)*(?:${anyCase(words)}|[A-Za-z0-9]+(?:${camel})|[A-Za-z0-9]*[a-z][A-Z0-9]*(?:${short}))|(?:[A-Za-z0-9\u017f\u212a]*_)+${anyCase("pass")})` +
      `\\s*[:=]\\s*("[^"\\n]{4,}"[^\\s"',;<>]*|'[^'\\n]{4,}'[^\\s"',;<>]*|[^\\s"',;<>]{4,})`,
    "g",
  );
  const SCHEME_USER_INFO = /\b[a-z][a-z0-9+.-]*:\/\/([^\s/?#@"'<>:]*:[^\s"'<>]*)@/gi;
  const alphabets = [
    ["pass", "PASS", "Pass", "pin", "Pin", "PIN", "password", "Password", "token", "Token", "access_", "Access", "secret", "Secret", "_key", "Key", "Pwd", "PWD", "ID", "_", "__", "a", "B", "9", "abcd", "xyz9", "dB", "=", ":", " ", '"', "'", "/", "://", "@", ".", "-", "\n", ";", "http", "é", "\u017f", "\u212a", "Pa\u017fs", "\u017fecret", "_\u212aey", "\u017fPin"],
    ["a", "B", "9", "://", "@", ":", "/", "?", "#", " ", '"', "<", "s+", "x.", "-", "1", "_", "\n", "pass", "=", "é"],
  ];
  let seed = 12345;
  const pick = (n) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) % n;
  };
  let labels = 0;
  let infos = 0;
  for (const bits of alphabets) {
    for (let t = 0; t < 40_000; t++) {
      let s = "";
      for (let n = 1 + pick(18); n > 0; n--) s += bits[pick(bits.length)];
      const ref = [...s.matchAll(LABELLED)].map((m) => [m.index + m[0].length - m[2].length, m.index + m[0].length]);
      labels += ref.length;
      assert.deepEqual(labelled(s).map((l) => [l.valueFrom, l.to]), ref, JSON.stringify(s));
      const refInfo = [...s.matchAll(SCHEME_USER_INFO)].map((m) => [m.index + m[0].length - 1 - m[1].length, m.index + m[0].length - 1]);
      infos += refInfo.length;
      assert.deepEqual(userInfos(s), refInfo, JSON.stringify(s));
    }
  }
  assert.ok(labels > 1000 && infos > 100, `${labels} labels and ${infos} user infos read`);
});

// Round 4: a password stated in prose (a welcome or reset mail), read after each language's password words.
const { STATED_WORDS, STATED_IS, PIN_WORDS, PIN_IS, statedPasswords } = globalThis.TafsMask;

test("the password words and is words are the vector's", () => {
  assert.deepEqual(STATED_WORDS, v.password_words, "STATED_WORDS: write it again from the vector's password_words");
  assert.deepEqual(STATED_IS, v.password_is, "STATED_IS: write it again from the vector's password_is");
  assert.deepEqual(PIN_WORDS, v.pin_words, "PIN_WORDS: write it again from the vector's pin_words");
  assert.deepEqual(PIN_IS, v.pin_is, "PIN_IS: write it again from the vector's pin_is");
});

test("a PIN of 4 to 8 digits after every PIN word, by each joiner, is masked, and nothing else is", () => {
  for (const lang of v.joined_languages) assert.ok(!v.pin_words[lang].includes("PIN"), `${lang} lists PIN alone`);
  for (const [lang, ws] of Object.entries(v.pin_words)) {
    const joined = v.joined_languages.includes(lang);
    const is = [...v.password_is[lang], ...v.pin_is[lang]];
    for (const w of ws) {
      for (const pin of ["4821", "48213579"]) {
        const texts = [`${w}: ${pin}`, `${w} - ${pin}`, `${w}\n${pin}`, `${w} ${pin}.`, ...is.map((i) => `${w} ${i} ${pin}`), ...is.map((i) => `${w} ${i}:\n\n${pin}`)];
        if (joined) texts.push(...is.map((i) => `${w}${i}${pin}`));
        for (const t of texts) assert.equal(maskText(t, ""), t.replace(pin, "[masked]"), `${lang}: ${JSON.stringify(t)}`);
      }
      for (const kept of ["482", "482135790", "48a1", "Xy7kq2Lm"]) {
        for (const t of [`${w} ${kept}`, ...is.map((i) => `${w} ${i} ${kept}`)]) assert.equal(maskText(t, ""), t, `${lang}: ${JSON.stringify(t)}`);
      }
    }
  }
});

test("a password stated after every password word, by each joiner, is masked, and prose stays", () => {
  const pw = "Xy7kq2Lm";
  for (const [lang, ws] of Object.entries(v.password_words)) {
    const joined = v.joined_languages.includes(lang);
    for (const w of ws) {
      const texts = [`${w}: ${pw}`, `${w} - ${pw}`, `${w}\n${pw}`, `${w} ${pw}`, ...v.password_is[lang].map((is) => `${w} ${is} ${pw}`)];
      if (joined) texts.push(...v.password_is[lang].map((is) => `${w}${is}${pw}`));
      for (const t of texts) assert.equal(maskText(t, ""), t.replace(pw, "[masked]"), `${lang}: ${JSON.stringify(t)}`);
      for (const prose of ["incorrect", "Required", "8 characters", "required."]) {
        for (const t of [`${w} ${prose}`, ...v.password_is[lang].map((is) => `${w} ${is} ${prose}`)]) {
          assert.equal(maskText(t, ""), t, `${lang}: ${JSON.stringify(t)}`);
        }
      }
    }
  }
});

// The reference's words and their compiled joiners, built on its first call.
let referenceWords = null;

/** The vector's reference for the stated password (runtime/test/text-secret-mask.test.ts): a regex per joiner, tried in order. */

function statedReference(view) {
  const fold = (s) => s.toLowerCase().replace(/[\p{Cf}\p{M}]/gu, "");
  let lv = "";
  for (const c of view) {
    const l = fold(c);
    lv += l.length === c.length ? l : c;
  }
  const entries = (table, pinIs) => [...new Set(Object.values(table).flat().map(fold))].map((word) => {
    const langs = Object.entries(table).filter(([, ws]) => ws.some((w) => fold(w) === word)).map(([l]) => l);
    const is = [...new Set(langs.flatMap((l) => [...v.password_is[l], ...(pinIs ? pinIs[l] : [])].map(fold)))];
    return { word, joined: langs.some((l) => v.joined_languages.includes(l)), is: is.sort((a, b) => b.length - a.length), pin: !!pinIs };
  });
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const SP = "[ \\t]";
  const COLON = "[:\uff1a\u17d6\u055d]";
  const PUNCT = "[:\uff1a\u17d6\u055d=\\-\u2013\u2014]";
  const LINE_PUNCT = "[:\uff1a\u17d6\u055d\\-\u2013\u2014]";
  const extra = (k) => (k ? `(?:${SP}+\\p{L}+){${k}}` : "");
  const QUOTES = "\"'`\u201c\u201d\u2018\u2019\u00ab\u00bb\u201e\u300c\u300d";
  const shaped = (p) => (p.length >= 6 && /[0-9]/.test(p)) || (p.length >= 8 && (p.slice(1).match(/[A-Z]/g) ?? []).length >= 2 && /[a-z]/.test(p));
  const valueAt = (q, line, pin) => {
    if (q < view.length && QUOTES.includes(view[q])) q++;
    const m = /[!#-&(-;=?-_a-~]+/y;
    m.lastIndex = q;
    const r = m.exec(view);
    if (!r) return null;
    const end = q + r[0].length;
    const p = r[0].replace(/[.,;:!?)\]}]+$/, "");
    if (!(pin ? /^[0-9]{4,8}$/.test(p) : shaped(p)) || /^(?:https?:)?\/\//i.test(p)) return null;
    if (line && !new RegExp(`^[${QUOTES}]?[ \\t]*(?:[\\r\\n\u2028\u2029]|$)`).test(view.slice(end))) return null;
    return [q, q + p.length];
  };
  const build = ({ word, joined, is, pin }) => {
    const I = is.map(esc).join("|");
    const after = `${SP}*(?:${COLON}${SP}*)?`;
    const ahead = joined ? "" : `(?=[ \\t\\r\\n\u2028\u2029]|${COLON})`;
    // A line break is LF, CR, U+2028 or U+2029, each one; CR LF reads as a break and a blank line.
    const BR = "[\\r\\n\u2028\u2029]";
    const NL = `${BR}(?:${SP}*${BR})*${SP}*`;
    const ks = [0, 1, 2, 3];
    // Each punctuation or is joiner with its value on the same line, then alone on a later one.
    const both = (src) => [[src, false], [src + NL, true]];
    const list = [
      ...ks.flatMap((k) => both(`${extra(k)}${SP}*${PUNCT}${SP}*`)),
      ...(I ? ks.flatMap((k) => both(`${extra(k)}${k || !joined ? `${SP}+` : `${SP}*`}(?:${I})${ahead}${after}`)) : []),
      [joined ? `${SP}*` : `${SP}+`, false],
      [`${SP}*(?:${LINE_PUNCT}${SP}*)?${NL}`, true],
    ];
    return { word, joined, pin, alts: list.map(([src, line]) => [new RegExp(src, "uy"), line]) };
  };
  referenceWords ??= [...entries(v.password_words, null), ...entries(v.pin_words, v.pin_is)].map(build);
  const found = [];
  for (const { word, joined, pin, alts } of referenceWords) {
    for (let at = lv.indexOf(word); at >= 0; at = lv.indexOf(word, at + 1)) {
      const p = at + word.length;
      if (!joined && at > 0 && /\p{L}/u.test([...lv.slice(Math.max(0, at - 2), at)].pop() ?? "")) continue;
      if (!joined && p < lv.length && /\p{L}/u.test(String.fromCodePoint(lv.codePointAt(p)))) continue;
      for (const [re, line] of alts) {
        re.lastIndex = p;
        const m = re.exec(lv);
        if (!m) continue;
        const span = valueAt(p + m[0].length, line, pin);
        if (span) {
          found.push(span);
          break;
        }
      }
    }
  }
  return found.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

test("the stated-password scanner agrees with the vector's regexes", () => {
  const alphabets = [
    ["password", "Password", "PASSWORD", "passcode", "mot de passe", "est", "is", "es", "e", "è", "temporaire", "lautet", "passwort", ":", "\uff1a", "=", "-", "\u2013", " ", " ", "\t", "\n", "\n\n", '"', "'", "\u00ab", ".", ",", ")", "Xy7kq2Lm", "XyKqLmPz", "abc", "12", "9", "A", "x", "//", "https://", "é", "\u0130", "for", "Acme", "will be", "\u17d6", "\u055d", "jelszava", "şifreniz", "'dir"],
    ["パスワード", "は", "密码", "是", "为", "비밀번호", "는", "입니다", "รหัสผ่าน", "คือ", "：", " ", "\n", "Xy7kq2Lm", "AbCdEfGh", "1", "x", "。", "「", "」", "-"],
    ["şifre", "ŞİFRE", "hasło", "to", "jest", "senha", "é", "contraseña", "es", "पासवर्ड", "है", "كلمة المرور", "هي", "Xy7kq2Lm", "123456", " ", "\n", ":", "a", "Z", "\u200b"],

    ["PIN", "pin", "Spin", "PIN码", "暗証番号", "code PIN", "is", "is now", "has been reset to", "was", "lautet", "wurde auf", "Passwort", "password", "已重置为", "密码", "는 이제", "비밀번호", "אופסה ל-", "סיסמה", "4821", "48213579", "123456789", "482", "Xy7kq2Lm", "a", " ", " ", "\n", "\n\n", "\r\n", "\r", "\u2028", "\u2029", ":", ".", "-", "set to", "is set to", "changed to"],
  ];
  let seed = 4242;
  const pick = (n) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) % n;
  };
  let read = 0;
  for (const bits of alphabets) {
    for (let t = 0; t < 30_000; t++) {
      let s = "";
      for (let n = 1 + pick(14); n > 0; n--) s += bits[pick(bits.length)];
      const ref = statedReference(s);
      read += ref.length;
      assert.deepEqual(statedPasswords(s), ref, JSON.stringify(s));
    }
  }
  assert.ok(read > 3000, `${read} stated passwords read`);
});

test("a long page of password words stays one pass", () => {
  const n = 400_000;
  const pages = [
    "password=".repeat(n / 9),
    "password ".repeat(n / 9) + "Xy7kq2Lm",
    "password:\n\n".repeat(n / 11),
    "Password\n" + "\n".repeat(n) + "Xy7kq2Lm",
    "password " + "a".repeat(n) + "1",
    "password is ".repeat(n / 12) + "Xy7kq2Lm",
    "mot de passe temporaire est ".repeat(n / 28),
    "パスワードは".repeat(n / 6) + "Xy7kq2Lm",
    "password " + "Xy7kq2Lm.".repeat(n / 9),
    // Labelled values, then credential addresses: each address looks for a label it runs out of.
    "password=abcd1234 ".repeat(18_500) + "https://x.test/a?token=AbC123def456 ".repeat(18_500),
    "api_key: hunter2!https://x.test/a?token=AbC123def456 ".repeat(19_000),
  ];
  for (const page of pages) {
    const t0 = performance.now();
    maskText(page, "");
    const ms = performance.now() - t0;
    assert.ok(ms < 3000, `${ms.toFixed(0)} ms for ${JSON.stringify(page.slice(0, 30))}…`);
  }
});
