import { afterEach, test, vi } from "vitest";
import assert from "node:assert/strict";
import { connect, type AddressInfo } from "node:net";
import type http from "node:http";
import { liveConfig, VOICE_ANSWERS, VOICE_ANSWERS_ALL_TO_TAF, type LiveConfig } from "../../src/voice/live.js";
import { contract } from "../contract.js";
import { audioFrames, cachedToken, FACTS_EVERY_MS, managedIdentityToken, MAX_AUDIO, muteOf, OPT_IN_TO_APP, TOKENS_EVERY_MS, WARM_AHEAD_MS, warmTokens, micCounts, relayServer, type OpenVoice, type RelayDeps } from "../../src/voice/relay.js";
import type { LiveEvent } from "../../src/voice/responses.js";

const live = liveConfig({ host: "kiff-voice.services.ai.azure.com" }) as LiveConfig;
const servers: http.Server[] = [];
afterEach(() => servers.splice(0).forEach((s) => s.close()));

const until = async (ok: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
};

/** A fake tafs cloud and KIFF: each request recorded by path, with the headers that matter. */
function fakeAPIs(over: { redeem?: number; redeemed?: Record<string, unknown>; check?: (n: number) => Response; stream?: string } = {}) {
  const calls: { path: string; auth: string; credential: string; body: Record<string, unknown> }[] = [];
  let checks = 0;
  const f = (async (url: string | URL, init: RequestInit = {}) => {
    const u = new URL(String(url));
    const h = new Headers(init.headers);
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    calls.push({ path: u.pathname, auth: h.get("authorization") ?? "", credential: h.get("tafs-voice-call") ?? "", body });
    const json = (status: number, j: unknown) => new Response(JSON.stringify(j), { status, headers: { "content-type": "application/json" } });
    if (u.pathname === "/v1/voice/redeem") {
      if (over.redeem) return json(over.redeem, { code: "ticket_unknown" });
      return json(200, { call: "call1", taf: "taf1", agent: "a1", lang: "en-GB", car: false, credential: "call1.secret", max_seconds: 600, max_reason: "time", expires_at: "", check_every_seconds: 15, ...over.redeemed });
    }
    if (u.pathname.endsWith("/conversation")) return json(200, { results: [] });
    if (u.pathname.endsWith("/check")) return over.check ? over.check(++checks) : json(200, { left_seconds: 500, seconds: 1 });
    if (u.pathname.endsWith("/end")) return json(200, { ended: true });
    if (u.pathname.endsWith("/messages/stream")) {
      const sse = over.stream ?? 'event: session\ndata: {"session":"s1","run":"r1"}\n\nevent: text\ndata: {"text":"Done."}\n\nevent: end\ndata: {"status":"COMPLETED"}\n\n';
      return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
    }
    return json(200, {});
  }) as typeof fetch;
  return { f, calls };
}

/** A fake Voice Live: it confirms the session, records what it's sent, and can speak events back. */
function fakeVoice() {
  const sent: LiveEvent[] = [];
  const opened: { url: string; token: string }[] = [];
  let emit: ((ev: LiveEvent) => void) | null = null;
  const open: OpenVoice = async (url, token, on) => {
    opened.push({ url, token });
    emit = on.event;
    return {
      send: (ev) => {
        sent.push(ev);
        if (ev.type === "session.update") setTimeout(() => on.event({ type: "session.updated" }), 0);
      },
      close: () => undefined,
    };
  };
  return { open, sent, opened, emit: (ev: LiveEvent) => emit?.(ev) };
}

