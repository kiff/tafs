import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { coachTool, type Deps, handle, type Taf } from "../src/cloud/handler.js";
import { type PhoneLines } from "../src/cloud/doors/phone.js";
import { AgentsError } from "../src/cloud/agents.js";
import { confirmPhoneNotice, PHONE_LINE_CREDITS, phoneLinesOn, phoneCardDraft, phoneCardID, phoneLineConnect, phoneProposal, proposePhoneLine } from "../src/cloud/doors/phone-connect.js";
import { doorKeys } from "../src/cloud/doors/model.js";
import { en } from "../src/cloud/words/en.js";
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryDoorStore, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

// A phone line proposed, signed and claimed (design/2026-12-15-phone-door.md §0b, steps 1 to 3): tafs cloud picks the
// number from the search, never Coach's words; the person confirms the callers' notice, connects the relay's two tools
// and signs the taf's phone Card; then the taf's run claims the one number that Card names, which KIFF asks for again.

const NOW = new Date("2026-12-16T10:00:00Z");
const TAF = "taf-dddd0000000000000000";
const OWNER = { tenant_id: "t_desk", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage"] };
const VIEWER = { ...OWNER, subject: "u_vi", capabilities: ["read"] };
// Manages the taf but may not manage Cards: the routes need both.
const NO_CARDS = { ...OWNER, subject: "u_mo", capabilities: ["read"], manage: true };
const RELAY = "https://tafs.example/v1/doors/phone/mcp";
const DESK = { id: TAF, name: "Desk", kiffAgent: "agt_desk" };

function lines(found: string[] = ["+5716011234", "+5716015678"]): PhoneLines & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    search: async (country, type) => { calls.push(`search ${country} ${type}`); return found; },
    claim: async () => { calls.push("claim"); return "line_1"; },
    attach: async () => { calls.push("attach"); },
    release: async () => { calls.push("release"); },
  };
}

// Phone lines are offered only to the accounts TAFS_PHONE_TENANTS names: the desk test account here.
beforeEach(() => { process.env.TAFS_PHONE_TENANTS = "t_desk"; });
afterEach(() => { delete process.env.TAFS_PHONE_TENANTS; });

describe("the proposal", () => {
  it("is the search's first number for the line, with its month as KIFF prices it, kept as long as the offer", async () => {
    const store = memoryCoach(() => NOW);
    const l = lines();
    const p = await proposePhoneLine({ lines: l, store, now: () => NOW }, "t_desk", TAF, "CO", "local");
    expect(p).toEqual({ number: "+5716011234", country: "CO", type: "local", credits: 2000, until: "2026-12-16T10:30:00.000Z" });
    expect(await phoneProposal(store, "t_desk", TAF, NOW)).toEqual(p);
    expect(await phoneProposal(store, "t_desk", TAF, new Date("2026-12-16T10:30:00Z"))).toBeUndefined();
    expect(await phoneProposal(store, "t_other", TAF, NOW)).toBeUndefined();
    expect(l.calls).toEqual(["search CO local"]);
  });

  it("is refused for a line KIFF doesn't price, and is nothing when the search finds no number", async () => {
    const store = memoryCoach(() => NOW);
    await expect(proposePhoneLine({ lines: lines(), store, now: () => NOW }, "t_desk", TAF, "US", "local")).rejects.toThrow(/no phone line/);
    await expect(proposePhoneLine({ lines: lines(), store, now: () => NOW }, "t_desk", TAF, "EC", "toll_free")).rejects.toThrow(/no phone line/);
    expect(await proposePhoneLine({ lines: lines([]), store, now: () => NOW }, "t_desk", TAF, "CO", "local")).toBeUndefined();
    expect(await phoneProposal(store, "t_desk", TAF, NOW)).toBeUndefined();
  });

  it("prices the three lines as KIFF's table does", () => {
    expect(PHONE_LINE_CREDITS).toEqual({ "CO:local": 2000, "EC:local": 4000, "CO:toll_free": 5000 });
  });
});

describe("the taf's phone Card", () => {
  const p = { number: "+5716011234", country: "CO", type: "local", credits: 2000, until: "2026-12-16T10:30:00.000Z" };

  it("opens money on the claim and the release of that one number, for this taf alone, and asks every call", () => {
    const d = phoneCardDraft(DESK, p);
    expect(d).toEqual({
      agent_id: "agt_desk", label: "Desk",
      cards: [{
        id: "phone-line-dddd0000000000000000", subject: "agt_desk", domain: "gateway", on_exceed: "owner", hold_expiry: "24h",
        grants: [
          { action: "phone_number_claim", opens: [{ class: "money" }], resources: { parameter: "number", values: ["+5716011234"] },
            per_action_max: [{ quantity: "sum(credits)", max: 2000 }] },
          { action: "phone_number_release", opens: [{ class: "money" }], resources: { parameter: "number", values: ["+5716011234"] } },
        ],
        aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }],
      }],
    });
    expect(phoneCardID(TAF)).toBe("phone-line-dddd0000000000000000");
  });
});

