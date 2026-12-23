import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { coachTool, type Deps, handle, type Taf } from "../src/cloud/handler.js";
import { type PhoneLines } from "../src/cloud/doors/phone.js";
import { AgentsError } from "../src/cloud/agents.js";
import { asProposed, isPhoneLine, PHONE_LINE_CREDITS, phoneApproveDraft, phoneLinesOn, phoneProposal, proposePhoneLine, relayConnections, signedClaim } from "../src/cloud/doors/phone-connect.js";
import { doorKeys } from "../src/cloud/doors/model.js";
import { en } from "../src/cloud/words/en.js";
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryDoorStore, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

// A phone line proposed, approved and claimed (design/2026-12-15-phone-door.md): tafs cloud picks the number from the
// search, never Coach's words, and answers Coach with the line's Cards to draft; the person approves that draft on the one
// card in the chat; then the taf's run claims the one number the signed Card names. Once, whatever reads or phones come.

const NOW = new Date("2026-12-16T10:00:00Z");
const TAF = "taf-dddd0000000000000000";
const OWNER = { tenant_id: "t_desk", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage"] };
const VIEWER = { ...OWNER, subject: "u_vi", capabilities: ["read"] };
// Manages the taf but may not manage Cards: the approval needs both.
const NO_CARDS = { ...OWNER, subject: "u_mo", capabilities: ["read"], manage: true };
const COACH = "taf-cccc0000000000000000";
const ASK = `/v1/tafs/${COACH}/components/a1/approval`;
const TOOLS = ["phone_number_claim", "phone_number_release"];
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

const LINE = { number: "+5716011234", country: "CO", type: "local", credits: 2000, until: "2026-12-16T10:30:00.000Z" };

describe("the line's two Cards", () => {
  it("allow one claim of that one number, within its month, until the offer ends, and ask before every release", () => {
    expect(phoneApproveDraft(DESK, LINE)).toEqual({
      agent_id: "agt_desk", label: "Desk",
      cards: [
        { id: "phone-claim-dddd0000000000000000", subject: "agt_desk", domain: "gateway", on_exceed: "owner", hold_expiry: "24h", valid_until: LINE.until,
          grants: [{ action: "phone_number_claim", opens: [{ class: "money", within: true }], resources: { parameter: "number", values: ["+5716011234"] },
            per_action_max: [{ quantity: "sum(credits)", max: 2000 }] }],
          // One claim over the Card's whole life, and for no number apart: counted by the number, KIFF would ask again at the claim.
          aggregates: [{ quantity: "count", limit: 1, window: "lifetime" }] },
        { id: "phone-release-dddd0000000000000000", subject: "agt_desk", domain: "gateway", on_exceed: "owner", hold_expiry: "24h",
          grants: [{ action: "phone_number_release", opens: [{ class: "money" }], resources: { parameter: "number", values: ["+5716011234"] } }],
          aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] },
      ],
    });
  });

  it("are read back from a draft as the number and the offer they name", () => {
    expect(signedClaim(phoneApproveDraft(DESK, LINE))).toEqual({ number: "+5716011234", until: LINE.until });
    // The same moment as KIFF writes it, without its milliseconds.
    expect(signedClaim({ cards: [{ ...(phoneApproveDraft(DESK, LINE).cards[0] as object), valid_until: "2026-12-16T10:30:00Z" }] })?.until).toBe(LINE.until);
    expect(signedClaim({ cards: [phoneApproveDraft(DESK, LINE).cards[1]] })).toBeUndefined();
    expect(signedClaim({})).toBeUndefined();
  });
});

/** The line's draft as KIFF answers it (kiff/cloud at d80521b, in English): its Cards, and the lines its person reads. */
const byKIFF = () => JSON.parse(readFileSync(new URL("./fixtures/kiff-phone-draft.json", import.meta.url), "utf8")) as { cards: Array<Record<string, any>>; category_lines: Array<{ group: string; category: string; words: string }> };
const shownByKIFF = () => byKIFF().cards;

