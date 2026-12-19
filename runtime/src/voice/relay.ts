import http from "node:http";
import { VoiceCall, type EndReason, type Timing, type ToApp } from "./engine.js";
import { audioIn, heard, liveSession, liveURL, operatorFor, type LiveConfig } from "./live.js";
import { fromFar, responses, toFar, type LiveEvent } from "./responses.js";
import { acceptUpgrade, openSocket, type Frame, type Socket } from "./ws.js";
import { CallLink, endReasonOf, redeem, REDEEM_MS, Refused, UPSTREAM_MS, type Endpoints, type Redeemed } from "./tafs.js";

/**
 * The voice relay: one socket from the app per call, one to Azure Voice Live, and tafs cloud between them.
 * - The app's first message, within 5 s, is its hello: the ticket and the call's voice session. Anything else, or a
 *   ticket tafs cloud won't redeem, closes the socket before Azure is called.
 * - The relay redeems the ticket with its own identity's token, opens Voice Live with its own token, and sets the
 *   session itself. The app never holds a key or the call's credential.
 * - Every 15 s it reports the call's seconds; a refusal (a withdrawn consent, a sign-out, the day used) ends the call,
 *   and so do 30 s with no check acknowledged: a call is never left running past what's been counted.
 * - At the call's end it reports the last count with its own token, then signs the voice session out. The end's log
 *   line carries the call's seconds and Voice Live's token counts, the call's cost.
 * Its logs carry codes and counts only: no audio, no word anyone said, no header.
 */

export const HELLO_MS = 5000;
export const VOICE_OPEN_MS = 10000;
/** The codes a failed opening of Voice Live logs: the session never set up, the relay's token refused, or the socket. */
const OPEN_CODES = new Set(["voice_session", "voice_auth", "voice_connect"]);

/** The identity's own failure codes (managedIdentityToken): fixed, never a response's text. */
const IDENTITY_CODE = /^identity_[a-z0-9]{1,20}$/;

/** A promise that gives up after ms with `code`: for a step with no request of its own to cancel. */
function within<T>(p: Promise<T>, ms: number, code: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error(code)), ms)))]).finally(() => clearTimeout(timer));
}
/** The longest audio frame either way: 100 ms at 24 kHz, 16-bit, with room to spare. */
export const MAX_AUDIO = 16 << 10;

/** The voice's audio as the app takes it: frames of at most MAX_AUDIO bytes, whole samples each. */
export function audioFrames(pcm: Buffer): Buffer[] {
  const out: Buffer[] = [];
  for (let at = 0; at < pcm.length; at += MAX_AUDIO) out.push(pcm.subarray(at, Math.min(pcm.length, at + MAX_AUDIO)));
  return out;
}
/** A call with no check acknowledged for this long ends: what's been counted is never far behind the call. */
export const NO_ACK_MS = 30_000;
/**
 * An app that has sent nothing, not even a ping's answer, for this long is gone (an app left with the call on, a dropped
 * network, a socket that never closed): the call ends, counted only to when the app was last heard. Two checks' time.
 */
export const APP_QUIET_MS = 30_000;

/** The voice's facts (the call's length, the credits' minutes left) are renewed at most this often. */
export const FACTS_EVERY_MS = 60_000;

/** Voice Live's token counts over a call, from each response's usage: text, audio and cached input; text and audio output. */
interface Tokens { in_text: number; in_audio: number; in_cached: number; out_text: number; out_audio: number }

/** Adds one response.done's usage to the call's counts; anything that isn't a count adds nothing. */
export function addUsage(t: Tokens, ev: LiveEvent): void {
  const u = (ev.response as { usage?: Record<string, unknown> } | undefined)?.usage;
  if (!u || typeof u !== "object") return;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  const i = (u.input_token_details ?? {}) as Record<string, unknown>, o = (u.output_token_details ?? {}) as Record<string, unknown>;
  t.in_text += n(i.text_tokens);
  t.in_audio += n(i.audio_tokens);
  t.in_cached += n(i.cached_tokens);
  t.out_text += n(o.text_tokens);
  t.out_audio += n(o.audio_tokens);
}

