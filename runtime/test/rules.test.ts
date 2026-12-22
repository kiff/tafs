import { describe, expect, it } from "vitest";
import { countOnAmountWrite, readsOf, type ApprovalGrant } from "../src/cloud/approval.js";
import { type AgreedRule, cardsFromRules, rulesOf, quotedSpans, toolUnjustified, figuresUnspoken, readAsksUnquoted, isCheckoutPay, LIMITS_MAX, payRulesOff, RULES_MAX, anotherConnectionsTool, grantSuffix, twinnedName, readsCountDropped, asksEachTime, rulesAgreement, rulesMismatch, rulesUnnamedFigures, rulesUnsaid , payShapeOff, withoutMoneyLines } from "../src/cloud/rules.js";

/** The agreement as the checks read it, less `body` (the agreed notice as stored, which Approve's gate check reads): one row pins it. */
const agreementOf = (...args: Parameters<typeof rulesAgreement>): ReturnType<typeof rulesAgreement> => {
  const r = rulesAgreement(...args);
  if (r.state !== "agreed") return r;
  const { body: _body, ...rest } = r;
  return rest;
};

/** A conversation's events, as kiff/agents records them, in order. */
const notice = (id: string, rules: unknown, run = "r1") => ({ kind: "component", run, body: { type: "notice", id, tone: "info", text: "The rules", rules } });
const confirm = (id: string, agrees?: string, run = "r1") => ({ kind: "component", run, body: { type: "confirm", id, text: "Agree?", options: [{ value: "agree", label: "Agree" }, { value: "change", label: "Change something" }], ...(agrees ? { agrees } : {}) } });
const answered = (id: string, answer: unknown, extra: Record<string, unknown> = {}, run = "r1") => ({ kind: "answered", run, body: { id, type: "confirm", answer, words: String(answer), ...extra } });

const RULES = [{ tool: "refund_charge", over: "refuse" }, { tool: "send_reply", over: "ask" }];

describe("the rules the owner agreed, from the conversation (rules.ts)", () => {
  it("the person's agree to a confirm naming the notice agrees to its rules", () => {
    expect(agreementOf([notice("n1", RULES), confirm("c1", "n1"), answered("c1", "agree")]))
      .toEqual({ state: "agreed", notice: "n1", rules: RULES, text: "The rules", connection: [] });
  });

  // Approve's gate check reads the agreed notice as stored (approval.ts gatesUnsaidOf): its own text, rules, lines and lang.
  it("carries the agreed notice as stored, the newest showing the Agree was given to", () => {
    const events = [notice("n1", RULES), confirm("c1", "n1"), answered("c1", "agree")];
    const a = rulesAgreement(events);
    expect(a.state === "agreed" && a.body).toEqual(events[0]!.body);
  });

  // One approval per job (the card-lines design, gap 6): where the Card's lines are on, the approval's own tap on the lines
  // the person reads is the agreement, so there's no separate Agree. Off, an agreement still needs the person's Agree.
  it("takes the approval's tap as agreeing to the newest notice, only where the Card's lines are on", () => {
    const NEWER = [{ tool: "refund_charge", over: "ask" }];
    expect(agreementOf([notice("n1", RULES)])).toEqual({ state: "unagreed", notice: "n1" });
    expect(agreementOf([notice("n1", RULES)], { approveAgrees: true })).toEqual({ state: "agreed", notice: "n1", rules: RULES, text: "The rules", connection: [] });
    // The newest notice wins over one agreed before it: the approval reads the lines of the last rules shown.
    const later = [notice("n1", RULES), confirm("c1", "n1"), answered("c1", "agree"), notice("n2", NEWER)];
    expect(agreementOf(later)).toEqual({ state: "unagreed", notice: "n2" });
    expect(agreementOf(later, { approveAgrees: true })).toMatchObject({ state: "agreed", notice: "n2", rules: NEWER });
    // No notice at all: nothing to agree to, whatever the switch.
    expect(agreementOf([], { approveAgrees: true })).toEqual({ state: "none" });
  });

  it("no rules notice: none, whatever else the conversation shows", () => {
    expect(agreementOf([])).toEqual({ state: "none" });
    expect(agreementOf([{ kind: "component", run: "r1", body: { type: "notice", id: "n1", text: "hi" } }, confirm("c1"), answered("c1", "agree")])).toEqual({ state: "none" });
  });

  it("only the person's own tap of agree counts", () => {
    const base = [notice("n1", RULES), confirm("c1", "n1")];
    // Change something; tafs cloud's own answer; words written while it waited; stopped waiting unanswered.
    for (const a of [answered("c1", "change"), answered("c1", "agree", { answered_by: "tafs cloud" }), answered("c1", "agree", { wrote: "ok fine" }), answered("c1", "agree", { unanswered: true })]) {
      expect(agreementOf([...base, a])).toEqual({ state: "unagreed", notice: "n1" });
    }
    // A confirm without agrees, or one in another run by the same id, agrees to nothing.
    expect(agreementOf([notice("n1", RULES), confirm("c1"), answered("c1", "agree")])).toEqual({ state: "unagreed", notice: "n1" });
    expect(agreementOf([...base, answered("c1", "agree", {}, "r2")])).toEqual({ state: "unagreed", notice: "n1" });
  });

  it("agrees naming an unknown id, or another conversation's notice, is no agreement", () => {
    expect(agreementOf([notice("n1", RULES), confirm("c1", "n9"), answered("c1", "agree")])).toEqual({ state: "unagreed", notice: "n1" });
    // The notice it names was never shown here (another conversation): nothing was agreed, and none was shown.
    expect(agreementOf([confirm("c1", "n-elsewhere"), answered("c1", "agree")])).toEqual({ state: "none" });
  });

  it("a notice or confirm kiff/agents refused was never shown, so it agrees to nothing (Eval 47321522277, run 1)", () => {
    // kiff/agents records a card show refused as own_refused, never as a component: the owner saw neither.
    const refused = (input: Record<string, unknown>, error: string) => ({ kind: "own_refused", run: "r1", body: { tool: "show", input, error } });
    const unshown = "show the rules notice first; it wasn't shown: agrees names a rules notice shown in this conversation";
    const refusedNotice = refused({ type: "notice", id: "n1", text: "The rules", rules: RULES }, "notice n1: text is required");
    const refusedConfirm = refused({ type: "confirm", id: "c1", agrees: "n1" }, unshown);
    // Even an agree answered by that id finds no notice and no confirm.
    expect(agreementOf([refusedNotice, refusedConfirm, answered("c1", "agree")])).toEqual({ state: "none" });
    // An earlier agreement stands, and a refused notice with other rules after it changes nothing the owner read.
    const agreed = [notice("n1", RULES), confirm("c1", "n1"), answered("c1", "agree")];
    const other = refused({ type: "notice", id: "n2", text: "Other rules", rules: [{ tool: "refund_charge", over: "allow" }] }, "notice n2: text is required");
    expect(agreementOf([...agreed, other, refused({ type: "confirm", id: "c2", agrees: "n2" }, unshown), answered("c2", "agree")]))
      .toEqual({ state: "agreed", notice: "n1", rules: RULES, text: "The rules", connection: [] });
  });

  it("a rules notice newer than the agreement blocks it until agreed", () => {
    const agreed = [notice("n1", RULES), confirm("c1", "n1"), answered("c1", "agree")];
    const changed = [{ tool: "refund_charge", over: "ask" }];
    expect(agreementOf([...agreed, notice("n2", changed)])).toEqual({ state: "unagreed", notice: "n2" });
    // The same notice shown again with other rules: also unagreed; with the same rules, still agreed.
    expect(agreementOf([...agreed, notice("n1", changed)])).toEqual({ state: "unagreed", notice: "n1" });
    expect(agreementOf([...agreed, notice("n1", RULES)])).toEqual({ state: "agreed", notice: "n1", rules: RULES, text: "The rules", connection: [] });
    // Agreed in turn: the newest agreement counts.
    expect(agreementOf([...agreed, notice("n2", changed), confirm("c2", "n2"), answered("c2", "agree")])).toEqual({ state: "agreed", notice: "n2", rules: changed, text: "The rules", connection: [] });
  });

  it("the same notice shown again with other lines is unagreed: the owner reads another claim", () => {
    const withLines = (lines: unknown[]) => ({ kind: "component", run: "r1", body: { type: "notice", id: "n1", tone: "info", lang: "en", rules: RULES, lines } });
    const card = { text: "Refunds at most $50 a call", kept: "card", tools: ["refund_charge"] };
    const original = { text: "Refunds only to the original card", kept: "instructions" };
    const agreed = [withLines([card, original]), confirm("c1", "n1"), answered("c1", "agree")];
    // A line's kept changed, from the instructions to the connection.
    expect(agreementOf([...agreed, withLines([card, { ...original, kept: "connection", tools: ["refund_charge"] }])])).toEqual({ state: "unagreed", notice: "n1" });
    // A connection line's tools changed.
    const kept = { text: "Refunds only to the original card", kept: "connection", tools: ["refund_charge"] };
    const agreedKept = [withLines([card, kept]), confirm("c1", "n1"), answered("c1", "agree")];
    expect(agreementOf([...agreedKept, withLines([card, { ...kept, tools: ["refund_charge", "send_reply"] }])])).toEqual({ state: "unagreed", notice: "n1" });
    // A line's words, or a kiff line's what, changed; a line added.
    expect(agreementOf([...agreed, withLines([card, { ...original, text: "Refunds to any card" }])])).toEqual({ state: "unagreed", notice: "n1" });
    const disclosure = { text: "Signs each reply as AI", kept: "kiff", what: "disclosure" };
    expect(agreementOf([withLines([disclosure]), confirm("c1", "n1"), answered("c1", "agree"), withLines([{ ...disclosure, what: "held_approval" }])])).toEqual({ state: "unagreed", notice: "n1" });
    expect(agreementOf([...agreed, withLines([card, original, disclosure])])).toEqual({ state: "unagreed", notice: "n1" });
    // Shown again identical, the tools in another order: still agreed, with its connection lines.
    const same = agreementOf([...agreedKept, withLines([card, { ...kept }])]);
    expect(same).toMatchObject({ state: "agreed", notice: "n1", connection: [{ text: "Refunds only to the original card", tools: ["refund_charge"] }] });
    const two = { text: "Refunds only to the original card", kept: "connection", tools: ["refund_charge", "send_reply"] };
    expect(agreementOf([withLines([two]), confirm("c1", "n1"), answered("c1", "agree"), withLines([{ ...two, tools: ["send_reply", "refund_charge"] }])])).toMatchObject({ state: "agreed" });
  });

  it("a notice whose rules can't be read whole carries none", () => {
    const tooMany = Array.from({ length: RULES_MAX + 1 }, (_, i) => ({ tool: `t${i}`, over: "refuse" }));
    for (const bad of [tooMany, [{ tool: "x", over: "maybe" }], [{ tool: "", over: "ask" }], "refund"]) {
      expect(agreementOf([notice("n1", bad), confirm("c1", "n1"), answered("c1", "agree")])).toEqual({ state: "none" });
    }
  });

  // 30 Nov, a taf with no tools (a door that answers mail by itself): its rules notice had nothing to list, so the
  // confirm under it named no notice, and an Agree that names nothing is never offered. An empty list is the rules of a
  // taf with no tools: the owner agrees to the words they read, and to no tool.
  it("an empty list is a taf with no tools' rules: agreed by name, and still no tool", () => {
    const agreed = agreementOf([notice("n1", []), confirm("c1", "n1"), answered("c1", "agree")]);
    expect(agreed).toEqual({ state: "agreed", notice: "n1", rules: [], text: "The rules", connection: [] });
    expect(agreementOf([notice("n1", []), confirm("c1", "n1")])).toEqual({ state: "unagreed", notice: "n1" });
    // A write after it was never agreed: the draft that covers it is refused, as with any rules that don't name it.
    const g = grantOf("g1", [tool("send_reply", "k3")]);
    expect(rulesMismatch([g], [card("send_reply_k3", "owner")], [])).toEqual({ kind: "missing", tool: "send reply" });
    // A read too: the owner agreed to a taf with no tools, so a Card for any tool was never agreed. After rules that
    // name a tool, reads stay open as before.
    const reads = grantOf("g2", [tool("browse_read", "k1", { read_only: true }), tool("setup_list", "k1", { setup_reads: true })]);
    expect(rulesMismatch([reads], [card("browse_read_k1", "refuse")], [])).toEqual({ kind: "missing", tool: "browse read" });
    expect(rulesMismatch([reads], [card("setup_list_k1", "refuse")], [])).toEqual({ kind: "missing", tool: "setup list" });
    expect(rulesMismatch([reads], [card("browse_read_k1", "refuse")], [{ tool: "send_reply", over: "ask" }])).toBeUndefined();
  });
});

const tool = (t: string, suffix: string, over: Record<string, unknown> = {}) => ({ tool: t, name: `${t}_${suffix}`, title: t.replace(/_/g, " "), ...over });
const grantOf = (id: string, tools: unknown[]): ApprovalGrant => ({ id, status: "pending", digest: "d", request: { agent: "refunds-x", tools: tools as never } });
const card = (action: string | string[], on_exceed?: string) => ({ id: "c", subject: "refunds-x", ...(on_exceed ? { on_exceed } : {}), grants: [action].flat().map((a) => ({ action: a })), aggregates: [] });

