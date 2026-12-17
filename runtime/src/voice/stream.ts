import { firstSentenceOf, forModel } from "./mask.js";

/**
 * A spoken send's run, as the voice may hear it. tafs cloud streams the run (POST /v1/tafs/{id}/messages/stream);
 * each event becomes what the call needs, masked here, before anything reaches the voice: its steps as short status
 * words, a held call as KIFF's own record of it, the answer's first sentence as soon as it's written, and the answer
 * with the addresses it shows read from the raw text. Nothing here is ever sent back to the taf.
 */

export interface StreamEvent {
  event: string;
  data: Record<string, unknown>;
}

/** Server-sent events, one {event, data} per block. A block that isn't JSON is an empty one. */
export async function* sseEvents(body: AsyncIterable<Uint8Array>): AsyncGenerator<StreamEvent> {
  const dec = new TextDecoder();
  let buf = "";
  for await (const chunk of body) {
    buf += dec.decode(chunk, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      let event = "message";
      let data = "";
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data += line.slice(5).trim();
      }
      let parsed: Record<string, unknown> = {};
      try {
        const v = data ? (JSON.parse(data) as unknown) : {};
        if (v && typeof v === "object" && !Array.isArray(v)) parsed = v as Record<string, unknown>;
      } catch { /* an empty one */ }
      yield { event, data: parsed };
    }
  }
}

/** An address read out as written must be plain: Latin letters, digits and . _ % + -, so each character is what it sounds like. */
const PLAIN_ADDRESS = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
/** The longest address read out. A longer one is never cut: it's said to be too long to read, and it's on the screen. */
export const ADDRESS_SAID_MAX = 120;
export const NOT_PLAIN = "(it has characters that aren't plain Latin)";
/** The most of a held mail's To, Cc or Bcc said aloud; past that, how many more. */
export const HELD_SAID_MAX = 10;
export const TOO_LONG = "an address too long to read out; it's on the screen";

/**
 * An address as the read-back says it: every character as written, never a name or a company drawn from it, and never
 * masked. Only < > " and control characters are dropped (they could close the note it goes in). One with a character
 * outside plain Latin is said as written and marked, so a look-alike isn't heard as the address it imitates.
 */