/**
 * The counts an app's `mic` message may carry: its microphone's buffers and what became of them, its socket's sends,
 * and its player's: the buffers of the taf's voice it handed to the player (`played`) and those the player dropped
 * (`play_dropped`), so a call's end tells "the relay sent no voice" from "the app didn't play it"; and the voice's level
 * while it spoke, 0 to 32768, as the relay sent it (`voice_rms`, `voice_peak`) and as the app played it after its own gain
 * (`loud_rms`, `loud_peak`), so a call the person found too quiet says whether the voice came quiet or was played quiet;
 * and, on the iPad, why it didn't take the system's echo-cancelled input (`pad_ec`: 1 the system is too old, 2 not
 * available on that device and route, 3 it threw; 0 it took it; absent off an iPad, or from an app before the key), so a call on the raw microphone says why;
 * and the input the tap is on (`in_port`: 0 the device's own, 1 a Bluetooth hands-free, 2 a car, 3 another, 4 none) and how many
 * times the audio route changed during the call (`route_changes`), so a car call with no buffers says which input it
 * listened to; absent from an app before the keys.
 */
export const MIC_KEYS = ["buffers", "converted", "failed", "bytes", "channels", "rate", "sent", "send_failed", "processed", "peak", "played", "play_dropped",
  "voice_rms", "voice_peak", "loud_rms", "loud_peak", "pad_ec", "in_port", "route_changes"] as const;
/** How often an app's `mic` message is kept: one a second at most, whatever the app sends. */
export const MIC_EVERY_MS = 1000;

/**
 * An app's `mic` message as the counts its call's end logs (`mic_buffers`…): only MIC_KEYS, each a whole number from 0
 * to 2^31 − 1, anything else left out; undefined for any other message. Numbers only, so nothing the person said or any
 * text of the app's reaches the log. A call the relay ends (quiet) then still says whether the app's microphone gave
 * buffers, whether they converted, and whether its socket sent them.
 */
export function micCounts(text: string): Record<string, number> | undefined {
  let m: unknown;
  try {
    m = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!m || typeof m !== "object" || (m as { type?: unknown }).type !== "mic") return undefined;
  const out: Record<string, number> = {};
  for (const k of MIC_KEYS) {
    const v = (m as Record<string, unknown>)[k];
    if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 0x7fffffff) out[`mic_${k}`] = v;
  }
  return out;
}

/** Voice Live, as the relay holds it: send an event, hear events, close. */
export interface VoiceSocket {
  send(ev: LiveEvent): void;
  close(): void;
}
export type OpenVoice = (url: string, token: string, on: { event(ev: LiveEvent): void; closed(code: number): void }) => Promise<VoiceSocket>;

export interface RelayDeps {
  endpoints: Endpoints;
  live: LiveConfig;
  /** The relay's identity token for tafs cloud (its audience), for the redemption. */
  relayToken(): Promise<string>;
  /** The relay's identity token for Voice Live. */
  voiceToken(): Promise<string>;
  openVoice?: OpenVoice;
  fetch?: typeof fetch;
  /** Codes and counts only. */
  log?(fields: Record<string, string | number>): void;
  /** Tests only: shorter waits. */
  timing?: Partial<Timing> & { helloMs?: number; checkMs?: number; noAckMs?: number; appQuietMs?: number; upstreamMs?: number };
}

/** Voice Live over Node's own WebSocket client; the token goes in a header, never in the URL. */
export const openVoiceLive: OpenVoice = (url, token, on) =>
  new Promise((resolve, reject) => {
    const WS = (globalThis as { WebSocket?: new (u: string, o: unknown) => WebSocket }).WebSocket;
    if (!WS) return reject(new Error("no WebSocket client"));
    const ws = new WS(url, { headers: { authorization: `Bearer ${token}` } });
    let open = false;
    ws.onopen = () => {
      open = true;
      resolve({ send: (ev) => ws.send(JSON.stringify(ev)), close: () => ws.close() });
    };
    ws.onerror = () => {
      if (!open) reject(new Error("voice_connect"));
    };
    ws.onclose = (e) => {
      if (open) on.closed(e.code);
      else reject(new Error(`voice_closed_${e.code}`));
    };
    ws.onmessage = (m) => {
      try {
        const text = typeof m.data === "string" ? m.data : Buffer.from(m.data as ArrayBuffer).toString("utf8");
        on.event(JSON.parse(text) as LiveEvent);
      } catch { /* not an event */ }
    };
  });

