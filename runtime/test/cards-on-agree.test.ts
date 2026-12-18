import { describe, expect, it } from "vitest";
import { briefOf, builtDraftRequest, cardsFor, lookupsCardID, withBuilt, type BriefGrant } from "../src/cloud/cards.js";
import { briefAtApproval, builtAtApproval, moneyLookupsOff, type ApprovalGrant, type DecideContext } from "../src/cloud/approval.js";
import { cardsFromRules, type AgreedRule, type RulesAgreement } from "../src/cloud/rules.js";

// The Eval's Setup (run 50168392323): a refund write, a plain read and the charge lookup, on planque's managed Stripe.
const AGENT = "refunds-x";
const GRANT: BriefGrant = { id: "grt_k3zz0001", request: { agent: AGENT, tools: [
  { tool: "create_refund", name: "create_refund_k3zz" },
  { tool: "list_charges", name: "list_charges_k3zz", read_only: true },
  { tool: "stripe_api_read", name: "read_charge_k3zz", read_only: true },
] } };
// KIFF's served classes, by each tool's KIFF name.
const CLASSES = new Map([["create_refund_k3zz", "money"], ["list_charges_k3zz", "read"], ["read_charge_k3zz", "money"]]);
const RULES: AgreedRule[] = [
  { tool: "create_refund", over: "refuse", limits: [{ quantity: "sum(amount)", window: "call", limit: 5000 }, { quantity: "sum(amount)", window: "calendar_day", limit: 20000 }] },
  { tool: "list_charges", over: "refuse" },
];

describe("the brief tafs cloud builds from on Agree (briefOf), and the built Cards in place of Coach's (withBuilt)", () => {
  it("reads each tool with planque's marks, its own grant's suffix and KIFF's class, and builds what cardsFromRules builds", () => {
    const brief = briefOf(AGENT, [GRANT], CLASSES, RULES);
    expect(brief.tools).toEqual([
      { name: "create_refund_k3zz", readOnly: false, kiffClass: "money", suffix: "_k3zz" },
      { name: "list_charges_k3zz", readOnly: true, kiffClass: "read", suffix: "_k3zz" },
      { name: "read_charge_k3zz", readOnly: true, kiffClass: "money", suffix: "_k3zz" },
    ]);
    const built = cardsFor(brief);
    const pair = (cardsFromRules([GRANT as unknown as ApprovalGrant], RULES, AGENT)[0] as { cards: unknown[] }).cards;
    expect(built.slice(0, pair.length)).toEqual(pair);
    expect(built.map((c) => c.id)).toContain(lookupsCardID(AGENT));
  });

  it("takes no tool for a lookup or a write by its name: a tool KIFF served no class for has none", () => {
    const brief = briefOf(AGENT, [GRANT], new Map([["create_refund_k3zz", "money"]]), RULES);
    expect(brief.tools.find((t) => t.name === "read_charge_k3zz")).not.toHaveProperty("kiffClass");
    expect(cardsFor(brief).map((c) => c.id)).not.toContain(lookupsCardID(AGENT));
  });

  it("keeps planque's setup-read mark, and reads a tool on two grants once", () => {
    const setup: BriefGrant = { id: "grt_aaaa0001", request: { tools: [{ name: "whoami_aaaa", read_only: true, setup_reads: true }, { name: "create_refund_k3zz" }] } };
    const brief = briefOf(AGENT, [GRANT, setup], CLASSES, RULES);
    expect(brief.tools.map((t) => t.name)).toEqual(["create_refund_k3zz", "list_charges_k3zz", "read_charge_k3zz", "whoami_aaaa"]);
    expect(brief.tools.at(-1)).toMatchObject({ setupReads: true, suffix: "_aaaa" });
  });

  it("puts the built Cards in place of Coach's, never beside: the Eval's third draft then passes the lookup check", () => {
    // Coach's draft in run 50168392323: the lookup beside list_charges on the reads' Card, the refund on its own.
    const reads = { id: "c1", subject: AGENT, on_exceed: "refuse", grants: [{ action: "read_charge_k3zz" }, { action: "list_charges_k3zz" }], aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] };
    const refund = { id: "c2", subject: AGENT, on_exceed: "refuse", grants: [{ action: "create_refund_k3zz" }], aggregates: [{ quantity: "sum(amount)", limit: 20000, window: "calendar_day" }] };
    const built = cardsFor(briefOf(AGENT, [GRANT], CLASSES, RULES));
    const set = withBuilt([reads, refund], built) as Array<{ id: string; grants: Array<{ action: string }> }>;
    // The reads' Card keeps list_charges alone; Coach's refund Card is gone, the built pair holds it; the lookups' Card is built.
    expect(set.find((c) => c.id === "c1")!.grants).toEqual([{ action: "list_charges_k3zz" }]);
    expect(set.find((c) => c.id === "c2")).toBeUndefined();
    expect(set.filter((c) => c.grants.some((g) => g.action === "read_charge_k3zz")).map((c) => c.id)).toEqual([lookupsCardID(AGENT)]);
    // As KIFF's draft view shows each grant's class to the lookup check.
    const shown = set.map((c) => ({ ...c, grants: c.grants.map((g) => ({ ...g, tool_class: CLASSES.get(g.action) })) }));
    const grants = [{ id: GRANT.id, status: "connected", digest: "d", request: { tools: GRANT.request.tools } }] as unknown as ApprovalGrant[];
    expect(moneyLookupsOff(shown, grants)).toBeUndefined();
    // Beside instead of in place: the leftover lookup on the reads' Card is refused (its opening, then shared).
    const beside = [reads, refund, ...built].map((c) => ({ ...c, grants: (c as typeof reads).grants.map((g) => ({ ...g, tool_class: CLASSES.get(g.action) })) }));
    expect(["opens", "shared"]).toContain(moneyLookupsOff(beside, grants)?.kind);
  });
});

