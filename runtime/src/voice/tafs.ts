import { randomUUID } from "node:crypto";
import { VOICE_CALL_HEADER } from "../cloud/voice.js";
import type { EndReason, TafEvent, TafLink } from "./engine.js";
import { forModel } from "./mask.js";
import { voiceResults, type VoiceResult } from "./results.js";
import { runEvents, sseEvents } from "./stream.js";

/**
 * The relay's side of tafs cloud and KIFF for one call. Every call carries the call's voice session and the call's
 * credential, which tafs cloud checks against the call's record each time. The relay's own Entra token redeems the
 * ticket and ends the call, so a call whose session is gone (a sign-out) still ends and is settled. No word anyone
 * said is logged here.
 */

export interface Redeemed {
  call: string;
  taf: string;
  agent: string;
  lang: string;
  car: boolean;
  /** The taf's name, which the voice answers as when asked who it is. */
  name?: string;
  /** The person's IANA zone, which the voice says dates and times in. */
  zone?: string;
  credential: string;
  max_seconds: number;
  /** What set max_seconds, and so the reason the call ends with when it reaches it. */
  max_reason: "credits" | "day" | "time";
  expires_at: string;
  check_every_seconds: number;
}

export interface Endpoints {
  /** tafs cloud's API. */
  tafs: string;
  /** tafs cloud's stream route (the stream function's own URL in production). */
  stream: string;
  /** KIFF's API, for a held call's record. */
  kiff: string;
}

export class Refused extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

type Fetch = typeof fetch;

/** How long the relay's identity token may take before a call opens. */
export const UPSTREAM_MS = 5000;

/**
 * How long the ticket's redeem may take: longer than the token, since tafs cloud may start cold and opens KIFF's hold
 * inside it, and well inside the ticket's 60 s. A redeem that answers after it still opens the call; the next start
 * ends that call once two checks' time passes with no check.
 */
export const REDEEM_MS = 15_000;

async function codeOf(r: Response): Promise<{ code: string; words: string }> {
  const j = (await r.json().catch(() => ({}))) as { code?: unknown; error?: unknown };
  return { code: typeof j.code === "string" ? j.code : "", words: forModel(typeof j.error === "string" ? j.error : "", false, 300) };
}

/** Redeems the app's ticket with the relay's Entra token: the call, and its credential, which never reaches the app. */
export async function redeem(ep: Endpoints, relayToken: string, ticket: string, voiceSession: string, f: Fetch = fetch, ms = REDEEM_MS): Promise<Redeemed> {
  let r: Response;
  try {
    r = await f(`${ep.tafs}/v1/voice/redeem`, {
      method: "POST",
      headers: { authorization: `Bearer ${relayToken}`, "content-type": "application/json" },
      body: JSON.stringify({ ticket, voice_session: voiceSession }),
      signal: AbortSignal.timeout(ms),
    });
  } catch (err) {
    // A redeem that doesn't answer in time ends the call with its own code, never a socket left waiting.
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) throw new Refused(504, "redeem_timeout");
    throw err;
  }
  if (!r.ok) throw new Refused(r.status, (await codeOf(r)).code || "redeem");
  const j = (await r.json()) as Partial<Redeemed>;
  if (typeof j.call !== "string" || typeof j.taf !== "string" || typeof j.credential !== "string" || typeof j.max_seconds !== "number") throw new Refused(502, "redeem_shape");
  return {
    call: j.call, taf: j.taf, agent: String(j.agent ?? ""), lang: String(j.lang ?? "en"), car: j.car === true,
    ...(typeof j.name === "string" && j.name ? { name: j.name.slice(0, 80) } : {}), ...(typeof j.zone === "string" && j.zone ? { zone: j.zone } : {}),
    credential: j.credential, max_seconds: j.max_seconds,
    max_reason: j.max_reason === "credits" || j.max_reason === "day" ? j.max_reason : "time", expires_at: String(j.expires_at ?? ""), check_every_seconds: Number(j.check_every_seconds) || 15,
  };
}

/** What a refusal of the call's credential means for the call: the reason it ends with. */
export function endReasonOf(code: string): EndReason {
  if (code === "consent_a") return "consent";
  if (code === "session_ended" || code === "signed_out") return "signed_out";
  if (code === "voice_day_used") return "day";
  if (code === "voice_credits") return "credits";
  return "error";
}

export class CallLink implements TafLink {
  private session = "";
  private run = "";

  constructor(
    private readonly ep: Endpoints,
    private readonly voiceSession: string,
    private readonly call: Redeemed,
    private readonly relayToken: () => Promise<string>,
    private readonly f: Fetch = fetch,
  ) {}

  private headers(json = false): Record<string, string> {
    return {
      authorization: `Bearer ${this.voiceSession}`,
      [VOICE_CALL_HEADER]: this.call.credential,
      "accept-language": this.call.lang,
      ...(json ? { "content-type": "application/json" } : {}),
    };
  }
  private taf(path: string) {
    return `/v1/tafs/${encodeURIComponent(this.call.taf)}${path}`;
  }