/**
 * The relay's messages an app gets only when its hello lists them in `reads`: every app installed before them ends the
 * call on a type it doesn't know, so they never reach an app that didn't say it reads them. The voice still says what
 * they show. A name the relay doesn't send this way is ignored.
 */
export const OPT_IN_TO_APP: ReadonlySet<string> = new Set(["nudge", "minutes", "low_credit", "status"]);

function parseHello(f: Frame): { ticket: string; voice_session: string; reads: Set<string> } | null {
  if (f.kind !== "text" || f.text.length > 8192) return null;
  try {
    const j = JSON.parse(f.text) as Record<string, unknown>;
    if (j.type !== "hello" || typeof j.ticket !== "string" || typeof j.voice_session !== "string") return null;
    if (!j.ticket || j.ticket.length > 512 || !j.voice_session || j.voice_session.length > 4096) return null;
    const reads = new Set(Array.isArray(j.reads) ? j.reads.filter((x): x is string => typeof x === "string" && OPT_IN_TO_APP.has(x)) : []);
    return { ticket: j.ticket, voice_session: j.voice_session, reads };
  } catch {
    return null;
  }
}

/** One call, from the hello to its end. */
export class RelayCall {
  private call?: Redeemed;
  private link?: CallLink;
  private voice?: VoiceSocket;
  private engine?: VoiceCall;
  /** The app's last mute ({type: mute, on}): the person's microphone is off, and the app sends silence. */
  private muted = false;
  private readonly far = responses();
  private openedAt = 0;
  /** When a check was last acknowledged (the call's opening, before any), and whether one is on its way. */
  private ackedAt = 0;
  private checking = false;
  private readonly tokens: Tokens = { in_text: 0, in_audio: 0, in_cached: 0, out_text: 0, out_audio: 0 };
  /**
   * What reached the call, for its end's log line, counts only: the app's audio frames and their bytes taken, those that came
   * before the voice was open (dropped), and the times Voice Live heard speech start. A call that ends on quiet then says
   * whether no audio came, or audio came and no speech was heard in it.
   */
  private readonly heard = { frames_in: 0, bytes_in: 0, frames_early: 0, speech: 0 };
  /**
   * When, in ms from the voice's open, the call first reached each point: Voice Live heard speech start (`ms_to_speech`),
   * gave the person's first transcript (`ms_to_transcript`, never its words), and ended its first audio, the greeting
   * (`ms_to_greeting_end`); and when the phone first said its audio route changed (`ms_to_route_change`, from its mic
   * counts, so within one of them; negative before the open). Times only, so a slow start says where its seconds went (19 Dec:
   * the owner's call took about 10 s to start listening, and nothing said whether the greeting, a route change or Voice Live
   * held it). A point never reached is left out.
   */
  private readonly firsts: { ms_to_speech?: number; ms_to_transcript?: number; ms_to_greeting_end?: number; ms_to_route_change?: number } = {};
  private routeChanges = 0;
  /** When the phone first said its route changed (Date.now()), turned into `ms_to_route_change` at the end. */
  private routeChangedAt = 0;
  /** The app's own microphone and send counts, from its last `mic` message (micCounts), for the end's log line. */
  private mic: Record<string, number> = {};
  private micAt = 0;
  private timers: NodeJS.Timeout[] = [];
  private endTimer?: NodeJS.Timeout;
  /** The call's hold, in seconds from its open: the first hold's, then as each check says (an extend makes it longer). */
  private holdSeconds = 0;
  /** The time between checks, in ms, set at the call's open. */
  private checkEvery = 15_000;
  private factsAt = Date.now();
  private ended = false;
  private hello = false;
  /** The opt-in messages the app's hello said it reads (OPT_IN_TO_APP). */
  private reads = new Set<string>();
  /** Frees the wait for Voice Live's session, also when the call ends first. */
  private ready: () => void = () => undefined;

  constructor(private readonly app: Socket, private readonly d: RelayDeps) {
    this.timers.push(setTimeout(() => {
      if (!this.hello) this.refuse("hello_late");
    }, d.timing?.helloMs ?? HELLO_MS));
  }

