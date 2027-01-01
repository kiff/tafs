import { describe, expect, it } from "vitest";
import { handle, handleStream, type HTTPEvent, type Taf } from "../src/cloud/handler.js";
import { accountPicturesYes, AI_CONSENT_VERSION, aiConsentKey, aiConsentOf, aiConsentView, consentGoneKey, consentingPeople, markGone, markUpgradeSeen, upgradeSeenKey, recordFirstYes, recordPicturesYes } from "../src/cloud/consent.js";
import { wordsIn } from "../src/cloud/words/index.js";
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

// The AI-data consent (docs/accounts.md, "Your data and the AI"): nothing a person writes reaches the model before
// they allow it, each person for themselves, and they can withdraw it.
const ME = { tenant_id: "t_acme", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage"] };
const BO = { ...ME, subject: "u_bo" };
const NOW = new Date("2026-11-13T09:00:00Z");
const RAE = "taf-aaaa0000000000000000";

function kiff(byToken: Record<string, object>) {
  return (async (url: string, init?: RequestInit) => {
    const token = String((init?.headers as Record<string, string>).authorization).replace("Bearer ", "");
    const me = byToken[token];
    if (me && String(url).endsWith("/v1/me/access")) return new Response(JSON.stringify({ agents: { rae: { use: true, oversee: false, manage: true } } }), { status: 200 });
    return me ? new Response(JSON.stringify(me), { status: 200 }) : new Response("{}", { status: 401 });
  }) as typeof fetch;
}

function world() {
  const agents = fakeAgents(() => NOW);
  const tafs = memoryTafs();
  const taf: Taf = { id: RAE, name: "Rae", job: "refunds", kiffAgent: "rae", nameClaim: "c", created: "2026-11-01T09:00:00Z" };
  tafs.held.set(`t_acme#${RAE}`, taf);
  void agents.api.putAgent("t_acme", RAE, {} as never);
  void agents.api.createSchedule("t_acme", { id: RAE, agent: RAE, cron: "*/30 * * * *", input: "Work the refund queue.", enabled: true });
  agents.calls.length = 0;
  return { agents, tafs, coach: memoryCoach(() => NOW) };
}
type World = ReturnType<typeof world>;

function deps(w: World, aiConsent = true) {
  return {
    agents: w.agents.api, aiConsent, keys: memoryKeys(), accounts: memoryAccounts(), tafs: w.tafs,
    names: memoryNames(), slots: memorySlots(), claims: memoryClaims(), removals: memoryRemovals(), archived: memoryArchived(), coach: w.coach,
    push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async () => "sent" as const },
    forward: async () => undefined,
    fetch: kiff({ ana: ME, bo: BO }),
    now: () => NOW,
  };
}

function event(method: string, path: string, opts: { token?: string; body?: unknown; language?: string } = {}): HTTPEvent {
  return {
    rawPath: path,
    requestContext: { http: { method } },
    headers: { ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}), ...(opts.language ? { "Accept-Language": opts.language } : {}) },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  };
}

async function call(w: World, method: string, path: string, opts: { token?: string; body?: unknown; language?: string; aiConsent?: boolean } = {}) {
  const r = await handle(event(method, path, opts), deps(w, opts.aiConsent ?? true));
  return { status: r.statusCode, body: JSON.parse(r.body) };
}

const started = (w: World) => w.agents.calls.filter((c) => /^(startRun|streamRun|trigger|trialMessage|startTrial)/.test(c));