async function relay(over: Partial<RelayDeps> & { apis?: ReturnType<typeof fakeAPIs> } = {}) {
  const apis = over.apis ?? fakeAPIs();
  const voice = fakeVoice();
  const logs: Record<string, string | number>[] = [];
  const server = relayServer({
    endpoints: { tafs: "https://tafs.test", stream: "https://stream.test", kiff: "https://kiff.test" },
    live,
    relayToken: async () => "relay-token",
    voiceToken: async () => "voice-token",
    openVoice: voice.open,
    fetch: apis.f,
    log: (x) => logs.push(x),
    timing: { helloMs: 200, cancelWindowMs: 50, checkMs: 100 },
    ...over,
  });
  servers.push(server);
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const port = (server.address() as AddressInfo).port;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/call`);
  ws.binaryType = "arraybuffer";
  const got: unknown[] = [];
  let closed: number | null = null;
  ws.onmessage = (m) => got.push(typeof m.data === "string" ? JSON.parse(m.data) : { binary: (m.data as ArrayBuffer).byteLength });
  ws.onclose = (e) => (closed = e.code);
  await new Promise<void>((ok, no) => ((ws.onopen = () => ok()), (ws.onerror = () => no(new Error("no socket")))));
  return { ws, got, closed: () => closed, apis, voice, logs };
}

const hello = JSON.stringify({ type: "hello", ticket: "tk", voice_session: "vs" });

test("no hello in time: the socket closes, and nothing is redeemed or opened at Azure", async () => {
  const r = await relay();
  await until(() => r.closed() !== null);
  assert.equal(r.closed(), 1008);
  assert.equal(r.apis.calls.length, 0);
  assert.equal(r.voice.opened.length, 0);
});

test("a first message that isn't a hello closes the socket before Azure", async () => {
  const r = await relay();
  r.ws.send(JSON.stringify({ type: "audio" }));
  await until(() => r.closed() !== null);
  assert.equal(r.voice.opened.length, 0);
});

test("a ticket tafs cloud won't redeem never reaches Azure", async () => {
  const r = await relay({ apis: fakeAPIs({ redeem: 401 }) });
  r.ws.send(hello);
  await until(() => r.closed() !== null);
  assert.equal(r.closed(), 1008);
  assert.equal(r.apis.calls[0]!.auth, "Bearer relay-token");
  assert.equal(r.voice.opened.length, 0);
});

test("a relay token that never comes ends the call with identity_timeout and a close frame, before any redeem", async () => {
  const r = await relay({ relayToken: () => new Promise<string>(() => undefined), timing: { helloMs: 200, upstreamMs: 50 } });
  r.ws.send(hello);
  await until(() => r.closed() !== null);
  assert.equal(r.closed(), 1008);
  assert.equal(r.apis.calls.length, 0);
  assert.deepEqual(r.logs.map((l) => [l.event, l.code]), [["hello", undefined], ["refused", "identity_timeout"]]);
});

test("a redeem that never answers ends the call with redeem_timeout and a close frame, never a socket left waiting", async () => {
  const hung = (async (url: string | URL, init: RequestInit = {}) => {
    if (new URL(String(url)).pathname !== "/v1/voice/redeem") return new Response("{}", { status: 200 });
    return new Promise<Response>((_, no) => init.signal?.addEventListener("abort", () => no(init.signal!.reason)));
  }) as typeof fetch;
  const r = await relay({ fetch: hung, timing: { helloMs: 200, upstreamMs: 50 } });
  r.ws.send(hello);
  await until(() => r.closed() !== null);
  assert.equal(r.closed(), 1008);
  assert.equal(r.voice.opened.length, 0);
  assert.deepEqual(r.logs.map((l) => [l.event, l.code]), [["hello", undefined], ["refused", "redeem_timeout"]]);
});

test("the managed identity's token gives up with identity_timeout, and an unreachable endpoint says so, never its error's text", async () => {
  const env = { IDENTITY_ENDPOINT: "http://identity.test/token", IDENTITY_HEADER: "h" };
  const never = ((_u: string | URL, init: RequestInit = {}) => new Promise<Response>((_, no) => init.signal?.addEventListener("abort", () => no(init.signal!.reason)))) as typeof fetch;
  await assert.rejects(managedIdentityToken("api://relay", env, never, 30), { message: "identity_timeout" });
  const down = (async () => { throw new TypeError("connect ECONNREFUSED 169.254.0.1:42356"); }) as typeof fetch;
  await assert.rejects(managedIdentityToken("api://relay", env, down, 30), { message: "identity_unreachable" });
  const refused = (async () => new Response("{}", { status: 403 })) as typeof fetch;
  await assert.rejects(managedIdentityToken("api://relay", env, refused, 30), { message: "identity_403" });
});

/** The relay's nudge and low-credit messages as an app gets them, recorded below and written into the contract. */
const drawn: unknown[] = [];
// A car's status is drawn only for an app whose hello lists status: its own list, so an app that reads the drawn messages
// above never meets one it doesn't know.
const statusDrawn: unknown[] = [];

// work#907, as approved: the nudge and the low-credit line are drawn as well as said. The app is told of a nudge and of
// its answer, and its Keep going ({type: keep_going}) and "Don't ask again this call" ({type: reminders_off}) reach the
// call's engine; the low-credit line comes once, from the check's answer.
const helloReads = JSON.stringify({ type: "hello", ticket: "tk", voice_session: "vs", reads: ["nudge", "minutes", "low_credit"] });

test("the app is told of a nudge and the low credits, and its Keep going and reminders off reach the call", async () => {
  const apis = fakeAPIs({ check: () => new Response(JSON.stringify({ left_seconds: 100, seconds: 1, more: false, credits_per_minute: 20, included_seconds_left: 0 }), { status: 200 }) });
  const r = await relay({ apis, timing: { checkMs: 100, nudgeQuietMs: 300, nudgeWaitMs: 60000 } });
  r.ws.send(helloReads);
  await until(() => r.got.some((m) => (m as { state?: string }).state === "listening"));
  const of = (type: string) => r.got.filter((m) => (m as { type?: string }).type === type);
  await until(() => of("low_credit").length > 0);
  assert.deepEqual(of("low_credit"), [{ type: "low_credit", left_seconds: 100, credits_per_minute: 20 }]);
  // The included minutes, from the check: none left, so the app's line is the credits line.
  await until(() => of("minutes").length > 0);
  assert.deepEqual(of("minutes"), [{ type: "minutes", included_seconds_left: 0 }]);
  await until(() => of("nudge").length === 1);
  assert.deepEqual(of("nudge"), [{ type: "nudge", on: true }]);
  r.ws.send(JSON.stringify({ type: "keep_going" }));
  await until(() => of("nudge").length === 2);
  assert.deepEqual(of("nudge")[1], { type: "nudge", on: false });
  await until(() => of("nudge").length === 3);
  r.ws.send(JSON.stringify({ type: "reminders_off" }));
  await until(() => of("nudge").length === 4);
  assert.deepEqual(of("nudge")[3], { type: "nudge", on: false });
  // No nudge comes again after reminders off.
  await new Promise((ok) => setTimeout(ok, 700));
  assert.equal(of("nudge").length, 4);
  drawn.push(...of("nudge").slice(0, 2), of("low_credit")[0], of("minutes")[0]);
  r.ws.send(JSON.stringify({ type: "hangup" }));
  await until(() => of("ended").length > 0);
});

// Every app installed before these messages ends the call on a type it doesn't know: a hello that doesn't list them (or
// lists other names) gets none of the three, the voice still says them, and the app's Keep going and reminders off are
// taken all the same.
test("an app whose hello doesn't list them is sent no nudge, minutes or low-credit message, and the call goes on", async () => {
  for (const h of [hello, JSON.stringify({ type: "hello", ticket: "tk", voice_session: "vs", reads: ["state", 3, "NUDGE"] }), JSON.stringify({ type: "hello", ticket: "tk", voice_session: "vs", reads: "nudge" })]) {
    const apis = fakeAPIs({ check: () => new Response(JSON.stringify({ left_seconds: 100, seconds: 1, more: false, credits_per_minute: 20, included_seconds_left: 30 }), { status: 200 }) });
    const r = await relay({ apis, timing: { checkMs: 100, nudgeQuietMs: 300, nudgeWaitMs: 60000 } });
    r.ws.send(h);
    await until(() => r.got.some((m) => (m as { state?: string }).state === "listening"));
    // Several checks and a nudge's quiet go by: the voice said them, the app was sent none.
    await until(() => r.logs.some((l) => l.event === "nudge"));
    await new Promise((ok) => setTimeout(ok, 400));
    const types = r.got.map((m) => (m as { type?: string }).type);
    assert.deepEqual(types.filter((t) => t && OPT_IN_TO_APP.has(t)), []);
    r.ws.send(JSON.stringify({ type: "reminders_off" }));
    await until(() => r.logs.some((l) => l.event === "app:reminders_off"));
    assert.equal(r.got.some((m) => (m as { type?: string }).type === "ended"), false);
    r.ws.send(JSON.stringify({ type: "hangup" }));
    await until(() => r.got.some((m) => (m as { type?: string }).type === "ended"));
  }
});

// The call's status for a car's screen (the CarPlay frames, owner yes): from the run's tool's class as KIFF lists it,
// never its words. A read is reading; every other class writing; a step with no class changes nothing. Only an app
// whose hello lists "status" gets it.
const actingRun = [
  'event: session\ndata: {"session":"s1","run":"r1"}',
  'event: activity\ndata: {"tool":"crm_find_k2","step":"Writing to Ada","call_id":"t1","class":"read"}',
  'event: activity\ndata: {"tool":"show","step":"Reading your mail","call_id":"t2"}',
  'event: activity\ndata: {"tool":"mail_send_p8","step":"Reading the reply","call_id":"t3","class":"irreversible"}',
  'event: text\ndata: {"text":"Done."}',
  'event: end\ndata: {"status":"COMPLETED"}',
].join("\n\n") + "\n\n";

async function spokenSend(h: string) {
  const r = await relay({ apis: fakeAPIs({ stream: actingRun }), timing: { helloMs: 200, checkMs: 100 } });
  r.ws.send(h);
  await until(() => r.got.some((m) => (m as { state?: string }).state === "listening"));
  r.voice.emit({ type: "input_audio_buffer.speech_started" });
  r.voice.emit({ type: "input_audio_buffer.speech_stopped", item_id: "i1" });
  r.voice.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "i1", transcript: "Mail Ada" });
  r.voice.emit({ type: "response.function_call_arguments.done", name: "send_to_taf", call_id: "c1", arguments: JSON.stringify({ request: "note" }) });
  await until(() => r.logs.some((l) => l.event === "run:end:COMPLETED"), 6000);
  return r;
}

test("an app whose hello lists status is told what the run's tool does, from its class, never its words", async () => {
  const r = await spokenSend(JSON.stringify({ type: "hello", ticket: "tk", voice_session: "vs", reads: ["status"] }));
  const of = () => r.got.filter((m) => (m as { type?: string }).type === "status");
  await until(() => of().length >= 2);
  await new Promise((ok) => setTimeout(ok, 200)); // nothing more comes
  const status = of();
  assert.deepEqual(status, [{ type: "status", status: "reading" }, { type: "status", status: "writing" }]);
  statusDrawn.push(...status);
  r.ws.send(JSON.stringify({ type: "hangup" }));
  await until(() => r.got.some((m) => (m as { type?: string }).type === "ended"));
});

test("an app whose hello doesn't list status is sent none, and the run goes on", async () => {
  const r = await spokenSend(hello);
  await until(() => r.got.some((m) => (m as { type?: string }).type === "sent"));
  await new Promise((ok) => setTimeout(ok, 300));
  assert.equal(r.got.some((m) => (m as { type?: string }).type === "status"), false);
  r.ws.send(JSON.stringify({ type: "hangup" }));
  await until(() => r.got.some((m) => (m as { type?: string }).type === "ended"));
});

test("a call: redeemed with the relay's token, Voice Live opened with its own, the session set, audio through, a spoken send with the call's credential, then the hang-up", async () => {
  // The call's own send window, so the contract shows what an app gets.
  const r = await relay({ timing: { helloMs: 200, checkMs: 100 } });
  r.ws.send(hello);
  await until(() => r.voice.sent.some((e) => e.type === "session.update"));
  assert.deepEqual(r.apis.calls[0]!.body, { ticket: "tk", voice_session: "vs" });
  assert.equal(r.voice.opened[0]!.token, "voice-token");
  assert.match(r.voice.opened[0]!.url, /^wss:\/\/kiff-voice\.services\.ai\.azure\.com\/voice-live\/realtime\?/);
  await until(() => r.got.some((m) => (m as { state?: string }).state === "listening"));
  // Each step before the call opened is in the log, in order, with no ticket, session or token.
  assert.deepEqual(r.logs.slice(0, 3).map((l) => l.event), ["hello", "redeemed", "open"]);
  assert.doesNotMatch(JSON.stringify(r.logs), /tk|relay-token|voice-token|"vs"/);

  r.ws.send(new Uint8Array(960));
  await until(() => r.voice.sent.some((e) => e.type === "input_audio_buffer.append"));

  r.voice.emit({ type: "input_audio_buffer.speech_started" });
  r.voice.emit({ type: "input_audio_buffer.speech_stopped", item_id: "i1" });
  r.voice.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "i1", transcript: "Book the dentist" });
  r.voice.emit({ type: "response.function_call_arguments.done", name: "send_to_taf", call_id: "c1", arguments: JSON.stringify({ request: "note" }) });
  await until(() => r.apis.calls.some((c) => c.path.endsWith("/messages/stream")), 6000);
  const send = r.apis.calls.find((c) => c.path === "/v1/tafs/taf1/messages/stream")!;
  assert.equal(send.auth, "Bearer vs");
  assert.equal(send.credential, "call1.secret");
  assert.equal(send.body.text, "Book the dentist");
  assert.equal(send.body.spoken, true);
  await until(() => r.got.some((m) => (m as { type?: string }).type === "sent"));
  assert.ok(!JSON.stringify(r.got).includes("call1.secret"), "the call's credential never reaches the app");

  r.ws.send(JSON.stringify({ type: "hangup" }));
  await until(() => r.apis.calls.some((c) => c.path === "/v1/auth/device/logout"));
  const end = r.apis.calls.find((c) => c.path === "/v1/voice/calls/call1/end")!;
  assert.equal(end.body.reason, "hangup");
  // The end goes with the relay's own token and the call's credential: it works after the call's session is gone.
  assert.equal(end.auth, "Bearer relay-token");
  assert.equal(end.credential, "call1.secret");
  assert.ok(r.got.some((m) => (m as { type?: string; reason?: string }).type === "ended" && (m as { reason: string }).reason === "hangup"));
  for (const l of r.logs) assert.doesNotMatch(JSON.stringify(l), /dentist|vs|tk|secret|token/);
  // The messages the app got, in order; each message id fixed with its shape kept.
  const fromRelay = r.got.map((m) => ((m as { type?: string }).type === "sent" ? { ...(m as object), message: "<uuid>" } : m));
  contract("voice-call-socket", "A voice call's socket between an app and the relay (/v1/call): from the app, {type: hello, ticket, voice_session} first within 5 s, then binary frames of 16-bit PCM at 24 kHz mono (at most 16 KB each, an even size), and {type: stop} (the tap: cancels the send in its window, or stops the run) or {type: hangup}, and {type: mute, on: true | false} when the person turns their microphone off or on (the app sends silence frames while muted, never none; muted, quiet ends the call only after 5 minutes from the mute, not 30 s, and the call's own limits stay), and every 5 s while the call is open {type: mic} with the app's own counts as whole numbers (buffers, converted, failed, bytes, channels, rate, sent, send_failed, processed as 0 to 3, peak as the loudest sample, and its player's played and play_dropped buffers, and the voice's level while it spoke, 0 to 32768, as sent (voice_rms, voice_peak) and as played (loud_rms, loud_peak), and on the iPad pad_ec, why it didn't take the system's echo-cancelled input: 1 the system is too old, 2 not available on that device and route, 3 it threw, 0 it took it; absent off an iPad, or from an app before the key; in_port, the input its microphone's tap is on: 0 the device's own, 1 a Bluetooth hands-free, 2 a car, 3 another, 4 none; and route_changes, how many times the audio route changed during the call; both absent from an app before the keys), which the relay logs on the call's end and which a relay that doesn't know it ignores. From the relay, binary frames of the voice (16-bit PCM, 24 kHz, at most 16 KB each), and the messages below, from one call: one spoken request sent, then the hang-up. `state` is listening, heard, holding, sending (with window_ms), working or speaking; `flush` means stop playing now; `words` is the person's words as heard; `note` the voice's own note, shown labelled, never sent; `sent` the message that went to the taf; `cancelled`; `held` a card's id; `ended` its reason: hangup, quiet, time, day, credits, consent, signed_out or error. Drawn as well as said (`drawn_from_relay`; a car's status in `status_from_relay`), sent only to an app whose hello lists them in `reads` (an app that doesn't know a type ends the call on it, so an app without `reads` gets none of these; the voice still says them): {type: nudge, on: true} when the voice asks whether to go on, and on: false once it's answered (anything heard, the app's {type: keep_going}, or {type: reminders_off}, after which no nudge comes and 3 minutes of complete quiet end the call); {type: low_credit, left_seconds, credits_per_minute} once, when the voice says the credits pay for under 2 more minutes (no rate sent, no credits_per_minute; the app counts left_seconds down itself, and the end still comes as `ended`); {type: minutes, included_seconds_left} from the checks, when the whole minute changes and at 0, for the call screen's minutes line, which turns to the credits line at 0; {type: status, status: reading | writing | speaking} for a car's screen, sent when it changes while the call works or speaks: speaking while the voice plays, else what the run's latest tool does from its class as KIFF lists it (reading for a read, writing for any other class; a tool with no class changes nothing), never from the model's words; it holds until the next status or a state other than working or speaking. The app decides nothing, masks nothing and holds no key.", {
    from_app: [{ type: "hello", ticket: "<the start's ticket>", voice_session: "<the start's voice_session>" }, { type: "stop" }, { type: "hangup" }, { type: "mute", on: true }, { type: "mute", on: false }, { type: "keep_going" }, { type: "reminders_off" }, { type: "hello", ticket: "<the start's ticket>", voice_session: "<the start's voice_session>", reads: ["nudge", "minutes", "low_credit"] }],
    from_relay: fromRelay,
    drawn_from_relay: drawn,
    status_from_relay: statusDrawn,
  });
  assert.equal(drawn.length, 4, "the drawn messages were recorded by the tests before this one");
  assert.equal(statusDrawn.length, 2, "the status messages were recorded by the tests before this one");
});

test("a check refused for a withdrawn consent ends the call with that reason", async () => {
  const apis = fakeAPIs({ check: () => new Response(JSON.stringify({ code: "consent_a" }), { status: 403 }) });
  const r = await relay({ apis });
  r.ws.send(hello);
  await until(() => r.got.some((m) => (m as { type?: string }).type === "ended"));
  assert.equal((r.got.find((m) => (m as { type?: string }).type === "ended") as { reason: string }).reason, "consent");
  assert.equal(apis.calls.find((c) => c.path.endsWith("/end"))!.body.reason, "consent");
});

test("an audio frame of an odd size ends the call", async () => {
  const r = await relay();
  r.ws.send(hello);
  await until(() => r.got.some((m) => (m as { state?: string }).state === "listening"));
  r.ws.send(new Uint8Array(3));
  await until(() => r.got.some((m) => (m as { type?: string }).type === "ended"));
});

test("a hang-up while Voice Live is opening closes it, and the call's end is still reported", async () => {
  let closed = 0;
  let letOpen: () => void = () => undefined;
  const openVoice: OpenVoice = async () => {
    await new Promise<void>((ok) => (letOpen = ok));
    return { send: () => undefined, close: () => void closed++ };
  };
  const r = await relay({ openVoice });
  r.ws.send(hello);
  await until(() => r.apis.calls.some((c) => c.path === "/v1/voice/redeem"));
  r.ws.close();
  await until(() => r.apis.calls.some((c) => c.path.endsWith("/end")));
  letOpen();
  await until(() => closed === 1);
});

test("a failed opening of Voice Live logs a fixed code, never the error's own words", async () => {
  const words = "token for tenant secret-tenant refused at https://login.example/abc";
  const noToken = await relay({ voiceToken: async () => { throw new Error(words); } });
  noToken.ws.send(hello);
  await until(() => noToken.logs.some((l) => l.event === "voice_failed"));
  assert.equal(noToken.logs.find((l) => l.event === "voice_failed")?.code, "voice_auth");
  const noSocket = await relay({ openVoice: async () => { throw new Error(words); } });
  noSocket.ws.send(hello);
  await until(() => noSocket.logs.some((l) => l.event === "voice_failed"));
  assert.equal(noSocket.logs.find((l) => l.event === "voice_failed")?.code, "voice_connect");
  for (const l of [...noToken.logs, ...noSocket.logs]) assert.doesNotMatch(JSON.stringify(l), /secret|login\.example|refused at/);
});

test("checks that all fail end the call by 30 s, counted above 0", async () => {
  const apis = fakeAPIs({ check: () => new Response(JSON.stringify({ code: "voice_busy" }), { status: 503 }) });
  const r = await relay({ apis, timing: { helloMs: 200, cancelWindowMs: 50, checkMs: 100, noAckMs: 1200 } });
  r.ws.send(hello);
  await until(() => r.got.some((m) => (m as { type?: string }).type === "ended"), 4000);
  const checks = apis.calls.filter((c) => c.path.endsWith("/check")).length;
  assert.ok(checks >= 2, `${checks} checks before the end`);
  const end = apis.calls.find((c) => c.path.endsWith("/end"))!;
  assert.equal(end.body.reason, "error");
  assert.ok((end.body.seconds as number) > 0, `ended at ${end.body.seconds} s`);
});

test("a check that hangs ends the call too, when no check has been acknowledged for 30 s", async () => {
  const apis = fakeAPIs({ check: () => new Promise<Response>(() => undefined) as unknown as Response });
  const r = await relay({ apis, timing: { helloMs: 200, cancelWindowMs: 50, checkMs: 100, noAckMs: 600 } });
  r.ws.send(hello);
  await until(() => r.got.some((m) => (m as { type?: string }).type === "ended"), 4000);
  assert.equal(apis.calls.find((c) => c.path.endsWith("/end"))!.body.reason, "error");
});

test("the call's end logs Voice Live's token counts with its seconds, and nothing anyone said", async () => {
  const r = await relay();
  r.ws.send(hello);
  await until(() => r.got.some((m) => (m as { state?: string }).state === "listening"));
  const usage = { total_tokens: 180, input_tokens: 120, output_tokens: 60, input_token_details: { text_tokens: 20, audio_tokens: 100, cached_tokens: 40 }, output_token_details: { text_tokens: 10, audio_tokens: 50 } };
  r.voice.emit({ type: "response.done", response: { status: "completed", usage } });
  r.voice.emit({ type: "response.done", response: { status: "completed", usage } });
  r.voice.emit({ type: "response.done", response: { status: "completed", usage: { input_token_details: { text_tokens: "many" } } } });
  r.ws.send(JSON.stringify({ type: "hangup" }));
  await until(() => r.logs.some((l) => l.event === "ended"));
  assert.deepEqual(r.logs.find((l) => l.event === "ended"), { call: "call1", event: "ended", reason: "hangup", seconds: 1, in_text: 40, in_audio: 200, in_cached: 80, out_text: 20, out_audio: 100,
    frames_in: 0, bytes_in: 0, frames_early: 0, speech: 0, voice_alone: 0, voice_alone_long: 0, cut_in: 0, cut_in_stopped: 0, cut_in_car: 0, all_to_taf: 0 });
});

// 19 Dec: the owner's call took about 10 s to start listening, and the end's line couldn't say where they went (the
// greeting playing, a route change, Voice Live's first turn). It now times each first point from the voice's open, once,
// with times only: never a word of the transcript.
test("the call's end times its first speech, first transcript, greeting's end and route change from the open, once, with no words", async () => {
  const r = await relay();
  r.ws.send(hello);
  await until(() => r.got.some((m) => (m as { state?: string }).state === "listening"));
  r.voice.emit({ type: "response.output_audio.done" });
  r.ws.send(JSON.stringify({ type: "mic", buffers: 1, converted: 1, failed: 0, bytes: 960, channels: 1, rate: 24000, sent: 1, send_failed: 0, route_changes: 1 }));
  r.voice.emit({ type: "input_audio_buffer.speech_started" });
  r.voice.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "i1", transcript: "qq-words-qq" });
  // Later ones change nothing: each is the first.
  await new Promise((done) => setTimeout(done, 20));
  r.voice.emit({ type: "input_audio_buffer.speech_started" });
  r.voice.emit({ type: "response.output_audio.done" });
  r.ws.send(JSON.stringify({ type: "mic", buffers: 2, converted: 2, failed: 0, bytes: 1920, channels: 1, rate: 24000, sent: 2, send_failed: 0, route_changes: 2 }));
  r.ws.send(JSON.stringify({ type: "hangup" }));
  await until(() => r.logs.some((l) => l.event === "ended"));
  const end = r.logs.find((l) => l.event === "ended") as Record<string, unknown>;
  for (const k of ["ms_to_speech", "ms_to_transcript", "ms_to_greeting_end", "ms_to_route_change"]) {
    assert.equal(typeof end[k], "number", k);
    assert.ok((end[k] as number) >= 0 && (end[k] as number) < 20, `${k} is the first one's, not a later one's: ${end[k]}`);
  }
  assert.equal(JSON.stringify(r.logs).includes("qq-words-qq"), false);
});

// A call that never reached a point leaves it out, so an absent field says "never".
test("the call's end leaves out a first it never reached", async () => {
  const r = await relay();
  r.ws.send(hello);
  await until(() => r.got.some((m) => (m as { state?: string }).state === "listening"));
  r.ws.send(JSON.stringify({ type: "hangup" }));
  await until(() => r.logs.some((l) => l.event === "ended"));
  const end = r.logs.find((l) => l.event === "ended") as Record<string, unknown>;
  for (const k of ["ms_to_speech", "ms_to_transcript", "ms_to_greeting_end", "ms_to_route_change"]) assert.equal(k in end, false, k);
});

// An iPad call once ended on quiet with no trace of whether its audio arrived: the token counts come only from
// the voice's replies, so a call with none read 0 either way. The end's line now counts what reached it.
test("the call's end logs the app's audio frames and bytes, those before the voice opened, and each start of speech heard", async () => {
  const r = await relay();
  // Before the hello is answered and the voice is open: dropped, and counted apart.
  r.ws.send(hello);
  r.ws.send(new Uint8Array(480));
  await until(() => r.got.some((m) => (m as { state?: string }).state === "listening"));
  r.ws.send(new Uint8Array(960));
  r.ws.send(new Uint8Array(960));
  r.ws.send(new Uint8Array(4800));
  await until(() => r.voice.sent.filter((e) => e.type === "input_audio_buffer.append").length === 3);
  r.voice.emit({ type: "input_audio_buffer.speech_started" });
  r.voice.emit({ type: "input_audio_buffer.speech_stopped", item_id: "i1" });
  r.voice.emit({ type: "input_audio_buffer.speech_started" });
  r.ws.send(JSON.stringify({ type: "hangup" }));
  await until(() => r.logs.some((l) => l.event === "ended"));
  const ended = r.logs.find((l) => l.event === "ended")!;
  assert.deepEqual({ frames_in: ended.frames_in, bytes_in: ended.bytes_in, frames_early: ended.frames_early, speech: ended.speech },
    { frames_in: 3, bytes_in: 6720, frames_early: 1, speech: 2 });
  // Counts only: no audio and no words in the line.
  assert.deepEqual(Object.values(ended).filter((v) => typeof v !== "number" && !["call1", "ended", "hangup"].includes(String(v))), []);
});

test("a check that fails once is tried again, and the call goes on when it's acknowledged", async () => {
  const apis = fakeAPIs({ check: (n) => (n === 1 ? new Response(JSON.stringify({ code: "voice_busy" }), { status: 503 }) : new Response(JSON.stringify({ left_seconds: 500 }), { status: 200 })) });
  const r = await relay({ apis, timing: { helloMs: 200, cancelWindowMs: 50, checkMs: 100, noAckMs: 150 } });
  r.ws.send(hello);
  await until(() => apis.calls.filter((c) => c.path.endsWith("/check")).length >= 4, 4000);
  assert.ok(!r.got.some((m) => (m as { type?: string }).type === "ended"), "the call ended after one failed check");
  r.ws.send(JSON.stringify({ type: "hangup" }));
  await until(() => r.got.some((m) => (m as { type?: string }).type === "ended"));
});

test("a call capped by its minutes and credits ends saying so", async () => {
  const apis = fakeAPIs({ redeemed: { max_seconds: 1, max_reason: "credits" } });
  const r = await relay({ apis });
  r.ws.send(hello);
  await until(() => r.got.some((m) => (m as { type?: string }).type === "ended"), 4000);
  assert.equal((r.got.find((m) => (m as { type?: string }).type === "ended") as { reason: string }).reason, "credits");
  assert.equal(apis.calls.find((c) => c.path.endsWith("/end"))!.body.reason, "credits");
});

test("a call goes on past its first hold while tafs cloud extends it, and ends as credits when they run out, saying so first", async () => {
  // The first hold is 1 s; each check says 2 s more may come, until the credits' last minute, then none.
  const apis = fakeAPIs({
    redeemed: { max_seconds: 1, max_reason: "time" },
    check: (n) => new Response(JSON.stringify(n < 8 ? { left_seconds: 2, more: true, credits_per_minute: 20 } : n < 10 ? { left_seconds: 1, more: false, credits_per_minute: 20 } : { left_seconds: 0, more: false }), { status: 200 }),
  });
  const r = await relay({ apis, timing: { helloMs: 200, cancelWindowMs: 50, checkMs: 150 } });
  r.ws.send(hello);
  await new Promise((ok) => setTimeout(ok, 1500));
  assert.ok(!r.got.some((m) => (m as { type?: string }).type === "ended"), "the call ended at its first hold");
  await until(() => r.got.some((m) => (m as { type?: string }).type === "ended"), 4000);
  assert.equal((r.got.find((m) => (m as { type?: string }).type === "ended") as { reason: string }).reason, "credits");
  assert.equal(apis.calls.find((c) => c.path.endsWith("/end"))!.body.reason, "credits");
  assert.ok(r.logs.some((l) => l.event === "low_credit"), "the low-credit line wasn't said");
  // Each check's count runs past the first hold's 1 s.
  assert.ok(apis.calls.filter((c) => c.path.endsWith("/check")).some((c) => Number(c.body.seconds) > 1));
});

/** A text frame as an app sends it: masked, as the RFC requires of a client. */
function maskedText(text: string): Buffer {
  const payload = Buffer.from(text, "utf8");
  const mask = Buffer.from([1, 2, 3, 4]);
  return Buffer.concat([Buffer.from([0x81, 0x80 | payload.length]), mask, Buffer.from(payload.map((b, i) => b ^ mask[i % 4]!))]);
}

test("an app that goes quiet without closing (left with the call on, its network gone) ends the call, counted only to when it was last heard", async () => {
  const apis = fakeAPIs({ check: () => new Response(JSON.stringify({ left_seconds: 60, more: true }), { status: 200 }) });
  const logs: Record<string, string | number>[] = [];
  const server = relayServer({
    endpoints: { tafs: "https://tafs.test", stream: "https://stream.test", kiff: "https://kiff.test" },
    live, relayToken: async () => "relay-token", voiceToken: async () => "voice-token", openVoice: fakeVoice().open,
    fetch: apis.f, log: (x) => logs.push(x),
    timing: { helloMs: 200, cancelWindowMs: 50, checkMs: 100, appQuietMs: 2500 },
  });
  servers.push(server);
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  // A socket that never answers a ping and never closes: what the relay saw of an app left with the call on.
  const app = connect((server.address() as AddressInfo).port, "127.0.0.1");
  const pings: number[] = [];
  let upgraded = false;
  app.on("data", (c: Buffer) => {
    if (c.toString("latin1").startsWith("HTTP/1.1 101")) upgraded = true;
    else if (c[0] === 0x89) pings.push(Date.now());
  });
  await new Promise<void>((ok) => app.once("connect", () => ok()));
  app.write("GET /v1/call HTTP/1.1\r\nHost: relay\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n");
  await until(() => upgraded);
  app.write(maskedText(hello));
  await until(() => logs.some((l) => l.event === "open"));
  const opened = Date.now();
  // The app talks for about a second (its mute state, as any message), then nothing more ever comes from it.
  for (let i = 0; i < 6; i++) {
    app.write(maskedText(JSON.stringify({ type: "mute", on: false })));
    await new Promise((ok) => setTimeout(ok, 200));
  }
  const lastHeard = Math.ceil((Date.now() - opened) / 1000);
  await until(() => logs.some((l) => l.event === "ended"), 6000);
  try {
    assert.ok(Date.now() - opened >= 3500, "the call ended before its app had been quiet long enough");
    assert.ok(pings.length >= 2, `${pings.length} pings`);
    assert.ok(logs.some((l) => l.event === "app_quiet"));
    const end = apis.calls.find((c) => c.path.endsWith("/end"))!;
    assert.equal(end.body.reason, "error");
    // Neither the end nor any check counts the quiet: the person isn't charged past when their app was last heard.
    assert.ok((end.body.seconds as number) <= lastHeard, `ended at ${end.body.seconds} s, last heard at ${lastHeard} s`);
    const checked = apis.calls.filter((c) => c.path.endsWith("/check")).map((c) => Number(c.body.seconds));
    assert.ok(Math.max(...checked) <= lastHeard, `checks counted ${Math.max(...checked)} s`);
  } finally {
    app.destroy();
  }
});

test("an app that sends nothing after its hello (muted at once) is counted from the call's open at every check, as it answers each ping", async () => {
  const r = await relay({ timing: { helloMs: 200, cancelWindowMs: 50, checkMs: 600 } });
  r.ws.send(hello);
  await until(() => r.apis.calls.filter((c) => c.path.endsWith("/check")).length >= 3, 4000);
  const checked = r.apis.calls.filter((c) => c.path.endsWith("/check")).map((c) => Number(c.body.seconds));
  assert.ok(checked[0]! >= 1, `the first check counted ${checked[0]} s`);
  assert.deepEqual(checked, [...checked].sort((a, b) => a - b), `checks counted ${checked.join(", ")}`);
  assert.ok(!r.logs.some((l) => l.event === "app_quiet"));
  r.ws.send(JSON.stringify({ type: "hangup" }));
  await until(() => r.logs.some((l) => l.event === "ended"));
});

test("a call whose voice opens late (its hello long before the open) is counted from the open, as the relay pings at the open", async () => {
  // Voice Live takes 700 ms to open, more than a check and a half (300 ms) after the hello: without the ping at the open,
  // the app would last be heard at its hello, and the first check would count it from before the open (0 s).
  const late = fakeVoice();
  const r = await relay({
    openVoice: async (url, token, on) => { await new Promise((ok) => setTimeout(ok, 700)); return late.open(url, token, on); },
    timing: { helloMs: 200, cancelWindowMs: 50, checkMs: 200 },
  });
  r.ws.send(hello);
  await until(() => r.apis.calls.filter((c) => c.path.endsWith("/check")).length >= 2, 4000);
  const checked = r.apis.calls.filter((c) => c.path.endsWith("/check")).map((c) => Number(c.body.seconds));
  assert.ok(checked[0]! >= 1, `the first check counted ${checked[0]} s`);
  r.ws.send(JSON.stringify({ type: "hangup" }));
  await until(() => r.logs.some((l) => l.event === "ended"));
});

test("the voice's audio reaches the app in frames of at most 16 KB, whole samples each, in order", () => {
  const pcm = Buffer.alloc(MAX_AUDIO * 2 + 6, 0);
  for (let i = 0; i < pcm.length; i++) pcm[i] = i % 251;
  const frames = audioFrames(pcm);
  assert.deepEqual(frames.map((f) => f.length), [MAX_AUDIO, MAX_AUDIO, 6]);
  assert.ok(frames.every((f) => f.length % 2 === 0));
  assert.deepEqual(Buffer.concat(frames), pcm);
  assert.deepEqual(audioFrames(Buffer.alloc(0)), []);
});

// Asked its name, the voice once said a model's name, and it said dates in UTC. The redeem's name and
// zone reach the voice's instructions in the call's first session.update; anything else in their place is dropped.
test("the redeem's taf name and zone reach the voice's first session.update", async () => {
  const sessionOf = async (redeemed: Record<string, unknown>) => {
    const r = await relay({ apis: fakeAPIs({ redeemed }) });
    r.ws.send(hello);
    await until(() => r.voice.sent.some((e) => e.type === "session.update"));
    r.ws.close();
    return String(((r.voice.sent.find((e) => e.type === "session.update") as { session: { instructions: string } }).session).instructions);
  };
  const said = await sessionOf({ name: "Rae", zone: "Pacific/Kiritimati" });
  assert.ok(said.includes(`You speak for the person's taf named "Rae". Asked your name or who or what you are, say in their language that you're Rae, their taf in tafs, and that you're an AI.`));
  assert.match(said, /For the person it's [A-Z][a-z]+day, \d{1,2} [A-Z][a-z]+ \d{4} at \d\d:\d\d now \(Pacific\/Kiritimati\): say every date and time in their zone, never in UTC\./);
  // Not strings: no name and no zone, so no "named" and no time line, and still the taf and an AI.
  const plain = await sessionOf({ name: 42, zone: ["Pacific/Kiritimati"] });
  assert.ok(!plain.includes("named") && !plain.includes("For the person it's"));
  assert.ok(plain.includes("you're their taf in tafs, and that you're an AI."));
});

