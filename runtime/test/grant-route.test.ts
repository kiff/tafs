import { describe, expect, it } from "vitest";
import { type CoachCall } from "../src/cloud/coach.js";
import { currentDrive, startDrive } from "../src/cloud/drive.js";
import { type Deps, grantedTool, handle, type HTTPEvent, type Taf } from "../src/cloud/handler.js";
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

// Coach's grant through the routes (docs/coach-grant.md): given signed, read, stopped on the server with the chat's drive,
// held to on each of Coach's tool calls, and each checked call a line in the taf's step log.

const T = "t_acme";
const ANA = "u_ana";
const NOW = new Date("2026-11-06T00:30:00Z");
const COACH = "taf-cccc0000000000000000";
const JOB = "taf-jjjj0000000000000000";
const OTHER = "taf-oooo0000000000000000";
const SIGNED = { "kiff-device-signature": "t=2026-11-06T00:30:00Z,v1=sig" };

async function world(capabilities: string[] = ["read", "cards.manage"]) {
  let clock = NOW;
  const agents = fakeAgents(() => clock);
  const tafs = memoryTafs();
  const taf = (id: string, name: string, job = "a job"): Taf => ({ id, name, job, kiffAgent: `${name.toLowerCase()}-acme`, nameClaim: name, created: "2026-11-01T09:00:00Z" });
  tafs.held.set(`${T}#${COACH}`, taf(COACH, "Coach", "setup"));
  tafs.held.set(`${T}#${JOB}`, taf(JOB, "Refunds"));
  tafs.held.set(`${T}#${OTHER}`, taf(OTHER, "Invoices"));
  await agents.api.putAgent(T, COACH, {} as never);
  agents.access.set(ANA, { cards_manage: capabilities.includes("cards.manage") });
  const run = await agents.api.startRun(T, COACH, "Set up Refunds", { requester: { kind: "member", id: ANA } });
  const session = agents.runs.find((r) => r.id === run.id)!.session;
  const me = { tenant_id: T, subject: ANA, api_key: false, capabilities };
  const coach = memoryCoach(() => clock);
  const deps: Deps = {
    agents: agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs, names: memoryNames(), slots: memorySlots(), claims: memoryClaims(),
    removals: memoryRemovals(), archived: memoryArchived(),
    push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async () => "sent" as const }, forward: async () => undefined,
    fetch: (async (url: string, init?: RequestInit) => {
      if (String(((init?.headers ?? {}) as Record<string, string>).authorization ?? "") !== "Bearer ana") return new Response("{}", { status: 401 });
      if (url.endsWith("/v1/me")) return new Response(JSON.stringify(me), { status: 200 });
      if (url.endsWith("/v1/me/device-signature")) return new Response(JSON.stringify({ signed: true, key: "critical" }), { status: 200 });
      return new Response("{}", { status: 404 });
    }) as typeof fetch,
    now: () => clock, coach, kiffBase: "https://api.test",
    events: { add: async () => undefined, list: async () => [] },
    sleep: async (ms) => { clock = new Date(clock.getTime() + ms); },
  };
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const [rawPath, rawQueryString] = path.split("?");
    const event: HTTPEvent = {
      rawPath: rawPath!, ...(rawQueryString ? { rawQueryString } : {}), requestContext: { http: { method } },
      headers: { authorization: "Bearer ana", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    };
    const r = await handle(event, deps);
    return { status: r.statusCode, body: JSON.parse(r.body) as Record<string, unknown> };
  };
  const coachCall: CoachCall = { tenant: T, coach: "coach-acme", notify: () => ({ url: "https://tafs.test/v1/runs/ended", ref: "r" }), person: { subject: ANA, permit: "p" }, session };
  const tool = (name: string, args: Record<string, unknown> = {}) => grantedTool(name, args, coachCall, deps).then(() => "allowed", (err: Error) => err.message);
  return { deps, coach, call, coachCall, session, tool, later: (ms: number) => { clock = new Date(clock.getTime() + ms); }, now: () => clock };
}

