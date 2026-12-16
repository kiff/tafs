import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Deps, handle, type Taf } from "../src/cloud/handler.js";
import { PhoneLineError, type PhoneLines } from "../src/cloud/doors/phone.js";
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryDoorStore, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

// Coach's number search for a phone door (design §1, "Coach reaches search through its own tool, read-only"): the numbers
// Connect has free for a line KIFF prices, read for the people who manage the taf, claiming and charging nothing.

const NOW = new Date("2026-12-16T10:00:00Z");
const TAF = "taf-dddd0000000000000000";
const OWNER = { tenant_id: "t_desk", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage"] };
const VIEWER = { ...OWNER, subject: "u_vi", capabilities: ["read"] };

function world(opts: { phone?: boolean; search?: PhoneLines["search"] } = {}) {
  const calls: string[] = [];
  const lines: PhoneLines = {
    search: opts.search ?? (async (country, type) => { calls.push(`search ${country} ${type}`); return ["+5716011234", "+5716015678", "not a number"]; }),
    claim: async () => { calls.push("claim"); return "line_1"; },
    attach: async () => { calls.push("attach"); },
    release: async () => { calls.push("release"); },
  };
  const tafs = memoryTafs();
  tafs.held.set(`t_desk#${TAF}`, { id: TAF, name: "Desk", job: "custom", kiffAgent: "agt_desk", nameClaim: "c", created: "2026-12-15T09:00:00Z" } as Taf);
  const agents = fakeAgents(() => NOW);
  void agents.api.putAgent("t_desk", TAF, {} as never);
  const coach = memoryCoach(() => NOW);
  const byToken: Record<string, object> = { ana: OWNER, vi: VIEWER };
  const fetch = (async (url: string, init?: RequestInit) => {
    const me = byToken[String((init?.headers as Record<string, string>).authorization).replace("Bearer ", "")];
    if (me && String(url).endsWith("/v1/me/access")) {
      const manage = (me as { capabilities: string[] }).capabilities.includes("cards.manage");
      return new Response(JSON.stringify({ agents: { agt_desk: { use: true, oversee: false, manage } } }), { status: 200 });
    }
    return me ? new Response(JSON.stringify(me), { status: 200 }) : new Response("{}", { status: 401 });
  }) as typeof globalThis.fetch;
  const deps = {
    agents: agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs, names: memoryNames(), slots: memorySlots(),
    claims: memoryClaims(), removals: memoryRemovals(), archived: memoryArchived(), coach, fetch, now: () => NOW,
    doors: { store: memoryDoorStore(() => NOW), secrets: { get: async () => undefined, put: async () => undefined, remove: async () => undefined },
      config: async () => ({ publicURL: "https://tafs.example", secretsPrefix: "", ...(opts.phone === false ? {} : { phone: lines }) }) },
  } as unknown as Deps;
  const search = async (query: string, token = "ana") => {
    const r = await handle({ rawPath: `/v1/tafs/${TAF}/phone/available`, rawQueryString: query, requestContext: { http: { method: "GET" } },
      headers: { Authorization: `Bearer ${token}`, host: "tafs.example" } }, deps);
    return { status: r.statusCode, body: JSON.parse(r.body || "{}") as Record<string, any> };
  };
  return { calls, coach, search };
}

// Phone lines are offered only to the accounts TAFS_PHONE_TENANTS names: the desk test account here.
beforeEach(() => { process.env.TAFS_PHONE_TENANTS = "t_desk"; });
afterEach(() => { delete process.env.TAFS_PHONE_TENANTS; });

describe("Coach's number search (GET /v1/tafs/{id}/phone/available)", () => {
  it("offers Connect's free numbers for a line KIFF prices, and claims and charges nothing", async () => {
    const w = world();
    const r = await w.search("country=CO&type=local");
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toEqual({ country: "CO", type: "local", numbers: ["+5716011234", "+5716015678"], offered_minutes: 30 });
    expect(w.calls).toEqual(["search CO local"]);
  });

  it("is for the people who manage the taf, and only for the lines KIFF prices", async () => {
    const w = world();
    expect((await w.search("country=CO&type=local", "vi")).status).toBe(404);
    expect((await w.search("country=CO&type=local", "nobody")).status).toBe(401);
    for (const q of ["country=US&type=local", "country=EC&type=toll_free", "country=CO", ""]) {
      expect((await w.search(q)).status, q).toBe(400);
    }
    expect(w.calls).toEqual([]);
  });

  it("answers nothing where the doors secret names no phone settings", async () => {
    const w = world({ phone: false });
    expect((await w.search("country=CO&type=local")).status).toBe(404);
  });

  it("answers an account TAFS_PHONE_TENANTS doesn't name with a 404, and searches nothing", async () => {
    for (const v of ["t_other", "", "off"]) {
      process.env.TAFS_PHONE_TENANTS = v;
      const w = world();
      expect((await w.search("country=CO&type=local")).status, v).toBe(404);
      expect(w.calls, v).toEqual([]);
    }
  });

  it("says Connect didn't answer, never an empty list, when the search fails", async () => {
    const w = world({ search: async () => { throw new PhoneLineError("denied", "not authorized"); } });
    const r = await w.search("country=CO&type=local");
    expect(r.status).toBe(502);
    expect(r.body.numbers).toBeUndefined();
  });
});

describe("the doors a cold start read (loadedDoors)", () => {
  it("names each door the secret turned on, never a value of its settings", async () => {
    const { loadedDoors } = await import("../src/cloud/doors/doors.js");
    const lines = {} as PhoneLines;
    expect(loadedDoors({ publicURL: "https://tafs.example", secretsPrefix: "" })).toEqual([]);
    const all = loadedDoors({ publicURL: "https://tafs.example", secretsPrefix: "", emailDomain: "tafs.example", email: {} as never,
      emailWebhookSecret: "whsec_secret_value", planqueHandoffSecret: "planque secret value", phone: lines,
      whatsapp: { client: {} as never, appID: "1", appSecret: "app secret value", configID: "2", verifyToken: "t" } });
    expect(all).toEqual(["email", "mail_and_call_webhook", "whatsapp", "slack", "phone"]);
    expect(JSON.stringify(all)).not.toMatch(/secret value|whsec/);
  });
});
