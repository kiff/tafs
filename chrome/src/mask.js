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
  const CREDENTIAL_PARAMS = /^(token|access_token|id_token|refresh_token|auth|authorization|code|state|signature|sig|key|api_key|apikey|password|pass|passcode|pwd|pw|pin|secret|session|sessionid|sid|otp|x-amz-signature|x-amz-credential|x-goog-signature)$/i;
  // And one whose name carries a credential word anywhere in it (reset_token, jwt, x_api_key, client_secret,
  // code_verifier, SAMLResponse): planque's `credentialInName` (internal/browser) matches the same.
  const CREDENTIAL_IN_NAME = /((?:^|[_-])key(?:$|[_-])|magic|bearer|refresh|hmac|hash|token|secret|passw(or)?d|jwt|api[_-]?key|auth[_-]?(key|code)|private[_-]?key|verifier|ticket|saml|credential|nonce|login[_-]?hash|signature|session|otp)/i;
  // A fragment that carries a token is dropped whole.
  const CREDENTIAL_FRAGMENT = /(access_token|id_token|token|code)=/i;

  /** Whether a parameter's name is a credential's: the whole name, or any one of its words (client.key, data[key], accessKey,
   *  resetCode), is one of the exact names, or a credential word is anywhere in it. planque's `credentialName` matches. */
  function credentialName(name) {
    if (CREDENTIAL_PARAMS.test(name) || CREDENTIAL_IN_NAME.test(name)) return true;
    // Words where a small letter or digit meets a capital (accessKey), an acronym meets a word (SSHKey), a letter meets a
    // digit (key2), and on anything but a letter or digit.
    const spaced = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").replace(/([A-Za-z])([0-9])/g, "$1 $2");
    return spaced.split(/[^A-Za-z0-9]+/).some((w) => w && CREDENTIAL_PARAMS.test(w));
  }

  /** A raw query with each credential parameter's value masked: pairs split on & and on ; (which some servers read as
   *  &), every other pair kept as written, and a name that doesn't decode masked too. */
  function maskQuery(raw) {
    return raw.replace(/[^&;]+/g, (pair) => {
      const eq = pair.indexOf("=");
      if (eq < 0) return pair;
      const name = pair.slice(0, eq);
      let plain;
      try {
        plain = decodeURIComponent(name.replace(/\+/g, " "));
      } catch {
        plain = null;
      }
      if (plain === null || credentialName(plain)) return `${name}=${encodeURIComponent(MASK)}`;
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
  const slug = (seg) => seg.split(/[-_]/).filter(Boolean).every((p) => PATH_WORD.test(p));
  const PATH_EXT = /^(.+?)(?:\.[A-Za-z0-9]{1,5}){1,2}$/;

  function pathKey(seg, prev) {
    if (PATH_JWT.test(seg)) return true;
    // A key with a file's extension (<key>.pdf) is still a key.
    const ext = PATH_EXT.exec(seg);
    if (ext) seg = ext[1];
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

  /** A raw path with each segment that reads as a key masked whole, and each credential matrix parameter's value masked
   *  (/p;jsessionid=…), as a query's is. A segment that doesn't decode is masked too. */
  function maskPath(raw) {
    let prev = "";
    return raw
      .split("/")
      .map((seg) => {
        const semi = seg.indexOf(";");
        let name = semi < 0 ? seg : seg.slice(0, semi);
        let plain;
        try {
          plain = decodeURIComponent(name);
        } catch {
          plain = null;
        }
        if (plain === null || pathKey(plain, prev)) name = encodeURIComponent(MASK);
        prev = plain ?? "";
        return semi < 0 ? name : name + ";" + maskQuery(seg.slice(semi + 1));
      })
      .join("/");
  }

  /** A link's URL with any user info removed and each credential parameter's value masked, in the query and in a
   *  fragment that holds parameters (`#/reset?key=…`, `#state=…`); a fragment carrying a token is dropped. "" when it
   *  isn't https. planque's `MaskURL` answers the same, case for case (vectors/url-mask.json). */
  function maskURL(raw) {
    const cut = String(raw).indexOf("#");
    const base = cut < 0 ? String(raw) : String(raw).slice(0, cut);
    const frag = cut < 0 ? null : String(raw).slice(cut + 1);
    let u;
    try {
      u = new URL(base);
    } catch {
      return "";
    }
    if (u.protocol !== "https:") return "";
    let out = `${u.protocol}//${u.host}${maskPath(u.pathname)}${u.search ? "?" + maskQuery(u.search.slice(1)) : ""}`;
    if (frag && !CREDENTIAL_FRAGMENT.test(frag)) {
      // A fragment route (#/reset/<key>, #!/reset/<key>, #reset/<key>?x=…) is masked as a path, and its query as a query.
      const q = frag.indexOf("?");
      let route = q < 0 ? frag : frag.slice(0, q);
      const isRoute = route.includes("/") && !route.includes("=");
      if (isRoute) route = route.startsWith("!") ? "!" + maskPath(route.slice(1)) : maskPath(route);
      if (q >= 0) out += "#" + route + "?" + maskQuery(frag.slice(q + 1));
      else if (frag.includes("=") && !isRoute) out += "#" + maskQuery(frag);
      else out += "#" + route;
    }
    return out;
  }

  root.TafsMask = { maskText, maskCodes, maskURL, secretSpans, luhn, MASK };
})(globalThis);
