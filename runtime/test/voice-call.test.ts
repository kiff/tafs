import { readFileSync } from "node:fs";
import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { contract } from "./contract.js";
import { handle, type HTTPEvent, type Taf, type ThreadMessage, typedBefore } from "../src/cloud/handler.js";
import { AI_CONSENT_VERSION } from "../src/cloud/consent.js";
import type { DoorStore } from "../src/cloud/doors/model.js";
import { appBuildOf, appBuildOK, compareBuilds, type JsonWebKey, spokenTurns, takeTurns, VOICE, voiceMinBuilds, VOICE_CALL_HEADER, type VoiceCall, type VoiceConfig, voiceAccess, voiceConsentWords, voiceKinds, voiceLanguageLine, voiceOn, voiceReview, voiceRefusalLine, wakeRelay } from "../src/cloud/voice.js";
import { VOICE_CONSENT, VOICE_CONSENT_SIGNED_SHA256, VOICE_CONSENT_VERSION } from "../src/cloud/voice-consent.js";
import { VOICE_LANGUAGE_LOW_LINES, VOICE_REFUSAL_LINES } from "../src/cloud/voice-lines.js";
import { LANGUAGES } from "../src/cloud/words/index.js";
import KIFF_VOICE from "./fixtures/kiff-voice-session.json" with { type: "json" };
import SECRET_MASK from "../../vectors/text-secret-mask.json" with { type: "json" };
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

