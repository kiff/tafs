import type { Fetch } from "../kiff.js";
import { HIDDEN_IN_NAMES } from "../plain.js";
import type { Arrival } from "./model.js";
import { address, displayName, htmlText, ownText } from "./text.js";

/**
 * The email door's provider: it receives mail for the tafs domain, tells
 * tafs cloud with a signed webhook naming the message, and sends the replies.
 * The webhook carries no body: tafs cloud reads the message once, takes its
 * text and the sender check's result, and keeps nothing else of it (no raw
 * headers, no HTML).
 */

/** A received email, as much as the door reads. */
export interface ReceivedEmail {
  id: string;
  from: string;
  to: string[];
  subject: string;
  messageID: string;
  text: string | null;
  html: string | null;
  /** Threading headers: References and In-Reply-To. */
  references: string;
  inReplyTo: string;
  /** Set: a header says a machine sent it (`automaticHeaders`). Nothing else of the headers is kept. */
  auto: boolean;
  attachments: number;
  /** Those attachments' file names, as the sender wrote them: never the files. */
  attachmentNames?: string[];
  /** The sender check, computed by the receiving server, not read from the message. */
  auth: { spf: string; dkim: string; dmarc: string } | null;
  created: string;
}

export interface OutgoingEmail {
  from: string;
  to: string;
  subject: string;
  text: string;
  inReplyTo?: string;
  references?: string;
  /** The provider sends one email per key, however often tafs cloud asks. */
  idempotencyKey: string;
  /**
   * tafs cloud's own mail that answers no message (the owner's copy of a door's answer, an answer report): asked for by
   * name of a self-hosted provider, which sends a reply only to its writer otherwise (chutchut's `notice`). Resend takes any
   * send, so nothing is added there.
   */
  notice?: boolean;
  /**
   * A door's own send (doors/send.ts): a taf's mail from its door to an address KIFF's Card allowed, answering no
   * message of theirs, or one in its thread. Asked for by name of a self-hosted provider, which sends it under its own
   * caps, apart from replies and notices (chutchut's `outbound`). Resend takes any send.
   */
  outbound?: boolean;
  /** The same words drawn in the account's brand kit (mail.ts), sent after the text; only to a self-hosted provider. */
  html?: string;
  /** The HTML's logo, a PNG in base64, sent as a part of the mail named `logo`. */
  logo?: string;
}

export interface EmailProvider {
  received(id: string): Promise<ReceivedEmail>;
  send(email: OutgoingEmail): Promise<void>;
  /** A phone door's call, as chutchut files it (GET /calls/{id}): only a provider with phone doors has it. */
  call?(id: string): Promise<ReceivedCall>;
  /**
   * A phone door's own greeting, set whole (PUT /phone/greetings/{number}) or cleared (null: DELETE), so its flow says
   * it before recording: only a provider with phone doors has it.
   */
  greet?(number: string, greeting: { text: string; busy: string; language: string } | null): Promise<void>;
  /**
   * A phone door's live words (doors/live.ts), set whole (PUT /phone/live/{number}) or cleared (null: DELETE), so its
   * flow answers with the voice AI, told only these; cleared, it takes voicemail again. Only a provider with phone doors.
   */
  live?(number: string, words: { opening: string; instructions: string; purpose: string; language: string } | null): Promise<void>;
}

/**
 * A call to a phone door, as chutchut gives it to tafs cloud: the number called (the door), the caller's last 4 digits
 * only (the full number stays in chutchut, for a person's call back), when and how long, whether anything was heard,
 * the voicemail's words and their language. Never the recording.
 */
export interface ReceivedCall {
  id: string;
  door: string;
  callerLast4: string;
  createdAt: string;
  seconds: number;
  heard: boolean;
  transcript: string;
  language?: string;
  /**
   * A live call: Connect's voice AI answered it inside the door's live words. Its turns, both sides in order, are the
   * call's record only: never a run's input, since a caller can steer what the bot says. The run reads `transcript`,
   * the caller's words alone, as for a voicemail.
   */
  mode?: "live";
  turns?: Array<{ who: "caller" | "assistant"; text: string }>;
}

const MAX_TURNS = 200;
const MAX_TURN = 2000;