// The fallback the owner accepted (12 Dec): with VOICE_ALL_TO_TAF on, the voice keeps only greetings and thanks,
// set at the relay with no new code, and each call's ended line says which way it ran.
test("VOICE_ALL_TO_TAF reaches the voice's instructions and the call's ended line", async () => {
  const run = async (allToTaf: boolean) => {
    // The clock jumps a minute below, past the app's quiet limit: a quiet app isn't what this checks.
    const r = await relay({ live: { ...live, ...(allToTaf ? { allToTaf: true } : {}) }, timing: { helloMs: 200, cancelWindowMs: 50, checkMs: 100, appQuietMs: 10 * FACTS_EVERY_MS } });
    r.ws.send(hello);
    await until(() => r.voice.sent.some((e) => e.type === "session.update"));
    await until(() => r.got.some((m) => (m as { state?: string }).state === "listening"));
    // The call's facts renew the instructions at a check, a minute on: the switch stays in them.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + FACTS_EVERY_MS + 1000);
    try {
      await until(() => r.voice.sent.filter((e) => e.type === "session.update").length >= 2);
    } finally {
      vi.useRealTimers();
    }
    r.ws.send(JSON.stringify({ type: "hangup" }));
    await until(() => r.logs.some((l) => l.event === "ended"));
    const [first, renewed] = r.voice.sent.filter((e) => e.type === "session.update").map((e) => String((e.session as { instructions: string }).instructions));
    return { instructions: first!, renewed: renewed!, ended: r.logs.find((l) => l.event === "ended")! };
  };
  const on = await run(true);
  assert.ok(on.instructions.includes(VOICE_ANSWERS_ALL_TO_TAF) && !on.instructions.includes(VOICE_ANSWERS));
  assert.ok(on.renewed.includes(VOICE_ANSWERS_ALL_TO_TAF) && !on.renewed.includes(VOICE_ANSWERS));
  assert.equal(on.ended.all_to_taf, 1);
  const off = await run(false);
  assert.ok(off.instructions.includes(VOICE_ANSWERS) && !off.instructions.includes(VOICE_ANSWERS_ALL_TO_TAF));
  assert.equal(off.ended.all_to_taf, 0);
});