// A voice call with a taf: consent A, the call's start, the relay's redemption with its own identity, and the call's
// session, which reaches only its own taf's chat while the call is open. Synthetic accounts and ids throughout.
const ME = { tenant_id: "t_acme", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage", "holds.answer"], device_session: true };
const T0 = new Date("2026-12-06T09:00:00Z");
/** A store review account's tenant, synthetic: real review accounts' ids never go in the repository. */
const REVIEW = "t_store_review_1";
const RAE = "taf-aaaa0000000000000000";
const SAM = "taf-bbbb0000000000000000";
const COACH = "taf-cccc0000000000000000";
const RELAY = { issuer: "https://login.example.test/tenant-1/v2.0", audience: "api://tafs-cloud-test", oid: "oid-relay-1" };
const relayKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const otherKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const JWKS: JsonWebKey[] = [{ ...(relayKeys.publicKey.export({ format: "jwk" }) as JsonWebKey), kid: "k1", alg: "RS256", use: "sig" }];

function memoryStore(now: () => Date): DoorStore & { held: Map<string, { value: unknown; until?: number }> } {
  const held = new Map<string, { value: unknown; until?: number }>();
  const live = (k: string) => {
    const v = held.get(k);
    return v && (v.until === undefined || v.until > now().getTime()) ? v : undefined;
  };
  return {
    held,
    async get(k) { return structuredClone(live(k)?.value); },
    async put(k, value, at) { held.set(k, { value: structuredClone(value), ...(at ? { until: at.getTime() } : {}) }); },
    async create(k, value, at) {
      if (live(k)) return false;
      held.set(k, { value: structuredClone(value), ...(at ? { until: at.getTime() } : {}) });
      return true;
    },
    async remove(k) { held.delete(k); },
    async swap(k, prev, next, at) {
      const cur = live(k);
      if (prev === undefined ? cur !== undefined : JSON.stringify(cur?.value) !== JSON.stringify(prev)) return false;
      held.set(k, { value: structuredClone(next), ...(at ? { until: at.getTime() } : {}) });
      return true;
    },
    async bump() { return true; },
  };
}

/** A relay token as Entra would sign it; each claim can be changed to see it refused. */
function relayToken(over: Record<string, unknown> = {}, opts: { key?: typeof relayKeys.privateKey; kid?: string; alg?: string } = {}, now = T0): string {
  const t = Math.floor(now.getTime() / 1000);
  const head = Buffer.from(JSON.stringify({ alg: opts.alg ?? "RS256", kid: opts.kid ?? "k1", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify({ iss: RELAY.issuer, aud: RELAY.audience, oid: RELAY.oid, iat: t, nbf: t, exp: t + 3600, ...over })).toString("base64url");
  const sig = sign("RSA-SHA256", Buffer.from(`${head}.${body}`), opts.key ?? relayKeys.privateKey).toString("base64url");
  return `${head}.${body}.${sig}`;
}

function world(config: Partial<VoiceConfig> = {}) {
  let clock = T0;
  const now = () => clock;
  const agents = fakeAgents(now);
  const tafs = memoryTafs();
  for (const [id, name, job] of [[RAE, "Rae", "refunds"], [SAM, "Sam", "refunds"], [COACH, "Coach", "setup"]] as const) {
    const taf: Taf = { id, name, job, kiffAgent: name.toLowerCase(), nameClaim: "c", created: "2026-11-01T09:00:00Z" };
    tafs.held.set(`t_acme#${id}`, taf);
    void agents.api.putAgent("t_acme", id, {} as never);
  }
  agents.calls.length = 0;
  const store = memoryStore(now);
  // KIFF: the person's session, and each voice session it minted, by token.
  const sessions = new Map<string, Record<string, unknown>>();
  const kiffCalls: Array<{ url: string; token: string; body?: unknown; idem?: string }> = [];
  // KIFF's holds, one per call's session: its key, whether it opened, its last count, and its settle.
  // `more`: the seconds the account's credits may still add by extends; `ops`: each extend taken, by its idempotency key.
  const holds = new Map<string, { key: string; max: number; opened: boolean; last: number; settled?: number; more?: number; ops?: Map<string, number> }>();
  /** How KIFF answers an extend, when a test changes it: a status and body; undefined, as KIFF would. */
  let extendAnswer: (id: string) => { status: number; body: unknown } | undefined = () => undefined;
  /** How KIFF answers a use of a hold, when a test changes it: the status; undefined, as KIFF would. */
  let holdAnswer: (op: string, id: string) => number | undefined = () => undefined;
  let kiffMint: (body: { taf: string; agent: string; max_seconds?: number }) => Response = (body) => {
    const token = `vs-${sessions.size + 1}`;
    sessions.set(token, { ...ME, session_purpose: "voice", session_taf: body.taf, session_agent: body.agent });
    const id = `vh_${holds.size + 1}`, key = `kvh_${"k".repeat(42)}${holds.size + 1}`, max = Math.min(600, body.max_seconds || 600);
    holds.set(id, { key, max, opened: false, last: 0 });
    return new Response(JSON.stringify({ access_token: token, token_type: "Bearer", session_id: `s${sessions.size}`, expires_in: 660,
      expires_at: new Date(now().getTime() + 11 * 60_000).toISOString(), taf: body.taf, agent: body.agent,
      hold: { id, key, max_seconds: max, included_seconds: max, held_credits: 0, included_seconds_left: 600, period_ends: "2027-01-01T00:00:00Z", credits_per_minute: 20 } }), { status: 201 });
  };
  // Reads a test makes fail: KIFF's access answer, and tafs cloud's own store of tafs.
  const failing: { access: false | number | { status: number; body: unknown }; tafs: boolean; config?: boolean } = { access: false, tafs: false };
  // The person's access per agent (GET /v1/me/access): both tafs shared to use, unless a test says otherwise.
  const access: Record<string, { use: boolean; oversee: boolean; manage: boolean }> = { rae: { use: true, oversee: false, manage: true }, sam: { use: true, oversee: false, manage: true } };
  const fetch = (async (url: string, init?: RequestInit) => {
    const token = String((init?.headers as Record<string, string>)?.authorization ?? "").replace("Bearer ", "");
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const idem = (init?.headers as Record<string, string> | undefined)?.["idempotency-key"];
    kiffCalls.push({ url: String(url), token, body, ...(idem ? { idem } : {}) });
    const extend = /\/v1\/voice\/holds\/([^/]+)\/extend$/.exec(String(url));
    if (extend) {
      const id = extend[1]!;
      const h = holds.get(id);
      const json = (status: number, b: unknown) => new Response(JSON.stringify(b), { status });
      const forced = extendAnswer(id);
      if (forced) return json(forced.status, forced.body);
      if (!h || h.key !== token) return json(404, { error: "voice_hold_not_found" });
      if (h.settled !== undefined) return json(409, { error: "voice_hold_settled" });
      if (!h.opened) return json(409, { error: "voice_hold_not_open" });
      if (!idem) return json(400, { error: "idempotency_key_required" });
      h.ops ??= new Map();
      if (!h.ops.has(idem)) {
        const add = Math.min(300, h.more ?? 3600);
        if (add < 60) return json(402, { error: "voice_hold_credits" });
        h.more = (h.more ?? 3600) - add;
        h.max += add;
        h.ops.set(idem, add);
      }
      return json(200, { id, max_seconds: h.max, settled: false });
    }
    if (String(url).endsWith("/v1/me/sessions/voice")) return token === "ana" || token === "ana-mac" || token === "co" || token === "solo" || token === "ben" ? kiffMint(body) : new Response("{}", { status: 401 });
    const used = /\/v1\/voice\/holds\/([^/]+)\/(open|check|settle)$/.exec(String(url));
    if (used) {
      const [, id, op] = used as unknown as [string, string, string];
      const h = holds.get(id);
      const forced = holdAnswer(op, id);
      if (forced) return new Response("{}", { status: forced });
      if (!h || h.key !== token) return new Response("{}", { status: token.startsWith("kvh_") ? 404 : 401 });
      if (op === "settle") h.settled ??= Math.max(h.last, Math.min(h.max, body.seconds));
      else if (h.settled !== undefined) return new Response("{}", { status: 409 });
      else if (op === "open") h.opened = true;
      else if (!h.opened) return new Response("{}", { status: 409 });
      else h.last = Math.max(h.last, Math.min(h.max, body.seconds));
      return new Response(JSON.stringify({ id, settled: h.settled !== undefined }), { status: 200 });
    }
    // ben: another person on the same account, for what one person's start does to another's.
    // ana-mac: the same person signed in on another device, so another sign-in.
    const me = token === "ana" || token === "ana-mac" ? ME : token === "ana-owner" ? { ...ME, capabilities: [...ME.capabilities, "account.delete"] } : token === "ben" ? { ...ME, subject: "u_ben" } : token === "co" ? { ...ME, account_kind: "company" } : token === "solo" ? { ...ME, account_kind: "personal" } : token === "odd" ? { ...ME, session_purpose: "export" } : sessions.get(token);
    // KIFF's credits read, as a plan-less account's: what a runs refusal's words come from.
    if (me && new URL(String(url)).pathname === "/v1/me/usage/credits") {
      const period = { start: "2026-12-01T00:00:00Z", end: "2027-01-01T00:00:00Z" };
      return new Response(JSON.stringify({ period, current: true, credits: 0, runs: 0, balance: { kind: "none", state: "waiting", meter_pct: null, included: 0, used: 0, left: null, packs_left: 0, over: 0, beyond: 0, beyond_cents: 0, limit_cents: 0, seats: 0, period, can_raise: false, raise_to_cents: 0 } }), { status: 200 });
    }
    if (me && String(url).endsWith("/v1/me/access")) {
      if (failing.access === false) return new Response(JSON.stringify({ agents: access }), { status: 200 });
      const f = typeof failing.access === "number" ? { status: failing.access, body: {} } : failing.access;
      return new Response(JSON.stringify(f.body), { status: f.status });
    }
    return me ? new Response(JSON.stringify(me), { status: 200 }) : new Response("{}", { status: 401 });
  }) as typeof globalThis.fetch;
  const voiceConfig: VoiceConfig = {
    on: true, relayURL: "wss://voice.example.test",
    relay: { issuers: [RELAY.issuer], audience: RELAY.audience, objectID: RELAY.oid, keys: async () => JWKS },
    // The store review accounts: a synthetic tenant, never this world's own, so Talk beyond a tenant list is open here.
    review: [REVIEW],
    ...config,
  };
  const coach = memoryCoach(now);
  const deps = (voice = true) => ({
    agents: agents.api, aiConsent: true, keys: memoryKeys(), accounts: memoryAccounts(),
    tafs: { ...tafs, get: (...a: Parameters<typeof tafs.get>) => (failing.tafs ? Promise.reject(new Error("store down")) : tafs.get(...a)) },
    names: memoryNames(), slots: memorySlots(), claims: memoryClaims(), removals: memoryRemovals(), archived: memoryArchived(), coach,
    push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async () => "sent" as const },
    forward: async () => undefined,
    fetch,
    now,
    accountData: { erase: async () => undefined },
    ...(voice ? { voice: { store, config: async () => { if (failing.config) throw new Error("config unread"); return voiceConfig; } } } : {}),
  });
  const call = async (method: string, path: string, opts: { token?: string; body?: unknown; language?: string; credential?: string; voice?: boolean; zone?: string; query?: string; headers?: Record<string, string> } = {}) => {
    const event: HTTPEvent = {
      rawPath: path,
      ...(opts.query ? { rawQueryString: opts.query } : {}),
      requestContext: { http: { method } },
      headers: {
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
        ...(opts.language ? { "Accept-Language": opts.language } : {}),
        ...(opts.credential ? { [VOICE_CALL_HEADER]: opts.credential } : {}),
        ...(opts.zone ? { "X-Time-Zone": opts.zone } : {}),
        ...opts.headers,
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    };
    const r = await handle(event, deps(opts.voice ?? true));
    return { status: r.statusCode, body: JSON.parse(r.body) };
  };
  const allow = async (token = "ana") => {
    const words = voiceConsentWords("en");
    await call("POST", "/v1/me/voice/consent", { token, body: { version: words.version, sha256: words.sha256 } });
    await call("POST", "/v1/me/ai-consent", { token, body: { version: AI_CONSENT_VERSION } });
  };
  /** A started call, redeemed by the relay: what the relay holds. */
  const open = async (taf = RAE, token = "ana") => {
    const minted = await call("POST", `/v1/tafs/${taf}/voice/session`, { token, body: {} });
    expect(minted.status).toBe(200);
    const redeemed = await call("POST", "/v1/voice/redeem", { token: relayToken({}, {}, now()), body: { ticket: minted.body.ticket, voice_session: minted.body.voice_session } });
    expect(redeemed.status).toBe(200);
    return { minted: minted.body, credential: redeemed.body.credential as string, session: minted.body.voice_session as string, call: minted.body.call as string };
  };
  /** The relay's end of a call: its own token and the call's credential. */
  const end = (c: { call: string; credential: string }, body: unknown) =>
    call("POST", `/v1/voice/calls/${c.call}/end`, { token: relayToken({}, {}, now()), credential: c.credential, body });
  return {
    agents, store, kiffCalls, call, allow, open, end, voiceConfig, now, holds, sessions, access, failing, tafs,
    holdAnswers: (f: typeof holdAnswer) => { holdAnswer = f; },
    extendAnswers: (f: typeof extendAnswer) => { extendAnswer = f; },
    at: (d: Date) => { clock = d; },
    later: (ms: number) => { clock = new Date(clock.getTime() + ms); },
    mintAnswer: (f: typeof kiffMint) => { kiffMint = f; },
  };
}

const started = (w: ReturnType<typeof world>) => w.agents.calls.filter((c) => /^(startRun|streamRun|trigger)/.test(c));

describe("consent A for voice calls", () => {
  it("serves the signed words in the app's language, and English is the signed text word for word", async () => {
    expect(voiceConsentWords("en").sha256).toBe(VOICE_CONSENT_SIGNED_SHA256);
    expect(Object.keys(VOICE_CONSENT)).toHaveLength(44);
    const w = world();
    const r = await w.call("GET", "/v1/me/voice", { token: "ana", language: "fr" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ on: true, consent: null, version_in_force: VOICE_CONSENT_VERSION, words: { lang: "fr", version: VOICE_CONSENT_VERSION, title: VOICE_CONSENT.fr!.title } });
    expect(r.body.words.sha256).toBe(voiceConsentWords("fr").sha256);
    contract("voice-consent", "GET /v1/me/voice in French: live calls are on for the account, no consent yet, and the words it's asked in.", r.body);
    expect((await w.call("GET", "/v1/me/voice", { token: "ana", language: "pt-BR" })).body.words.lang).toBe("pt-BR");
    expect((await w.call("GET", "/v1/me/voice", { token: "ana", language: "xx" })).body.words.lang).toBe("en");
  });

  it("version 3.1 says Microsoft may store what's said for a short time, and the whole call is written in the chat for 30 days, in every language", () => {
    expect(VOICE_CONSENT_VERSION).toBe("2026-12-11");
    const en = VOICE_CONSENT.en!.body;
    expect(en).toContain("Microsoft doesn't use any of it to train models or share it with OpenAI. It may store it for a short time to check for misuse, and if its automatic checks flag something, people in Europe may review that part.");
    expect(en).toContain("tafs keeps no recording, but the whole call is written in the taf's chat as text while you talk: your words, any other voice it picked up, and the replies you hear, each marked as spoken. They're part of the chat, like messages you type, and stay there for 30 days.");
    expect(en).not.toContain("only what you send to the taf");
    expect(en).not.toContain("doesn't keep it");
    for (const [lang, t] of Object.entries(VOICE_CONSENT)) {
      expect(t.body.split("30").length - 1, lang).toBe(1);
      expect(t.body.split("OpenAI").length - 1, lang).toBe(2);
    }
  });

  it("writes a taf as neuter in Dutch, as every Dutch line does: het taf, never de, elke or deze taf", () => {
    const article = /\b(de|elke|deze|die|welke|andere|nieuwe)\s+taf\b/i;
    const nl = VOICE_CONSENT.nl!;
    for (const line of [nl.title, nl.body, nl.allow, nl.not_now]) expect(line).not.toMatch(article);
    expect(nl.body).toContain("in de chat van het taf");
    // The check catches the sentence as it was first written.
    expect("als tekst in de chat van de taf geschreven").toMatch(article);
  });

  it("pins every language's words of version 3.1, so a translation can't change without this list changing", () => {
    // SHA-256 of each language's title, body and buttons, as the apps hash what they're served. Any changed word in
    // any language fails here until this list changes with it, in the same review.
    const signed: Record<string, string> = {
      "ar": "89112af7a95fa65dd62379d87b2c1e8747c3f23937be1d4dede99a75a9703e07",
      "az": "5a722926e66362814217be4268afb1fbae43b7767e667fc0a2250f66c1d5f189",
      "bg": "d85c5cf38f791ce552ff880995b69993720ff7ca38d0bc5e530aa6cb12a65327",
      "bn": "0ae11e020e56e4443b26b5ba4a5a00de68297cbf626a905d622dfbdc4c16c963",
      "ca": "538a5e3d1365b7b06d5923e9cca1f805477754fcc32932f8961cc0d6b36ad699",
      "cs": "d64feebfbf2b6f7eede170b1a71f34c61aff8f8dece5019c19d441a42cee41fd",
      "de": "8ee85824cd0ac7cc494d213b8533b59eeb206dd1fe59e0391593d9b273d77329",
      "el": "921c879abba805b077a28bda5ae756770b113998ca38041726c56e4deabfcc26",
      "en": "ed8a8a1e9bf3fe62f37ae064707b3ff04fbde6b63ac8ae5a1938055febb5fda5",
      "es": "f14e709994e5fa17acaa6fcb4d78d733b75c902137bcf9a9419ba90901144264",
      "et": "453efb31a139eea1dfd7de15d8a457b13d27feb021b537d037ad80cea5ccacab",
      "fr": "908459cb1d37fc5a05158c5831bcd94be0e2d5a3be9e7d6e55618b878e8ac62c",
      "he": "58b59aa1c7bcfedcf9b22b576b26574e7195f575ff84dba833456dcb2bb43897",
      "hi": "b20363f6f1f3e8d6fdfef0e5ec6404a5626deeb85564e12f3e501d118d3b4459",
      "hr": "24de5d3e1b68170a4bde42f180a0e130ee2474793838ff2866f6c6cc9fb937ef",
      "hu": "70ced03391c4b3a27fe69193495e375fa77522ee9a852f274bbfc3693c492a4e",
      "hy": "63ddd174652aaaa1b87b68a58b1e22d6cbec15d1c1a133f81aa51cab5dffabca",
      "id": "83ddbf0a331b4c880955935483740814fdb3e03368ffb448e0b32c9d9de96f52",
      "it": "ea2a72c74a00e3676948f5cc67a31c6df960a70d723ec64fa93aac8e79ca2eac",
      "ja": "fc9e8ab44d2c65191b170fffda0b04cc0574b3a8a4767b4aac51d5f9e4e84b9d",
      "ka": "831fdafc9f28ea74fb699d137e2d8bef50f01faa852e0344efee7dfdfe3aec4c",
      "km": "7f69c96ce56b9345e6903fd4d21ee196461819a0a9e84d9030beb524eecef679",
      "ko": "20c6c4c4225c4e776673606831fd359aad01ffb650b20beb3d52500fef7f62d8",
      "lo": "d1bc728076175861c23efa89910619d035d913620a55667f5d0b79f19de6fa51",
      "lt": "7e3a7f162647e5427cc9eb05c88dec237a364e937ea2313e50ad4894932b8b71",
      "lv": "25b29335564b4e6af0ca4add6ee80e2714f16ee91fd5ec850a23756cdfd4726e",
      "mk": "3a9c7184b098edbfa61fc09ad10c1230fb4c1caeb7bc143878b5b772fc6395e6",
      "mn": "c1dd4e68359197e283e05b3f71442685bda31544587699799563dc78dd898b51",
      "ne": "d7b4fa1cd4316eef1be4440ad66e6e22377d9733a5d544950930039d73d38a34",
      "nl": "e659bbc108573197c00b1c71d6c48a78820ec44161811a556cb5691af2a68024",
      "pl": "931d37fd065d6aade7cc1774c67f9b52720f39b775fc5062403c800a7e830d77",
      "pt": "4a5981f54eb5fe2b4b10434ebc414a07be23536c54ef3e101c1a3314b9da8076",
      "pt-BR": "3f8f4019fdc898c0c31a0696d20a005fe7772cc2e31983043a454605f65c9643",
      "ro": "045becece446ba8090aabf9e74e8a1e8a1197de592243f14e63e111848dceaf1",
      "sk": "da63b5d94f06cb28e984288d5b11b9bb245142eebcfae66259532efa16592538",
      "sl": "1c5352ffbc1cddd42c8dec611358996d044add13db1eb770016fb6ecfd40ef6a",
      "sq": "0d84bd61899eb80795489185dd78ac7b38ed57db3f5e53061fe4c45b62497958",
      "sr-Latn": "e2aeb977740683d736fb7ce0fc342d18f0cbc854c3c7aeeca91e6000e89eaf84",
      "th": "a80b8add5bded9fcbd91ef8826a1adaa6d936114912dddbfa43789f17c04bc66",
      "tk": "ee8050dcc2681369ac0aec0db219d4306704de868b1503a1673c262402e7819a",
      "tr": "f63e1d37d81643d1b1751732c1107115e56b7ec5f6ce643f5e6cb4781d0b34d0",
      "ur": "de291d96c65c42978dfb030b1b7b22e3b43d71ed5cb1501f0b9fbb6d1261395a",
      "vi": "4a8c2c4072a2d5b771292f005c3cc398022a626e51f2ac618842c94974c88ccd",
      "zh-Hant": "e6ab8fb518956123918aab3cc63fa628c34107e10cd4a05b73c2764c607cfa62",
    };
    expect(Object.keys(VOICE_CONSENT).sort()).toEqual(Object.keys(signed).sort());
    expect(signed.en).toBe(VOICE_CONSENT_SIGNED_SHA256);
    for (const [lang, sha] of Object.entries(signed)) {
      const words = voiceConsentWords(lang);
      expect(words.lang, lang).toBe(lang);
      expect(words.sha256, lang).toBe(sha);
    }
  });

  it("takes a yes only to the words in force, keeps a withdrawal with its time, and keeps each earlier yes", async () => {
    const w = world();
    const words = voiceConsentWords("de");
    expect((await w.call("POST", "/v1/me/voice/consent", { token: "ana", body: { version: words.version, sha256: "0".repeat(64) } })).body.code).toBe("consent_changed");
    expect((await w.call("POST", "/v1/me/voice/consent", { token: "ana", body: { version: "2026-12-05", sha256: words.sha256 } })).status).toBe(409);
    const given = await w.call("POST", "/v1/me/voice/consent", { token: "ana", body: { version: words.version, sha256: words.sha256 } });
    expect(given.body.consent).toEqual({ version: VOICE_CONSENT_VERSION, given_at: T0.toISOString() });
    w.later(60_000);
    expect((await w.call("DELETE", "/v1/me/voice/consent", { token: "ana" })).body.consent).toBeNull();
    w.later(60_000);
    await w.call("POST", "/v1/me/voice/consent", { token: "ana", body: { version: words.version, sha256: words.sha256 } });
    expect(await w.store.get("t_acme#voice-consent#u_ana")).toEqual({
      version: VOICE_CONSENT_VERSION, sha256: words.sha256, lang: "de", given_at: "2026-12-06T09:02:00.000Z",
      earlier: [{ version: VOICE_CONSENT_VERSION, sha256: words.sha256, lang: "de", given_at: T0.toISOString(), withdrawn_at: "2026-12-06T09:01:00.000Z" }],
    });
  });

  it("keeps a yes that was never withdrawn when a later one takes its place, with when", async () => {
    const w = world();
    const de = voiceConsentWords("de");
    const fr = voiceConsentWords("fr");
    await w.call("POST", "/v1/me/voice/consent", { token: "ana", body: { version: de.version, sha256: de.sha256 } });
    w.later(60_000);
    await w.call("POST", "/v1/me/voice/consent", { token: "ana", body: { version: fr.version, sha256: fr.sha256 } });
    expect(await w.store.get("t_acme#voice-consent#u_ana")).toEqual({
      version: VOICE_CONSENT_VERSION, sha256: fr.sha256, lang: "fr", given_at: "2026-12-06T09:01:00.000Z",
      earlier: [{ version: VOICE_CONSENT_VERSION, sha256: de.sha256, lang: "de", given_at: T0.toISOString(), superseded_at: "2026-12-06T09:01:00.000Z" }],
    });
  });
});

describe("starting a voice call", () => {
  it("refuses before calling KIFF: the switch, another account, Coach, a taf not theirs, no consent", async () => {
    const off = world({ on: false });
    await off.allow();
    expect((await off.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body.code).toBe("voice_off");
    expect((await off.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {}, voice: false })).body.code).toBe("voice_off");
    // The relay's own routes too: with voice not set up, a redemption and an end are refused as off.
    for (const path of ["/v1/voice/redeem", "/v1/voice/calls/vc_1/end"]) {
      const r = await off.call("POST", path, { token: relayToken({}, {}, off.now()), body: {}, voice: false });
      expect(r.status, path).toBe(403);
      expect(r.body.code, path).toBe("voice_off");
    }
    const elsewhere = world({ tenants: ["t_other"] });
    await elsewhere.allow();
    expect((await elsewhere.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body.code).toBe("voice_off");
    const w = world();
    expect((await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body.code).toBe("consent_a");
    await w.allow();
    expect((await w.call("POST", `/v1/tafs/${COACH}/voice/session`, { token: "ana", body: {} })).body.code).toBe("coach");
    // Each "not yours" says which in the log, names only: no taf by that id here, or one KIFF doesn't show this person.
    const logged = vi.spyOn(console, "log");
    const lines = () => logged.mock.calls.map((c) => String(c[0])).filter((l) => l.includes("voice_not_your_taf")).map((l) => JSON.parse(l) as { why: string; taf: string; agent?: string });
    expect((await w.call("POST", "/v1/tafs/taf-ffff0000000000000000/voice/session", { token: "ana", body: {} })).body.code).toBe("not_your_taf");
    expect(lines().at(-1)).toMatchObject({ why: "no_taf", taf: "taf-ffff0000000000000000" });
    // A taf the person only oversees: no call, as no message, and said as a message says it (not_shared, never "not yours").
    w.access.rae = { use: false, oversee: true, manage: false };
    expect((await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body).toMatchObject({ code: "not_shared", error: expect.stringContaining("isn't shared with you to use") });
    // One KIFF doesn't show them at all: not theirs.
    w.access.rae = { use: false, oversee: false, manage: false };
    expect((await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body.code).toBe("not_your_taf");
    expect(lines().at(-1)).toMatchObject({ why: "not_listed", taf: RAE, agent: "rae" });
    logged.mockRestore();
    w.access.rae = { use: true, oversee: false, manage: true };
    // 7 Dec, account A: a read that failed was said as "not yours". It's said as a read that failed, and nothing starts.
    w.failing.access = 503;
    expect(await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).toMatchObject({ status: 503, body: { code: "voice_unread" } });
    // KIFF refusing the session itself isn't a failed read: it reaches the app as KIFF said it (sign in again, or its code).
    w.failing.access = 401;
    expect((await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).status).toBe(401);
    w.failing.access = { status: 403, body: { error: "session_scope" } };
    expect(await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).toMatchObject({ status: 403, body: { code: "session_scope" } });
    w.failing.access = false;
    w.failing.tafs = true;
    expect(await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).toMatchObject({ status: 503, body: { code: "voice_unread" } });
    w.failing.tafs = false;
    for (const x of [off, elsewhere]) expect(x.kiffCalls.filter((c) => c.url.endsWith("/sessions/voice"))).toEqual([]);
  });

  it("asks KIFF for the call's session on the person's own, and keeps only hashes of the ticket and the session", async () => {
    const w = world();
    await w.allow();
    const r = await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: { car: true, car_unlocked: true } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ url: "wss://voice.example.test", max_seconds: 600, voice_session: "vs-1", included_seconds_left: 600, credits_per_minute: 20 });
    expect(r.body.ticket).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(r.body)).not.toContain("kvh_");
    expect(w.kiffCalls.filter((c) => c.url.endsWith("/v1/me/sessions/voice"))).toEqual([{ url: expect.any(String), token: "ana", body: { taf: RAE, agent: "rae", max_seconds: 600 } }]);
    const kept = JSON.stringify([...w.store.held.entries()]);
    expect(kept).not.toContain(r.body.ticket);
    expect(kept).not.toContain("vs-1");
    expect(await w.store.get(`t_acme#voice-call#${r.body.call}`)).toMatchObject({ state: "minted", taf: RAE, agent: "rae", car: true, subject: "u_ana" });
  });

  it("never starts a car call from a phone nobody unlocked since it connected to the car (one unlock per drive)", async () => {
    const w = world();
    await w.allow();
    for (const body of [{ car: true }, { car: true, car_unlocked: false }]) {
      const r = await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body });
      expect(r.status).toBe(403);
      expect(r.body.code).toBe("car_locked");
    }
    for (const body of [{ car_unlocked: true }, { car: false, car_unlocked: true }, { car: true, car_unlocked: "yes" }]) {
      expect((await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body })).status).toBe(400);
    }
    expect(w.kiffCalls.filter((c) => c.url.endsWith("/sessions/voice"))).toEqual([]);
    expect((await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).status).toBe(200);
  });

  it("opens one call per account: another person's start is 409, and so is KIFF's own refusal, which frees the account again", async () => {
    const w = world();
    await w.allow();
    await w.allow("ben");
    expect((await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).status).toBe(200);
    expect((await w.call("POST", `/v1/tafs/${SAM}/voice/session`, { token: "ben", body: {} })).body.code).toBe("voice_open");
    const other = world();
    await other.allow();
    other.mintAnswer(() => new Response(JSON.stringify({ error: "voice_session_open" }), { status: 409 }));
    expect((await other.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body.code).toBe("voice_open");
    other.mintAnswer(() => new Response(JSON.stringify({ error: "device_session_required" }), { status: 403 }));
    expect((await other.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body.code).toBe("device_session_required");
    expect(await other.store.get("t_acme#voice-open")).toBeUndefined();
  });

  it("frees the account from another person's started call nobody redeemed once its ticket has run out, and never from one the relay has", async () => {
    const w = world();
    await w.allow();
    await w.allow("ben");
    const dropped = (await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body;
    // Its ticket still runs: the call may yet open, so it holds the account for anyone else.
    w.later(VOICE.ticketMs - 1000);
    expect((await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ben", body: {} })).body.code).toBe("voice_open");
    // Its ticket has run out unredeemed: it ends as not redeemed, counts nothing, and the next start opens.
    w.later(2000);
    const next = await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ben", body: {} });
    expect(next.status).toBe(200);
    expect(await w.store.get(`t_acme#voice-call#${dropped.call}`)).toMatchObject({ state: "ended", reason: "not_redeemed", seconds: 0 });
    expect(await w.store.get("t_acme#voice-open")).toMatchObject({ call: next.body.call });
    // And a late redemption of the dropped call is refused.
    const late = await w.call("POST", "/v1/voice/redeem", { token: relayToken({}, {}, w.now()), body: { ticket: dropped.ticket, voice_session: dropped.voice_session } });
    expect(late.status).toBe(401);

    // A call the relay redeemed and keeps checking holds the account however long it's been, until it ends.
    const held = world();
    await held.allow();
    await held.allow("ben");
    const c = await held.open();
    for (let s = 15; s <= 180; s += 15) {
      held.later(15_000);
      expect((await held.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds: s } })).status).toBe(200);
    }
    held.later(VOICE.checkSeconds * 2 * 1000 - 1000);
    expect((await held.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ben", body: {} })).body.code).toBe("voice_open");
  });

  // The owner left the app with the call on (its Live Activity running), came back and pressed End: the relay never heard
  // it, kept checking, and the account's call stayed open, so Talk answered "A voice call is already open" (13 Dec).
  it("ends the person's own open call from the app, whatever the relay heard, and never another's", async () => {
    const w = world();
    await w.allow();
    await w.allow("ben");
    const c = await w.open();
    w.later(15_000);
    expect((await w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds: 15 } })).status).toBe(200);
    const logged: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => void logged.push(String(line)));
    try {
      // The relay still checks it: a new start is refused, and the log says tafs cloud refused it, not KIFF.
      expect((await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body.code).toBe("voice_open");
      expect(logged.map((l) => JSON.parse(l)).filter((l) => l.event === "voice_open_refused")).toEqual([{ event: "voice_open_refused", by: "tafs" }]);
      // Another person's End ends nothing of hers.
      expect((await w.call("POST", "/v1/me/voice/end", { token: "ben" })).body).toEqual({ ended: false });
      expect(await w.store.get(`t_acme#voice-call#${c.call}`)).toMatchObject({ state: "open" });
      // Her own End ends it, as a hang-up, and frees the account.
      expect((await w.call("POST", "/v1/me/voice/end", { token: "ana" })).body).toEqual({ ended: true });
      expect(await w.store.get(`t_acme#voice-call#${c.call}`)).toMatchObject({ state: "ended", reason: "hangup" });
      expect(await w.store.get("t_acme#voice-open")).toBeUndefined();
      // The relay's next check finds it ended, and her next start opens a call.
      expect((await w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds: 30 } })).status).not.toBe(200);
      expect((await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).status).toBe(200);
      // With none open, End ends nothing.
      expect((await w.call("POST", "/v1/me/voice/end", { token: "ben" })).body).toEqual({ ended: false });
    } finally {
      spy.mockRestore();
    }
  });

  // An End sent late, after the person hung up and tapped Talk again, names the call it ends: it never closes the new one.
  it("ends only the call its End names, so a late End can't close the person's next call; an End naming none still ends theirs", async () => {
    const w = world();
    await w.allow();
    const first = await w.open();
    // Her End for the first call lands: it ends that call.
    expect((await w.call("POST", "/v1/me/voice/end", { token: "ana", body: { call: first.call } })).body).toEqual({ ended: true });
    expect(await w.store.get(`t_acme#voice-call#${first.call}`)).toMatchObject({ state: "ended", reason: "hangup" });
    // She taps Talk again; the new call opens.
    w.later(VOICE.ticketMs);
    const next = await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} });
    expect(next.status).toBe(200);
    const second = String(next.body.call);
    // A late copy of the first End, naming the first call, ends nothing: the new call stays open.
    expect((await w.call("POST", "/v1/me/voice/end", { token: "ana", body: { call: first.call } })).body).toEqual({ ended: false });
    expect(await w.store.get(`t_acme#voice-call#${second}`)).not.toMatchObject({ state: "ended" });
    expect(await w.store.get("t_acme#voice-open")).toMatchObject({ call: second });
    // A call that isn't an id is refused, and ends nothing.
    expect((await w.call("POST", "/v1/me/voice/end", { token: "ana", body: { call: 7 } })).status).toBe(400);
    expect(await w.store.get("t_acme#voice-open")).toMatchObject({ call: second });
    // An app that names no call (Android 188) ends the open call she started, as before.
    expect((await w.call("POST", "/v1/me/voice/end", { token: "ana" })).body).toEqual({ ended: true });
    expect(await w.store.get(`t_acme#voice-call#${second}`)).toMatchObject({ state: "ended", reason: "hangup" });
  });

  // The relay gave up on a redeem that answered late, or crashed after it: the call opened, and nothing checks or ends it.
  it("ends an open call the relay stopped checking at the next start, two checks' time on, at the seconds counted", async () => {
    const w = world();
    await w.allow();
    await w.allow("ben");
    const lost = await w.open();
    // Inside two checks' time it may still be a call: it holds the account.
    w.later(VOICE.checkSeconds * 2 * 1000 - 1000);
    expect((await w.call("POST", `/v1/tafs/${SAM}/voice/session`, { token: "ana", body: {} })).body.code).toBe("voice_open");
    // Past it, with no check at all: the next start ends it and opens, whoever starts it once the ticket's minute is over.
    w.later(VOICE.ticketMs);
    const next = await w.call("POST", `/v1/tafs/${SAM}/voice/session`, { token: "ben", body: {} });
    expect(next.status).toBe(200);
    expect(await w.store.get(`t_acme#voice-call#${lost.call}`)).toMatchObject({ state: "ended", reason: "relay_silent", seconds: 0 });
    expect([...w.holds.values()][0]).toMatchObject({ settled: 0 });
    // Its credential no longer reaches anything.
    expect((await w.call("POST", `/v1/voice/calls/${lost.call}/check`, { token: lost.session, credential: lost.credential, body: { seconds: 5 } })).body.code).toBe("voice_call_ended");

    // One that was checked and then went quiet ends at the seconds already counted, never more.
    const quiet = world();
    await quiet.allow();
    const q = await quiet.open();
    quiet.later(15_000);
    expect((await quiet.call("POST", `/v1/voice/calls/${q.call}/check`, { token: q.session, credential: q.credential, body: { seconds: 15 } })).status).toBe(200);
    quiet.later(VOICE.checkSeconds * 2 * 1000);
    expect((await quiet.call("POST", `/v1/tafs/${SAM}/voice/session`, { token: "ana", body: {} })).status).toBe(200);
    expect(await quiet.store.get(`t_acme#voice-call#${q.call}`)).toMatchObject({ state: "ended", reason: "relay_silent", seconds: 15 });
    expect([...quiet.holds.values()][0]).toMatchObject({ settled: 15 });
  });

  // An app that left the chat with a start on its way: the start was never redeemed, and the app
  // can't end it (the call's credential never reaches the app). That person's next Talk ends it at once and opens.
  it("ends an unredeemed start at once when the same sign-in starts again, but never a call the relay has", async () => {
    const w = world();
    await w.allow();
    const dropped = (await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body;
    w.later(5_000);
    const next = await w.call("POST", `/v1/tafs/${SAM}/voice/session`, { token: "ana", body: {} });
    expect(next.status).toBe(200);
    expect(await w.store.get(`t_acme#voice-call#${dropped.call}`)).toMatchObject({ state: "ended", reason: "not_redeemed", seconds: 0 });
    expect(await w.store.get("t_acme#voice-open")).toMatchObject({ call: next.body.call, subject: "u_ana" });
    // Its hold settled at nothing, and its ticket no longer opens anything, though it hadn't run out.
    expect([...w.holds.values()][0]).toMatchObject({ settled: 0 });
    const late = await w.call("POST", "/v1/voice/redeem", { token: relayToken({}, {}, w.now()), body: { ticket: dropped.ticket, voice_session: dropped.voice_session } });
    expect(late.status).toBe(401);

    // The same person on another device: KIFF keeps the first device's voice session until it lapses, so ending this
    // start would open nothing anywhere. It holds until its ticket runs out, as another person's does.
    const twoDevices = world();
    await twoDevices.allow();
    const phone = (await twoDevices.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body;
    twoDevices.later(5_000);
    expect((await twoDevices.call("POST", `/v1/tafs/${SAM}/voice/session`, { token: "ana-mac", body: {} })).body.code).toBe("voice_open");
    expect(await twoDevices.store.get(`t_acme#voice-call#${phone.call}`)).toMatchObject({ state: "minted" });
    // The slot keeps only a hash of the sign-in, never the sign-in.
    const kept = (await twoDevices.store.get("t_acme#voice-open")) as { by?: string };
    expect(kept.by).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.values(kept)).not.toContain("ana");

    // A start still being made (its slot taken, KIFF's session asked, no call written yet): a double tap gets 409 and
    // never frees its slot.
    const making = world();
    await making.allow();
    const { createHash } = await import("node:crypto");
    const slot = { call: "call-being-made", subject: "u_ana", taf: RAE, at: making.now().toISOString(), by: createHash("sha256").update("ana").digest("hex") };
    await making.store.put("t_acme#voice-open", slot, new Date(making.now().getTime() + 15 * 60_000));
    making.later(2_000);
    expect((await making.call("POST", `/v1/tafs/${SAM}/voice/session`, { token: "ana", body: {} })).body.code).toBe("voice_open");
    expect(await making.store.get("t_acme#voice-open")).toEqual(slot);

    // A start that fails frees only its own slot, never one another start has taken since.
    const failed = world();
    await failed.allow();
    const other = { call: "call-of-another-start", subject: "u_ana", taf: SAM, at: failed.now().toISOString(), by: "f".repeat(64) };
    failed.mintAnswer(() => {
      void failed.store.put("t_acme#voice-open", other, new Date(failed.now().getTime() + 15 * 60_000));
      return new Response(JSON.stringify({ error: "voice_session_open" }), { status: 409 });
    });
    expect((await failed.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body.code).toBe("voice_open");
    expect(await failed.store.get("t_acme#voice-open")).toEqual(other);

    // A call the relay redeemed is the person's call in progress: their own new start doesn't end it.
    const held = world();
    await held.allow();
    await held.open();
    expect((await held.call("POST", `/v1/tafs/${SAM}/voice/session`, { token: "ana", body: {} })).body.code).toBe("voice_open");
  });
});