describe("a draft that is the line as it was proposed", () => {
  const draft = (cards: unknown[], over: object = {}) => ({ agent: "agt_desk", cards, ...over });

  it("is known by a phone tool on any of its Cards, whatever else it holds", () => {
    expect(isPhoneLine(draft(shownByKIFF()))).toBe(true);
    expect(isPhoneLine(draft([{ id: "c1", grants: [{ action: "read_mail" }] }, shownByKIFF()[1]]))).toBe(true);
    expect(isPhoneLine(draft([{ id: "c1", grants: [{ action: "read_mail" }] }]))).toBe(false);
    expect(isPhoneLine(draft([]))).toBe(false);
    expect(isPhoneLine(undefined)).toBe(false);
  });

  it("is so with what KIFF writes beside a term, in either order of the Cards", () => {
    expect(asProposed(draft(shownByKIFF()), DESK, LINE)).toBe(true);
    expect(asProposed(draft(shownByKIFF().reverse()), DESK, LINE)).toBe(true);
  });

  it("isn't with any one term moved", () => {
    const moved: Array<[string, (c: Array<Record<string, any>>) => unknown[]]> = [
      ["the number", ([a, b]) => [{ ...a, grants: [{ ...a!.grants[0], resources: { parameter: "number", values: ["+5716019999"] } }] }, b]],
      ["a second number", ([a, b]) => [{ ...a, grants: [{ ...a!.grants[0], resources: { parameter: "number", values: ["+5716011234", "+5716019999"] } }] }, b]],
      ["the month", ([a, b]) => [{ ...a, grants: [{ ...a!.grants[0], per_action_max: [{ quantity: "sum(credits)", max: 5000 }] }] }, b]],
      ["no month at all", ([a, b]) => [{ ...a, grants: [{ ...a!.grants[0], per_action_max: [] }] }, b]],
      ["the end of the offer", ([a, b]) => [{ ...a, valid_until: "2027-12-16T10:30:00Z" }, b]],
      ["how many claims", ([a, b]) => [{ ...a, aggregates: [{ ...a!.aggregates[0], limit: 2 }] }, b]],
      ["how long the one claim holds", ([a, b]) => [{ ...a, aggregates: [{ ...a!.aggregates[0], window: "calendar_day" }] }, b]],
      ["counted for each number", ([a, b]) => [{ ...a, aggregates: [{ ...a!.aggregates[0], per: "number" }] }, b]],
      ["a ceiling that isn't KIFF's", ([a, b]) => [{ ...a, aggregates: [...a!.aggregates, { quantity: "count", limit: 5, window: "calendar_day" }] }, b]],
      ["refused in place of asked", ([a, b]) => [{ ...a, on_exceed: "refuse" }, b]],
      ["a release that isn't asked", ([a, b]) => [a, { ...b, grants: [{ ...b!.grants[0], opens: [{ class: "money", within: true }] }] }]],
      ["another tool on the claim Card", ([a, b]) => [{ ...a, grants: [...a!.grants, { action: "send_mail" }] }, b]],
      ["another agent's Card", ([a, b]) => [{ ...a, subject: "agt_other" }, b]],
      ["the release Card left out", ([a]) => [a]],
      ["a third Card", ([a, b]) => [a, b, { id: "c1", subject: "agt_desk", grants: [{ action: "send_mail" }], aggregates: [] }]],
    ];
    for (const [what, move] of moved) expect(asProposed(draft(move(shownByKIFF())), DESK, LINE), what).toBe(false);
    expect(asProposed(draft(shownByKIFF(), { agent: "agt_other" }), DESK, LINE)).toBe(false);
    expect(asProposed(draft(shownByKIFF(), { retires: true }), DESK, LINE)).toBe(false);
    expect(asProposed(draft(shownByKIFF(), { job: { connects: ["g_1"] } }), DESK, LINE)).toBe(false);
  });
});