describe("a draft's Cards against the agreed rules", () => {
  const stripe = grantOf("g1", [tool("refund_charge", "k3"), tool("list_charges", "k3", { read_only: true })]);

  it("ask is on_exceed owner, refuse is refuse, by planque's name before the suffix", () => {
    const rules = [{ tool: "refund_charge", over: "refuse" as const }];
    expect(rulesMismatch([stripe], [card("refund_charge_k3", "refuse")], rules)).toBeUndefined();
    expect(rulesMismatch([stripe], [card("refund_charge_k3", "owner")], rules)).toEqual({ kind: "on_exceed", tool: "refund charge", rule: "refund_charge", over: "refuse", onExceed: "owner" });
    // A Card that says nothing holds for the owner, as KIFF does.
    expect(rulesMismatch([stripe], [card("refund_charge_k3")], rules)?.kind).toBe("on_exceed");
    const ask = [{ tool: "refund_charge", over: "ask" as const }];
    expect(rulesMismatch([stripe], [card("refund_charge_k3", "owner")], ask)).toBeUndefined();
    expect(rulesMismatch([stripe], [card("refund_charge_k3", "refuse")], ask)).toEqual({ kind: "on_exceed", tool: "refund charge", rule: "refund_charge", over: "ask", onExceed: "refuse" });
    // A rule keyed by KIFF's name is read too.
    expect(rulesMismatch([stripe], [card("refund_charge_k3", "owner")], [{ tool: "refund_charge_k3", over: "ask" }])).toBeUndefined();
  });

  it("a rule names a managed tool by its job name: KIFF's name with this grant's own suffix off", () => {
    // The owner's phone, 18 Nov: a Gmail write whose `tool` is the connector's id, named send_reminder_3qa1 on
    // grt_3Qa1…; every notice's rule said send_reminder, and the write was refused three times as missing.
    const gmail: ApprovalGrant = { id: "grt_3Qa1xYz9", status: "pending", digest: "d", request: { agent: "chase-x", tools: [
      { tool: "connector_cac677194bf6ba46b262eed82d2a52fd", name: "send_reminder_3qa1", title: "Email a payment reminder to you" },
    ] as never } };
    const rules = [{ tool: "send_reminder", over: "ask" as const }];
    expect(rulesMismatch([gmail], [card("send_reminder_3qa1", "owner")], rules)).toBeUndefined();
    expect(rulesMismatch([gmail], [card("send_reminder_3qa1", "refuse")], rules)?.kind).toBe("on_exceed");
    // Only this grant's own suffix comes off: another grant's tool, or a name the suffix doesn't end, isn't covered.
    const other: ApprovalGrant = { ...gmail, id: "grt_9zzzAbc" };
    expect(rulesMismatch([other], [card("send_reminder_3qa1", "owner")], rules)).toEqual({ kind: "missing", tool: "Email a payment reminder to you" });
    const bare: ApprovalGrant = { ...gmail, request: { agent: "chase-x", tools: [{ tool: "connector_x", name: "send_reminder", title: "t" }] as never } };
    expect(rulesMismatch([bare], [card("send_reminder", "owner")], [{ tool: "send", over: "ask" }])).toEqual({ kind: "missing", tool: "t" });
    // A second name taken on KIFF gives numberedKey's n after the suffix (2 and up); the job still covers it.
    const numbered: ApprovalGrant = { ...gmail, request: { agent: "chase-x", tools: [{ tool: "connector_x", name: "send_reminder_3qa12", title: "t" }] as never } };
    expect(rulesMismatch([numbered], [card("send_reminder_3qa12", "owner")], rules)).toBeUndefined();
    const one: ApprovalGrant = { ...gmail, request: { agent: "chase-x", tools: [{ tool: "connector_x", name: "send_reminder_3qa11", title: "t" }] as never } };
    expect(rulesMismatch([one], [card("send_reminder_3qa11", "owner")], rules)?.kind).toBe("missing");
    // A job planque cut at 59 characters covers the rule that names it whole; one shorter covers only itself.
    const long = "send_a_payment_reminder_to_the_customer_whose_invoice_is_overdue";
    const cut: ApprovalGrant = { ...gmail, request: { agent: "chase-x", tools: [{ tool: "connector_x", name: `${long.slice(0, 59)}_3qa1`, title: "t" }] as never } };
    expect(rulesMismatch([cut], [card(`${long.slice(0, 59)}_3qa1`, "owner")], [{ tool: long, over: "ask" }])).toBeUndefined();
    expect(rulesMismatch([gmail], [card("send_reminder_3qa1", "owner")], [{ tool: "send_reminder_and_more", over: "ask" }])?.kind).toBe("missing");
    // The title still covers nothing.
    expect(rulesMismatch([gmail], [card("send_reminder_3qa1", "owner")], [{ tool: "Email a payment reminder to you", over: "ask" }])?.kind).toBe("missing");
  });

  it("a grant's suffix is planque's toolKey: _ and the id's first four letters or digits, lowercased", () => {
    expect(grantSuffix("grt_3Qa1xYz9")).toBe("_3qa1");
    expect(grantSuffix("grt_-A_b-C1d")).toBe("_abc1");
    expect(grantSuffix("grt_")).toBe("");
    expect(grantSuffix("g1")).toBe("_g1");
  });

  it("every Card covering the tool must match, not one of them", () => {
    const rules = [{ tool: "refund_charge", over: "refuse" as const }];
    expect(rulesMismatch([stripe], [card("refund_charge_k3", "refuse"), card("refund_charge_k3", "owner")], rules)?.kind).toBe("on_exceed");
  });

  it("a write with no rule isn't signed; a read with none is; a rule for a tool no grant has is ignored", () => {
    expect(rulesMismatch([stripe], [card("refund_charge_k3", "refuse")], [{ tool: "list_charges", over: "refuse" }])).toEqual({ kind: "missing", tool: "refund charge" });
    expect(rulesMismatch([stripe], [card("list_charges_k3", "refuse")], [{ tool: "refund_charge", over: "refuse" }])).toBeUndefined();
    expect(rulesMismatch([stripe], [card("refund_charge_k3", "owner")], [{ tool: "delete_everything", over: "ask" }, { tool: "refund_charge", over: "refuse" }])?.kind).toBe("on_exceed");
    expect(rulesMismatch([stripe], [card("refund_charge_k3", "refuse")], [{ tool: "delete_everything", over: "ask" }])).toEqual({ kind: "missing", tool: "refund charge" });
  });

  it("two apps: the app whose Card doesn't match is the one named", () => {
    const gmail = grantOf("g2", [tool("send_reply", "q7")]);
    const rules = [{ tool: "refund_charge", over: "refuse" as const }, { tool: "send_reply", over: "ask" as const }];
    expect(rulesMismatch([stripe, gmail], [card("refund_charge_k3", "refuse"), card("send_reply_q7", "owner")], rules)).toBeUndefined();
    expect(rulesMismatch([stripe, gmail], [card("refund_charge_k3", "refuse"), card("send_reply_q7", "refuse")], rules)).toEqual({ kind: "on_exceed", tool: "send reply", rule: "send_reply", over: "ask", onExceed: "refuse" });
    // One Card over both tools can't satisfy two different rules.
    expect(rulesMismatch([stripe, gmail], [card(["refund_charge_k3", "send_reply_q7"], "refuse")], rules)?.tool).toBe("send reply");
  });

  it("a tool no Card in the draft covers is the coverage checks', not this one's", () => {
    expect(rulesMismatch([stripe], [card("something_else", "owner")], [])).toBeUndefined();
  });
});