describe("the relay's redemption", () => {
  it("refuses any token but the relay's own, signed by the tenant's key, in its times, for tafs cloud", async () => {
    const w = world();
    await w.allow();
    const minted = (await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body;
    const body = { ticket: minted.ticket, voice_session: minted.voice_session };
    const t = Math.floor(T0.getTime() / 1000);
    for (const token of [
      relayToken({}, { key: otherKeys.privateKey }),
      relayToken({ aud: "api://someone-else" }),
      relayToken({ oid: "oid-someone-else" }),
      relayToken({ iss: "https://login.example.test/tenant-2/v2.0" }),
      relayToken({ exp: t - 120 }),
      relayToken({ nbf: t + 600 }),
      relayToken({}, { kid: "k2" }),
      relayToken({}, { alg: "none" }),
      "ana",
      "",
    ]) {
      const r = await w.call("POST", "/v1/voice/redeem", { token, body });
      expect(r).toMatchObject({ status: 401, body: { code: "relay_unknown" } });
      expect(r.body).not.toHaveProperty("credential");
    }
    expect((await w.call("POST", "/v1/voice/redeem", { token: relayToken(), body })).status).toBe(200);
  });

  it("redeems a ticket once, within its minute, with the call's own session, and answers the credential only there", async () => {
    const w = world();
    await w.allow();
    const minted = (await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body;
    expect(minted).not.toHaveProperty("credential");
    expect((await w.call("POST", "/v1/voice/redeem", { token: relayToken(), body: { ticket: minted.ticket, voice_session: "vs-9" } })).body.code).toBe("ticket_unknown");
    // A wrong session spends the ticket: it's tried once.
    expect((await w.call("POST", "/v1/voice/redeem", { token: relayToken(), body: { ticket: minted.ticket, voice_session: minted.voice_session } })).status).toBe(401);
    const w2 = world();
    await w2.allow();
    const m2 = (await w2.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body;
    w2.later(VOICE.ticketMs + 1000);
    expect((await w2.call("POST", "/v1/voice/redeem", { token: relayToken({}, {}, new Date(T0.getTime() + VOICE.ticketMs + 1000)), body: { ticket: m2.ticket, voice_session: m2.voice_session } })).status).toBe(401);
    const w3 = world();
    await w3.allow();
    const m3 = (await w3.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body;
    const ok = await w3.call("POST", "/v1/voice/redeem", { token: relayToken(), body: { ticket: m3.ticket, voice_session: m3.voice_session } });
    expect(ok.body).toMatchObject({ call: m3.call, taf: RAE, agent: "rae", max_seconds: 600, check_every_seconds: 15 });
    expect(ok.body.credential).toMatch(new RegExp(`^${m3.call}\\.[A-Za-z0-9_-]{43}$`));
    expect(JSON.stringify([...w3.store.held.entries()])).not.toContain(ok.body.credential.split(".")[1]);
    expect((await w3.call("POST", "/v1/voice/redeem", { token: relayToken(), body: { ticket: m3.ticket, voice_session: m3.voice_session } })).body.code).toBe("ticket_unknown");
  });
});

// Asked its name, the voice once said a model's name, and it said dates in UTC. The relay now gets
// the taf's name and the person's zone with the call, and a taf's message says the person's own date and time.
describe("who the call speaks for, and the person's time", () => {
  const ZONE = "[tafs time zone] The person's time zone is";
  it("redeems a call with its taf's name and the zone the phone sent, a known zone only, else the device's or the account's", async () => {
    const w = world();
    await w.allow();
    const m = (await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: { time_zone: "Pacific/Kiritimati", locale: "en-KI" } })).body;
    const ok = await w.call("POST", "/v1/voice/redeem", { token: relayToken(), body: { ticket: m.ticket, voice_session: m.voice_session } });
    expect(ok.body).toMatchObject({ taf: RAE, name: "Rae", zone: "Pacific/Kiritimati" });
    // A zone this runtime doesn't know is dropped for the device's header; neither gives the account's, here none.
    const w2 = world();
    await w2.allow();
    const m2 = (await w2.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", zone: "America/Adak", body: { time_zone: "Mars/Olympus" } })).body;
    expect((await w2.call("POST", "/v1/voice/redeem", { token: relayToken(), body: { ticket: m2.ticket, voice_session: m2.voice_session } })).body.zone).toBe("America/Adak");
    const w3 = world();
    await w3.allow();
    const m3 = (await w3.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body;
    const r3 = (await w3.call("POST", "/v1/voice/redeem", { token: relayToken(), body: { ticket: m3.ticket, voice_session: m3.voice_session } })).body;
    expect(r3.name).toBe("Rae");
    expect(r3).not.toHaveProperty("zone");
  });

  it("keeps a device's zone this runtime doesn't know out of the call, for the account's or none", async () => {
    const start = async (w: ReturnType<typeof world>) => {
      await w.allow();
      const m = (await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", zone: "Mars/Olympus", body: {} })).body;
      return (await w.call("POST", "/v1/voice/redeem", { token: relayToken(), body: { ticket: m.ticket, voice_session: m.voice_session } })).body;
    };
    expect(await start(world())).not.toHaveProperty("zone");
    const me = ME as Record<string, unknown>;
    me.time_zone = "Asia/Tokyo";
    try {
      expect((await start(world())).zone).toBe("Asia/Tokyo");
    } finally {
      delete me.time_zone;
    }
  });

  it("redeems a taf's long name cut to 80 characters", async () => {
    const w = world();
    const long = `R${"a".repeat(119)}`;
    w.tafs.held.set(`t_acme#${RAE}`, { ...w.tafs.held.get(`t_acme#${RAE}`)!, name: long });
    await w.allow();
    const m = (await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body;
    const r = (await w.call("POST", "/v1/voice/redeem", { token: relayToken(), body: { ticket: m.ticket, voice_session: m.voice_session } })).body;
    expect(r.name).toBe(long.slice(0, 80));
  });

  it("says the call's zone in each spoken message to its taf, and a typed one says the device's, Coach's too", async () => {
    const w = world();
    // 23:30 UTC on the 6th is already the 7th, 13:30, at UTC+14.
    const at = new Date("2026-12-06T23:30:00Z");
    w.at(at);
    await w.allow();
    const m = (await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: { time_zone: "Pacific/Kiritimati" } })).body;
    const r = (await w.call("POST", "/v1/voice/redeem", { token: relayToken({}, {}, at), body: { ticket: m.ticket, voice_session: m.voice_session } })).body;
    expect((await w.call("POST", `/v1/tafs/${RAE}/messages`, { token: m.voice_session, credential: r.credential, body: { text: "What's the date?", spoken: true } })).status).toBe(200);
    expect(w.agents.saids.at(-1)!.text).toContain(`${ZONE} Pacific/Kiritimati: it's Monday, 7 December 2026 at 13:30 there now.`);
    // Typed, outside a call: the device's zone, at UTC-10 still the 6th.
    expect((await w.call("POST", `/v1/tafs/${SAM}/messages`, { token: "ana", zone: "America/Adak", body: { text: "What's the date?" } })).status).toBe(200);
    expect(w.agents.saids.at(-1)!.text).toContain(`${ZONE} America/Adak: it's Sunday, 6 December 2026 at 13:30 there now.`);
    // A zone the device sends that isn't one, and an account in UTC: no line, as before.
    expect((await w.call("POST", `/v1/tafs/${SAM}/messages`, { token: "ana", zone: "Not/AZone", body: { text: "And now?" } })).status).toBe(200);
    expect(w.agents.saids.at(-1)!.text).not.toContain("[tafs time zone]");
    // Coach too: the hours they say are where they are, whatever the account's setting.
    expect((await w.call("POST", `/v1/tafs/${COACH}/messages`, { token: "ana", zone: "America/Adak", body: { text: "hello" } })).status).toBe(200);
    expect(w.agents.saids.at(-1)!.text).toContain(`${ZONE} America/Adak: it's Sunday, 6 December 2026 at 13:30 there now.`);
  });
});

describe("the call's session", () => {
  it("sends the person's spoken words to its own taf with the credential, and reaches nothing else", async () => {
    const w = world();
    await w.allow();
    const c = await w.open();
    const send = (path: string, opts: { credential?: string; body?: unknown; method?: string } = {}) =>
      w.call(opts.method ?? "POST", path, { token: c.session, credential: "credential" in opts ? opts.credential : c.credential, body: "body" in opts ? opts.body : { text: "Refund order 42", spoken: true } });
    expect((await send(`/v1/tafs/${RAE}/messages`)).status).toBe(200);
    expect(started(w)).toHaveLength(1);
    expect((await send(`/v1/tafs/${RAE}/messages`, { credential: undefined })).body.code).toBe("voice_call_ended");
    expect((await send(`/v1/tafs/${RAE}/messages`, { credential: `${c.call}.wrong` })).body.code).toBe("voice_call_ended");
    expect((await send(`/v1/tafs/${SAM}/messages`)).body.code).toBe("voice_call_scope");
    expect((await send(`/v1/tafs/${RAE}/messages`, { body: { text: "typed" } })).body.code).toBe("voice_call_scope");
    expect((await send("/v1/tafs", { method: "GET", body: undefined })).body.code).toBe("voice_call_scope");
    expect((await send("/v1/me/voice", { method: "GET", body: undefined })).body.code).toBe("voice_call_scope");
    expect((await send(`/v1/tafs/${RAE}/voice/session`, { body: {} })).body.code).toBe("voice_call_scope");
    expect((await send(`/v1/tafs/${RAE}/conversation`, { method: "GET", body: undefined })).status).toBe(200);
    expect(started(w)).toHaveLength(1);
  });

  it("is refused at its next use once the call ends or the person withdraws consent, and the account is free again", async () => {
    const w = world();
    await w.allow();
    const c = await w.open();
    const words = { text: "Refund order 42", spoken: true };
    await w.call("DELETE", "/v1/me/voice/consent", { token: "ana" });
    expect((await w.call("POST", `/v1/tafs/${RAE}/messages`, { token: c.session, credential: c.credential, body: words })).body.code).toBe("voice_call_ended");
    expect(await w.store.get(`t_acme#voice-call#${c.call}`)).toMatchObject({ state: "ended", reason: "consent" });
    expect(await w.store.get("t_acme#voice-open")).toBeUndefined();
    expect(started(w)).toEqual([]);
  });

  it("starts no call on a yes to words no longer in force: the person agrees to the words in force first", async () => {
    const w = world();
    // A yes on record to an earlier version of consent A's words, never withdrawn.
    await w.store.put("t_acme#voice-consent#u_ana", { version: "2026-11-01", sha256: "0".repeat(64), lang: "en", given_at: T0.toISOString() });
    const r = await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe("consent_a");
    expect(started(w)).toEqual([]);
  });

  it("ends an open call at its next use once the consent on record isn't in force, however the record changed", async () => {
    const w = world();
    await w.allow();
    const c = await w.open();
    // Not through DELETE /v1/me/voice/consent, which ends the call itself: the record alone says it's withdrawn.
    const consent = (await w.store.get("t_acme#voice-consent#u_ana")) as Record<string, unknown>;
    await w.store.put("t_acme#voice-consent#u_ana", { ...consent, withdrawn_at: T0.toISOString() });
    const check = await w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds: 5 } });
    expect(check.status).toBe(403);
    expect(check.body.code).toBe("consent_a");
    expect(await w.store.get(`t_acme#voice-call#${c.call}`)).toMatchObject({ state: "ended", reason: "consent" });
  });

  it("counts the seconds the relay reports, never more than the call could have lasted, and frees the account at its end", async () => {
    const w = world();
    await w.allow();
    const c = await w.open();
    w.later(20_000);
    const check = await w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds: 500 } });
    // 20 s since it opened, plus one check's worth.
    expect(check).toMatchObject({ status: 200, body: { seconds: 35, left_seconds: 565 } });
    expect(await w.store.get("t_acme#voice-day#2026-12-06")).toBe(35);
    w.later(30_000);
    const end = await w.end(c, { seconds: 48, reason: "hangup" });
    expect(end.body).toEqual({ ended: true, seconds: 48, reason: "hangup" });
    expect(await w.store.get("t_acme#voice-day#2026-12-06")).toBe(48);
    expect((await w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds: 60 } })).body.code).toBe("voice_call_ended");
    expect((await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).status).toBe(200);
    expect((await w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: "ana", body: { seconds: 1 } })).body.code).toBe("voice_call_scope");
  });
});

