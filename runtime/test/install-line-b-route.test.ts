import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type CoachCall } from "../src/cloud/coach.js";
import { type Deps, grantedTool, handle, type HTTPEvent, type Taf } from "../src/cloud/handler.js";
import { keepGrant, stepsOf } from "../src/cloud/grant.js";
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";
import { wordsIn } from "../src/cloud/words/index.js";

// Install line B through Coach's version_install and the owner's Go back (handler.ts installUnattended, the go-back route):
// installed without the owner only when every read passes, under the Cards in force, then told with a Go back, once.

const T = "t_acme";
const ANA = "u_ana";
const NOW = new Date("2026-12-05T09:00:00Z");
const COACH = "taf-cccc0000000000000000";
const JOB = "taf-aaaa0000000000000000";
const SIGNED = { "kiff-device-signature": "t=2026-12-05T09:00:00Z,v1=sig" };
const CARDS = [{ id: "m_read", revision: 3, on_exceed: "owner", grants: [{ action: "gmail_read_ab12" }], aggregates: [{ quantity: "count", limit: 20, window: "day" }], limits: [] }];
const TOOLS = [{ name: "gmail_read_ab12", read_only: true, vendor_tool: "get_message" }];
const CLEAN = { started: "2026-12-05T08:00:00Z", ended: "2026-12-05T08:10:00Z", why: "idle" as const, calls: 4, held: 0, refused: 0 };

