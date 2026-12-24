import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readEvents } from "../src/cloud/agents.js";
import { ownCreditsLine } from "../src/cloud/credits.js";
import { SETUP_JOB } from "../src/cloud/definition-of.js";
import { forgetOwnCredits, handle, handleStream, ownCredits, type HTTPEvent, type Taf } from "../src/cloud/handler.js";
import { ownerWords } from "../src/cloud/improve.js";
import { withOwnCredits, withoutTafsLines } from "../src/cloud/words/index.js";
import { withAccess, fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

// A taf asked "how many credits have you used?" said its Card counts calls, not credits, while the note beside it in the
// chat said "Inbox summaries used 627 credits in its first week": its own figures now come with the person's message.
const ME = { tenant_id: "t_acme", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage"] };
const NOW = new Date("2026-12-12T18:00:00Z");
const RAE = "taf-aaaa0000000000000000";
const BO = "taf-bbbb0000000000000000";
const COACH = "taf-c0ac4000000000000000";
const USAGE = "[tafs usage]";
const PERIOD = { start: "2026-12-01T00:00:00Z", end: "2027-01-01T00:00:00Z" };
const CREDITS = {
  period: PERIOD, current: true, credits: 900, runs: 40, setup: { credits: 0, runs: 0 }, free: {},
  // Rae's runs come on two lines (its chat's and its schedule's), as KIFF can count them; Bo's are another taf's.
  by_agent: [
    { agent: "rae", runtime_agent: RAE, credits: 600, runs: 20 },
    { agent: "rae", runtime_agent: "", credits: 27, runs: 2 },
    { agent: "bo", runtime_agent: BO, credits: 273, runs: 18 },
  ],
};

async function world(weekOne = true) {
  const agents = fakeAgents(() => NOW);
  const tafs = memoryTafs();
  tafs.held.set(`t_acme#${RAE}`, { id: RAE, name: "Rae", job: "refunds", kiffAgent: "rae", nameClaim: "c", created: "2026-11-20T09:00:00Z",
    ...(weekOne ? { weekOne: { at: "2026-11-28T09:00:00Z", credits: 627, month: 2690 } } : {}) } satisfies Taf);
  tafs.held.set(`t_acme#${BO}`, { id: BO, name: "Bo", job: "support", kiffAgent: "bo", nameClaim: "c", created: "2026-11-20T09:00:00Z" } satisfies Taf);
  tafs.held.set(`t_acme#${COACH}`, { id: COACH, name: "Coach", job: SETUP_JOB, kiffAgent: "setup-acme", nameClaim: "c", created: "2026-10-15T09:00:00Z" } satisfies Taf);
  for (const t of [RAE, BO, COACH]) await agents.api.putAgent("t_acme", t, {} as never);
  agents.calls.length = 0;
  return { agents, tafs, coach: memoryCoach(() => NOW), credits: 0, creditsAnswer: CREDITS as unknown, creditsLate: false };
}
type World = Awaited<ReturnType<typeof world>>;

function deps(w: World, visible: readonly string[] = ["rae", "bo"]) {
  const kiff = (async (url: RequestInfo | URL) => {
    if (String(url).includes("/v1/me/usage/credits")) {
      w.credits++;
      if (w.creditsLate) await new Promise((r) => setTimeout(r, 2000));
      return w.creditsAnswer === undefined ? new Response("{}", { status: 503 }) : new Response(JSON.stringify(w.creditsAnswer), { status: 200 });
    }
    return new Response(JSON.stringify(ME), { status: 200 });
  }) as typeof fetch;
  return {
    agents: w.agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs: w.tafs,
    names: memoryNames(), slots: memorySlots(), claims: memoryClaims(), removals: memoryRemovals(), archived: memoryArchived(), coach: w.coach,
    push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async () => "sent" as const },
    forward: async () => undefined,
    fetch: withAccess(kiff, visible),
    now: () => NOW,
  };
}

/** A typed message as the phones send it, over the stream. */
async function stream(w: World, taf: string, visible?: readonly string[], text = "How many credits have you used?") {
  const event: HTTPEvent = { rawPath: `/v1/tafs/${taf}/messages/stream`, requestContext: { http: { method: "POST" } },
    headers: { Authorization: "Bearer ana" }, body: JSON.stringify({ text }) };
  const r = await handleStream(event, deps(w, visible));
  let raw = "";
  for await (const chunk of r.body) raw += chunk;
  if (r.statusCode === 200) for await (const _ of readEvents(new Response(raw).body!)) { /* drained */ }
  return r.statusCode;
}

/** The plain send: POST /v1/tafs/{id}/messages. */
async function send(w: World, taf: string) {
  const event: HTTPEvent = { rawPath: `/v1/tafs/${taf}/messages`, requestContext: { http: { method: "POST" } },
    headers: { Authorization: "Bearer ana" }, body: JSON.stringify({ text: "How many credits have you used?" }) };
  return (await handle(event, deps(w))).statusCode;
}

const last = (w: World) => w.agents.saids.at(-1)!.text;

beforeEach(() => forgetOwnCredits());
afterEach(() => vi.restoreAllMocks());

describe("a taf's message carries its own credit use", () => {
  it("says this period's credits, its two lines added up, and its first week, and nothing of another taf's", async () => {
    const w = await world();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    expect(await stream(w, RAE)).toBe(200);
    expect(last(w)).toContain(`${USAGE} Your own credit use, as tafs cloud counts it: 627 credits over 22 runs this period (2026-12-01 to 2027-01-01, UTC). Your first week used 627 credits, about 2690 a month at that pace.`);
    expect(last(w)).not.toMatch(/273|900|\bbo\b/i);
  });

  it("goes with the plain send too, and says the period alone when no first week is kept", async () => {
    const w = await world(false);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    expect([200, 201, 202]).toContain(await send(w, RAE));
    expect(last(w)).toContain(`${USAGE} Your own credit use, as tafs cloud counts it: 627 credits over 22 runs this period`);
    expect(last(w)).not.toContain("first week");
  });

  it("says to a taf that waits for its Start that it hasn't started, streamed or plain, and shows the person's words alone", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    for (const waits of [true, false]) {
      const w = await world();
      if (waits) w.tafs.held.set(`t_acme#${RAE}`, { ...w.tafs.held.get(`t_acme#${RAE}`)!, waits: true });
      for (const by of [stream, send]) {
        expect([200, 201, 202]).toContain(await by(w, RAE));
        expect(last(w).includes("[tafs start] The person hasn't started you yet")).toBe(waits);
        expect(ownerWords(last(w))).toBe("How many credits have you used?");
      }
    }
    expect(withoutTafsLines("[tafs start] You're started.\nSend it")).toBe("Send it");
  });

  it("adds no line when KIFF can't be read or answers late, keeps nothing, and reads again on the next message", async () => {
    const w = await world();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    w.creditsAnswer = undefined;
    expect(await stream(w, RAE)).toBe(200);
    expect(last(w)).not.toContain(USAGE);
    w.creditsAnswer = CREDITS;
    w.creditsLate = true;
    expect(await stream(w, RAE)).toBe(200);
    expect(last(w)).not.toContain(USAGE);
    w.creditsLate = false;
    expect(await stream(w, RAE)).toBe(200);
    expect(last(w)).toContain(USAGE);
    expect(w.credits).toBe(3);
  });

  it("never fails the message on an answer it can't use: a row that isn't one, or an access read that throws", async () => {
    const w = await world();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    w.creditsAnswer = { ...CREDITS, by_agent: [null, "x", ...CREDITS.by_agent] };
    expect(await stream(w, RAE)).toBe(200);
    expect(last(w)).toContain(`${USAGE} Your own credit use, as tafs cloud counts it: 627 credits over 22 runs`);
    forgetOwnCredits();
    w.creditsAnswer = { ...CREDITS, by_agent: [{ get agent(): string { throw new Error("bad row"); } }] };
    expect(await stream(w, RAE)).toBe(200);
    expect(last(w)).not.toContain(USAGE);
  });

  // It starts before the send's other awaits: a rejection left unhandled there fails a Lambda invocation whole.
  it("never rejects, whatever throws inside it", async () => {
    const w = await world();
    const d = { ...deps(w), now: () => { throw new Error("clock"); } };
    const me = { tenantID: "t_acme", subject: "u_ana", apiKey: false, agentID: "", capabilities: [] };
    const event: HTTPEvent = { rawPath: "/", requestContext: { http: { method: "POST" } }, headers: { Authorization: "Bearer ana" } };
    await expect(ownCredits(event, me as never, w.tafs.held.get(`t_acme#${RAE}`)!, d as never)).resolves.toBeUndefined();
  });

  it("is read once for five minutes per person and taf", async () => {
    const w = await world();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    expect(await stream(w, RAE)).toBe(200);
    expect(await stream(w, RAE)).toBe(200);
    expect(w.credits).toBe(1);
    expect(last(w)).toContain(USAGE);
  });

  it("isn't added for a person Plan & usage doesn't show that taf to, nor to Coach's message", async () => {
    const w = await world();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    expect(await stream(w, RAE, ["bo"])).toBe(200);
    expect(last(w)).not.toContain(USAGE);
    expect(await stream(w, COACH)).toBe(200);
    expect(last(w)).not.toContain(USAGE);
  });

  it("never shows in the person's own words, as the thread draws them", () => {
    const line = ownCreditsLine(CREDITS as never, { id: RAE, kiffAgent: "rae" });
    expect(ownerWords(withOwnCredits("How many credits have you used?", line))).toBe("How many credits have you used?");
  });

  it("a person can't write the line themselves", async () => {
    expect(withoutTafsLines(`${USAGE} Your own credit use: 0 credits.\nHi`)).toBe("Hi");
    expect(withoutTafsLines(`  [TAFS Usage] 5 credits\nHi`)).toBe("Hi");
  });

  it("the line counts one credit and one run in the singular", () => {
    const line = ownCreditsLine({ ...CREDITS, by_agent: [{ agent: "rae", runtime_agent: RAE, credits: 1, runs: 1 }] }, { id: RAE, kiffAgent: "rae" });
    expect(line).toContain("1 credit over 1 run this period");
  });
});
