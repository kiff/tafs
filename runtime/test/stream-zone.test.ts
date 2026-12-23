import { afterEach, describe, expect, it, vi } from "vitest";
import { readEvents } from "../src/cloud/agents.js";
import { SETUP_JOB } from "../src/cloud/definition-of.js";
import { handleStream, type HTTPEvent, type Taf } from "../src/cloud/handler.js";
import { withAccess, fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

const ME = { tenant_id: "t_acme", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage"] };
// 23:30 UTC on the 6th is already the 7th, 13:30, at UTC+14.
const NOW = new Date("2026-12-06T23:30:00Z");
const RAE = "taf-aaaa0000000000000000";
const COACH = "taf-c0ac4000000000000000";
const ZONE = "[tafs time zone] The person's time zone is";

async function world() {
  const agents = fakeAgents(() => NOW);
  const tafs = memoryTafs();
  tafs.held.set(`t_acme#${RAE}`, { id: RAE, name: "Rae", job: "refunds", kiffAgent: "rae", nameClaim: "c", created: "2026-10-15T09:00:00Z" } satisfies Taf);
  tafs.held.set(`t_acme#${COACH}`, { id: COACH, name: "Coach", job: SETUP_JOB, kiffAgent: "setup-acme", nameClaim: "c", created: "2026-10-15T09:00:00Z" } satisfies Taf);
  await agents.api.putAgent("t_acme", RAE, {} as never);
  await agents.api.putAgent("t_acme", COACH, {} as never);
  agents.calls.length = 0;
  return { agents, tafs, coach: memoryCoach(() => NOW) };
}
type World = Awaited<ReturnType<typeof world>>;

function deps(w: World) {
  return {
    agents: w.agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs: w.tafs,
    names: memoryNames(), slots: memorySlots(), claims: memoryClaims(), removals: memoryRemovals(), archived: memoryArchived(), coach: w.coach,
    push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async () => "sent" as const },
    forward: async () => undefined,
    fetch: withAccess((async () => new Response(JSON.stringify(ME), { status: 200 })) as typeof fetch, ["rae"]),
    now: () => NOW,
  };
}

/** A typed message sent as the phones send it: POST /v1/tafs/{id}/messages/stream, with the device's zone. */
async function stream(w: World, taf: string, zone?: string) {
  const event: HTTPEvent = { rawPath: `/v1/tafs/${taf}/messages/stream`, requestContext: { http: { method: "POST" } },
    headers: { Authorization: "Bearer ana", ...(zone ? { "X-Time-Zone": zone } : {}) }, body: JSON.stringify({ text: "What's the date?" }) };
  const r = await handleStream(event, deps(w));
  let raw = "";
  for await (const chunk of r.body) raw += chunk;
  if (r.statusCode === 200) for await (const _ of readEvents(new Response(raw).body!)) { /* drained */ }
  return r.statusCode;
}

afterEach(() => vi.restoreAllMocks());

describe("a typed message sent over the stream says the person's own date and time", () => {
  it("adds the device's zone and its date and time to a taf's streamed message, as the plain send does", async () => {
    const w = await world();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    expect(await stream(w, RAE, "Pacific/Kiritimati")).toBe(200);
    expect(w.agents.saids.at(-1)!.text).toContain(`${ZONE} Pacific/Kiritimati: it's Monday, 7 December 2026 at 13:30 there now.`);
  });

  it("adds no line for a zone that isn't one, or with none; Coach is told the device's zone too", async () => {
    const w = await world();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    expect(await stream(w, RAE, "Not/AZone")).toBe(200);
    expect(w.agents.saids.at(-1)!.text).not.toContain("[tafs time zone]");
    expect(await stream(w, RAE)).toBe(200);
    expect(w.agents.saids.at(-1)!.text).not.toContain("[tafs time zone]");
    expect(await stream(w, COACH, "Pacific/Kiritimati")).toBe(200);
    expect(w.agents.saids.at(-1)!.text).toContain(`${ZONE} Pacific/Kiritimati: it's Monday, 7 December 2026 at 13:30 there now.`);
  });
});
