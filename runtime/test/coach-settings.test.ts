import { describe, expect, it } from "vitest";
import { defaultSettings, settingsFor, settingsOf, settingsKey, STAMPS } from "../src/cloud/coach-settings.js";
import { GRANT, GRANT_HANDS, GRANT_MODES } from "../src/cloud/grant.js";
import { type Deps, handle, type HTTPEvent } from "../src/cloud/handler.js";
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

// A person's Coach settings (docs/coach-grant.md#settings): how a chat with Coach starts, never what it may do. The page
// on app.kiff.dev changes them with the person's session; each chat's grant is still signed.

const T = "t_acme";
const ANA = "u_ana";
const NOW = new Date("2026-11-06T00:30:00Z");

/** `answers`: whether KIFF answers GET /v1/me/access (no tafs yet, so an account role manages every one of them). */
function world(capabilities: string[], answers = true) {
  const clock = NOW;
  const agents = fakeAgents(() => clock);
  const coach = memoryCoach(() => clock);
  const me = { tenant_id: T, subject: ANA, api_key: false, capabilities };
  const deps: Deps = {
    agents: agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs: memoryTafs(), names: memoryNames(), slots: memorySlots(), claims: memoryClaims(),
    removals: memoryRemovals(), archived: memoryArchived(),
    push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async () => "sent" as const }, forward: async () => undefined,
    fetch: (async (url: string, init?: RequestInit) => {
      if (String(((init?.headers ?? {}) as Record<string, string>).authorization ?? "") !== "Bearer ana") return new Response("{}", { status: 401 });
      if (url.endsWith("/v1/me")) return new Response(JSON.stringify(me), { status: 200 });
      if (url.endsWith("/v1/me/access")) return answers ? new Response(JSON.stringify({ agents: {} }), { status: 200 }) : new Response("{}", { status: 503 });
      return new Response("{}", { status: 404 });
    }) as typeof fetch,
    now: () => clock, coach, kiffBase: "https://api.test",
    events: { add: async () => undefined, list: async () => [] },
  };
  const call = async (method: string, body?: unknown, auth = "Bearer ana") => {
    const event: HTTPEvent = {
      rawPath: "/v1/coach/settings", requestContext: { http: { method } },
      headers: { authorization: auth }, body: body === undefined ? undefined : JSON.stringify(body),
    };
    const r = await handle(event, deps);
    return { status: r.statusCode, body: JSON.parse(r.body) as Record<string, unknown> };
  };
  return { call, coach };
}

const ADMIN = ["read", "cards.manage", "members.manage"];
const MEMBER = ["read"];
/** An editor manages the tafs they made, with `cards.manage`, but holds no account role: never Admin (reachOf). */
const EDITOR = ["read", "cards.manage"];

describe("A person's Coach settings: how a chat starts, never what Coach may do", () => {
  it("starts as the owner decided: Admin for whoever may give it, Go for everyone else, the hands Coach has tools for", async () => {
    for (const [caps, mode] of [[ADMIN, "admin"], [MEMBER, "go"]] as const) {
      const { call } = world([...caps]);
      const r = await call("GET");
      expect(r.status).toBe(200);
      expect(r.body.settings).toEqual({ mode, hands: ["app", "web", "connections"], minutes: 60 });
      expect(r.body.changed).toBe(false);
    }
  });

  it("lists every mode with its longest grant and whether this person may set it, every hand, and the stamps", async () => {
    const { call } = world(MEMBER);
    const r = await call("GET");
    expect(r.body.modes).toEqual(GRANT_MODES.map((id) => ({ id, max_minutes: GRANT.maxMinutes[id], allowed: id !== "admin" })));
    expect((r.body.hands as { id: string }[]).map((h) => h.id)).toEqual([...GRANT_HANDS]);
    // Other apps on the device have no tool yet: shown, never on by default.
    expect(r.body.hands).toContainEqual({ id: "device", tools: false });
    expect(r.body.stamps).toEqual([...STAMPS]);
  });

  it("is changed with the person's session alone, and kept", async () => {
    const { call } = world(ADMIN);
    const put = await call("PUT", { mode: "go", hands: ["web", "app"], minutes: 240 });
    expect(put.status).toBe(200);
    // In GRANT_HANDS' order, whatever order they were sent in.
    expect(put.body.settings).toEqual({ mode: "go", hands: ["app", "web"], minutes: 240 });
    const got = await call("GET");
    expect(got.body.settings).toEqual(put.body.settings);
    expect(got.body.changed).toBe(true);
  });

  it("never says more than a grant could: a member's Admin is refused, and nothing is kept", async () => {
    const { call } = world(MEMBER);
    const r = await call("PUT", { mode: "admin", hands: ["app"], minutes: 30 });
    expect(r.status).toBe(403);
    expect((await call("GET")).body.changed).toBe(false);
  });

  it("gives Admin as the grant does: never to an editor, and never when KIFF doesn't say who the person is", async () => {
    for (const { call } of [world(EDITOR), world(ADMIN, false)]) {
      const got = await call("GET");
      expect((got.body.settings as { mode: string }).mode).toBe("go");
      expect((got.body.modes as { id: string; allowed: boolean }[]).find((m) => m.id === "admin")?.allowed).toBe(false);
      expect((await call("PUT", { mode: "admin", hands: ["app"], minutes: 30 })).status).toBe(403);
    }
  });

  it("refuses anything the grant sheet couldn't start from", () => {
    const refused = [
      {}, { mode: "auto", hands: ["app"], minutes: 30 }, { mode: "go", hands: [], minutes: 30 },
      { mode: "go", hands: ["app", "app"], minutes: 30 }, { mode: "go", hands: ["screen"], minutes: 30 },
      { mode: "ask", hands: ["app"], minutes: GRANT.maxMinutes.ask + 1 }, { mode: "go", hands: ["app"], minutes: 0 },
      { mode: "go", hands: ["app"], minutes: 1.5 }, { mode: "go", hands: ["app"], minutes: 30, tafs: ["x"] },
      { mode: "go", hands: ["app"], minutes: 30, session: "s" },
    ];
    for (const body of refused) expect(() => settingsOf(body as Record<string, unknown>, true), JSON.stringify(body)).toThrow(/the settings/);
  });

  it("refuses a body that isn't the settings, and a request with no person", async () => {
    const { call } = world(ADMIN);
    expect((await call("PUT", { mode: "go", hands: ["app"], minutes: 30, tafs: [] })).status).toBe(400);
    expect((await call("GET", undefined, "Bearer someone")).status).toBe(401);
    expect((await call("DELETE")).status).toBe(405);
  });

  it("reads kept Admin as the default once the person may no longer give it", async () => {
    const coach = memoryCoach(() => NOW);
    await coach.put(settingsKey(T, ANA), { mode: "admin", hands: ["app"], minutes: 30 }, new Date(NOW.getTime() + 3600_000));
    expect(await settingsFor(coach, T, ANA, true)).toEqual({ settings: { mode: "admin", hands: ["app"], minutes: 30 }, changed: true });
    expect(await settingsFor(coach, T, ANA, false)).toEqual({ settings: defaultSettings(false), changed: false });
  });
});
