// What the voice page may pass on to the Azure model from a taf's answer or a
// refusal: the words, without links, email addresses, account or card numbers,
// phone numbers or ids. In the car, amounts go too (`car`). The full answer
// stays in the chat, where the person reads it.

const AMOUNT =
  /(?:[€$£]\s?\d[\d.,  ]*\d|[€$£]\s?\d|\b\d[\d.,  ]*\d?\s?(?:€|\$|£|EUR|USD|GBP|CHF|euros?|dollars?|pounds?)(?![A-Za-z]))/gi;

const CREDENTIAL =
  /\b(pin|passwords?|passcodes?|pass ?phrase|codes?|otp|cvv|cvc|token|secret|api key|contrase(?:ñ|n)a|c(?:ó|o)digo|clave|mot de passe|kennwort|passwort)\b/i;

function digits(s: string): number {
  return (s.match(/\d/g) || []).length;
}

export function mask(text: unknown, car = false): string {
  let s = String(text ?? "");
  s = s.replace(/https?:\/\/\S+/gi, "(a link)");
  s = s.replace(/[^\s@<>()"'`]+@[^\s@<>()"'`]+\.[A-Za-z]{2,}/g, "(an email address)");
  // IBAN-shaped: two letters, two digits, then groups.
  s = s.replace(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g, "(an account number)");
  // A card or account number: 13 to 19 digits, with spaces or dashes.
  s = s.replace(/\b\d(?:[ -]?\d){12,18}\b/g, "(a card or account number)");
  // A phone number: nine digits or more (a date has eight).
  s = s.replace(/\+?\d[\d ().-]{7,}\d/g, (m) => (digits(m) >= 9 ? "(a phone number)" : m));
  // Ids: a prefix and a long tail (cus_…, sub_…, tok_…), or a long run of letters and digits.
  s = s.replace(/\b[a-z]{2,10}_[A-Za-z0-9_]{8,}\b/g, "(an id)");
  s = s.replace(/\b(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{20,}\b/g, "(an id)");
  // A code on a line that names one (PIN, password, code…), wherever the word
  // is on the line: "4417 is the PIN you set."
  s = s
    .split("\n")
    .map((line) => (CREDENTIAL.test(line) ? line.replace(/\b(?=[A-Za-z0-9-]*\d)[A-Za-z0-9-]{4,}\b/g, "(a code)") : line))
    .join("\n");
  if (car) s = s.replace(AMOUNT, "(an amount)");
  return s;
}

// The answer as the model gets it: masked, on one line, at most `max`
// characters.
export function forModel(text: unknown, car = false, max = 1500): string {
  const s = mask(text, car).replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

// The first full sentence of an answer still being written, for the voice to
// start on. Only once its line has ended (a newline): the masking rules look
// at the whole line ("4417 is the PIN you set" names the code after it). The
// text so far is masked as a whole, then the sentence is cut from the result.
// Until then: null.
export function firstSentenceOf(soFar: string, car = false, max = 300): string | null {
  const nl = soFar.search(/\S[^\n]*\n/) < 0 ? -1 : soFar.indexOf("\n", soFar.search(/\S/));
  if (nl < 0) return null;
  const line = mask(soFar, car).split("\n").find((l) => l.trim()) || "";
  const m = /^\s*([^]*?[.!?…])(?:\s|$)/.exec(line);
  if (!m) return null;
  const s = m[1]!.replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}
