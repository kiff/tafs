import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { handle, type HTTPEvent } from "../src/cloud/handler.js";
import { cardYesKey, markCardYes, welcomeKey, yesKey } from "../src/cloud/welcome.js";
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

// The first-run welcome, once per person (welcome.ts), and the contract the apps read (contracts/README.md).
const FILE = new URL("../../contracts/welcome.json", import.meta.url);
const NOW = new Date("2026-12-06T21:00:00Z");
const PEOPLE: Record<string, { tenant_id: string; subject: string }> = {
  ana: { tenant_id: "t_acme", subject: "u_ana" },
  ben: { tenant_id: "t_acme", subject: "u_ben" },
};

function world(opts: { store?: boolean } = {}) {
  const coach = memoryCoach(() => NOW);
  let now = NOW;
  const kiff = (async (_url: string, init?: RequestInit) => {
    const token = String((init?.headers as Record<string, string>).authorization).replace("Bearer ", "");
    const me = PEOPLE[token];
    return me ? new Response(JSON.stringify({ ...me, api_key: false, capabilities: ["read"] }), { status: 200 }) : new Response("{}", { status: 401 });
  }) as typeof fetch;
  const deps = {
    agents: fakeAgents(() => now).api, keys: memoryKeys(), accounts: memoryAccounts(), tafs: memoryTafs(),
    names: memoryNames(), slots: memorySlots(), claims: memoryClaims(), removals: memoryRemovals(), archived: memoryArchived(),
    ...(opts.store === false ? {} : { coach }),
    push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async () => "sent" as const }, forward: async () => undefined, fetch: kiff, now: () => now,
  };
  const call = async (method: string, who = "ana", body?: unknown) => {
    const event: HTTPEvent = { rawPath: "/v1/me/welcome", requestContext: { http: { method } }, headers: { Authorization: `Bearer ${who}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
    const r = await handle(event, deps);
    return { method, path: "/v1/me/welcome", ...(body === undefined ? {} : { sent: body }), status: r.statusCode, body: JSON.parse(r.body) as unknown };
  };
  return { call, coach, later: (ms: number) => { now = new Date(now.getTime() + ms); } };
}

async function answers() {
  const w = world();
  return [
    { name: "a person who hasn't seen it", ...await w.call("GET") },
    { name: "they tap Let's go", ...await w.call("POST") },
    { name: "a later sign-in, on any device", ...await w.call("GET") },
    { name: "they've read what their fingerprint says", ...await w.call("POST", "ana", { seen: "yes" }) },
    { name: "the next time we ask for a fingerprint", ...await w.call("GET") },
    { name: "after KIFF told tafs cloud of their first Card yes", ...await (async () => { await markCardYes(w.coach, "t_acme", "u_ana", NOW); return w.call("GET"); })() },
  ];
}

describe("the first-run welcome shows once per person, kept on their record", () => {
  it("is what tafs cloud answers, as contracts/welcome.json has it", async () => {
    const now = { about: "What tafs cloud answers about the first-run welcome, written by runtime/test/welcome.test.ts from its own handler, read by the apps. Write it again with UPDATE_CONTRACTS=1; never by hand.", cases: await answers() };
    const text = JSON.stringify(now, null, 2) + "\n";
    if (process.env.UPDATE_CONTRACTS === "1") writeFileSync(FILE, text);
    expect(readFileSync(FILE, "utf8"), "tafs cloud's answers changed: write contracts/welcome.json again (UPDATE_CONTRACTS=1), and make the apps read it").toBe(text);
  });

  it("is unseen until the person says so, then seen on every later read, its first time kept", async () => {
    const w = world();
    expect(await w.call("GET")).toMatchObject({ status: 200, body: { welcome: { show: true } } });
    expect(await w.call("POST")).toMatchObject({ status: 200, body: { welcome: { show: false, seen_at: NOW.toISOString() } } });
    w.later(86_400_000);
    // A second Let's go (another device, an older cache) changes nothing.
    expect(await w.call("POST")).toMatchObject({ status: 200, body: { welcome: { show: false, seen_at: NOW.toISOString() } } });
    expect(await w.call("GET")).toMatchObject({ status: 200, body: { welcome: { show: false, seen_at: NOW.toISOString() } } });
  });

  it("is each person's own: someone else on the same account still sees it once", async () => {
    const w = world();
    await w.call("POST", "ana");
    expect(await w.call("GET", "ben")).toMatchObject({ status: 200, body: { welcome: { show: true } } });
    expect(await w.coach.get(welcomeKey("t_acme", "u_ana"))).toBeTruthy();
    expect(await w.coach.get(welcomeKey("t_acme", "u_ben"))).toBeUndefined();
  });

  it("needs a signed-in person, and a record that can't be kept is refused, and with no store nothing is shown", async () => {
    const w = world();
    expect((await w.call("GET", "nobody")).status).toBe(401);
    expect((await w.call("POST", "nobody")).status).toBe(401);
    const bare = world({ store: false });
    expect((await bare.call("POST")).status).toBe(503);
    expect(await bare.call("GET")).toMatchObject({ status: 200, body: { welcome: { show: false } } });
  });

  it("reads something unreadable as unseen, and a read that fails shows nothing", async () => {
    const w = world();
    await w.coach.put(welcomeKey("t_acme", "u_ana"), { at: 7 }, new Date(NOW.getTime() + 86_400_000));
    expect(await w.call("GET")).toMatchObject({ status: 200, body: { welcome: { show: true } } });
    const get = w.coach.get;
    w.coach.get = async () => { throw new Error("store down"); };
    expect(await w.call("GET")).toMatchObject({ status: 200, body: { welcome: { show: false } } });
    // A Let's go while the read fails is never answered "seen" without being kept: a 503, and the app tries again.
    let puts = 0;
    const put = w.coach.put;
    w.coach.put = async (...a: Parameters<typeof put>) => { puts++; return put(...a); };
    expect(await w.call("POST")).toMatchObject({ status: 503 });
    expect(puts).toBe(0);
    // Once the store reads again, the same tap is kept.
    w.coach.get = get;
    expect(await w.call("POST")).toMatchObject({ status: 200, body: { welcome: { show: false, seen_at: NOW.toISOString() } } });
    expect(await w.call("GET")).toMatchObject({ status: 200, body: { welcome: { show: false, seen_at: NOW.toISOString() } } });
  });

  it("is never answered seen when keeping it fails", async () => {
    const w = world();
    w.coach.put = async () => { throw new Error("store down"); };
    expect(await w.call("POST")).toMatchObject({ status: 503 });
  });

  // What a fingerprint says is read before the first one we ask for, once, and apart from the welcome.
  it("keeps what a fingerprint says apart from the welcome, once per person", async () => {
    const w = world();
    await w.call("POST");
    expect(await w.call("GET")).toMatchObject({ body: { welcome: { show: false }, yes: { show: true } } });
    expect(await w.call("POST", "ana", { seen: "yes" })).toMatchObject({ status: 200, body: { yes: { show: false, seen_at: NOW.toISOString() } } });
    w.later(86_400_000);
    expect(await w.call("POST", "ana", { seen: "yes" })).toMatchObject({ body: { yes: { show: false, seen_at: NOW.toISOString() } } });
    expect(await w.call("GET", "ben")).toMatchObject({ body: { welcome: { show: true }, yes: { show: true } } });
    expect(await w.coach.get(yesKey("t_acme", "u_ben"))).toBeUndefined();
    expect((await w.call("POST", "ana", { seen: "coach" })).status).toBe(400);
  });

  it("shows the page about a first Card until KIFF has told of a Card yes of theirs, each person's own, the first time kept", async () => {
    const w = world();
    expect(await w.call("GET")).toMatchObject({ body: { first_card: { show: true } } });
    await markCardYes(w.coach, "t_acme", "u_ana", NOW);
    w.later(86_400_000);
    await markCardYes(w.coach, "t_acme", "u_ana", new Date(NOW.getTime() + 86_400_000));
    expect(await w.call("GET")).toMatchObject({ body: { first_card: { show: false, approved_at: NOW.toISOString() } } });
    expect(await w.call("GET", "ben")).toMatchObject({ body: { first_card: { show: true } } });
    expect(await w.coach.get(cardYesKey("t_acme", "u_ben"))).toBeUndefined();
    // No app marks it: a POST of the welcome or the yes leaves it as it was.
    await w.call("POST", "ben", { seen: "yes" });
    expect(await w.call("GET", "ben")).toMatchObject({ body: { first_card: { show: true } } });
  });

  it("shows the page about a first Card whenever it can't tell, as the yes page", async () => {
    expect(await world({ store: false }).call("GET")).toMatchObject({ body: { first_card: { show: true } } });
    const w = world();
    await markCardYes(w.coach, "t_acme", "u_ana", NOW);
    w.coach.get = async () => { throw new Error("store down"); };
    expect(await w.call("GET")).toMatchObject({ status: 200, body: { first_card: { show: true } } });
  });

  it("shows what a fingerprint says whenever it can't tell that it was read", async () => {
    expect(await world({ store: false }).call("GET")).toMatchObject({ body: { welcome: { show: false }, yes: { show: true } } });
    const w = world();
    await w.call("POST", "ana", { seen: "yes" });
    w.coach.get = async () => { throw new Error("store down"); };
    expect(await w.call("GET")).toMatchObject({ status: 200, body: { welcome: { show: false }, yes: { show: true } } });
    expect((await w.call("POST", "ana", { seen: "yes" })).status).toBe(503);
  });
});