describe("the relay's two tools, connected after the yes", () => {
  it("as KIFF names them, at this server, in verify mode, the claim's credits declared", () => {
    expect(relayConnections(RELAY, [])).toEqual([
      { name: "phone_number_claim", url: RELAY, tool: "phone_number_claim", mode: "verify", audience: RELAY, control: true,
        idempotency_argument: "op", resource_argument: "number", amount_argument: "credits", amount_unit: "credits" },
      { name: "phone_number_release", url: RELAY, tool: "phone_number_release", mode: "verify", audience: RELAY, control: true,
        idempotency_argument: "op", resource_argument: "number" },
    ]);
    // A same-named connection at another server isn't this relay.
    expect(relayConnections(RELAY, [{ name: "phone_number_claim", url: "https://other.example/mcp" }, { name: "phone_number_release", url: RELAY }])).toEqual([expect.objectContaining({ name: "phone_number_claim" })]);
    expect(relayConnections(RELAY, [{ name: "phone_number_claim", url: RELAY }, { name: "phone_number_release", url: RELAY }])).toEqual([]);
  });
});

type Shown = { component: { id?: string; grant?: string; title?: string; text?: string; draft_version?: string; signs?: { card: boolean; takes?: string; words?: string } }; answer?: { state: string; words?: string; answer?: string } };
interface Opts { phone?: boolean; connected?: boolean; consent?: boolean; found?: string[] }