// A call the relay ends on quiet never gets the app's hang-up, so the app's own counts come in a message of their own: its
// microphone's buffers, how many converted, and its socket's sends tell where the audio stopped, as numbers only.
test("the call's end logs the app's last microphone counts, whole numbers only, at most one message a second, also before the voice opens", async () => {
  const micOf = (l: Record<string, string | number>) => Object.fromEntries(Object.entries(l).filter(([k]) => k.startsWith("mic_")));
  // Before the voice is open: kept, as the app's microphone starts first, and logged when nothing comes after it.
  const early = await relay();
  early.ws.send(hello);
  early.ws.send(JSON.stringify({ type: "mic", buffers: 3, converted: 0, failed: 3, bytes: 0, channels: 3, rate: 48000, sent: 0, send_failed: 0, processed: 0, peak: 0 }));
  await until(() => early.got.some((m) => (m as { state?: string }).state === "listening"));
  early.ws.send(JSON.stringify({ type: "hangup" }));
  await until(() => early.logs.some((l) => l.event === "ended"));
  assert.deepEqual(micOf(early.logs.find((l) => l.event === "ended")!),
    { mic_buffers: 3, mic_converted: 0, mic_failed: 3, mic_bytes: 0, mic_channels: 3, mic_rate: 48000, mic_sent: 0, mic_send_failed: 0, mic_processed: 0, mic_peak: 0 });

  const r = await relay();
  r.ws.send(hello);
  r.ws.send(JSON.stringify({ type: "mic", buffers: 1, converted: 1, failed: 0, bytes: 960, channels: 1, rate: 24000, sent: 1, send_failed: 0 }));
  await until(() => r.got.some((m) => (m as { state?: string }).state === "listening"));
  await new Promise((ok) => setTimeout(ok, 1100));
  // A second on: kept; what isn't a whole number in range, or isn't one of the counts, is left out.
  r.ws.send(JSON.stringify({ type: "mic", buffers: 50, converted: 50, failed: 0, bytes: 48000, channels: 3, rate: 48000, sent: 50, send_failed: 2.5, processed: 1, peak: 32768, said: "qq-said-qq", extra: 7, words: ["qq-words-qq"], failed_text: "qq-text-qq" }));
  // Within the same second as the last one kept: not kept.
  r.ws.send(JSON.stringify({ type: "mic", buffers: 999, converted: 999, failed: 0, bytes: 1, channels: 1, rate: 24000, sent: 1, send_failed: 0 }));
  r.ws.send(JSON.stringify({ type: "hangup" }));
  await until(() => r.logs.some((l) => l.event === "ended"));
  const ended = r.logs.find((l) => l.event === "ended")!;
  assert.deepEqual(micOf(ended), { mic_buffers: 50, mic_converted: 50, mic_failed: 0, mic_bytes: 48000, mic_channels: 3, mic_rate: 48000, mic_sent: 50, mic_processed: 1, mic_peak: 32768 });
  assert.equal(ended.reason, "hangup");
  assert.doesNotMatch(JSON.stringify(r.logs), /qq-|said|words|extra|failed_text/);
  // A mic message neither ends a call nor reaches Voice Live.
  assert.ok(!r.voice.sent.some((e) => JSON.stringify(e).includes("mic")));
});