describe("the call's hold", () => {
  const holdOps = (w: ReturnType<typeof world>) => w.kiffCalls.filter((c) => c.url.includes("/v1/voice/holds/")).map((c) => `${c.url.split("/").slice(-1)[0]} ${JSON.stringify(c.body)}`);

  it("starts a call only on a hold its own start made, and maps KIFF's refusals for minutes and plans", async () => {
    const w = world();
    await w.allow();
    // KIFF answers a session with no hold: no call, and the account is free.
    w.mintAnswer(() => new Response(JSON.stringify({ access_token: "vs-x", expires_at: new Date(T0.getTime() + 660_000).toISOString() }), { status: 201 }));
    expect((await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body.code).toBe("voice_unavailable");
    expect(await w.store.get("t_acme#voice-open")).toBeUndefined();
    w.mintAnswer(() => new Response(JSON.stringify({ error: "voice_credits" }), { status: 402 }));
    expect(await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).toMatchObject({ status: 402, body: { code: "voice_credits" } });
    w.mintAnswer(() => new Response(JSON.stringify({ error: "no_plan" }), { status: 402 }));
    expect(await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).toMatchObject({ status: 402, body: { code: "no_plan" } });
    w.mintAnswer(() => new Response(JSON.stringify({ error: "company_limit" }), { status: 402 }));
    expect(await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).toMatchObject({ status: 402, body: { code: "company_limit" } });
    expect(await w.store.get("t_acme#voice-open")).toBeUndefined();
  });

  it("wakes the relay at its own host's /healthz as a start asks KIFF, and a wake that fails stops nothing", async () => {
    const w = world();
    await w.allow();
    w.kiffCalls.length = 0;
    const started = await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} });
    expect(started.status).toBe(200);
    const urls = w.kiffCalls.map((c) => c.url);
    const wake = urls.indexOf("https://voice.example.test/healthz");
    expect(wake).toBeGreaterThanOrEqual(0);
    // Before KIFF's session is asked, so the relay starts while KIFF answers; with no session or token sent.
    expect(wake).toBeLessThan(urls.findIndex((u) => u.endsWith("/v1/me/sessions/voice")));
    expect(w.kiffCalls[wake]!.token).toBe("");
    // A start KIFF refuses has still woken it: the wake costs nothing a call needs.
    w.mintAnswer(() => new Response(JSON.stringify({ error: "no_plan" }), { status: 402 }));
    expect((await w.call("POST", `/v1/tafs/${SAM}/voice/session`, { token: "ana", body: {} })).status).toBe(402);
    // Coach, or voice off, wakes nothing.
    w.kiffCalls.length = 0;
    await w.call("POST", `/v1/tafs/${COACH}/voice/session`, { token: "ana", body: {} });
    expect(w.kiffCalls.some((c) => c.url.endsWith("/healthz"))).toBe(false);
  });

  it("a wake that throws or never answers leaves the start as it is", async () => {
    const quiet = vi.fn(() => new Promise<Response>(() => undefined));
    const thrower = vi.fn(() => { throw new Error("no network"); });
    for (const f of [quiet, thrower]) {
      expect(() => wakeRelay({ kiff: { fetch: f as unknown as typeof fetch, base: "https://kiff.test" } } as never, "wss://voice.example.test/v1/call")).not.toThrow();
      expect(f).toHaveBeenCalledWith("https://voice.example.test/healthz", expect.objectContaining({ method: "GET" }));
    }
    // Only a wss:// relay is woken, at its own host.
    const f = vi.fn(async () => new Response("ok"));
    wakeRelay({ kiff: { fetch: f as unknown as typeof fetch, base: "x" } } as never, "https://elsewhere.test");
    wakeRelay({ kiff: { fetch: f as unknown as typeof fetch, base: "x" } } as never, "not a url");
    expect(f).not.toHaveBeenCalled();
  });

  it("says each refusal that has its words in the app's language, and voice_credits by the account's kind", async () => {
    const w = world();
    await w.allow();
    // The language is the app's own, as every route reads it: Accept-Language.
    const start = async (language: string, token = "ana") => (await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token, body: {}, language })).body;
    for (const [error, code, line] of [["no_plan", "no_plan", "no_plan"], ["company_limit", "company_limit", "company_limit"], ["voice_credits", "voice_credits", "no_credits"]] as const) {
      w.mintAnswer(() => new Response(JSON.stringify({ error }), { status: 402 }));
      for (const lang of ["en", "fr", "ar"]) expect(await start(lang)).toMatchObject({ code, line: VOICE_REFUSAL_LINES[lang]![line] });
    }
    // A call's no_plan is the voice line in `words` too, the field the apps draw, never the runs' credits line.
    w.mintAnswer(() => new Response(JSON.stringify({ error: "no_plan" }), { status: 402 }));
    for (const lang of ["en", "fr"]) expect(await start(lang)).toMatchObject({ code: "no_plan", words: VOICE_REFUSAL_LINES[lang]!.no_plan });
    // The account's kind is the dashboard's choice, not the plan: a company-kind account reads the same line as anyone, which
    // offers no setting its plan may not have.
    w.mintAnswer(() => new Response(JSON.stringify({ error: "voice_credits" }), { status: 402 }));
    expect(await start("fr", "co")).toMatchObject({ code: "voice_credits", line: VOICE_REFUSAL_LINES.fr!.no_credits });
    // A region reads its base language; one with no lines reads English; the English error stays beside it.
    expect(await start("pt-BR")).toMatchObject({ line: VOICE_REFUSAL_LINES["pt-BR"]!.no_credits });
    expect(await start("de-AT")).toMatchObject({ line: VOICE_REFUSAL_LINES.de!.no_credits });
    expect(await start("xx")).toMatchObject({ line: VOICE_REFUSAL_LINES.en!.no_credits, error: expect.stringContaining("voice minutes") });
    // KIFF's session can't be used: unavailable.
    w.mintAnswer(() => new Response("{}", { status: 500 }));
    expect(await start("ja")).toMatchObject({ code: "voice_unavailable", line: VOICE_REFUSAL_LINES.ja!.unavailable });
    // Coach isn't on voice calls: its own line, in the app's language, beside the English error.
    expect(await w.call("POST", `/v1/tafs/${COACH}/voice/session`, { token: "ana", body: {}, language: "fr" })).toMatchObject({ body: { code: "coach", line: VOICE_REFUSAL_LINES.fr!.coach, error: expect.stringContaining("Coach") } });
    expect((await w.call("POST", `/v1/tafs/${COACH}/voice/session`, { token: "ana", body: {}, language: "he" })).body.line).toBe(VOICE_REFUSAL_LINES.he!.coach);
    // A day's calls no longer stop calls (row 25), so the day's own line is only for an older tafs cloud's code.
    expect(voiceRefusalLine("voice_day_used", "de")).toBe(VOICE_REFUSAL_LINES.de!.day_used);
    // Consent A keeps its words as they are: no line.
    expect(voiceRefusalLine("consent_a", "fr")).toBeUndefined();
    // Each refusal that had none has its line now, by its code, with a region reading its base language.
    for (const [code, key] of [["voice_open", "open_elsewhere"], ["session_ended", "sign_in_again"], ["voice_off", "voice_off"], ["coach", "coach"], ["not_your_taf", "not_ready"], ["device_session_required", "device_only"]] as const) {
      expect(voiceRefusalLine(code, "pt-BR"), code).toBe(VOICE_REFUSAL_LINES["pt-BR"]![key]);
      expect(voiceRefusalLine(code, "es-MX"), code).toBe(VOICE_REFUSAL_LINES.es![key]);
      expect(voiceRefusalLine(code, "xx"), code).toBe(VOICE_REFUSAL_LINES.en![key]);
    }
  });

  it("opens every right-to-left refusal line with its own script, never a name in Latin letters", () => {
    // The first strong letter sets a line's direction where an app takes it from the text: "Coach" first laid the ar, he and
    // ur lines out left to right.
    for (const lang of ["ar", "he", "ur"]) for (const [key, line] of Object.entries(VOICE_REFUSAL_LINES[lang]!)) {
      expect(line, `${lang} ${key}`).toMatch(/^[^\p{L}]*[\p{Script=Arabic}\p{Script=Hebrew}]/u);
    }
  });

  it("has every refusal line in every language the call's words are written in", () => {
    const keys = ["no_plan", "company_limit", "unavailable", "day_used", "no_credits", "open_elsewhere", "sign_in_again", "voice_off", "coach", "not_ready", "device_only"];
    expect(Object.keys(VOICE_REFUSAL_LINES).length).toBeGreaterThanOrEqual(44);
    for (const [lang, lines] of Object.entries(VOICE_REFUSAL_LINES)) {
      expect(Object.keys(lines).sort(), lang).toEqual([...keys].sort());
      for (const k of keys) expect((lines as Record<string, string>)[k]!.trim(), `${lang} ${k}`).not.toBe("");
    }
  });

  it("says what caps the call's first hold: the hold's minutes and credits only when they cut it short, else its own size", async () => {
    const redeemed = async (w: ReturnType<typeof world>) => {
      const minted = (await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body;
      return (await w.call("POST", "/v1/voice/redeem", { token: relayToken({}, {}, w.now()), body: { ticket: minted.ticket, voice_session: minted.voice_session } })).body;
    };
    const full = world();
    await full.allow();
    expect(await redeemed(full)).toMatchObject({ max_seconds: 600, max_reason: "time" });
    // A day's calls cap nothing (row 25): 50 minutes already talked today, and the call still asks its full first hold.
    const day = world();
    await day.allow();
    await day.store.put("t_acme#voice-day#2026-12-06", 3000);
    expect(await redeemed(day)).toMatchObject({ max_seconds: 600, max_reason: "time" });
    // 4 included minutes and 19 credits: a 297 s call, cut short by them.
    const short = world();
    await short.allow();
    short.mintAnswer((body) => {
      const token = "vs-short";
      short.sessions.set(token, { ...ME, session_purpose: "voice", session_taf: body.taf, session_agent: body.agent });
      short.holds.set("vh_9", { key: `kvh_${"k".repeat(43)}`, max: 297, opened: false, last: 0 });
      return new Response(JSON.stringify({ access_token: token, expires_at: new Date(T0.getTime() + 660_000).toISOString(),
        hold: { id: "vh_9", key: `kvh_${"k".repeat(43)}`, max_seconds: 297, included_seconds_left: 240, credits_per_minute: 20 } }), { status: 201 });
    });
    expect(await redeemed(short)).toMatchObject({ max_seconds: 297, max_reason: "credits" });
  });

  it("asks KIFF for a first hold of its own size, whatever the day's calls, and says no day's minutes", async () => {
    const w = world();
    await w.allow();
    await w.store.put("t_acme#voice-day#2026-12-06", 3000);
    const r = await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} });
    expect(r.body.max_seconds).toBe(VOICE.firstHoldSeconds);
    expect(r.body).not.toHaveProperty("day_left_seconds");
    expect(w.kiffCalls.find((c) => c.url.endsWith("/v1/me/sessions/voice"))?.body).toMatchObject({ max_seconds: VOICE.firstHoldSeconds });
  });

  it("has no call length: a check near the hold's end extends it, and each check renews the record, its credential and the open call", async () => {
    const w = world();
    await w.allow();
    const c = await w.open();
    const check = (seconds: number) => w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds } });
    const extends_ = () => w.kiffCalls.filter((k) => k.url.endsWith("/extend"));
    // 8 minutes in: 2 minutes or more left, so no extend yet.
    w.later(480_000);
    // The included seconds are used first: 600 at the start, so 120 left at 480 s, and none past 600.
    expect(await check(480)).toMatchObject({ status: 200, body: { left_seconds: 120, more: true, credits_per_minute: 20, included_seconds_left: 120 } });
    expect(extends_()).toHaveLength(0);
    // Under 2 minutes left: five more, under a key naming the hold and the length it starts from.
    w.later(15_000);
    expect(await check(495)).toMatchObject({ status: 200, body: { seconds: 495, left_seconds: 405, more: true } });
    expect(extends_().map((k) => k.idem)).toEqual(["vh_1:600"]);
    expect(w.holds.get("vh_1")).toMatchObject({ max: 900 });
    const record = await w.store.get(`t_acme#voice-call#${c.call}`) as { expires_at: string; max_seconds: number; opened_at: string };
    // Renewed to what the hold now pays for (its open, 900 s, a check and a minute), never past it.
    const coveredEnd = Date.parse(record.opened_at) + (900 + VOICE.checkSeconds + 60) * 1000;
    expect(record).toMatchObject({ max_seconds: 900, expires_at: new Date(Math.min(w.now().getTime() + VOICE.recordMs, coveredEnd)).toISOString() });
    // Past the first 11 minutes, the call, its credential and the account's open call are all still its own.
    w.later(240_000);
    expect(await check(735)).toMatchObject({ status: 200, body: { left_seconds: 165, included_seconds_left: 0 } });
    expect(await w.store.get("t_acme#voice-open")).toMatchObject({ call: c.call });
    expect((await w.call("POST", `/v1/tafs/${SAM}/voice/session`, { token: "ana", body: {} })).body.code).toBe("voice_open");
    w.later(60_000);
    expect(await check(795)).toMatchObject({ status: 200, body: { left_seconds: 405, more: true } });
    expect(extends_().map((k) => k.idem)).toEqual(["vh_1:600", "vh_1:900"]);
    // It ends when it's ended, and is settled at what it used, past the first hold.
    w.later(30_000);
    expect((await w.end(c, { seconds: 825, reason: "hangup" })).body).toEqual({ ended: true, seconds: 825, reason: "hangup" });
    expect(w.holds.get("vh_1")).toMatchObject({ settled: 825 });
  });

  it("a call's record never outlives what its hold paid for: a check past it ends the call as credits", async () => {
    const w = world();
    await w.allow();
    const c = await w.open();
    w.holds.get("vh_1")!.more = 100;
    const check = (seconds: number) => w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds } });
    const record = async (x: typeof w, call: string) => (await x.store.get(`t_acme#voice-call#${call}`)) as VoiceCall;
    const opened = Date.parse((await record(w, c.call)).opened_at!);
    // 100 s more: the last hold, 700 s. Each renewal stops at its covered end: the open, 700 s, a check and a minute.
    w.later(500_000);
    expect(await check(500)).toMatchObject({ status: 200, body: { left_seconds: 200, more: false } });
    const covered = opened + (700 + VOICE.checkSeconds + 60) * 1000;
    for (const at of [600_000, 680_000, 710_000]) {
      w.later(at - (w.now().getTime() - opened));
      expect((await check(at / 1000)).status).toBe(200);
      const r = await record(w, c.call);
      expect(Date.parse(r.expires_at)).toBeLessThanOrEqual(covered);
      expect(await w.store.get(`t_acme#voice-open`)).toMatchObject({ call: c.call });
    }
    // The hold's seconds used and a check past them, the relay still checking: the call ends as credits, settled at
    // what the hold paid for, and its credential no longer posts a turn.
    w.later(covered - 60_000 - w.now().getTime());
    expect((await check(790)).body.code).toBe("voice_call_ended");
    expect(await record(w, c.call)).toMatchObject({ state: "ended", reason: "credits", seconds: 700 });
    expect(w.holds.get("vh_1")).toMatchObject({ settled: 700 });
    expect(await w.store.get("t_acme#voice-open")).toBeUndefined();
    const turn = await w.call("POST", `/v1/voice/calls/${c.call}/turns`, { token: c.session, credential: c.credential, body: { turns: [{ role: "person", text: "hi", at: w.now().toISOString() }] } });
    expect(turn.status).toBeGreaterThanOrEqual(400);
  });

  it("a check after the call's record ran out renews nothing, and the call is over", async () => {
    const w = world();
    await w.allow();
    const c = await w.open();
    w.later(VOICE.recordMs + 1000);
    expect((await w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds: 600 } })).body.code).toBe("voice_call_ended");
    expect(w.kiffCalls.some((k) => k.url.endsWith("/extend"))).toBe(false);
  });

  it("the credits' last extend says no more comes, and the call ends at its hold's end as credits", async () => {
    const w = world();
    await w.allow();
    const c = await w.open();
    w.holds.get("vh_1")!.more = 100;
    const check = (seconds: number) => w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds } });
    w.later(500_000);
    // 100 s more, less than an extend's five minutes: the last.
    expect(await check(500)).toMatchObject({ status: 200, body: { left_seconds: 200, more: false } });
    w.later(150_000);
    expect(await check(650)).toMatchObject({ status: 200, body: { left_seconds: 50, more: false } });
    expect(w.kiffCalls.filter((k) => k.url.endsWith("/extend"))).toHaveLength(1);
    w.later(60_000);
    expect(await check(710)).toMatchObject({ status: 200, body: { left_seconds: 0, more: false } });

    // No credits for a minute more: KIFF refuses, nothing changes, and it isn't asked again.
    const x = world();
    await x.allow();
    const d = await x.open();
    x.holds.get("vh_1")!.more = 30;
    x.later(500_000);
    expect(await x.call("POST", `/v1/voice/calls/${d.call}/check`, { token: d.session, credential: d.credential, body: { seconds: 500 } })).toMatchObject({ status: 200, body: { left_seconds: 100, more: false } });
    x.later(15_000);
    await x.call("POST", `/v1/voice/calls/${d.call}/check`, { token: d.session, credential: d.credential, body: { seconds: 515 } });
    expect(x.kiffCalls.filter((k) => k.url.endsWith("/extend"))).toHaveLength(1);
    expect(x.holds.get("vh_1")).toMatchObject({ max: 600 });
  });

  it("KIFF ending the call's session at an extend ends the call; one KIFF didn't answer is asked again", async () => {
    const w = world();
    await w.allow();
    const c = await w.open();
    const check = (seconds: number) => w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds } });
    w.extendAnswers(() => ({ status: 503, body: {} }));
    w.later(500_000);
    expect(await check(500)).toMatchObject({ status: 200, body: { left_seconds: 100, more: true } });
    w.extendAnswers(() => undefined);
    w.later(15_000);
    expect(await check(515)).toMatchObject({ status: 200, body: { left_seconds: 385, more: true } });
    expect(w.kiffCalls.filter((k) => k.url.endsWith("/extend")).map((k) => k.idem)).toEqual(["vh_1:600", "vh_1:600"]);

    // KIFF answering that its hold still covers more than its margin keeps the call, and the next check asks again.
    const e = world();
    await e.allow();
    const f = await e.open();
    const checkE = (seconds: number) => e.call("POST", `/v1/voice/calls/${f.call}/check`, { token: f.session, credential: f.credential, body: { seconds } });
    e.extendAnswers(() => ({ status: 409, body: { error: "voice_extend_early" } }));
    e.later(500_000);
    expect(await checkE(500)).toMatchObject({ status: 200, body: { left_seconds: 100, more: true } });
    expect(await e.store.get(`t_acme#voice-call#${f.call}`)).toMatchObject({ state: "open" });
    e.extendAnswers(() => undefined);
    e.later(15_000);
    expect(await checkE(515)).toMatchObject({ status: 200, body: { left_seconds: 385, more: true } });
    expect(e.kiffCalls.filter((k) => k.url.endsWith("/extend")).map((k) => k.idem)).toEqual(["vh_1:600", "vh_1:600"]);

    const x = world();
    await x.allow();
    const d = await x.open();
    x.extendAnswers(() => ({ status: 409, body: { error: "voice_session_ended" } }));
    x.later(500_000);
    expect((await x.call("POST", `/v1/voice/calls/${d.call}/check`, { token: d.session, credential: d.credential, body: { seconds: 500 } })).body.code).toBe("voice_call_ended");
    expect(await x.store.get(`t_acme#voice-call#${d.call}`)).toMatchObject({ state: "ended", reason: "signed_out", seconds: 500 });
    expect(x.holds.get("vh_1")).toMatchObject({ settled: 500 });
    expect(await x.store.get("t_acme#voice-open")).toBeUndefined();
  });

  it("opens the hold at the redemption; a hold that won't open ends the call before the relay gets its credential", async () => {
    const w = world();
    await w.allow();
    const c = await w.open();
    expect(w.holds.get("vh_1")).toMatchObject({ opened: true });
    expect(c.credential).toBeTruthy();

    for (const status of [409, 503]) {
      const x = world();
      await x.allow();
      x.holdAnswers((op) => (op === "open" ? status : undefined));
      const minted = (await x.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body;
      const r = await x.call("POST", "/v1/voice/redeem", { token: relayToken({}, {}, x.now()), body: { ticket: minted.ticket, voice_session: minted.voice_session } });
      expect(r).toMatchObject({ status: 503, body: { code: "voice_unavailable" } });
      expect(r.body).not.toHaveProperty("credential");
      expect(await x.store.get(`t_acme#voice-call#${minted.call}`)).toMatchObject({ state: "ended", reason: "error", seconds: 0 });
      expect(await x.store.get("t_acme#voice-open")).toBeUndefined();
      expect(holdOps(x)).toEqual(["open {}", 'settle {"seconds":0}']);
    }
  });

  it("sends each count to the hold; a settled hold ends the call, and one KIFF didn't answer isn't acknowledged", async () => {
    const w = world();
    await w.allow();
    const c = await w.open();
    w.later(20_000);
    expect((await w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds: 20 } })).status).toBe(200);
    expect(w.holds.get("vh_1")?.last).toBe(20);
    w.holdAnswers((op) => (op === "check" ? 503 : undefined));
    w.later(15_000);
    expect(await w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds: 35 } })).toMatchObject({ status: 503, body: { code: "voice_busy" } });
    // KIFF settled the hold (it heard nothing for 90 s): the call ends, settled at its count.
    w.holdAnswers((op) => (op === "check" ? 409 : undefined));
    w.later(15_000);
    expect((await w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds: 50 } })).body.code).toBe("voice_call_ended");
    expect(await w.store.get(`t_acme#voice-call#${c.call}`)).toMatchObject({ state: "ended", reason: "credits", seconds: 50 });
    expect(holdOps(w).at(-1)).toBe('settle {"seconds":50}');
    expect(await w.store.get("t_acme#voice-open")).toBeUndefined();
  });

  it("settles once at the call's end with the relay's own token, also after a sign-out, and forgets the key", async () => {
    const w = world();
    await w.allow();
    const c = await w.open();
    w.later(40_000);
    await w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds: 40 } });
    // The call's session can't end it, and neither can the person's.
    expect((await w.call("POST", `/v1/voice/calls/${c.call}/end`, { token: c.session, credential: c.credential, body: { seconds: 1, reason: "hangup" } })).status).toBe(401);
    expect((await w.call("POST", `/v1/voice/calls/${c.call}/end`, { token: relayToken({}, {}, w.now()), credential: `${c.call}.wrong`, body: { seconds: 1 } })).body.code).toBe("voice_call_ended");
    // The person signs out: the session is gone, and the relay still ends the call.
    w.sessions.delete(c.session);
    w.later(10_000);
    expect((await w.end(c, { seconds: 50, reason: "signed_out" })).body).toEqual({ ended: true, seconds: 50, reason: "signed_out" });
    expect(w.holds.get("vh_1")?.settled).toBe(50);
    const record = await w.store.get(`t_acme#voice-call#${c.call}`);
    expect(record).toMatchObject({ state: "ended", hold: "vh_1" });
    expect(record).not.toHaveProperty("hold_key");
    expect(JSON.stringify([...w.store.held.entries()])).not.toContain("kvh_");
    // Ended again: the same end, and no second settle.
    expect((await w.end(c, { seconds: 90, reason: "hangup" })).body).toEqual({ ended: true, seconds: 50, reason: "signed_out" });
    expect(holdOps(w).filter((o) => o.startsWith("settle"))).toHaveLength(1);
  });

  it("settles at 0 a call whose ticket ran out unredeemed, and a call ended by a withdrawn consent at its count", async () => {
    const w = world();
    await w.allow();
    await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} });
    w.later(VOICE.ticketMs + 1000);
    expect((await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).status).toBe(200);
    expect(w.holds.get("vh_1")?.settled).toBe(0);

    const x = world();
    await x.allow();
    const c = await x.open();
    x.later(30_000);
    await x.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds: 30 } });
    await x.call("DELETE", "/v1/me/voice/consent", { token: "ana" });
    await x.call("POST", `/v1/tafs/${RAE}/messages`, { token: c.session, credential: c.credential, body: { text: "Refund order 42", spoken: true } });
    expect(x.holds.get("vh_1")?.settled).toBe(30);
  });
});