  private log(fields: Record<string, string | number>) {
    this.d.log?.({ ...(this.call ? { call: this.call.call } : {}), ...fields });
  }
  private toApp(m: ToApp) {
    // An app that didn't list it in its hello would end the call on it (OPT_IN_TO_APP).
    if (OPT_IN_TO_APP.has(m.type) && !this.reads.has(m.type)) return;
    if (!this.app.closed) this.app.sendText(JSON.stringify(m));
  }
  /** Before a call exists: the socket closes, and nothing reaches Azure. */
  private refuse(code: string) {
    if (this.ended) return;
    this.ended = true;
    this.timers.forEach(clearTimeout);
    this.log({ event: "refused", code });
    this.app.close(1008);
  }
  private seconds(): number {
    return this.openedAt ? Math.min(this.holdSeconds, Math.ceil((Date.now() - this.openedAt) / 1000)) : 0;
  }
  /**
   * The seconds to report: the call's, but once the app has missed a ping (nothing from it for a check and a half: a check's
   * ping goes unanswered, with room for a late timer), only up to when it was last heard, so a call whose app is gone isn't
   * counted, or charged, past it. An app quiet of its own (muted, before it speaks) still answers each ping.
   */
  private counted(): number {
    const seconds = this.seconds();
    if (!this.openedAt || Date.now() - this.app.heardAt < this.checkEvery * 1.5) return seconds;
    return Math.min(seconds, Math.max(0, Math.ceil((this.app.heardAt - this.openedAt) / 1000)));
  }

  onFrame(f: Frame): void {
    if (this.ended) return;
    if (!this.hello) {
      const h = parseHello(f);
      if (!h) return this.refuse("hello_shape");
      this.hello = true;
      this.reads = h.reads;
      void this.begin(h.ticket, h.voice_session);
      return;
    }
    if (f.kind === "text") {
      // The app's counts may come before the voice is open, as its microphone starts first: kept, at most one a second.
      const mic = micCounts(f.text);
      if (mic) {
        const now = Date.now();
        // Read on every count the app sends, before the one-a-second keep, so the first route change is timed to its count.
        const routes = mic.mic_route_changes ?? 0;
        if (routes > this.routeChanges && !this.routeChangedAt) this.routeChangedAt = now;
        this.routeChanges = Math.max(this.routeChanges, routes);
        if (now - this.micAt >= MIC_EVERY_MS) [this.mic, this.micAt] = [mic, now];
        return;
      }
      // The app's mute, which may come before the voice is open: kept, and given to the call's engine once it's made.
      const muted = muteOf(f.text);
      if (muted !== undefined) {
        this.muted = muted;
        this.engine?.appMute(muted);
        return;
      }
    }
    if (!this.engine || !this.voice) { // audio before the voice is open is dropped
      if (f.kind === "binary") this.heard.frames_early++;
      return;
    }
    if (f.kind === "binary") {
      if (f.data.length === 0 || f.data.length > MAX_AUDIO || f.data.length % 2) return void this.end("error");
      this.heard.frames_in++;
      this.heard.bytes_in += f.data.length;
      this.voice.send(audioIn(f.data));
      return;
    }
    let type = "";
    try {
      type = String((JSON.parse(f.text) as { type?: unknown }).type ?? "");
    } catch { /* not a message */ }
    if (type === "stop") this.engine.appStop();
    else if (type === "hangup") void this.end("hangup");
    else if (type === "keep_going") this.engine.appKeepGoing();
    else if (type === "reminders_off") this.engine.appRemindersOff();
  }

  onClose(): void {
    if (!this.ended) void this.end(this.engine ? "hangup" : "error");
  }