test("the call's end logs the app's playback counts too: the taf's voice handed to the player, and what it dropped", () => {
  assert.deepEqual(micCounts(JSON.stringify({ type: "mic", buffers: 4, played: 120, play_dropped: 3 })), { mic_buffers: 4, mic_played: 120, mic_play_dropped: 3 });
  assert.deepEqual(micCounts(JSON.stringify({ type: "mic", played: 0, play_dropped: 0 })), { mic_played: 0, mic_play_dropped: 0 });
  assert.deepEqual(micCounts(JSON.stringify({ type: "mic", played: -1, play_dropped: 1.5 })), {});
});

test("the call's end logs the voice's level too: as the relay sent it and as the app played it", () => {
  assert.deepEqual(micCounts(JSON.stringify({ type: "mic", played: 50, voice_rms: 1640, voice_peak: 9800, loud_rms: 5180, loud_peak: 29200 })),
    { mic_played: 50, mic_voice_rms: 1640, mic_voice_peak: 9800, mic_loud_rms: 5180, mic_loud_peak: 29200 });
  // Whole numbers only, as every count: a level as a fraction, negative or a string is left out.
  assert.deepEqual(micCounts(JSON.stringify({ type: "mic", voice_rms: 0.05, voice_peak: -1, loud_rms: "5180", loud_peak: 0 })), { mic_loud_peak: 0 });
  // Why the iPad took the raw microphone, as a number: a word is dropped, so no text of the app's reaches the log.
  assert.deepEqual(micCounts(JSON.stringify({ type: "mic", processed: 3, pad_ec: 2 })), { mic_processed: 3, mic_pad_ec: 2 });
  assert.deepEqual(micCounts(JSON.stringify({ type: "mic", pad_ec: "unavailable" })), {});
  // A car call with no buffers says which input its tap was on, and whether the route moved under it.
  assert.deepEqual(micCounts(JSON.stringify({ type: "mic", buffers: 0, in_port: 2, route_changes: 3 })), { mic_buffers: 0, mic_in_port: 2, mic_route_changes: 3 });
  assert.deepEqual(micCounts(JSON.stringify({ type: "mic", in_port: "carAudio", route_changes: -1 })), {});
});