describe("spoken words", () => {
  it("come only from a call where voice is on; with it off, a spoken send goes as before", async () => {
    const w = world();
    await w.allow();
    const r = await w.call("POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Refund order 42", spoken: true } });
    expect(r).toMatchObject({ status: 403, body: { code: "voice_call_only" } });
    expect((await w.call("POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Refund order 42" } })).status).toBe(200);
    const off = world({ on: false });
    await off.allow();
    expect((await off.call("POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Refund order 42", spoken: true } })).status).toBe(200);
  });

  it("refuses a session for a purpose tafs cloud doesn't know", async () => {
    const w = world();
    expect((await w.call("GET", "/v1/tafs", { token: "odd" })).body.code).toBe("session_scope");
  });
});

describe("the call's contract", () => {
  it("writes what every app reads: consent A, the start and its refusals by code", async () => {
    const w = world();
    const consentRead = await w.call("GET", "/v1/me/voice", { token: "ana", language: "en" });
    const noConsent = await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: { lang: "en-GB" } });
    const words = voiceConsentWords("en");
    const given = await w.call("POST", "/v1/me/voice/consent", { token: "ana", body: { version: words.version, sha256: words.sha256 } });
    const changed = await w.call("POST", "/v1/me/voice/consent", { token: "ana", body: { version: words.version, sha256: "0".repeat(64) } });
    await w.call("POST", "/v1/me/ai-consent", { token: "ana", body: { version: AI_CONSENT_VERSION } });
    const coach = await w.call("POST", `/v1/tafs/${COACH}/voice/session`, { token: "ana", body: { lang: "en-GB" } });
    const minted = await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: { lang: "en-GB" } });
    // Another person on the account starting while that one is open.
    await w.allow("ben");
    const open = await w.call("POST", `/v1/tafs/${SAM}/voice/session`, { token: "ben", body: { lang: "en-GB" } });
    const poor = world();
    await poor.allow();
    poor.mintAnswer(() => new Response(JSON.stringify({ error: "voice_credits" }), { status: 402 }));
    const noMinutes = await poor.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: { lang: "en-GB" } });
    poor.mintAnswer(() => new Response(JSON.stringify({ error: "no_plan" }), { status: 402 }));
    const noPlan = await poor.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: { lang: "en-GB" } });
    poor.mintAnswer(() => new Response(JSON.stringify({ error: "company_limit" }), { status: 402 }));
    const companyLimit = await poor.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: { lang: "en-GB" } });
    // The ticket and the call's id are random each time: fixed here, with their shape kept.
    const fixed = { ...minted.body, call: "<call id>", ticket: "<ticket: 43 base64url characters, once, within 60 s>" };
    // A call in a language the speech model doesn't list: the start says so, in that language.
    const khmer = world();
    await khmer.allow();
    const low = await khmer.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {}, language: "km" });
    contract("voice-call", "A voice call with a taf, as every app starts it: consent A read in the app's language and given (409 consent_changed when the words or version aren't the ones in force), the start (POST /v1/tafs/{id}/voice/session) and its refusals by code. The start says how long the call's first hold lasts (`max_seconds`; a call has no length of its own, and goes on while the account's included minutes and credits pay), the plan's included voice seconds left this period before it (`included_seconds_left`) and the credits a minute past them (`credits_per_minute`); 402 voice_credits when there aren't enough for a minute's call, 402 company_limit when a Company account's calls go past its credits and its monthly spend limit is reached, 402 no_plan without a plan. A refusal that has its words (no_plan, company_limit, voice_credits, voice_unavailable) also carries `line`, its sentence in the app's language (Accept-Language, its base language, else English), for the app to show as it is. Where a call in the app's language may go badly (the speech model doesn't list it), the start also carries `language_line`, a sentence in that language saying so, for the app to show as it is before the call; elsewhere there's none. The app opens the relay's socket at `url` and sends {type: hello, ticket, voice_session} first, within 5 s; contracts/voice-call-socket.json has the socket's messages.", {
      consent_read: consentRead.body,
      consent_given: given.body,
      consent_changed: { status: changed.status, code: changed.body.code },
      start: { request: { lang: "en-GB" }, status: minted.status, answer: fixed },
      start_language_line: { accept_language: "km", status: low.status, language_line: low.body.language_line },
      refused: [noConsent, coach, open, noMinutes, companyLimit, noPlan].map((r) => ({ status: r.status, code: r.body.code, ...(r.body.line ? { line: r.body.line } : {}) })),
    });
    expect(minted.status).toBe(200);
  });
});