  private async begin(ticket: string, voiceSession: string) {
    const f = this.d.fetch ?? fetch;
    const ms = this.d.timing?.upstreamMs ?? UPSTREAM_MS;
    const redeemMs = this.d.timing?.upstreamMs ?? REDEEM_MS;
    // Each step before the call opens says itself in the log, so a call that stops names where.
    this.log({ event: "hello" });
    let token: string;
    try {
      token = await within(this.d.relayToken(), ms, "identity_timeout");
    } catch (err) {
      return this.refuse(err instanceof Error && IDENTITY_CODE.test(err.message) ? err.message : "identity");
    }
    if (this.ended) return;
    try {
      this.call = await redeem(this.d.endpoints, token, ticket, voiceSession, f, redeemMs);
    } catch (err) {
      return this.refuse(err instanceof Refused ? (err.code === "redeem_timeout" ? err.code : `redeem_${err.status}`) : "redeem");
    }
    this.log({ event: "redeemed" });
    if (this.ended) return void new CallLink(this.d.endpoints, voiceSession, this.call, this.d.relayToken, f).end("hangup", 0);
    const call = this.call;
    this.link = new CallLink(this.d.endpoints, voiceSession, call, this.d.relayToken, f);
    try {
      const open = this.d.openVoice ?? openVoiceLive;
      const updated = new Promise<void>((ok) => (this.ready = ok));
      const token = await this.d.voiceToken().catch(() => { throw new Error("voice_auth"); });
      const voice = await open(liveURL(this.d.live), token, {
        event: (ev) => {
          if (ev.type === "session.updated") this.ready();
          this.fromVoice(ev);
        },
        closed: (code) => {
          this.log({ event: "voice_closed", code });
          void this.end("error");
        },
      });
      // The call ended while Voice Live was opening: its socket closes here, never left open.
      if (this.ended) return void voice.close();
      this.voice = voice;
      this.voice.send(liveSession(this.d.live, call.lang, { name: call.name, zone: call.zone, now: new Date(), ...(call.car ? { car: true } : {}) }));
      await Promise.race([updated, new Promise((_, no) => this.timers.push(setTimeout(() => no(new Error("voice_session")), VOICE_OPEN_MS)))]);
    } catch (err) {
      // A fixed code, never an error's own text.
      this.log({ event: "voice_failed", code: err instanceof Error && OPEN_CODES.has(err.message) ? err.message : "voice_connect" });
      return void this.end("error");
    }
    if (this.ended) return;
    this.openedAt = this.ackedAt = Date.now();
    this.engine = new VoiceCall({
      lang: call.lang,
      car: call.car,
      taf: this.link,
      toVoice: (ev) => this.voice && toFar(this.far, ev, (out) => this.voice?.send(out)),
      toApp: (m) => this.toApp(m),
      // Voice Live's deltas have no size limit; the app takes frames of at most 16 KB.
      audioToApp: (pcm) => { for (const frame of audioFrames(pcm)) if (!this.app.closed) this.app.sendBinary(frame); },
      end: (reason) => void this.end(reason),
      log: (code) => this.log({ event: code }),
      timing: this.d.timing,
    });
    // The call lasts while its hold does: each check sets how long that is now (an extend makes it longer).
    this.holdSeconds = call.max_seconds;
    this.until(call.max_seconds, call.max_reason);
    this.checkEvery = this.d.timing?.checkMs ?? call.check_every_seconds * 1000;
    this.timers.push(setInterval(() => void this.check(), this.checkEvery));
    // A ping at the open, so an app that sends nothing at first is heard from the open, not from its hello.
    this.app.ping();
    this.log({ event: "open", max_seconds: call.max_seconds });
    if (this.muted) this.engine.appMute(true);
    await this.engine.start();
  }

  private fromVoice(ev: LiveEvent) {
    if (ev.type === "response.done") addUsage(this.tokens, ev);
    if (this.ended) return;
    fromFar(this.far, ev, (out) => this.voice?.send(out));
    const h = heard(ev);
    if (h?.kind === "speech_started") this.heard.speech++;
    if (h && this.openedAt) {
      const key = h.kind === "speech_started" ? "ms_to_speech" : h.kind === "transcript" ? "ms_to_transcript" : h.kind === "audio_done" ? "ms_to_greeting_end" : undefined;
      if (key && this.firsts[key] === undefined) this.firsts[key] = Date.now() - this.openedAt;
    }
    if (h && this.engine) this.engine.onHeard(h);
  }

  /** The call has gone this long without an acknowledged check (tafs cloud or KIFF unreachable): it ends. */
  private unacknowledged(): boolean {
    return Date.now() - this.ackedAt >= (this.d.timing?.noAckMs ?? NO_ACK_MS);
  }