describe("the brief read at the approval (briefAtApproval), where the phone's proof is", () => {
  const OTHER: BriefGrant = { id: "grt_q9yy0002", request: { agent: "invoices-y", tools: [{ tool: "create_invoice", name: "create_invoice_q9yy" }] } };
  const conns = [{ name: "create_refund_k3zz", class: "money" }, { name: "list_charges_k3zz", class: "read" }, { name: "read_charge_k3zz", class: "money" },
    { name: "create_invoice_q9yy", class: "money" }];
  const ctxOf = (agreement: () => Promise<RulesAgreement>, list: unknown = { connections: conns }): DecideContext => ({
    tenant: "t", taf: "", component: "", token: "tok", proof: "p", store: {} as DecideContext["store"], planqueBase: "", kiffGateway: "https://gw.test",
    now: new Date(0), newID: () => "", rulesAgreement: agreement,
    fetch: (async (url: string) => (String(url).endsWith("/v1/connections") && list ? new Response(JSON.stringify(list), { status: 200 }) : new Response("{}", { status: 503 }))) as DecideContext["fetch"],
  });
  const agreed = async (): Promise<RulesAgreement> => ({ state: "agreed", notice: "n1", rules: RULES, text: "", connection: [] });

  it("builds from the taf's own grants, KIFF's served classes and the agreed rules: what briefOf builds", async () => {
    const brief = await briefAtApproval(ctxOf(agreed), [GRANT, OTHER] as unknown as ApprovalGrant[], AGENT);
    expect(brief).toEqual(briefOf(AGENT, [GRANT], CLASSES, RULES));
  });

  it("builds nothing before the rules are agreed, and never from a guess: an unread chat or class list says unread", async () => {
    expect(await briefAtApproval(ctxOf(async () => ({ state: "none" })), [GRANT] as unknown as ApprovalGrant[], AGENT)).toBeUndefined();
    expect(await briefAtApproval(ctxOf(async () => ({ state: "unagreed", notice: "n1" })), [GRANT] as unknown as ApprovalGrant[], AGENT)).toBeUndefined();
    expect(await briefAtApproval(ctxOf(async () => { throw new Error("down"); }), [GRANT] as unknown as ApprovalGrant[], AGENT)).toBe("unread");
    expect(await briefAtApproval(ctxOf(agreed, null), [GRANT] as unknown as ApprovalGrant[], AGENT)).toBe("unread");
  });
});

describe("the Card set built at the approval (builtAtApproval)", () => {
  const conns = [{ name: "create_refund_k3zz", class: "money" }, { name: "list_charges_k3zz", class: "read" }, { name: "read_charge_k3zz", class: "money" }];
  const ctxWith = (rules: AgreedRule[]): DecideContext => ({
    tenant: "t", taf: "", component: "", token: "tok", proof: "p", store: {} as DecideContext["store"], planqueBase: "", kiffGateway: "https://gw.test",
    now: new Date(0), newID: () => "", rulesAgreement: async () => ({ state: "agreed", notice: "n1", rules, text: "", connection: [] }),
    fetch: (async (url: string) => (String(url).endsWith("/v1/connections") ? new Response(JSON.stringify({ connections: conns }), { status: 200 }) : new Response("{}", { status: 503 }))) as DecideContext["fetch"],
  });
  const drafted = [{ id: "coach-1", subject: AGENT, on_exceed: "refuse", grants: [{ action: "create_refund_k3zz" }, { action: "list_charges_k3zz" }], aggregates: [] }];

  it("is the built Cards in place of the ones Coach drafted over the same tools", async () => {
    const out = await builtAtApproval(ctxWith(RULES), [GRANT] as unknown as ApprovalGrant[], AGENT, drafted);
    expect(out).toEqual({ cards: withBuilt(drafted, cardsFor(briefOf(AGENT, [GRANT], CLASSES, RULES))) });
  });

  it("asks the owner, never builds a guess, when the agreed figures give a money write no Card", async () => {
    const out = await builtAtApproval(ctxWith([{ tool: "create_refund", over: "refuse", limits: [{ quantity: "sum(amount)", window: "call", limit: 5000 }] }]),
      [GRANT] as unknown as ApprovalGrant[], AGENT, drafted);
    expect(out).toMatchObject({ tool: "create_refund_k3zz" });
    expect(out).toHaveProperty("ask");
    expect(out).not.toHaveProperty("cards");
  });
});

describe("the draft request the phone signs at Approve (builtDraftRequest)", () => {
  it("is KIFF's draft route over the built Cards alone, under the taf's agent and name", async () => {
    const cards = cardsFor(briefOf(AGENT, [GRANT], CLASSES, RULES));
    expect(builtDraftRequest(AGENT, "Refunds", cards)).toEqual({ id: "draft", method: "POST", path: "/v1/me/agent-drafts", body: { agent_id: AGENT, label: "Refunds", cards } });
    // A copy: the request never shares the built array, so nothing changed later reaches what was signed.
    expect(builtDraftRequest(AGENT, "Refunds", cards).body.cards).not.toBe(cards);
  });
});