describe("a call in a language the speech model may not handle well", () => {
  it("starts, and its start says so in the app's language, only where the data says low", async () => {
    const lineIn = async (language: string) => {
      const w = world();
      await w.allow();
      const r = await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {}, language });
      expect(r.status).toBe(200);
      return r.body.language_line as string | undefined;
    };
    expect(await lineIn("km")).toBe(VOICE_LANGUAGE_LOW_LINES.km);
    expect(await lineIn("km-KH")).toBe(VOICE_LANGUAGE_LOW_LINES.km);
    expect(await lineIn("tk")).toBe(VOICE_LANGUAGE_LOW_LINES.tk);
    for (const language of ["en", "fr", "pl", "ar", "pt-BR"]) expect(await lineIn(language)).toBeUndefined();
    // The seven the data marks low, each with its own line, and every language the apps speak has one written.
    expect(LANGUAGES.filter((l) => voiceLanguageLine(l))).toEqual(["sq", "ka", "bn", "mn", "km", "lo", "tk"]);
    for (const l of LANGUAGES) expect(VOICE_LANGUAGE_LOW_LINES[l]).toBeTruthy();
    expect(Object.keys(VOICE_LANGUAGE_LOW_LINES).sort()).toEqual([...LANGUAGES].sort());
  });
});

// The mockup's §7: an app draws Talk on a taf's chat only where a call would start. The chat read says so, from the same
// checks the call's start makes before KIFF; plan and credits stay KIFF's answer at the tap.
describe("whether a taf's chat can draw Talk", () => {
  const voiceOf = async (w: ReturnType<typeof world>, taf: string, voice = true) =>
    (await w.call("GET", `/v1/tafs/${taf}/conversation`, { token: "ana", voice })).body.voice;

  it("says available on a taf a call would start with, and why not on every other", async () => {
    const w = world();
    expect(await voiceOf(w, RAE)).toEqual({ available: true });
    expect(await voiceOf(w, COACH)).toEqual({ available: false, why: "coach" });
    w.access.sam = { use: false, oversee: true, manage: false };
    expect(await voiceOf(w, SAM)).toEqual({ available: false, why: "not_shared" });
    // An agent KIFF's call session would refuse as invalid_taf: no Talk, rather than a tap that fails.
    w.access.sam = { use: true, oversee: false, manage: true };
    w.tafs.held.set(`t_acme#${SAM}`, { ...w.tafs.held.get(`t_acme#${SAM}`)!, kiffAgent: "sam.agent" });
    w.access["sam.agent"] = { use: true, oversee: false, manage: true };
    expect(await voiceOf(w, SAM)).toEqual({ available: false, why: "no_agent" });
    expect(await voiceOf(w, RAE, false)).toEqual({ available: false, why: "off" });
    expect(await voiceOf(world({ on: false }), RAE)).toEqual({ available: false, why: "off" });
    // On for the account, but no relay to call through: a tap would fail at the start, so no Talk.
    expect(await voiceOf(world({ relayURL: "" }), RAE)).toEqual({ available: false, why: "off" });
    // A long day of calls doesn't take Talk away (row 25): only credits end a call, and KIFF says so at the tap.
    const used = world();
    await used.store.put("t_acme#voice-day#2026-12-06", 3000);
    expect(await voiceOf(used, RAE)).toEqual({ available: true });
    // A config tafs cloud can't read says off, and the chat still reads.
    const unread = world();
    unread.failing.config = true;
    const r = await unread.call("GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(r.status).toBe(200);
    expect(r.body.voice).toEqual({ available: false, why: "off" });
  });

  it("says it on one chat's read too, as on the thread", async () => {
    const w = world();
    const run = await w.agents.api.startRun("t_acme", RAE, "Hello", { requester: { kind: "member", id: "u_ana" } } as never);
    const one = await w.call("GET", `/v1/tafs/${RAE}/conversation/${(run as { session: string }).session}`, { token: "ana" });
    expect(one.status).toBe(200);
    expect(one.body.voice).toEqual({ available: true });
    w.access.rae = { use: false, oversee: true, manage: false };
    expect((await w.call("GET", `/v1/tafs/${RAE}/conversation/${(run as { session: string }).session}`, { token: "ana" })).body.voice).toEqual({ available: false, why: "not_shared" });
  });

  it("never logs what a caller typed where a taf id goes", async () => {
    const w = world();
    const lines: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => { if (typeof line === "string") lines.push(line); });
    try {
      expect((await w.call("POST", "/v1/tafs/not-a-taf-<script>/voice/session", { token: "ana", body: {} })).body.code).toBe("not_your_taf");
    } finally {
      spy.mockRestore();
    }
    const line = lines.find((l) => l.includes("voice_not_your_taf"))!;
    expect(JSON.parse(line)).toMatchObject({ event: "voice_not_your_taf", why: "no_taf", taf: "(not a taf id)" });
    expect(lines.join("\n")).not.toContain("<script>");
  });
});

// A start KIFF can't give a call to says voice_unavailable; the log says which of its answers it was (fixed codes and
// KIFF's status, never its words), so a refused tap on a phone reads back to one cause.
describe("why a call's start said voice_unavailable", () => {
  it("logs one fixed cause for each KIFF answer that gives no call, fed with KIFF's own bodies", async () => {
    const w = world();
    await w.allow();
    const logged: unknown[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      if (typeof line === "string" && line.startsWith('{"event":"voice_unavailable"')) logged.push(JSON.parse(line));
    });
    try {
      for (const [status, body] of [[201, KIFF_VOICE.created_without_hold], [400, KIFF_VOICE.invalid_taf], [500, KIFF_VOICE.could_not_hold], [500, KIFF_VOICE.could_not_persist],
        [500, KIFF_VOICE.could_not_mint], [403, KIFF_VOICE.voice_session_scope],
        // Words KIFF doesn't fix, or a near miss of one that it does: logged by status alone, never as a code.
        [500, { error: "could not reach db-7 at 10.0.3.4" }], [500, { error: "Could not mint a session" }]] as const) {
        w.mintAnswer(() => new Response(JSON.stringify(body), { status }));
        expect((await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body.code).toBe("voice_unavailable");
      }
    } finally {
      spy.mockRestore();
    }
    expect(logged).toEqual([
      { event: "voice_unavailable", why: "no_hold" },
      { event: "voice_unavailable", why: "kiff_status", status: 400, kiff_code: "invalid_taf" },
      // KIFF's 500s carry fixed words, not codes: each is logged as its step (8 Dec, the test buyer's Talk: three 500s
      // with no code, and KIFF's own log elsewhere).
      { event: "voice_unavailable", why: "kiff_status", status: 500, kiff_code: "kiff_hold" },
      { event: "voice_unavailable", why: "kiff_status", status: 500, kiff_code: "kiff_persist" },
      { event: "voice_unavailable", why: "kiff_status", status: 500, kiff_code: "kiff_mint" },
      { event: "voice_unavailable", why: "kiff_status", status: 403, kiff_code: "voice_session_scope" },
      { event: "voice_unavailable", why: "kiff_status", status: 500 },
      { event: "voice_unavailable", why: "kiff_status", status: 500 },
    ]);
    expect(JSON.stringify(logged)).not.toMatch(/could not|db-7|10\.0\.3\.4/i);
  });
});

describe("Talk by the account's kind (TAFS_VOICE_KINDS)", () => {
  it("with kinds personal, a company account and one whose kind isn't set get no Talk, and a personal one does", async () => {
    const w = world({ kinds: ["personal"] });
    await w.allow();
    for (const [token, on] of [["co", false], ["ana", false], ["solo", true]] as const) {
      expect((await w.call("GET", "/v1/me/voice", { token })).body.on, token).toBe(on);
    }
    expect((await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "co", body: {} })).body.code).toBe("voice_off");
    expect((await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} })).body.code).toBe("voice_off");
    expect(started(w)).toEqual([]);
    const c = await w.open(RAE, "solo");
    expect(await w.store.get(`t_acme#voice-call#${c.call}`)).toMatchObject({ state: "open", kind: "personal" });
  });

  it("draws Talk on a taf's chat only for a kind the setting lets in", async () => {
    const w = world({ kinds: ["personal"] });
    const chat = async (token: string) => (await w.call("GET", `/v1/tafs/${RAE}/conversation`, { token, voice: true })).body.voice;
    expect(await chat("co")).toEqual({ available: false, why: "off" });
    expect(await chat("ana")).toEqual({ available: false, why: "off" });
    expect(await chat("solo")).toEqual({ available: true });
  });

  it("checks the kind the call started with at each use: a call whose kind the setting stops letting in ends", async () => {
    const w = world({ kinds: ["personal"] });
    await w.allow();
    const c = await w.open(RAE, "solo");
    // The call's own session carries no kind: the call's record does.
    expect((await w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds: 5 } })).status).toBe(200);
    w.voiceConfig.kinds = ["company"];
    expect((await w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds: 10 } })).body.code).toBe("voice_call_ended");
  });

  it("refuses a minted call's redemption once the setting no longer lets its kind in", async () => {
    const w = world({ kinds: ["personal"] });
    await w.allow();
    const minted = await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "solo", body: {} });
    expect(minted.status).toBe(200);
    w.voiceConfig.kinds = ["company"];
    const r = await w.call("POST", "/v1/voice/redeem", { token: relayToken({}, {}, w.now()), body: { ticket: minted.body.ticket, voice_session: minted.body.voice_session } });
    expect(r.status).toBe(401);
  });

  it("refuses the redemption of a company call minted before the setting named only personal accounts", async () => {
    const w = world();
    await w.allow();
    const minted = await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "co", body: {} });
    expect(minted.status).toBe(200);
    expect(await w.store.get(`t_acme#voice-call#${minted.body.call}`)).toMatchObject({ state: "minted", kind: "company" });
    w.voiceConfig.kinds = ["personal"];
    const r = await w.call("POST", "/v1/voice/redeem", { token: relayToken({}, {}, w.now()), body: { ticket: minted.body.ticket, voice_session: minted.body.voice_session } });
    expect(r).toMatchObject({ status: 401, body: { code: "ticket_unknown" } });
    // No credential, and no hold opened for it.
    expect(r.body.credential).toBeUndefined();
    expect([...w.holds.values()].some((h) => (h as { opened?: boolean }).opened)).toBe(false);
  });

  it("is wired into the function: its config spreads voiceAccess of its own environment", () => {
    const src = readFileSync(new URL("../src/cloud/lambda.ts", import.meta.url), "utf8");
    const body = src.slice(src.indexOf("function readVoiceConfig()"), src.indexOf("const voice: VoiceDeps"));
    expect(body.split("...voiceAccess(process.env)").length - 1).toBe(1);
    expect(body).not.toMatch(/process\.env\.TAFS_VOICE(_TENANTS|_KINDS|_REVIEW)?\b(?!_)/);
    // Nothing after it sets who may call another way.
    expect(body).not.toMatch(/\b(on|tenants|kinds|review)\s*:/);
  });

  it("lets no account call when the list is set but names no kind", async () => {
    const w = world({ kinds: [] });
    await w.allow();
    expect((await w.call("GET", "/v1/me/voice", { token: "solo" })).body.on).toBe(false);
    expect((await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "solo", body: {} })).body.code).toBe("voice_off");
  });

  it("reads the setting fail-closed: blank is no limit, and a word that isn't a kind lets no account in through it", () => {
    expect(voiceKinds(undefined)).toBeUndefined();
    expect(voiceKinds(" ; ")).toBeUndefined();
    expect(voiceKinds("personal")).toEqual(["personal"]);
    expect(voiceKinds(" personal ; company ")).toEqual(["personal", "company"]);
    expect(voiceKinds("persnal")).toEqual([]);
    expect(voiceKinds("personal;Company")).toEqual(["personal"]);
  });

  it("builds the function's config from its settings: the kinds named, none for a typo, no limit unset", () => {
    expect(voiceAccess({ TAFS_VOICE: "on", TAFS_VOICE_KINDS: "personal" })).toEqual({ on: true, kinds: ["personal"] });
    expect(voiceAccess({ TAFS_VOICE: "on", TAFS_VOICE_KINDS: "persnal" })).toEqual({ on: true, kinds: [] });
    expect(voiceAccess({ TAFS_VOICE: "on" })).toEqual({ on: true });
    expect(voiceAccess({ TAFS_VOICE: "on", TAFS_VOICE_TENANTS: "t_a; t_b", TAFS_VOICE_KINDS: "company" })).toEqual({ on: true, tenants: ["t_a", "t_b"], kinds: ["company"] });
    expect(voiceAccess({})).toEqual({ on: false });
  });

  it("keeps spoken sends to a call only where calls are on for the account's kind", async () => {
    const w = world({ kinds: ["personal"] });
    await w.allow();
    const spoken = { text: "Refund order 42", spoken: true };
    expect(await w.call("POST", `/v1/tafs/${RAE}/messages`, { token: "solo", body: spoken })).toMatchObject({ status: 403, body: { code: "voice_call_only" } });
    expect((await w.call("POST", `/v1/tafs/${RAE}/messages`, { token: "co", body: spoken })).status).toBe(200);
  });

  it("ends a call that started before the setting with no kind kept, at its next use", async () => {
    const w = world();
    await w.allow();
    const c = await w.open(RAE, "ana");
    const record = (await w.store.get(`t_acme#voice-call#${c.call}`)) as Record<string, unknown>;
    expect(record.kind).toBeUndefined();
    w.voiceConfig.kinds = ["personal"];
    expect((await w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds: 5 } })).body.code).toBe("voice_call_ended");
  });

  it("changes nothing when the setting isn't there: every kind calls, as before", async () => {
    const w = world();
    await w.allow();
    for (const token of ["co", "ana", "solo"]) expect((await w.call("GET", "/v1/me/voice", { token })).body.on, token).toBe(true);
  });
});