/** The provider's call, read defensively: a field it doesn't send is empty, and last 4 digits are digits, at most 4. */
export function parseCall(raw: unknown): ReceivedCall {
  const r = (raw ?? {}) as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const last4 = s(r.caller_last4).replace(/\D/g, "").slice(-4);
  const seconds = typeof r.seconds === "number" && Number.isFinite(r.seconds) && r.seconds >= 0 ? Math.round(r.seconds) : 0;
  const language = s(r.language).trim();
  return { id: s(r.id), door: s(r.door), callerLast4: last4, createdAt: s(r.created_at), seconds, heard: r.heard === true, transcript: s(r.transcript),
    ...(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(language) ? { language } : {}),
    ...(r.mode === "live" ? { mode: "live" as const, turns: turnsOf(r.turns) } : {}) };
}

function turnsOf(raw: unknown): NonNullable<ReceivedCall["turns"]> {
  if (!Array.isArray(raw)) return [];
  const out: NonNullable<ReceivedCall["turns"]> = [];
  for (const t of raw.slice(0, MAX_TURNS)) {
    const who = (t as { who?: unknown })?.who;
    const text = (t as { text?: unknown })?.text;
    if ((who === "caller" || who === "assistant") && typeof text === "string" && text.trim() !== "") out.push({ who, text: text.trim().slice(0, MAX_TURN) });
  }
  return out;
}

export class EmailError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const API = "https://api.resend.com";

/**
 * The email provider's API the deployment uses: Resend's, unless the doors secret names another (`email_api_base`),
 * such as a self-hosted inbox that answers the same two routes (`GET /emails/receiving/{id}`, `POST /emails`) and signs
 * its deliveries the same way. Only an https origin, with a path or none: anything else is undefined, and the email
 * door isn't offered, so the deployment's key is never sent where it wasn't meant to go (to Resend in place of the one
 * named, or over plain http).
 */
export function emailAPIBase(named: unknown): string | undefined {
  if (named === undefined || named === "") return API;
  if (typeof named !== "string") return undefined;
  let u: URL;
  try {
    u = new URL(named.trim());
  } catch {
    return undefined;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.search || u.hash || !u.hostname) return undefined;
  return `${u.origin}${u.pathname}`.replace(/\/+$/, "");
}

/** The provider's HTTP API, with the deployment's key. */
export function emailProvider(apiKey: string, doFetch: Fetch = fetch, base = API): EmailProvider {
  const headers = { authorization: `Bearer ${apiKey}`, accept: "application/json" };
  return {
    async received(id) {
      if (!/^[A-Za-z0-9-]{1,100}$/.test(id)) throw new EmailError(400, "not an email id");
      const res = await doFetch(`${base}/emails/receiving/${id}`, { headers });
      if (!res.ok) throw new EmailError(res.status, `the email provider answered ${res.status}`);
      return parseReceived(await res.json());
    },
    // Only through a provider of our own (chutchut): Resend has no phone doors.
    ...(base !== API ? {
      async call(id: string) {
        if (!/^[A-Za-z0-9-]{1,100}$/.test(id)) throw new EmailError(400, "not a call id");
        const res = await doFetch(`${base}/calls/${id}`, { headers });
        if (!res.ok) throw new EmailError(res.status, `the provider answered ${res.status}`);
        return parseCall(await res.json());
      },
      async live(number: string, words: { opening: string; instructions: string; purpose: string; language: string } | null) {
        if (!/^\+[1-9][0-9]{6,14}$/.test(number)) throw new EmailError(400, "not a phone number");
        const res = await doFetch(`${base}/phone/live/${encodeURIComponent(number)}`, words
          ? { method: "PUT", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(words) }
          : { method: "DELETE", headers });
        // A chutchut from before its live route answers a clear 404: nothing can be live there, so it's cleared. A number's
        // claim clears it first and is given back when that fails, so this keeps claims working on such a chutchut.
        if (!words && res.status === 404) return;
        if (!res.ok) throw new EmailError(res.status, `the provider answered ${res.status}`);
      },
      async greet(number: string, greeting: { text: string; busy: string; language: string } | null) {
        if (!/^\+[1-9][0-9]{6,14}$/.test(number)) throw new EmailError(400, "not a phone number");
        const res = await doFetch(`${base}/phone/greetings/${encodeURIComponent(number)}`, greeting
          ? { method: "PUT", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(greeting) }
          : { method: "DELETE", headers });
        if (!res.ok) throw new EmailError(res.status, `the provider answered ${res.status}`);
      },
    } : {}),
    async send(e) {
      const res = await doFetch(`${base}/emails`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json", "idempotency-key": e.idempotencyKey },
        body: JSON.stringify({
          from: e.from, to: [e.to], subject: e.subject, text: e.text,
          ...(e.inReplyTo ? { headers: { "In-Reply-To": e.inReplyTo, References: e.references || e.inReplyTo } } : {}),
          ...(e.notice && base !== API ? { notice: true } : {}),
          ...(e.outbound && base !== API ? { outbound: true } : {}),
          // A branded mail goes as HTML with its logo inside the mail only through a provider that sends it as one
          // (chutchut's raw MIME); through Resend it goes as its text, as before.
          ...(e.html && base !== API ? { html: e.html, ...(e.logo ? { logo: e.logo } : {}) } : {}),
        }),
      });
      if (!res.ok) throw new EmailError(res.status, `the email provider answered ${res.status}`);
    },
  };
}

