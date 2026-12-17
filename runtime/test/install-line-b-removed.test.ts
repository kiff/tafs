import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type CoachCall } from "../src/cloud/coach.js";
import { type Deps, grantedTool, handle, type HTTPEvent, type Taf } from "../src/cloud/handler.js";
import { keepGrant } from "../src/cloud/grant.js";
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

// Install line B, removed: it never went on in production (TAFS_INSTALL_LINE_B was never set). Coach's version_install
// leaves every install to the owner, whatever a leftover setting says, and the Go back route it answered is gone.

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

describe("Install line B, removed", () => {
  afterEach(() => { delete process.env.TAFS_INSTALL_LINE_B; });

  it("never installs a version without the owner, even under the chat's Go with a leftover switch set", async () => {
    for (const v of [undefined, "on"]) {
      if (v === undefined) delete process.env.TAFS_INSTALL_LINE_B; else process.env.TAFS_INSTALL_LINE_B = v;
      const w = await world();
      await w.go();
      const r = await w.install();
      expect(r, `switch ${v}`).toEqual({ taf: "Refunds", version: 2, installed: false, say: "Open Refunds in tafs to finish installing version 2." });
      expect(w.live()).toBe(1);
      expect(w.pushed).toEqual([]);
      expect(w.agents.calls.filter((c) => c.startsWith("switchVersion"))).toEqual([]);
    }
  });

  it("serves no Go back route", async () => {
    const w = await world();
    const r = await w.call("POST", `/v1/tafs/${JOB}/versions/1/go-back`, { token: "0".repeat(64) }, SIGNED);
    expect(r.status).toBe(404);
    expect(w.live()).toBe(1);
  });
});