export function spokenAddress(a: string): string | null {
  const addr = String(a).replace(/[<>"\p{Cc}]/gu, " ").replace(/\s+/g, " ").trim();
  const at = addr.lastIndexOf("@");
  if (at < 1 || at === addr.length - 1) return null;
  if (addr.length > ADDRESS_SAID_MAX) return TOO_LONG;
  const said = `${addr.slice(0, at).trim()} at ${addr.slice(at + 1).trim().split(".").join(" dot ")}`;
  return PLAIN_ADDRESS.test(addr) ? said : `${said} ${NOT_PLAIN}`;
}

/** The address in a To, Cc or Bcc as a call wrote it: the part in < > when there is one, never its display name. */
export function addressOnly(a: string): string {
  const m = /<([^<>]*@[^<>]*)>\s*$/.exec(String(a));
  return m ? m[1]! : String(a);
}

/** The addresses the taf's answer shows, from its raw text, in the order written, each as said. None: null. */
export function addressesOf(answer: string): string[] | null {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of String(answer).matchAll(/[^\s@<>"(),;:]+@[^\s@<>"(),;:]+\.[^\s@<>"(),;:.]{2,}/gu)) {
    const a = m[0].replace(/[.]+$/, "");
    if (seen.has(a)) continue;
    seen.add(a);
    const said = spokenAddress(a);
    if (said) out.push(said);
  }
  return out.length ? out : null;
}

export interface HeldMail {
  to: string[];
  more_to: number;
  cc: string[];
  more_cc: number;
  bcc: string[];
  more_bcc: number;
  subject: string;
  lines: string;
  more: boolean;
}

/**
 * What a held mail send says, from KIFF's own record of the held call (its mail parts, drawn from the call's own
 * arguments): every To, copy and hidden copy as written, up to HELD_SAID_MAX each and how many more, then the subject
 * and the body's first lines, masked as an answer is. Null when KIFF draws no mail for it.
 */
export function heldMailOf(mail: unknown, car: boolean): HeldMail | null {
  if (!mail || typeof mail !== "object") return null;
  const m = mail as Record<string, unknown>;
  const list = (xs: unknown) => (Array.isArray(xs) ? xs : []).filter((x): x is string => typeof x === "string" && x.includes("@"));
  const said = (xs: string[]) => xs.slice(0, HELD_SAID_MAX).map((a) => spokenAddress(addressOnly(a))).filter((a): a is string => Boolean(a));
  const more = (xs: string[]) => xs.length - said(xs).length;
  const to = list(m.to);
  if (!to.length) return null;
  const body = String(m.body ?? "");
  const first = body.split(/\n+/).map((l) => l.trim()).filter(Boolean).slice(0, 3).join(" ");
  const cc = list(m.cc), bcc = list(m.bcc);
  return {
    to: said(to), more_to: more(to), cc: said(cc), more_cc: more(cc), bcc: said(bcc), more_bcc: more(bcc),
    // No < or >: the taf wrote these, and they mustn't close the voice's note and add a To of their own.
    subject: forModel(String(m.subject ?? "").replace(/[<>]/g, " "), car, 120),
    lines: forModel(first.replace(/[<>]/g, " "), car, 300),
    more: first.length > 300 || body.split(/\n+/).filter((l) => l.trim()).length > 3,
  };
}

/** What a running tool does, from its class as KIFF lists it: a read reads; any other class acts. */
export type RunToolStatus = "reading" | "writing";

/** What the call hears of a run, in order. */
export type RunEvent =
  | { event: "session"; data: { session: string; run: string } }
  | { event: "status"; data: { kind: "state" | "activity"; words: string } }
  | { event: "acting"; data: { status: RunToolStatus } }
  | { event: "step"; data: { failed: boolean } }
  | { event: "held"; data: { card: string; mail: HeldMail | null } }
  | { event: "first_sentence"; data: { text: string } }
  | { event: "answer"; data: { text: string; addresses: string[] | null } }
  | { event: "end"; data: { status: string; code: string; words: string } };

/** A held call's record from KIFF (GET /v1/me/card-exceptions/{id}), its `mail` parts or null. */
export type HeldRecord = (card: string) => Promise<unknown>;

const CARD = /^[A-Za-z0-9_-]{1,80}$/;

/** A run's stream from tafs cloud, as the call hears it. */
export async function* runEvents(stream: AsyncIterable<StreamEvent>, car: boolean, heldRecord: HeldRecord): AsyncGenerator<RunEvent> {
  let answer = "";
  let first: string | null = null;
  for await (const { event, data } of stream) {
    switch (event) {
      case "session":
        yield { event: "session", data: { session: String(data.session ?? ""), run: String(data.run ?? "") } };
        break;
      case "state":
        if (data.words) yield { event: "status", data: { kind: "state", words: forModel(data.words, car, 120) } };
        break;
      case "activity": {
        // Only from the tool's class as KIFF lists it, never its words: a read is reading, every other class writing.
        if (typeof data.class === "string" && data.class) yield { event: "acting", data: { status: data.class === "read" ? "reading" : "writing" } };
        const w = data.step || data.words;
        if (w) yield { event: "status", data: { kind: "activity", words: forModel(w, car, 120) } };
        break;
      }
      case "step":
        yield { event: "step", data: { failed: data.failed === true } };
        break;
      case "held": {
        const card = String(data.exception ?? "");
        const mail = CARD.test(card) ? heldMailOf(await heldRecord(card).catch(() => null), car) : null;
        yield { event: "held", data: { card: CARD.test(card) ? card : "", mail } };
        break;
      }
      case "text": {
        answer += String(data.text ?? "");
        const sentence: string | null = first ? null : firstSentenceOf(answer, car);
        if (sentence) {
          first = sentence;
          yield { event: "first_sentence", data: { text: sentence } };
        }
        break;
      }
      case "end": {
        // Decided on the raw answer, before masking: the masked copy shows "(an email address)".
        const addresses = data.status === "COMPLETED" ? addressesOf(answer) : null;
        yield { event: "answer", data: { text: forModel(answer, car), addresses } };
        yield { event: "end", data: { status: String(data.status ?? ""), code: String(data.code ?? ""), words: forModel(data.words ?? "", car, 300) } };
        return;
      }
      case "error":
        yield { event: "end", data: { status: "ERROR", code: "stream", words: "" } };
        return;
    }
  }
}