describe("store review accounts get no Talk (TAFS_VOICE_REVIEW)", () => {
  /** What an account is offered: the chat's Talk, GET /v1/me/voice's on, and a start's answer (the call ended after). */
  const offered = async (w: ReturnType<typeof world>, token: string, headers: Record<string, string> = {}) => {
    const flag = (await w.call("GET", `/v1/tafs/${RAE}/conversation`, { token, voice: true, headers })).body.voice;
    const on = (await w.call("GET", "/v1/me/voice", { token, headers })).body.on;
    const start = await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token, body: {}, headers });
    if (start.status === 200) await w.end({ call: start.body.call, credential: "" }, { seconds: 0, reason: "hangup" }).catch(() => undefined);
    return { flag, on, start: start.status === 200 ? "ok" : { status: start.status, body: start.body } };
  };
  const refused = { flag: { available: false, why: "off" }, on: false, start: { status: 403, body: { error: "voice calls aren't on for this account", code: "voice_off", line: "Voice calls aren't on for this account." } } };

  it("refuses a marked account exactly as one whose Talk is off: nothing says it's marked", async () => {
    const off = world({ on: false });
    await off.allow();
    expect(await offered(off, "solo")).toEqual(refused);
  });

  it("refuses a marked personal account at every way in, and lets an unmarked one call", async () => {
    const marked = world({ kinds: ["personal"], review: ["t_other", "t_acme"] });
    await marked.allow();
    expect(await offered(marked, "solo")).toEqual(refused);
    expect(started(marked)).toEqual([]);
    const unmarked = world({ kinds: ["personal"] });
    await unmarked.allow();
    expect(await offered(unmarked, "solo")).toEqual({ flag: { available: true }, on: true, start: "ok" });
  });

  it("gives every marked account the same refusal, whatever its kind, its person or its app", async () => {
    const w = world({ review: ["t_acme"], minBuilds: { ios: [4400] } });
    await w.allow();
    await w.allow("ben");
    for (const token of ["co", "ana", "solo", "ben"]) {
      for (const headers of [{}, { "X-Tafs-App": "ios/4401" }, { "X-Tafs-App": "ios/4399" }, { "X-Tafs-App": "android/9999" }]) {
        expect(await offered(w, token, headers), `${token} ${JSON.stringify(headers)}`).toEqual(refused);
      }
    }
  });

  it("wins over the account list: a tenant on both gets no Talk", async () => {
    const w = world({ tenants: ["t_acme"], review: ["t_acme"] });
    await w.allow();
    expect(await offered(w, "ana")).toEqual(refused);
    // The same list without the mark lets the account in.
    w.voiceConfig.review = [REVIEW];
    expect((await offered(w, "ana")).start).toBe("ok");
  });

  it("matches a tenant exactly: a prefix, the person or another tenant marks nothing", async () => {
    for (const review of [["t_ac"], ["t_acme_2"], ["u_ana"], ["T_ACME"]]) {
      const w = world({ review });
      await w.allow();
      expect((await offered(w, "ana")).start, review[0]).toBe("ok");
    }
  });

  it("reads the mark only from the setting: nothing the account sends lifts it", async () => {
    const w = world({ review: ["t_acme"] });
    await w.allow();
    const start = await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "solo", query: "tenant=t_other&review=false",
      headers: { "X-Tafs-Review": "no", "X-Tafs-Tenant": "t_other" }, body: { review: false, tenant_id: "t_other", account_kind: "company" } });
    expect(start).toMatchObject({ status: 403, body: { code: "voice_off" } });
  });

  it("refuses a minted call's redemption once its tenant is marked", async () => {
    const w = world();
    await w.allow();
    const minted = await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {} });
    expect(minted.status).toBe(200);
    w.voiceConfig.review = [REVIEW, "t_acme"];
    const r = await w.call("POST", "/v1/voice/redeem", { token: relayToken({}, {}, w.now()), body: { ticket: minted.body.ticket, voice_session: minted.body.voice_session } });
    expect(r).toMatchObject({ status: 401, body: { code: "ticket_unknown" } });
    expect(r.body.credential).toBeUndefined();
  });

  it("ends a call already open at its next use once its tenant is marked, and takes no more spoken words from it", async () => {
    const w = world();
    await w.allow();
    const c = await w.open(RAE, "ana");
    expect((await w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds: 5 } })).status).toBe(200);
    w.voiceConfig.review = [REVIEW, "t_acme"];
    const sent = await w.call("POST", `/v1/tafs/${RAE}/messages`, { token: c.session, credential: c.credential, body: { text: "Refund order 42", spoken: true } });
    expect(sent.status).not.toBe(200);
    expect(sent.body.code).toBe("voice_call_ended");
    expect((await w.call("POST", `/v1/voice/calls/${c.call}/check`, { token: c.session, credential: c.credential, body: { seconds: 10 } })).body.code).toBe("voice_call_ended");
  });

  it("treats a marked account's spoken send from its own app as one where Talk is off: it goes as typed, never into a call", async () => {
    const w = world({ review: ["t_acme"] });
    await w.allow();
    expect((await w.call("POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Refund order 42", spoken: true } })).status).toBe(200);
    expect(w.kiffCalls.some((c) => c.url.endsWith("/v1/me/sessions/voice"))).toBe(false);
    // Unmarked, the same send is refused: spoken words come only from a call.
    w.voiceConfig.review = [REVIEW];
    expect((await w.call("POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Refund order 42", spoken: true } })).body.code).toBe("voice_call_only");
  });

  it("fails closed: with no account list, a missing review list lets no account call; with the list, nothing changes", async () => {
    for (const review of [undefined, []]) {
      const open = world({ kinds: ["personal"], review });
      await open.allow();
      expect(await offered(open, "solo"), JSON.stringify(review)).toEqual(refused);
      const listed = world({ tenants: ["t_acme"], review });
      await listed.allow();
      expect((await offered(listed, "ana")).start, JSON.stringify(review)).toBe("ok");
    }
  });

  it("reads the setting fail-closed: unset, blank or any entry that isn't a tenant id is missing, never a shorter list", () => {
    expect(voiceReview(undefined)).toBeUndefined();
    expect(voiceReview(" ; ")).toBeUndefined();
    expect(voiceReview("t_a")).toEqual(["t_a"]);
    expect(voiceReview(" t_a ; t-b_2 ")).toEqual(["t_a", "t-b_2"]);
    for (const raw of ["t_a;review@example.test", "t_a t_b", "t_a;t/b", `t_a;${"x".repeat(129)}`, "t_a;t.b"]) expect(voiceReview(raw), raw).toBeUndefined();
    expect(voiceAccess({ TAFS_VOICE: "on", TAFS_VOICE_REVIEW: "t_a;t_b", TAFS_VOICE_KINDS: "personal" })).toEqual({ on: true, review: ["t_a", "t_b"], kinds: ["personal"] });
    expect(voiceAccess({ TAFS_VOICE: "on", TAFS_VOICE_REVIEW: "t_a;a@b.test" })).toEqual({ on: true });
    // Built from the function's settings, a missing list closes Talk beyond a tenant list.
    expect(voiceOn({ ...voiceAccess({ TAFS_VOICE: "on", TAFS_VOICE_KINDS: "personal", TAFS_VOICE_REVIEW: "t_a;a@b.test" }) }, "t_acme", "personal")).toBe(false);
    expect(voiceOn({ ...voiceAccess({ TAFS_VOICE: "on", TAFS_VOICE_KINDS: "personal", TAFS_VOICE_REVIEW: "t_review" }) }, "t_acme", "personal")).toBe(true);
    expect(voiceOn({ ...voiceAccess({ TAFS_VOICE: "on", TAFS_VOICE_KINDS: "personal", TAFS_VOICE_REVIEW: "t_review" }) }, "t_review", "personal")).toBe(false);
  });

  it("is kept on a rerun of the deploy, with the other voice settings", () => {
    const sh = readFileSync(new URL("../../infra/aws.sh", import.meta.url), "utf8");
    expect(sh).toMatch(/\bTAFS_VOICE_KINDS TAFS_VOICE_REVIEW TAFS_VOICE_TURNS\b/);
  });
});