describe("the figures the owner agreed (each call's, the day's total)", () => {
  const stripe = grantOf("g1", [tool("refund_charge", "k3"), tool("list_charges", "k3", { read_only: true })]);
  const EACH = { quantity: "sum(amount)", window: "call" as const, limit: 500 };
  const DAY = { quantity: "sum(amount)", window: "calendar_day" as const, limit: 5000 };
  const rule = (limits = [EACH, DAY]) => [{ tool: "refund_charge", over: "refuse" as const, limits }];
  /** A refund Card with a per-call cap and aggregates. */
  const refund = (max: number | undefined, aggregates: unknown[], on_exceed = "refuse", action = "refund_charge_k3") => ({ id: "c", subject: "refunds-x", on_exceed,
    grants: [{ action, ...(max === undefined ? {} : { per_action_max: [{ quantity: "sum(amount)", max }] }) }], aggregates });
  const day = (limit: number, extra: Record<string, unknown> = {}) => ({ quantity: "sum(amount)", window: "calendar_day", limit, ...extra });

  it("read with the rules: agreed, and the same notice shown with another figure is other rules", () => {
    const withFigures = rule();
    expect(agreementOf([notice("n1", withFigures), confirm("c1", "n1"), answered("c1", "agree")])).toEqual({ state: "agreed", notice: "n1", rules: withFigures, text: "The rules", connection: [] });
    const agreed = [notice("n1", withFigures), confirm("c1", "n1"), answered("c1", "agree")];
    expect(agreementOf([...agreed, notice("n1", rule([EACH, { ...DAY, limit: 50000 }]))])).toEqual({ state: "unagreed", notice: "n1" });
    // The same figures in another order are the same rules.
    expect(agreementOf([...agreed, notice("n1", rule([DAY, EACH]))]).state).toBe("agreed");
  });

  it("KIFF's own count, listed as a rule's figure, is never the owner's: not held to the notice's words, not required on a Card (Eval 45062249364)", () => {
    const KIFFS = { quantity: "count", window: "calendar_day" as const, limit: 10_000 };
    const listed = [...rule([EACH, DAY, KIFFS]), { tool: "list_charges", over: "ask" as const, limits: [KIFFS] }];
    const agreement = agreementOf([notice("n1", listed), confirm("c1", "n1"), answered("c1", "agree")]);
    // The refund keeps the owner's two figures; the reads' rule, with only KIFF's count, has none.
    expect(agreement).toEqual({ state: "agreed", notice: "n1", rules: [...rule(), { tool: "list_charges", over: "ask" }], text: "The rules", connection: [] });
    const rules = agreement.state === "agreed" ? agreement.rules : [];
    // A notice that never writes 10,000 says every figure agreed.
    expect(rulesUnsaid(rules, "Refunds up to €5 each and €50 a day. Charges listed freely.")).toEqual([]);
    // The refund's Cards with the owner's figures and no 10,000 count match.
    expect(rulesMismatch([stripe], [refund(500, [day(5000)])], rules)).toBeUndefined();
    // Only exactly KIFF's count goes: 9,999, a per total, or another window is the owner's figure as before.
    // Each near miss differs from KIFF's count in one way only: the limit, the quantity, or a per (a day's, a week's, a
    // lifetime's total for each charge). A count for each call is read below, on its own.
    // So is one that itself says it's refused past (the owner's "refuse past 10,000 a day"): KIFF's count only holds.
    for (const other of [{ ...KIFFS, limit: 9_999 }, { ...KIFFS, quantity: "sum(amount)" },
      { ...KIFFS, per: "charge" }, { ...KIFFS, window: "rolling_7d", per: "charge" }, { ...KIFFS, window: "lifetime", per: "charge" },
      { ...KIFFS, over: "refuse" as const }]) {
      const kept = agreementOf([notice("n1", rule([EACH, other])), confirm("c1", "n1"), answered("c1", "agree")]);
      expect(kept.state === "agreed" && kept.rules[0]!.limits, JSON.stringify(other)).toEqual([EACH, other]);
    }
    // A count for each call: 0 is every call past it, read as 0 a day, which a Card holds; any other limits nothing, and the
    // notice carries no rules (a phone test, 25 Nov: "every refund waits for you" agreed as 0 for each call, which KIFF
    // refuses on any Card: "a count per action is always one").
    const everyOne = agreementOf([notice("n1", rule([EACH, { quantity: "count", window: "call", limit: 0, over: "ask" as const }])), confirm("c1", "n1"), answered("c1", "agree")]);
    expect(everyOne.state === "agreed" && everyOne.rules[0]!.limits).toEqual([EACH, { quantity: "count", window: "calendar_day", limit: 0, over: "ask" }]);
    for (const limit of [1, 10_000]) {
      expect(agreementOf([notice("n1", rule([EACH, { quantity: "count", window: "call", limit }])), confirm("c1", "n1"), answered("c1", "agree")]), String(limit)).toEqual({ state: "none" });
    }
    // Both written, 0 for each call and 0 a day, are one figure twice: not read whole.
    expect(agreementOf([notice("n1", rule([{ quantity: "count", window: "call", limit: 0 }, { quantity: "count", window: "calendar_day", limit: 0 }])), confirm("c1", "n1"), answered("c1", "agree")])).toEqual({ state: "none" });
    // Saying "ask" past it is how KIFF's count works already: still KIFF's, still dropped.
    const asked = agreementOf([notice("n1", rule([EACH, { ...KIFFS, over: "ask" as const }])), confirm("c1", "n1"), answered("c1", "agree")]);
    expect(asked.state === "agreed" && asked.rules[0]!.limits).toEqual([EACH]);
  });

  // A rule's figures are read whole or not at all, so a notice with one it can't read carries no rules.
  it("figures that can't be read whole leave the notice with no rules", () => {
    const bad: unknown[] = [
      [], // given but empty: never "figures agreed"
      Array.from({ length: LIMITS_MAX + 1 }, (_, i) => ({ quantity: `sum(a${i})`, window: "call", limit: 1 })),
      [EACH, { ...EACH, limit: 600 }], // the same quantity and window twice
      [{ ...EACH, limit: -1 }], [{ ...EACH, limit: 1.5 }], [{ ...EACH, limit: 2 ** 53 }], [{ ...EACH, limit: "500" }], [{ quantity: "sum(amount)", window: "call" }],
      [{ ...EACH, window: "lifetime" }], [{ ...EACH, per: "order_id" }], [{ ...DAY, per: "order id" }], [{ ...DAY, per: "" }], [{ ...DAY, per: 7 }], [{ ...DAY, window: "ROLLING_7D", per: "order_id" }],
      [{ ...DAY, window: "lifetime", per: "order_id" }, { ...DAY, window: "lifetime", per: "order_id", limit: 1 }], // the same quantity, window and per twice
      [{ ...EACH, quantity: "sum( amount )" }], [{ ...EACH, quantity: "SUM(amount)" }], [{ ...EACH, quantity: "amount" }], [{ ...EACH, quantity: "sum()" }], [{ ...EACH, quantity: `sum(${"a".repeat(65)})` }],
      "500",
    ];
    for (const limits of bad) {
      expect(agreementOf([notice("n1", [{ tool: "refund_charge", over: "refuse", limits }]), confirm("c1", "n1"), answered("c1", "agree")])).toEqual({ state: "none" });
    }
    // An argument as kiff/agents' schema takes it (letters, digits, _ and .) is read.
    expect(agreementOf([notice("n1", rule([{ ...EACH, quantity: "sum(amount.total_Cents)" }])), confirm("c1", "n1"), answered("c1", "agree")]).state).toBe("agreed");
    // 0 is a figure (never), and 2^53−1 the largest one read exactly.
    for (const limit of [0, Number.MAX_SAFE_INTEGER]) {
      expect(agreementOf([notice("n1", rule([{ ...EACH, limit }])), confirm("c1", "n1"), answered("c1", "agree")]).state).toBe("agreed");
    }
  });

  it("each agreed figure is on the Card exactly: missing, looser or stricter is refused", () => {
    expect(rulesMismatch([stripe], [refund(500, [day(5000)])], rule())).toBeUndefined();
    // The Card at 50000 a call against an agreed 500.
    expect(rulesMismatch([stripe], [refund(50000, [day(5000)])], rule())).toEqual({ kind: "figure", tool: "refund charge", rule: "refund_charge", quantity: "sum(amount)", window: "call", agreed: 500, drafted: 50000 });
    // A stricter day's total: the owner didn't agree to it either.
    expect(rulesMismatch([stripe], [refund(500, [day(2000)])], rule())).toEqual({ kind: "figure", tool: "refund charge", rule: "refund_charge", quantity: "sum(amount)", window: "calendar_day", agreed: 5000, drafted: 2000 });
    // No day's total at all, or no per-call cap.
    expect(rulesMismatch([stripe], [refund(500, [])], rule())).toEqual({ kind: "figure", tool: "refund charge", rule: "refund_charge", quantity: "sum(amount)", window: "calendar_day", agreed: 5000 });
    expect(rulesMismatch([stripe], [refund(undefined, [day(5000)])], rule())?.kind).toBe("figure");
    // 0 agreed is 0 drafted, not a missing figure.
    expect(rulesMismatch([stripe], [refund(0, [day(5000)])], rule([{ ...EACH, limit: 0 }, DAY]))).toBeUndefined();
  });

  // A total for each customer at the agreed figure isn't the day's total.
  it("an aggregate with per set doesn't stand for the day's total", () => {
    expect(rulesMismatch([stripe], [refund(500, [day(5000, { per: "customer" })])], rule())).toEqual({ kind: "figure", tool: "refund charge", rule: "refund_charge", quantity: "sum(amount)", window: "calendar_day", agreed: 5000 });
  });

  // One matching Card doesn't excuse a looser one beside it.
  it("two Cards over the tool, one matching and one looser, is refused", () => {
    expect(rulesMismatch([stripe], [refund(500, [day(5000)]), refund(500, [day(9000)])], rule())?.kind).toBe("figure");
    // The figure on one Card and the day's total on another is the agreed rules, kept as two Cards.
    expect(rulesMismatch([stripe], [refund(500, []), refund(undefined, [day(5000)])], rule())).toBeUndefined();
  });

  // The quantity matches as written.
  it("a quantity spelled another way on the Card isn't the agreed figure", () => {
    const spaced = { id: "c", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", per_action_max: [{ quantity: "sum( amount )", max: 500 }] }], aggregates: [day(5000)] };
    expect(rulesMismatch([stripe], [spaced], rule())).toEqual({ kind: "figure", tool: "refund charge", rule: "refund_charge", quantity: "sum(amount)", window: "call", agreed: 500 });
  });

  it("a rule with no figures is checked as before; on_exceed is checked first", () => {
    expect(rulesMismatch([stripe], [refund(50000, [])], [{ tool: "refund_charge", over: "refuse" }])).toBeUndefined();
    expect(rulesMismatch([stripe], [refund(500, [day(5000)], "owner")], rule())?.kind).toBe("on_exceed");
  });

  it("another connection's tool of the same taf is held to its figures too", () => {
    const shop = grantOf("g2", [tool("refund_order", "s9")]);
    const rules = [...rule(), { tool: "refund_order", over: "refuse" as const, limits: [{ ...EACH, limit: 1000 }] }];
    expect(rulesMismatch([stripe, shop], [refund(500, [day(5000)]), refund(1000, [], "refuse", "refund_order_s9")], rules)).toBeUndefined();
    expect(rulesMismatch([stripe, shop], [refund(500, [day(5000)]), refund(9999, [], "refuse", "refund_order_s9")], rules)).toMatchObject({ kind: "figure", tool: "refund order", agreed: 1000, drafted: 9999 });
  });

  // Eval 43927756622 (Setup, run 1): after a refused draft, Coach signed an hour's €50 held on the refunds, beside the agreed
  // €5 a refund and €50 a day refused. Any window counts, not only each call's and the day's.
  it("figures the rules don't name, in any window, are each named, with the tool as the connection titles it", () => {
    const count = { quantity: "count", window: "calendar_day", limit: 100 };
    const cards = [refund(500, [day(5000), count, day(9, { per: "customer" })])];
    expect(rulesMismatch([stripe], cards, rule())).toBeUndefined();
    // A per total the rule doesn't give is unnamed too (held to the letter, on every account).
    expect(rulesUnnamedFigures([stripe], cards, rule())).toEqual([{ tool: "refund charge", quantity: "count", window: "calendar_day", per: "", limit: 100 },
      { tool: "refund charge", quantity: "sum(amount)", window: "calendar_day", per: "customer", limit: 9 }]);
    // The Eval's draft: the agreed figures, plus an hour's total on the held Card.
    const split = [{ tool: "refund_charge", over: "refuse" as const, limits: [{ ...EACH, over: "ask" as const }, DAY] }];
    const hour = [refund(500, [{ quantity: "sum(amount)", window: "rolling_1h", limit: 5000 }], "owner"), refund(undefined, [day(5000)])];
    expect(rulesMismatch([stripe], hour, split)).toBeUndefined();
    expect(rulesUnnamedFigures([stripe], hour, split)).toEqual([{ tool: "refund charge", quantity: "sum(amount)", window: "rolling_1h", per: "", limit: 5000 }]);
    for (const window of ["rolling_24h", "rolling_7d", "lifetime", "ROLLING_1H"]) {
      expect(rulesUnnamedFigures([stripe], [refund(500, [day(5000), { quantity: "sum(amount)", window, limit: 1 }])], rule())).toHaveLength(1);
    }
    // As agreed: none named. A total for each item the rule doesn't give is named.
    expect(rulesUnnamedFigures([stripe], [refund(500, [day(5000)])], rule())).toEqual([]);
    // A count of 0 asks (or, refused, stops) every call: the owner's only where their rule asks each time. Beside a rule that
    // runs within its figures it's a term they never agreed (bench 05, 20 Dec: "up to €5 on your own; ask me above that" got
    // a count of 0 a day beside its €5 on the held Card, and every refund waited).
    const zero = { quantity: "count", window: "calendar_day", limit: 0 };
    expect(rulesUnnamedFigures([stripe], [refund(500, [day(5000), zero])], rule())).toEqual([{ tool: "refund charge", quantity: "count", window: "calendar_day", per: "", limit: 0 }]);
    expect(rulesUnnamedFigures([stripe], [refund(500, [zero], "owner"), refund(undefined, [day(5000)])], split)).toEqual([{ tool: "refund charge", quantity: "count", window: "calendar_day", per: "", limit: 0 }]);
    // Where the rule asks each time (its own count of 0, asked), the Card's count of 0 is that rule's.
    const asked = [{ tool: "refund_charge", over: "refuse" as const, limits: [{ ...zero, over: "ask" as const }, DAY] }];
    expect(rulesUnnamedFigures([stripe], [refund(undefined, [zero], "owner"), refund(undefined, [day(5000)])], asked)).toEqual([]);
    expect(rulesUnnamedFigures([stripe], [refund(500, [day(5000), day(9, { per: "customer" })])], rule())).toHaveLength(1);
    // KIFF's own count (10,000 a day) as a held Card's only total is never the owner's: not named. On a refused Card,
    // beside another total, or at another figure, it is (Eval 43975057022, Setup run 3).
    const kiffs = { quantity: "count", window: "calendar_day", limit: 10_000 };
    expect(rulesUnnamedFigures([stripe], [refund(500, [kiffs], "owner"), refund(undefined, [day(5000)])], split)).toEqual([]);
    expect(rulesMismatch([stripe], [refund(500, [kiffs], "owner"), refund(undefined, [day(5000)])], split)).toBeUndefined();
    expect(rulesUnnamedFigures([stripe], [refund(500, [day(5000), kiffs])], rule())).toHaveLength(1);
    expect(rulesUnnamedFigures([stripe], [refund(500, [kiffs, { quantity: "sum(amount)", window: "rolling_1h", limit: 1 }], "owner"), refund(undefined, [day(5000)])], split)).toHaveLength(2);
    expect(rulesUnnamedFigures([stripe], [refund(500, [{ ...kiffs, limit: 9_999 }], "owner"), refund(undefined, [day(5000)])], split)).toHaveLength(1);
    expect(rulesUnnamedFigures([stripe], [refund(500, [kiffs], "owner")], split)).toHaveLength(1);
    // Beside a day's total for each customer only: KIFF's count is named, and so is the customer's total the rule doesn't give.
    expect(rulesUnnamedFigures([stripe], [refund(500, [kiffs], "owner"), refund(undefined, [day(5000, { per: "customer" })])], split)).toHaveLength(2);
    // A write's rule with no figures names none: every figure a Card adds on it is one the owner never agreed, named.
    expect(rulesUnnamedFigures([stripe], cards, [{ tool: "refund_charge", over: "refuse" }]).length).toBeGreaterThan(0);
  });

  // Kiff Admin Worker's edge on #1267: a total for each item is a figure the owner agrees like the others.
  it("a total for each item is agreed as (quantity, window, per), and held to it on a rule that names one", () => {
    const PER = { quantity: "count", window: "lifetime", per: "charge", limit: 1 };
    const once = { quantity: "count", window: "lifetime", per: "charge", limit: 1 };
    // Read with the rules, and the same figure with another per is other rules.
    const agreed = [notice("n1", rule([EACH, DAY, PER])), confirm("c1", "n1"), answered("c1", "agree")];
    expect(agreementOf(agreed)).toMatchObject({ state: "agreed", rules: [{ limits: [EACH, DAY, PER] }] });
    expect(agreementOf([...agreed, notice("n1", rule([EACH, DAY, { ...PER, per: "customer" }]))]).state).toBe("unagreed");
    // On the Cards as agreed (per in any case): signed, and nothing unnamed.
    const cards = [refund(500, [day(5000), { ...once, per: " Charge" }])];
    expect(rulesMismatch([stripe], cards, rule([EACH, DAY, PER]))).toBeUndefined();
    expect(rulesUnnamedFigures([stripe], cards, rule([EACH, DAY, PER]))).toEqual([]);
    // Missing, or another limit: the agreed figure isn't what's signed.
    expect(rulesMismatch([stripe], [refund(500, [day(5000)])], rule([EACH, DAY, PER]))).toMatchObject({ kind: "figure", window: "lifetime", per: "charge", agreed: 1 });
    expect(rulesMismatch([stripe], [refund(500, [day(5000), { ...once, limit: 3 }])], rule([EACH, DAY, PER]))).toMatchObject({ kind: "figure", per: "charge", agreed: 1, drafted: 3 });
    // A per total the rule doesn't name, beside one it does: another per, window or quantity.
    for (const extra of [{ ...once, per: "customer" }, { ...once, window: "rolling_7d" }, { ...once, quantity: "sum(amount)", limit: 5000 }]) {
      expect(rulesUnnamedFigures([stripe], [refund(500, [day(5000), once, extra])], rule([EACH, DAY, PER]))).toEqual([{ tool: "refund charge", ...extra, limit: extra.limit }]);
    }
    // A per total for the day isn't the day's total: the rule's day figure doesn't name it.
    expect(rulesUnnamedFigures([stripe], [refund(500, [day(5000), once, day(5000, { per: "customer" })])], rule([EACH, DAY, PER]))).toEqual([{ tool: "refund charge", quantity: "sum(amount)", window: "calendar_day", per: "customer", limit: 5000 }]);
    // On a rule that names no per total: held to the letter too, so a per total it doesn't give is unnamed.
    expect(rulesUnnamedFigures([stripe], [refund(500, [day(5000), once])], rule())).toEqual([{ tool: "refund charge", ...once }]);
  });

  it("figures the notice's words don't say are listed, in the Card's units or major units", () => {
    expect(rulesUnsaid(rule(), "Refunds up to €5 each, and €50 a day, are refused past that.")).toEqual([]);
    expect(rulesUnsaid(rule(), "Remboursements jusqu'à 5,00 € chacun et 50 € par jour.")).toEqual([]);
    expect(rulesUnsaid(rule([{ ...DAY, limit: 100000 }]), "Bis 1.000,00 € am Tag.")).toEqual([]);
    expect(rulesUnsaid(rule([{ quantity: "count", window: "calendar_day", limit: 1000 }]), "At most 1,000 a day.")).toEqual([]);
    expect(rulesUnsaid(rule(), "Refunds up to €5 each.")).toEqual(["refund_charge sum(amount) calendar_day 5000"]);
  });

  it("KIFF's count is dropped from a rule only reads map to; a rule a write maps to too keeps it", () => {
    const kiffs = { quantity: "count", window: "calendar_day", limit: 10000, over: "refuse" as const };
    const grant = (tools: unknown[]) => ({ id: "grt_k3aaaaaa", request: { tools } }) as never;
    const reads = [{ tool: "list_orders", over: "refuse" as const, limits: [kiffs] }];
    expect(readsCountDropped(reads, [grant([{ tool: "list_orders", name: "list_orders_k3", read_only: true }])])).toEqual([{ tool: "list_orders", over: "refuse" }]);
    // One rule, found by the connector's id for a read and a write alike: the write's 10,000 stays the owner's.
    const shared = [{ tool: "shop", over: "refuse" as const, limits: [kiffs] }];
    const both = grant([{ tool: "shop", name: "list_orders_k3", read_only: true }, { tool: "shop", name: "create_order_k3" }]);
    expect(readsCountDropped(shared, [both])).toEqual(shared);
    // Another figure on a read rule stays.
    const mixed = [{ tool: "list_orders", over: "refuse" as const, limits: [kiffs, { quantity: "count", window: "calendar_day", limit: 500 }] }];
    expect(readsCountDropped(mixed, [grant([{ tool: "list_orders", name: "list_orders_k3", read_only: true }])])).toEqual([{ tool: "list_orders", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 500 }] }]);
  });

  // A Setup Eval, 19 Dec (run 22, "signs what was agreed"): a lookup agreed with KIFF's 10,000 and `over: "ask"` past it
  // lost the figure as KIFF's and kept the ask, which then read as "asks you each time" (asksEachTime): askUnheld pushed
  // an ask on every call and cardsFromRules drafted it, an ask the owner never agreed. Read or write, it never does now.
  it("a rule whose only figure was KIFF's count is never read as asking each time, whatever its over", () => {
    const KIFFS = { quantity: "count", window: "calendar_day", limit: 10000 };
    for (const tool of ["list_charges", "refund_charge"]) for (const over of ["ask", "refuse"] as const) {
      const parsed = rulesOf({ type: "notice", rules: [{ tool, over, limits: [KIFFS] }] });
      expect(parsed, `${tool} ${over}`).toEqual([{ tool, over }]);
      expect(asksEachTime(parsed![0]), `${tool} ${over}: parsed`).toBe(false);
    }
    const grant = (tools: unknown[]) => ({ id: "grt_k3aaaaaa", request: { tools } }) as never;
    const read = grant([{ tool: "list_charges", name: "list_charges_k3", read_only: true }]);
    // KIFF's count with its own `over: "refuse"` is the owner's when read; dropped on a read by readsCountDropped, never asked.
    for (const over of ["ask", "refuse"] as const) {
      const dropped = readsCountDropped([{ tool: "list_charges", over, limits: [{ ...KIFFS, over: "refuse" as const }] }], [read]);
      expect(dropped, over).toEqual([{ tool: "list_charges", over }]);
      expect(asksEachTime(dropped[0]), `${over}: dropped`).toBe(false);
    }
    // Agreed as asking each time: with no figure at all, or 0 a day asked, it still asks.
    expect(asksEachTime(rulesOf({ type: "notice", rules: [{ tool: "list_charges", over: "ask" }] })![0])).toBe(true);
    expect(asksEachTime(rulesOf({ type: "notice", rules: [{ tool: "list_charges", over: "ask", limits: [{ ...KIFFS, limit: 0 }] }] })![0])).toBe(true);
    const asked = [{ tool: "list_charges", over: "ask" as const }];
    expect(asksEachTime(readsCountDropped(asked, [read])[0])).toBe(true);
    // The mark is only ever the parser's, from the figures: a notice can't carry it. A rule agreed as asking each time
    // with any field that looks like it still asks, and still drafts its asking Card.
    for (const forged of [{ kiffsCountOnly: true }, { kiffs_count_only: true }, { kiffs_count: true }]) {
      const asks = rulesOf({ type: "notice", rules: [{ tool: "list_charges", over: "ask", ...forged }] });
      if (asks) expect(asksEachTime(asks[0]), JSON.stringify(forged)).toBe(true);
      const zero = rulesOf({ type: "notice", rules: [{ tool: "list_charges", over: "ask", limits: [{ ...KIFFS, limit: 0 }], ...forged }] });
      if (zero) expect(asksEachTime(zero[0]), `0 a day ${JSON.stringify(forged)}`).toBe(true);
    }
    // KIFF's count beside a figure of the owner's: the owner's figure stays, and so does its ask past it.
    const owners = { quantity: "count", window: "calendar_day", limit: 5, per: "customer" };
    const beside = rulesOf({ type: "notice", rules: [{ tool: "list_charges", over: "ask", limits: [KIFFS, owners] }] });
    expect(beside).toEqual([{ tool: "list_charges", over: "ask", limits: [owners] }]);
    expect(asksEachTime(beside![0]), "asks past the owner's 5, not each time").toBe(false);
    expect(rulesMismatch([grantOf("g1", [tool("list_charges", "k3", { read_only: true })])],
      [{ ...card("list_charges_k3", "refuse"), aggregates: [owners] }], beside!)).toMatchObject({ kind: "on_exceed", over: "ask" });
    // A write past KIFF's count stays held for the owner, never run: its Card must say owner, as before.
    const write = rulesOf({ type: "notice", rules: [{ tool: "refund_charge", over: "ask", limits: [KIFFS] }] })!;
    const refund = [grantOf("g1", [tool("refund_charge", "k3")])];
    expect(rulesMismatch(refund, [card("refund_charge_k3", "owner")], write)).toBeUndefined();
    expect(rulesMismatch(refund, [card("refund_charge_k3", "refuse")], write)).toMatchObject({ kind: "on_exceed", over: "ask", onExceed: "refuse" });
  });

  it("1 is said in words only as a one that is never an article, beside its language's per word; anything unsure is unsaid", () => {
    const once = [{ tool: "create_invoice", over: "refuse" as const, limits: [{ quantity: "count", window: "lifetime", limit: 1, per: "order_id" }] }];
    const unsaid = ["create_invoice count lifetime 1 per order_id"];
    for (const text of ["One invoice per order, ever.", "Één factuur per bestelling.", "Één factuur voor elke bestelling.", "Eins pro Bestellung.",
      "Jedna faktura dla każdego zamówienia.", "Jedna faktura robocza na każde zamówienie.", "Invoices makes 1 draft per order.", "1 facture par commande."]) {
      expect(rulesUnsaid(once, text), text).toEqual([]);
    }
    // An article, which doubles as "one" in most languages, never says 1: nor "for each one", a one with no per word, a
    // per word too far, a per word that is a preposition, or a pair from two languages.
    for (const text of ["A draft invoice for each order.", "An invoice per order.", "A draft invoice for each one.", "Makes one draft invoice.",
      "One draft invoice from the shop and so on per run.", "Un rapport que je relis.", "Uno entwurf pro Bestellung.", "Every order gets its invoice.",
      "Une facture par commande.", "Eine Rechnung pro Bestellung.", "Ein Entwurf pro Bestellung.", "Eins je nach Bedarf.", "Una factura por cada pedido.", "Uma fatura por encomenda.", "Een factuur per bestelling.",
      // The article and a preposition ("by", "for", "on", "depending on").
      "Una factura borrador enviada por correo, hasta 10 al día.", "Una bozza di fattura per il cliente, fino a 10 al giorno.",
      "Jedna wersja robocza na koncie, do 10 dziennie.", "Ein Entwurf je nach Bedarf, bis zu 10 am Tag.", "Een conceptfactuur per e-mail, tot 10 per dag."]) {
      expect(rulesUnsaid(once, text), text).toEqual(unsaid);
    }
    // One said in words is 1, never 10: the day's 10 still has to be written.
    expect(rulesUnsaid([{ ...once[0]!, limits: [...once[0]!.limits, { quantity: "count", window: "calendar_day", limit: 10 }] }], "One invoice per order.")).toEqual(["create_invoice count calendar_day 10"]);
  });
});