/** Desk, a taf of Ana's at work, and her chat with Coach, whose card a1 is the approval of the line's draft drf_1. */
async function world(opts: Opts = {}) {
  let clock = NOW;
  const now = () => clock;
  const l = lines(opts.found);
  const tafs = memoryTafs();
  tafs.held.set(`t_desk#${TAF}`, { id: TAF, name: "Desk", job: "custom", kiffAgent: "agt_desk", nameClaim: "c", created: "2026-12-15T09:00:00Z" } as Taf);
  tafs.held.set(`t_desk#${COACH}`, { id: COACH, name: "Coach", job: "setup", kiffAgent: "setup-desk", nameClaim: "s", created: "2026-12-14T09:00:00Z" } as Taf);
  const agents = fakeAgents(now);
  await agents.api.putAgent("t_desk", TAF, {} as never);
  await agents.api.putAgent("t_desk", COACH, {} as never);
  agents.access.set("u_ana", { cards_manage: true });
  const run = await agents.api.startRun("t_desk", COACH, "A number people can call", { requester: { kind: "member", id: "u_ana" } });
  const stored = agents.runs.find((r) => r.id === run.id)!;
  agents.ask(stored, { type: "approval", id: "a1", draft: "drf_1", title: "Coach's title", text: "Coach's own words" });
  agents.calls.length = 0;
  const coach = memoryCoach(now);
  const byToken: Record<string, object> = { ana: OWNER, vi: VIEWER, mo: NO_CARDS };
  /** KIFF as the test sets it: the draft, the Card in force once approved, and the relay's tools. */
  const kiff = {
    draft: { status: "draft", version: "v1", agent_id: "agt_desk", label: "Desk", ...(byKIFF() as object), confirm_key: "critical" } as Record<string, unknown>,
    inForce: undefined as string | undefined, active: true, tools: opts.connected ? [...TOOLS] : [] as string[],
    connects: [] as unknown[], connectDown: 0, passkey: false, role: undefined as string[] | undefined, manages: true,
  };
  const issue = (number = LINE.number) => { kiff.draft = { ...kiff.draft, status: "confirmed" }; kiff.inForce = number; };
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  const fetch = (async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith("https://planque.test/")) return ok({ grants: [] });
    const me = byToken[String((init?.headers as Record<string, string>).authorization).replace("Bearer ", "")] as { manage?: boolean; capabilities: string[] } | undefined;
    if (!me) return new Response("{}", { status: 401 });
    if (u.endsWith("/v1/me/access")) return ok({ agents: { agt_desk: { use: true, oversee: false, manage: kiff.manages && (me.manage ?? me.capabilities.includes("cards.manage")) }, "setup-desk": { use: true, oversee: false, manage: true } } });
    if (u.endsWith("/v1/connections/coach")) {
      if (kiff.connectDown) return new Response("{}", { status: kiff.connectDown });
      const asked = (JSON.parse(String(init?.body)) as { connections: Array<{ name: string }> }).connections;
      kiff.connects.push(asked);
      kiff.tools.push(...asked.map((c) => c.name));
      return ok({});
    }
    if (u.endsWith("/v1/connections")) return ok({ connections: kiff.tools.map((name) => ({ name, url: RELAY })) });
    if (u.endsWith("/v1/me/mandates")) {
      return ok({ mandates: kiff.inForce ? [{ id: "phone-claim-dddd0000000000000000", active: kiff.active,
        grants: [{ action: "phone_number_claim", resources: { parameter: "number", values: [kiff.inForce] } }] }] : [] });
    }
    if (u.endsWith("/v1/me/agent-drafts/drf_1")) return ok({ id: "drf_1", ...kiff.draft });
    if (u.endsWith("/v1/me/device-signature")) return ok({ signed: true, grant: "dg_1", grant_until: "2026-12-16T10:01:30Z", key: "critical" });
    if (u.includes("/v1/me/agents")) return ok({ agents: [] });
    if (u.endsWith("/v1/me")) return ok({ ...me, ...(kiff.passkey ? { approval_mode: "passkey" } : {}), ...(kiff.role ? { capabilities: kiff.role } : {}) });
    return new Response("{}", { status: 404 });
  }) as typeof globalThis.fetch;
  const doors = memoryDoorStore(now);
  const deps = {
    agents: agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs, names: memoryNames(), slots: memorySlots(),
    claims: memoryClaims(), removals: memoryRemovals(), archived: memoryArchived(), coach, fetch, now, planqueBase: "https://planque.test", kiffBase: "https://api.test",
    ...(opts.consent ? { aiConsent: true } : {}),
    doors: { store: doors, secrets: { get: async () => undefined, put: async () => undefined, remove: async () => undefined },
      config: async () => ({ publicURL: "https://tafs.example", secretsPrefix: "", ...(opts.phone === false ? {} : { phone: l }) }) },
  } as unknown as Deps;
  const call = async (method: string, path: string, token = "ana", body: unknown = {}, headers: Record<string, string> = {}) => {
    const [rawPath, rawQueryString] = path.split("?");
    const r = await handle({ rawPath, ...(rawQueryString ? { rawQueryString } : {}), requestContext: { http: { method } }, body: method === "POST" ? JSON.stringify(body) : undefined,
      headers: { authorization: `Bearer ${token}`, host: "tafs.example", "planque-device-signature": "t=1,v1=synthetic,d=dev_1", ...headers } }, deps);
    return { status: r.statusCode, body: JSON.parse(r.body || "{}") as Record<string, any> };
  };
  /** The chat as an app that draws KIFF's lines on a card with no app reads it. */
  const read = async (can = "no_app_cards", token = "ana") =>
    ((await call("GET", `/v1/tafs/${COACH}/conversation?can=${can}`, token)).body.components as Shown[]).find((c) => c.component.id === "a1")!;
  /** The chat's next read, once the one before let go of the approval (settleOnRead). */
  const next = () => { clock = new Date(clock.getTime() + 10_000); return read(); };
  const tap = (token = "ana") => call("POST", ASK, token, { draft: "drf_1", shown_draft: "v1" });
  const report = (id: string) => call("POST", `${ASK}/${id}`, "ana", { result: "confirmed" }, { "kiff-device-signature": "t=2026-12-16T10:00:30Z,v1=sig" });
  return {
    l, coach, agents, call, doors, deps, tafs, kiff, issue, read, next, tap, report, at: (d: string) => { clock = new Date(d); },
    propose: () => proposePhoneLine({ lines: l, store: coach, now }, "t_desk", TAF, "CO", "local"),
    told: () => (stored.requirements ?? []).find((q) => (q.input as { id?: string }).id === "a1")?.result as { answer?: string } | undefined,
    claims: () => agents.calls.filter((c) => c.startsWith("startRun")),
    /** The claim's own run, once started, and how it ended. */
    ended: (status: string) => { agents.runs.find((r) => r.id !== stored.id)!.status = status as never; },
    claimed: (number = LINE.number) => doors.put(doorKeys.doors("t_desk", TAF), { doors: [{ id: "phone", kind: "phone", app: "phone", open: true, address: number, route: "r1", keys: [], created: NOW.toISOString(), lineID: "line_1" }] }),
  };
}