async function world() {
  let clock = NOW;
  const agents = fakeAgents(() => clock);
  const tafs = memoryTafs();
  const taf = (id: string, name: string, job = "a job"): Taf => ({ id, name, job, kiffAgent: `${name.toLowerCase()}-acme`, nameClaim: name, created: "2026-11-01T09:00:00Z" });
  tafs.held.set(`${T}#${COACH}`, taf(COACH, "Coach", "setup"));
  tafs.held.set(`${T}#${JOB}`, taf(JOB, "Refunds"));
  await agents.api.putAgent(T, COACH, {} as never);
  const v1 = { name: "refunds", instructions: "Read the refund mails." };
  const v2 = { name: "refunds", instructions: "Read the refund mails, newest first." };
  agents.agents.set(`${T}|${JOB}`, v1 as never);
  agents.versionDefs.set(`${T}|${JOB}|1`, v1 as never);
  agents.versionDefs.set(`${T}|${JOB}|2`, v2 as never);
  agents.versions.set(`${T}|${JOB}`, [
    { n: 1, note: "As it was set up", by: "", created: "2026-11-01T09:00:00Z", digest: "d1", live: true },
    { n: 2, note: "Newest first", by: "setup", by_kind: "agent", created: "2026-12-05T07:00:00Z", digest: "d2", live: false, trials: [CLEAN] },
  ]);
  agents.inForce.set(`${T}|${JOB}`, { cards: structuredClone(CARDS), tools: structuredClone(TOOLS) });
  agents.access.set(ANA, { cards_manage: true });
  const run = await agents.api.startRun(T, COACH, "Improve Refunds", { requester: { kind: "member", id: ANA } });
  const session = agents.runs.find((r) => r.id === run.id)!.session;
  const me = { tenant_id: T, subject: ANA, api_key: false, capabilities: ["read", "cards.manage", "members.manage"], approval_mode: "key" };
  const coach = memoryCoach(() => clock);
  const pushed: unknown[] = [];
  // The owner's phones, in the languages they registered with.
  const devices: Array<{ token: string; answers: boolean; platform: string; lang?: string }> = [{ token: "tok", answers: true, platform: "ios" }];
  // The Card in force at KIFF, as the owner's session reads it, at the revision a test may move on.
  const kiffCard = { revision: 3 };
  const deps: Deps = {
    agents: agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs, names: memoryNames(), slots: memorySlots(), claims: memoryClaims(),
    removals: memoryRemovals(), archived: memoryArchived(),
    push: { get: async () => ({ devices: devices as never, secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async (_d: unknown, n: unknown) => { pushed.push(n); return "sent" as const; } } as never, forward: async () => undefined,
    fetch: (async (url: string, init?: RequestInit) => {
      // What the person in Coach's chat may do, by the permit KIFF signed for the call: they manage the taf.
      if (url.endsWith("/v1/coach/act")) return new Response(JSON.stringify({ use: true, oversee: true, manage: true }), { status: 200 });
      if (String(((init?.headers ?? {}) as Record<string, string>).authorization ?? "") !== "Bearer ana") return new Response("{}", { status: 401 });
      if (url.endsWith("/v1/me")) return new Response(JSON.stringify(me), { status: 200 });
      if (url.endsWith("/v1/me/device-signature")) return new Response(JSON.stringify({ signed: true, key: "critical" }), { status: 200 });
      if (url.endsWith("/v1/me/mandates")) return new Response(JSON.stringify({ mandates: [{ id: "m_read", subject: "refunds-acme", active: true, grants: [{ action: "gmail_read_ab12" }] }] }), { status: 200 });
      if (url.endsWith("/v1/me/mandates/m_read/statement")) return new Response(JSON.stringify({ revisions: [{ revision: kiffCard.revision }] }), { status: 200 });
      if (url.endsWith("/v1/me/access")) {
        const a = Object.fromEntries([...tafs.held.values()].map((t) => [t.kiffAgent, { use: true, oversee: true, manage: true }]));
        return new Response(JSON.stringify({ agents: a }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch,
    now: () => clock, coach, kiffBase: "https://api.test",
    events: { add: async () => undefined, list: async () => [] },
    sleep: async (ms) => { clock = new Date(clock.getTime() + ms); },
  };
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const event: HTTPEvent = { rawPath: path, requestContext: { http: { method } }, headers: { authorization: "Bearer ana", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) };
    const r = await handle(event, deps);
    return { status: r.statusCode, body: JSON.parse(r.body) as Record<string, unknown> };
  };
  const coachCall: CoachCall = { tenant: T, coach: "coach-acme", notify: () => ({ url: "https://tafs.test/v1/runs/ended", ref: "r" }), person: { subject: ANA, permit: "p" }, session };
  const install = (n = 2) => grantedTool("version_install", { taf: JOB, n }, coachCall, deps).then((r) => (r as { json?: Record<string, unknown> }).json ?? r as Record<string, unknown>);
  const go = (mode: "go" | "ask" = "go", tafs = [JOB]) => keepGrant(coach, T, { id: `grant_${session}`, person: ANA, session, mode, hands: ["app"], tafs, granted_at: clock.toISOString(), ends_at: new Date(clock.getTime() + 3600_000).toISOString() });
  const live = () => agents.versions.get(`${T}|${JOB}`)!.find((v) => v.live)?.n;
  const second = () => agents.versions.get(`${T}|${JOB}`)!.find((v) => v.n === 2)!;
  return { agents, coach, deps, call, install, go, live, v2: second, pushed, devices, kiffCard, later: (ms: number) => { clock = new Date(clock.getTime() + ms); }, now: () => clock };
}

describe("Install line B", () => {
  beforeEach(() => { process.env.TAFS_INSTALL_LINE_B = "on"; });
  afterEach(() => { delete process.env.TAFS_INSTALL_LINE_B; });

  it("installs a words-only version with a clean trial under the chat's Go, under the Cards in force, and tells the owner", async () => {
    const w = await world();
    await w.go();
    const r = await w.install();
    expect(r).toMatchObject({ installed: true, installed_by: "coach", version: 2, was: 1 });
    expect(w.live()).toBe(2);
    // No Card changed: both versions record the Cards in force at their revisions.
    expect(w.agents.versions.get(`${T}|${JOB}`)!.map((v) => v.cards)).toEqual([[{ id: "m_read", revision: 3 }], [{ id: "m_read", revision: 3 }]]);
    expect(w.agents.calls.some((c) => c.startsWith("beginSwitch"))).toBe(false);
    // The owner's phone: told in words, quietly, with the Go back and its button's words.
    const push = w.pushed.at(-1) as { kind: string; payload: Record<string, unknown> & { aps: Record<string, unknown> } };
    expect(push.kind).toBe("alert");
    expect(push.payload.aps.alert).toEqual({ title: "Refunds is on version 2", body: "Coach installed it: only its instructions changed, under the same Cards. You can go back for 24 hours, unless it or its Cards change first." });
    expect(push.payload.aps["interruption-level"]).not.toBe("time-sensitive");
    expect(push.payload).toMatchObject({ open: "taf", taf_id: JOB, event: "installed_unattended", taf: JOB, from: 1, to: 2, go_back: expect.stringMatching(/^[0-9a-f]{64}$/), go_back_label: "Go back" });
    expect(Date.parse(push.payload.go_back_until as string) - w.now().getTime()).toBe(24 * 3600_000);
    expect((await stepsOf(w.coach, T, JOB, w.now())).at(-1)).toMatchObject({ tool: "version_install", decision: "allowed", outcome: "installed_unattended" });
  });

  it("waits for the owner, changing nothing, when any read fails", async () => {
    const cases: Array<[string, (w: Awaited<ReturnType<typeof world>>) => Promise<void> | void, string]> = [
      ["no grant in this chat", () => undefined, "not_granted"],
      ["the account halted", async (w) => { await w.go(); w.agents.halts.set(`${T}|`, { on: true, at: NOW.toISOString() }); }, "busy"],
      ["a new tool's setting", async (w) => { await w.go(); w.agents.versionDefs.set(`${T}|${JOB}|2`, { name: "refunds", instructions: "x", tools: ["web"] } as never); }, "widens"],
      ["a Card that doesn't hold a write", async (w) => { await w.go(); w.agents.inForce.get(`${T}|${JOB}`)!.tools.push({ name: "gmail_send_ab12", read_only: false, vendor_tool: "send_message" }); w.agents.inForce.get(`${T}|${JOB}`)!.cards[0]!.grants = [{ action: "gmail_read_ab12" }, { action: "gmail_send_ab12" }]; }, "widens"],
      ["a read with no vendor name", async (w) => { await w.go(); w.agents.inForce.get(`${T}|${JOB}`)!.tools = [{ name: "gmail_read_ab12", read_only: true }]; }, "widens"],
      ["Cards in force unread", async (w) => { await w.go(); w.agents.inForce.delete(`${T}|${JOB}`); }, "widens"],
      ["a Card draft", async (w) => { await w.go(); w.v2().draft = "drf_2"; }, "card_draft"],
      // It last ran under m_read at revision 2, and 3 is in force: the owner's install restores 2 first.
      ["it last ran under another revision", async (w) => { await w.go(); w.v2().cards = [{ id: "m_read", revision: 2 }]; }, "cards_moved"],
      ["it last ran under another Card", async (w) => { await w.go(); w.v2().cards = [{ id: "m_other", revision: 3 }]; }, "cards_moved"],
      ["it last ran under one more Card", async (w) => { await w.go(); w.v2().cards = [{ id: "m_read", revision: 3 }, { id: "m_other", revision: 1 }]; }, "cards_moved"],
      ["no trial", async (w) => { await w.go(); delete w.v2().trials; }, "no_clean_trial"],
      ["a trial that hasn't ended", async (w) => { await w.go(); w.v2().trials = [{ ...CLEAN, ended: "" }]; }, "no_clean_trial"],
      ["a trial with no call", async (w) => { await w.go(); w.v2().trials = [{ ...CLEAN, calls: 0 }]; }, "no_clean_trial"],
      ["a refused write in its trial", async (w) => { await w.go(); w.v2().trials = [{ ...CLEAN, refused: 1 }]; }, "no_clean_trial"],
      ["a money Card", async (w) => { await w.go(); w.agents.inForce.get(`${T}|${JOB}`)!.cards[0]!.aggregates = [{ quantity: "sum(amount)", limit: 50, window: "day" }]; }, "money"],
    ];
    for (const [what, set, why] of cases) {
      const w = await world();
      await set(w);
      const r = await w.install().catch((err: Error) => ({ refused: err.message }));
      expect(r, what).toMatchObject({ installed: false, waits_for_owner: why });
      expect(w.live(), what).toBe(1);
      expect(w.agents.calls.some((c) => c.startsWith("switchVersion")), what).toBe(false);
      expect(w.pushed, what).toEqual([]);
      // Its record is left as it was.
      if (why === "cards_moved") expect(w.v2().cards?.length, what).toBeGreaterThan(0);
    }
  });

  it("tells each phone in its own language", async () => {
    const w = await world();
    w.devices.splice(0, 1, { token: "fr", answers: true, platform: "ios", lang: "fr" }, { token: "de", answers: true, platform: "android", lang: "de" });
    await w.go();
    await w.install();
    const said = (w.pushed as Array<{ payload: { aps: { alert: { title: string } }; go_back_label: string } }>).map((p) => [p.payload.aps.alert.title, p.payload.go_back_label]);
    expect(said).toEqual(expect.arrayContaining([["Refunds est en version 2", "Revenir en arrière"], ["Refunds ist jetzt auf Version 2", "Zurückgehen"]]));
  });

  it("promises no Go back it couldn't keep: without a store, only codes and facts", async () => {
    const w = await world();
    await w.go();
    const store = w.deps.coach!;
    // The grant is read from the store; the Go back can't be kept in it.
    store.put = async () => { throw new Error("store down"); };
    expect(await w.install()).toMatchObject({ installed: true, installed_by: "coach" });
    const push = w.pushed.at(-1) as { kind: string; payload: Record<string, unknown> };
    expect(push.kind).toBe("background");
    expect(push.payload).toEqual({ aps: { "content-available": 1 }, event: "installed_unattended", taf: JOB, from: 1, to: 2 });
  });

  it("installs a version that last ran under the Cards in force, at the same revisions", async () => {
    const w = await world();
    await w.go();
    w.v2().cards = [{ id: "m_read", revision: 3 }];
    expect(await w.install()).toMatchObject({ installed: true, installed_by: "coach", version: 2, was: 1 });
    expect(w.live()).toBe(2);
  });

  it("is refused before it runs in Ask, or for a taf outside the job's Go", async () => {
    for (const [mode, tafs] of [["ask", [JOB]], ["go", []]] as const) {
      const w = await world();
      await w.go(mode, [...tafs]);
      expect(await w.install().catch((err: Error) => err.message), mode).toMatch(/^Refused by tafs: /);
      expect(w.live()).toBe(1);
    }
  });

  it("is off unless TAFS_INSTALL_LINE_B is exactly on", async () => {
    for (const v of [undefined, "ON", "true", "on "]) {
      if (v === undefined) delete process.env.TAFS_INSTALL_LINE_B; else process.env.TAFS_INSTALL_LINE_B = v;
      const w = await world();
      await w.go();
      expect(await w.install(), String(v)).toMatchObject({ installed: false, say: expect.stringContaining("Open Refunds in tafs") });
      expect(w.live()).toBe(1);
    }
  });

  it("goes back once, within 24 hours, with the owner's signature, to the version it replaced", async () => {
    const w = await world();
    await w.go();
    await w.install();
    const token = ((w.pushed.at(-1) as { payload: { go_back: string } }).payload).go_back;
    // Signed as any install is: here KIFF's Cards don't read as holding every write, so a tap isn't enough.
    process.env.TAFS_SIGNED_VERSION = "on";
    try {
      expect((await w.call("POST", `/v1/tafs/${JOB}/versions/1/go-back`, { token })).body).toMatchObject({ code: "signature_required" });
    } finally {
      delete process.env.TAFS_SIGNED_VERSION;
    }
    // Another version, or a token that isn't one: nothing, and the token isn't spent.
    expect((await w.call("POST", `/v1/tafs/${JOB}/versions/1/go-back`, { token: "0".repeat(64) }, SIGNED)).body).toMatchObject({ code: "go_back_not_found" });
    const switched: unknown[][] = [];
    const switchVersion = w.agents.api.switchVersion.bind(w.agents.api);
    w.agents.api.switchVersion = async (...a) => { switched.push(a); return switchVersion(...a); };
    const back = await w.call("POST", `/v1/tafs/${JOB}/versions/1/go-back`, { token }, SIGNED);
    expect(back).toMatchObject({ status: 200, body: { live: 1, went_back: true } });
    expect(w.live()).toBe(1);
    // Under the Cards in force at the install, unchanged.
    expect(switched).toEqual([[T, JOB, 1, [{ id: "m_read", revision: 3 }]]]);
    // Once.
    await w.agents.api.switchVersion(T, JOB, 2, [{ id: "m_read", revision: 3 }]);
    expect((await w.call("POST", `/v1/tafs/${JOB}/versions/1/go-back`, { token }, SIGNED)).body).toMatchObject({ code: "go_back_used" });
  });

  // Add this Mac: the phone sends a computer's Go back with the ask's id. It's always signed and checked, whatever
  // TAFS_SIGNED_VERSION says, and KIFF is given the ask with the signature, once.
  it("signs and checks an asked Go back, giving KIFF its ask, and refuses it unsigned", async () => {
    const w = await world();
    await w.go();
    await w.install();
    const token = ((w.pushed.at(-1) as { payload: { go_back: string } }).payload).go_back;
    const asked: Array<Record<string, unknown>> = [];
    const f = w.deps.fetch!;
    w.deps.fetch = (async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/v1/me/device-signature")) asked.push(JSON.parse(String(init?.body)));
      return f(url, init);
    }) as typeof fetch;
    delete process.env.TAFS_SIGNED_VERSION;
    expect((await w.call("POST", `/v1/tafs/${JOB}/versions/1/go-back`, { token }, { "kiff-ask": "ask_01" })).body).toMatchObject({ code: "signature_required" });
    expect(asked).toEqual([]);
    expect(w.live()).toBe(2);
    const back = await w.call("POST", `/v1/tafs/${JOB}/versions/1/go-back`, { token }, { ...SIGNED, "kiff-ask": "ask_01" });
    expect(back).toMatchObject({ status: 200, body: { live: 1, went_back: true } });
    expect(asked).toEqual([expect.objectContaining({ method: "POST", uri: `/v1/tafs/${JOB}/versions/1/go-back`, ask: "ask_01" })]);
  });

  it("says each refusal in the person's words, and names a version live already as a refused Go back", async () => {
    const w = await world();
    await w.go();
    await w.install();
    const token = ((w.pushed.at(-1) as { payload: { go_back: string } }).payload).go_back;
    // A refused Go back: its code, and the line the app draws, in the person's language.
    expect((await w.call("POST", `/v1/tafs/${JOB}/versions/1/go-back`, { token: "0".repeat(64) }, SIGNED)).body)
      .toMatchObject({ code: "go_back_not_found", words: "Nothing went back. Install version 1 from Versions instead." });
    w.kiffCard.revision = 4;
    expect((await w.call("POST", `/v1/tafs/${JOB}/versions/1/go-back`, { token }, { ...SIGNED, "accept-language": "fr" })).body)
      .toMatchObject({ code: "go_back_cards_changed", words: wordsIn("fr").go_back_refused(1) });
    w.kiffCard.revision = 3;
    // The version asked for is live already: nothing to go back to, said with a go_back_ code, and the token unspent.
    const live = await w.call("POST", `/v1/tafs/${JOB}/versions/2/go-back`, { token }, SIGNED);
    expect(live).toMatchObject({ status: 409, body: { code: "go_back_live_already" } });
    expect((await w.call("POST", `/v1/tafs/${JOB}/versions/1/go-back`, { token }, SIGNED)).body).toMatchObject({ live: 1, went_back: true });
  });

  it("does nothing once the Cards changed since the install, and the token stays unspent", async () => {
    const w = await world();
    await w.go();
    await w.install();
    const token = ((w.pushed.at(-1) as { payload: { go_back: string } }).payload).go_back;
    w.kiffCard.revision = 4;
    expect((await w.call("POST", `/v1/tafs/${JOB}/versions/1/go-back`, { token }, SIGNED)).body).toMatchObject({ code: "go_back_cards_changed" });
    expect(w.live()).toBe(2);
    // Back at the install's revisions: it goes back, once.
    w.kiffCard.revision = 3;
    expect((await w.call("POST", `/v1/tafs/${JOB}/versions/1/go-back`, { token }, SIGNED)).body).toMatchObject({ live: 1, went_back: true });
  });

  it("does nothing after 24 hours, or after a later install", async () => {
    const w = await world();
    await w.go();
    await w.install();
    const token = ((w.pushed.at(-1) as { payload: { go_back: string } }).payload).go_back;
    w.later(24 * 3600_000);
    // Kept for 24 hours only: past them it's expired, or already gone from the store.
    expect((await w.call("POST", `/v1/tafs/${JOB}/versions/1/go-back`, { token }, SIGNED)).body.code).toMatch(/^go_back_(expired|not_found)$/);
    expect(w.live()).toBe(2);
    const x = await world();
    await x.go();
    await x.install();
    const t2 = ((x.pushed.at(-1) as { payload: { go_back: string } }).payload).go_back;
    x.agents.switching.set(`${T}|${JOB}`, { n: 1, at: NOW.toISOString() } as never);
    expect((await x.call("POST", `/v1/tafs/${JOB}/versions/1/go-back`, { token: t2 }, SIGNED)).body).toMatchObject({ code: "go_back_moved_on" });
    expect(x.live()).toBe(2);
  });
});