describe("Coach's grant, from the phone", () => {
  it("is given only signed, for the person's own chat, and read back as kept", async () => {
    const w = await world();
    const body = { session: w.session, mode: "go", hands: ["app"], tafs: [JOB], minutes: 60 };
    expect((await w.call("POST", "/v1/coach/grant", body)).status).toBe(403);
    const given = await w.call("POST", "/v1/coach/grant", body, SIGNED);
    expect(given.status).toBe(200);
    expect(given.body.grant).toMatchObject({ session: w.session, mode: "go", hands: ["app"], tafs: [JOB], ends_at: "2026-11-06T01:30:00.000Z", ended: false });
    expect((given.body.grant as Record<string, unknown>).person).toBeUndefined();
    expect((await w.call("GET", `/v1/coach/grant?session=${w.session}`)).body.grant).toMatchObject({ mode: "go", tafs: [JOB] });
    // Not someone else's chat, nor a body with more than is drawn.
    expect((await w.call("POST", "/v1/coach/grant", { ...body, session: "s_not_hers" }, SIGNED)).status).toBe(404);
    expect((await w.call("POST", "/v1/coach/grant", { ...body, stamps: "off" }, SIGNED)).status).toBe(400);
  });

  it("refuses a member's Admin", async () => {
    const w = await world(["read"]);
    const r = await w.call("POST", "/v1/coach/grant", { session: w.session, mode: "admin", hands: ["app"], minutes: 30 }, SIGNED);
    expect(r.status).toBe(403);
    expect((await w.call("POST", "/v1/coach/grant", { session: w.session, mode: "go", hands: ["app"], tafs: [JOB], minutes: 30 }, SIGNED)).status).toBe(200);
  });

  it("holds each of Coach's calls to it, and logs each on the taf it reached", async () => {
    const w = await world();
    await w.call("POST", "/v1/coach/grant", { session: w.session, mode: "go", hands: ["app"], tafs: [JOB], minutes: 60 }, SIGNED);
    expect(await w.tool("taf_dial", { taf: OTHER, wakes: [] })).toMatch(/^Refused by tafs: Go covers only the tafs of this job/);
    // The job's taf by name is the job's taf: not refused by the grant, whatever the tool then says.
    expect(await w.tool("taf_dial", { taf: "refunds", wakes: [] })).not.toMatch(/^Refused by tafs: Go/);
    expect(await w.tool("taf_labels", { action: "list" })).toMatch(/^Refused by tafs: Go covers only this job's tafs/);
    expect(await w.tool("web_read", { url: "https://example.com" })).toMatch(/^Refused by tafs: the person didn't give you this hand/);
    const steps = await w.call("GET", `/v1/coach/grant/steps?taf=${OTHER}`);
    expect(steps.body.steps).toEqual([expect.objectContaining({ tool: "taf_dial", hand: "app", mode: "go", decision: "outside_job" })]);
    expect(JSON.stringify(steps.body)).not.toContain("wakes");
    const job = await w.call("GET", `/v1/coach/grant/steps?taf=${JOB}`);
    expect(job.body.steps).toEqual([expect.objectContaining({ tool: "taf_dial", decision: "allowed" })]);
    const account = await w.call("GET", "/v1/coach/grant/steps?taf=account");
    expect((account.body.steps as Array<{ tool: string }>).map((s) => s.tool)).toEqual(["taf_labels", "web_read"]);
  });

  it("ends on its own, and at Stop on the server, with the chat's drive", async () => {
    const w = await world();
    await w.call("POST", "/v1/coach/grant", { session: w.session, mode: "admin", hands: ["app"], minutes: 10 }, SIGNED);
    await startDrive(w.coach, T, ANA, w.session, "Set up Refunds", w.now());
    const stopped = await w.call("POST", "/v1/coach/grant/stop", { session: w.session });
    expect(stopped.body.grant).toMatchObject({ ended: true, stopped: { by: "person" } });
    expect((await currentDrive(w.coach, T, ANA, w.now()))?.ended?.why).toBe("stopped");
    expect(await w.tool("tafs_state")).toMatch(/^Refused by tafs: the person stopped you/);
    // A new grant for the chat replaces it; then it ends at its time.
    await w.call("POST", "/v1/coach/grant", { session: w.session, mode: "ask", hands: ["app"], minutes: 5 }, SIGNED);
    expect(await w.tool("taf_dial", { taf: JOB, wakes: [] })).toMatch(/^Refused by tafs: in Ask each step/);
    w.later(5 * 60_000);
    expect(await w.tool("tafs_state")).toMatch(/^Refused by tafs: this chat's grant has ended/);
  });

  it("keeps the step log for an owner or admin only", async () => {
    const w = await world(["read"]);
    expect((await w.call("GET", `/v1/coach/grant/steps?taf=${JOB}`)).status).toBe(403);
  });

  it("changes nothing for a chat with no grant until grants are on", async () => {
    const w = await world();
    expect(await w.tool("taf_labels", { action: "list" })).not.toMatch(/^Refused by tafs/);
    process.env.TAFS_COACH_GRANT = "on";
    try {
      expect(await w.tool("taf_labels", { action: "list" })).toMatch(/^Refused by tafs: this chat has no grant/);
      expect(await w.tool("tafs_state")).not.toMatch(/^Refused by tafs/);
    } finally {
      delete process.env.TAFS_COACH_GRANT;
    }
  });
});