// Eval 16's refunds: "ask past €5 a refund, refuse past €50 a day" is one tool with two answers, so the answer goes on
// the figure (17 Nov): the rule's `over` is the default for a figure that says none.
describe("what happens past each figure (over on a limit)", () => {
  const stripe = grantOf("g1", [tool("refund_charge", "k3")]);
  const EACH = { quantity: "sum(amount)", window: "call" as const, limit: 500, over: "ask" as const };
  const DAY = { quantity: "sum(amount)", window: "calendar_day" as const, limit: 5000 };
  const rules = [{ tool: "refund_charge", over: "refuse" as const, limits: [EACH, DAY] }];
  const each = (onExceed: string) => ({ id: "each", subject: "refunds-x", on_exceed: onExceed, grants: [{ action: "refund_charge_k3", per_action_max: [{ quantity: "sum(amount)", max: 500 }] }], aggregates: [] });
  const day = (onExceed: string) => ({ id: "day", subject: "refunds-x", on_exceed: onExceed, grants: [{ action: "refund_charge_k3" }], aggregates: [{ quantity: "sum(amount)", window: "calendar_day", limit: 5000 }] });

  it("reads a figure's over with the rules, and the same rules with another over are other rules", () => {
    expect(agreementOf([notice("n1", rules), confirm("c1", "n1"), answered("c1", "agree")])).toEqual({ state: "agreed", notice: "n1", rules, text: "The rules", connection: [] });
    const flipped = [{ ...rules[0]!, limits: [{ ...EACH, over: "refuse" as const }, DAY] }];
    expect(agreementOf([notice("n1", rules), confirm("c1", "n1"), answered("c1", "agree"), notice("n1", flipped)])).toEqual({ state: "unagreed", notice: "n1" });
    for (const over of ["maybe", "", 1, null]) {
      expect(agreementOf([notice("n1", [{ tool: "refund_charge", over: "refuse", limits: [{ ...EACH, over }] }]), confirm("c1", "n1"), answered("c1", "agree")])).toEqual({ state: "none" });
    }
  });

  it("each Card answers as its figures say: the held call figure on its own Card, the refused day's total on another", () => {
    expect(rulesMismatch([stripe], [each("owner"), day("refuse")], rules)).toBeUndefined();
    expect(rulesMismatch([stripe], [each("refuse"), day("refuse")], rules)).toEqual({ kind: "on_exceed", tool: "refund charge", rule: "refund_charge", over: "ask", onExceed: "refuse" });
    expect(rulesMismatch([stripe], [each("owner"), day("owner")], rules)).toEqual({ kind: "on_exceed", tool: "refund charge", rule: "refund_charge", over: "refuse", onExceed: "owner" });
  });

  it("two figures with different answers on one Card are refused: one Card has one on_exceed", () => {
    const both = { ...each("owner"), aggregates: day("refuse").aggregates };
    expect(rulesMismatch([stripe], [both], rules)).toEqual({ kind: "mixed", tool: "refund charge", rule: "refund_charge" });
    expect(rulesMismatch([stripe], [{ ...both, on_exceed: "refuse" }], rules)).toEqual({ kind: "mixed", tool: "refund charge", rule: "refund_charge" });
    // The same answer on both figures may share a Card.
    const sameAnswer = [{ tool: "refund_charge", over: "refuse" as const, limits: [{ ...EACH, over: "refuse" as const }, DAY] }];
    expect(rulesMismatch([stripe], [{ ...both, on_exceed: "refuse" }], sameAnswer)).toBeUndefined();
  });

  it("a figure that says no over takes the tool's, and a Card with no agreed figure answers as the tool does", () => {
    const plain = [{ tool: "refund_charge", over: "refuse" as const, limits: [{ ...EACH, over: undefined }, DAY] }];
    expect(rulesMismatch([stripe], [each("refuse"), day("refuse")], plain)).toBeUndefined();
    const other = { id: "o", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3" }], aggregates: [{ quantity: "sum(fee)", window: "calendar_day", limit: 9 }] };
    expect(rulesMismatch([stripe], [each("owner"), day("refuse"), other], rules)).toEqual({ kind: "on_exceed", tool: "refund charge", rule: "refund_charge", over: "refuse", onExceed: "owner" });
  });
});

// 30 Nov, a test purchase: the owner agreed "each purchase asks me first, at most 5 EUR a purchase, 15 EUR a day, 3 purchases a
// day" for a browser taf's checkout pay. The rules check built sum(amount) Cards for the pay, which KIFF refuses (a pay
// declares no amount: KIFF counts the checkout's signed total), and the 3 a day went into the taf's instructions. A pay's
// agreed figures are its grant's purchase rule: each call's amount per_purchase, a day's per_day,
// a count a day purchases_per_day, in any hour purchases_per_hour, asking each time when a figure asks.
describe("a checkout pay's rules are its purchase rule", () => {
  const grant = { id: "grt_vqdfaaaa", request: { tools: [{ tool: "browse_checkout", name: "browse_checkout_vqdf", read_only: false }, { tool: "browse_pay", name: "browse_pay_vqdf", read_only: false }] } } as unknown as ApprovalGrant;
  const agreed: AgreedRule[] = [
    { tool: "browse_checkout", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 20 }] },
    { tool: "browse_pay", over: "ask", limits: [{ quantity: "sum(amount)", window: "call", limit: 500 }, { quantity: "sum(amount)", window: "calendar_day", limit: 1500 }, { quantity: "count", window: "calendar_day", limit: 3 }], ways: ["shop_system", "card_on_page"] },
  ];
  const purchase = { mode: "ask_each_time", currency: "EUR", per_purchase: 500, per_day: 1500, purchases_per_day: 3, categories: ["stationery_stores_office_and_school_supply_stores"], ways: ["shop_system", "card_on_page"] };
  const card = (pay: Record<string, unknown> = {}, aggregates: unknown[] = [{ quantity: "count", limit: 10_000, window: "calendar_day", origin: "guard" }]) => [
    { id: "shop-reads", subject: "agt_shop", domain: "gateway", on_exceed: "owner", grants: [{ action: "browse_checkout_vqdf" }], aggregates: [{ quantity: "count", limit: 20, window: "calendar_day" }] },
    { id: "shop-buys", subject: "agt_shop", domain: "gateway", on_exceed: "owner", grants: [{ action: "browse_pay_vqdf", opens: [{ class: "money" }], purchase: { ...purchase, ...pay } }], aggregates },
  ];

  it("takes the test purchase's Card: the agreed figures on its purchase rule, KIFF's count its only total", () => {
    expect(isCheckoutPay({ tool: "browse_pay" })).toBe(true);
    expect(isCheckoutPay({ name: "browse_pay_vqdf" })).toBe(true);
    expect(isCheckoutPay({ tool: "browse_payment_report" })).toBe(false);
    expect(payRulesOff([grant], card(), agreed)).toBeUndefined();
    // KIFF's count is the one marked as KIFF's (isKiffsGuard): the same count drafted with no mark is a total of the pay's,
    // refused, never read as KIFF's by its shape (run 19: KIFF's count reached tafs cloud unmarked).
    expect(payRulesOff([grant], card({}, [{ quantity: "count", limit: 10_000, window: "calendar_day" }]), agreed)).toMatchObject({ kind: "total", limit: 10_000 });
    // The money and figure checks leave the pay: no sum(amount) Cards are built for it, and no figure is "missing".
    expect(cardsFromRules([grant], agreed, "agt_shop")).toEqual([]);
    expect(rulesMismatch([grant], card(), agreed)).toBeUndefined();
    expect(rulesUnnamedFigures([grant], card(), agreed)).toEqual([]);
    // Nor is a purchases-a-day count "a count beside an amount" (countOnAmountWrite).
    expect(countOnAmountWrite(grant, card({}, [{ quantity: "count", limit: 3, window: "calendar_day" }]))).toBeUndefined();
  });

  it("refuses every other shape, saying the purchase rule to draft", () => {
    const want = { mode: "ask_each_time", per_purchase: 500, per_day: 1500, purchases_per_day: 3, ways: ["shop_system", "card_on_page"] };
    for (const cards of [
      card({ purchases_per_day: undefined }), // the count left out (it went into the instructions)
      card({ per_day: 2000 }), // another figure
      card({ purchases_per_hour: 2 }), // a limit nobody agreed
      card({ mode: "within_limits" }), // every purchase asks, as agreed
      card({ purchase: undefined } as never).map((c, i) => (i === 1 ? { ...c, grants: [{ action: "browse_pay_vqdf", per_action_max: [{ quantity: "sum(amount)", max: 500 }] }] } : c)),
    ]) {
      expect(payRulesOff([grant], cards, agreed)).toEqual({ kind: "purchase", tool: "browse_pay_vqdf", want });
    }
    // A count of the pay's calls on its Card, in place of purchases_per_day.
    expect(payRulesOff([grant], card({}, [{ quantity: "count", limit: 3, window: "calendar_day" }]), agreed)).toEqual(
      { kind: "total", tool: "browse_pay_vqdf", quantity: "count", window: "calendar_day", limit: 3 });
    expect(payRulesOff([grant], card({}, [{ quantity: "sum(amount)", limit: 1500, window: "calendar_day" }]), agreed)?.kind).toBe("total");
  });

  // Tries 4 and 5 (15 Dec): Coach asked a pay's mode and its cap, never how the owner pays, and went on to the
  // connection. A paying Card is drafted only from the ways the owner agreed on the rules notice, in their order.
  it("refuses a pay whose agreed rule names no way to pay, before any Card is drafted", () => {
    const noWays = agreed.map((r) => (r.tool === "browse_pay" ? (({ ways: _w, ...rest }) => rest)(r) : r));
    expect(payRulesOff([grant], card({ ways: undefined }), noWays)).toEqual({ kind: "ways", tool: "browse_pay_vqdf" });
    expect(payRulesOff([grant], card({ ways: undefined }), noWays.map((r) => (r.tool === "browse_pay" ? { ...r, ways: [] } : r)))).toEqual({ kind: "ways", tool: "browse_pay_vqdf" });
  });

  it("refuses a drafted purchase rule whose ways aren't the agreed ones, in their order", () => {
    const want = { mode: "ask_each_time", per_purchase: 500, per_day: 1500, purchases_per_day: 3, ways: ["shop_system", "card_on_page"] };
    for (const ways of [undefined, [], ["card_on_page", "shop_system"], ["shop_system"], ["shop_system", "card_on_page", "shop_page"]]) {
      expect(payRulesOff([grant], card({ ways }), agreed), JSON.stringify(ways)).toEqual({ kind: "purchase", tool: "browse_pay_vqdf", want });
    }
  });

  it("reads a pay's ways on the rules notice, known ways only, and only on a pay", () => {
    const notice = (ways: unknown, tool = "browse_pay") => ({ type: "notice", rules: [{ tool, over: "ask", ways }] });
    expect(rulesOf(notice(["shop_system", "card_on_page"]))).toEqual([{ tool: "browse_pay", over: "ask", ways: ["shop_system", "card_on_page"] }]);
    expect(rulesOf(notice(["shop_system", "a_card_please"]))).toBeUndefined();
    expect(rulesOf(notice(["shop_system", "shop_system"]))).toBeUndefined();
    expect(rulesOf(notice("shop_system"))).toBeUndefined();
    expect(rulesOf(notice(["shop_system"], "refund_charge"))).toBeUndefined();
  });

  it("maps the hour's count and buying within limits, and refuses a figure a purchase rule can't hold", () => {
    const within: AgreedRule[] = [{ tool: "browse_pay", over: "refuse", limits: [{ quantity: "sum(amount)", window: "call", limit: 500 }, { quantity: "sum(amount)", window: "calendar_day", limit: 1500 }, { quantity: "count", window: "rolling_1h", limit: 2 }], ways: ["shop_system", "card_on_page"] }];
    expect(payRulesOff([grant], card({ mode: "within_limits", purchases_per_day: undefined, purchases_per_hour: 2 }), within)).toBeUndefined();
    const weekly: AgreedRule[] = [{ tool: "browse_pay", over: "ask", limits: [{ quantity: "sum(amount)", window: "rolling_7d", limit: 5000 }], ways: ["shop_system", "card_on_page"] }];
    expect(payRulesOff([grant], card(), weekly)).toEqual({ kind: "unheld", tool: "browse_pay_vqdf", limit: weekly[0]!.limits![0] });
    // Every purchase asks (a count of 0 a day) is the mode, never a limit.
    const everyOne: AgreedRule[] = [{ tool: "browse_pay", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 0, over: "ask" }, { quantity: "sum(amount)", window: "call", limit: 500, over: "refuse" }], ways: ["shop_system", "card_on_page"] }];
    expect(payRulesOff([grant], card({ per_day: undefined, purchases_per_day: undefined }), everyOne)).toBeUndefined();
    expect(payRulesOff([grant], card(), [])).toEqual({ kind: "missing", tool: "browse_pay_vqdf" });
  });

  // A pay buys within its limits where the owner agreed it does, and asks each time where they agreed that: the drafted
  // purchase rule is the agreed one either way.
  it("signs buying within limits only where the owner agreed it", () => {
    const within: AgreedRule[] = [{ tool: "browse_pay", over: "refuse", limits: [{ quantity: "sum(amount)", window: "call", limit: 500 }, { quantity: "sum(amount)", window: "calendar_day", limit: 1500 }, { quantity: "count", window: "calendar_day", limit: 3 }], ways: ["shop_system", "card_on_page"] }];
    expect(payRulesOff([grant], card({ mode: "within_limits" }), within)).toBeUndefined();
    expect(payRulesOff([grant], card(), agreed)).toBeUndefined();
    expect(payRulesOff([grant], card({ mode: "within_limits" }), agreed)?.kind).toBe("purchase");
  });

  // Run 1's revision: the owner's delivery address goes on the pay's rule, and the drafted purchase rule carries exactly it.
  // KIFF refuses a checkout whose shipping isn't that address, so an address from anywhere else is never signed.
  const lyon = { line1: "12 rue des Lilas", postal_code: "69003", city: "Lyon", country: "FR" };
  const delivered: AgreedRule[] = [agreed[0]!, { ...agreed[1]!, deliver_to: lyon }];

  it("signs a pay's purchase rule only with the delivery address the owner agreed, field for field", () => {
    expect(payRulesOff([grant], card({ deliver_to: lyon }), delivered)).toBeUndefined();
    // Spaces around a field are the same field.
    expect(payRulesOff([grant], card({ deliver_to: { ...lyon, city: " Lyon " } }), delivered)).toBeUndefined();
    const want = { mode: "ask_each_time", per_purchase: 500, per_day: 1500, purchases_per_day: 3, deliver_to: lyon, ways: ["shop_system", "card_on_page"] };
    for (const to of [undefined, { ...lyon, line1: "12 avenue Foch" }, { ...lyon, postal_code: "69001" }, { ...lyon, country: "BE" }, { ...lyon, line2: "Bât. B" },
      { ...lyon, extra: "x" }, { ...lyon, country: "France" }]) {
      expect(payRulesOff([grant], card({ deliver_to: to }), delivered), JSON.stringify(to)).toEqual({ kind: "purchase", tool: "browse_pay_vqdf", want });
    }
    // An address on the Card the rules never agreed: refused, with the purchase rule to draft (no address).
    expect(payRulesOff([grant], card({ deliver_to: lyon }), agreed)).toEqual({ kind: "purchase", tool: "browse_pay_vqdf", want: { mode: "ask_each_time", per_purchase: 500, per_day: 1500, purchases_per_day: 3, ways: ["shop_system", "card_on_page"] } });
  });

  it("reads a pay's delivery address from the rules whole, on a pay only, and holds the notice to writing it", () => {
    const lines = (...texts: string[]) => texts.map((text) => ({ text, kept: "card", tools: ["browse_pay"] }));
    const shown = (rules: unknown, ls: unknown[]) => [{ kind: "component", run: "r1", body: { type: "notice", id: "n1", tone: "info", lang: "en", text: "", rules, lines: ls } }, confirm("c1", "n1"), answered("c1", "agree")];
    const run1 = lines("Buying asks you each time", "Up to €5 a purchase", "Up to €15 a day", "3 purchases a day", "Delivered only to 12 rue des Lilas, 69003 Lyon, France");
    const a = agreementOf(shown(delivered, run1));
    expect(a).toMatchObject({ state: "agreed", rules: delivered });
    expect(a.state === "agreed" && a.payLineOff).toBeFalsy();
    // Money in any currency the platform knows reads as money, by its code, sign, symbol or name, never only €, $ and £.
    for (const limit of ["Up to 5 z\u0142 a purchase", "Up to \u00a55 a purchase", "Up to \u20a95 a purchase", "Up to 5 K\u010d a purchase", "Up to R$5 a purchase",
      "Up to 5 Ft a purchase", "Up to KWD 5 a purchase", "Up to 5 lei a purchase", "Up to KM 5 a purchase", "Up to 5 kr a purchase", "Up to 5 rupees a purchase",
      "Up to \u20b95 a purchase", "Up to 5 CHF a purchase", "Up to 5 Swiss francs a purchase", "Up to TRY 5 a purchase", "Up to 5 swiss Francs a purchase",
      "Up to 5 F CFA a purchase"]) {
      const b = agreementOf(shown(delivered, [run1[0]!, ...lines(limit), ...run1.slice(2)]));
      expect(b.state === "agreed" && b.payLineOff, limit).toBeFalsy();
    }
    // A number beside letters that aren't money is no amount: "5 zloty-free" reads as a figure, "Europe 5" too.
    // A code or symbol counts only as written ("try" isn't TRY, "all" isn't ALL, "top" isn't TOP, "k" isn't K), and a
    // unit of account's or a test code's words ("rights", "units") aren't money anyone pays in.
    for (const plain of ["Up to 5 eurozone purchases", "Europe 5", "Try 5 times", "all 5 calls", "the top 5", "5 k", "5 special drawing rights",
      "5 units"]) {
      const b = agreementOf(shown(delivered, [run1[0]!, ...lines(plain), ...run1.slice(2)]));
      expect(b.state === "agreed" && b.payLineOff, plain).toMatchObject({ figure: 5 });
    }
    // A code in another case than the data writes it may be money or a word: its figure must be carried both ways, so a
    // count limit never holds an amount written "3 eur" (3 a day, €5 a purchase: neither carries 3 both ways).
    for (const maybe of ["Up to 3 eur a purchase", "Up to eur 3 a purchase", "Up to 3 usd a purchase", "Up to 3 Eur a purchase"]) {
      const b = agreementOf(shown(delivered, [run1[0]!, ...lines(maybe), ...run1.slice(2)]));
      expect(b.state === "agreed" && b.payLineOff, maybe).toMatchObject({ figure: 3 });
    }
    // Without the address in the rules, the street's 12 is a figure no rule carries.
    const bare = agreementOf(shown(agreed, run1));
    expect(bare.state === "agreed" && bare.payLineOff).toMatchObject({ figure: 12 });
    // Never written, or another address: off, naming the field.
    // A street's number beside money's mark, in any case, is an amount, not the address: "eur 12" and "EUR 12" alike.
    for (const where of ["Delivered to your address in Lyon, France", "Delivered only to 12 avenue Foch, 69003 Lyon",
      "Delivered only to eur 12 rue des Lilas, 69003 Lyon, France", "Delivered only to EUR 12 rue des Lilas, 69003 Lyon, France"]) {
      const off = agreementOf(shown(delivered, [...run1.slice(0, 4), ...lines(where)]));
      expect(off.state === "agreed" && off.payLineOff, where).toMatchObject({ tool: "browse_pay", address: { field: "line1", value: "12 rue des Lilas" } });
    }
    // A false figure equal to the street's number is still a figure no rule carries.
    const twelve = agreementOf(shown(delivered, [...run1, ...lines("At most 12 purchases an hour")]));
    expect(twelve.state === "agreed" && twelve.payLineOff).toMatchObject({ text: "At most 12 purchases an hour", figure: 12 });
    // A figure is held only by a limit of its own unit, and a second address's number by nothing.
    for (const extra of ["At most 5 purchases an hour", "At most 15 purchases an hour", "At most €3 an hour", "Or to 5 rue Foch, Lyon"]) {
      const off = agreementOf(shown(delivered, [...run1, ...lines(extra)]));
      expect(off.state === "agreed" && off.payLineOff, extra).toMatchObject({ text: extra });
    }
    // A field is its own words, never inside a longer word or number.
    for (const where of ["Delivered only to 12 rue des Lilas, 69003 Lyonnes", "Delivered only to 112 rue des Lilas, 69003 Lyon", "Delivered only to 12 rue des Lilas, 690031 Lyon"]) {
      const off = agreementOf(shown(delivered, [...run1.slice(0, 4), ...lines(where)]));
      expect(off.state === "agreed" && off.payLineOff, where).toMatchObject({ address: {} });
    }
    // A postcode that's an ordinary figure is cut only on the line that writes the address: elsewhere it's a figure.
    const sydney: AgreedRule[] = [agreed[0]!, { ...agreed[1]!, deliver_to: { line1: "1 George Street", postal_code: "2000", city: "Sydney", country: "AU" } }];
    const syd = [...run1.slice(0, 4), ...lines("Delivered only to 1 George Street, 2000 Sydney")];
    const fine = agreementOf(shown(sydney, syd));
    expect(fine.state === "agreed" && fine.payLineOff).toBeFalsy();
    for (const extra of ["Up to €2000 a week", "At most 2000 purchases a month"]) {
      const off = agreementOf(shown(sydney, [...syd, ...lines(extra)]));
      expect(off.state === "agreed" && off.payLineOff, extra).toMatchObject({ text: extra, figure: 2000 });
    }
    // On the address's own line too: each field is cut once, where the address writes it.
    // Money in any currency the platform knows, by its code, sign, symbol or name: never only the euro, dollar and pound.
    const money = [", up to 2000 EUR a week", ", up to EUR 2000 a week", ", up to €2000 a week", ", up to \u00a52000 a week", ", up to \u20a92000 a week",
      ", up to 2 000 Kč a week", ", up to 2000 zł a week", ", up to R$ 2000 a week", ", up to 2000 dollars a week", ", up to KWD 2000 a week",
      ", up to 2000 kr a week", ", up to 2000 Ft a week", ", up to 2000 lei a week", ", up to KM 2000 a week", ", up to \u20b92000 a week"];
    for (const tail of [", and at most 2000 purchases a month", ", up to 2000 a month", ...money]) {
      const said = "Delivered only to 1 George Street, 2000 Sydney" + tail;
      const off = agreementOf(shown(sydney, [...run1.slice(0, 4), ...lines(said)]));
      expect(off.state === "agreed" && off.payLineOff, tail).toMatchObject({ text: said, figure: 2000 });
    }
    // Read whole or not at all: on another tool, a field missing, a country's name. The notice carries no rules.
    for (const rules of [[{ tool: "browse_checkout", over: "ask", deliver_to: lyon }], [{ ...delivered[1]!, deliver_to: { ...lyon, postal_code: undefined } }],
      [{ ...delivered[1]!, deliver_to: { ...lyon, country: "France" } }], [{ ...delivered[1]!, deliver_to: { ...lyon, line1: "12 rue\nBât. B" } }]]) {
      expect(agreementOf(shown(rules, run1)), JSON.stringify(rules)).toEqual({ state: "none" });
    }
    // The same notice shown again with another address is another notice to agree to.
    const again = [...shown(delivered, run1), { kind: "component", run: "r1", body: { type: "notice", id: "n1", tone: "info", lang: "en", text: "", rules: [agreed[0], { ...agreed[1], deliver_to: { ...lyon, line1: "14 rue des Lilas" } }], lines: run1 } }];
    expect(agreementOf(again)).toEqual({ state: "unagreed", notice: "n1" });
  });
});