  private async check() {
    if (this.ended || !this.link) return;
    // An app that stopped answering ends the call, counted to when it was last heard (counted).
    if (Date.now() - this.app.heardAt >= (this.d.timing?.appQuietMs ?? APP_QUIET_MS)) {
      this.log({ event: "app_quiet" });
      return void this.end("error");
    }
    this.app.ping();
    // A check still on its way (one that hangs) isn't sent again; the call ends once 30 s pass with no acknowledgement.
    if (this.checking) return void (this.unacknowledged() && this.end("error"));
    this.checking = true;
    try {
      const seconds = this.counted();
      const answer = await this.link.check(seconds);
      const { more, credits_per_minute } = answer;
      this.ackedAt = Date.now();
      // A tafs cloud that extends holds says `more`: only credits end its calls, and its hold is what it says now. One
      // that doesn't ends them as it said, never past the first hold.
      const reason: EndReason = more === undefined ? (this.call?.max_reason ?? "time") : "credits";
      const left_seconds = more === undefined ? Math.min(answer.left_seconds, this.holdSeconds - seconds) : answer.left_seconds;
      if (more !== undefined) this.holdSeconds = Math.max(this.holdSeconds, seconds + left_seconds);
      if (left_seconds <= 0) return void this.end(reason);
      this.until(left_seconds, reason);
      this.engine?.credits(left_seconds, more ?? true, credits_per_minute);
      if (answer.included_seconds_left !== undefined) this.engine?.included(answer.included_seconds_left);
      this.facts(seconds, left_seconds, more ?? true, credits_per_minute);
    } catch (err) {
      if (err instanceof Refused && err.status >= 400 && err.status < 500) void this.end(endReasonOf(err.code));
      // A check that didn't reach tafs cloud is tried again at the next one; the call ends when a check fails 30 s
      // or more after the last acknowledged one (the second failure, at a check every 15 s).
      else if (this.unacknowledged()) void this.end("error");
    } finally {
      this.checking = false;
    }
  }

  /** The call ends in seconds from now, with reason: the one timer for the hold's end, set again at each check. */
  private until(seconds: number, reason: EndReason) {
    clearTimeout(this.endTimer);
    this.endTimer = setTimeout(() => void this.end(reason), Math.max(0, seconds) * 1000);
    this.timers.push(this.endTimer);
  }

  /**
   * The voice's facts, renewed with its instructions at most once a minute: the call's length so far, and, once no more
   * can be held, the minutes left and the rate. Data for the voice, never a rule: the floors are the engine's.
   */
  private facts(seconds: number, left: number, more: boolean, rate?: number) {
    if (!this.voice || !this.call || Date.now() - this.factsAt < FACTS_EVERY_MS) return;
    this.factsAt = Date.now();
    this.voice.send({ type: "session.update", session: { instructions: operatorFor({ name: this.call.name, zone: this.call.zone, now: new Date(), allToTaf: this.d.live.allToTaf,
      callSeconds: seconds, ...(more ? {} : { leftSeconds: left }), ...(rate ? { perMinute: rate } : {}) }) } });
  }

  /** The call ends once, whatever ended it. */
  async end(reason: EndReason): Promise<void> {
    if (this.ended) return;
    this.ended = true;
    this.timers.forEach((t) => clearTimeout(t));
    this.ready();
    this.engine?.close();
    const seconds = this.counted();
    this.toApp({ type: "ended", reason });
    this.app.close(1000);
    try {
      this.voice?.close();
    } catch { /* already closed */ }
    if (this.routeChangedAt && this.openedAt) this.firsts.ms_to_route_change = this.routeChangedAt - this.openedAt;
    this.log({ event: "ended", reason, seconds, ...this.tokens, ...this.heard, ...this.firsts, ...this.mic, ...this.engine?.answers(), ...this.engine?.cutIns(), all_to_taf: this.d.live.allToTaf ? 1 : 0 });
    await this.link?.end(reason, seconds);
  }
}

/** The relay's HTTP server: /healthz, and the call's socket at /v1/call. */
export function relayServer(d: RelayDeps): http.Server {
  const server = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/healthz") return void res.writeHead(200, { "content-type": "text/plain" }).end("ok");
    res.writeHead(404).end();
  });
  server.on("upgrade", (req, stream) => {
    if (new URL(req.url ?? "/", "http://relay").pathname !== "/v1/call") {
      stream.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      return;
    }
    const a = acceptUpgrade(req);
    if ("status" in a) {
      stream.end(`HTTP/1.1 ${a.status} ${http.STATUS_CODES[a.status] ?? ""}\r\nConnection: close\r\n\r\n`);
      return;
    }
    let call: RelayCall | undefined;
    const socket = openSocket(stream, a.accept, { onFrame: (f) => call?.onFrame(f), onClose: () => call?.onClose() });
    call = new RelayCall(socket, d);
  });
  return server;
}

