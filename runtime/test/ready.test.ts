import { describe, expect, it } from "vitest";
import { handle, type HTTPEvent } from "../src/cloud/handler.js";
import { readyAnswer, READY_STEPS } from "../src/cloud/ready.js";
import { watchKeys } from "../src/cloud/watch-ask.js";
import { contract } from "./contract.js";

const KIFF = "https://kiff.test";
const PLANQUE = "https://planque.test";
const ANA = { tenant_id: "t_acme", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage", "holds.answer", "billing.manage"] };

const ABOUT = "GET /v1/ready (tafs cloud): the Get tafs ready checklist for the person asking, in the order the apps draw it. " +
  "Each step's id is one of plan (the account has a plan; a trial isn't one), alerts (a device of this person has alerts on), app (the account has an app connected), " +
  "job (the account has a taf Coach finished setting up), card (the account has an active Card other than Coach's own and a trial's), and the optional chrome (this person paired Chrome), " +
  "computer (this person paired a computer) and watch (this person has asked something from a watch). " +
  "state is done, todo or unknown: unknown when the record that answers it couldn't be read, never done, and an app draws it as todo. " +
  "optional is true on a step that isn't counted, absent otherwise. left is how many steps that aren't optional aren't done (unknown counts as not done). " +
  "An app skips a step whose id it doesn't know, so a step added later never breaks one already out, and counts done of the steps it shows itself: left is a hint. " +
  "No words: a step's title and button are the apps' own strings. A field that doesn't apply is absent, never null.";

interface World {
  kind?: string;
  mandates?: Array<{ subject: string; active: boolean; revoked_at?: string | null }>;
  devices?: string[];
  connections?: Array<{ status: string }>;
  pushDevices?: Array<{ subject: string; alerts?: false }>;
  tafs?: Array<{ id: string; job: string; removing?: boolean }>;
  watchAsks?: string[];
  /** Which reads answer 500. */
  down?: Array<"credits" | "mandates" | "devices" | "planque" | "push" | "tafs">;
}

function fakeFetch(w: World, seen: string[]) {
  return (async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    const auth = String((init?.headers as Record<string, string>)?.authorization ?? "");
    if (auth !== "Bearer ana") return new Response("{}", { status: 401 });
    seen.push(`${u.host}${u.pathname}`);
    const down = (k: NonNullable<World["down"]>[number]) => w.down?.includes(k);
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (u.host === "kiff.test" && u.pathname === "/v1/me") return json(ANA);
    if (u.host === "kiff.test" && u.pathname === "/v1/me/usage/credits") {
      if (down("credits")) return new Response("{}", { status: 500 });
      return json({ period: { start: "2026-12-01T00:00:00Z", end: "2027-01-01T00:00:00Z" }, current: true, credits: 0, runs: 0, by_agent: [], setup: { credits: 0, runs: 0 }, free: {},
        balance: { kind: w.kind ?? "none", state: "ok", period: { start: "2026-12-01T00:00:00Z", end: "2027-01-01T00:00:00Z" }, billed_by: "" } });
    }
    if (u.host === "kiff.test" && u.pathname === "/v1/me/mandates") return down("mandates") ? new Response("{}", { status: 500 }) : json({ mandates: (w.mandates ?? []).map((m, i) => ({ id: `m_${i}`, ...m })) });
    if (u.host === "kiff.test" && u.pathname === "/v1/me/devices") return down("devices") ? new Response("{}", { status: 500 }) : json({ devices: (w.devices ?? []).map((platform, i) => ({ id: `dev_${i}`, platform })) });
    if (u.host === "planque.test" && u.pathname === "/v1/accounts/t_acme/connections") {
      return down("planque") ? new Response("{}", { status: 500 }) : json({ connections: (w.connections ?? []).map((c, i) => ({ agent: `a${i}`, vendor: "gmail", kind: "vendor_sign_in", ...c })) });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
}

async function ready(w: World, token = "ana") {
  const seen: string[] = [];
  const event: HTTPEvent = { rawPath: "/v1/ready", requestContext: { http: { method: "GET" } }, headers: { authorization: `Bearer ${token}` } };
  const watch = new Map<string, unknown>([[watchKeys.recent("t_acme", "u_ana"), w.watchAsks ?? []]]);
  const fail = (k: NonNullable<World["down"]>[number]) => w.down?.includes(k);
  const r = await handle(event, {
    agents: new Proxy({}, { get: () => { throw new Error("the checklist never needs kiff/agents"); } }),
    names: { claim: async () => true, release: async () => undefined },
    push: { get: async () => { if (fail("push")) throw new Error("down"); return { devices: (w.pushDevices ?? []).map((d, i) => ({ token: `${i}`.repeat(64), ...d })), secrets: [] }; } },
    tafs: { list: async () => { if (fail("tafs")) throw new Error("down"); return w.tafs ?? []; } },
    coach: { get: async (k: string) => watch.get(k) },
    fetch: fakeFetch(w, seen),
    kiffBase: KIFF,
    planqueBase: PLANQUE,
  } as never);
  return { status: r.statusCode, body: JSON.parse(r.body) as { steps: Array<{ id: string; state: string; optional?: boolean }>; left: number }, seen };
}

const stateOf = (body: { steps: Array<{ id: string; state: string }> }) => Object.fromEntries(body.steps.map((s) => [s.id, s.state]));

describe("GET /v1/ready", () => {
  it("a new account: every step to do, five left", async () => {
    const { status, body } = await ready({});
    expect(status).toBe(200);
    expect(body.steps.map((s) => s.id)).toEqual([...READY_STEPS]);
    expect(body.steps.filter((s) => s.optional).map((s) => s.id)).toEqual(["chrome", "computer", "watch"]);
    expect(body.steps.every((s) => s.state === "todo")).toBe(true);
    expect(body.left).toBe(5);
    contract("tafs-ready", ABOUT.replace("for the person asking,", "for the person asking, here a new account with nothing done yet,"), body);
  });

  it("partway, with the connections unreadable: app is unknown, never done, and counts as left", async () => {
    const { body } = await ready({
      kind: "solo", pushDevices: [{ subject: "u_ana" }], down: ["planque"], devices: ["ios", "chrome"],
      mandates: [{ subject: "setup", active: true }, { subject: "agent_refunds", active: true }],
    });
    expect(stateOf(body)).toEqual({ plan: "done", alerts: "done", app: "unknown", job: "todo", card: "done", chrome: "done", computer: "todo", watch: "todo" });
    expect(body.left).toBe(2);
    contract("tafs-ready-some", "GET /v1/ready (tafs cloud): an account with a plan, alerts on this person's phone, an active Card and Chrome paired, whose app connections couldn't be read just now (app is unknown) and which has no finished taf yet. The fields are as in tafs-ready.json.", body);
  });

  it("everything done: nothing left", async () => {
    const { body } = await ready({
      kind: "company", pushDevices: [{ subject: "u_ana" }], connections: [{ status: "connected" }], tafs: [{ id: "taf_1", job: "refunds" }],
      mandates: [{ subject: "agent_refunds", active: true }], devices: ["chrome", "windows"], watchAsks: ["wa_1"],
    });
    expect(body.steps.every((s) => s.state === "done")).toBe(true);
    expect(body.left).toBe(0);
  });

  it("a trial isn't a plan", async () => {
    expect(stateOf((await ready({ kind: "none" })).body).plan).toBe("todo");
  });

  it("alerts are this person's own, and a phone for background pushes only doesn't count", async () => {
    expect(stateOf((await ready({ pushDevices: [{ subject: "u_bob" }] })).body).alerts).toBe("todo");
    expect(stateOf((await ready({ pushDevices: [{ subject: "u_ana", alerts: false }] })).body).alerts).toBe("todo");
  });

  it("the answer carries nothing of the devices: no token, platform or count", async () => {
    const { body } = await ready({ pushDevices: [{ subject: "u_ana" }, { subject: "u_ana" }], devices: ["macos", "chrome"] });
    const text = JSON.stringify(body);
    for (const leak of ["0".repeat(64), "macos", "token", "platform", "count"]) expect(text).not.toContain(leak);
  });

  it("an app is done only once connected", async () => {
    expect(stateOf((await ready({ connections: [{ status: "pending" }] })).body).app).toBe("todo");
    expect(stateOf((await ready({ connections: [{ status: "connected" }] })).body).app).toBe("done");
  });

  it("the job: Coach's own record and a taf being removed don't count", async () => {
    expect(stateOf((await ready({ tafs: [{ id: "taf_s", job: "setup" }, { id: "taf_r", job: "refunds", removing: true }] })).body).job).toBe("todo");
  });

  it("the Card: Coach's own, a trial's, a revoked one and an inactive one don't count", async () => {
    const { body } = await ready({ mandates: [
      { subject: "setup", active: true }, { subject: "agent_refunds~trial", active: true },
      { subject: "agent_refunds", active: true, revoked_at: "2026-12-01T00:00:00Z" }, { subject: "agent_mail", active: false },
    ] });
    expect(stateOf(body).card).toBe("todo");
  });

  it("a computer is a Mac, a Windows or a Linux one; a phone isn't", async () => {
    expect(stateOf((await ready({ devices: ["ios", "android"] })).body).computer).toBe("todo");
    for (const p of ["macos", "windows", "linux"]) expect(stateOf((await ready({ devices: [p] })).body).computer).toBe("done");
  });

  it("each unreadable record makes its own step unknown, and the rest still answer", async () => {
    const { status, body } = await ready({ kind: "solo", down: ["credits", "mandates", "devices", "push", "tafs"], connections: [{ status: "connected" }] });
    expect(status).toBe(200);
    expect(stateOf(body)).toEqual({ plan: "unknown", alerts: "unknown", app: "done", job: "unknown", card: "unknown", chrome: "unknown", computer: "unknown", watch: "todo" });
    expect(body.left).toBe(4);
  });

  it("KIFF's devices are read once for Chrome and the computer", async () => {
    const { seen } = await ready({ devices: ["chrome"] });
    expect(seen.filter((s) => s === "kiff.test/v1/me/devices")).toHaveLength(1);
  });

  it("is a signed-in person's: a refused session gets nothing", async () => {
    expect((await ready({}, "stranger")).status).toBe(401);
  });

  it("logs one line for the activation board: the account and the states, nothing of the person", async () => {
    const lines: string[] = [];
    const log = console.log;
    console.log = (...a: unknown[]) => { lines.push(a.map(String).join(" ")); };
    try {
      await ready({ kind: "solo", pushDevices: [{ subject: "u_ana" }], devices: ["macos"] });
    } finally {
      console.log = log;
    }
    const ready_ = lines.map((l) => { try { return JSON.parse(l) as Record<string, unknown>; } catch { return {}; } }).filter((l) => l.event === "ready");
    expect(ready_).toEqual([{ event: "ready", tenant: "t_acme", plan: "done", alerts: "done", app: "todo", job: "todo", card: "todo", chrome: "todo", computer: "done", watch: "todo" }]);
    expect(lines.join("\n")).not.toContain("u_ana");
  });

  it("left counts unknown as not done", () => {
    const all = Object.fromEntries(READY_STEPS.map((s) => [s, "done"])) as Parameters<typeof readyAnswer>[0];
    expect(readyAnswer({ ...all, plan: "unknown", watch: "unknown" }).left).toBe(1);
  });
});