/** The provider's answer, read defensively: a field it doesn't send is empty. */
export function parseReceived(raw: unknown): ReceivedEmail {
  const r = (raw ?? {}) as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : typeof v === "string" ? [v] : []);
  const headers = (typeof r.headers === "object" && r.headers !== null ? r.headers : {}) as Record<string, unknown>;
  const header = (name: string) => {
    const found = Object.entries(headers).find(([k]) => k.toLowerCase() === name);
    return found ? s(Array.isArray(found[1]) ? found[1][0] : found[1]) : "";
  };
  const auth = r.authentication as Record<string, unknown> | null | undefined;
  return {
    id: s(r.id),
    from: s(r.from),
    to: [...list(r.to), ...list(r.received_for)],
    subject: s(r.subject),
    messageID: s(r.message_id) || header("message-id"),
    text: typeof r.text === "string" ? r.text : null,
    html: typeof r.html === "string" ? r.html : null,
    references: header("references"),
    inReplyTo: header("in-reply-to"),
    auto: automaticHeaders(header),
    attachments: Array.isArray(r.attachments) ? r.attachments.filter((a) => (a as { content_disposition?: unknown })?.content_disposition !== "inline").length : 0,
    attachmentNames: Array.isArray(r.attachments) ? r.attachments
      .filter((a) => (a as { content_disposition?: unknown })?.content_disposition !== "inline")
      .map((a) => s((a as { filename?: unknown })?.filename)).filter(Boolean) : [],
    auth: auth && typeof auth === "object" ? { spf: s(auth.spf), dkim: s(auth.dkim), dmarc: s(auth.dmarc) } : null,
    created: s(r.created_at),
  };
}

/**
 * Whether a header says a machine sent the mail (RFC 3834's Auto-Submitted other than "no"; Precedence bulk, list or
 * junk; a mailing list's List-Id or List-Unsubscribe; a bounce's empty Return-Path). Such mail is never answered on its
 * own, so an auto-reply and a door never write to each other.
 */
export function automaticHeaders(header: (name: string) => string): boolean {
  const submitted = header("auto-submitted").trim().toLowerCase();
  if (submitted && !/^no\b/.test(submitted)) return true;
  if (/^(bulk|list|junk)\b/.test(header("precedence").trim().toLowerCase())) return true;
  if (header("list-id").trim() || header("list-unsubscribe").trim()) return true;
  return header("return-path").replace(/\s/g, "") === "<>";
}

/** Whether an address is a machine's by its name: a bounce's or a no-reply sender's. */
export function automaticAddress(addr: string): boolean {
  const local = addr.slice(0, addr.lastIndexOf("@")).toLowerCase();
  return /^(mailer-daemon|postmaster)$/.test(local) || /^(do-?not-?reply|no-?reply|no_reply|noreply)([+._-].*)?$/.test(local);
}

/**
 * Whether the email is the sender's own: DMARC passed, and nothing less. DMARC is the one check that ties the
 * signature or the envelope to the From domain. A DKIM "pass" alone isn't: a provider's DKIM verdict passes any
 * valid signature, from any domain, so on a From domain with no DMARC record a forger signing with their own
 * domain would pass it. SPF alone checks the envelope sender, not From. These results come from the receiving
 * server, not the message. No result is no proof.
 */