test("an app's mic message is read as its counts, and any other message as none", () => {
  assert.deepEqual(micCounts(JSON.stringify({ type: "mic", buffers: 0, rate: 0x7fffffff, bytes: 0x80000000, sent: -1, failed: "3" })), { mic_buffers: 0, mic_rate: 0x7fffffff });
  for (const t of ['{"type":"hangup"}', '{"type":"stop"}', "not json", "null", '"mic"', '{"type":"MIC"}']) assert.equal(micCounts(t), undefined);
});

const jwt = (exp: number) => `h.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.s`;

test("a token being fetched is shared: a call during the start's fetch waits for it, and nothing fetches twice", async () => {
  let fetches = 0;
  let release!: (t: string) => void;
  const get = () => { fetches++; return new Promise<string>((r) => { release = r; }); };
  const now = () => 1_000_000;
  const token = cachedToken(get, now);
  const atStart = token(), byACall = token();
  assert.equal(fetches, 1);
  release(jwt(10_000));
  assert.equal(await atStart, jwt(10_000));
  assert.equal(await byACall, jwt(10_000));
  assert.equal(await token(), jwt(10_000));
  assert.equal(fetches, 1);
});

test("a token is fetched again a minute before it expires, and a failed fetch is tried again by the next ask", async () => {
  let clock = 0, n = 0;
  const answers: Array<() => Promise<string>> = [async () => jwt(1_000), async () => { throw new Error("identity_503"); }, async () => jwt(5_000)];
  const token = cachedToken(() => answers[n++]!(), () => clock);
  assert.equal(await token(), jwt(1_000));
  clock = 939_000;
  assert.equal(await token(), jwt(1_000));
  clock = 940_000;
  await assert.rejects(token(), { message: "identity_503" });
  assert.equal(await token(), jwt(5_000));
  assert.equal(n, 3);
});

