import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { type PhoneMCPConfig, PHONE_TOOLS, servePhoneMCP } from "../src/cloud/phone-mcp.js";
import { sha256 } from "../src/cloud/jcs.js";
import { memoryCoach } from "./fakes.js";

const ISSUER = "https://kiff.test";
const AUD = "https://tafs.test/v1/phone/mcp";
const NOW = new Date("2026-12-16T10:00:00Z");
const TENANT = "t_acme";
const OTHER = "t_other";
const AGENT = "agt_desk";
const NUMBER = "+576015550000";
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const keys = async (kid: string) => {
  if (kid !== "k1") throw new Error("unknown key");
  return publicKey;
};

let n = 0;
/**
 * KIFF's permit for exactly this call, from the owner's approval unless `approval` is null. A claim's carries the hold
 * KIFF took on the line's credits unless `hold` is null.
 */
function permit(tool: string, args: unknown, over: { tenant?: string; approval?: string | null; hold?: string | null; exp?: number; aud?: string } = {}): string {
  const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const iat = Math.floor(NOW.getTime() / 1000);
  n += 1;
  const approval = over.approval === undefined ? `apr_${n}` : over.approval;
  const hold = over.hold === undefined ? (tool === "phone_number_claim" ? `hold_${n}` : null) : over.hold;
  const h = enc({ alg: "Ed25519", typ: "kiff-permit+jwt", kid: "k1" });
  const c = enc({
    iss: ISSUER, aud: over.aud ?? AUD, sub: AGENT, iat, exp: over.exp ?? iat + 60, jti: `jti_${n}`,
    authorization_details: [{ type: "https://kiff.dev/permits/tool-call", tenant: over.tenant ?? TENANT, tool, args_sha256: sha256(args), op: `op_${n}`, ...(approval ? { approval } : {}), ...(hold ? { hold } : {}) }],
  });
  return `${h}.${c}.${sign(null, Buffer.from(`${h}.${c}`), privateKey).toString("base64url")}`;
}

function world() {
  const claimed: Array<{ number: string; token: string }> = [];
  const released: string[] = [];
  const attached: Array<{ tenant: string; taf: string; number: string }> = [];
  const detached: Array<{ tenant: string; taf: string; number: string }> = [];
  // What the search offered each account, and the numbers each holds as a door.
  const offers = new Map<string, { country: string; type: "local" | "toll_free" }>([[`${TENANT}#${NUMBER}`, { country: "CO", type: "local" }]]);
  const doors = new Map<string, string>([[`${OTHER}#+576015559999`, "taf_other"], [`${TENANT}#+576015557777`, "taf_sales"]]);
  // A test can make the door's filing fail, as a store's outage would.
  // Connect can take the number and lose its answer ("after"), or fail before taking it ("before"); a release can fail too.
  const fail = { attach: false, detach: false, claim: false as false | "before" | "after", release: false };
  const cfg: PhoneMCPConfig = {
    audience: AUD, issuer: ISSUER, keys, store: memoryCoach(() => NOW), now: () => NOW,
    tafOf: async (tenant, agent) => (agent === AGENT && (tenant === TENANT || tenant === OTHER) ? { id: tenant === TENANT ? "taf_desk" : "taf_other" } : undefined),
    offered: async (tenant, number) => offers.get(`${tenant}#${number}`),
    doorOf: async (tenant, number) => {
      const taf = doors.get(`${tenant}#${number}`);
      return taf ? { taf } : undefined;
    },
    connect: {
      async claim(number, token) {
        if (fail.claim === "before") throw new Error("Connect answered 503");
        claimed.push({ number, token });
        if (fail.claim === "after") throw new Error("Connect's answer timed out");
      },
      async release(number) {
        released.push(number);
        if (fail.release) throw new Error("Connect: this number isn't held");
      },
    },
    attach: async (tenant, taf, number) => {
      if (fail.attach) throw new Error("the doors store is down");
      attached.push({ tenant, taf, number }); doors.set(`${tenant}#${number}`, taf);
    },
    detach: async (tenant, taf, number) => {
      if (fail.detach) throw new Error("the doors store is down");
      detached.push({ tenant, taf, number }); doors.delete(`${tenant}#${number}`);
    },
  };
  // A null token sends no permit at all.
  const call = async (tool: string, args: unknown, token: string | null = permit(tool, args)) => {
    const r = await servePhoneMCP(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }), token === null ? {} : { "kiff-permit": token }, cfg);
    const result = (r.body as { result: { content: Array<{ text: string }>; isError: boolean } }).result;
    return { isError: result.isError, text: result.content[0]!.text };
  };
  return { cfg, call, claimed, released, attached, detached, offers, doors, fail };
}