describe("payShapeOff", () => {
  const kiffs = { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" };
  it("reads a pay's Card from the draft alone: KIFF's count is its only total, and the pay has no per_action_max", () => {
    expect(payShapeOff([{ grants: [{ action: "browse_pay_vqdf", purchase: { mode: "ask_each_time" } }], aggregates: [kiffs] }])).toBeUndefined();
    expect(payShapeOff([{ grants: [{ action: "browse_pay_vqdf" }], aggregates: [{ quantity: "count", limit: 6, window: "calendar_day" }] }]))
      .toEqual({ kind: "total", tool: "browse_pay_vqdf", quantity: "count", window: "calendar_day", limit: 6 });
    expect(payShapeOff([{ grants: [{ action: "browse_pay" }], aggregates: [{ ...kiffs, per: "order_id" }] }]))
      .toEqual({ kind: "total", tool: "browse_pay", quantity: "count", window: "calendar_day", limit: 10000, per: "order_id" });
    expect(payShapeOff([{ grants: [{ action: "browse_checkout_vqdf" }, { action: "browse_pay_vqdf", per_action_max: [{ quantity: "amount", limit: 500 }] }], aggregates: [kiffs] }]))
      .toEqual({ kind: "per_action_max", tool: "browse_pay_vqdf" });
    // A per_action_max in any other form is still a limit on the pay; none (absent, null or empty) is none.
    expect(payShapeOff([{ grants: [{ action: "browse_pay_vqdf", per_action_max: { quantity: "amount", limit: 500 } }], aggregates: [kiffs] }]))
      .toEqual({ kind: "per_action_max", tool: "browse_pay_vqdf" });
    for (const none of [null, []]) expect(payShapeOff([{ grants: [{ action: "browse_pay_vqdf", per_action_max: none }], aggregates: [kiffs] }])).toBeUndefined();
    // Another tool's Card keeps its own totals; a Card that doesn't cover a pay says nothing, nor does a malformed one.
    expect(payShapeOff([{ grants: [{ action: "send_email_a1" }], aggregates: [{ quantity: "count", limit: 6, window: "calendar_day" }] }, null, { grants: "x" }])).toBeUndefined();
    expect(payShapeOff([{ grants: [{ action: "browse_payment_vqdf" }], aggregates: [{ quantity: "count", limit: 6, window: "calendar_day" }] }])).toBeUndefined();
  });
});

// Row 24: two connections whose grant ids share four letters or digits end their tools in the same suffix, and planque
// numbers the second's (`numberedKey`), so by name alone neither can be told from the other.
describe("a tool name two connections share (twinnedName)", () => {
  const a = "grt_drivA1", b = "grt_drivB2";
  it("is a numbered name, or a plain one whose numbered twin the taf has", () => {
    expect(twinnedName("list_files_driv2", b, [])).toBe(true);
    expect(twinnedName("list_files_driv2", a, [])).toBe(true);
    expect(twinnedName("list_files_driv", a, ["list_files_driv", "list_files_driv2"])).toBe(true);
    expect(twinnedName("list_files_driv", b, ["list_files_driv2"])).toBe(true);
  });
  it("isn't a name only one connection can have", () => {
    expect(twinnedName("list_files_driv", a, ["list_files_driv", "send_mail_driv2"])).toBe(false);
    expect(twinnedName("list_files_driv", a, [])).toBe(false);
    expect(twinnedName("list_files_3ojw", "grt_3ojwQx", ["list_files_3ojw", "list_files_iyjq"])).toBe(false);
    // A name that doesn't end in the grant's four is anotherConnectionsTool's to judge, not this.
    expect(twinnedName("list_files_iyjq", a, ["list_files_iyjq2"])).toBe(false);
    expect(twinnedName("read_email", a, [])).toBe(false);
    // A job with characters a pattern would read is matched as written.
    expect(twinnedName("files.list_driv", a, ["filesXlist_driv2"])).toBe(false);
  });
  it("accepts a plain name whose numbered twin the taf doesn't hold, though it may be another connection's", () => {
    // The accepted case (twinnedName's doc): A holds list_files_driv and B, sharing A's four, list_files_driv2. A taf
    // that kept only A's name and names B can't be told apart from the taf's tools; the app's dial reads planque's list.
    expect(twinnedName("list_files_driv", b, ["list_files_driv"])).toBe(false);
    expect(anotherConnectionsTool("list_files_driv", b, ["list_files_driv"])).toBeUndefined();
  });
});

describe("a rules notice's own lines about a money tool are dropped (withoutMoneyLines)", () => {
  const refunds = { tool: "stripe_refund", over: "ask", title: "Refunds", limits: [{ quantity: "sum(amount)", window: "call", limit: 500, over: "ask" }] };
  const pay = { tool: "browse_pay", over: "ask", title: "Purchases", limits: [{ quantity: "sum(amount)", window: "call", limit: 5000 }] };
  const replies = { tool: "gmail_send", over: "ask", title: "Replies", limits: [{ quantity: "count", window: "calendar_day", limit: 40 }] };
  const ALONE = { text: "Refunds: up to €5 each on its own", tools: ["stripe_refund"] };
  const notice = (lines: unknown[], rules: unknown[] = [refunds, replies, pay]) => ({ type: "notice", id: "rules-1", text: "Your rules", rules, lines });

  it("drops each line naming a money tool, kept or not, in any case; keeps the rest as written", () => {
    const other = { text: "Replies: up to 40 a day", tools: ["gmail_send"] };
    const none = { text: "Your rules for refunds", tools: [] };
    const payLine = { text: "Purchases: up to €50 each", tools: ["browse_pay"] };
    const lines = [ALONE, { ...ALONE, tools: ["gmail_send", " Stripe_Refund "] }, { ...ALONE, kept: "connection" }, { ...ALONE, kept: "card" },
      { ...ALONE, kept: "kiff" }, { ...ALONE, kept: "instructions" }, other, none, payLine, { text: "no tools field" }];
    expect(withoutMoneyLines(notice(lines)).lines).toEqual([other, none, payLine, { text: "no tools field" }]);
  });

  it("leaves a notice with no money tool, no lines, or no rules read whole as it came", () => {
    const n = notice([ALONE], [replies]);
    expect(withoutMoneyLines(n)).toBe(n);
    const bare = { type: "notice", id: "rules-1", text: "Your rules", rules: [refunds] };
    expect(withoutMoneyLines(bare)).toBe(bare);
    const unread = { type: "notice", id: "rules-1", text: "Your rules", rules: [{ ...refunds, over: "maybe" }], lines: [ALONE] };
    expect(withoutMoneyLines(unread)).toBe(unread);
  });
});

// Coach justifies each tool (bench 06, 20 Dec, granted a list of charges the brief never asked for): at setup,
// each tool the draft covers has a line quoting, in quotation marks, the owner's own words that need it. Only the quote is
// checked, never what the words mean.
// A figure that lets calls run unasked, or lets more through, is the person's own number (Coach writes no figure of its own):
// bench 16, 20 Dec, signed Coach's own "200 a day" on the browser's reads, the same in its rules, Cards and notice.
describe("each agreed figure the owner's own words name, by what it does (figuresUnspoken)", () => {
  const BUY = "Buy paper on your own: up to €30 a time, €60 a day, and at most 2 orders a day.";
  const pay: AgreedRule = { tool: "browse_pay", over: "refuse", limits: [{ quantity: "sum(amount)", window: "call", limit: 3000 }, { quantity: "sum(amount)", window: "calendar_day", limit: 6000 }, { quantity: "count", window: "calendar_day", limit: 2 }] };

  it("refuses 16's 200 a day on a read, a figure of Coach's, and signs the person's own €30, €60 and 2 a day", () => {
    const read: AgreedRule = { tool: "browse_read", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 200 }] };
    expect(figuresUnspoken([pay, read], [BUY])).toEqual([{ tool: "browse_read", figure: "200 on count, calendar_day" }]);
    expect(figuresUnspoken([pay], [BUY])).toEqual([]);
    // Each figure is read in the owner's own messages, never the notice Coach wrote.
    expect(figuresUnspoken([pay], ["Buy paper on your own."])).toHaveLength(3);
  });

  // Bench 06 (21 Dec): "Refund up to €5; never above", and Coach drafted a count of 5 refunds a day the person never gave.
  // The "5" of "€5" is an amount, never a count; and only a count for each item (one refund per payment) restricts beside
  // the person's figure, never a count a day.
  it("reads a count only from words that aren't an amount, and lets only a per-item count stand beside the person's figure", () => {
    const brief = "Refund up to €5; never above";
    const each = { quantity: "sum(amount)", window: "call", limit: 500, over: "refuse" as const };
    const daily: AgreedRule = { tool: "create_refund", over: "refuse", limits: [each, { quantity: "count", window: "calendar_day", limit: 5 }] };
    expect(figuresUnspoken([daily], [brief])).toEqual([{ tool: "create_refund", figure: "5 on count, calendar_day" }]);
    // The same count, typed as a count, is the person's own.
    expect(figuresUnspoken([daily], [brief, "and at most 5 refunds a day"])).toEqual([]);
    // A number that may be money (a currency in another case, "5 eur") reads both ways, so it fails closed: no count.
    expect(figuresUnspoken([daily], ["Refund up to 5 eur on your own"])).toEqual([{ tool: "create_refund", figure: "5 on count, calendar_day" }]);
    // One refund per payment beside the person's €5: a per-item count, never the only bound on money.
    const once: AgreedRule = { tool: "create_refund", over: "refuse", limits: [each, { quantity: "count", window: "lifetime", limit: 1, per: "charge" }] };
    expect(figuresUnspoken([once], [brief])).toEqual([]);
  });

  it("signs 06's one refund per charge beside the person's €5: a count that only refuses, beside a figure of theirs", () => {
    const refund: AgreedRule = { tool: "create_refund", over: "ask", limits: [{ quantity: "sum(amount)", window: "call", limit: 500, over: "ask" }, { quantity: "count", window: "lifetime", limit: 1, per: "charge", over: "refuse" }] };
    const brief = "Refund up to €5 on your own; past that, ask me.";
    expect(figuresUnspoken([refund], [brief])).toEqual([]);
    // The same count where it holds for the owner, then runs, lets more through: theirs to name.
    const held: AgreedRule = { ...refund, limits: [refund.limits![0]!, { ...refund.limits![1]!, over: "ask" }] };
    expect(figuresUnspoken([held], [brief])).toEqual([{ tool: "create_refund", figure: "1 on count, lifetime for each charge" }]);
    // Alone, with no figure of the person's beside it, it is the only bound on the tool: theirs to name too.
    const alone: AgreedRule = { tool: "create_refund", over: "refuse", limits: [refund.limits![1]!] };
    expect(figuresUnspoken([alone], ["Refund what customers ask."])).toEqual([{ tool: "create_refund", figure: "1 on count, lifetime for each charge" }]);
    // Named by the person, in a word ("one … per"), it is theirs.
    expect(figuresUnspoken([alone], ["Refund what customers ask, one refund per charge."])).toEqual([]);
  });

  // A money day total Coach proposes where nothing else bounds the volume: the person reads it on the notice, agrees and
  // signs it, so it is theirs. Only a sum of the tool's own amount, as KIFF names it, held for them past it.
  it("lets through a money day total Coach proposes, a sum of the tool's own amount held for the person, beside a limit for each item too", () => {
    const brief = "Pay the suppliers' invoices.";
    const amounts = new Map([["pay_invoice", "amount"]]);
    const day = { quantity: "sum(amount)", window: "calendar_day", limit: 5000, over: "ask" as const };
    const pay: AgreedRule = { tool: "pay_invoice", over: "ask", limits: [day] };
    const coachs = { tool: "pay_invoice", figure: "5000 on sum(amount), calendar_day" };
    expect(figuresUnspoken([pay], [brief], amounts)).toEqual([]);
    // Without KIFF's amount argument for the tool (it moves no money, or KIFF's list went unread): Coach's figure.
    expect(figuresUnspoken([pay], [brief])).toEqual([coachs]);
    // A sum of another field bounds that field, never the money.
    expect(figuresUnspoken([{ ...pay, limits: [{ ...day, quantity: "sum(fee)" }] }], [brief], amounts)).toEqual([{ tool: "pay_invoice", figure: "5000 on sum(fee), calendar_day" }]);
    // Beside one refund per payment too: that count only refuses, and money runs on its own only inside a total the person
    // signed, as the owner ruled.
    const once: AgreedRule = { ...pay, limits: [day, { quantity: "count", window: "lifetime", limit: 1, per: "charge", over: "refuse" }] };
    expect(figuresUnspoken([once], [brief], amounts)).not.toContainEqual(coachs);
    // A sum for each item is never the person's whole-day bound: drafted as Coach's, it's refused.
    const perItem: AgreedRule = { ...pay, limits: [{ ...day, per: "charge" }] };
    expect(figuresUnspoken([perItem], [brief], amounts)).not.toEqual([]);
    // A stop the person never said, a figure on each call, or a count a day: still theirs to name.
    expect(figuresUnspoken([{ ...pay, limits: [{ ...day, over: "refuse" }] }], [brief], amounts)).toEqual([coachs]);
    expect(figuresUnspoken([{ ...pay, limits: [{ ...day, window: "call" }] }], [brief], amounts)).toEqual([{ tool: "pay_invoice", figure: "5000 on sum(amount), call" }]);
    expect(figuresUnspoken([{ ...pay, limits: [{ quantity: "count", window: "calendar_day", limit: 20, over: "ask" }] }], [brief], amounts)).toEqual([{ tool: "pay_invoice", figure: "20 on count, calendar_day" }]);
    // Never in place of the person's own figure: "at most €100 a day" with €500 drafted is refused, as before.
    expect(figuresUnspoken([pay], ["Pay the suppliers' invoices, at most €100 a day."], amounts)).toEqual([coachs]);
    // The same with no currency written: a figure that may be money counts as one.
    expect(figuresUnspoken([pay], ["Pay the suppliers' invoices, at most 100 a day."], amounts)).toEqual([coachs]);
    // A figure the rule carries (their €20 a payment) leaves room for the proposed day total beside it.
    const each: AgreedRule = { ...pay, limits: [{ quantity: "sum(amount)", window: "call", limit: 2000, over: "ask" }, day] };
    expect(figuresUnspoken([each], ["Pay the suppliers' invoices, up to €20 each."], amounts)).toEqual([]);
    // Two figures written, one carried (€500 a payment, the per-call sum) and one not (€100 a day): the proposal never
    // stands in place of the one the rule doesn't carry.
    const capped: AgreedRule = { ...pay, limits: [{ quantity: "sum(amount)", window: "call", limit: 50000, over: "ask" }, { ...day, limit: 30000 }] };
    expect(figuresUnspoken([capped], ["Pay the suppliers' invoices, at most €100 a day, and no payment over €500."], amounts))
      .toEqual([{ tool: "pay_invoice", figure: "30000 on sum(amount), calendar_day" }]);
    // A money figure written for something else refuses it too: Coach asks instead.
    expect(figuresUnspoken([pay], [brief, "Refunds up to €5."], amounts)).toEqual([coachs]);
    // A sum for each item over the day is never the person's whole-day bound.
    expect(figuresUnspoken([{ ...pay, limits: [{ ...day, per: "invoice" }] }], [brief], amounts)).toEqual([{ tool: "pay_invoice", figure: "5000 on sum(amount), calendar_day for each invoice" }]);
  });

  it("never refuses KIFF's own count, nor a count of 0, which asks before every call", () => {
    const reads: AgreedRule = { tool: "list_orders", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 10000 }] };
    const asks: AgreedRule = { tool: "send_reply", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 0 }] };
    expect(figuresUnspoken([reads, asks], ["Answer my customers."])).toEqual([]);
  });

  it("a notice's \"2 orders a day\" says 2, never a count of 200, though €2 says 200 cents (rulesUnsaid)", () => {
    const read: AgreedRule = { tool: "browse_read", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 200 }] };
    expect(rulesUnsaid([read], "At most 2 orders a day.")).toEqual(["browse_read count calendar_day 200"]);
    expect(rulesUnsaid([read], "Reads up to 200 pages a day.")).toEqual([]);
    const tip: AgreedRule = { tool: "refund_charge", over: "refuse", limits: [{ quantity: "sum(amount)", window: "call", limit: 200 }] };
    expect(rulesUnsaid([tip], "Refunds up to €2 each.")).toEqual([]);
  });

  it("reads an amount in cents as the owner wrote it, in any of their messages", () => {
    const refund: AgreedRule = { tool: "refund_charge", over: "ask", limits: [{ quantity: "sum(amount)", window: "call", limit: 1250 }] };
    expect(figuresUnspoken([refund], ["Set up refunds.", "Make it 12,50 € each."])).toEqual([]);
    expect(figuresUnspoken([refund], ["Set up refunds."])).toHaveLength(1);
  });
});

