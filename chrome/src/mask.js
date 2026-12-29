// What never leaves the page as read (docs/chrome.md, "Masking"): card numbers, secrets and one-time codes written in the page's text, and
// credential parameters in its links. planque masks again whatever the extension sends (internal/browser Mask).
//
// No import or export here: the content script loads this file as a classic script before page.js, and the service worker
// and the tests import it as a module. Either way it sets `globalThis.TafsMask`.

(function (root) {
  // The tables the runs are read by, Unicode 17.0.0's, written out rather than read from the browser's own Unicode
  // version, so the owner's Chrome and planque (internal/browser mask_tables.go) read the same digits and separators whatever
  // version each runs. vectors/card-mask.json holds them too (digit_zeros, separator_ranges), and the tests keep them the same.

  // Each block of Unicode's decimal digits (general category Nd) by its zero: the block is that code point and the nine after
  // it, and a digit's value is its distance from the zero.
  const DIGIT_ZEROS = [
    0x30, 0x660, 0x6F0, 0x7C0, 0x966, 0x9E6, 0xA66, 0xAE6, 0xB66, 0xBE6, 0xC66, 0xCE6, 0xD66, 0xDE6, 0xE50, 0xED0,
    0xF20, 0x1040, 0x1090, 0x17E0, 0x1810, 0x1946, 0x19D0, 0x1A80, 0x1A90, 0x1B50, 0x1BB0, 0x1C40, 0x1C50, 0xA620,
    0xA8D0, 0xA900, 0xA9D0, 0xA9F0, 0xAA50, 0xABF0, 0xFF10, 0x104A0, 0x10D30, 0x10D40, 0x11066, 0x110F0, 0x11136,
    0x111D0, 0x112F0, 0x11450, 0x114D0, 0x11650, 0x116C0, 0x116D0, 0x116DA, 0x11730, 0x118E0, 0x11950, 0x11BF0, 0x11C50,
    0x11D50, 0x11DA0, 0x11DE0, 0x11F50, 0x16130, 0x16A60, 0x16AC0, 0x16B50, 0x16D70, 0x1CCF0, 0x1D7CE, 0x1D7D8, 0x1D7E2,
    0x1D7EC, 0x1D7F6, 0x1E140, 0x1E2F0, 0x1E4F0, 0x1E5F1, 0x1E950, 0x1FBF0,
  ];
  // Every separator, as inclusive ranges: a dot, dash, slash or underscore, whitespace (tab, line feed, vertical tab, form
  // feed, carriage return), any separator (Zs, Zl, Zp), dash (Pd), format character (Cf) or mark (Mn, Mc, Me). None is a digit.
  const SEPARATOR_RANGES = [
    [0x9, 0xD], [0x20, 0x20], [0x2D, 0x2F], [0x5F, 0x5F], [0xA0, 0xA0], [0xAD, 0xAD], [0x300, 0x36F], [0x483, 0x489],
    [0x58A, 0x58A], [0x591, 0x5BF], [0x5C1, 0x5C2], [0x5C4, 0x5C5], [0x5C7, 0x5C7], [0x600, 0x605], [0x610, 0x61A],
    [0x61C, 0x61C], [0x64B, 0x65F], [0x670, 0x670], [0x6D6, 0x6DD], [0x6DF, 0x6E4], [0x6E7, 0x6E8], [0x6EA, 0x6ED],
    [0x70F, 0x70F], [0x711, 0x711], [0x730, 0x74A], [0x7A6, 0x7B0], [0x7EB, 0x7F3], [0x7FD, 0x7FD], [0x816, 0x819],
    [0x81B, 0x823], [0x825, 0x827], [0x829, 0x82D], [0x859, 0x85B], [0x890, 0x891], [0x897, 0x89F], [0x8CA, 0x903],
    [0x93A, 0x93C], [0x93E, 0x94F], [0x951, 0x957], [0x962, 0x963], [0x981, 0x983], [0x9BC, 0x9BC], [0x9BE, 0x9C4],
    [0x9C7, 0x9C8], [0x9CB, 0x9CD], [0x9D7, 0x9D7], [0x9E2, 0x9E3], [0x9FE, 0x9FE], [0xA01, 0xA03], [0xA3C, 0xA3C],
    [0xA3E, 0xA42], [0xA47, 0xA48], [0xA4B, 0xA4D], [0xA51, 0xA51], [0xA70, 0xA71], [0xA75, 0xA75], [0xA81, 0xA83],
    [0xABC, 0xABC], [0xABE, 0xAC5], [0xAC7, 0xAC9], [0xACB, 0xACD], [0xAE2, 0xAE3], [0xAFA, 0xAFF], [0xB01, 0xB03],
    [0xB3C, 0xB3C], [0xB3E, 0xB44], [0xB47, 0xB48], [0xB4B, 0xB4D], [0xB55, 0xB57], [0xB62, 0xB63], [0xB82, 0xB82],
    [0xBBE, 0xBC2], [0xBC6, 0xBC8], [0xBCA, 0xBCD], [0xBD7, 0xBD7], [0xC00, 0xC04], [0xC3C, 0xC3C], [0xC3E, 0xC44],
    [0xC46, 0xC48], [0xC4A, 0xC4D], [0xC55, 0xC56], [0xC62, 0xC63], [0xC81, 0xC83], [0xCBC, 0xCBC], [0xCBE, 0xCC4],
    [0xCC6, 0xCC8], [0xCCA, 0xCCD], [0xCD5, 0xCD6], [0xCE2, 0xCE3], [0xCF3, 0xCF3], [0xD00, 0xD03], [0xD3B, 0xD3C],
    [0xD3E, 0xD44], [0xD46, 0xD48], [0xD4A, 0xD4D], [0xD57, 0xD57], [0xD62, 0xD63], [0xD81, 0xD83], [0xDCA, 0xDCA],
    [0xDCF, 0xDD4], [0xDD6, 0xDD6], [0xDD8, 0xDDF], [0xDF2, 0xDF3], [0xE31, 0xE31], [0xE34, 0xE3A], [0xE47, 0xE4E],
    [0xEB1, 0xEB1], [0xEB4, 0xEBC], [0xEC8, 0xECE], [0xF18, 0xF19], [0xF35, 0xF35], [0xF37, 0xF37], [0xF39, 0xF39],
    [0xF3E, 0xF3F], [0xF71, 0xF84], [0xF86, 0xF87], [0xF8D, 0xF97], [0xF99, 0xFBC], [0xFC6, 0xFC6], [0x102B, 0x103E],
    [0x1056, 0x1059], [0x105E, 0x1060], [0x1062, 0x1064], [0x1067, 0x106D], [0x1071, 0x1074], [0x1082, 0x108D],
    [0x108F, 0x108F], [0x109A, 0x109D], [0x135D, 0x135F], [0x1400, 0x1400], [0x1680, 0x1680], [0x1712, 0x1715],
    [0x1732, 0x1734], [0x1752, 0x1753], [0x1772, 0x1773], [0x17B4, 0x17D3], [0x17DD, 0x17DD], [0x1806, 0x1806],
    [0x180B, 0x180F], [0x1885, 0x1886], [0x18A9, 0x18A9], [0x1920, 0x192B], [0x1930, 0x193B], [0x1A17, 0x1A1B],
    [0x1A55, 0x1A5E], [0x1A60, 0x1A7C], [0x1A7F, 0x1A7F], [0x1AB0, 0x1ADD], [0x1AE0, 0x1AEB], [0x1B00, 0x1B04],
    [0x1B34, 0x1B44], [0x1B6B, 0x1B73], [0x1B80, 0x1B82], [0x1BA1, 0x1BAD], [0x1BE6, 0x1BF3], [0x1C24, 0x1C37],
    [0x1CD0, 0x1CD2], [0x1CD4, 0x1CE8], [0x1CED, 0x1CED], [0x1CF4, 0x1CF4], [0x1CF7, 0x1CF9], [0x1DC0, 0x1DFF],
    [0x2000, 0x2015], [0x2028, 0x202F], [0x205F, 0x2064], [0x2066, 0x206F], [0x20D0, 0x20F0], [0x2CEF, 0x2CF1],
    [0x2D7F, 0x2D7F], [0x2DE0, 0x2DFF], [0x2E17, 0x2E17], [0x2E1A, 0x2E1A], [0x2E3A, 0x2E3B], [0x2E40, 0x2E40],
    [0x2E5D, 0x2E5D], [0x3000, 0x3000], [0x301C, 0x301C], [0x302A, 0x3030], [0x3099, 0x309A], [0x30A0, 0x30A0],
    [0xA66F, 0xA672], [0xA674, 0xA67D], [0xA69E, 0xA69F], [0xA6F0, 0xA6F1], [0xA802, 0xA802], [0xA806, 0xA806],
    [0xA80B, 0xA80B], [0xA823, 0xA827], [0xA82C, 0xA82C], [0xA880, 0xA881], [0xA8B4, 0xA8C5], [0xA8E0, 0xA8F1],
    [0xA8FF, 0xA8FF], [0xA926, 0xA92D], [0xA947, 0xA953], [0xA980, 0xA983], [0xA9B3, 0xA9C0], [0xA9E5, 0xA9E5],
    [0xAA29, 0xAA36], [0xAA43, 0xAA43], [0xAA4C, 0xAA4D], [0xAA7B, 0xAA7D], [0xAAB0, 0xAAB0], [0xAAB2, 0xAAB4],
    [0xAAB7, 0xAAB8], [0xAABE, 0xAABF], [0xAAC1, 0xAAC1], [0xAAEB, 0xAAEF], [0xAAF5, 0xAAF6], [0xABE3, 0xABEA],
    [0xABEC, 0xABED], [0xFB1E, 0xFB1E], [0xFE00, 0xFE0F], [0xFE20, 0xFE2F], [0xFE31, 0xFE32], [0xFE58, 0xFE58],
    [0xFE63, 0xFE63], [0xFEFF, 0xFEFF], [0xFF0D, 0xFF0D], [0xFFF9, 0xFFFB], [0x101FD, 0x101FD], [0x102E0, 0x102E0],
    [0x10376, 0x1037A], [0x10A01, 0x10A03], [0x10A05, 0x10A06], [0x10A0C, 0x10A0F], [0x10A38, 0x10A3A],
    [0x10A3F, 0x10A3F], [0x10AE5, 0x10AE6], [0x10D24, 0x10D27], [0x10D69, 0x10D6E], [0x10EAB, 0x10EAD],
    [0x10EFA, 0x10EFF], [0x10F46, 0x10F50], [0x10F82, 0x10F85], [0x11000, 0x11002], [0x11038, 0x11046],
    [0x11070, 0x11070], [0x11073, 0x11074], [0x1107F, 0x11082], [0x110B0, 0x110BA], [0x110BD, 0x110BD],
    [0x110C2, 0x110C2], [0x110CD, 0x110CD], [0x11100, 0x11102], [0x11127, 0x11134], [0x11145, 0x11146],
    [0x11173, 0x11173], [0x11180, 0x11182], [0x111B3, 0x111C0], [0x111C9, 0x111CC], [0x111CE, 0x111CF],
    [0x1122C, 0x11237], [0x1123E, 0x1123E], [0x11241, 0x11241], [0x112DF, 0x112EA], [0x11300, 0x11303],
    [0x1133B, 0x1133C], [0x1133E, 0x11344], [0x11347, 0x11348], [0x1134B, 0x1134D], [0x11357, 0x11357],
    [0x11362, 0x11363], [0x11366, 0x1136C], [0x11370, 0x11374], [0x113B8, 0x113C0], [0x113C2, 0x113C2],
    [0x113C5, 0x113C5], [0x113C7, 0x113CA], [0x113CC, 0x113D0], [0x113D2, 0x113D2], [0x113E1, 0x113E2],
    [0x11435, 0x11446], [0x1145E, 0x1145E], [0x114B0, 0x114C3], [0x115AF, 0x115B5], [0x115B8, 0x115C0],
    [0x115DC, 0x115DD], [0x11630, 0x11640], [0x116AB, 0x116B7], [0x1171D, 0x1172B], [0x1182C, 0x1183A],
    [0x11930, 0x11935], [0x11937, 0x11938], [0x1193B, 0x1193E], [0x11940, 0x11940], [0x11942, 0x11943],
    [0x119D1, 0x119D7], [0x119DA, 0x119E0], [0x119E4, 0x119E4], [0x11A01, 0x11A0A], [0x11A33, 0x11A39],
    [0x11A3B, 0x11A3E], [0x11A47, 0x11A47], [0x11A51, 0x11A5B], [0x11A8A, 0x11A99], [0x11B60, 0x11B67],
    [0x11C2F, 0x11C36], [0x11C38, 0x11C3F], [0x11C92, 0x11CA7], [0x11CA9, 0x11CB6], [0x11D31, 0x11D36],
    [0x11D3A, 0x11D3A], [0x11D3C, 0x11D3D], [0x11D3F, 0x11D45], [0x11D47, 0x11D47], [0x11D8A, 0x11D8E],
    [0x11D90, 0x11D91], [0x11D93, 0x11D97], [0x11EF3, 0x11EF6], [0x11F00, 0x11F01], [0x11F03, 0x11F03],
    [0x11F34, 0x11F3A], [0x11F3E, 0x11F42], [0x11F5A, 0x11F5A], [0x13430, 0x13440], [0x13447, 0x13455],
    [0x1611E, 0x1612F], [0x16AF0, 0x16AF4], [0x16B30, 0x16B36], [0x16F4F, 0x16F4F], [0x16F51, 0x16F87],
    [0x16F8F, 0x16F92], [0x16FE4, 0x16FE4], [0x16FF0, 0x16FF1], [0x1BC9D, 0x1BC9E], [0x1BCA0, 0x1BCA3],
    [0x1CF00, 0x1CF2D], [0x1CF30, 0x1CF46], [0x1D165, 0x1D169], [0x1D16D, 0x1D182], [0x1D185, 0x1D18B],
    [0x1D1AA, 0x1D1AD], [0x1D242, 0x1D244], [0x1DA00, 0x1DA36], [0x1DA3B, 0x1DA6C], [0x1DA75, 0x1DA75],
    [0x1DA84, 0x1DA84], [0x1DA9B, 0x1DA9F], [0x1DAA1, 0x1DAAF], [0x1E000, 0x1E006], [0x1E008, 0x1E018],
    [0x1E01B, 0x1E021], [0x1E023, 0x1E024], [0x1E026, 0x1E02A], [0x1E08F, 0x1E08F], [0x1E130, 0x1E136],
    [0x1E2AE, 0x1E2AE], [0x1E2EC, 0x1E2EF], [0x1E4EC, 0x1E4EF], [0x1E5EE, 0x1E5EF], [0x1E6E3, 0x1E6E3],
    [0x1E6E6, 0x1E6E6], [0x1E6EE, 0x1E6EF], [0x1E6F5, 0x1E6F5], [0x1E8D0, 0x1E8D6], [0x1E944, 0x1E94A],
    [0xE0001, 0xE0001], [0xE0020, 0xE007F], [0xE0100, 0xE01EF],
  ];

  // A run of digit groups, one to three separators between two groups (SEPARATOR_RANGES: a space, dot or dash as a card
  // number is written; a no-break, narrow no-break, thin or ideographic space as French and other typesetting writes one; a
  // line break, a zero-width or bidi character, a soft hyphen, any dash or a combining mark, as a page might write one to slip
  // past a check). A digit is any of Unicode's decimal digits (DIGIT_ZEROS: ASCII, fullwidth, Arabic-Indic, Devanagari and the
  // rest). No length limit and no word boundary, so a card number with other digits or letters next to it is still inside one
  // run (cardSpans). The separators are bounded and never a digit, so a run is read in one pass. planque's MaskText reads the
  // same runs, and both are checked against vectors/card-mask.json.
  const hex = (cp) => `\\u{${cp.toString(16)}}`;
  const DIGIT_CLASS = `[${DIGIT_ZEROS.map((z) => `${hex(z)}-${hex(z + 9)}`).join("")}]`;
  const SEPARATOR_CLASS = `[${SEPARATOR_RANGES.map(([a, b]) => `${hex(a)}-${hex(b)}`).join("")}]`;
  const DIGIT_RUN = new RegExp(`${DIGIT_CLASS}+(?:${SEPARATOR_CLASS}{1,3}${DIGIT_CLASS}+)*`, "gu");
  const DIGITS = new RegExp(`${DIGIT_CLASS}+`, "gu");

  /** A code point's value when it's a decimal digit (DIGIT_ZEROS), else -1. */
  function digitOf(cp) {
    if (cp >= 48 && cp <= 57) return cp - 48;
    // The last block whose zero is at or before cp.
    let lo = 0;
    let hi = DIGIT_ZEROS.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (DIGIT_ZEROS[mid] <= cp) lo = mid + 1;
      else hi = mid;
    }
    return lo > 0 && cp - DIGIT_ZEROS[lo - 1] <= 9 ? cp - DIGIT_ZEROS[lo - 1] : -1;
  }

  /** Digits as ASCII, each by its value, so a card number's Luhn check and the last four shown are the same in any digits. */
  function ascii(digits) {
    let out = "";
    for (const d of digits) out += String.fromCharCode(48 + digitOf(d.codePointAt(0)));
    return out;
  }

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
    // Each group once: where it is, and its digits as ASCII.
    const groups = [];
    let count = 0;
    for (const m of run.matchAll(DIGITS)) {
      groups.push([m.index, m.index + m[0].length, ascii(m[0])]);
      count += groups[groups.length - 1][2].length;
    }
    // The whole run is read as one number only when it can be a card's: 13 to 19 digits.
    if (count >= 13 && count <= 19) {
      const all = groups.map((g) => g[2]).join("");
      if (luhn(all)) return [[0, run.length, all]];
    }
    const spans = [];
    for (let i = 0; i < groups.length; ) {
      let found = false;
      // A card-shaped stretch is at most five groups, so each start costs a bounded check however long the run is.
      for (let j = Math.min(i + 4, groups.length - 1); j >= i; j--) {
        const lengths = [];
        let digits = "";
        for (let k = i; k <= j; k++) {
          lengths.push(groups[k][2].length);
          digits += groups[k][2];
        }
        if (!cardShaped(lengths) || !luhn(digits)) continue;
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
  // The mask as an address carries it, in a query or a fragment: already masked, never masked again.
  const MASK_IN_ADDRESS = encodeURIComponent(MASK);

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
  // The label is a word, read case-insensitively, alone or ending an env-style name whose parts (letters and digits, any
  // of them empty) are each followed by _ (AWS_SECRET_ACCESS_KEY, DB_PASS, Authentication__Google__ClientSecret,
  // _PASSWORD), or ending a camelCase name: the word's first letter upper case, after letters and digits (dbPassword,
  // DBPassword, JWTSecret, IDToken); before pin and pwd, ones with a lower case letter among them (MaxPin, dbPwd), so
  // SPIN= isn't S and PIN. A bare "pass" only ends an env-style name.
  const LABEL_WORDS = "password|passwd|pwd|passcode|pin|secret[_ -]?access[_ -]?key|secret[_ -]?key|private[_ -]?key|secret|client[_ -]?secret|api[_ -]?key|access[_ -]?key|access[_ -]?token|refresh[_ -]?token|auth[_ -]?token|token|cookie|session[_ -]?id";
  // Found at the label word, then the name is read back to its start: one pass, with no bound on the name's parts or their
  // length (a bound that ended the match would leave the value showing).
  // Read with Unicode case folding, as planque reads it: the long s (ſ) is an s and the Kelvin sign (K) a k in the word;
  // a camelCase start stays ASCII, and a name right after ſ or K isn't one.
  const LABEL_AT = new RegExp(`(${LABEL_WORDS}|pass)(\\s*[:=]\\s*)`, "giu");
  const NAME_CHAR = /[A-Za-z0-9_]/;
  const FOLDS_ASCII = /[\u017f\u212a]/;
  const labelWord = (w) => w.toLowerCase().replace(/\u017f/g, "s");
  const CAMEL_CHAR = /[A-Za-z0-9]/;
  const SHORT_WORDS = new Set(["pin", "pwd"]);
  const VALUE_STOP = /[\s"',;<>]/;

  /** Each labelled value in `s`: { from, name, sep, value, valueFrom, to }. The value is "quoted" or 'quoted' (4 or more
   *  characters, on one line) or a run of 4 or more up to whitespace, a quote , ; or <>. It is read only once the label is
   *  taken, so a label that isn't one (a bare "pass", a word inside a word) leaves what follows it to be read again. */
  function labelled(s) {
    const found = [];
    const closing = { '"': -1, "'": -1 }; // the last closing quote (or newline) found for each quote, so each is looked for once
    const valueEnd = (i) => {
      const q = s[i];
      if (q === '"' || q === "'") {
        if (closing[q] <= i) {
          let j = i + 1;
          while (j < s.length && s[j] !== q && s[j] !== "\n") j++;
          closing[q] = j;
        }
        const j = closing[q];
        if (!(s[j] === q && j - i - 1 >= 4)) return -1;
        // Characters glued to the closing quote ("Xy7kq2Lm"48219375) are the value's too, to the next stop.
        let k = j + 1;
        while (k < s.length && !VALUE_STOP.test(s[k])) k++;
        return k;
      }
      let j = i;
      while (j < s.length && !VALUE_STOP.test(s[j])) j++;
      return j - i >= 4 ? j : -1;
    };
    const re = new RegExp(LABEL_AT.source, LABEL_AT.flags);
    let m;
    while ((m = re.exec(s))) {
      let from = m.index;
      let taken = true;
      if (from > 0 && CAMEL_CHAR.test(s[from - 1])) {
        // The end of a camelCase name: the word's first letter upper case, after a start with a lower case letter.
        while (from > 0 && CAMEL_CHAR.test(s[from - 1])) from--;
        const word = labelWord(m[1]);
        taken = word !== "pass" && /[A-Z]/.test(m[1][0]) && (!SHORT_WORDS.has(word) || /[a-z]/.test(s.slice(from, m.index)));
        // A camelCase start after ſ or K: neither starts a name nor ends an env-style part.
        if (from > 0 && FOLDS_ASCII.test(s[from - 1])) taken = false;
      } else if (from > 0 && FOLDS_ASCII.test(s[from - 1])) taken = false;
      else if (from === 0 || s[from - 1] !== "_") taken = labelWord(m[1]) !== "pass";
      // An env-style name's parts before it, each followed by _, any of them empty.
      if (taken) while (from > 0 && NAME_CHAR.test(s[from - 1])) from--;
      const valueFrom = m.index + m[0].length;
      const to = taken ? valueEnd(valueFrom) : -1;
      if (to < 0) {
        re.lastIndex = m.index + 1;
        continue;
      }
      found.push({ from, name: s.slice(from, m.index + m[1].length), sep: m[2], value: s.slice(valueFrom, to), valueFrom, to });
      re.lastIndex = to;
    }
    return found;
  }
  const addressValue = (v) => v === MASK || v.startsWith(MASK_IN_ADDRESS) || /^https?:\/\//i.test(v);
  const BEARER = /\b(Bearer\s+)([A-Za-z0-9._~+/-]{10,}=*)/g;
  const AUTH_HEADER = /authorization\s*:\s*$/i;
  const BEARER_LONG = 16;

  // Languages written without spaces between words: their words may be found anywhere, every other one after a non-letter.
  const JOINED_LANGUAGES = Object.freeze(["ar", "he", "ja", "km", "ko", "lo", "th", "ur", "zh-Hans", "zh-Hant"]);

  // A one-time code written in the page's text ("Your verification code is 482913", "123456 is your login code", "votre
  // code est 4821", "認証コード：482913", "رمز التحقق الخاص بك هو ٤٨٢٩١٣"): the digits go, the words stay. tafs cloud masks the
  // same in a page Coach reads (runtime/src/cloud/page-codes.ts), and planque in what its browser shows
  // (internal/browser/codes.go): the cases and each language's words are runtime/test/fixtures/one-time-codes.json's, and
  // the tests keep these the same as its labels (the languages whose native read is still pending are left out).
  //
  // A code is 4 to 8 decimal digits of any script (Unicode's Nd, as DIGIT_ZEROS reads them), or two groups of 3 or 4 joined
  // by a space (a non-breaking or thin one too) or a dash, with no digit just before or after, and no other digit group a
  // dash joins to it (a phone number's "090-1234-5678" stays). It's masked after a phrase that names a one-time code,
  // within 40 characters that hold no digit; after a bare code word joined to it by ":", "：", "=" or the language's "is",
  // with an optional "your" before the word or after it; or, in the languages that write it so, before "is your … code".
  // A word for another kind of code just before the code word (postal, promo, error…) keeps it.
  //
  // A label has no letter or digit just before or after it, a mark or a ZWNJ not counting (so "कोडों:" is the code word with
  // its ending, and "कोडिंग" another word). In a joined script (JOINED_LANGUAGES) a label has no boundary. Case folds as
  // Unicode's simple folding does; a Turkish label's i is also İ, and a word in case_sensitive is matched as written.
  const CODE_LABELS = Object.freeze({
    "ar": { named: ["رمز التحقق", "رمز التأكيد", "رمز الأمان", "رمز الدخول", "رمز التفعيل", "كود التفعيل", "رمز لمرة واحدة", "كلمة مرور لمرة واحدة"], your_after: ["الخاص بك"], word: ["رمز", "رمزك"], is: ["هو"] },
    "bg": { named: ["код за потвърждение", "код за проверка", "код за сигурност", "код за вход", "код за достъп", "еднократен код", "еднократна парола"], your: ["вашият", "твоят"], word: ["код"], is: ["е"], other: ["пощенски", "промоционален"] },
    "ca": { named: ["codi de verificació", "codi de seguretat", "codi de confirmació", "codi d'accés", "codi d'inici de sessió", "codi d'un sol ús", "contrasenya d'un sol ús"], your: ["el vostre", "el teu"], word: ["codi"], is: ["és"] },
    "cs": { named: ["ověřovací kód", "bezpečnostní kód", "potvrzovací kód", "přihlašovací kód", "přístupový kód", "autentizační kód", "jednorázový kód", "jednorázové heslo"], your: ["váš", "tvůj"], word: ["kód"], is: ["je", "zní"], other: ["slevový", "dárkový", "chybový", "poštovní", "sledovací", "promo"] },
    "de": { named: ["bestätigungscode", "verifizierungscode", "sicherheitscode", "anmeldecode", "einmalcode", "authentifizierungscode", "Zugangscode", "Login-Code", "Einmalpasswort", "TAN"], your: ["ihr", "dein", "Ihre", "deine"], word: ["code"], is: ["ist", "lautet"], case_sensitive: ["TAN"] },
    "el": { named: ["κωδικός επαλήθευσης", "κωδικός ασφαλείας", "κωδικός επιβεβαίωσης", "κωδικός σύνδεσης", "κωδικός μίας χρήσης", "κωδικός μιας χρήσης", "εφάπαξ κωδικός"], your_after: ["σας", "σου"], word: ["κωδικός", "κωδικό"], is: ["είναι"] },
    "en": { named: ["verification code", "security code", "confirmation code", "authentication code", "login code", "log-in code", "sign-in code", "signin code", "one-time code", "one time code", "access code", "2fa code", "mfa code", "otp code", "one-time password", "otp", "passcode"], your: ["your"], word: ["code"], is: ["is"], other: ["postal", "zip", "post", "area", "country", "promo", "discount", "coupon", "gift", "tracking", "product", "error", "status", "order", "source", "tax", "reference", "ref"] },
    "es": { named: ["código de verificación", "código de verificacion", "código de confirmación", "código de confirmacion", "código de seguridad", "código de acceso", "código de validación", "código de validacion", "código de un solo uso", "código de inicio de sesión", "contraseña de un solo uso"], your: ["tu", "su"], word: ["código", "codigo"], is: ["es"] },
    "et": { named: ["kinnituskood", "turvakood", "sisselogimiskood", "pääsukood", "autentimiskood", "ühekordne kood", "ühekordne parool"], your: ["teie", "sinu"], word: ["kood"], is: ["on"] },
    "fr": { named: ["code de vérification", "code de verification", "code de confirmation", "code de sécurité", "code de securite", "code de connexion", "code de validation", "code à usage unique", "code d'accès", "code d'authentification", "mot de passe à usage unique"], your: ["votre", "ton"], word: ["code"], is: ["est"] },
    "he": { named: ["קוד אימות", "קוד אבטחה", "קוד אישור", "קוד כניסה", "קוד גישה", "קוד חד-פעמי", "קוד חד פעמי", "סיסמה חד-פעמית"], your_after: ["שלך", "שלכם"], word: ["קוד"], is: ["הוא"] },
    "hi": { named: ["सत्यापन कोड", "सुरक्षा कोड", "पुष्टिकरण कोड", "लॉगिन कोड", "एक्सेस कोड", "वन-टाइम पासवर्ड", "एकबारगी पासवर्ड"], your: ["आपका"], word: ["कोड"] },
    "hr": { named: ["verifikacijski kod", "sigurnosni kod", "kod za potvrdu", "kod za prijavu", "pristupni kod", "jednokratni kod", "jednokratna lozinka"], your: ["vaš", "tvoj"], word: ["kod"], is: ["je", "glasi"], other: ["promotivni", "poštanski", "poklon"] },
    "hu": { named: ["ellenőrző kód", "biztonsági kód", "megerősítő kód", "bejelentkezési kód", "hozzáférési kód", "egyszer használatos kód", "egyszeri jelszó", "ellenőrző kódod", "ellenőrző kódja"], word: ["kód", "kódod", "kódja"], other: ["kedvezmény", "kupon", "ajándék", "hiba", "nyomkövetési"] },
    "id": { named: ["kode verifikasi", "kode keamanan", "kode konfirmasi", "kode masuk", "kode akses", "kode sekali pakai", "kata sandi sekali pakai"], your_after: ["Anda", "kamu"], word: ["kode"], is: ["adalah"] },
    "it": { named: ["codice di verifica", "codice di sicurezza", "codice di conferma", "codice di accesso", "codice di autenticazione", "codice monouso", "codice usa e getta", "password monouso"], your: ["il tuo", "il Suo"], word: ["codice"], is: ["è"] },
    "ja": { named: ["認証コード", "確認コード", "検証コード", "セキュリティコード", "ログインコード", "ワンタイムコード", "ワンタイムパスワード", "ワンタイムパスコード", "認証番号"], word: ["コード"], is: ["は"] },
    "ko": { named: ["인증 코드", "인증코드", "인증번호", "확인 코드", "보안 코드", "로그인 코드", "일회용 코드", "일회용 비밀번호"], your: ["회원님의", "귀하의"], word: ["코드"], is: ["는"], other: ["할인", "쿠폰", "오류"] },
    "lt": { named: ["patvirtinimo kodas", "saugos kodas", "prisijungimo kodas", "prieigos kodas", "autentifikavimo kodas", "vienkartinis kodas", "vienkartinis slaptažodis"], your: ["jūsų", "tavo"], word: ["kodas"], is: ["yra"], other: ["nuolaidos", "pašto", "klaidos", "dovanų", "sekimo", "užsakymo"] },
    "lv": { named: ["verifikācijas kods", "drošības kods", "apstiprinājuma kods", "pieteikšanās kods", "piekļuves kods", "vienreizējais kods", "vienreizējā parole"], your: ["jūsu", "tavs"], word: ["kods"], is: ["ir"], other: ["atlaides", "kļūdas", "pasta", "dāvanu", "izsekošanas"] },
    "mk": { named: ["верификациски код", "безбедносен код", "код за потврда", "код за најава", "код за пристап", "еднократен код", "еднократна лозинка"], your: ["вашиот", "твојот"], word: ["код"], is: ["е", "гласи"], other: ["поштенски", "промотивен"] },
    "nl": { named: ["verificatiecode", "beveiligingscode", "bevestigingscode", "inlogcode", "toegangscode", "authenticatiecode", "eenmalige code", "eenmalig wachtwoord"], your: ["je", "jouw", "uw"], word: ["code"], is: ["is", "luidt"] },
    "pl": { named: ["kod weryfikacyjny", "kod bezpieczeństwa", "kod potwierdzający", "kod potwierdzenia", "kod dostępu", "kod logowania", "kod uwierzytelniający", "kod jednorazowy", "hasło jednorazowe"], your: ["Twój", "twój"], word: ["kod"], is: ["to", "jest", "brzmi"], other: ["rabatowy", "promocyjny", "pocztowy"] },
    "pt": { named: ["código de verificação", "código de segurança", "código de confirmação", "código de acesso", "código de autenticação", "código de utilização única", "palavra-passe de utilização única"], your: ["o seu", "o teu"], word: ["código"], is: ["é"] },
    "pt-BR": { named: ["código de verificação", "código de segurança", "código de confirmação", "código de acesso", "código de autenticação", "código de login", "código de uso único", "senha de uso único"], your: ["seu", "o seu"], word: ["código"], is: ["é"] },
    "ro": { named: ["cod de verificare", "cod de securitate", "cod de confirmare", "cod de autentificare", "cod de acces", "cod unic", "cod de unică folosință", "parolă unică"], your_after: ["dumneavoastră", "tău"], word: ["cod", "codul"], is: ["este", "e"] },
    "sk": { named: ["overovací kód", "bezpečnostný kód", "potvrdzovací kód", "prihlasovací kód", "prístupový kód", "autentifikačný kód", "jednorazový kód", "jednorazové heslo"], your: ["váš", "tvoj"], word: ["kód"], is: ["je", "znie"], other: ["zľavový", "darčekový", "chybový", "poštový", "sledovací", "promo"] },
    "sl": { named: ["potrditvena koda", "varnostna koda", "koda za preverjanje", "koda za prijavo", "dostopna koda", "enkratna koda", "enkratno geslo"], your: ["vaša", "tvoja"], word: ["koda"], is: ["je", "se glasi"], other: ["kuponska", "promocijska", "darilna", "poštna"] },
    "sq": { named: ["kodi i verifikimit", "kodi i sigurisë", "kodi i konfirmimit", "kodi i hyrjes", "kod njëpërdorimësh", "fjalëkalim njëpërdorimësh"], your_after: ["juaj", "yt"], word: ["kodi"], is: ["është"] },
    "sr-Latn": { named: ["verifikacioni kod", "bezbednosni kod", "kod za potvrdu", "kod za prijavu", "pristupni kod", "jednokratni kod", "jednokratna lozinka"], your: ["vaš", "tvoj"], word: ["kod"], is: ["je", "glasi"], other: ["promotivni", "poštanski"] },
    "th": { named: ["รหัสยืนยัน", "รหัสความปลอดภัย", "รหัสเข้าสู่ระบบ", "รหัสใช้ครั้งเดียว", "รหัสผ่านแบบใช้ครั้งเดียว"], your_after: ["ของคุณ"], word: ["รหัส"], is: ["คือ"] },
    "tr": { named: ["doğrulama kodu", "doğrulama kodunuz", "güvenlik kodu", "güvenlik kodunuz", "onay kodu", "onay kodunuz", "giriş kodu", "giriş kodunuz", "tek kullanımlık kod", "tek kullanımlık şifre", "TEK KULLANIMLIK KOD", "TEK KULLANIMLIK ŞİFRE"], word: ["kod", "kodu", "kodunuz"], other: ["indirim", "kupon", "hata", "posta", "takip"] },
    "vi": { named: ["mã xác minh", "mã xác thực", "mã bảo mật", "mã xác nhận", "mã đăng nhập", "mã truy cập", "mã dùng một lần", "mật khẩu dùng một lần"], your_after: ["của bạn"], word: ["mã"], is: ["là"] },
    "zh-Hans": { named: ["验证码", "校验码", "安全码", "确认码", "登录码", "动态码", "一次性密码", "动态密码"], your: ["您的", "你的"], is: ["是", "为"] },
    "zh-Hant": { named: ["驗證碼", "安全碼", "確認碼", "登入碼", "動態碼", "一次性密碼", "動態密碼"], your: ["您的", "你的"], is: ["是", "為"] },
  });
  // Each block of Nd digits, from DIGIT_ZEROS: the zero and the nine after it.
  const CODE_ND = DIGIT_ZEROS.map((z) => `\\u{${z.toString(16)}}-\\u{${(z + 9).toString(16)}}`).join("");
  const CODE_DIGITS = `(?<![${CODE_ND}]|[${CODE_ND}]-)([${CODE_ND}]{3,4}[ \\u00a0\\u2009\\u202f-][${CODE_ND}]{3,4}|[${CODE_ND}]{4,8})(?![${CODE_ND}]|-[${CODE_ND}])`;
  const CODE_LABEL_BEFORE = "(?<![\\p{L}\\p{N}][\\p{M}\\u200c]*)";
  const CODE_LABEL_AFTER = "(?![\\p{M}\\u200c]*[\\p{L}\\p{N}])[\\p{M}\\u200c]*";
  const CODE_TURKIC = ["tr", "az"];
  /** One word of a language's list as a pattern: spaces as any white space, an apostrophe either way, a Turkish i also İ. */
  function codeWord(word, lang) {
    let p = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (CODE_TURKIC.includes(lang)) p = p.replace(/i/g, "[iİ]");
    return p.replace(/\s+/g, "\\s+").replace(/['’]/g, "['’]");
  }
  /** The words of one kind (named, your…) in every language, as one pattern, each with its boundary; null when none. */
  function codeLabel(kind, { folded = true, after = true } = {}) {
    const bounded = [];
    const joined = [];
    for (const [lang, lists] of Object.entries(CODE_LABELS)) {
      const exact = lists.case_sensitive || [];
      for (const w of lists[kind] || []) {
        if (exact.includes(w) === folded) continue;
        (JOINED_LANGUAGES.includes(lang) ? joined : bounded).push(codeWord(w, lang));
      }
    }
    const alt = (ws) => [...new Set(ws)].sort((a, b) => b.length - a.length || (a < b ? -1 : 1)).join("|");
    const parts = [];
    if (bounded.length) parts.push(`${CODE_LABEL_BEFORE}(?:${alt(bounded)})${after ? CODE_LABEL_AFTER : ""}`);
    if (joined.length) parts.push(`(?:${alt(joined)})`);
    return parts.length ? `(?:${parts.join("|")})` : null;
  }
  const CODE_OTHER = `(?<!${codeLabel("other", { after: false })}[\\p{M}\\u200c]*\\s*)`;
  const CODE_YOUR = codeLabel("your");
  const CODE_YOUR_AFTER = codeLabel("your_after");
  const CODE_IS = codeLabel("is");
  const CODE_EXACT = codeLabel("named", { folded: false });
  const CODES = [
    // A code named for what it is, then the digits within a few words, on its line or the next: "verification code for Acme: 482913".
    new RegExp(`(${codeLabel("named")}[^${CODE_ND}]{0,40}?)${CODE_DIGITS}`, "giu"),
    // A bare code word only with "is" or ":" right after it: "your code is 4821", "code: 4821", "הקוד שלך הוא 4821".
    new RegExp(`((?:${CODE_YOUR}\\s+)?${CODE_OTHER}${codeLabel("word")}(?:\\s*${CODE_YOUR_AFTER})?\\s*(?:${CODE_IS}\\s*[:：]?|[:：=])\\s*)${CODE_DIGITS}`, "giu"),
    // A name matched as written ("Ihre TAN lautet 482913", not "Tan 1234").
    ...(CODE_EXACT ? [new RegExp(`(${CODE_EXACT}[^${CODE_ND}]{0,40}?)${CODE_DIGITS}`, "gu")] : []),
  ];
  // The digits first: "482913 is your Acme verification code", "G-482913 est votre code".
  const CODE_FIRST = new RegExp(`${CODE_DIGITS}(?=\\s+(?:is|est|es|ist)\\s+(?:your|votre|ton|tu|su|ihr|dein)\\b[^\\n]{0,40}?(?:code|código|codigo|otp|passcode|password)\\b)`, "giu");

  /** Text with each one-time code's digits replaced, its words kept. */
  function maskCodes(text) {
    let out = String(text);
    for (const re of CODES) out = out.replace(re, (all, lead) => lead + MASK);
    return out.replace(CODE_FIRST, MASK);
  }

  // A secret written in a page's text, read the same by planque (internal/browser MaskShown) and held to
  // vectors/text-secret-mask.json: a private key's PEM block, an address carrying a credential, a known key or token prefix,
  // a JWT, the token-shaped value after Bearer or Basic, an IBAN that passes its check (to its last four), and a bare run
  // of 32 or more key characters only when a credential word is near it. The words are the vector's, written out here
  // because the content script reads no file; the tests keep them the same.
  const CREDENTIAL_WORDS = Object.freeze({
    "en": ["key", "apikey", "accesskey", "privatekey", "secretkey", "authkey", "token", "accesstoken", "authtoken", "secret", "password", "passphrase", "passcode", "credential", "bearer"],
    "ar": ["مفتاح", "رمز مميز", "رمز الوصول", "سر", "كلمة المرور", "كلمة السر"],
    "az": ["açar", "acar", "token", "gizli", "şifrə", "sifre", "parol", "şifrəniz", "parolunuz"],
    "bg": ["ключ", "токен", "тайна", "парола"],
    "bn": ["চাবি", "টোকেন", "গোপন", "পাসওয়ার্ড"],
    "ca": ["clau", "testimoni", "secret", "contrasenya"],
    "cs": ["klíč", "klic", "token", "tajný", "tajny", "heslo"],
    "de": ["schlüssel", "schlussel", "token", "geheimnis", "passwort", "kennwort", "zugangsdaten"],
    "el": ["κλειδί", "κλειδι", "token", "διακριτικό", "διακριτικο", "μυστικό", "μυστικο", "κωδικός", "κωδικος", "κωδικός πρόσβασης", "κωδικός πρόσβασής", "κωδικό πρόσβασης", "κωδικό πρόσβασής", "κωδικού πρόσβασης", "κωδικού πρόσβασής", "κωδικοί πρόσβασης", "κωδικοί πρόσβασής", "κωδικος προσβασης", "κωδικο προσβασης", "κωδικου προσβασης", "κωδικοι προσβασης", "συνθηματικό", "συνθηματικο", "συνθηματικού", "συνθηματικου"],
    "es": ["clave", "token", "secreto", "contraseña", "contrasena", "credencial"],
    "et": ["võti", "voti", "token", "saladus", "parool", "salasõna", "salasona"],
    "fr": ["clé", "cle", "jeton", "secret", "mot de passe", "identifiants"],
    "he": ["מפתח", "טוקן", "אסימון", "סוד", "סיסמה", "סיסמא"],
    "hi": ["कुंजी", "टोकन", "गुप्त", "पासवर्ड"],
    "hr": ["ključ", "kljuc", "token", "tajna", "lozinka"],
    "hu": ["kulcs", "token", "titok", "jelszó", "jelszo", "jelszava", "jelszavad", "jelszavát"],
    "hy": ["բանալի", "տոկեն", "գաղտնի", "գաղտնաբառ", "գաղտնաբառը", "գաղտնաբառն"],
    "id": ["kunci", "token", "rahasia", "kata sandi"],
    "it": ["chiave", "token", "segreto", "password", "credenziali"],
    "ja": ["キー", "鍵", "トークン", "シークレット", "秘密", "パスワード"],
    "ka": ["გასაღები", "ტოკენი", "საიდუმლო", "პაროლი", "პაროლია"],
    "km": ["សោ", "ថូខឹន", "សម្ងាត់", "ពាក្យសម្ងាត់"],
    "ko": ["키", "토큰", "시크릿", "비밀", "비밀번호", "암호"],
    "lo": ["ກະແຈ", "ໂທເຄັນ", "ຄວາມລັບ", "ລະຫັດຜ່ານ"],
    "lt": ["raktas", "raktą", "rakta", "žetonas", "zetonas", "paslaptis", "slaptažodis", "slaptazodis", "slaptažodį"],
    "lv": ["atslēga", "atslega", "marķieris", "markieris", "žetons", "zetons", "noslēpums", "noslepums", "parole"],
    "mk": ["клуч", "токен", "тајна", "лозинка"],
    "mn": ["түлхүүр", "токен", "нууц", "нууц үг"],
    "ne": ["कुञ्जी", "साँचो", "टोकन", "गोप्य", "पासवर्ड"],
    "nl": ["sleutel", "token", "geheim", "wachtwoord"],
    "pl": ["klucz", "token", "sekret", "hasło", "haslo"],
    "pt": ["chave", "token", "segredo", "senha", "palavra-passe", "credencial"],
    "pt-BR": ["chave", "token", "segredo", "senha", "credencial"],
    "ro": ["cheie", "cheia", "token", "secret", "parolă", "parola"],
    "sk": ["kľúč", "kluc", "token", "tajný", "tajny", "heslo"],
    "sl": ["ključ", "kljuc", "žeton", "zeton", "skrivnost", "geslo"],
    "sq": ["çelës", "çelësi", "celes", "celesi", "token", "sekret", "fjalëkalim", "fjalekalim"],
    "sr-Latn": ["ključ", "kljuc", "token", "tajna", "lozinka"],
    "th": ["คีย์", "กุญแจ", "โทเค็น", "ความลับ", "รหัสผ่าน"],
    "tk": ["açar", "acar", "token", "gizlin", "parol", "açar söz", "parolyňyz"],
    "tr": ["anahtar", "token", "belirteç", "belirtec", "gizli", "şifre", "sifre", "parola", "şifreniz", "şifren", "parolanız"],
    "ur": ["کلید", "ٹوکن", "خفیہ", "پاس ورڈ"],
    "vi": ["khóa", "khoá", "khoa", "mã thông báo", "ma thong bao", "bí mật", "bi mat", "mật khẩu", "mat khau"],
    "zh-Hans": ["密钥", "秘钥", "令牌", "密码", "机密"],
    "zh-Hant": ["金鑰", "密鑰", "權杖", "令牌", "密碼", "機密"],
  });
  // A password stated in prose: each language's words for password, and the words that say "is" between one and its
  // value. The vector's password_words and password_is, written out as the credential words are.
  const STATED_WORDS = Object.freeze({
    "en": ["password", "passphrase", "passcode"],
    "ar": ["كلمة المرور", "كلمة السر"],
    "az": ["şifrə", "sifre", "parol", "şifrəniz", "parolunuz"],
    "bg": ["парола"],
    "bn": ["পাসওয়ার্ড"],
    "ca": ["contrasenya"],
    "cs": ["heslo"],
    "de": ["passwort", "kennwort"],
    "el": ["κωδικός πρόσβασης", "κωδικός πρόσβασής", "κωδικό πρόσβασης", "κωδικό πρόσβασής", "κωδικού πρόσβασης", "κωδικού πρόσβασής", "κωδικοί πρόσβασης", "κωδικοί πρόσβασής", "κωδικος προσβασης", "κωδικο προσβασης", "κωδικου προσβασης", "κωδικοι προσβασης", "συνθηματικό", "συνθηματικο", "συνθηματικού", "συνθηματικου"],
    "es": ["contraseña", "contrasena"],
    "et": ["parool", "salasõna", "salasona"],
    "fr": ["mot de passe"],
    "he": ["סיסמה", "סיסמא"],
    "hi": ["पासवर्ड"],
    "hr": ["lozinka"],
    "hu": ["jelszó", "jelszo", "jelszava", "jelszavad", "jelszavát"],
    "hy": ["գաղտնաբառ", "գաղտնաբառը", "գաղտնաբառն"],
    "id": ["kata sandi"],
    "it": ["password"],
    "ja": ["パスワード"],
    "ka": ["პაროლი", "პაროლია"],
    "km": ["ពាក្យសម្ងាត់"],
    "ko": ["비밀번호", "암호"],
    "lo": ["ລະຫັດຜ່ານ"],
    "lt": ["slaptažodis", "slaptazodis", "slaptažodį"],
    "lv": ["parole"],
    "mk": ["лозинка"],
    "mn": ["нууц үг"],
    "ne": ["पासवर्ड"],
    "nl": ["wachtwoord"],
    "pl": ["hasło", "haslo"],
    "pt": ["senha", "palavra-passe"],
    "pt-BR": ["senha"],
    "ro": ["parolă", "parola"],
    "sk": ["heslo"],
    "sl": ["geslo"],
    "sq": ["fjalëkalim", "fjalekalim"],
    "sr-Latn": ["lozinka"],
    "th": ["รหัสผ่าน"],
    "tk": ["parol", "parolyňyz"],
    "tr": ["şifre", "sifre", "parola", "şifreniz", "şifren", "parolanız"],
    "ur": ["پاس ورڈ"],
    "vi": ["mật khẩu", "mat khau"],
    "zh-Hans": ["密码"],
    "zh-Hant": ["密碼"],
  });
  const STATED_IS = Object.freeze({
    "en": ["is", "was", "will be", "has been reset to", "was reset to", "has been changed to", "was changed to", "has been set to", "was set to", "has been updated to", "is now", "is now set to", "is set to", "is reset to", "is changed to", "is updated to", "set to", "reset to", "changed to", "updated to"],
    "ar": ["هي", "هو", "ستكون", "تمت إعادة تعيينها إلى", "تم تغييرها إلى", "أصبحت", "هي الآن", "الآن هي", "إعادة تعيينها إلى", "تغييرها إلى", "تعيينها إلى"],
    "az": ["artıq"],
    "bg": ["е", "гласи", "е нулирана на", "е сменена на", "е променена на", "вече е", "сега е", "нулирана на", "сменена на", "променена на", "зададена на"],
    "bn": ["হল", "হলো", "এখন", "রিসেট করে", "পরিবর্তন করে"],
    "ca": ["és", "es", "serà", "s'ha restablert a", "s'ha canviat a", "ara és", "és ara", "restablerta a", "canviada a", "definida com"],
    "cs": ["je", "zní", "zni", "bylo obnoveno na", "bylo resetováno na", "bylo změněno na", "je nyní", "je teď", "nyní zní", "obnoveno na", "resetováno na", "změněno na", "nastaveno na"],
    "de": ["ist", "lautet", "wurde auf", "wurde zurückgesetzt auf", "wurde geändert in", "wurde geändert auf", "lautet jetzt", "lautet nun", "ist jetzt", "ist nun", "zurückgesetzt auf", "geändert in", "geändert auf", "gesetzt auf", "festgelegt auf"],
    "el": ["είναι", "θα είναι", "είναι πλέον", "είναι τώρα", "άλλαξε σε", "έχει αλλάξει σε", "επαναφέρθηκε σε", "έχει επαναφερθεί σε", "ορίστηκε σε", "έχει οριστεί σε", "ορίστηκε ως", "έχει οριστεί ως", "ειναι", "θα ειναι", "ειναι πλεον", "ειναι τωρα", "αλλαξε σε", "εχει αλλαξει σε", "επαναφερθηκε σε", "εχει επαναφερθει σε", "οριστηκε σε", "εχει οριστει σε", "οριστηκε ως", "εχει οριστει ως"],
    "es": ["es", "será", "se ha restablecido a", "ha sido restablecida a", "se cambió a", "ha cambiado a", "ahora es", "es ahora", "restablecida a", "restablecido a", "cambiada a", "cambiado a", "establecida en", "establecido en"],
    "et": ["on", "on nüüd", "on nüüdsest"],
    "fr": ["est", "sera", "a été réinitialisé à", "a été changé en", "a été modifié en", "est désormais", "est maintenant", "est à présent", "réinitialisé à", "changé en", "modifié en", "défini sur", "défini à"],
    "he": ["היא", "הוא", "הינה", "אופסה ל-", "אופסה ל", "שונתה ל-", "שונתה ל", "היא עכשיו", "עכשיו היא", "כעת היא", "הוגדרה ל-", "הוגדרה ל"],
    "hi": ["अब", "बदलकर", "रीसेट करके"],
    "hr": ["je", "glasi", "je resetirana na", "je promijenjena u", "je sada", "sada glasi", "resetirana na", "promijenjena u", "postavljena na"],
    "hu": ["mostantól", "ezentúl"],
    "hy": ["է", "այժմ", "այժմ է"],
    "id": ["adalah", "ialah", "telah diatur ulang menjadi", "telah direset menjadi", "telah diubah menjadi", "diubah menjadi", "sekarang adalah", "sekarang", "menjadi", "diatur ulang menjadi", "direset menjadi", "diatur menjadi", "disetel ke"],
    "it": ["è", "e", "sarà", "è stata reimpostata su", "è stata reimpostata a", "è stata cambiata in", "è stata modificata in", "ora è", "è ora", "adesso è", "reimpostata su", "reimpostata a", "cambiata in", "modificata in", "impostata su", "impostata a"],
    "ja": ["は", "が"],
    "ka": ["არის", "ახლა", "ახლა არის"],
    "km": ["គឺ", "ត្រូវបានកំណត់ឡើងវិញទៅ", "ត្រូវបានប្តូរទៅ", "ឥឡូវនេះគឺ", "កំណត់ឡើងវិញទៅ", "ប្តូរទៅ", "កំណត់ទៅ"],
    "ko": ["는", "은", "가", "이", "는 이제", "은 이제", "가 이제"],
    "lo": ["ແມ່ນ", "ຄື", "ຖືກຣີເຊັດເປັນ", "ຖືກປ່ຽນເປັນ", "ຕອນນີ້ແມ່ນ", "ຣີເຊັດເປັນ", "ປ່ຽນເປັນ", "ຕັ້ງເປັນ"],
    "lt": ["yra", "buvo pakeistas į", "pakeistas į", "atkurtas į", "dabar yra"],
    "lv": ["ir", "ir atiestatīta uz", "ir nomainīta uz", "tagad ir", "atiestatīta uz", "nomainīta uz", "iestatīta uz"],
    "mk": ["е", "гласи", "е ресетирана на", "е променета во", "сега е", "сега гласи", "ресетирана на", "променета во", "поставена на"],
    "mn": ["бол", "одоо", "одоо бол"],
    "ne": ["अब"],
    "nl": ["is", "luidt", "is gewijzigd in", "is gewijzigd naar", "is gereset naar", "is nu", "luidt nu", "gewijzigd in", "gewijzigd naar", "gereset naar", "ingesteld op"],
    "pl": ["to", "jest", "brzmi", "zostało zresetowane na", "zostało zmienione na", "to teraz", "jest teraz", "brzmi teraz", "zresetowane na", "zmienione na", "ustawione na"],
    "pt": ["é", "e", "será", "foi redefinida para", "foi alterada para", "foi reposta para", "é agora", "agora é", "passa a ser", "redefinida para", "alterada para", "definida para", "reposta para", "mudada para"],
    "pt-BR": ["é", "e", "será", "foi redefinida para", "foi alterada para", "agora é", "é agora", "passou a ser", "redefinida para", "alterada para", "definida para", "reposta para", "mudada para"],
    "ro": ["este", "e", "va fi", "a fost resetată la", "a fost schimbată în", "a fost modificată în", "este acum", "e acum", "acum este", "resetată la", "schimbată în", "modificată în", "setată la"],
    "sk": ["je", "znie", "bolo obnovené na", "bolo resetované na", "bolo zmenené na", "je teraz", "teraz znie", "obnovené na", "resetované na", "zmenené na", "nastavené na"],
    "sl": ["je", "se glasi", "glasi", "je bilo ponastavljeno na", "je bilo spremenjeno v", "je zdaj", "se zdaj glasi", "ponastavljeno na", "spremenjeno v", "nastavljeno na"],
    "sq": ["është", "eshte", "do të jetë", "do te jete", "u rivendos në", "u ndryshua në", "tani është", "është tani", "rivendos në", "ndryshua në", "caktua në"],
    "sr-Latn": ["je", "glasi", "je resetovana na", "je promenjena u", "je sada", "sada glasi", "resetovana na", "promenjena u", "postavljena na"],
    "th": ["คือ", "ถูกรีเซ็ตเป็น", "ถูกเปลี่ยนเป็น", "เปลี่ยนเป็น", "ตอนนี้คือ", "ใหม่คือ", "รีเซ็ตเป็น", "ตั้งเป็น"],
    "tk": ["indi"],
    "tr": ["artık"],
    "ur": ["اب"],
    "vi": ["là", "la", "đã được đặt lại thành", "đã được đổi thành", "đã được thay đổi thành", "bây giờ là", "hiện là", "giờ là", "đặt lại thành", "đổi thành", "thay đổi thành", "đặt thành"],
    "zh-Hans": ["是", "为", "已重置为", "已更改为", "已改为", "重置为", "现在是", "更改为", "改为", "设为", "设置为"],
    "zh-Hant": ["是", "為", "已重設為", "已變更為", "已改為", "現在是", "重設為", "變更為", "改為", "設為", "設定為"],
  });
  // A PIN's words, and the is words their language adds to its password_is; a PIN's value is 4 to 8 digits.
  const PIN_WORDS = Object.freeze({
    "en": ["PIN", "PIN code"],
    "ar": ["رمز PIN", "الرقم السري"],
    "az": ["PIN", "PIN kod", "PIN kodunuz"],
    "bg": ["ПИН", "PIN", "ПИН код"],
    "bn": ["PIN", "পিন", "পিন কোড"],
    "ca": ["PIN", "codi PIN"],
    "cs": ["PIN", "PIN kód"],
    "de": ["PIN", "PIN-Code", "Geheimzahl"],
    "el": ["PIN", "κωδικός PIN", "κωδικό PIN", "κωδικος PIN", "κωδικο PIN"],
    "es": ["PIN", "código PIN", "NIP"],
    "et": ["PIN", "PIN-kood"],
    "fr": ["PIN", "code PIN", "code confidentiel"],
    "he": ["קוד PIN"],
    "hi": ["PIN", "पिन", "पिन कोड"],
    "hr": ["PIN"],
    "hu": ["PIN", "PIN-kód", "PIN-kódja", "PIN-kódod"],
    "hy": ["PIN", "PIN կոդ", "PIN կոդը"],
    "id": ["PIN", "kode PIN"],
    "it": ["PIN", "codice PIN"],
    "ja": ["PINコード", "暗証番号"],
    "ka": ["PIN", "PIN კოდი", "პინ კოდი"],
    "km": ["លេខកូដ PIN"],
    "ko": ["PIN 번호", "핀 번호"],
    "lo": ["ລະຫັດ PIN"],
    "lt": ["PIN", "PIN kodas"],
    "lv": ["PIN", "PIN kods"],
    "mk": ["PIN", "ПИН"],
    "mn": ["PIN", "ПИН", "ПИН код"],
    "ne": ["PIN", "पिन", "पिन कोड"],
    "nl": ["pincode", "PIN"],
    "pl": ["PIN", "kod PIN"],
    "pt": ["PIN", "código PIN"],
    "pt-BR": ["PIN", "código PIN"],
    "ro": ["PIN", "cod PIN", "codul PIN"],
    "sk": ["PIN", "PIN kód"],
    "sl": ["PIN", "koda PIN"],
    "sq": ["PIN", "kodi PIN"],
    "sr-Latn": ["PIN"],
    "th": ["รหัส PIN"],
    "tk": ["PIN", "PIN kody"],
    "tr": ["PIN", "PIN kodu", "PIN kodunuz"],
    "ur": ["پن کوڈ"],
    "vi": ["mã PIN", "PIN"],
    "zh-Hans": ["PIN码"],
    "zh-Hant": ["PIN碼"],
  });
  const PIN_IS = Object.freeze({
    "en": ["is", "was"],
    "ar": ["هو", "هي"],
    "az": [],
    "bg": ["е"],
    "bn": ["হল", "হলো"],
    "ca": ["és"],
    "cs": ["je", "zní"],
    "de": ["ist", "lautet"],
    "el": ["είναι", "ειναι"],
    "es": ["es"],
    "et": ["on"],
    "fr": ["est"],
    "he": ["הוא", "היא"],
    "hi": [],
    "hr": ["je", "glasi"],
    "hu": [],
    "hy": ["է"],
    "id": ["adalah"],
    "it": ["è"],
    "ja": ["は", "が"],
    "ka": ["არის"],
    "km": ["គឺ"],
    "ko": ["는", "은", "가", "이"],
    "lo": ["ແມ່ນ", "ຄື"],
    "lt": ["yra"],
    "lv": ["ir"],
    "mk": ["е", "гласи"],
    "mn": ["бол"],
    "ne": [],
    "nl": ["is", "luidt"],
    "pl": ["to", "jest", "brzmi"],
    "pt": ["é"],
    "pt-BR": ["é"],
    "ro": ["este", "e"],
    "sk": ["je", "znie"],
    "sl": ["je", "se glasi"],
    "sq": ["është"],
    "sr-Latn": ["je", "glasi"],
    "th": ["คือ"],
    "tk": [],
    "tr": [],
    "ur": [],
    "vi": ["là"],
    "zh-Hans": ["是", "为"],
    "zh-Hant": ["是", "為"],
  });

  // Folded: lower case, final sigma as sigma (ς is σ, as a capital Σ lowers to σ one character at a time), no format
  // characters or marks.
  const fold = (s) => String(s).toLowerCase().replace(/\u03c2/g, "\u03c3").replace(/[\p{Cf}\p{M}]/gu, "");
  const FOLDED_WORDS = Object.entries(CREDENTIAL_WORDS).flatMap(([lang, ws]) =>
    ws.map((w) => ({ word: fold(w), joined: JOINED_LANGUAGES.includes(lang) })));
  const LETTER = /\p{L}/u;

  /** Whether a credential word is in `s`, read folded: a joined language's word anywhere, any other after a non-letter. */
  function credentialWordIn(s) {
    const f = fold(s);
    return FOLDED_WORDS.some(({ word, joined }) => {
      for (let at = f.indexOf(word); at >= 0; at = f.indexOf(word, at + 1)) {
        if (joined || at === 0) return true;
        const before = Array.from(f.slice(Math.max(0, at - 2), at)).pop();
        if (!LETTER.test(before)) return true;
      }
      return false;
    });
  }

  /** A line break: LF, CR (alone or before LF, which then reads as a blank line), or Unicode's line and paragraph
   *  separators, as mail and pasted text write them. */
  const isLineBreak = (c) => c === "\n" || c === "\r" || c === "\u2028" || c === "\u2029";
  /** Where the first line break at or after `from` in `s` is, or the end of `s`. */
  function lineBreakFrom(s, from) {
    for (let i = from; i < s.length; i++) if (isLineBreak(s[i])) return i;
    return s.length;
  }

  /** A reader of `s`'s lines for runs met in order: `near(at)` says whether a credential word is in the line `at` is in,
   *  or in the last line before it with anything on it. Lines are walked forward and each is read once, so a page of
   *  many runs, on one long line or many, stays one pass. A word never spans a line break, so the lines are read apart. */
  function wordsNear(s) {
    const has = new Map(); // by where a line starts
    const lineHas = (begin, end) => {
      if (!has.has(begin)) has.set(begin, credentialWordIn(s.slice(begin, end)));
      return has.get(begin);
    };
    let start = 0; // the line being read: [start, next)
    let next = lineBreakFrom(s, 0);
    let prev = null; // the last line before it with anything on it: [from, to)
    return (at) => {
      while (at > next) {
        if (s.slice(start, next).trim() !== "") prev = [start, next];
        start = next + 1;
        next = lineBreakFrom(s, start);
      }
      return lineHas(start, next) || (prev !== null && lineHas(prev[0], prev[1]));
    };
  }

  // Each password word, then each PIN word, folded, with the is words of every language that lists it (a PIN word's
  // language adds its PIN is words), longest first so "is now" is tried before "is", and whether a joined language's.
  const statedEntries = (words, pinIs) => [...new Set(Object.values(words).flat().map(fold))].map((word) => {
    const langs = Object.keys(words).filter((l) => words[l].some((w) => fold(w) === word));
    const is = [...new Set(langs.flatMap((l) => [...STATED_IS[l], ...(pinIs ? pinIs[l] : [])].map(fold)))];
    return { word, joined: langs.some((l) => JOINED_LANGUAGES.includes(l)), is: is.sort((a, b) => b.length - a.length), pin: !!pinIs };
  });
  const STATED = [...statedEntries(STATED_WORDS, null), ...statedEntries(PIN_WORDS, PIN_IS)];
  const STATED_PUNCT = ":\uff1a\u17d6\u055d=-\u2013\u2014";
  const LINE_PUNCT = ":\uff1a\u17d6\u055d-\u2013\u2014";
  const COLONS = ":\uff1a\u17d6\u055d";
  const STATED_QUOTES = "\"'`\u201c\u201d\u2018\u2019\u00ab\u00bb\u201e\u300c\u300d";
  const STATED_TRAIL = ".,;:!?)]}";
  const valueChar = (c) => c >= "!" && c <= "~" && c !== '"' && c !== "'" && c !== "`" && c !== "<" && c !== ">";

  /** The view lower-cased one character for one: a character whose lower case is longer (İ) stays as it is, unless
   *  dropping its marks makes it one again (İ as i). */
  function lowered(v) {
    if (!/[^\x00-\x7f]/.test(v)) return v.toLowerCase();
    let out = "";
    for (const c of v) {
      const l = fold(c);
      out += l.length === c.length ? l : c;
    }
    return out;
  }

  /** Each password stated in prose in the view `v` ("Your temporary password is Xy7kq2Lm", "Mot de passe : …", "パスワードは
   *  … です", "Your password has been reset to …", or "Password" or "is:" with the value alone on a later line), and each
   *  PIN ("Your PIN is 4821"), as [from, to) pairs in order. After each word, its joiners are tried in the vector's order
   *  and the first whose value is shaped is read: password-shaped, or for a PIN 4 to 8 digits. One pass: each run of
   *  value characters is read once, however many words point into it. */
  function statedPasswords(v) {
    const lv = lowered(v);
    const n = v.length;
    const spaces = (i) => {
      while (i < n && (lv[i] === " " || lv[i] === "\t")) i++;
      return i;
    };
    const letterAt = (i) => i < n && LETTER.test(String.fromCodePoint(lv.codePointAt(i)));
    // k words of letters, each after one or more spaces: where the last ends, or -1.
    const extraWords = (p, k) => {
      let i = p;
      for (let w = 0; w < k; w++) {
        const j = spaces(i);
        if (j === i || !letterAt(j)) return -1;
        i = j;
        while (letterAt(i)) i += lv.codePointAt(i) > 0xffff ? 2 : 1;
      }
      return i;
    };
    // The run of value characters being read, and counts along it so a value from anywhere in it is judged at once.
    let runFrom = -1;
    let runTo = -1;
    let runCut = -1;
    let digits = null;
    let uppers = null;
    let lowers = null;
    let pin = false;
    const value = (q, line) => {
      if (q < n && STATED_QUOTES.includes(v[q])) q++;
      if (!(q >= runFrom && q < runTo)) {
        if (q >= n || !valueChar(v[q])) return null;
        runFrom = runTo = q;
        while (runTo < n && valueChar(v[runTo])) runTo++;
        runCut = runTo;
        while (runCut > runFrom && STATED_TRAIL.includes(v[runCut - 1])) runCut--;
        const len = runTo - runFrom;
        digits = new Int32Array(len + 1);
        uppers = new Int32Array(len + 1);
        lowers = new Int32Array(len + 1);
        for (let k = 0; k < len; k++) {
          const c = v[runFrom + k];
          digits[k + 1] = digits[k] + (c >= "0" && c <= "9" ? 1 : 0);
          uppers[k + 1] = uppers[k] + (c >= "A" && c <= "Z" ? 1 : 0);
          lowers[k + 1] = lowers[k] + (c >= "a" && c <= "z" ? 1 : 0);
        }
      }
      const to = Math.max(q, runCut);
      const a = q - runFrom;
      const b = to - runFrom;
      const shaped = pin
        ? b - a >= 4 && b - a <= 8 && digits[b] - digits[a] === b - a
        : (b - a >= 6 && digits[b] > digits[a]) || (b - a >= 8 && lowers[b] > lowers[a] && uppers[b] - uppers[a + 1] >= 2);
      if (!shaped || lv.startsWith("//", q) || lv.startsWith("http://", q) || lv.startsWith("https://", q)) return null;
      if (line) {
        let k = runTo;
        if (k < n && STATED_QUOTES.includes(v[k])) k++;
        while (k < n && (v[k] === " " || v[k] === "\t")) k++;
        if (k < n && !isLineBreak(v[k])) return null;
      }
      return [q, to];
    };
    // The value at q, or, when a line ends at q, the value alone on the next line that isn't blank.
    const lineValue = (q) => {
      if (!(q < n && isLineBreak(lv[q]))) return null;
      let r = spaces(q + 1);
      while (r < n && isLineBreak(lv[r])) r = spaces(r + 1);
      return value(r, true);
    };
    const valueOrLine = (q) => value(q, false) ?? lineValue(q);
    // After a punctuation joiner at q (any spaces before it already read): the value, on its line or the next, or null.
    const punct = (q) => (q < n && STATED_PUNCT.includes(lv[q]) ? valueOrLine(spaces(q + 1)) : null);
    // An is word at q: the value after it, or null; the first is word that fits is the one read.
    const isWord = (q, is, joined) => {
      for (const w of is) {
        if (!lv.startsWith(w, q)) continue;
        let r = q + w.length;
        if (!joined && !(r < n && (lv[r] === " " || lv[r] === "\t" || isLineBreak(lv[r]) || COLONS.includes(lv[r])))) continue;
        r = spaces(r);
        if (r < n && COLONS.includes(lv[r])) r = spaces(r + 1);
        return valueOrLine(r);
      }
      return null;
    };
    const found = [];
    for (const { word, joined, is, pin: pinWord } of STATED) {
      pin = pinWord;
      for (let at = lv.indexOf(word); at >= 0; at = lv.indexOf(word, at + 1)) {
        const p = at + word.length;
        if (!joined && at > 0 && LETTER.test(Array.from(lv.slice(Math.max(0, at - 2), at)).pop())) continue;
        if (!joined && letterAt(p)) continue;
        const s0 = spaces(p);
        let got = null;
        // A punctuation joiner, with no word before it, then one, two or three.
        for (let k = 0; k < 4 && !got; k++) {
          const e = extraWords(p, k);
          if (e >= 0) got = punct(spaces(e));
        }
        // An is word, the same way; after a word it needs a space before it, and a joined language's needs none after it.
        for (let k = 0; k < 4 && !got && is.length; k++) {
          const e = extraWords(p, k);
          if (e < 0) continue;
          const q = spaces(e);
          if (q > e || (k === 0 && joined)) got = isWord(q, is, joined);
        }
        if (!got && (joined || s0 > p)) got = value(s0, false);
        if (!got) {
          let q = s0;
          if (q < n && LINE_PUNCT.includes(lv[q])) q = spaces(q + 1);
          got = lineValue(q);
        }
        if (got) found.push(got);
      }
    }
    return found.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  }

  /** Whether an IBAN, in capitals with nothing between, passes its mod-97 check. */
  function ibanValid(id) {
    if (id.length < 15 || id.length > 34) return false;
    let r = 0;
    for (const c of id.slice(4) + id.slice(0, 4)) {
      const d = /[0-9]/.test(c) ? c : String(c.charCodeAt(0) - 55);
      for (const x of d) r = (r * 10 + Number(x)) % 97;
    }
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
  // The password runs to the last @ before whitespace, a quote or <>: a generated one carries / + # ? @ unencoded
  // (postgres://admin:ab/cd+ef==@db, mysql://root:p#ss?word9@db). Masking a form that only looks like it is the safe side.
  // Read in one pass from each "://" (as a regex, a hostile line of "a://b:" repeated took seconds on 240 KB), with no bound
  // on the scheme, the user or the password: a bound that ended the match would leave the password showing.
  const SCHEME_MARK = /:\/\//g;
  const SCHEME_CHAR = /[A-Za-z0-9+.-]/;
  const USER_STOP = /[\s/?#@:"'<>]/;
  const INFO_STOP = /[\s"'<>]/;

  /** The user info of each scheme://user:password@ address in `s`, as [from, to) pairs: the password runs to the last @ before
   *  whitespace, a quote or <>, as /\b[a-z][a-z0-9+.-]*:\/\/([^\s/?#@"'<>:]*:[^\s"'<>]*)@/gi reads it. */
  function userInfos(s) {
    const found = [];
    let tokenEnd = -1;
    let lastAt = -1;
    let done = 0;
    for (const m of s.matchAll(SCHEME_MARK)) {
      // A scheme: a letter at a word's start, then letters, digits, + . or -, up to the ":".
      let r = m.index;
      while (r > done && SCHEME_CHAR.test(s[r - 1])) r--;
      let scheme = false;
      for (let p = r; p < m.index && !scheme; p++) scheme = /[A-Za-z]/.test(s[p]) && (p === 0 || !/\w/.test(s[p - 1]));
      const start = m.index + 3;
      if (!scheme || m.index < done) continue;
      if (start > tokenEnd) {
        tokenEnd = start;
        while (tokenEnd < s.length && !INFO_STOP.test(s[tokenEnd])) tokenEnd++;
        lastAt = tokenEnd - 1;
        while (lastAt >= start && s[lastAt] !== "@") lastAt--;
      }
      if (lastAt < start) continue;
      let i = start;
      while (i < lastAt && !USER_STOP.test(s[i])) i++;
      if (s[i] !== ":") continue;
      found.push([start, lastAt]);
      done = lastAt + 1;
    }
    return found;
  }
  const IBAN = /\b[A-Z]{2}[0-9]{2}(?:[ .-]?[A-Z0-9]){11,30}\b/gi;
  const KEY_RUN = /[A-Za-z0-9_-]{32,}/g;
  const ADDRESS = /\bhttps?:\/\/[^\s"'<>]+/gi;
  const tokenShaped = (v) => /[0-9]/.test(v) || v.endsWith("=") || (/[A-Z]/.test(v.slice(1)) && /[a-z]/.test(v.slice(1)));

  /** An address in the text with its credential masked (maskURL's rule), or null when it carries none. */
  function addressMasked(raw) {
    let u;
    try {
      u = new URL(raw);
    } catch {
      return null;
    }
    const plain = u.protocol === "http:";
    const masked = maskURL(plain ? "https" + raw.slice(4) : raw);
    // It carries a credential when maskURL masks a piece of it.
    if (!masked || (!u.username && !u.password && !masked.includes(encodeURIComponent(MASK)))) return null;
    return plain ? "http" + masked.slice(5) : masked;
  }

  /** Text with each secret the vector names replaced: by its shape wherever it is, a bare key-shaped run only near a
   *  credential word (in its line, the last line before it with anything on it, or `label`, its field's label). */
  function maskSecrets(text, label) {
    const s = String(text || "");
    const spans = secretsFound(s, label);
    if (!spans.length) return s;
    let out = "";
    let at = 0;
    for (const sp of spans) {
      out += s.slice(at, sp.from) + sp.with;
      at = sp.to;
    }
    return out + s.slice(at);
  }

  const FOLD_DROP = /^[\p{Cf}\p{M}]$/u;
  const FOLD_SPACE = /^\p{Zs}$/u;

  /** The text as every rule reads it, folded one character for one: a format character or a mark dropped, a fullwidth
   *  letter and any decimal digit (the card tables' digits) as ASCII, any space separator a space, line breaks kept.
   *  `back[i]` is the index in the text of the character the view's unit i came from. Plain ASCII is read as it is. */
  function view(s) {
    if (!/[^\x00-\x7f]/.test(s)) return { v: s, back: null };
    let v = "";
    const back = [];
    for (let i = 0; i < s.length; ) {
      const cp = s.codePointAt(i);
      const n = cp > 0xffff ? 2 : 1;
      let out = n === 1 ? s[i] : s.slice(i, i + 2);
      if (cp >= 0x80) {
        const c = out;
        if (FOLD_DROP.test(c)) out = "";
        else if (cp >= 0xff21 && cp <= 0xff3a) out = String.fromCharCode(65 + cp - 0xff21);
        else if (cp >= 0xff41 && cp <= 0xff5a) out = String.fromCharCode(97 + cp - 0xff41);
        else if (FOLD_SPACE.test(c)) out = " ";
        else {
          const d = digitOf(cp);
          if (d >= 0) out = String(d);
        }
      }
      for (let k = 0; k < out.length; k++) back.push(i);
      v += out;
      i += n;
    }
    return { v, back };
  }

  /** Where `maskSecrets` replaces, in the text itself: `{from, to, with}` spans, in order, none overlapping. Every rule
   *  reads the folded view; a span covers the text's own stretch, the dropped characters inside it included. */
  function secretsFound(s, label) {
    const { v, back } = view(s);
    const spans = [];
    for (const sp of viewSpans(v, label)) {
      if (!back) spans.push(sp);
      else {
        const last = back[sp.to - 1];
        spans.push({ from: back[sp.from], to: last + (s.codePointAt(last) > 0xffff ? 2 : 1), with: sp.with });
      }
    }
    return spans;
  }

  /** The spans in the folded view `s`. */
  function viewSpans(s, label) {
    const spans = []; // in order, none overlapping: the first found keeps its place
    const add = (from, to, w) => {
      let lo = 0;
      let hi = spans.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (spans[mid].to <= from) lo = mid + 1;
        else hi = mid;
      }
      if (lo < spans.length && spans[lo].from < to) return;
      spans.splice(lo, 0, { from, to, with: w });
    };
    for (const m of s.matchAll(PEM)) add(m.index, m.index + m[0].length, MASK);
    // Labelled values, read once; an address after the label isn't the secret.
    const labels = labelled(s).filter((l) => !addressValue(l.value));
    let li = 0; // labels and addresses both come in text order, so one pointer finds the label an address runs out of
    for (const m of s.matchAll(ADDRESS)) {
      let raw = m[0].replace(/[.,;:!?)\]}]+$/, "");
      const end = m.index + raw.length;
      // A password with / ? # or @ in it reads to the last @: the user info is cut first, then the rest is read as an address.
      const info = userInfos(raw)[0];
      let cut = false;
      if (info && info[0] === raw.indexOf("://") + 3 && /[/?#@]/.test(raw.slice(info[0], info[1]))) {
        raw = raw.slice(0, info[0]) + raw.slice(info[1] + 1);
        cut = true;
      }
      const w = addressMasked(raw) ?? (cut ? raw : null);
      if (w === null) continue;
      // A labelled value that runs into this address (api_key: hunter2!https://…?token=…) goes whole, through the
      // address's end: the address's own masking would leave the value before it showing.
      while (li < labels.length && labels[li].to <= m.index) li++;
      const into = li < labels.length && labels[li].valueFrom < m.index ? labels[li] : null;
      if (into) add(into.valueFrom, Math.max(into.to, end), MASK);
      else add(m.index, end, w);
    }
    // The password in any scheme's address (postgres://user:pass@, redis://:pass@): the user info goes.
    for (const [from, to] of userInfos(s)) add(from, to, MASK);
    for (const re of [KEY_PREFIX, JWT]) for (const m of s.matchAll(re)) add(m.index, m.index + m[0].length, MASK);
    // A labelled value, read on the folded text as the vector reads it; an address after the label isn't the secret.
    for (const l of labels) add(l.valueFrom, l.to, MASK);
    for (const m of s.matchAll(AUTH)) {
      const from = m.index + m[0].length - m[1].length;
      if (tokenShaped(m[1])) add(from, from + m[1].length, MASK);
    }
    for (const m of s.matchAll(IBAN)) {
      const chars = Array.from(m[0], (c, i) => ({ c: c.toUpperCase(), end: m.index + i + 1 })).filter(({ c }) => /[A-Z0-9]/.test(c));
      for (let n = Math.min(chars.length, 34); n >= 15; n--) {
        const end = chars[n - 1].end;
        if (end < s.length && /[A-Za-z0-9]/.test(s[end])) continue;
        const id = chars.slice(0, n).map(({ c }) => c).join("");
        if (ibanValid(id)) {
          add(m.index, end, "•••• " + id.slice(-4));
          break;
        }
      }
    }
    // A password stated in prose, after a password word in any of the apps' languages.
    for (const [from, to] of statedPasswords(s)) add(from, to, MASK);
    let near = null; // the label is read once, and only when a run needs it
    const wordNear = wordsNear(s);
    for (const m of s.matchAll(KEY_RUN)) {
      const run = m[0];
      if (UUID.test(run) || !/[0-9]/.test(run) || !/[A-Za-z]/.test(run)) continue;
      if (near === null) near = !!label && credentialWordIn(label);
      if (near || wordNear(m.index)) add(m.index, m.index + run.length, MASK);
    }
    return spans;
  }

  /** Text with secrets the shared vector names replaced (`maskSecrets`, near `label` when it is a field's value), card
   *  numbers cut to their last four digits, and secrets by shape or label replaced. */
  function maskText(text, label) {
    if (!text) return text || "";
    let out = maskSecrets(text, label).replace(DIGIT_RUN, (run) => {
      let masked = "";
      let at = 0;
      for (const [start, end, digits] of cardSpans(run)) {
        masked += run.slice(at, start) + "•••• " + digits.slice(-4);
        at = end;
      }
      return masked + run.slice(at);
    });
    for (const shape of SHAPES) out = out.replace(shape, MASK);
    // An address after a label ("Reset your password: https://…") is not the secret: its credential is masked above.
    let kept = "";
    let at = 0;
    for (const l of labelled(out)) {
      if (addressValue(l.value)) continue;
      kept += out.slice(at, l.valueFrom) + MASK;
      at = l.to;
    }
    out = kept + out.slice(at);
    // A token-shaped value goes, as the vector and planque read it, and so does any value of 16 or more characters or
    // after an Authorization header, as Chrome always masked them. Only a short word stays ("Bearer authentication").
    out = out.replace(BEARER, (all, lead, value, at, whole) =>
      (tokenShaped(value) || value.length >= BEARER_LONG || AUTH_HEADER.test(whole.slice(Math.max(0, at - 40), at)) ? lead + MASK : all));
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
    for (const sp of secretsFound(s, "")) found.push([sp.from, sp.to]);
    for (const shape of SHAPES) add(shape, null);
    for (const l of labelled(s)) found.push([l.valueFrom, l.to]);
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
  // A sign-in's token or code among a fragment's parameters: that pair's value is masked, at the end of any name.
  const CREDENTIAL_FRAGMENT = /(access_token|id_token|token|code)=/i;
  // A parameter that brings somebody's sign-in back in a fragment: any token, or a code by that name alone (an area_code or
  // a zip-code is a place's). What stands beside it may be the session itself, under any name. planque's `signInFragment`
  // matches.
  const SIGN_IN_FRAGMENT = /(token|auth[a-z]*[_-]?code|(?:^|[^a-z0-9_-])code)=/i;
  function bringsSignIn(frag) {
    if (SIGN_IN_FRAGMENT.test(frag)) return true;
    try {
      return SIGN_IN_FRAGMENT.test(decodeURIComponent(frag));
    } catch {
      return false;
    }
  }

  /** Whether a parameter's name is a credential's: the whole name, or any one of its words (client.key, data[key], accessKey,
   *  resetCode), is one of the exact names, or a credential word is anywhere in it. planque's `credentialName` matches. */
  function credentialName(name) {
    if (CREDENTIAL_PARAMS.test(name) || CREDENTIAL_IN_NAME.test(name)) return true;
    // Words where a small letter or digit meets a capital (accessKey), an acronym meets a word (SSHKey), a letter meets a
    // digit (key2), and on anything but a letter or digit.
    const spaced = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z])(?=[A-Z][a-z])/g, "$1 ").replace(/([A-Za-z])([0-9])/g, "$1 $2");
    return spaced.split(/[^A-Za-z0-9]+/).some((w) => w && CREDENTIAL_PARAMS.test(w));
  }

  /** Whether a parameter's value, as written or percent-decoded up to three times, holds a credential parameter: a piece
   *  at its start or after ? # & or ; whose name, before its =, is a credential's (next=%2Freset%3Ftoken%3D…, a return
   *  address carrying a code). planque's `holdsCredential` matches. */
  function holdsCredential(value) {
    let d = value;
    for (let k = 0; k < 4; k++) {
      for (const piece of d.split(/[?#&;]/)) {
        const eq = piece.indexOf("=");
        if (eq > 0 && credentialName(piece.slice(0, eq))) return true;
      }
      let next;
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
  function maskQuery(raw) {
    return raw.replace(/[^&;]+/g, (pair) => {
      // A pair that is one key, padded or not, with no value of its own (?<key>==&lang=en, #<key>&x=1), is masked whole.
      if (fragmentWholeKey(pair)) return encodeURIComponent(MASK);
      const eq = pair.indexOf("=");
      if (eq < 0) return fragmentKey(pair) ? encodeURIComponent(MASK) : pair;
      const name = pair.slice(0, eq);
      let plain;
      try {
        plain = decodeURIComponent(name.replace(/\+/g, " "));
      } catch {
        plain = null;
      }
      if (plain === null || credentialName(plain) || holdsCredential(pair.slice(eq + 1))) return `${name}=${encodeURIComponent(MASK)}`;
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

  // A plain fragment's piece that reads as a key: a path segment's key with no segment before it, or 16+ base64url with
  // both cases that is neither a slug nor a run of whole words (#ProductDetails). planque's `fragmentKey` matches.
  const FRAGMENT_KEY = /^[A-Za-z0-9_-]{16,}$/;
  // A whole fragment that is one key in base64 or base64url, padded or not (#<key>==, #ab+c/d…): read before it could pass
  // as a route or as parameters; with a /, unless every part of it is a word. planque's `fragmentWholeKey` matches.
  const FRAGMENT_WHOLE_KEY = /^[A-Za-z0-9+/_-]{16,}={0,2}$/;
  function fragmentWholeKey(route) {
    if (route.startsWith("!")) return false;
    let plain;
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
  function fragmentKey(piece) {
    if (!piece) return false;
    let plain;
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

  /** What stands after an address's #, read value by value as the rest of the address is: a route (#/reset/<key>,
   *  #!/reset/<key>) as a path, parameters (#state=…, and after a ? of its own) as a query, and a plain piece that reads as a
   *  key (a file share's #<key>, #!<id>!<key>) masked whole, so #reviews and #area_type=offices stay. Beside a sign-in's
   *  token or code every value is masked. planque's `maskFragment` answers the same. */
  function maskFragment(frag) {
    const all = bringsSignIn(frag);
    const q = frag.indexOf("?");
    let route = q < 0 ? frag : frag.slice(0, q);
    // A whole key comes first: its = padding or a / in it would otherwise send it down the parameter or route path.
    if (fragmentWholeKey(route)) route = encodeURIComponent(MASK);
    else route = route.includes("=") ? maskFragmentPairs(route, all) : maskPlace(route);
    return q < 0 ? route : route + "?" + maskFragmentPairs(frag.slice(q + 1), all);
  }

  /** maskQuery on a fragment's parameters, where a name can stand at a route's end (#/cb/code=…), a piece with no value can
   *  be a route, and each pair with a sign-in's token or code in it has its value masked. With all, each value is masked
   *  whatever its name, and so is a piece with no name that isn't a route. */
  function maskFragmentPairs(raw, all) {
    return raw
      .split(/([&;])/)
      .map((pair, i) => {
        if (i % 2 === 1) return pair;
        const eq = pair.indexOf("=");
        if (all && eq < 0 && pair && !pair.includes("/")) return encodeURIComponent(MASK);
        const masked = CREDENTIAL_FRAGMENT.test(pair) || (all && eq >= 0 && eq < pair.length - 1) ? pair.slice(0, eq + 1) + encodeURIComponent(MASK) : maskQuery(pair);
        const at = masked.indexOf("=");
        return at < 0 ? maskPlace(masked) : maskPlace(masked.slice(0, at)) + masked.slice(at);
      })
      .join("");
  }

  /** A fragment's piece that holds no value: a path where it has a /, and else each part between ! or &. */
  function maskPlace(piece) {
    if (piece.includes("/")) return piece.startsWith("!") ? "!" + maskPath(piece.slice(1)) : maskPath(piece);
    return piece.split(/([!&])/).map((p, i) => (i % 2 === 0 && fragmentKey(p) ? encodeURIComponent(MASK) : p)).join("");
  }

  /** A link's URL with any user info removed and each credential parameter's value masked, in the query and in a
   *  fragment that holds parameters (`#/reset?key=…`, `#state=…`); a plain fragment's pieces that read as keys are masked
   *  (`#<key>`, `#!<id>!<key>`). "" when it isn't https. planque's `MaskURL` answers the same, case for case (vectors/url-mask.json). */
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
    if (frag) out += "#" + maskFragment(frag);
    return out;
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

  /** Whether a field is a password field, by the shared rule (vectors/page-look.json): `a` is its attributes (type,
   *  autocomplete, name, id, aria-label, placeholder, data-elements), its label elements (`labels`, as `el.labels` gives
   *  them) or one label's text (`label`), each read within the bound (`LABELS`), and whether it was ever drawn
   *  as a password (`was_password`). The page read, a look and planque's hosted browser all read a field this way. */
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

  // A card or a code field, by the same shared rule (vectors/page-look.json `kinds`): a look stops on either (`look_payment`,
  // `look_code`), so neither ever reaches a picture. Patterns on the field's name, id, aria-label and data-elements; whole
  // entries on its words (name, id, aria-label, placeholder, data-elements, split as `wordsOf`).
  const CARD_AUTOCOMPLETE = new RegExp("cc-number|cc-csc|cc-exp", "i");
  const CARD_NAMES = new RegExp("card.?number|cardnum|cc.?num|cvc|cvv|csc|card.?code|security.?code|expir|exp.?date|cc-?exp|pan\\b", "i");
  const CARD_WORDS = ["card no", "cardno", "credit card", "creditcard", "ccn"];
  const CODE_AUTOCOMPLETE = new RegExp("one-time-code", "i");
  const CODE_NAMES = new RegExp("otp|one.?time|verification.?code|2fa|mfa|sms.?code|auth.?code|passcode|pin\\b", "i");
  const CODE_WORDS = ["otp", "totp", "pin", "pincode", "passcode", "token", "2 fa", "tfa", "mfa", "one time", "two factor", "verification code", "confirmation code", "auth code", "login code", "access code", "sms code"];

  /** A field's kind for a look: "password", "card", "code", or "" (vectors/page-look.json, the first that holds). */
  function fieldKind(a) {
    if (passwordField(a)) return "password";
    const ac = String(a.autocomplete || "");
    const named = ["name", "id", "aria-label", "data-elements"].map((k) => String(a[k] || "")).join(" ");
    const words = " " + wordsOf(["name", "id", "aria-label", "placeholder", "data-elements"].map((k) => String(a[k] || "")).join(" ")) + " ";
    const held = (list) => list.some((e) => words.includes(" " + e + " "));
    if (CARD_AUTOCOMPLETE.test(ac) || CARD_NAMES.test(named) || held(CARD_WORDS)) return "card";
    if (CODE_AUTOCOMPLETE.test(ac) || CODE_NAMES.test(named) || held(CODE_WORDS)) return "code";
    return "";
  }

  /** A frame that takes a payment: its src, name and title, joined by spaces, match the vector's `payment_frames`. */
  const PAYMENT_FRAMES = new RegExp("stripe|paypal|adyen|braintree|checkout\\.com|klarna|mollie|squareup|worldpay|payment|card|pay\\.google\\.com|apple\\.com/apple-pay", "i");
  function paymentFrame(f) {
    return PAYMENT_FRAMES.test([f.src || "", f.name || "", f.title || ""].join(" "));
  }

  /**
   * Whether a page's shown text holds a full card number, an IBAN, a key or a credential in an address (the look's
   * `look_secret_text`), as planque's SecretInText reads it: on copies with invisible characters (Cf, M) dropped and, since a
   * dropped one can join a key to the word before it, also read as a space; every space and whitespace run as one space; fullwidth
   * letters and every decimal digit as ASCII; and, for an IBAN, upper case with dashes, dots, slashes and underscores as spaces.
   * Anything the page read masks, or a picture would cover, counts.
   */
  function secretInText(text) {
    const plain = (sep) => {
      let out = "";
      for (const c of String(text || "")) {
        if (/[\p{Cf}\p{M}]/u.test(c)) {
          out += sep;
          continue;
        }
        const cp = c.codePointAt(0);
        if (cp >= 0xff01 && cp <= 0xff5e) out += String.fromCodePoint(cp - 0xfee0);
        else if (/\p{Nd}/u.test(c)) out += String(digitOf(cp));
        else out += c;
      }
      return out.replace(/[\p{Zs}\s]+/gu, " ");
    };
    const copies = [plain(""), plain(" ")].flatMap((c) => [c, c.toUpperCase().replace(/[-./_]/g, " ")]);
    return copies.some((c) => maskText(c) !== c || secretSpans(c).length > 0);
  }

  /** The look's lists as written here, for the test that holds them to the vector. */
  const LOOK_LISTS = Object.freeze({
    card_autocomplete: CARD_AUTOCOMPLETE.source, card_names: CARD_NAMES.source, card_words: CARD_WORDS,
    code_autocomplete: CODE_AUTOCOMPLETE.source, code_names: CODE_NAMES.source, code_words: CODE_WORDS,
    payment_frames: PAYMENT_FRAMES.source,
  });

  /** The password lists as written here, for the test that holds them to the vector. */
  const PASSWORD_LISTS = Object.freeze({
    password_autocomplete: PASSWORD_AUTOCOMPLETE.source, password_names: PASSWORD_NAMES.source,
    password_words: PASSWORD_WORDS, password_phrases: PASSWORD_PHRASES,
  });

  root.TafsMask = {
    maskText, maskSecrets, maskCodes, maskURL, secretSpans, CREDENTIAL_WORDS, CODE_LABELS, JOINED_LANGUAGES, STATED_WORDS, STATED_IS, PIN_WORDS, PIN_IS, statedPasswords, luhn, MASK, digitOf, DIGIT_ZEROS, SEPARATOR_RANGES,
    passwordField, wordsOf, PASSWORD_LISTS, LABELS, labelsText, labelled, userInfos, fieldKind, paymentFrame, secretInText, LOOK_LISTS,
  };
})(globalThis);
