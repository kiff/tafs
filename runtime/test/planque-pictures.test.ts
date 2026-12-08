import { describe, expect, it } from "vitest";
import { handle, type Deps, type HTTPEvent } from "../src/cloud/handler.js";
import { AI_CONSENT_VERSION, picturesYesKey } from "../src/cloud/consent.js";
import { isPicturesKey, MAX_KEYS, MIN_KEY_LENGTH, picturesKeys, picturesTenant } from "../src/cloud/planque-pictures.js";
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

/**
 * planque's read of an account's picture yes (consent v3's "Not now", docs/accounts.md): planque reads it before it
 * words a grant in the owner's Chrome and again before each step that would picture, with its own key, which opens
 * this route only. Synthetic keys: none is a real one.
 */

const ME = { tenant_id: "t_acme", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage"] };
const NOW = new Date("2026-12-03T22:00:00Z");
const KEY = "pq_pictures_test_key_aaaaaaaaaaaaaaaaaaaaaaaa";
const NEXT = "pq_pictures_test_key_bbbbbbbbbbbbbbbbbbbbbbbb";

function net() {
  return (async (url: string, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const token = String(headers.authorization ?? "").replace("Bearer ", "");
    // Only Ana's session is a session: planque's key, like any other bearer, is refused by KIFF.
    if (token !== "ana") return new Response("{}", { status: 401 });
    if (url.endsWith("/v1/me/access")) return new Response(JSON.stringify({ agents: {} }), { status: 200 });
    if (url.endsWith("/v1/me")) return new Response(JSON.stringify(ME), { status: 200 });
    if (url.endsWith("/v1/me/agents")) return new Response(JSON.stringify({ agents: [] }), { status: 200 });
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
}

function world(keys?: () => Promise<string[]>) {
  const coach = memoryCoach(() => NOW);
  const agents = fakeAgents(() => NOW);
  let down = false;
  const store = new Proxy(coach, {
    get(target, prop, recv) {
      const v = Reflect.get(target, prop, recv) as unknown;
      if (down && typeof v === "function") return async () => { throw new Error("store down"); };
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  });
  const deps: Deps = {
    agents: agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs: memoryTafs(), names: memoryNames(), slots: memorySlots(), claims: memoryClaims(),
    removals: memoryRemovals(), archived: memoryArchived(),
    push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async () => "sent" as const }, forward: async () => undefined,
    fetch: net(), now: () => NOW, coach: store, planqueBase: "https://planque.test", kiffBase: "https://api.test",
    ...(keys ? { planquePicturesKeys: keys } : {}),
  };
  const call = async (method: string, path: string, token?: string, body?: unknown) => {
    const event: HTTPEvent = {
      rawPath: path, requestContext: { http: { method } },
      headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    };
    const r = await handle(event, deps);
    return { status: r.statusCode, headers: r.headers ?? {}, body: r.body ? JSON.parse(r.body) as Record<string, unknown> : {} };
  };
  return { call, coach, storeDown: (on: boolean) => { down = on; } };
}

const READ = "/v1/planque/pictures/t_acme";

describe("planque's keys", () => {
  it("takes one key or a list of up to two, each long and a token, and nothing else", () => {
    expect(picturesKeys(KEY)).toEqual([KEY]);
    expect(picturesKeys(`  ${KEY}\n`)).toEqual([KEY]);
    expect(picturesKeys(JSON.stringify([KEY, NEXT]))).toEqual([KEY, NEXT]);
    for (const raw of [undefined, "", "short", "x".repeat(MIN_KEY_LENGTH - 1), JSON.stringify([]), JSON.stringify([KEY, NEXT, KEY + "c"]),
      JSON.stringify([KEY, 7]), JSON.stringify([KEY, "short"]), JSON.stringify({ key: KEY }), "[not json", `${KEY} ${NEXT}`, `"${KEY}"`, `${KEY}\u0000`]) {
      expect(picturesKeys(raw)).toEqual([]);
    }
    expect(MAX_KEYS).toBe(2);
  });

  it("matches a key exactly, never a prefix, a longer one or none", () => {
    expect(isPicturesKey(KEY, [KEY])).toBe(true);
    expect(isPicturesKey(NEXT, [KEY, NEXT])).toBe(true);
    for (const given of [undefined, "", KEY.slice(0, -1), KEY + "a", KEY.toUpperCase(), NEXT]) expect(isPicturesKey(given, [KEY])).toBe(false);
    expect(isPicturesKey(KEY, [])).toBe(false);
  });

  it("names an account by its id only", () => {
    expect(picturesTenant("t_acme")).toBe("t_acme");
    expect(picturesTenant("t%5Facme")).toBe("t_acme");
    for (const part of [undefined, "", "t acme", "t%2Facme", "../t_acme", "t_acme%00", "%E0%A4%A", "a".repeat(65)]) expect(picturesTenant(part)).toBeUndefined();
  });
});

describe("GET /v1/planque/pictures/{tenant}", () => {
  it("answers {pictures} alone: no while no yes at 3 is kept, yes once a manager gives it, no again from the next read after a Withdraw", async () => {
    const w = world(async () => [KEY]);
    const no = await w.call("GET", READ, KEY);
    expect(no.status).toBe(200);
    expect(no.body).toEqual({ pictures: false });
    expect(no.headers["cache-control"]).toBe("no-store");
    // A manager's yes at 3 or later is the account's picture yes.
    expect((await w.call("POST", "/v1/me/ai-consent", "ana", { version: AI_CONSENT_VERSION })).status).toBe(200);
    expect(await w.coach.get(picturesYesKey("t_acme"))).toBeDefined();
    const yes = await w.call("GET", READ, KEY);
    expect(yes.body).toEqual({ pictures: true });
    expect(Object.keys(yes.body)).toEqual(["pictures"]);
    // Another account reads its own: no yes there.
    expect((await w.call("GET", "/v1/planque/pictures/t_other", KEY)).body).toEqual({ pictures: false });
    // Withdrawn: the very next read is no, so planque stops the next step on a grant already approved.
    expect((await w.call("DELETE", "/v1/me/ai-consent", "ana")).status).toBe(200);
    expect((await w.call("GET", READ, KEY)).body).toEqual({ pictures: false });
  });

  it("answers no when the store can't be read, never yes", async () => {
    const w = world(async () => [KEY]);
    expect((await w.call("POST", "/v1/me/ai-consent", "ana", { version: AI_CONSENT_VERSION })).status).toBe(200);
    expect((await w.call("GET", READ, KEY)).body).toEqual({ pictures: true });
    w.storeDown(true);
    const r = await w.call("GET", READ, KEY);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ pictures: false });
  });

  it("takes planque's key only: none set is 503, and a missing, wrong or person's bearer is 401", async () => {
    for (const keys of [undefined, async () => [] as string[], async () => { throw new Error("secret unreadable"); }]) {
      const w = world(keys as (() => Promise<string[]>) | undefined);
      const r = await w.call("GET", READ, KEY);
      expect(r.status).toBe(503);
      expect(r.body).not.toHaveProperty("pictures");
    }
    const w = world(async () => [KEY]);
    for (const token of [undefined, "", "ana", NEXT, KEY.slice(0, -1), `${KEY}x`]) {
      const r = await w.call("GET", READ, token);
      expect(r.status).toBe(401);
      expect(r.body).not.toHaveProperty("pictures");
    }
    // The key in another header, or not as a bearer, isn't taken.
    const r = await handle({ rawPath: READ, requestContext: { http: { method: "GET" } }, headers: { authorization: KEY } }, {} as Deps).catch(() => undefined);
    expect(r?.statusCode).not.toBe(200);
  });

  it("takes the next key beside the one in use while planque moves to it", async () => {
    const w = world(async () => [KEY, NEXT]);
    expect((await w.call("GET", READ, KEY)).status).toBe(200);
    expect((await w.call("GET", READ, NEXT)).status).toBe(200);
  });

  it("is a GET of one named account only", async () => {
    const w = world(async () => [KEY]);
    expect((await w.call("POST", READ, KEY)).status).toBe(404);
    expect((await w.call("PUT", READ, KEY)).status).toBe(404);
    expect((await w.call("GET", "/v1/planque/pictures", KEY)).status).toBe(404);
    expect((await w.call("GET", `${READ}/more`, KEY)).status).toBe(404);
    expect((await w.call("GET", "/v1/planque/pictures/t%20acme", KEY)).status).toBe(400);
  });

  it("opens no other route: planque's key is an unknown bearer everywhere else", async () => {
    const w = world(async () => [KEY]);
    for (const [method, path] of [["GET", "/v1/home"], ["GET", "/v1/tafs"], ["GET", "/v1/me/ai-consent"], ["POST", "/v1/me/ai-consent"], ["DELETE", "/v1/me/ai-consent"],
      ["GET", "/v1/me/buying"], ["PUT", "/v1/me/buying"], ["GET", "/v1/push"], ["GET", "/v1/alerts"], ["GET", "/v1/brief"], ["GET", "/v1/ready"],
      ["GET", "/v1/coach/state"], ["POST", "/v1/approvals/a1/ask"], ["GET", "/v1/tafs/taf-rrrr0000000000000000/record"]] as const) {
      const r = await w.call(method, path, KEY, method === "GET" || method === "DELETE" ? undefined : {});
      expect([401, 404], `${method} ${path}`).toContain(r.status);
      expect(r.status, `${method} ${path}`).not.toBe(200);
    }
    // KIFF's alert takes its own signature, never planque's key.
    expect((await w.call("POST", "/v1/kiff/alerts", KEY, { tenant_id: "t_acme" })).status).toBe(401);
  });
});