  async *send(words: string, message: string, signal: AbortSignal): AsyncIterable<TafEvent> {
    const r = await this.f(`${this.ep.stream}${this.taf("/messages/stream")}`, {
      method: "POST",
      signal,
      headers: { ...this.headers(true), accept: "text/event-stream" },
      body: JSON.stringify({ text: words, spoken: true, client_message_id: message }),
    });
    if (!r.ok || !r.body) {
      const { code, words: said } = await codeOf(r);
      yield { event: "refused", data: { status: r.status, code, words: said } };
      return;
    }
    this.session = "";
    this.run = "";
    for await (const e of runEvents(sseEvents(r.body as unknown as AsyncIterable<Uint8Array>), this.call.car, (card) => this.heldRecord(card))) {
      if (e.event === "session") {
        this.session = e.data.session;
        this.run = e.data.run;
      }
      yield e;
    }
  }

  /** A held call's record from KIFF: the held list (the one read a voice session has), then the one card. */
  async heldRecord(card: string): Promise<unknown> {
    const r = await this.f(`${this.ep.kiff}/v1/me/card-exceptions?status=held`, { headers: { authorization: `Bearer ${this.voiceSession}`, accept: "application/json", "accept-language": this.call.lang } });
    if (!r.ok) return null;
    const j = (await r.json().catch(() => ({}))) as { exceptions?: Array<{ id?: unknown; mail?: unknown }> };
    return (j.exceptions ?? []).find((e) => e.id === card)?.mail ?? null;
  }

  async steer(words: string, message: string): Promise<boolean> {
    if (!this.run) return false;
    const r = await this.f(`${this.ep.tafs}${this.taf("/steer")}`, {
      method: "POST",
      headers: this.headers(true),
      body: JSON.stringify({ run: this.run, text: words, hold: true, client_message_id: message }),
    });
    return r.ok;
  }

  async stop(): Promise<void> {
    if (!this.session) return;
    await this.f(`${this.ep.tafs}${this.taf("/stop")}`, { method: "POST", headers: this.headers(true), body: JSON.stringify({ session: this.session }) });
  }

  async results(): Promise<VoiceResult[]> {
    const r = await this.f(`${this.ep.tafs}${this.taf("/conversation")}`, { headers: { ...this.headers(), accept: "application/json" } });
    if (!r.ok) throw new Refused(r.status, (await codeOf(r)).code);
    const j = (await r.json().catch(() => ({}))) as { results?: unknown };
    return voiceResults(Array.isArray(j.results) ? j.results : [], this.call.car);
  }

  /**
   * The check every 15 s: the seconds so far; what's left, or the refusal that ends the call. `more` is whether tafs
   * cloud may still extend the call's hold (undefined from one that never says, so the call ends at what's left, as before),
   * and `credits_per_minute` the rate past the included minutes, when it says one.
   */
  async check(seconds: number): Promise<{ left_seconds: number; more?: boolean; credits_per_minute?: number; included_seconds_left?: number }> {
    const r = await this.f(`${this.ep.tafs}/v1/voice/calls/${encodeURIComponent(this.call.call)}/check`, { method: "POST", headers: this.headers(true), body: JSON.stringify({ seconds }) });
    if (!r.ok) throw new Refused(r.status, (await codeOf(r)).code);
    const j = (await r.json()) as { left_seconds?: unknown; more?: unknown; credits_per_minute?: unknown; included_seconds_left?: unknown };
    const rate = typeof j.credits_per_minute === "number" && Number.isFinite(j.credits_per_minute) && j.credits_per_minute > 0 ? j.credits_per_minute : undefined;
    const included = typeof j.included_seconds_left === "number" && Number.isFinite(j.included_seconds_left) && j.included_seconds_left >= 0 ? Math.floor(j.included_seconds_left) : undefined;
    return { left_seconds: typeof j.left_seconds === "number" ? j.left_seconds : 0, ...(typeof j.more === "boolean" ? { more: j.more } : {}), ...(rate ? { credits_per_minute: rate } : {}), ...(included !== undefined ? { included_seconds_left: included } : {}) };
  }

  /**
   * The call's end: its last count and why, with the relay's own token and the call's credential (the call's session
   * may be gone already); then the voice session signs itself out.
   */
  async end(reason: EndReason, seconds: number): Promise<void> {
    const token = await this.relayToken().catch(() => "");
    await this.f(`${this.ep.tafs}/v1/voice/calls/${encodeURIComponent(this.call.call)}/end`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, [VOICE_CALL_HEADER]: this.call.credential, "content-type": "application/json" },
      body: JSON.stringify({ seconds, reason }),
    }).catch(() => undefined);
    await this.f(`${this.ep.kiff}/v1/auth/device/logout`, { method: "POST", headers: { authorization: `Bearer ${this.voiceSession}` } }).catch(() => undefined);
  }
}

export const newMessageID = randomUUID;