/**
 * The app's mute, {type: "mute", on: true | false}: whether the person turned their microphone off. Anything else,
 * or an `on` that isn't a boolean, is no mute (undefined), so a malformed message changes nothing.
 */
export function muteOf(text: string): boolean | undefined {
  try {
    const j = JSON.parse(text) as { type?: unknown; on?: unknown };
    return j && j.type === "mute" && typeof j.on === "boolean" ? j.on : undefined;
  } catch {
    return undefined;
  }
}

/** A managed identity's token on Azure Container Apps, for a resource. */
export async function managedIdentityToken(resource: string, env = process.env, f: typeof fetch = fetch, ms = UPSTREAM_MS): Promise<string> {
  const endpoint = env.IDENTITY_ENDPOINT, header = env.IDENTITY_HEADER;
  if (!endpoint || !header) throw new Error("no managed identity");
  const url = new URL(endpoint);
  url.searchParams.set("resource", resource);
  url.searchParams.set("api-version", "2019-08-01");
  if (env.AZURE_CLIENT_ID) url.searchParams.set("client_id", env.AZURE_CLIENT_ID);
  let r: Response;
  try {
    r = await f(url, { headers: { "x-identity-header": header }, signal: AbortSignal.timeout(ms) });
  } catch (err) {
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) throw new Error("identity_timeout");
    throw new Error("identity_unreachable");
  }
  if (!r.ok) throw new Error(`identity_${r.status}`);
  const j = (await r.json()) as { access_token?: unknown };
  if (typeof j.access_token !== "string") throw new Error("identity_shape");
  return j.access_token;
}

/** How often the relay's warm-up asks for its tokens between calls (warmTokens). */
export const TOKENS_EVERY_MS = 10 * 60_000;
/** The warm-up fetches a token again this long before it expires: more than its interval, so no call is left to. */
export const WARM_AHEAD_MS = TOKENS_EVERY_MS + 2 * 60_000;

/**
 * A token kept from its own exp (read from the token; unread, five minutes). A call takes it until a minute before it
 * expires; the warm-up asks with WARM_AHEAD_MS, so it's fetched again before a call would need to. Asked again while
 * it's being fetched, it waits for that one fetch: a call during the warm-up's fetch doesn't fetch a second.
 */
export function cachedToken(get: () => Promise<string>, now: () => number = Date.now): (aheadMs?: number) => Promise<string> {
  let token = "";
  let expires = 0;
  let pending: Promise<string> | undefined;
  const fetchOnce = async () => {
    try {
      const t = await get();
      try {
        const exp = (JSON.parse(Buffer.from(t.split(".")[1] ?? "", "base64url").toString("utf8")) as { exp?: number }).exp;
        expires = typeof exp === "number" ? exp * 1000 : now() + 6 * 60_000;
      } catch {
        expires = now() + 6 * 60_000;
      }
      token = t;
      return t;
    } finally {
      pending = undefined;
    }
  };
  return (aheadMs = 60_000) => {
    if (token && now() < expires - aheadMs) return Promise.resolve(token);
    pending ??= fetchOnce();
    return pending;
  };
}

/**
 * The relay's tokens, fetched ahead of any call: at its start and then every TOKENS_EVERY_MS, so a call never waits
 * on its identity (a fresh replica's first call did, about a second). The same getters a call uses, so the same tokens,
 * resources and lifetimes. It never throws, and it logs only whether each came: "ok", or the fetch's code.
 */
export async function warmTokens(tokens: Record<string, () => Promise<string>>, log: (fields: Record<string, string | number>) => void): Promise<void> {
  const names = Object.keys(tokens);
  const got = await Promise.allSettled(names.map((n) => tokens[n]!()));
  const fields: Record<string, string> = { event: "tokens" };
  names.forEach((n, i) => {
    const g = got[i]!;
    fields[n] = g.status === "fulfilled" ? "ok" : g.reason instanceof Error && IDENTITY_CODE.test(g.reason.message) ? g.reason.message : "identity_failed";
  });
  log(fields);
}