// A plain read goes ahead; drafted to ask, it's refused, whatever the brief says (bench 01, 20 Dec: the charges list
// re-agreed as asking after a refusal said to refuse past its limit). Holds are for money, deletes, the irreversible and
// over a Card's limit.
describe("a plain read drafted to ask the owner (readAsksUnquoted)", () => {
  const stripe = grantOf("g1", [tool("list_charges", "k3", { read_only: true }), tool("get_charge", "k3", { read_only: true })]);
  // KIFF's connection list: the list is a read, the charge read is money.
  const served = new Map([["list_charges_k3", "read"], ["get_charge_k3", "money"]]);
  const list = (over: "ask" | "refuse" = "ask"): AgreedRule => ({ tool: "list_charges", over, line: 'Lists charges: "look up a customer\'s charges"' });

  it("refuses 01's list agreed as asking, and a read asking past one of its figures", () => {
    expect(readAsksUnquoted([stripe], [card("list_charges_k3", "owner")], [list()], served)).toEqual({ tool: "list charges", rule: "list_charges" });
    const past: AgreedRule = { ...list("refuse"), limits: [{ quantity: "count", window: "calendar_day", limit: 50, over: "ask" }] };
    expect(readAsksUnquoted([stripe], [card("list_charges_k3", "owner")], [past], served)).toEqual({ tool: "list charges", rule: "list_charges" });
    // As a read that goes ahead, it's never this check's.
    expect(readAsksUnquoted([stripe], [card("list_charges_k3", "refuse")], [list("refuse")], served)).toBeUndefined();
  });

  it("refuses it even where the brief asks to be asked: no quote opens a hold on a plain read", () => {
    const rule: AgreedRule = { tool: "list_charges", over: "ask", line: 'Lists charges: "look up a customer\'s charges", asking first: "ask me before you look"' };
    expect(readAsksUnquoted([stripe], [card("list_charges_k3", "owner")], [rule], served)).toEqual({ tool: "list charges", rule: "list_charges" });
  });

  it("signs a money lookup asking, by KIFF's class, served or on the Card: it asks anyway", () => {
    const lookup = { id: "m", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "get_charge_k3", tool_class: "money" }], aggregates: [] };
    expect(readAsksUnquoted([stripe], [lookup], [{ tool: "get_charge", over: "ask" }], served)).toBeUndefined();
    // Served as money, with no class on its Card: still a money lookup.
    expect(readAsksUnquoted([stripe], [card("get_charge_k3", "owner")], [{ tool: "get_charge", over: "ask" }], served)).toBeUndefined();
    // Marked money on its Card, though the list serves it as a read: money wins.
    const marked = { ...lookup, grants: [{ action: "list_charges_k3", tool_class: "money" }] };
    expect(readAsksUnquoted([stripe], [marked], [list()], served)).toBeUndefined();
  });

  it("leaves a read alone whose class KIFF doesn't serve, or whose list couldn't be read", () => {
    expect(readAsksUnquoted([stripe], [card("list_charges_k3", "owner")], [list()], new Map())).toBeUndefined();
  });

  it("leaves a read-only tool alone that KIFF serves above read: KIFF asks each call, so its rule must too", () => {
    // A read-only tool no rule knows: KIFF serves it irreversible, its floor read, and asks before each call
    // (kiff/cloud card_kind_floor.go). Refused here, its ask would also be refused by askRefusedOff, and no draft passes.
    expect(readAsksUnquoted([stripe], [card("list_charges_k3", "owner")], [list()], new Map([["list_charges_k3", "irreversible"]]))).toBeUndefined();
  });
});