describe("the AI-data consent", () => {
  it("refuses a message before consent, with the screen's words, and sends nothing to the model", async () => {
    const w = world();
    const r = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Refund order 42" } });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe("ai_consent_required");
    expect(r.body.error).toBe("Allow AI use first: Coach and your tafs need it to answer.");
    expect(r.body.consent).toMatchObject({ given: false, version: AI_CONSENT_VERSION });
    expect(r.body.consent.words.lines[0]).toBe("tafs uses Anthropic's Claude AI for Coach and your tafs.");
    expect(r.body.consent.words.allow).toBe("Allow");
    expect(started(w)).toEqual([]);
  });

  it("lets the message through once allowed, and refuses it again once withdrawn", async () => {
    const w = world();
    const given = await call(w, "POST", "/v1/me/ai-consent", { token: "ana", body: { version: AI_CONSENT_VERSION } });
    expect(given.status).toBe(200);
    expect(given.body.consent).toMatchObject({ given: true, at: NOW.toISOString(), version: AI_CONSENT_VERSION });
    expect((await call(w, "GET", "/v1/me/ai-consent", { token: "ana" })).body.consent.given).toBe(true);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Refund order 42" } })).status).toBe(200);
    expect(started(w)).toHaveLength(1);
    const withdrawn = await call(w, "DELETE", "/v1/me/ai-consent", { token: "ana" });
    expect(withdrawn.body.consent.given).toBe(false);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "And 43" } })).status).toBe(403);
    expect(started(w)).toHaveLength(1);
  });

  it("keeps the record when withdrawn, and each earlier window when allowed again: who allowed what, and from when to when", async () => {
    const w = world();
    let now = NOW;
    const at = (d: Date) => { now = d; };
    const calls = async (method: string) => handle(event(method, "/v1/me/ai-consent", { token: "ana", body: method === "POST" ? { version: AI_CONSENT_VERSION } : undefined }), { ...deps(w), now: () => now });
    await calls("POST");
    at(new Date("2026-11-14T09:00:00Z"));
    await calls("DELETE");
    expect(await w.coach.get(aiConsentKey("t_acme", "u_ana"))).toMatchObject({ at: NOW.toISOString(), version: AI_CONSENT_VERSION, withdrawn_at: "2026-11-14T09:00:00.000Z" });
    expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Refund order 42" } })).status).toBe(403);
    at(new Date("2026-11-15T09:00:00Z"));
    await calls("POST");
    expect(await w.coach.get(aiConsentKey("t_acme", "u_ana"))).toEqual({
      at: "2026-11-15T09:00:00.000Z", version: AI_CONSENT_VERSION,
      earlier: [{ at: NOW.toISOString(), version: AI_CONSENT_VERSION, withdrawn_at: "2026-11-14T09:00:00.000Z" }],
    });
    expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Refund order 42" } })).status).toBe(200);
  });

  it("is each person's own: Ana's yes doesn't let Bo's words through", async () => {
    const w = world();
    await call(w, "POST", "/v1/me/ai-consent", { token: "ana", body: { version: AI_CONSENT_VERSION } });
    const bo = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "bo", body: { text: "Refund order 7" } });
    expect(bo.status).toBe(403);
    expect(bo.body.code).toBe("ai_consent_required");
    expect(await w.coach.get(aiConsentKey("t_acme", "u_bo"))).toBeUndefined();
  });

  it("refuses an old screen's yes, and asks again when the version changes", async () => {
    const w = world();
    const stale = await call(w, "POST", "/v1/me/ai-consent", { token: "ana", body: { version: "0" } });
    expect(stale.status).toBe(409);
    expect(stale.body.consent.given).toBe(false);
    // A yes kept for an older version is no yes for this one.
    await w.coach.put(aiConsentKey("t_acme", "u_ana"), { at: NOW.toISOString(), version: "0" }, new Date(NOW.getTime() + 3600_000));
    expect((await call(w, "GET", "/v1/me/ai-consent", { token: "ana" })).body.consent.given).toBe(false);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Refund order 42" } })).status).toBe(403);
  });

  it("gates Run now, a trial's message and the streamed message too", async () => {
    const w = world();
    expect((await call(w, "POST", `/v1/tafs/${RAE}/run`, { token: "ana" })).body.code).toBe("ai_consent_required");
    expect((await call(w, "POST", `/v1/tafs/${RAE}/trial/messages`, { token: "ana", body: { text: "Try it" } })).body.code).toBe("ai_consent_required");
    const r = await handleStream(event("POST", `/v1/tafs/${RAE}/messages/stream`, { token: "ana", body: { text: "Refund order 42" } }), deps(w));
    let raw = "";
    for await (const chunk of r.body) raw += chunk;
    expect(r.statusCode).toBe(403);
    expect(JSON.parse(raw).code).toBe("ai_consent_required");
    expect(started(w)).toEqual([]);
  });

  // A line that answers a taf's question goes on messages, where it's checked and sent to the run that asked: the stream
  // refuses it by name, starting nothing, so an app that sends it there learns so and never has it taken as a plain message.
  it("refuses a streamed line that answers a taf's question, starting nothing", async () => {
    const w = world();
    const r = await handleStream(event("POST", `/v1/tafs/${RAE}/messages/stream`, { token: "ana", body: { text: "She's staying.", answers: { run: "run_q", card: "stay" } } }), deps(w, false));
    let raw = "";
    for await (const chunk of r.body) raw += chunk;
    expect(r.statusCode).toBe(400);
    expect(JSON.parse(raw).code).toBe("answers_not_streamed");
    expect(started(w)).toEqual([]);
  });

  it("speaks the person's language", async () => {
    const w = world();
    const r = await call(w, "GET", "/v1/me/ai-consent", { token: "ana", language: "fr" });
    expect(r.body.consent.words.title).toBe("Vos données et l'IA");
    expect(r.body.consent.words.allow).toBe("Autoriser");
    const refused = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Rembourse la commande 42" }, language: "pl" });
    expect(refused.body.error).toBe("Najpierw zezwól na użycie AI: Coach i Twoje tafy potrzebują go, by odpowiadać.");
  });

  it("is required only where it's set: production always sets it (lambda.ts)", async () => {
    const w = world();
    expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Refund order 42" }, aiConsent: false })).status).toBe(200);
    const { readFileSync } = await import("node:fs");
    expect(readFileSync(new URL("../src/cloud/lambda.ts", import.meta.url), "utf8")).toMatch(/aiConsent: true/);
  });
});

