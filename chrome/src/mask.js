// What never leaves the page as read (docs/chrome.md, "Masking"): card numbers, secrets and one-time codes written in the page's text, and
// credential parameters in its links. planque masks again whatever the extension sends (internal/browser Mask).
//
// No import or export here: the content script loads this file as a classic script before page.js, and the service worker
// and the tests import it as a module. Either way it sets `globalThis.TafsMask`.

(function (root) {
  // A run of digit groups, one separator between two groups: a space, dot or dash as a card number is written, or a tab,
  // slash or underscore, as it might be rewritten to slip past a check. No length limit and no word boundary, so a card
  // number with other digits or letters next to it is still inside one run (cardSpans). planque's MaskText reads the same.
  const DIGIT_RUN = /\d+(?:[ .\-/_\t]\d+)*/g;

  /** Digit groups of these lengths are how a card number is written: one of 13 to 19, 4-4-4-4 (with a 1-3 tail), 4-6-5, 4-6-4. */
  function cardShaped(lengths) {
    const n = lengths.length;
    if (n === 1) return lengths[0] >= 13 && lengths[0] <= 19;
    if (n === 3) return lengths[0] === 4 && lengths[1] === 6 && (lengths[2] === 5 || lengths[2] === 4);
    if (n === 4 || n === 5) return lengths.slice(0, 4).every((l) => l === 4) && (n === 4 || (lengths[4] >= 1 && lengths[4] <= 3));
    return false;
  }

  /**
   * The card numbers in one run of digit groups, as [start, end] offsets in the run, each with its digits: the whole run when
   * it is 13 to 19 digits passing Luhn (a separator between any two digits included), else, inside it, each stretch of whole
   * groups shaped like a card number that passes Luhn, longest first. Prices, phone numbers and dates (groups of one to three
   * digits) are never checked stretch by stretch, so they stay as written.
   */
  function cardSpans(run) {
    const groups = [];
    for (const m of run.matchAll(/\d+/g)) groups.push([m.index, m.index + m[0].length]);
    const all = groups.map(([a, b]) => run.slice(a, b)).join("");
    if (all.length >= 13 && all.length <= 19 && luhn(all)) return [[0, run.length, all]];
    const spans = [];
    for (let i = 0; i < groups.length; ) {
      let found = false;
      // A card-shaped stretch is at most five groups, so each start costs a bounded check however long the run is.
      for (let j = Math.min(i + 4, groups.length - 1); j >= i; j--) {
        const part = groups.slice(i, j + 1);
        const digits = part.map(([a, b]) => run.slice(a, b)).join("");
        if (!cardShaped(part.map(([a, b]) => b - a)) || !luhn(digits)) continue;
        spans.push([groups[i][0], groups[j][1], digits]);
        i = j + 1;
        found = true;
        break;
      }
      if (!found) i++;
    }
    return spans;
  }

  function luhn(digits) {
    let sum = 0;
    let double = false;
    for (let i = digits.length - 1; i >= 0; i--) {
      let d = digits.charCodeAt(i) - 48;
      if (double) {
        d *= 2;
        if (d > 9) d -= 9;
      }
      sum += d;
      double = !double;
    }
    return sum % 10 === 0;
  }

  const MASK = "[masked]";

  // Secrets by their shape: keys and tokens services write in a known form.
  const SHAPES = [
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, // JWT
    /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g, // Stripe
    /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}\b/g, // model providers
    /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b/g,
    /\bgithub_pat_[A-Za-z0-9_]{40,}\b/g,
    /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g, // Slack
    /\bAKIA[0-9A-Z]{16}\b/g, // AWS access key id
    /\bAIza[0-9A-Za-z_-]{35}\b/g, // Google API key
    /\bglpat-[A-Za-z0-9_-]{20,}\b/g,
  ];

  // A labelled value: "password: hunter2", "api_key=…", "Bearer …". The label stays; the value goes.
  // A label needs ":" or "=" after it, so prose ("password incorrect") stays as it is.
  const LABELLED = /\b(password|passwd|pwd|passcode|pin|secret|client[_ -]?secret|api[_ -]?key|access[_ -]?key|access[_ -]?token|refresh[_ -]?token|auth[_ -]?token|token|cookie|session[_ -]?id)(\s*[:=]\s*)("[^"\n]{4,}"|'[^'\n]{4,}'|[^\s"',;<>]{4,})/gi;
  const BEARER = /\b(Bearer\s+)[A-Za-z0-9._~+/-]{10,}=*/g;

  // A one-time code written in the page's text ("Your verification code is 482913", "123456 is your login code", "votre
  // code est 4821", "tu código es 4821", "Ihr Code lautet 4821"): the digits go, the words stay. A code is 4 to 8 digits, or
  // two groups of 3 or 4 joined by a space (a non-breaking or thin one too) or a dash. A postal, order or promo code stays. tafs cloud masks the same in a
  // page Coach reads (runtime/src/cloud/page-codes.ts): the cases in runtime/test/fixtures/one-time-codes.json hold both.
  const CODE_DIGITS = "(?<!\\d)(\\d{3,4}[ \\u00a0\\u2009\\u202f-]\\d{3,4}|\\d{4,8})(?!\\d)";
  const CODE_NAMED = "(?:verification|security|confirmation|authentication|login|log-in|sign-in|signin|one-time|one time|access|2fa|mfa|otp)\\s+code" +
    "|one-time\\s+password|otp|passcode|code\\s+(?:de\\s+(?:vérification|verification|confirmation|sécurité|securite|connexion|validation)|à\\s+usage\\s+unique)" +
    "|código\\s+de\\s+(?:verificación|verificacion|confirmación|confirmacion|seguridad|acceso|validación|validacion|un\\s+solo\\s+uso)" +
    "|(?:bestätigungs|verifizierungs|sicherheits|anmelde|einmal|authentifizierungs)code";
  const CODE_OTHER = "(?<!\\b(?:postal|zip|post|area|country|promo|discount|coupon|gift|tracking|product|error|status|order|source|tax|reference|ref)\\s)";
  const CODE_WORD = "(?:code|código|codigo)";
  const CODES = [
    // A code named for what it is, then the digits within a few words, on its line or the next: "verification code for Acme: 482913".
    new RegExp(`(\\b(?:${CODE_NAMED})\\b[^\\d]{0,40}?)${CODE_DIGITS}`, "giu"),
    // A bare "code" only with "is" or ":" right after it: "your code is 4821", "code: 4821".
    new RegExp(`(\\b(?:(?:your|votre|ton|tu|su|ihr|dein)\\s+)?${CODE_OTHER}${CODE_WORD}\\s*(?:(?:is|est|es|ist|lautet)\\s*:?|[:=])\\s*)${CODE_DIGITS}`, "giu"),
  ];
  // The digits first: "482913 is your Acme verification code", "G-482913 est votre code".
  const CODE_FIRST = new RegExp(`${CODE_DIGITS}(?=\\s+(?:is|est|es|ist)\\s+(?:your|votre|ton|tu|su|ihr|dein)\\b[^\\n]{0,40}?(?:code|código|codigo|otp|passcode|password)\\b)`, "giu");

  /** Text with each one-time code's digits replaced, its words kept. */
  function maskCodes(text) {
    let out = String(text);
    for (const re of CODES) out = out.replace(re, (all, lead) => lead + MASK);
    return out.replace(CODE_FIRST, MASK);
  }

  /** Text with card numbers cut to their last four digits and secrets by shape or label replaced. */
  function maskText(text) {
    if (!text) return text || "";
    let out = String(text).replace(DIGIT_RUN, (run) => {
      let masked = "";
      let at = 0;
      for (const [start, end, digits] of cardSpans(run)) {
        masked += run.slice(at, start) + "•••• " + digits.slice(-4);
        at = end;
      }
      return masked + run.slice(at);
    });
    for (const shape of SHAPES) out = out.replace(shape, MASK);
    out = out.replace(LABELLED, (all, label, sep, value) => (value === MASK ? all : label + sep + MASK));
    out = out.replace(BEARER, (all, lead) => lead + MASK);
    return maskCodes(out);
  }

  // A long run that is probably a key: 32 or more hex digits, or base64 characters with at least one digit in them.
  const LONG_HEX = /\b[A-Fa-f0-9]{32,}\b/g;
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i; // an id, not a key
  const LONG_BASE64 = /[A-Za-z0-9+/_-]{32,}={0,2}/g;

  /**
   * Where in `text` something that must not show in a picture is: `[start, end]` pairs, in order, merged. It is what `maskText`
   * would replace (card numbers that pass the Luhn check, secrets by shape, labelled values, bearer tokens, one-time codes) and, for a picture
   * only, long hex or base64 runs of 32 characters or more.
   */
  function secretSpans(text) {
    const s = String(text || "");
    const found = [];
    const add = (re, from) => {
      for (const m of s.matchAll(re)) {
        const [start, end] = from ? from(m) : [m.index, m.index + m[0].length];
        if (end > start) found.push([start, end]);
      }
    };
    // Each card number inside a run of digit groups (cardSpans), never the run's other digits.
    for (const m of s.matchAll(DIGIT_RUN)) {
      for (const [start, end] of cardSpans(m[0])) found.push([m.index + start, m.index + end]);
    }
    for (const shape of SHAPES) add(shape, null);
    add(LABELLED, (m) => [m.index + m[1].length + m[2].length, m.index + m[0].length]);
    add(BEARER, (m) => [m.index + m[1].length, m.index + m[0].length]);
    for (const re of CODES) add(re, (m) => [m.index + m[1].length, m.index + m[0].length]);
    add(CODE_FIRST, null);
    add(LONG_HEX, null);
    add(LONG_BASE64, (m) => (/[0-9]/.test(m[0]) && !UUID.test(m[0]) ? [m.index, m.index + m[0].length] : [0, 0]));
    found.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged = [];
    for (const span of found) {
      const last = merged[merged.length - 1];
      if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
      else merged.push([span[0], span[1]]);
    }
    return merged;
  }

  // Query parameters that carry a credential, by name, compared after percent-decoding.
  const CREDENTIAL_PARAMS = /^(token|access_token|id_token|refresh_token|auth|authorization|code|state|signature|sig|key|api_key|apikey|password|pass|pwd|secret|session|sessionid|sid|otp|x-amz-signature|x-amz-credential|x-goog-signature)$/i;

  /** A link's URL with the values of credential parameters and any user info removed. "" when it isn't https. */
  function maskURL(raw) {
    let u;
    try {
      u = new URL(raw);
    } catch {
      return "";
    }
    if (u.protocol !== "https:") return "";
    u.username = "";
    u.password = "";
    const params = [...u.searchParams.keys()];
    for (const name of params) {
      if (CREDENTIAL_PARAMS.test(name)) u.searchParams.set(name, MASK);
    }
    if (u.hash && /(access_token|id_token|token|code)=/i.test(u.hash)) u.hash = "";
    return u.href;
  }

  // A field a password is typed into, by the shared rule (vectors/page-look.json `kinds`, the same for the page read, a
  // look, and planque's hosted browser): its type or autocomplete; or, for a field a password can be typed into, that it was
  // ever drawn as a password (a page's show-password toggle), or its words say so: its name, id, aria-label, placeholder,
  // data-elements and label text match the password names, hold a password word, or hold the word for password in any of
  // the apps' languages, anywhere, on a lower-cased copy with every run of spaces as one.
  const PASSWORD_AUTOCOMPLETE = new RegExp("current-password|new-password", "i");
  const PASSWORD_NAMES = new RegExp("passw(or)?d|passwd|pwd|passphrase", "i");
  const PASSWORD_WORDS = ["pass", "pw", "mdp", "motdepasse"];
  const PASSWORD_PHRASES = ["contrasenya", "contraseña", "fjalëkalim", "fjalëkalimi", "geslo", "hasło", "heslo", "jelszó", "kata sandi", "kennwort", "lozinka", "mot de passe", "mật khẩu", "palavra passe", "parol", "parola", "parola d accesso", "parole", "parolă", "parool", "passphrase", "password", "passwort", "salasõna", "senha", "slaptažodis", "wachtwoord", "zaporka", "şifre", "şifrə", "κωδικός πρόσβασης", "συνθηματικό", "лозинка", "нууц үг", "парола", "пароль", "գաղտնաբառ", "סיסמא", "סיסמה", "كلمة السر", "كلمة المرور", "پاس ورڈ", "पासवर्ड", "পাসওয়ার্ড", "รหัสผ่าน", "ລະຫັດຜ່ານ", "პაროლი", "ពាក្យសម្ងាត់", "パスワード", "密码", "密碼", "비밀번호", "암호", "contrasena", "haslo", "sifre"];
  const NO_TYPING = new Set(["checkbox", "radio", "hidden", "submit", "button", "image", "reset", "file", "range", "color"]);

  /** A field's names as words, lower-cased and joined by spaces: split at anything but a letter or a decimal digit, between
   *  a letter and a digit, before a capital after a letter that isn't one, and before the last capital of an acronym a
   *  lower-case letter follows. A mark belongs to the letter before it (the vector's `nameWords`). */
  function wordsOf(text) {
    const cls = (c) => (/[\p{L}\p{M}]/u.test(c) ? 1 : /\p{Nd}/u.test(c) ? 2 : 0);
    const up = (c) => /\p{Lu}/u.test(c);
    const cs = Array.from(String(text || ""));
    const out = [];
    let cur = "";
    let prev = "";
    cs.forEach((c, i) => {
      const k = cls(c);
      if (!k) {
        if (cur) out.push(cur.toLowerCase());
        cur = "";
        return;
      }
      const next = cs[i + 1] ?? "";
      if (cur && (cls(prev) !== k || (k === 1 && up(c) && (!up(prev) || (cls(next) === 1 && !up(next)))))) {
        out.push(cur.toLowerCase());
        cur = "";
      }
      cur += c;
      prev = c;
    });
    if (cur) out.push(cur.toLowerCase());
    return out.join(" ");
  }

  /** A password phrase in Latin, Cyrillic or Greek letters holds where a word starts; any other anywhere in the words. */
  function phraseHeld(words, p) {
    return /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u.test(p) ? (" " + words).includes(" " + p) : words.includes(p);
  }

  /** Whether a field is a password field, by the shared rule (vectors/page-look.json): `a` is its attributes (type,
   *  autocomplete, name, id, aria-label, placeholder, data-elements), its label elements (`labels`, as `el.labels` gives
   *  them) or one label's text (`label`), each read within the bound (`LABELS`), and whether it was ever drawn
   *  as a password (`was_password`). The page read, a look and planque's hosted browser all read a field this way. */
  /** How much label text a field is read by (the vector's `labels`): its first `most` labels in tree order, each its first
   *  `chars` code points, so a page of nested labels costs a bounded read. */
  const LABELS = Object.freeze({ most: 8, chars: 256 });

  /** One label's text, cut to the bound: never more than `LABELS.chars` code points, read without splitting a whole long
   *  string into characters. */
  function labelCut(text) {
    return Array.from(String(text || "").slice(0, 2 * LABELS.chars)).slice(0, LABELS.chars).join("");
  }

  /** The label text of a field's labels (`el.labels`, or any list of label elements): the first `LABELS.most`, each cut. */
  function labelsText(labels) {
    const out = [];
    if (labels) for (let i = 0; i < labels.length && i < LABELS.most; i++) out.push(labelCut(labels[i].textContent));
    return out.join(" ");
  }

  function passwordField(a) {
    const type = String(a.type || "text").toLowerCase();
    if (type === "password" || PASSWORD_AUTOCOMPLETE.test(String(a.autocomplete || ""))) return true;
    if (NO_TYPING.has(type)) return false;
    if (a.was_password === true || a.was_password === "true") return true;
    const pw = ["name", "id", "aria-label", "placeholder", "data-elements"].map((k) => String(a[k] || "")).join(" ") + " " + (a.labels ? labelsText(a.labels) : labelCut(a.label));
    const words = wordsOf(pw);
    return PASSWORD_NAMES.test(pw) || PASSWORD_WORDS.some((w) => (" " + words + " ").includes(" " + w + " ")) ||
      PASSWORD_PHRASES.some((p) => phraseHeld(words, p));
  }

  /** The password lists as written here, for the test that holds them to the vector. */
  const PASSWORD_LISTS = Object.freeze({
    password_autocomplete: PASSWORD_AUTOCOMPLETE.source, password_names: PASSWORD_NAMES.source,
    password_words: PASSWORD_WORDS, password_phrases: PASSWORD_PHRASES,
  });

  root.TafsMask = { maskText, maskCodes, maskURL, secretSpans, luhn, MASK, passwordField, wordsOf, PASSWORD_LISTS, LABELS, labelsText };
})(globalThis);