describe("phone_connect's steps", () => {
  const p = { number: "+5716011234", country: "CO", type: "local", credits: 2000, until: "2026-12-16T10:30:00.000Z" };
  const confirmed = { ...p, notice_confirmed: "2026-12-16T10:01:00.000Z" };

  it("asks for the callers' notice first, and connects nothing before it", () => {
    const s = phoneLineConnect(DESK, RELAY, [], p);
    expect(s.notice).toMatch(/AI answers this line/);
    expect(s.connect).toBeUndefined();
    expect(s.card).toBeUndefined();
    expect(s.words.intro).toContain("2000 credits a month");
    // The two presses are served in tafs cloud's words, never the app's.
    expect(s.words).toMatchObject({ confirm: "I'll publish this notice", claim: "Get this number" });
    expect(JSON.stringify(s.words)).not.toContain("+5716011234");
  });

  it("then connects the relay's two tools as KIFF names them, at this server, in verify mode, the claim's credits declared", () => {
    const s = phoneLineConnect(DESK, RELAY, [], confirmed);
    expect(s.notice).toBeUndefined();
    expect(s.connect?.body.connections).toEqual([
      { name: "phone_number_claim", url: RELAY, tool: "phone_number_claim", mode: "verify", audience: RELAY, control: true,
        idempotency_argument: "op", resource_argument: "number", amount_argument: "credits", amount_unit: "credits" },
      { name: "phone_number_release", url: RELAY, tool: "phone_number_release", mode: "verify", audience: RELAY, control: true,
        idempotency_argument: "op", resource_argument: "number" },
    ]);
    expect(s.connect?.lines).toHaveLength(2);
    // A same-named connection at another server isn't this relay.
    const elsewhere = phoneLineConnect(DESK, RELAY, [{ name: "phone_number_claim", url: "https://other.example/mcp" }, { name: "phone_number_release", url: RELAY }], confirmed);
    expect(elsewhere.connect?.body.connections).toHaveLength(1);
  });

  it("then names the Card, once both are connected here", () => {
    const s = phoneLineConnect(DESK, RELAY, [{ name: "phone_number_claim", url: RELAY }, { name: "phone_number_release", url: RELAY }], confirmed);
    expect(s.connect).toBeUndefined();
    expect(s.card).toBe(true);
    expect(s.line).toEqual({ number: "+5716011234", country: "CO", type: "local", credits: 2000, until: "2026-12-16T10:30:00.000Z" });
  });
});