export function provenSender(auth: ReceivedEmail["auth"]): { proven: boolean; spoofed: boolean } {
  if (!auth) return { proven: false, spoofed: false };
  // A failed DMARC is never outweighed: whatever else passed, it wasn't for the From domain.
  if (auth.dmarc === "fail") return { proven: false, spoofed: true };
  return { proven: auth.dmarc === "pass", spoofed: false };
}

/**
 * Whether an address is one of tafs cloud's own senders. An entry with an @ is one sender, matched whole, so a
 * sending address on a domain people also write from mutes only itself. An entry without one is a domain, matched by
 * the domain after the address's last @, compared whole: "kiff.dev" holds "notifications@kiff.dev" and
 * "x@mail.kiff.dev", never "x@notkiff.dev". The entries are the deployment's (the doors' own domain and
 * DOORS_OWN_MAIL_DOMAINS), never a list in code.
 */
export function ownDomain(addr: string, domains: readonly string[]): boolean {
  const at = addr.lastIndexOf("@");
  if (at < 0) return false;
  const whole = addr.trim().toLowerCase().replace(/\.$/, "");
  const host = addr.slice(at + 1).toLowerCase().replace(/\.$/, "");
  if (!host) return false;
  return domains.some((raw) => {
    const d = raw.trim().toLowerCase().replace(/^\.+|\.$/g, "");
    const one = d.lastIndexOf("@");
    // One sender: a local part, then a domain with a dot.
    if (one >= 0) return one > 0 && d.slice(one + 1).includes(".") && whole === d;
    return d.includes(".") && (host === d || host.endsWith(`.${d}`));
  });
}

/**
 * The email as a door's arrival, to the first address it was sent to on the
 * tafs domain; undefined when none is.
 */
export function emailArrival(e: ReceivedEmail, domain: string, own: readonly string[] = []): Arrival | undefined {
  const d = domain.toLowerCase();
  const to = e.to.map(address).find((a) => a.endsWith(`@${d}`));
  if (!to) return undefined;
  const from = address(e.from);
  if (!from) return undefined;
  // A From naming several mailboxes proves none of them: it can only knock.
  const many = (e.from.match(/@/g) ?? []).length > 1;
  const checked = provenSender(e.auth);
  const proven = checked.proven && !many;
  const spoofed = checked.spoofed;
  // Our own mail, by any address its From names, whatever DMARC says: a forwarded or unchecked copy of a sign-in code
  // carries it as well, and a forger's mail on our domains only gets a muted knock.
  // Split, never scanned with a pattern that restarts at each character: the sender writes the header, at any length.
  const ours = [from, ...e.from.split(/[\s<>,;"]+/)].some((m) => m.includes("@") && ownDomain(m, [d, ...own]));
  const body = ownText(e.text ?? htmlText(e.html ?? ""));
  const refs = e.references.split(/\s+/).filter(Boolean);
  const subject = e.subject.replace(HIDDEN_IN_NAMES, "");
  const names = (e.attachmentNames ?? []).map((n) => n.replace(HIDDEN_IN_NAMES, "")).filter((n) => n.trim());
  return {
    route: `email:${to}`,
    id: e.messageID || e.id,
    from,
    ...(displayName(e.from) ? { name: displayName(e.from) } : {}),
    proven,
    ...(spoofed ? { spoofed } : {}),
    ...(ours ? { ours: true as const } : {}),
    ...(e.auto || automaticAddress(from) ? { auto: true } : {}),
    // A stranger's subject and file names lose the characters that turn text around or hide it (HIDDEN_IN_NAMES), as their
    // name does: "Invoice <U+202E>fdp.exe" can't be drawn as "Invoice exe.pdf" on the thread or a reply's "Re:".
    ...(subject ? { subject: subject.slice(0, 300) } : {}),
    text: body,
    attachments: e.attachments,
    ...(names.length ? { attachmentNames: names } : {}),
    thread: { message_id: e.messageID, references: [...refs, e.messageID].filter(Boolean).join(" "), subject },
    // A thread is named by its first message: the root of References, else this one.
    threadKey: refs[0] || e.inReplyTo || e.messageID || e.id,
    at: e.created || new Date().toISOString(),
  };
}

/** "Re: <subject>", once. */
export function replySubject(subject: string | undefined): string {
  const s = (subject ?? "").trim();
  if (!s) return "Re: your message";
  return /^re:/i.test(s) ? s : `Re: ${s}`;
}