// The consent names the company that runs the model now, read from kiff/agents itself (GET /ai/source), under the
// line that says who may run it. Never a guess: unread, or with a fallback that could send a run to either, no line.
describe("the consent's \"Right now\" line", () => {
  const lines = async (w: World, language?: string) =>
    (await call(w, "GET", "/v1/me/ai-consent", { token: "ana", ...(language ? { language } : {}) })).body.consent.words.lines as string[];
  const withSource = (w: World, read: () => Promise<{ source: string; fallback?: string; geo?: string }>) => {
    let reads = 0;
    (w.agents.api as { aiSource?: unknown }).aiSource = async () => { reads++; return read(); };
    return () => reads;
  };

  it("names Amazon Web Services in the EU while kiff/agents runs on Bedrock, under the second line", async () => {
    const w = world();
    const base = await lines(w);
    withSource(w, async () => ({ source: "bedrock", geo: "eu" }));
    const got = await lines(w);
    expect(got).toHaveLength(base.length + 1);
    expect(got[1]).toBe(base[1]);
    expect(got[2]).toBe("Right now: Amazon Web Services, in the EU.");
    expect(got.slice(3)).toEqual(base.slice(2));
  });

  it("names Anthropic itself on the Claude API, in the person's language", async () => {
    const w = world();
    withSource(w, async () => ({ source: "anthropic" }));
    expect((await lines(w))[2]).toBe("Right now: Anthropic itself, in the United States and other countries.");
    const w2 = world();
    withSource(w2, async () => ({ source: "bedrock", geo: "eu" }));
    expect((await lines(w2, "de"))[2]).toBe("Derzeit: Amazon Web Services, in der EU.");
  });

  it("shows no line when it can't be read, when a run may go to either of two, or for a source it has no words for", async () => {
    for (const read of [
      async () => { throw new Error("503 this server doesn't say where its turns run"); },
      async () => ({ source: "anthropic", fallback: "bedrock" }),
      async () => ({ source: "bedrock" }),
      async () => ({ source: "vertex", geo: "eu" }),
    ]) {
      const w = world();
      const base = await lines(w);
      withSource(w, read);
      expect(await lines(w)).toEqual(base);
    }
  });

  it("is on the refusal's screen too, and read once for a while, not for each screen", async () => {
    const w = world();
    const reads = withSource(w, async () => ({ source: "bedrock", geo: "eu" }));
    const r = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Refund order 42" } });
    expect(r.status).toBe(403);
    expect(r.body.consent.words.lines[2]).toBe("Right now: Amazon Web Services, in the EU.");
    await lines(w);
    await lines(w);
    expect(reads()).toBe(1);
  });
});