function world(opts: { phone?: boolean; connected?: boolean; inForce?: boolean; inForceFor?: string; inForceID?: string; inactive?: boolean; consent?: boolean; found?: string[]; unshared?: boolean } = {}) {
  const l = lines(opts.found);
  const tafs = memoryTafs();
  tafs.held.set(`t_desk#${TAF}`, { id: TAF, name: "Desk", job: "custom", kiffAgent: "agt_desk", nameClaim: "c", created: "2026-12-15T09:00:00Z" } as Taf);
  const agents = fakeAgents(() => NOW);
  void agents.api.putAgent("t_desk", TAF, {} as never);
  const coach = memoryCoach(() => NOW);
  const byToken: Record<string, object> = { ana: OWNER, vi: VIEWER, mo: NO_CARDS };
  const previews: unknown[] = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    const me = byToken[String((init?.headers as Record<string, string>).authorization).replace("Bearer ", "")];
    if (!me) return new Response("{}", { status: 401 });
    const u = String(url);
    if (u.endsWith("/v1/me/access")) {
      const manage = (me as { manage?: boolean }).manage ?? (me as { capabilities: string[] }).capabilities.includes("cards.manage");
      return new Response(JSON.stringify({ agents: { agt_desk: { use: true, oversee: false, manage } } }), { status: 200 });
    }
    if (u.endsWith("/v1/me/run-grants")) {
      return opts.unshared ? new Response(JSON.stringify({ error: "no_access" }), { status: 403 }) : new Response(JSON.stringify({ grant: `krg_${(me as { subject: string }).subject}` }), { status: 200 });
    }
    if (u.endsWith("/v1/connections")) {
      return new Response(JSON.stringify({ connections: opts.connected ? [{ name: "phone_number_claim", url: RELAY }, { name: "phone_number_release", url: RELAY }] : [] }), { status: 200 });
    }
    if (u.endsWith("/v1/me/mandates")) {
      const number = opts.inForceFor ?? "+5716011234";
      return new Response(JSON.stringify({ mandates: opts.inForce ? [{ id: opts.inForceID ?? "phone-line-dddd0000000000000000", active: !opts.inactive,
        grants: [{ action: "phone_number_claim", resources: { parameter: "number", values: [number] } }, { action: "phone_number_release", resources: { parameter: "number", values: [number] } }] }] : [] }), { status: 200 });
    }
    if (u.includes("/v1/me/did-this-happen")) return new Response(JSON.stringify({ calls: [] }), { status: 200 });
    if (u.includes("/v1/me/card-exceptions")) return new Response(JSON.stringify({ exceptions: [] }), { status: 200 });
    if (u.endsWith("/v1/connections/batch/preview")) {
      previews.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ cards: [{ id: "phone-line-dddd0000000000000000", lines: ["KIFF's words"] }], contract_digest: "cd1", openings_digest: "od1" }), { status: 200 });
    }
    if (u.endsWith("/v1/me/agent-drafts/preview")) {
      previews.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ card_title: "Desk", cards: [{ id: "phone-line-dddd0000000000000000", lines: ["KIFF's words"] }] }), { status: 200 });
    }
    return new Response(JSON.stringify(me), { status: 200 });
  }) as typeof globalThis.fetch;
  const doors = memoryDoorStore(() => NOW);
  const deps = {
    agents: agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs, names: memoryNames(), slots: memorySlots(),
    claims: memoryClaims(), removals: memoryRemovals(), archived: memoryArchived(), coach, fetch, now: () => NOW, ...(opts.consent ? { aiConsent: true } : {}),
    doors: { store: doors, secrets: { get: async () => undefined, put: async () => undefined, remove: async () => undefined },
      config: async () => ({ publicURL: "https://tafs.example", secretsPrefix: "", ...(opts.phone === false ? {} : { phone: l }) }) },
  } as unknown as Deps;
  const call = async (method: string, path: string, token = "ana") => {
    const [rawPath, rawQueryString] = path.split("?");
    const r = await handle({ rawPath, ...(rawQueryString ? { rawQueryString } : {}), requestContext: { http: { method } }, body: method === "POST" ? "{}" : undefined,
      headers: { Authorization: `Bearer ${token}`, host: "tafs.example" } }, deps);
    return { status: r.statusCode, body: JSON.parse(r.body || "{}") as Record<string, any> };
  };
  const propose = () => proposePhoneLine({ lines: l, store: coach, now: () => NOW }, "t_desk", TAF, "CO", "local");
  return { l, coach, agents, previews, call, propose, doors, deps };
}

describe("the taf's doors read carries phone_connect while a line is proposed", () => {
  it("carries nothing with no proposal, and nothing where phone doors aren't served", async () => {
    expect((await world().call("GET", `/v1/tafs/${TAF}/doors`)).body.phone_connect).toBeUndefined();
    const off = world({ phone: false });
    await off.propose().catch(() => undefined);
    expect((await off.call("GET", `/v1/tafs/${TAF}/doors`)).body.phone_connect).toBeUndefined();
  });

  it("goes notice, then connect, then the Card tafs cloud drafted and KIFF worded, then claim", async () => {
    const w = world();
    await w.propose();
    const first = (await w.call("GET", `/v1/tafs/${TAF}/doors`)).body.phone_connect;
    expect(first.notice).toBeTruthy();
    expect((await w.call("POST", `/v1/tafs/${TAF}/phone/notice`)).body).toEqual({ notice_confirmed: true });
    expect((await w.call("GET", `/v1/tafs/${TAF}/doors`)).body.phone_connect.connect.body.connections).toHaveLength(2);

    const c = world({ connected: true });
    await c.propose();
    await c.call("POST", `/v1/tafs/${TAF}/phone/notice`);
    const card = (await c.call("GET", `/v1/tafs/${TAF}/doors`)).body.phone_connect.card;
    expect(card.body.cards[0].id).toBe("phone-line-dddd0000000000000000");
    expect(card.body.cards[0].grants[0].resources).toEqual({ parameter: "number", values: ["+5716011234"] });
    expect(card.cards).toEqual([{ id: "phone-line-dddd0000000000000000", lines: ["KIFF's words"] }]);
    expect(c.previews).toHaveLength(1);

    const f = world({ connected: true, inForce: true });
    await f.propose();
    await f.call("POST", `/v1/tafs/${TAF}/phone/notice`);
    const ready = (await f.call("GET", `/v1/tafs/${TAF}/doors`)).body.phone_connect;
    expect(ready.claim).toBe(true);
    expect(ready.card).toBeUndefined();
  });

  it("claims no number for a taf that waits for its person's Start", async () => {
    const w = world({ connected: true, inForce: true });
    await w.propose();
    await w.call("POST", `/v1/tafs/${TAF}/phone/notice`);
    const taf = (await w.deps.tafs.get("t_desk", TAF))!;
    await w.deps.tafs.put("t_desk", { ...taf, waits: true });
    const r = await w.call("POST", `/v1/tafs/${TAF}/phone/claim`);
    expect([r.status, r.body.code]).toEqual([409, "waits_for_start"]);
    expect(w.agents.calls.filter((c) => c.startsWith("startRun"))).toEqual([]);
  });

  it("is for the people who manage the taf", async () => {
    const w = world();
    await w.propose();
    expect((await w.call("GET", `/v1/tafs/${TAF}/doors`, "vi")).body.phone_connect).toBeUndefined();
  });

  it("drafts the Card again, never offers the claim, when the Card in force names another number than the proposal", async () => {
    const w = world({ connected: true, inForce: true, inForceFor: "+5716019999" });
    await w.propose();
    await w.call("POST", `/v1/tafs/${TAF}/phone/notice`);
    const step = (await w.call("GET", `/v1/tafs/${TAF}/doors`)).body.phone_connect;
    expect(step.claim).toBeUndefined();
    expect(step.card.body.cards[0].grants[0].resources.values).toEqual(["+5716011234"]);
    const r = await w.call("POST", `/v1/tafs/${TAF}/phone/claim`);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("phone_card_missing");
    expect(w.agents.calls.filter((c) => c.startsWith("startRun"))).toEqual([]);
  });
});