test("the start's warm-up fetches both tokens and logs only whether each came, never a token", async () => {
  const lines: Array<Record<string, string | number>> = [];
  const secret = jwt(9_999_999);
  let asked = 0;
  await warmTokens({
    relay: async () => { asked++; return secret; },
    voice: async () => { asked++; throw new Error("identity_403"); },
  }, (f) => lines.push(f));
  assert.equal(asked, 2);
  assert.deepEqual(lines, [{ event: "tokens", relay: "ok", voice: "identity_403" }]);
  const other: Array<Record<string, string | number>> = [];
  await warmTokens({ relay: async () => { throw new Error(`no managed identity ${secret}`); } }, (f) => other.push(f));
  assert.deepEqual(other, [{ event: "tokens", relay: "identity_failed" }]);
  assert.ok(!JSON.stringify([lines, other]).includes(secret.split(".")[1]!));
});

test("the relay's process warms the same getters a call uses, at its start and on a timer", async () => {
  const { readFileSync } = await import("node:fs");
  const main = readFileSync(new URL("../../src/voice/main.ts", import.meta.url), "utf8");
  assert.match(main, /relayToken,\s*voiceToken,/);
  assert.match(main, /warmTokens\(\{ relay: \(\) => relayToken\(WARM_AHEAD_MS\), voice: \(\) => voiceToken\(WARM_AHEAD_MS\) \}, log\)/);
  // Warmed once at the start itself, before the socket listens, not only on the timer.
  assert.ok(/^warm\(\);$/m.test(main) && main.indexOf("\nwarm();") < main.indexOf("server.listen("));
  assert.match(main, /setInterval\(warm, TOKENS_EVERY_MS\)\.unref\(\)/);
  assert.equal(main.split("managedIdentityToken(").length - 1, 2);
});