const claimArgs = (over: Record<string, unknown> = {}) => ({ country: "CO", type: "local", number: NUMBER, credits: 2000, ...over });

describe("the phone relay: claim and release only on KIFF's signed approval (design §0b)", () => {
  it("lists the two tools KIFF classes as money", () => {
    expect(PHONE_TOOLS.map((t) => t.name).sort()).toEqual(["phone_number_claim", "phone_number_release"]);
  });

  it("claims a number on the owner's approval, with the approval as Connect's client token, and makes it the taf's door", async () => {
    const w = world();
    const token = permit("phone_number_claim", claimArgs(), { approval: "apr_ok" });
    const r = await w.call("phone_number_claim", claimArgs(), token);
    expect(r.isError).toBe(false);
    expect(w.claimed).toEqual([{ number: NUMBER, token: "apr_ok" }]);
    expect(w.attached).toEqual([{ tenant: TENANT, taf: "taf_desk", number: NUMBER }]);
  });

  it("refuses a call KIFF didn't sign for exactly it: none, another audience, expired, or other arguments; nothing is claimed", async () => {
    const w = world();
    for (const token of [
      null,
      "not.a.permit",
      permit("phone_number_claim", claimArgs(), { aud: "https://elsewhere.test/mcp" }),
      permit("phone_number_claim", claimArgs(), { exp: Math.floor(NOW.getTime() / 1000) - 120 }),
      permit("phone_number_claim", claimArgs({ number: "+576015550001" })),
      permit("phone_number_release", claimArgs()),
    ]) {
      const r = await w.call("phone_number_claim", claimArgs(), token);
      expect(r.isError, `${String(token).slice(0, 20)}: ${r.text}`).toBe(true);
    }
    expect(w.claimed).toEqual([]);
  });

  it("never runs without the owner's approval: a permit a Card's room allowed is refused", async () => {
    const w = world();
    const r = await w.call("phone_number_claim", claimArgs(), permit("phone_number_claim", claimArgs(), { approval: null }));
    expect(r.isError).toBe(true);
    expect(w.claimed).toEqual([]);
  });

  it("claims once per approval: a replayed permit, or the same approval in a new permit, claims and charges nothing more", async () => {
    const w = world();
    const token = permit("phone_number_claim", claimArgs(), { approval: "apr_once" });
    expect((await w.call("phone_number_claim", claimArgs(), token)).isError).toBe(false);
    expect((await w.call("phone_number_claim", claimArgs(), token)).isError).toBe(true);
    expect((await w.call("phone_number_claim", claimArgs(), permit("phone_number_claim", claimArgs(), { approval: "apr_once" }))).isError).toBe(true);
    expect(w.claimed).toHaveLength(1);
  });

  it("claims once per approval when two calls with it arrive together: one claim, the other refused", async () => {
    const w = world();
    const [a, b] = await Promise.all([
      w.call("phone_number_claim", claimArgs(), permit("phone_number_claim", claimArgs(), { approval: "apr_race" })),
      w.call("phone_number_claim", claimArgs(), permit("phone_number_claim", claimArgs(), { approval: "apr_race" })),
    ]);
    expect([a.isError, b.isError].sort()).toEqual([false, true]);
    expect(w.claimed).toHaveLength(1);
  });

  it("claims only with the hold KIFF took on the line's credits: a claim's permit without one claims nothing", async () => {
    const w = world();
    const r = await w.call("phone_number_claim", claimArgs(), permit("phone_number_claim", claimArgs(), { hold: null }));
    expect(r.isError).toBe(true);
    expect(r.text).toContain("hold");
    expect(w.claimed).toEqual([]);
  });

  it("releases the number again when it can't be made the taf's door, so no line is held with no door", async () => {
    const w = world();
    w.fail.attach = true;
    const r = await w.call("phone_number_claim", claimArgs());
    expect(r.isError).toBe(true);
    expect(w.claimed.map((c) => c.number)).toEqual([NUMBER]);
    expect(w.released).toEqual([NUMBER]);
    expect(w.attached).toEqual([]);
  });

  it("claims only a number the search offered this account, at the line's own credits", async () => {
    const w = world();
    for (const args of [
      claimArgs({ number: "+576015550001" }),
      claimArgs({ credits: 1000 }),
      claimArgs({ credits: "2000" }),
      (({ credits: _c, ...rest }) => rest)(claimArgs()),
      claimArgs({ type: "toll_free" }),
      claimArgs({ country: "EC" }),
    ]) {
      expect((await w.call("phone_number_claim", args)).isError, JSON.stringify(args)).toBe(true);
    }
    // Offered to another account: not this one's to claim.
    w.offers.set(`${OTHER}#+576015550002`, { country: "CO", type: "local" });
    expect((await w.call("phone_number_claim", claimArgs({ number: "+576015550002" }))).isError).toBe(true);
    expect(w.claimed).toEqual([]);
  });

  // The security read of the relay: the approval is used before Connect, so a claim whose answer is lost could leave a number held
  // and billed with no door, and no retry could finish it. A claim that throws releases the number, whether or not Connect
  // took it (a release of a number not held is a harmless error), and answers an error, so KIFF releases its hold.
  it("releases the number when Connect's claim fails, taken or not, so no line is held with no door", async () => {
    for (const when of ["after", "before"] as const) {
      const w = world();
      w.fail.claim = when;
      w.fail.release = when === "before";
      const r = await w.call("phone_number_claim", claimArgs());
      expect(r.isError, when).toBe(true);
      expect(r.text, when).toContain("No line is held.");
      expect(w.released, when).toEqual([NUMBER]);
      expect(w.attached, when).toEqual([]);
      expect(w.doors.has(`${TENANT}#${NUMBER}`), when).toBe(false);
    }
  });

  // A release goes to Connect first, then the door: a door left naming a released number costs nothing, and the answer says so;
  // the other order could leave a number held and billed with no door.
  it("releases at Connect before it takes the door away, and says so when the door can't be taken away", async () => {
    const w = world();
    await w.call("phone_number_claim", claimArgs());
    w.fail.detach = true;
    const r = await w.call("phone_number_release", { number: NUMBER });
    expect(r.isError).toBe(true);
    expect(r.text).toContain(`${NUMBER} was released, so nothing is billed for it, but this taf's door on it couldn't be taken away.`);
    expect(w.released).toEqual([NUMBER]);
    expect(w.detached).toEqual([]);
  });

  it("releases only a number this account holds as a door, and never calls Connect for another's", async () => {
    const w = world();
    expect((await w.call("phone_number_release", { number: "+576015559999" })).isError).toBe(true);
    expect((await w.call("phone_number_release", { number: "+576015558888" })).isError).toBe(true);
    expect(w.released).toEqual([]);
    // Another taf's line on the same account: the permit's taf doesn't hold it.
    expect((await w.call("phone_number_release", { number: "+576015557777" })).isError).toBe(true);
    expect(w.released).toEqual([]);
    await w.call("phone_number_claim", claimArgs());
    const r = await w.call("phone_number_release", { number: NUMBER });
    expect(r.isError).toBe(false);
    expect(w.released).toEqual([NUMBER]);
    expect(w.detached).toEqual([{ tenant: TENANT, taf: "taf_desk", number: NUMBER }]);
  });
});