describe("the account's picture yes (consent version 3)", () => {
  it("is one manager's yes at 3, kept while it counts, then the next yes at 3 recorded", async () => {
    const coach = memoryCoach(() => NOW);
    const until = new Date(NOW.getTime() + 864e5);
    const give = (subject: string, version: string, withdrawn = false) => coach.put(aiConsentKey("t_acme", subject),
      { at: NOW.toISOString(), version, ...(withdrawn ? { withdrawn_at: NOW.toISOString() } : {}) }, until);
    // A yes at 2 lets tafs run, but allows no pictures: nothing is kept.
    await give("u_ana", "2");
    await recordPicturesYes(coach, "t_acme", "u_ana", NOW);
    expect(await accountPicturesYes(coach, "t_acme")).toBeUndefined();
    await give("u_ana", "3");
    await recordPicturesYes(coach, "t_acme", "u_ana", NOW);
    expect(await accountPicturesYes(coach, "t_acme")).toEqual({ subject: "u_ana" });
    // A second manager's yes at 3 changes nothing while Ana's counts.
    await give("u_bo", "3");
    await recordPicturesYes(coach, "t_acme", "u_bo", NOW);
    expect(await accountPicturesYes(coach, "t_acme")).toEqual({ subject: "u_ana" });
    // Ana withdraws: no picture yes, though Bo's yes allows pictures, until a yes at 3 is recorded again.
    await give("u_ana", "3", true);
    expect(await accountPicturesYes(coach, "t_acme")).toBeUndefined();
    await recordPicturesYes(coach, "t_acme", "u_bo", NOW);
    expect(await accountPicturesYes(coach, "t_acme")).toEqual({ subject: "u_bo" });
    // Bo leaves the account: none again.
    await coach.put(consentGoneKey("t_acme", "u_bo"), { at: NOW.toISOString() }, until);
    expect(await accountPicturesYes(coach, "t_acme")).toBeUndefined();
    // A store that can't be read reads as none, and no store is none.
    const down = { ...coach, get: async () => { throw new Error("store down"); } };
    expect(await accountPicturesYes(down, "t_acme")).toBeUndefined();
    expect(await accountPicturesYes(undefined, "t_acme")).toBeUndefined();
  });

  // The picture yes's holder may consent for no taf: Ana's first yes is what Rae's runs take, Bo's yes at 3 is the
  // account's picture yes. The consenters check reads KIFF's people for everyone consentingPeople names, so Bo is among
  // them, marked gone when Bo leaves, and the mark cleared when Bo is back.
  it("stops counting once its holder leaves the account, by the consenters check", async () => {
    const coach = memoryCoach(() => NOW);
    const until = new Date(NOW.getTime() + 864e5);
    await coach.put(aiConsentKey("t_acme", "u_ana"), { at: NOW.toISOString(), version: "2" }, until);
    await recordFirstYes(coach, "t_acme", "u_ana", NOW);
    await coach.put(aiConsentKey("t_acme", "u_bo"), { at: NOW.toISOString(), version: "3" }, until);
    await recordPicturesYes(coach, "t_acme", "u_bo", NOW);
    expect(await accountPicturesYes(coach, "t_acme")).toEqual({ subject: "u_bo" });
    const people = await consentingPeople(coach, "t_acme", [RAE]);
    expect(people.sort()).toEqual(["u_ana", "u_bo"]);
    expect(await markGone(coach, "t_acme", people, new Set(["u_ana"]), NOW)).toBe(true);
    expect(await accountPicturesYes(coach, "t_acme")).toBeUndefined();
    // Bo is back on the account: still named, so the mark clears and the picture yes counts again.
    expect(await consentingPeople(coach, "t_acme", [RAE])).toContain("u_bo");
    expect(await markGone(coach, "t_acme", await consentingPeople(coach, "t_acme", [RAE]), new Set(["u_ana", "u_bo"]), NOW)).toBe(true);
    expect(await accountPicturesYes(coach, "t_acme")).toEqual({ subject: "u_bo" });
  });

  it("names its holder to the consenters check on an account with no taf yet", async () => {
    const coach = memoryCoach(() => NOW);
    await coach.put(aiConsentKey("t_acme", "u_bo"), { at: NOW.toISOString(), version: "3" }, new Date(NOW.getTime() + 864e5));
    await recordPicturesYes(coach, "t_acme", "u_bo", NOW);
    expect(await consentingPeople(coach, "t_acme", [])).toEqual(["u_bo"]);
  });
});