describe("a call's turns in the chat (TAFS_VOICE_TURNS)", () => {
  const T = (by: "person" | "voice", text: string, at = T0.toISOString()) => ({ by, text, at });
  const post = (w: ReturnType<typeof world>, c: { call: string; credential: string; session: string }, body: unknown, call = c.call) =>
    w.call("POST", `/v1/voice/calls/${call}/turns`, { token: c.session, credential: c.credential, body });
  const record = async (w: ReturnType<typeof world>, call: string) => (await w.store.get(`t_acme#voice-call#${call}`)) as VoiceCall;
  /** The chat as an app reads it: one built for spoken turns asks for them. */
  const chat = async (w: ReturnType<typeof world>, spoken: boolean, app = "ios/5000"): Promise<Array<{ from: string; text: string; spoken?: true; id: string; session: string }>> => {
    const r = await w.call("GET", `/v1/tafs/${RAE}/conversation`, { token: "ana", ...(spoken ? { query: "spoken_turns=1" } : {}), headers: { "X-Tafs-App": app } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.messages as Array<{ from: string; text: string; spoken?: true; id: string }>;
  };
  const written = (w: ReturnType<typeof world>) => w.agents.calls.filter((c) => c.startsWith("appendTurns"));

  it("writes nothing while the switch is off: unset or any word but on", async () => {
    for (const turns of [undefined, false]) {
      const w = world(turns === undefined ? {} : { turns });
      await w.allow();
      const c = await w.open();
      expect(await post(w, c, { turns: [T("person", "Hello!")] })).toEqual({ status: 200, body: { written: 0, off: true } });
      expect(written(w)).toEqual([]);
      expect((await record(w, c.call)).turns).toBeUndefined();
    }
    for (const word of [undefined, "", "On", "true", "1", "yes"]) expect(voiceAccess({ TAFS_VOICE: "on", TAFS_VOICE_TURNS: word }).turns, String(word)).toBeUndefined();
    expect(voiceAccess({ TAFS_VOICE_TURNS: "on" }).turns).toBe(true);
    expect(readFileSync(new URL("../../infra/aws.sh", import.meta.url), "utf8")).toContain("TAFS_VOICE_TURNS");
  });

  it("writes both sides in the person's own chat as they're said, marked spoken, with no run, and shows them only to an app that asks", async () => {
    const w = world({ turns: true, turnBuilds: { ios: [5000] } });
    await w.allow();
    const c = await w.open();
    w.later(5_000);
    const r = await post(w, c, { turns: [T("person", "Hello!", new Date(T0.getTime() + 2_000).toISOString()), T("voice", "Hi, I'm Rae. What can I do?", new Date(T0.getTime() + 3_000).toISOString())] });
    expect(r).toEqual({ status: 200, body: { written: 2 } });
    expect(written(w)).toEqual([`appendTurns ${RAE} live 2`]);
    expect(started(w)).toEqual([]);
    const kept = await record(w, c.call);
    expect(kept).toMatchObject({ turns: 2, chat: expect.stringMatching(/^sess/) });
    // The record keeps counts and the chat's id, never words.
    expect(JSON.stringify(kept)).not.toContain("Hello");
    const shown = await chat(w, true);
    expect(shown.map((m) => [m.from, m.text, m.spoken])).toEqual([["owner", "Hello!", true], ["voice", "Hi, I'm Rae. What can I do?", true]]);
    expect(await chat(w, false)).toEqual([]);
    // Later turns go to the same chat, even once the person has another chat with the taf.
    await w.agents.api.startRun("t_acme", RAE, "typed elsewhere", { requester: { kind: "member", id: "u_ana" } });
    expect((await post(w, c, { turns: [T("person", "Thanks")] })).body).toEqual({ written: 1 });
    expect(written(w).at(-1)).toBe(`appendTurns ${RAE} ${kept.chat} 1`);
  });

  it("serves the voice's own turns only to an app build that reads them, and to none while that setting is unset", async () => {
    const w = world({ turns: true, turnBuilds: { ios: [5000], android: [200] } });
    await w.allow();
    const c = await w.open();
    await post(w, c, { turns: [T("person", "Hello!"), T("voice", "Hi, I'm Rae.")] });
    const froms = async (app: string) => (await chat(w, true, app)).map((m) => m.from);
    expect(await froms("ios/5000")).toEqual(["owner", "voice"]);
    expect(await froms("android/201")).toEqual(["owner", "voice"]);
    // An older build, a platform the setting doesn't name, a header that isn't one, or none: the person's turn alone.
    for (const app of ["ios/4999", "windows/9.9.9", "ios/latest", ""]) expect(await froms(app), app).toEqual(["owner"]);
    // The iPhone's system User-Agent counts as its build, as for Talk.
    const ua = await w.call("GET", `/v1/tafs/${RAE}/conversation`, { token: "ana", query: "spoken_turns=1", headers: { "User-Agent": "Tafs/4100 CFNetwork/1568 Darwin/25.0.0" } });
    expect(ua.body.messages.map((m: { from: string }) => m.from)).toEqual(["owner"]);
    // Unset: no app reads them.
    const unset = world({ turns: true });
    await unset.allow();
    const u = await unset.open();
    await post(unset, u, { turns: [T("person", "Hello!"), T("voice", "Hi, I'm Rae.")] });
    expect((await chat(unset, true)).map((m) => m.from)).toEqual(["owner"]);
    // A config that can't be read serves none.
    w.failing.config = true;
    expect(await froms("ios/5000")).toEqual(["owner"]);
    w.failing.config = false;
    expect(voiceAccess({ TAFS_VOICE: "on", TAFS_VOICE_TURN_BUILDS: "ios:5000" }).turnBuilds).toEqual({ ios: [5000] });
    expect(voiceAccess({ TAFS_VOICE: "on" }).turnBuilds).toBeUndefined();
    expect(readFileSync(new URL("../../infra/aws.sh", import.meta.url), "utf8")).toContain("TAFS_VOICE_TURN_BUILDS");
  });

  it("takes only {by, text, at}: a post or a turn that names a chat, a taf, a person or an account is refused, and nothing is written", async () => {
    const w = world({ turns: true, turnBuilds: { ios: [5000] } });
    await w.allow();
    const c = await w.open();
    for (const body of [
      { turns: [T("person", "hi")], session: "sess-other" }, { turns: [T("person", "hi")], taf: SAM }, { turns: [T("person", "hi")], tenant: "t_other" },
      { turns: [{ ...T("person", "hi"), session: "sess-other" }] }, { turns: [{ ...T("person", "hi"), taf: SAM }] }, { turns: [{ ...T("person", "hi"), subject: "u_ben" }] },
      { turns: [T("taf" as never, "hi")] }, { turns: [{ by: "person", text: 7, at: T0.toISOString() }] }, { turns: [{ by: "person", text: "hi", at: "soon" }] },
      { turns: [] }, { turns: "hi" }, { turns: Array.from({ length: VOICE.turnsPerPost + 1 }, () => T("person", "hi")) },
    ]) {
      const r = await post(w, c, body);
      expect([r.status, r.body.code], JSON.stringify(body)).toEqual([400, "voice_turns_invalid"]);
    }
    expect(written(w)).toEqual([]);
    expect((await record(w, c.call)).turns).toBeUndefined();
  });

  it("is refused for another call, a closed call, or any session but the call's own", async () => {
    const w = world({ turns: true, turnBuilds: { ios: [5000] } });
    await w.allow();
    const c = await w.open();
    expect((await post(w, c, { turns: [T("person", "hi")] }, "vc_someone_else")).body.code).toBe("voice_call_ended");
    expect((await w.call("POST", `/v1/voice/calls/${c.call}/turns`, { token: "ana", body: { turns: [T("person", "hi")] } })).body.code).toBe("voice_call_scope");
    await w.end(c, { seconds: 5, reason: "hangup" });
    expect((await post(w, c, { turns: [T("person", "hi")] })).body.code).toBe("voice_call_ended");
    expect(written(w)).toEqual([]);
  });

  it("masks codes and secrets as a typed message's, cuts a long turn, keeps each time within the call, and leaves an empty turn out", async () => {
    const w = world({ turns: true, turnBuilds: { ios: [5000] } });
    await w.allow();
    const c = await w.open();
    w.later(10_000);
    // A secret as the shared vector writes it, said in the same turn as a code: each masker is tested on its own.
    const secret = SECRET_MASK.cases.find((k) => k.name === "a Stripe secret key")!;
    const r = await post(w, c, { turns: [T("person", `my code is 482913. ${secret.text}`, "2020-01-01T00:00:00Z"), T("person", "x".repeat(VOICE.turnChars + 50), "2099-01-01T00:00:00Z"), T("voice", "   ")] });
    expect(r.body).toEqual({ written: 2 });
    const events = [...w.agents.events.values()].flat().filter((e) => e.kind === "spoken_turn");
    expect(events).toHaveLength(2);
    expect((events[0]!.body as { text: string }).text).not.toContain("482913");
    expect((events[0]!.body as { text: string }).text).not.toContain("sk_live_");
    expect((events[0]!.body as { text: string }).text).toContain(secret.masked);
    expect((events[1]!.body as { text: string }).text).toHaveLength(VOICE.turnChars);
    const opened = Date.parse((await record(w, c.call)).opened_at!);
    expect(events.map((e) => Date.parse(e.time))).toEqual([opened, w.now().getTime()]);
  });

  it("writes at most VOICE.turnsPerCall turns in a call, counted before they're written, and logs counts only", async () => {
    const w = world({ turns: true, turnBuilds: { ios: [5000] } });
    await w.allow();
    const c = await w.open();
    const key = `t_acme#voice-call#${c.call}`;
    await w.store.put(key, { ...(await record(w, c.call)), turns: VOICE.turnsPerCall - 1 }, new Date(T0.getTime() + VOICE.recordMs));
    const logs: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => { logs.push(String(line)); });
    try {
      expect((await post(w, c, { turns: [T("person", "one"), T("person", "two secret words"), T("person", "three")] })).body).toEqual({ written: 1, dropped: 2 });
      expect((await post(w, c, { turns: [T("person", "four")] })).body).toEqual({ written: 0, dropped: 1 });
      // A write kiff/agents fails still used its turns up: the cap is never passed.
      await w.store.put(key, { ...(await record(w, c.call)), turns: VOICE.turnsPerCall - 1 }, new Date(T0.getTime() + VOICE.recordMs));
      w.agents.fail.set("appendTurns", new Error("agents down"));
      expect((await post(w, c, { turns: [T("person", "five")] })).status).toBe(502);
      expect((await record(w, c.call)).turns).toBe(VOICE.turnsPerCall);
    } finally {
      spy.mockRestore();
    }
    // The one written, and the one kiff/agents failed, to the chat the first went to.
    expect(written(w)).toEqual([`appendTurns ${RAE} live 1`, `appendTurns ${RAE} ${(await record(w, c.call)).chat} 1`]);
    const turnLogs = logs.filter((l) => l.includes("voice_turns"));
    expect(turnLogs.length).toBeGreaterThan(0);
    for (const l of turnLogs) expect(l).not.toMatch(/one|two|secret|three|four|five/);
  });

  it("never stands in for a yes: \"yes, send it\" said while a held call and its approval wait answers nothing and starts nothing", async () => {
    const w = world({ turns: true, turnBuilds: { ios: [5000] } });
    await w.allow();
    const ana = { requester: { kind: "member" as const, id: "u_ana" } };
    const run = await w.agents.api.startRun("t_acme", RAE, "Refund order 7", ana);
    const waiting = w.agents.runs.find((r) => r.id === run.id)!;
    w.agents.ask(waiting, { type: "approval", id: "ap1", grant: "g1" });
    Object.assign(waiting, { status: "PAUSED", requirements: [{ call_id: "c1", tool: "stripe_refund", input: {}, operation: "op", exception: "exc_1", expires: "2026-12-06T10:00:00Z" }] });
    const was = JSON.stringify(waiting);
    const c = await w.open();
    w.agents.calls.length = 0;
    const kiffBefore = w.kiffCalls.length;
    expect((await post(w, c, { turns: [T("person", "yes, send it"), T("person", "approve")] })).body).toEqual({ written: 2 });
    // The only thing done in kiff/agents is the write: no run, no card answered, no held call let go, no steer.
    expect(w.agents.calls).toEqual([`appendTurns ${RAE} live 2`]);
    expect(JSON.stringify(w.agents.runs.find((r) => r.id === run.id))).toBe(was);
    // And nothing at KIFF past the call's own checks: no approval, no draft, no grant.
    expect(w.kiffCalls.slice(kiffBefore).map((k) => new URL(k.url).pathname).filter((p) => !/^\/v1\/me(\/access|\/run-grants(\/.*)?)?$/.test(p))).toEqual([]);
    // Spoken words are never what the person typed before a card.
    const shown = await chat(w, true);
    expect(shown.filter((m) => m.spoken).map((m) => m.text)).toEqual(["yes, send it", "approve"]);
    const card = { at: new Date(w.now().getTime() + 60_000).toISOString(), session: shown[0]!.session };
    const typed: ThreadMessage = { id: "run9.in", at: T0.toISOString(), from: "owner", kind: "message", text: "Refund order 7", session: card.session };
    const before = typedBefore([...(shown as ThreadMessage[]), typed], card);
    expect(before).toContainEqual(typed);
    expect(before.filter((m) => m.spoken)).toEqual([]);
  });

  it("keeps spoken turns in the data export, marked spoken, and as long as messages", async () => {
    const w = world({ turns: true, turnBuilds: { ios: [5000] } });
    await w.allow();
    const c = await w.open();
    await post(w, c, { turns: [T("person", "Hello!"), T("voice", "Hi, I'm Rae.")] });
    const r = await w.call("GET", "/v1/me/chats/export", { token: "ana" });
    expect(r.status).toBe(200);
    const msgs = r.body.tafs.find((t: { id: string }) => t.id === RAE).chats.flatMap((x: { messages: unknown[] }) => x.messages);
    expect(msgs.map((m: { from: string; text: string; spoken?: true }) => [m.from, m.text, m.spoken])).toEqual([["owner", "Hello!", true], ["voice", "Hi, I'm Rae.", true]]);
    expect(r.body.readable).toContain("You (spoken on a call):\nHello!");
    expect(r.body.readable).toContain("The voice (spoken on a call):\nHi, I'm Rae.");
  });

  it("writes at most VOICE.turnsPerDay turns an account's day, across its calls, and starts again the next day", async () => {
    const w = world({ turns: true, turnBuilds: { ios: [5000] } });
    await w.allow();
    const c = await w.open();
    await w.store.put("t_acme#voice-day-turns#2026-12-06", VOICE.turnsPerDay - 1);
    expect((await post(w, c, { turns: [T("person", "one"), T("person", "two"), T("person", "three")] })).body).toEqual({ written: 1, dropped: 2 });
    expect(await w.store.get("t_acme#voice-day-turns#2026-12-06")).toBe(VOICE.turnsPerDay);
    // Another call the same day writes none.
    await w.end(c, { seconds: 10, reason: "hangup" });
    const c2 = await w.open();
    expect((await post(w, c2, { turns: [T("person", "four")] })).body).toEqual({ written: 0, dropped: 1 });
    // The next day (UTC) starts again.
    w.later(24 * 3600_000);
    await w.end(c2, { seconds: 10, reason: "hangup" });
    const c3 = await w.open();
    expect((await post(w, c3, { turns: [T("person", "five")] })).body).toEqual({ written: 1 });
  });

  it("goes with the account: Delete account erases the chats they're in at kiff/agents, and the call's record keeps no words", async () => {
    const w = world({ turns: true, turnBuilds: { ios: [5000] } });
    await w.allow();
    const c = await w.open();
    await post(w, c, { turns: [T("person", "Hello!"), T("voice", "Hi, I'm Rae.")] });
    expect(JSON.stringify(await record(w, c.call))).not.toMatch(/Hello|Rae\./);
    const r = await w.call("POST", "/v1/account/delete", { token: "ana-owner", body: {} });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(w.agents.calls).toContain("eraseTenant");
    expect(w.agents.sessions.filter((s) => (s as { tenant?: string }).tenant === "t_acme")).toEqual([]);
  });

  it("takes no turn itself while the switch is off, nor for a call that ended between its check and the count", async () => {
    const store = memoryStore(() => T0);
    const rec = { call: "vc1", tenant: "t_acme", state: "open", opened_at: T0.toISOString(), expires_at: new Date(T0.getTime() + VOICE.recordMs).toISOString() } as VoiceCall;
    await store.put("t_acme#voice-call#vc1", rec);
    const turns = [T("person", "hi")];
    expect(await takeTurns({ store, config: async () => ({ on: true }) }, rec, turns, T0)).toEqual({ take: [], dropped: 0 });
    expect(((await store.get("t_acme#voice-call#vc1")) as VoiceCall).turns).toBeUndefined();
    await store.put("t_acme#voice-call#vc1", { ...rec, state: "ended" });
    await expect(takeTurns({ store, config: async () => ({ on: true, turns: true }) }, rec, turns, T0)).rejects.toMatchObject({ code: "voice_call_ended" });
    expect(((await store.get("t_acme#voice-call#vc1")) as VoiceCall).turns).toBeUndefined();
  });

  it("checks a turns post in spokenTurns alone, with no record of anything but the call's times", () => {
    const rec = { opened_at: T0.toISOString(), minted_at: T0.toISOString() } as VoiceCall;
    expect(spokenTurns({ turns: [T("voice", "OK")] }, rec, T0, (s) => s)).toEqual([T("voice", "OK")]);
    expect(() => spokenTurns({ turns: [T("person", "hi")], chat: "x" }, rec, T0, (s) => s)).toThrow(/only turns/);
  });

  it("writes the turn's shape the apps build from", async () => {
    const w = world({ turns: true, turnBuilds: { ios: [5000] } });
    await w.allow();
    const c = await w.open();
    const r = await post(w, c, { turns: [T("person", "Hello!"), T("voice", "Hi, I'm Rae.")] });
    const shown = (await chat(w, true)).map(({ id: _id, ...m }) => m);
    contract("voice-call-turns", "A voice call's turns in the taf's chat (TAFS_VOICE_TURNS; off, nothing is written). The relay posts POST /v1/voice/calls/{call}/turns with the call's session and credential (as its check), {turns: [{by: person | voice, text, at}]}: at most 10 turns a post, each cut at 2,000 characters and masked as a typed message, its time kept within the call; anything else in the post or a turn is 400 voice_turns_invalid, so no field names a chat, a taf or a person: they all come from the call's record. The answer says how many were written, and `dropped` past the call's 300 turns. A turn starts no run and answers no card. The chat read (GET /v1/tafs/{id}/conversation, and /{session}) carries them only with ?spoken_turns=1: each a message with `spoken: true`, `from: owner` for the person's words and `from: voice` for the voice's own, which is never the taf's answer, served only to an app whose `X-Tafs-App: <platform>/<build>` is at or past that platform's build in TAFS_VOICE_TURN_BUILDS (none while it's unset). Without the query, the chat is as before; an app must leave out any `from` it doesn't know, never fail the read. The data export keeps them, marked spoken.", { post: r.body, messages: shown });
  });
});

describe("Talk from a minimum app build (TAFS_VOICE_MIN_BUILDS)", () => {
  const MIN = { ios: [4400], windows: [1, 2, 14] };
  const app = (h: Record<string, string>) => ({ headers: h });
  /** What an app with these headers is offered: the chat's Talk, GET /v1/me/voice's on, and a start's answer. */
  const offered = async (w: ReturnType<typeof world>, headers: Record<string, string>) => {
    const flag = (await w.call("GET", `/v1/tafs/${RAE}/conversation`, { token: "ana", headers })).body.voice;
    const on = (await w.call("GET", "/v1/me/voice", { token: "ana", headers })).body.on;
    const start = await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {}, headers });
    if (start.status === 200) await w.end({ call: start.body.call, credential: "" }, { seconds: 0, reason: "hangup" }).catch(() => undefined);
    return { flag: flag.available, on, start: start.status === 200 ? "ok" : start.body.code };
  };

  it("changes nothing while unset: an app that says no build is offered Talk as before", async () => {
    const w = world();
    await w.allow();
    expect(await offered(w, {})).toEqual({ flag: true, on: true, start: "ok" });
  });

  it("offers Talk only from each named platform's build, and to no app that says none, an unnamed platform or a header that isn't one", async () => {
    for (const [headers, ok] of [
      [{}, false],
      [{ "User-Agent": "Tafs/4399 CFNetwork/1568 Darwin/25.0.0" }, false],
      [{ "User-Agent": "Tafs/4400 CFNetwork/1568 Darwin/25.0.0" }, true],
      [{ "X-Tafs-App": "ios/4401" }, true],
      [{ "X-Tafs-App": "windows/1.2.9" }, false],
      [{ "X-Tafs-App": "windows/1.2.14" }, true],
      [{ "X-Tafs-App": "windows/1.10.0" }, true],
      [{ "X-Tafs-App": "linux/9.9.9" }, false],
      [{ "X-Tafs-App": "android/999" }, false],
      // The header decides when it's sent: one that isn't a build names no app, whatever the User-Agent says.
      [{ "X-Tafs-App": "ios/latest", "User-Agent": "Tafs/4500 CFNetwork/1568 Darwin/25.0.0" }, false],
      [{ "X-Tafs-App": "ios/4399", "User-Agent": "Tafs/4500 CFNetwork/1568 Darwin/25.0.0" }, false],
      [{ "User-Agent": "tafs-android" }, false],
    ] as const) {
      const w = world({ minBuilds: MIN });
      await w.allow();
      const got = await offered(w, headers);
      expect(got, JSON.stringify(headers)).toEqual(ok ? { flag: true, on: true, start: "ok" } : { flag: false, on: false, start: "voice_app_update" });
    }
  });

  it("reads the Mac App Store's app as its own platform, never the iPhone's or the native Mac's floor", async () => {
    expect(appBuildOf("maccatalyst/26", "")).toEqual({ platform: "maccatalyst", build: [26] });
    for (const [min, ok] of [
      [{ ios: [4400], macos: [16] }, false],
      [{ ios: [20], macos: [20] }, false],
      [{ maccatalyst: [26] }, true],
      [{ maccatalyst: [27] }, false],
    ] as const) {
      const w = world({ minBuilds: min as Record<string, number[]> });
      await w.allow();
      expect((await offered(w, { "X-Tafs-App": "maccatalyst/26" })).on, JSON.stringify(min)).toBe(ok);
    }
    expect(voiceMinBuilds("maccatalyst:26;ios:4400")).toEqual({ maccatalyst: [26], ios: [4400] });
  });

  it("never stops a call the relay holds: the relay's redemption and checks carry no app, and go on", async () => {
    const w = world({ minBuilds: MIN });
    await w.allow();
    const minted = await w.call("POST", `/v1/tafs/${RAE}/voice/session`, { token: "ana", body: {}, headers: { "X-Tafs-App": "ios/4400" } });
    expect(minted.status).toBe(200);
    const redeemed = await w.call("POST", "/v1/voice/redeem", { token: relayToken({}, {}, w.now()), body: { ticket: minted.body.ticket, voice_session: minted.body.voice_session } });
    expect(redeemed.status).toBe(200);
    const check = await w.call("POST", `/v1/voice/calls/${minted.body.call}/check`, { token: minted.body.voice_session, credential: redeemed.body.credential, body: { seconds: 5 } });
    expect(check.status).toBe(200);
  });

  it("reads the setting fail-closed, compares builds part by part, and the deploy keeps it", () => {
    expect(voiceMinBuilds(undefined)).toBeUndefined();
    expect(voiceMinBuilds(" ; ")).toBeUndefined();
    expect(voiceMinBuilds("ios:4400; windows:1.2.14")).toEqual(MIN);
    // A typo names nothing: that platform, and with only typos every app, gets no Talk.
    expect(voiceMinBuilds("ios:44OO;iphone:1;windows:1.2.14")).toEqual({ windows: [1, 2, 14] });
    expect(voiceMinBuilds("ios=4400")).toEqual({});
    expect(appBuildOK({ minBuilds: {} }, { platform: "ios", build: [9999] })).toBe(false);
    expect(appBuildOK({}, undefined)).toBe(true);
    expect(compareBuilds([1, 2, 10], [1, 2, 9])).toBe(1);
    expect(compareBuilds([1, 2], [1, 2, 0])).toBe(0);
    expect(compareBuilds([1, 2, 0, 1], [1, 2])).toBe(1);
    expect(compareBuilds([4399], [4400])).toBe(-1);
    expect(appBuildOf("macos/2.0.1", "")).toEqual({ platform: "macos", build: [2, 0, 1] });
    expect(appBuildOf("", "Tafs/4400 CFNetwork/1568 Darwin/25.0.0")).toEqual({ platform: "ios", build: [4400] });
    for (const bad of ["ios/", "ios/1.2.3.4.5", "ios/-1", "IOS/4400", "ios/4400 extra", "watch/12", "ios/1e3"]) expect(appBuildOf(bad, "Tafs/4500 CFNetwork/1"), bad).toBeUndefined();
    expect(voiceAccess({ TAFS_VOICE: "on", TAFS_VOICE_MIN_BUILDS: "ios:4400" }).minBuilds).toEqual({ ios: [4400] });
    expect(voiceAccess({ TAFS_VOICE: "on" }).minBuilds).toBeUndefined();
    expect(readFileSync(new URL("../../infra/aws.sh", import.meta.url), "utf8")).toContain("TAFS_VOICE_MIN_BUILDS");
  });
});