describe("the line's card in the chat", () => {
  it("is signed whole, over KIFF's draft at its version, with the fingerprint, and says nothing of Coach's or of ours", async () => {
    const w = await world();
    await w.propose();
    const c = await w.read();
    expect(c.component).toEqual({ type: "approval", id: "a1", draft: "drf_1", draft_version: "v1", title: en.approval_no_app_title("Desk"), waits: "owner", signs: { card: true, takes: "fingerprint" } });
    expect(c.answer).toBeUndefined();
    const r = await w.tap();
    expect(r.body).toMatchObject({ outcome: "sign", ask: { step: "cards", message: "tafs.cards.v1|t_desk|drf_1|v1", key: "critical", kiff: { draft: "drf_1", version: "v1" } } });
    expect(w.claims()).toEqual([]);
  });

  it("is served as the shared table's rows have it, over KIFF's lines in the person's own language (vectors/cards-for-the-phone.json)", async () => {
    const table = JSON.parse(readFileSync(new URL("../../vectors/cards-for-the-phone.json", import.meta.url), "utf8")) as { cards: Array<{ name: string; asks: string | null; thread: Array<{ component: object }>; draft: Record<string, unknown> | null }> };
    const rowOf = (n: string) => table.cards.find((r) => r.name.startsWith(`${n} `))!;
    expect(rowOf("N5").draft).toMatchObject(byKIFF());
    // N6's line stands in a group no app draws yet: tafs cloud serves the card all the same, and the app that can't place it offers no Approve.
    for (const [name, lang, asks] of [["N5", "en", "card"], ["N6", "en", null], ["N7", "de", "card"]] as const) {
      const row = rowOf(name);
      expect(row.asks, name).toBe(asks);
      const w = await world();
      await w.propose();
      w.kiff.draft = { ...w.kiff.draft, ...row.draft, id: "drf_1" };
      const r = await w.call("GET", `/v1/tafs/${COACH}/conversation?can=no_app_cards`, "ana", {}, { "accept-language": lang });
      const c = (r.body.components as Shown[]).find((x) => x.component.id === "a1")!;
      expect({ ...c.component, id: "ap1", draft: "d_1" }, name).toEqual(row.thread[0]!.component);
    }
  });

  it("offers nothing to sign, in words that say why, where the person couldn't read or sign it here", async () => {
    const cases: Array<[string, string, (w: Awaited<ReturnType<typeof world>>) => void, string?]> = [
      ["an app that doesn't draw KIFF's lines", en.approval_update_app, () => undefined, "steps"],
      ["a session that approves with a passkey", en.approval_on_phone, (w) => { w.kiff.passkey = true; }],
    ];
    for (const [what, words, set, can] of cases) {
      const w = await world();
      await w.propose();
      set(w);
      const c = await w.read(can);
      expect(c.component.signs, what).toEqual({ card: false, takes: "none", words });
      expect(c.component.text, what).toBeUndefined();
      expect(c.answer, what).toBeUndefined();
      expect(w.told(), what).toBeUndefined();
    }
  });

  it("is told to Coach before anyone taps, once the offer ended or a term isn't the proposal's", async () => {
    const lapsed = await world();
    await lapsed.propose();
    lapsed.at("2026-12-16T10:30:00Z");
    const gone = await lapsed.read();
    expect(gone.component.signs).toBeUndefined();
    expect(gone.answer).toMatchObject({ state: "answered" });
    expect(lapsed.told()?.answer).toMatch(/^failed: the number's offer ended before it was approved/);
    const moved = await world();
    await moved.propose();
    const cards = shownByKIFF();
    cards[0]!.grants[0].per_action_max[0].max = 5000;
    moved.kiff.draft.cards = cards;
    expect((await moved.read()).answer).toMatchObject({ state: "answered" });
    expect(moved.told()?.answer).toMatch(/^failed: this draft isn't the phone line as it was proposed/);
    expect([...lapsed.claims(), ...moved.claims()]).toEqual([]);
  });

  it("is drafted again, and never signed, with a term none of KIFF's lines says", async () => {
    const all = byKIFF().category_lines;
    const without = (words: RegExp) => all.filter((l) => !words.test(l.words));
    const cases: Array<[string, unknown]> = [
      // KIFF draws no lines for a draft made under the callers' notice as it was, and confirms none.
      ["none", undefined], ["the callers' notice", without(/^Callers must be told/)], ["the number and its month", without(/^\+5716011234: 2,000 credits/)],
      ["the release", without(/^Giving /)], ["a group", all.map(({ group: _group, ...l }) => l)],
    ];
    for (const [what, category_lines] of cases) {
      const w = await world();
      await w.propose();
      w.kiff.draft = { ...w.kiff.draft, category_lines };
      const c = await w.read();
      expect(c.answer, what).toMatchObject({ state: "answered", words: expect.stringContaining(en.approval_card_unworded) });
      expect(c.component.signs, what).toBeUndefined();
      expect(w.told()?.answer, what).toMatch(/^failed: KIFF drew no lines for some of this draft/);
      expect((await w.tap()).body.outcome, what).not.toBe("sign");
      expect(w.claims(), what).toEqual([]);
    }
  });

  it("a tap signs nothing for a line proposed again since, and none for a person who no longer manages the taf", async () => {
    const again = await world();
    await again.propose();
    again.at("2026-12-16T10:05:00Z");
    await again.propose();
    const r = await again.tap();
    expect(r.body).toMatchObject({ outcome: "answered", answer: expect.stringMatching(/isn't the phone line as it was proposed/) });
    expect(r.body.ask).toBeUndefined();
    const other = await world();
    await other.propose();
    other.kiff.manages = false;
    const theirs = await other.tap();
    expect(theirs.body).toMatchObject({ outcome: "answered", answer: expect.stringMatching(/phone numbers aren't offered for this draft's taf/) });
    expect(theirs.body.ask).toBeUndefined();
  });

  it("a tap where phone lines aren't this account's any more signs nothing", async () => {
    const w = await world();
    await w.propose();
    process.env.TAFS_PHONE_TENANTS = "t_other";
    const r = await w.tap();
    expect(r.body).toMatchObject({ outcome: "answered", answer: expect.stringMatching(/aren't offered for this draft's taf/) });
    expect(r.body.ask).toBeUndefined();
  });
});

describe("the claim, after the one yes", () => {
  /** The line approved in KIFF, its card's ask still open. */
  const approved = async (opts: Opts = {}, number?: string) => {
    const w = await world(opts);
    await w.propose();
    const id = String((await w.tap()).body.ask.id);
    w.issue(number);
    return { w, id };
  };
  const CLAIM = `startRun ${TAF} new only={"tools":["phone_number_claim"]}`;

  it("connects the relay's two tools, starts the taf's one run with that one tool, and is approved once the number is the taf's", async () => {
    const { w, id } = await approved();
    const r = await w.report(id);
    expect([r.status, r.body.code, r.body.error]).toEqual([409, "sign_in_not_confirmed", en.pl_claiming("1234")]);
    expect(w.kiff.connects).toEqual([relayConnections(RELAY, [])]);
    expect(w.claims()).toEqual([CLAIM]);
    expect(w.agents.saids.at(-1)?.text).toContain("number +5716011234, credits 2000");
    // The claim itself is KIFF's to allow and the relay's to make: nothing reached Amazon Connect from here.
    expect(w.l.calls).toEqual(["search CO local"]);
    // Read while it runs: the card says which number, by its last digits, and offers nothing.
    const during = await w.read();
    expect(during.component).toMatchObject({ title: en.pl_claiming("1234"), signs: { card: false, takes: "none", words: en.pl_claiming("1234") } });
    expect(during.answer).toBeUndefined();
    expect(w.told()).toBeUndefined();
    await w.claimed();
    const done = await w.next();
    expect(done.answer).toMatchObject({ state: "answered", answer: "approved" });
    expect(w.told()?.answer).toBe("approved");
    expect(w.claims()).toEqual([CLAIM]);
  });

  it("goes on from the chat's next read when the phone's report never came", async () => {
    const { w } = await approved();
    expect((await w.read()).component.signs?.words).toBe(en.pl_claiming("1234"));
    expect(w.claims()).toEqual([CLAIM]);
    // For a person who manages Cards: once that's taken from them, their read starts nothing.
    const viewed = await approved();
    viewed.w.kiff.role = ["read"];
    expect((await viewed.w.read()).component.signs?.card).toBe(false);
    expect(viewed.w.claims()).toEqual([]);
  });

  it("is started once, whatever reads and reports come at once", async () => {
    const { w, id } = await approved();
    await Promise.all([w.read(), w.report(id), w.read()]);
    await w.next();
    await w.report(id);
    expect(w.claims()).toEqual([CLAIM]);
    expect(w.kiff.connects.length).toBeLessThanOrEqual(2);
  });

  it("waits while KIFF holds no Card in force for that very number", async () => {
    for (const set of [(w: Awaited<ReturnType<typeof world>>) => { w.kiff.inForce = undefined; }, (w: Awaited<ReturnType<typeof world>>) => { w.kiff.active = false; },
      (w: Awaited<ReturnType<typeof world>>) => { w.kiff.inForce = "+5716019999"; }]) {
      const { w } = await approved();
      set(w);
      expect((await w.read()).component.signs?.words).toBe(en.pl_claiming("1234"));
      expect(w.claims()).toEqual([]);
      expect(w.kiff.connects).toEqual([]);
    }
  });

  it("starts nothing while the relay's tools can't be connected, and goes on at the next read once they are", async () => {
    const { w } = await approved();
    w.kiff.connectDown = 503;
    await w.read();
    expect(w.claims()).toEqual([]);
    w.kiff.connectDown = 0;
    await w.next();
    expect(w.claims()).toEqual([CLAIM]);
  });

  it("starts again after kiff/agents refused its run, and never after one that may have started", async () => {
    const refused = await approved();
    refused.w.agents.fail.set("startRun", new AgentsError(429, "too many runs", undefined, "rate_limited"));
    await refused.w.read();
    refused.w.agents.fail.delete("startRun");
    await refused.w.next();
    await refused.w.next();
    expect(refused.w.claims()).toHaveLength(2);
    expect(refused.w.agents.runs).toHaveLength(2);
    for (const fail of [new Error("connection dropped"), new AgentsError(503, "unavailable")]) {
      const { w } = await approved();
      w.agents.fail.set("startRun", fail);
      await w.read();
      w.agents.fail.delete("startRun");
      await w.next();
      expect(w.claims()).toHaveLength(1);
    }
  });

  it("says it didn't go through once its run ended with no number, and Coach hears that nothing was charged", async () => {
    for (const status of ["COMPLETED", "ERROR", "CANCELLED"]) {
      const { w } = await approved();
      await w.read();
      w.ended("RUNNING");
      expect((await w.next()).answer, status).toBeUndefined();
      w.ended(status);
      const c = await w.next();
      expect(c.answer, status).toMatchObject({ state: "answered", words: expect.stringContaining(en.pl_claim_failed) });
      expect(w.told()?.answer, status).toMatch(/^failed: the number couldn't be claimed, and nothing was charged/);
      expect(w.claims(), status).toHaveLength(1);
    }
  });

  it("ends with the offer when no claim ever started, and a number already the taf's is never claimed again", async () => {
    const { w } = await approved();
    w.at("2026-12-16T10:30:00Z");
    expect((await w.read()).answer).toMatchObject({ words: expect.stringContaining(en.pl_lapsed) });
    expect(w.told()?.answer).toMatch(/^failed: the number's offer ended before it was claimed, and nothing was charged/);
    expect(w.claims()).toEqual([]);
    const has = await approved();
    await has.w.claimed();
    expect((await has.w.report(has.id)).body.answer).toBe("approved");
    expect(has.w.claims()).toEqual([]);
  });

  it("starts no run for a taf that waits for its Start", async () => {
    const { w } = await approved();
    const taf = w.tafs.held.get(`t_desk#${TAF}`)!;
    w.tafs.held.set(`t_desk#${TAF}`, { ...taf, waits: true });
    await w.read();
    expect(w.claims()).toEqual([]);
  });
});

describe("Coach's taf_phone_line", () => {
  const coachCall = { tenant: "t_desk", coach: "setup-desk", notify: () => ({ url: "https://tafs.example/v1/runs/ended", ref: "r" }) };
  const propose = (w: Awaited<ReturnType<typeof world>>, args: Record<string, unknown> = { taf: TAF, country: "CO", type: "local" }) =>
    coachTool("taf_phone_line", args, coachCall as never, w.deps) as Promise<Record<string, any>>;

  it("proposes the search's first number, answers its Cards to draft, and claims nothing", async () => {
    const w = await world();
    const { draft, ...a } = await propose(w);
    expect(a.line).toEqual({ country: "CO", type: "local", last4: "1234", credits_a_month: 2000 });
    // The number whole is in the Cards to draft, and nowhere Coach would read it out from.
    expect(JSON.stringify(a)).not.toContain("5716011234");
    expect(draft).toEqual(phoneApproveDraft(DESK, LINE));
    expect((await phoneProposal(w.coach, "t_desk", TAF, NOW))?.number).toBe("+5716011234");
    expect(w.l.calls).toEqual(["search CO local"]);
  });

  it("refuses a taf that waits for its Start, and one whose runs have no AI consent, before anyone reads a card", async () => {
    const waits = await world();
    waits.tafs.held.set(`t_desk#${TAF}`, { ...waits.tafs.held.get(`t_desk#${TAF}`)!, waits: true });
    await expect(propose(waits)).rejects.toThrow(/hasn't been started yet/);
    const paused = await world({ consent: true });
    await expect(propose(paused)).rejects.toThrow(/is paused/);
    expect([...waits.l.calls, ...paused.l.calls]).toEqual([]);
  });

  it("refuses where phone doors aren't served, a line KIFF doesn't price, a taf with a number, and an empty search", async () => {
    await expect(propose(await world({ phone: false }))).rejects.toThrow(/aren't offered here/);
    await expect(propose(await world(), { taf: TAF, country: "US", type: "local" })).rejects.toThrow(/no phone line/);
    const has = await world();
    await has.doors.put(`t_desk#doors#${TAF}`, { doors: [{ id: "d1", kind: "phone", route: "phone:+5716011234" }] });
    await expect(propose(has)).rejects.toThrow(/has a phone number already/);
    const none = await world({ found: [] });
    await expect(propose(none)).rejects.toThrow(/no number free/);
    expect(await phoneProposal(none.coach, "t_desk", TAF, NOW)).toBeUndefined();
  });
});

describe("TAFS_PHONE_TENANTS: phone lines only for the accounts it names", () => {
  it("answers nothing for an account not on the list: no search, and Coach proposes nothing", async () => {
    process.env.TAFS_PHONE_TENANTS = "t_other";
    const w = await world();
    await w.propose();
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