// Which stored yeses still count is the line a new version edits: a yes at an earlier version still given keeps every taf
// working and is shown what's new once, and a yes at any other version is asked again, never read as given.
describe("a stored yes, by its version", () => {
  const until = new Date(NOW.getTime() + 864e5);
  const stored = async (version: string) => {
    const coach = memoryCoach(() => NOW);
    await coach.put(aiConsentKey("t_acme", "u_ana"), { at: NOW.toISOString(), version }, until);
    return aiConsentOf(coach, "t_acme", "u_ana");
  };

  it("still counts at 2, 3, 4 and the current version", async () => {
    for (const version of ["2", "3", "4", AI_CONSENT_VERSION]) {
      expect(await stored(version), version).toEqual({ at: NOW.toISOString(), version });
    }
  });

  // A yes at 4 is let through and shown only what 5 says more clearly, with Allow and Not now: until the person
  // answers, every taf keeps working on it.
  it("lets a yes at 4 through, shown version 5's what's new", async () => {
    const w = wordsIn("en");
    const view = aiConsentView(await stored("4"), "en");
    expect(view).toMatchObject({ given: true, given_version: "4", version: AI_CONSENT_VERSION });
    expect(view.upgrade).toEqual({ whats_new: w.ai_consent_whats_new_v4, lines: w.ai_consent_lines });
  });

  it("is asked again at a version outside the kept ones, never read as given", async () => {
    for (const version of ["1", "9", ""]) {
      const consent = await stored(version);
      expect(consent, version).toBeUndefined();
      expect(aiConsentView(consent, "en").given, version).toBe(false);
    }
  });
});