test("each relay deploy keeps one replica always on, and leaves its most replicas as they are", async () => {
  const { readFileSync } = await import("node:fs");
  const wf = readFileSync(new URL("../../../.github/workflows/voice-relay.yml", import.meta.url), "utf8");
  const updates = wf.split("\n").filter((l) => /\baz containerapp update\b/.test(l));
  assert.equal(updates.length, 1);
  assert.match(updates[0]!, /--image "\$\{REGISTRY\}\.azurecr\.io\/voice-relay:\$\{GITHUB_SHA\}" --min-replicas 1 --output none$/);
  assert.doesNotMatch(wf, /--max-replicas|--min-replicas 0/);
});

test("with the warm-up every 10 minutes, no call ever fetches a token itself, however its expiry falls", async () => {
  for (const life of [15, 30, 61, 90]) {
    for (const offset of [0, 1, 4, 7, 9.5]) {
      let clock = offset * 60_000, fetches = 0;
      const token = cachedToken(async () => { fetches++; return jwt(Math.floor((clock + life * 60_000) / 1000)); }, () => clock);
      await token(WARM_AHEAD_MS);
      let byCalls = 0;
      for (let minute = offset; minute < offset + 300; minute += 0.25) {
        clock = minute * 60_000;
        if (Math.abs(((minute - offset) * 60_000) % TOKENS_EVERY_MS) < 1) await token(WARM_AHEAD_MS);
        const before = fetches;
        await token();
        byCalls += fetches - before;
      }
      assert.equal(byCalls, 0, `life ${life} min, offset ${offset}`);
    }
  }
  assert.ok(WARM_AHEAD_MS > TOKENS_EVERY_MS + 60_000);
});

test("the app's mute is read only as {type: mute, on: boolean}; anything else changes nothing", () => {
  assert.equal(muteOf(JSON.stringify({ type: "mute", on: true })), true);
  assert.equal(muteOf(JSON.stringify({ type: "mute", on: false })), false);
  for (const text of [JSON.stringify({ type: "mute" }), JSON.stringify({ type: "mute", on: "yes" }), JSON.stringify({ type: "mute", on: 1 }),
    JSON.stringify({ type: "unmute", on: true }), "null", "mute", "{"]) assert.equal(muteOf(text), undefined, text);
});

test("a mute sent before the voice opens is kept, and the call starts muted: no nudge at a minute", async () => {
  const r = await relay({ timing: { helloMs: 200, cancelWindowMs: 50, checkMs: 100, nudgeQuietMs: 300, nudgeWaitMs: 300, mutedQuietMs: 1200 } });
  r.ws.send(hello);
  r.ws.send(JSON.stringify({ type: "mute", on: true }));
  await until(() => r.got.some((m) => (m as { state?: string }).state === "listening"));
  await new Promise((ok) => setTimeout(ok, 700));
  assert.equal(r.got.some((m) => (m as { type?: string }).type === "ended"), false);
  await until(() => r.got.some((m) => (m as { type?: string }).type === "ended"), 3000);
  assert.equal((r.got.find((m) => (m as { type?: string }).type === "ended") as { reason: string }).reason, "quiet");
  assert.ok(r.logs.some((l) => l.event === "mute:on") && r.logs.some((l) => l.event === "ended:quiet:muted"));
});