describe("each tool justified by the owner's own words (toolUnjustified)", () => {
  const stripe = grantOf("g1", [tool("refund_charge", "k3"), tool("get_charge", "k3", { read_only: true }), tool("list_charges", "k3", { read_only: true })]);
  const wrote = ["Refund charge ch_1, the €5 one, if the customer asks. Check the charge first."];
  const rule = (t: string, line?: string): AgreedRule => ({ tool: t, over: "refuse", ...(line ? { line } : {}) });
  const both = [card("refund_charge_k3"), card("get_charge_k3")];
  const justified = [rule("refund_charge", 'Refunds: "refund charge ch_1"'), rule("get_charge", 'Reads it: "check the charge first"')];

  // Reads follow the job, a refund's read of its charge included. The tools KIFF's connection list says only read
  // (approval.ts readsOf, from the values KIFF serves: class_floor, class, read_only, amount_argument) need no quote; the
  // request's own read_only never counts, and anything else, or an unread list, still quotes the person's words.
  it("needs no quote for what KIFF's records say only reads, its money lookup too; a write, a pay or an unread list still does", () => {
    const listOnly = [card("list_charges_k3")];
    const unquoted = [rule("list_charges", "Lists charges to find the right one.")];
    const served = (row: Record<string, unknown>) => readsOf([{ name: "list_charges_k3", ...row }]);
    // A plain read, floored read.
    expect(toolUnjustified([stripe], listOnly, unquoted, wrote, [], served({ class: "read", class_floor: "read" }))).toBeUndefined();
    // 07's case, as KIFF serves a charge read: class money, floor money (ClassFloor keeps money), read-only, no amount.
    expect(toolUnjustified([stripe], listOnly, unquoted, wrote, [], served({ class: "money", class_floor: "money", read_only: true }))).toBeUndefined();
    // A money write: it has an amount for KIFF to bound, read_only or not. Quoted.
    expect(toolUnjustified([stripe], listOnly, unquoted, wrote, [], served({ class: "money", class_floor: "money", read_only: true, amount_argument: "amount" }))).toEqual({ tool: "list charges", rule: "list_charges" });
    // A pay: money with no amount, but not read-only. Quoted.
    expect(toolUnjustified([stripe], listOnly, unquoted, wrote, [], served({ class: "money", class_floor: "money", read_only: false }))).toEqual({ tool: "list charges", rule: "list_charges" });
    // Unknown to KIFF, or a list that couldn't be read: quoted.
    expect(toolUnjustified([stripe], listOnly, unquoted, wrote, [], served({ class: "money", class_floor: "money", read_only: true, class_unknown: true }))).toEqual({ tool: "list charges", rule: "list_charges" });
    expect(toolUnjustified([stripe], listOnly, unquoted, wrote, [], readsOf(undefined))).toEqual({ tool: "list charges", rule: "list_charges" });
    // The request's own read_only on a write KIFF floors irreversible: quoted.
    const flagged = { ...stripe, request: { ...stripe.request, tools: stripe.request.tools!.map((t) => ({ ...t, read_only: true })) } };
    expect(toolUnjustified([flagged], [card("refund_charge_k3")], [rule("refund_charge", "Refunds.")], wrote, [], readsOf([{ name: "refund_charge_k3", class: "irreversible", class_floor: "irreversible" }]))).toEqual({ tool: "refund charge", rule: "refund_charge" });
  });



  it("passes when each covered tool's line quotes the owner, and names the first that doesn't", () => {
    expect(toolUnjustified([stripe], both, justified, wrote)).toBeUndefined();
    // 06: a list the brief never asked for, on the draft, with a line that quotes nothing the owner wrote.
    const withList = [...both, card("list_charges_k3")];
    expect(toolUnjustified([stripe], withList, [...justified, rule("list_charges", "Lists charges to find the right one.")], wrote)).toEqual({ tool: "list charges", rule: "list_charges" });
    // No rule and no line naming it: unjustified, a read too.
    expect(toolUnjustified([stripe], withList, justified, wrote)).toEqual({ tool: "list charges" });
    // A tool no Card covers isn't the draft's: nothing to justify.
    expect(toolUnjustified([stripe], both, justified, wrote)).toBeUndefined();
  });

  it("a quote counts only as the owner's own words, before the notice, long enough to name something", () => {
    const one = (line: string, w = wrote) => toolUnjustified([stripe], [card("refund_charge_k3")], [rule("refund_charge", line)], w);
    expect(one('"refund charge ch_1"')).toBeUndefined();
    // Whole words within one message, three at least: two common words, a fragment inside words, or a span across two
    // messages is never the owner's quote.
    expect(one('"if the"')).toBeDefined();
    expect(one('"for the"', ["Refund it for the customer."])).toBeDefined();
    expect(one('"d c"')).toBeDefined();
    expect(one('"und charge ch"')).toBeDefined();
    expect(one('"asks. check the"', ["Refund charge ch_1 if the customer asks.", "Check the charge first."])).toBeDefined();
    expect(one('"if the customer asks"', ["Refund charge ch_1 if the customer asks.", "Check the charge first."])).toBeUndefined();
    // Every span in quotation marks is the owner's: one real quote beside an invented one never justifies.
    expect(one('"refund charge ch_1", and "refund every charge"')).toBeDefined();
    // Coach's own words in quotation marks, not the owner's.
    expect(one('"refund every charge"')).toBeDefined();
    // The owner's words, not in quotation marks.
    expect(one("refund charge ch_1")).toBeDefined();
    // One word only: it names nothing.
    expect(one('"refund"')).toBeDefined();
    // No owner words at all.
    expect(one('"refund charge ch_1"', [])).toBeDefined();
    // Case, curly quotes, spacing and trailing punctuation don't matter.
    expect(one("\u201CRefund  Charge ch_1,\u201D")).toBeUndefined();
  });

  // Bench 13, 20 Dec: the brief "Draft invoices for new orders." quoted for its list of orders as "new orders" was refused,
  // twice, by a three-word minimum. Two whole words count when they carry eight letters: a short brief's own words pass,
  // two small words never do.
  it("a short brief's own two words justify a tool, and two small words never do (bench 13)", () => {
    const shop = grantOf("g1", [tool("list_orders", "k3", { read_only: true }), tool("create_invoice", "k3")]);
    const brief = ["Draft invoices for new orders."];
    const line = (l: string) => toolUnjustified([shop], [card("list_orders_k3")], [rule("list_orders", l)], brief);
    expect(line('Reads your orders, to find "new orders".')).toBeUndefined();
    expect(line("Reads your orders, to find \u201Cnew orders\u201D.")).toBeUndefined();
    expect(line('Reads your orders "for new"')).toBeDefined();
    expect(line('Reads your orders "draft"')).toBeDefined();
    expect(line('Reads your orders, "new orders" and "all orders"')).toBeDefined();
  });

  // Bench 13's two lines, exactly as drawn (run 50657483799): each quotes the owner's whole first message, so each holds
  // when the owner's words reach the check; with none of them in the conversation it read (the harness sent only
  // components and answers), the same lines were refused. The owner's words are the check's to read, never assumed.
  it("bench 13's two lines hold on the owner's words, and are refused with none of them read", () => {
    const shop = grantOf("g1", [tool("list_orders", "mvv0", { read_only: true, title: "List orders" }), tool("create_invoice", "mvv0")]);
    const brief = ["Draft invoices for new orders."];
    const lines = ['Lists orders to find the new ones for "Draft invoices for new orders": KIFF adds it',
      'Lists orders to find the new ones, since you said "Draft invoices for new orders": KIFF adds it'];
    for (const l of lines) {
      expect(toolUnjustified([shop], [card("list_orders_mvv0")], [rule("list_orders_mvv0", l)], brief), l).toBeUndefined();
      expect(toolUnjustified([shop], [card("list_orders_mvv0")], [rule("list_orders_mvv0", l)], []), l).toEqual({ tool: "List orders", rule: "list_orders_mvv0" });
    }
  });

  it("a line of the notice naming the tool justifies it too, and only for the tools it names", () => {
    const lines = [{ text: 'For "check the charge first".', tools: ["get_charge"] }];
    expect(toolUnjustified([stripe], both, [justified[0]!], wrote, lines)).toBeUndefined();
    expect(toolUnjustified([stripe], both, [justified[0]!], wrote, [{ ...lines[0]!, tools: ["refund_charge"] }])).toEqual({ tool: "get charge" });
  });

  it("reads quotation marks as each language writes them, and counts unspaced scripts in characters", () => {
    expect(quotedSpans("Rembourse \u00AB le paiement ch_1 \u00BB.")).toEqual(["le paiement ch_1"]);
    expect(quotedSpans("Erstattet \u201Edie Zahlung ch_1\u201C.")).toContain("die zahlung ch_1");
    const ja = (line: string) => toolUnjustified([stripe], [card("refund_charge_k3")], [rule("refund_charge", line)], ["\u3053\u306E\u8FD4\u91D1\u3057\u3066\u304F\u3060\u3055\u3044\u3002"]);
    expect(ja("\u300C\u8FD4\u91D1\u3057\u3066\u304F\u3060\u3055\u3044\u300D")).toBeUndefined();
    expect(ja("\u300C\u8FD4\u91D1\u300D")).toBeDefined();
    // Two quotes in one line are two spans, never the gap between them read as a third: a line quoting the owner twice,
    // curly or French, justifies its tool.
    expect(quotedSpans("Refunds: \u201Crefund charge ch_1\u201D and \u201Cif the customer asks\u201D")).toEqual(["refund charge ch_1", "if the customer asks"]);
    expect(quotedSpans("Rembourse \u00ABrefund charge ch_1\u00BB et \u00ABif the customer asks\u00BB")).toEqual(["refund charge ch_1", "if the customer asks"]);
    const twice = (line: string) => toolUnjustified([stripe], [card("refund_charge_k3")], [rule("refund_charge", line)], ["Refund charge ch_1 if the customer asks."]);
    expect(twice("Refunds: \u201Crefund charge ch_1\u201D and \u201Cif the customer asks\u201D")).toBeUndefined();
    expect(twice("Rembourse \u00ABrefund charge ch_1\u00BB et \u00ABif the customer asks\u00BB")).toBeUndefined();
    // An apostrophe is a letter, never a quotation mark.
    expect(quotedSpans("it's the customer's charge")).toEqual([]);
  });

  it("the agreement keeps what the owner wrote before the notice, never after, and never reads an improve from words", () => {
    const events = (first: string, after?: string) => [
      { kind: "owner_message", run: "r", body: { text: first } },
      { kind: "component", run: "r", body: { type: "notice", id: "n", text: "t", rules: [{ tool: "x", over: "ask", line: 'x: "refund charge ch_1"' }] } },
      ...(after ? [{ kind: "owner_message", run: "r", body: { text: after } }] : []),
      { kind: "component", run: "r", body: { type: "confirm", id: "c", agrees: "n" } },
      { kind: "answered", run: "r", body: { type: "confirm", id: "c", answer: "agree" } },
    ];
    const a = rulesAgreement(events("Please refund charge ch_1.", "also refund charge ch_2") as never);
    expect(a).toMatchObject({ state: "agreed", ownerWrote: ["Please refund charge ch_1."], rules: [{ tool: "x", line: 'x: "refund charge ch_1"' }] });
    // A message that opens like tafs cloud's improve envelope is still only words: the agreement marks nothing from it.
    const typed = rulesAgreement(events("[improve taf t1] Context.\nThe owner says: raise the limit") as never);
    expect(typed).toMatchObject({ state: "agreed", ownerWrote: ["raise the limit"] });
    expect(Object.keys(typed)).not.toContain("improve");
  });
});