// Not now on what's new is the person's, kept on their record like the welcome's Let's go, so no app keeps it on a device
// and another device doesn't ask again: once kept for the current version, `upgrade` isn't served, and the yes at the
// earlier version still counts. Allow at the current version stays the only way to move the yes itself.
describe("Not now on what's new (POST /v1/me/ai-consent/upgrade-seen)", () => {
  const until = new Date(NOW.getTime() + 864e5);
  const SEEN = "/v1/me/ai-consent/upgrade-seen";

  it("keeps Not now for the current version, and stops serving what's new; the earlier yes still counts", async () => {
    const w = world();
    await w.coach.put(aiConsentKey("t_acme", "u_ana"), { at: NOW.toISOString(), version: "4" }, until);
    expect((await call(w, "GET", "/v1/me/ai-consent", { token: "ana" })).body.consent.upgrade).toBeDefined();
    const r = await call(w, "POST", SEEN, { token: "ana", body: { version: AI_CONSENT_VERSION } });
    expect(r.status).toBe(200);
    expect(r.body.consent).toMatchObject({ given: true, given_version: "4", version: AI_CONSENT_VERSION });
    expect(r.body.consent.upgrade).toBeUndefined();
    // Read again, from any device: not shown again, and the yes at 4 still lets the tafs work.
    const again = (await call(w, "GET", "/v1/me/ai-consent", { token: "ana" })).body.consent;
    expect(again.upgrade).toBeUndefined();
    expect(await aiConsentOf(w.coach, "t_acme", "u_ana")).toMatchObject({ version: "4" });
    // Another person on the account is still shown theirs.
    await w.coach.put(aiConsentKey("t_acme", "u_bo"), { at: NOW.toISOString(), version: "4" }, until);
    expect((await call(w, "GET", "/v1/me/ai-consent", { token: "bo" })).body.consent.upgrade).toBeDefined();
  });

  it("is refused for an earlier version's screen, and keeps nothing where there's nothing new to show", async () => {
    const w = world();
    await w.coach.put(aiConsentKey("t_acme", "u_ana"), { at: NOW.toISOString(), version: "4" }, until);
    // An old screen's Not now: its words changed, so it's read again, and what's new is still served.
    const stale = await call(w, "POST", SEEN, { token: "ana", body: { version: "4" } });
    expect(stale.status).toBe(409);
    expect((await call(w, "GET", "/v1/me/ai-consent", { token: "ana" })).body.consent.upgrade).toBeDefined();
    // With no yes, or a yes at the current version, there's nothing new: nothing is kept, and the view is as before.
    const none = world();
    expect((await call(none, "POST", SEEN, { token: "ana", body: { version: AI_CONSENT_VERSION } })).body.consent).toMatchObject({ given: false });
    expect(await none.coach.get(aiConsentKey("t_acme", "u_ana"))).toBeUndefined();
    const current = world();
    await current.coach.put(aiConsentKey("t_acme", "u_ana"), { at: NOW.toISOString(), version: AI_CONSENT_VERSION }, until);
    await call(current, "POST", SEEN, { token: "ana", body: { version: AI_CONSENT_VERSION } });
    expect(await current.coach.get(upgradeSeenKey("t_acme", "u_ana"))).toBeUndefined();
    // A later Allow moves the yes to the current version, and what's new is answered for good.
    await call(w, "POST", SEEN, { token: "ana", body: { version: AI_CONSENT_VERSION } });
    await call(w, "POST", "/v1/me/ai-consent", { token: "ana", body: { version: AI_CONSENT_VERSION } });
    expect((await call(w, "GET", "/v1/me/ai-consent", { token: "ana" })).body.consent).toMatchObject({ given: true, version: AI_CONSENT_VERSION });
    // A withdrawal and a yes at 4 again (an old store's): Not now kept for 5 isn't lost to it, nor carried to a new version.
    expect(aiConsentView({ at: NOW.toISOString(), version: "4", upgrade_seen: "6" } as never, "en").upgrade).toBeDefined();
  });

  // Not now never writes the consent record: a Not now racing a withdrawal (or an Allow) can't put back the copy it read,
  // so a withdrawn yes stays withdrawn and a new yes stays new. It's kept on its own key, with its own expiry.
  it("never writes the consent record, so it can't undo a withdrawal or an Allow it raced", async () => {
    const w = world();
    await w.coach.put(aiConsentKey("t_acme", "u_ana"), { at: NOW.toISOString(), version: "4" }, until);
    const written: string[] = [];
    const put = w.coach.put.bind(w.coach);
    w.coach.put = (async (key: string, ...rest: unknown[]) => { written.push(key); return (put as (...a: unknown[]) => unknown)(key, ...rest); }) as typeof w.coach.put;
    // The race: the withdrawal lands between Not now's read and its write.
    const get = w.coach.get.bind(w.coach);
    let once = true;
    w.coach.get = (async (key: string) => {
      const v = await get(key);
      if (once && key === upgradeSeenKey("t_acme", "u_ana")) { once = false; await call(w, "DELETE", "/v1/me/ai-consent", { token: "ana" }); }
      return v;
    }) as typeof w.coach.get;
    expect(await markUpgradeSeen(w.coach, "t_acme", "u_ana", AI_CONSENT_VERSION, NOW)).toBe("kept");
    expect(written.filter((k) => k === aiConsentKey("t_acme", "u_ana"))).toHaveLength(1);
    expect(written).toContain(upgradeSeenKey("t_acme", "u_ana"));
    // The one write to the record was the withdrawal's: it stands.
    expect(await aiConsentOf(w.coach, "t_acme", "u_ana")).toBeUndefined();
    expect((await get(aiConsentKey("t_acme", "u_ana")) as { withdrawn_at?: string }).withdrawn_at).toBeDefined();
  });
});