describe("the phone relay's route (POST /v1/phone/mcp)", () => {
  const DESK = "taf-0123456789abcdef0123";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function route() {
    const { CONTROL_TRANSPORT_HEADER, handle } = await import("../src/cloud/handler.js");
    const f = await import("./fakes.js");
    const store = memoryCoach(() => NOW);
    const tafs = f.memoryTafs();
    tafs.held.set(`${TENANT}#${DESK}`, { id: DESK, name: "Desk", job: "custom", kiffAgent: AGENT, nameClaim: "c", created: "2026-12-01T09:00:00Z", unscheduled: true });
    const doorsHeld = new Map<string, unknown>();
    const doorStore = {
      get: async (k: string) => doorsHeld.get(k), put: async (k: string, v: unknown) => { doorsHeld.set(k, v); },
      create: async (k: string, v: unknown) => (doorsHeld.has(k) ? false : (doorsHeld.set(k, v), true)), remove: async (k: string) => { doorsHeld.delete(k); },
      bump: async () => true, swap: async (k: string, prev: unknown, next: unknown) => {
        if (JSON.stringify(doorsHeld.get(k)) !== JSON.stringify(prev)) return false;
        doorsHeld.set(k, next);
        return true;
      },
    };
    const claimed: string[] = [];
    const OWNER = { tenant_id: TENANT, subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage"], time_zone: "UTC" };
    const fetchFn = (async (url: string, init?: RequestInit) => {
      const token = String((init?.headers as Record<string, string>)?.authorization ?? "").replace("Bearer ", "");
      if (token === "ana" && String(url).endsWith("/v1/me/access")) return new Response(JSON.stringify({ agents: { [AGENT]: { use: true, oversee: false, manage: true } } }));
      return token === "ana" ? new Response(JSON.stringify(OWNER)) : new Response("{}", { status: 401 });
    }) as typeof fetch;
    const deps = (connect = true) => ({
      agents: f.fakeAgents(() => NOW).api, keys: f.memoryKeys(), accounts: f.memoryAccounts(), tafs, names: f.memoryNames(), slots: f.memorySlots(),
      claims: f.memoryClaims(), removals: f.memoryRemovals(), archived: f.memoryArchived(),
      push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
      apns: { send: async () => "sent" as const }, forward: async () => undefined, fetch: fetchFn, coach: store, now: () => NOW,
      publicURL: "https://tafs.test", kiffBase: ISSUER, permitKeys: keys, controlTransport: async () => "transport",
      doors: { store: doorStore, secrets: { get: async () => undefined, put: async () => undefined, remove: async () => undefined }, config: async () => ({ publicURL: "https://tafs.test", secretsPrefix: "p/" }) },
      phone: { available: async () => [NUMBER] },
      ...(connect ? { phoneConnect: { claim: async (n: string) => { claimed.push(n); }, release: async () => undefined } } : {}),
    });
    const post = (body: unknown, token: string | null, connect = true) => handle({
      rawPath: "/v1/phone/mcp", body: JSON.stringify(body), requestContext: { http: { method: "POST" } },
      headers: { host: "tafs.test", [CONTROL_TRANSPORT_HEADER]: "transport", ...(token ? { "kiff-permit": token } : {}) },
    } as never, deps(connect) as never);
    const get = (path: string, query = "") => handle({ rawPath: path, rawQueryString: query, requestContext: { http: { method: "GET" } }, headers: { Authorization: "Bearer ana" } } as never, deps() as never);
    return { post, get, claimed };
  }

  it("claims the number the search offered and makes it the taf's door", async () => {
    const r = await route();
    const found = await r.get(`/v1/tafs/${DESK}/phone/available`, "country=CO&type=local");
    expect(found.statusCode, found.body).toBe(200);
    const args = claimArgs();
    const aud = "https://tafs.test/v1/phone/mcp";
    const res = await r.post({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "phone_number_claim", arguments: args } }, permit("phone_number_claim", args, { aud }));
    expect(JSON.parse(res.body).result.isError).toBe(false);
    expect(r.claimed).toEqual([NUMBER]);
    const doors = JSON.parse((await r.get(`/v1/tafs/${DESK}/doors`)).body);
    expect(doors.doors.map((d: { kind: string; address: string }) => `${d.kind} ${d.address}`)).toContain(`phone ${NUMBER}`);
  });

  it("isn't there until the deployment can claim through Connect", async () => {
    const r = await route();
    const res = await r.post({ jsonrpc: "2.0", id: 1, method: "tools/list" }, null, false);
    expect(res.statusCode).toBe(404);
  });
});