describe("POST /v1/tafs/{id}/phone/notice | claim", () => {
  it("claims nothing before the notice is confirmed and the taf's phone Card is in force", async () => {
    const w = world({ connected: true });
    expect((await w.call("POST", `/v1/tafs/${TAF}/phone/claim`)).body.code).toBe("phone_line_lapsed");
    await w.propose();
    expect((await w.call("POST", `/v1/tafs/${TAF}/phone/claim`)).body.code).toBe("phone_notice_unconfirmed");
    await w.call("POST", `/v1/tafs/${TAF}/phone/notice`);
    const r = await w.call("POST", `/v1/tafs/${TAF}/phone/claim`);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("phone_card_missing");
    expect(w.l.calls).toEqual(["search CO local"]);
    expect(w.agents.calls.filter((c) => c.startsWith("startRun"))).toEqual([]);
  });

  it("with both, starts the taf's run that claims the Card's number, offered that one tool alone; Connect isn't called here", async () => {
    const w = world({ connected: true, inForce: true });
    // As kiff/agents has it wherever people are: the run is the person's by their own run grant, never by a name alone.
    w.agents.grants.required = true;
    await w.propose();
    await w.call("POST", `/v1/tafs/${TAF}/phone/notice`);
    const r = await w.call("POST", `/v1/tafs/${TAF}/phone/claim`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.line).toEqual({ country: "CO", type: "local", credits: 2000 });
    expect(JSON.stringify(r.body)).not.toContain("+5716011234");
    expect(w.agents.calls.filter((c) => c.startsWith("startRun"))).toEqual([`startRun ${TAF} new only={"tools":["phone_number_claim"]}`]);
    expect(w.agents.saids.at(-1)?.text).toContain("number +5716011234, credits 2000");
    // The claim itself is KIFF's to ask and the relay's to make: nothing reached Connect from this route.
    expect(w.l.calls).toEqual(["search CO local"]);
  });

  it("is for the people who manage the taf, where phone doors are served", async () => {
    const w = world({ connected: true, inForce: true });
    await w.propose();
    expect((await w.call("POST", `/v1/tafs/${TAF}/phone/notice`, "vi")).status).toBe(404);
    expect((await w.call("POST", `/v1/tafs/${TAF}/phone/claim`, "vi")).status).toBe(404);
    expect((await world({ phone: false }).call("POST", `/v1/tafs/${TAF}/phone/notice`)).status).toBe(404);
  });

  it("needs Cards to be managed, beside managing the taf", async () => {
    const w = world({ connected: true, inForce: true });
    await w.propose();
    expect((await w.call("POST", `/v1/tafs/${TAF}/phone/notice`, "mo")).status).toBe(403);
    expect((await w.call("POST", `/v1/tafs/${TAF}/phone/claim`, "mo")).status).toBe(403);
  });

  it("refuses a taf that has a phone number already", async () => {
    const w = world({ connected: true, inForce: true });
    await w.propose();
    await w.doors.put(`t_desk#doors#${TAF}`, { doors: [{ id: "d1", kind: "phone", route: "phone:+5716011234" }] });
    const r = await w.call("POST", `/v1/tafs/${TAF}/phone/claim`);
    expect([r.status, r.body.error]).toEqual([409, "Desk has a phone number already"]);
    expect(w.agents.calls.filter((c) => c.startsWith("startRun"))).toEqual([]);
  });

  it("never takes a Card that isn't active for the claim", async () => {
    const w = world({ connected: true, inForce: true, inactive: true });
    await w.propose();
    await w.call("POST", `/v1/tafs/${TAF}/phone/notice`);
    expect((await w.call("POST", `/v1/tafs/${TAF}/phone/claim`)).body.code).toBe("phone_card_missing");
  });

  it("asks for the notice again when the line is proposed again", async () => {
    const w = world({ connected: true, inForce: true });
    await w.propose();
    await w.call("POST", `/v1/tafs/${TAF}/phone/notice`);
    await w.propose();
    expect((await w.call("GET", `/v1/tafs/${TAF}/doors`)).body.phone_connect.notice).toBeTruthy();
    expect((await w.call("POST", `/v1/tafs/${TAF}/phone/claim`)).body.code).toBe("phone_notice_unconfirmed");
  });

  it("starts no run while the taf's runs have no AI consent", async () => {
    const w = world({ connected: true, inForce: true, consent: true });
    await w.propose();
    await w.call("POST", `/v1/tafs/${TAF}/phone/notice`);
    const r = await w.call("POST", `/v1/tafs/${TAF}/phone/claim`);
    expect([r.status, r.body.code]).toEqual([409, "consent_needed"]);
    expect(w.agents.calls.filter((c) => c.startsWith("startRun"))).toEqual([]);
  });

  it("lets the claim be pressed again when kiff/agents refused its run, with nothing asked or held", async () => {
    const w = world({ connected: true, inForce: true });
    await w.propose();
    await w.call("POST", `/v1/tafs/${TAF}/phone/notice`);
    w.agents.fail.set("startRun", new AgentsError(429, "too many runs", undefined, "rate_limited"));
    expect((await w.call("POST", `/v1/tafs/${TAF}/phone/claim`)).status).toBe(429);
    w.agents.fail.delete("startRun");
    const again = await w.call("POST", `/v1/tafs/${TAF}/phone/claim`);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    // And once started, a further press is the same 409 as before.
    expect((await w.call("POST", `/v1/tafs/${TAF}/phone/claim`)).body.code).toBe("phone_claim_started");
  });

  it("spends no press of a person KIFF says may not use the taf", async () => {
    const opts: Parameters<typeof world>[0] = { connected: true, inForce: true, unshared: true };
    const w = world(opts);
    w.agents.grants.required = true;
    await w.propose();
    await w.call("POST", `/v1/tafs/${TAF}/phone/notice`);
    expect((await w.call("POST", `/v1/tafs/${TAF}/phone/claim`)).status).toBe(403);
    expect(w.agents.calls.filter((c) => c.startsWith("startRun"))).toEqual([]);
    opts!.unshared = false;
    expect((await w.call("POST", `/v1/tafs/${TAF}/phone/claim`)).status).toBe(200);
  });

  it("keeps the once when kiff/agents didn't answer: its run may have started, so a second press starts none", async () => {
    for (const fail of [new Error("connection dropped"), new AgentsError(503, "unavailable")]) {
      const w = world({ connected: true, inForce: true });
      await w.propose();
      await w.call("POST", `/v1/tafs/${TAF}/phone/notice`);
      w.agents.fail.set("startRun", fail);
      expect((await w.call("POST", `/v1/tafs/${TAF}/phone/claim`)).status).toBe(502);
      w.agents.fail.delete("startRun");
      const again = await w.call("POST", `/v1/tafs/${TAF}/phone/claim`);
      expect([again.status, again.body.code]).toEqual([409, "phone_claim_started"]);
      expect(w.agents.calls.filter((c) => c.startsWith("startRun"))).toHaveLength(1);
    }
  });

  it("starts the claim's run once per proposal: of two presses at once, one run and one 409", async () => {
    const w = world({ connected: true, inForce: true });
    await w.propose();
    await w.call("POST", `/v1/tafs/${TAF}/phone/notice`);
    const [a, b] = await Promise.all([w.call("POST", `/v1/tafs/${TAF}/phone/claim`), w.call("POST", `/v1/tafs/${TAF}/phone/claim`)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect([a.body.code, b.body.code]).toContain("phone_claim_started");
    expect(w.agents.calls.filter((c) => c.startsWith("startRun"))).toHaveLength(1);
  });
});

describe("Coach's taf_phone_line", () => {
  const coachCall = { tenant: "t_desk", coach: "setup-desk", notify: () => ({ url: "https://tafs.example/v1/runs/ended", ref: "r" }) };
  const propose = (w: ReturnType<typeof world>, args: Record<string, unknown> = { taf: TAF, country: "CO", type: "local" }) =>
    coachTool("taf_phone_line", args, coachCall as never, w.deps) as Promise<Record<string, any>>;

  it("proposes the search's first number, says its last four digits only, and claims nothing", async () => {
    const w = world();
    const a = await propose(w);
    expect(a.line).toEqual({ country: "CO", type: "local", last4: "1234", credits_a_month: 2000 });
    expect(JSON.stringify(a)).not.toContain("+5716011234");
    expect(JSON.stringify(a)).not.toContain("5716011234");
    expect((await phoneProposal(w.coach, "t_desk", TAF, NOW))?.number).toBe("+5716011234");
    expect(w.l.calls).toEqual(["search CO local"]);
  });

  it("says the next step as the account's flow has it: one approval where it's on, the notice, the Card and the claim elsewhere", async () => {
    const steps = (await propose(world())).next as string;
    expect(steps).toContain("then claim it; the claim asks them again");
    process.env.TAFS_PHONE_ONE_APPROVAL = "t_desk";
    try {
      const one = (await propose(world())).next as string;
      expect(one).toContain("one approval there confirms the callers' notice and claims the number for this month");
      expect(one).not.toMatch(/asks them again|then claim/);
      expect(one).toContain("nothing is charged until the claim goes through");
    } finally {
      delete process.env.TAFS_PHONE_ONE_APPROVAL;
    }
  });

  it("refuses where phone doors aren't served, a line KIFF doesn't price, a taf with a number, and an empty search", async () => {
    await expect(propose(world({ phone: false }))).rejects.toThrow(/aren't offered here/);
    await expect(propose(world(), { taf: TAF, country: "US", type: "local" })).rejects.toThrow(/no phone line/);
    const has = world();
    await has.doors.put(`t_desk#doors#${TAF}`, { doors: [{ id: "d1", kind: "phone", route: "phone:+5716011234" }] });
    await expect(propose(has)).rejects.toThrow(/has a phone number already/);
    const none = world({ found: [] });
    await expect(propose(none)).rejects.toThrow(/no number free/);
    expect(await phoneProposal(none.coach, "t_desk", TAF, NOW)).toBeUndefined();
  });
});

describe("TAFS_PHONE_TENANTS: phone lines only for the accounts it names", () => {
  it("answers nothing for an account not on the list: no offer, no steps, no notice or claim, and Coach proposes nothing", async () => {
    process.env.TAFS_PHONE_TENANTS = "t_other";
    const w = world({ connected: true, inForce: true });
    await w.propose();
    expect((await w.call("GET", `/v1/tafs/${TAF}/doors`)).body.phone_connect).toBeUndefined();
    expect((await w.call("POST", `/v1/tafs/${TAF}/phone/notice`)).status).toBe(404);
    expect((await w.call("POST", `/v1/tafs/${TAF}/phone/claim`)).status).toBe(404);
    expect((await w.call("GET", `/v1/tafs/${TAF}/phone/available?country=CO&type=local`)).status).toBe(404);
    const coachCall = { tenant: "t_desk", coach: "setup-desk", notify: () => ({ url: "https://tafs.example/v1/runs/ended", ref: "r" }) };
    await expect(coachTool("taf_phone_line", { taf: TAF, country: "CO", type: "local" }, coachCall as never, w.deps)).rejects.toThrow(/aren't offered here/);
    expect(w.agents.calls.filter((c) => c.startsWith("startRun"))).toEqual([]);
  });

  it("reads `on` as every account, and unset or `off` as none", () => {
    for (const [v, want] of [["on", true], ["off", false], ["", false], ["t_a+t_desk", true], ["t_a;t_b", false]] as const) {
      process.env.TAFS_PHONE_TENANTS = v;
      expect(phoneLinesOn("t_desk"), v).toBe(want);
    }
    // A listed id admits that account alone, never one it starts or ends: the whole id, either way round.
    for (const v of ["t_desk2", "t_des", "xt_desk", "t_a+t_desk_b", "t_desk_b;t_a"]) {
      process.env.TAFS_PHONE_TENANTS = v;
      expect(phoneLinesOn("t_desk"), v).toBe(false);
    }
    process.env.TAFS_PHONE_TENANTS = "t_desk";
    for (const t of ["t_desk2", "t_des", "xt_desk", "T_DESK"]) expect(phoneLinesOn(t), t).toBe(false);
    process.env.TAFS_PHONE_TENANTS = "on";
    expect(phoneLinesOn(undefined)).toBe(true);
    process.env.TAFS_PHONE_TENANTS = "t_desk";
    expect(phoneLinesOn(undefined)).toBe(false);
  });
});

describe("a proposed line in Home's Needs you", () => {
  const phoneDoor = (number: string) => ({ doors: [{ id: "phone", kind: "phone", app: "phone", open: true, address: number, route: "r1", keys: [], created: NOW.toISOString(), lineID: "line_1" }] });

  it("lists the line that waits, counted in Needs you, and nothing with no proposal", async () => {
    const w = world();
    expect((await w.call("GET", "/v1/home?can=phone_line")).body.phone_lines).toBeUndefined();
    await w.propose();
    const home = (await w.call("GET", "/v1/home?can=phone_line")).body;
    expect(home.phone_lines).toEqual([expect.objectContaining({ taf: { id: TAF, name: "Desk" }, last4: "1234", route: `taf/${TAF}/setup/starts-when` })]);
    expect(home.needs_you).toMatchObject({ count: 1 });
  });

  it("drops it once the taf has a phone door with that number, and keeps it beside a door with another number", async () => {
    const claimed = world();
    await claimed.propose();
    await claimed.doors.put(doorKeys.doors("t_desk", TAF), phoneDoor("+5716011234"));
    const done = (await claimed.call("GET", "/v1/home?can=phone_line")).body;
    expect(done.phone_lines).toBeUndefined();
    expect(done.needs_you?.count ?? 0).toBe(0);
    const other = world();
    await other.propose();
    await other.doors.put(doorKeys.doors("t_desk", TAF), phoneDoor("+5716015678"));
    expect((await other.call("GET", "/v1/home?can=phone_line")).body.phone_lines).toHaveLength(1);
  });

  it("lists and counts nothing for an app that doesn't say it draws phone lines", async () => {
    const w = world();
    await w.propose();
    const home = (await w.call("GET", "/v1/home")).body;
    expect(home.phone_lines).toBeUndefined();
    expect(home.needs_you?.count ?? 0).toBe(0);
    expect((await w.call("GET", "/v1/home?can=steps,phone_line")).body.phone_lines).toHaveLength(1);
  });

  it("lists nothing once the offer lapsed, where phone lines aren't on for the account, or to someone who doesn't manage the taf", async () => {
    const lapsed = world();
    await lapsed.propose();
    lapsed.deps.now = () => new Date("2026-12-16T10:31:00Z");
    expect((await lapsed.call("GET", "/v1/home?can=phone_line")).body.phone_lines).toBeUndefined();
    const off = world();
    await off.propose();
    process.env.TAFS_PHONE_TENANTS = "t_other";
    expect((await off.call("GET", "/v1/home?can=phone_line")).body.phone_lines).toBeUndefined();
    process.env.TAFS_PHONE_TENANTS = "t_desk";
    const viewer = world();
    await viewer.propose();
    expect((await viewer.call("GET", "/v1/home?can=phone_line", "vi")).body.phone_lines).toBeUndefined();
  });
});

describe("one approval (TAFS_PHONE_ONE_APPROVAL): the sheet, then the claim tafs cloud starts", () => {
  const ONE = "phone-claim-dddd0000000000000000";
  beforeEach(() => { process.env.TAFS_PHONE_ONE_APPROVAL = "t_desk"; });
  afterEach(() => { delete process.env.TAFS_PHONE_ONE_APPROVAL; });

  it("serves the one approve step in place of today's four, with no notice press of its own", async () => {
    const w = world();
    await w.propose();
    const step = (await w.call("GET", `/v1/tafs/${TAF}/doors`)).body.phone_connect;
    expect(step.step).toBe("approve");
    expect(step.line).toMatchObject({ number: "+5716011234", last4: "1234", credits: 2000 });
    expect(step.connect.connections).toHaveLength(2);
    expect(step.draft.cards.map((c: { id: string }) => c.id)).toEqual([ONE, "phone-release-dddd0000000000000000"]);
    expect(step.sign.digest).toMatch(/^[0-9a-f]{64}$/);
    // KIFF worded the Cards over this batch, and its digests are in what is signed.
    expect(w.previews).toEqual([{ connections: step.connect.connections, draft: expect.objectContaining({ agent_id: "agt_desk" }) }]);
    expect(step.cards).toEqual([{ id: "phone-line-dddd0000000000000000", lines: ["KIFF's words"] }]);
    expect(JSON.parse(step.sign.request).draft).toMatchObject({ contract_digest: "cd1", openings_digest: "od1" });
    expect((await w.call("POST", `/v1/tafs/${TAF}/phone/notice`)).status).toBe(409);
  });

  it("starts the claim once KIFF holds the connections and the claim Card for this number, once however often it's pressed", async () => {
    const before = world();
    await before.propose();
    const r0 = await before.call("POST", `/v1/tafs/${TAF}/phone/claim`);
    expect([r0.status, r0.body.code]).toEqual([409, "phone_not_approved"]);
    const other = world({ connected: true, inForce: true, inForceFor: "+5716019999", inForceID: ONE });
    await other.propose();
    expect((await other.call("POST", `/v1/tafs/${TAF}/phone/claim`)).body.code).toBe("phone_not_approved");
    // The claim Card alone isn't the approval: the relay's two connections are in it too.
    const unconnected = world({ inForce: true, inForceID: ONE });
    await unconnected.propose();
    expect((await unconnected.call("POST", `/v1/tafs/${TAF}/phone/claim`)).body.code).toBe("phone_not_approved");
    // A Card signed in the step-by-step flow, under its own id, confirmed no notice with it: never the one approval.
    const stepByStep = world({ connected: true, inForce: true });
    await stepByStep.propose();
    expect((await stepByStep.call("POST", `/v1/tafs/${TAF}/phone/claim`)).body.code).toBe("phone_not_approved");
    expect(await phoneProposal(stepByStep.coach, "t_desk", TAF, NOW)).not.toHaveProperty("notice_v");
    expect([...before.agents.calls, ...other.agents.calls, ...unconnected.agents.calls, ...stepByStep.agents.calls].filter((c) => c.startsWith("startRun"))).toEqual([]);

    const w = world({ connected: true, inForce: true, inForceID: ONE });
    await w.propose();
    const r = await w.call("POST", `/v1/tafs/${TAF}/phone/claim`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(w.agents.saids.at(-1)?.text).toContain("number +5716011234, credits 2000");
    // A re-sent approval (a flaky network) answers what was started, and never starts a second claim.
    const again = await w.call("POST", `/v1/tafs/${TAF}/phone/claim`);
    expect([again.status, again.body.run]).toEqual([200, r.body.run]);
    expect(w.agents.calls.filter((c) => c.startsWith("startRun"))).toHaveLength(1);
    // The notice is recorded as confirmed by that approval, with the version the sheet showed.
    expect(await phoneProposal(w.coach, "t_desk", TAF, NOW)).toMatchObject({ notice_v: 2 });
    expect((await w.call("GET", `/v1/tafs/${TAF}/doors`)).body.phone_connect).toEqual({ step: "claimed", line: expect.objectContaining({ last4: "1234" }) });
  });

  it("records the notice as confirmed at the one approval, never at an earlier press of the step-by-step notice", async () => {
    const w = world({ connected: true, inForce: true, inForceID: ONE });
    await w.propose();
    // Pressed in the step-by-step flow (the earlier notice) before the switch went on for this account.
    await confirmPhoneNotice(w.coach, "t_desk", TAF, new Date("2026-12-16T09:58:00Z"));
    expect((await w.call("POST", `/v1/tafs/${TAF}/phone/claim`)).status).toBe(200);
    expect(await phoneProposal(w.coach, "t_desk", TAF, NOW)).toMatchObject({ notice_v: 2, notice_confirmed: NOW.toISOString() });
  });

  it("says claim_failed once the claim's run ended with no phone door, with no retry; while it runs or waits, claimed", async () => {
    const w = world({ connected: true, inForce: true, inForceID: ONE });
    await w.propose();
    const r = await w.call("POST", `/v1/tafs/${TAF}/phone/claim`);
    const run = w.agents.runs.find((x) => x.id === r.body.run)!;
    for (const status of ["RUNNING", "PAUSED"] as const) {
      run.status = status;
      expect((await w.call("GET", `/v1/tafs/${TAF}/doors`)).body.phone_connect.step).toBe("claimed");
    }
    for (const status of ["COMPLETED", "ERROR", "CANCELLED"] as const) {
      run.status = status;
      const step = (await w.call("GET", `/v1/tafs/${TAF}/doors`)).body.phone_connect;
      expect(step).toEqual({ step: "claim_failed", line: expect.objectContaining({ last4: "1234" }), words: { failed: en.pl_claim_failed } });
    }
    // Pressing the claim again starts nothing: the retry is a new proposal and a new approval.
    await w.call("POST", `/v1/tafs/${TAF}/phone/claim`);
    expect(w.agents.calls.filter((c) => c.startsWith("startRun"))).toHaveLength(1);
    // With the door claimed, phone_connect is gone.
    await w.doors.put(`t_desk#doors#${TAF}`, { doors: [{ id: "d1", kind: "phone", route: "phone:+5716011234" }] });
    expect((await w.call("GET", `/v1/tafs/${TAF}/doors`)).body.phone_connect).toBeUndefined();
  });

  it("leaves today's four steps to every account it doesn't name", async () => {
    process.env.TAFS_PHONE_ONE_APPROVAL = "t_other";
    const w = world();
    await w.propose();
    const step = (await w.call("GET", `/v1/tafs/${TAF}/doors`)).body.phone_connect;
    expect(step.step).toBeUndefined();
    expect(step.notice).toBeTruthy();
  });
});
