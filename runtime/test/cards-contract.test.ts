/**
 * E1, "the agreement → the Cards tafs builds": one table, each row a fixed brief (the agreed rules, the taf's tools with
 * KIFF's served class) and the exact Cards tafs cloud builds from it, or the exact reason it builds none. No model, no
 * network. Each row says why, citing the Setup Eval run it guards where one does. The served side of the same Cards
 * (KIFF's gate on them against the agreement) is the approval invariant's table (approval.test.ts, rules.ts askUnheld).
 */
import { describe, expect, it } from "vitest";
import { askingCardID, briefOf, cardsFor, lookupsCardID, moneyWriteCards, payCardID, withBuilt, type Brief, type BriefTool } from "../src/cloud/cards.js";
import { cardsFromRules, grantSuffix, moneyCardsOf, moneyCardsOff, payRulesOff, payShapeOff, readsCountDropped, rulesMismatch, rulesOf, rulesUnnamedFigures, type AgreedRule } from "../src/cloud/rules.js";
import { browseOpensOff, moneyLookupsOff, type ApprovalGrant } from "../src/cloud/approval.js";
import { ITEM_CARD_BODIES, itemCardsCheck } from "../src/cloud/items-mcp.js";

const AGENT = "refunds-x";
const brief = (tools: BriefTool[], rules: AgreedRule[] = []): Brief => ({ agent: AGENT, tools, rules });
const lookup = (name = "read_charge"): BriefTool => ({ name, readOnly: true, kiffClass: "money" });
const read = (name = "list_charges", kiffClass: string | undefined = "read"): BriefTool => ({ name, readOnly: true, ...(kiffClass ? { kiffClass } : {}) });
const write = (name = "create_refund", kiffClass = "money"): BriefTool => ({ name, readOnly: false, kiffClass });
const sum = (window: string, limit: number, over?: "ask" | "refuse", per?: string) => ({ quantity: "sum(amount)", window, limit, ...(over ? { over } : {}), ...(per ? { per } : {}) });
const count = (window: string, limit: number, over?: "ask" | "refuse") => ({ quantity: "count", window, limit, ...(over ? { over } : {}) });
/** The refund's refused Card as moneyCardsOf builds it: each call's cap as per_action_max, the totals as aggregates. */
const refused = (action: string, caps: number[], aggregates: unknown[]) => ({
  id: `${AGENT}-${action}-refused`, subject: AGENT, domain: "gateway", on_exceed: "refuse",
  grants: [{ action, opens: [{ class: "money", within: true }], ...(caps.length ? { per_action_max: caps.map((max) => ({ quantity: "sum(amount)", max })) } : {}) }],
  aggregates,
});

describe("E1: the agreement → the Cards tafs builds (cards.ts, rules.ts moneyCardsOf)", () => {
  // B1. Runs 2, 3, 18 (I3: money_lookup on the charge read, refused twice): the lookup left on a money Card, or a plain
  // read put on the lookups' Card. Built here, the lookups' Card holds the lookups alone, opens money and nothing else,
  // has no total of its own and comes home: KIFF asks before every money-class call.
  it("B1: a money lookup gets the one lookups' Card, opening money only, held for the owner", () => {
    expect(cardsFor(brief([lookup(), read(), write("create_refund")], [{ tool: "read_charge", over: "ask" }]))).toEqual([{
      id: lookupsCardID(AGENT), subject: AGENT, domain: "gateway", on_exceed: "owner",
      grants: [{ action: "read_charge", opens: [{ class: "money" }] }], aggregates: [],
    }]);
  });

  // B2, B3. Run 21 ("signs what was agreed": the charge read agreed "asks you each time for now" was signed on a Card KIFF ran
  // unasked). A read KIFF serves a class for, agreed as asking each time, is built on the asking reads' Card: a count of 0
  // a calendar day held for the owner, which KIFF serves as asking (kiff/cloud#847). A read KIFF serves no class for (run 21's
  // real shape: planque and KIFF's gateway name the tool apart) is never built: Coach's draft check refuses it unproved.
  it("B2, B3: a read agreed as asking each time is built to ask every call, only where KIFF serves its class", () => {
    const card = (grants: unknown[]) => ({ id: askingCardID(AGENT), subject: AGENT, domain: "gateway", on_exceed: "owner", grants,
      aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] });
    expect(cardsFor(brief([read()], [{ tool: "list_charges", over: "ask" }]))).toEqual([card([{ action: "list_charges" }])]);
    // "0 a day, asked" is the same agreement.
    expect(cardsFor(brief([read()], [{ tool: "list_charges", over: "refuse", limits: [count("calendar_day", 0, "ask")] }]))).toEqual([card([{ action: "list_charges" }])]);
    // A tool planque marks read-only that KIFF classes otherwise is never opened here, whatever its class.
    for (const kiffClass of ["irreversible", "write", "delete"]) {
      expect(cardsFor(brief([read("stripe_api_details", kiffClass)], [{ tool: "stripe_api_details", over: "ask" }]))).toEqual([]);
    }
    // No class served: nothing built.
    expect(cardsFor(brief([{ name: "read_charge", readOnly: true }], [{ tool: "read_charge", over: "ask" }]))).toEqual([]);
    // A read with a figure past which it asks (500 a day) isn't asking each time: not this Card's.
    expect(cardsFor(brief([read()], [{ tool: "list_charges", over: "ask", limits: [count("calendar_day", 500)] }]))).toEqual([]);
  });

  // B17. A write the owner agreed asks them each time (an app set up on their pick: "every change asks you until you open
  // it"; a delete asked each time) goes on the asking Card: a count of 0 a day, held, opening delete or irreversible where
  // KIFF closes it and nothing for a plain write; a money write with no amount figure opening money, since KIFF holds every
  // call of it (bench 18 and 20, 20 Dec). A money tool with figures, a pay, a fill and click, or one KIFF serves no class for
  // is never built here.
  it("B17: a write agreed as asking each time is built to ask every call, opening only a class KIFF closes", () => {
    const rules: AgreedRule[] = ["send_reply", "delete_customer", "archive_ticket", "create_refund", "export_all"].map((tool) => ({ tool, over: "ask" as const }));
    const built = cardsFor(brief([write("send_reply", "write"), write("delete_customer", "delete"), write("archive_ticket", "irreversible"), write("create_refund", "money"),
      { name: "export_all", readOnly: false }], rules));
    expect(built).toEqual([{ id: askingCardID(AGENT), subject: AGENT, domain: "gateway", on_exceed: "owner",
      grants: [{ action: "send_reply" }, { action: "delete_customer", opens: [{ class: "delete" }] }, { action: "archive_ticket", opens: [{ class: "irreversible" }] }, { action: "create_refund", opens: [{ class: "money" }] }],
      aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] }]);
    // A read and a write so agreed share the one asking Card.
    expect(cardsFor(brief([read(), write("send_reply", "write")], [{ tool: "list_charges", over: "ask" }, { tool: "send_reply", over: "refuse", limits: [count("calendar_day", 0, "ask")] }]))
      .map((c) => c.grants.map((g) => g.action))).toEqual([["list_charges", "send_reply"]]);
  });

  // B18. Items: the agreement doesn't carry "keeps what it makes" as data, so the item Cards stay Coach's, kept as drafted by
  // the built set and held exactly by the item check: only ITEM_CARD_BODIES under the taf's agent pass.
  it("B18: the built set keeps Coach's item Cards as drafted, and the item check holds them to tafs cloud's bodies", () => {
    const items = ITEM_CARD_BODIES.map((c) => ({ ...c, subject: AGENT }));
    expect(withBuilt(items, cardsFor(brief([lookup()])))).toEqual([...items, ...cardsFor(brief([lookup()]))]);
    expect(itemCardsCheck(items, AGENT, true)).toBeUndefined();
    expect(itemCardsCheck([{ ...items[0]!, aggregates: [{ quantity: "count", limit: 600, window: "calendar_day" }] }, items[1]], AGENT, true)).toBeDefined();
  });

  // B19. A write that moves no money is limited by calls, each day's count with `measure: effects`, each figure on the Card
  // of its own answer, exactly as agreed.
  it("B19: a write's agreed counts are built exactly, refused and asked apart, counted by effects", () => {
    const rules: AgreedRule[] = [{ tool: "send_reply", over: "refuse", limits: [count("calendar_day", 20), count("calendar_day", 10, "ask"), { ...count("lifetime", 1), per: "ticket_id" }] }];
    expect(cardsFor(brief([write("send_reply", "write")], rules))).toEqual([
      { id: `${AGENT}-send_reply-refused`, subject: AGENT, domain: "gateway", on_exceed: "refuse", grants: [{ action: "send_reply" }],
        aggregates: [{ quantity: "count", limit: 20, window: "calendar_day", measure: "effects" }, { quantity: "count", limit: 1, window: "lifetime", measure: "effects", per: "ticket_id" }] },
      { id: `${AGENT}-send_reply-held`, subject: AGENT, domain: "gateway", on_exceed: "owner", grants: [{ action: "send_reply" }],
        aggregates: [{ quantity: "count", limit: 10, window: "calendar_day", measure: "effects" }] },
    ]);
    // A delete's counts open delete; a write with an amount is a money tool's (moneyWriteCards), never counted here.
    expect(cardsFor(brief([write("delete_customer", "delete")], [{ tool: "delete_customer", over: "refuse", limits: [count("calendar_day", 5)] }]))[0]!.grants)
      .toEqual([{ action: "delete_customer", opens: [{ class: "delete" }] }]);
    expect(cardsFor(brief([write("send_reply", "write")], [{ tool: "send_reply", over: "refuse", limits: [count("calendar_day", 5), sum("calendar_day", 100)] }]))
      .flatMap((c) => c.aggregates).some((a) => (a as { measure?: string }).measure === "effects")).toBe(false);
  });

  // B22. What the asking Card and the count Cards never take, under a rule that asks each time or counts: a tool planque
  // marks read-only, whatever KIFF classes it (a read only by its class, B2/B3); the browser's fill and click (its own Card,
  // B15); a checkout pay (its purchase rule, B14); an item tool (Coach's item Cards, B18). Each guard in plainWrite, one row.
  it("B22: a read-only tool, a fill and click, a pay and an item tool are never on the asking or count Cards", () => {
    const asks = (tool: string): AgreedRule => ({ tool, over: "ask" });
    const counts = (tool: string): AgreedRule => ({ tool, over: "refuse", limits: [count("calendar_day", 5)] });
    for (const rule of [asks, counts]) {
      for (const cls of ["delete", "write", "irreversible"]) {
        expect(cardsFor(brief([{ name: "purge_cache", readOnly: true, kiffClass: cls }], [rule("purge_cache")])), `read-only ${cls}`).toEqual([]);
      }
      expect(cardsFor(brief([{ name: "browse_pay_hxqb", readOnly: false, kiffClass: "write" }], [rule("browse_pay_hxqb")])), "a pay").toEqual([]);
      expect(cardsFor(brief([{ name: "tafs_create_item", readOnly: false, kiffClass: "write" }], [rule("tafs_create_item")])), "an item tool").toEqual([]);
      // The fill and click is built once, as its own Card asking every call, never on the asking or a count Card.
      expect(cardsFor({ agent: "shop-x", tools: [{ name: "browse_act_hxqb", readOnly: false, kiffClass: "irreversible" }], rules: [rule("browse_act_hxqb")] })).toEqual([{
        id: expect.any(String), subject: "shop-x", domain: "gateway", on_exceed: "owner",
        grants: [{ action: "browse_act_hxqb", opens: [{ class: "irreversible" }] }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] }]);
    }
  });

  // B4. The owner's rule for 2.6 (18 Dec): most actions flow; asking is only for money, delete, the irreversible and over a
  // limit. A read KIFF classes read, with no rule or one agreed as going ahead, gets no Card: KIFF's floor runs it.
  it("B4: a plain read flows: no Card is built for it, with no rule or one that goes ahead", () => {
    expect(cardsFor(brief([read()]))).toEqual([]);
    expect(cardsFor(brief([read()], [{ tool: "list_charges", over: "refuse" }]))).toEqual([]);
  });

  // B5 and B6. Money and delete start closed: with no agreed rule, nothing built opens either. A write's Card is built only
  // from a rule with a figure on its amount; a delete is never opened by the builder.
  it("B5, B6: with no agreed rule, no built Card opens money or delete", () => {
    for (const tools of [[write("create_refund", "money")], [write("delete_customer", "delete")], [write("create_refund"), write("delete_customer", "delete")]]) {
      const built = cardsFor(brief(tools));
      expect(built.flatMap((c) => c.grants.flatMap((g) => (g.opens ?? []).map((o) => o.class)))).toEqual([]);
    }
    // An agreed rule with no figure that doesn't ask each time opens nothing either (asked each time, it's B17's).
    expect(cardsFor(brief([write("delete_customer", "delete")], [{ tool: "delete_customer", over: "refuse" }]))).toEqual([]);
    // Nor does a write agreed with no figure get a count: the builder never makes one up (L2's gate on a draft that does is
    // rules.ts rulesUnnamedFigures).
    expect(cardsFor(brief([write("send_reply", "write")], [{ tool: "send_reply", over: "refuse" }]))).toEqual([]);
  });

  // 19 Dec, the Android 200 read-back: a reads-only scheduled taf agreed its reads as "KIFF adds it" (over refuse, no figure of
  // the owner's), and its read Card carried only KIFF's own guard, held past it as KIFF holds it. Approve refused "differently
  // past the limit" in a loop. A Card whose only figures on the tool are KIFF's guard (by its origin, never its number) holds
  // nothing of the owner's, so its on_exceed is KIFF's. An owner's figure, even one equal to KIFF's count, is still matched.
  it("never matches KIFF's own guard's on_exceed to a rule with no figure of the owner's, and still matches every owner's figure", () => {
    const guard = { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" };
    const reads: AgreedRule[] = [{ tool: "outlook_query_emails", over: "refuse" }];
    const grants = [{ id: "g1", status: "connected", digest: "d", request: { tools: [{ name: "outlook_query_emails", read_only: true }] } }] as unknown as ApprovalGrant[];
    const readCard = (extra: Record<string, unknown>) => ({ id: `${AGENT}-reads`, subject: AGENT, domain: "gateway", grants: [{ action: "outlook_query_emails", gate: "limits" }], ...extra });
    // KIFF's guard alone under a rule that refuses: held past it is refused, refused past it is no mismatch (cut 1's bench, 20 Dec,
    // x-b168c7b7bad8: a read under KIFF's own count refuses past it; the owner agreed "refuse").
    expect(rulesMismatch(grants, [readCard({ on_exceed: "owner", aggregates: [guard] })], reads)).toMatchObject({ kind: "on_exceed", over: "refuse", onExceed: "owner" });
    expect(rulesMismatch(grants, [readCard({ on_exceed: "refuse", aggregates: [guard] })], reads)).toBeUndefined();
    expect(rulesMismatch(grants, [readCard({ aggregates: [guard] })], reads)).toMatchObject({ kind: "on_exceed", onExceed: "owner" });
    // A Card with no figure at all is matched as before (never exempt): held where the rule refuses is refused.
    expect(rulesMismatch(grants, [readCard({ aggregates: [] })], reads)).toMatchObject({ kind: "on_exceed" });
    // Only a rule that refuses: one that asks each time is matched as before, guard or not.
    expect(rulesMismatch(grants, [readCard({ on_exceed: "refuse", aggregates: [guard] })], [{ tool: "outlook_query_emails", over: "ask" }])).toMatchObject({ kind: "on_exceed" });
    // The same count with no guard origin is a figure of the owner's: still matched, and refused.
    expect(rulesMismatch(grants, [readCard({ on_exceed: "owner", aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day" }] })], reads))
      .toMatchObject({ kind: "on_exceed", over: "refuse", onExceed: "owner" });
    // A per-call maximum beside the guard is the owner's: still matched.
    expect(rulesMismatch(grants, [readCard({ on_exceed: "owner", aggregates: [guard], grants: [{ action: "outlook_query_emails", gate: "limits", per_action_max: [{ quantity: "count", max: 5 }] }] })], reads))
      .toMatchObject({ kind: "on_exceed" });
    // Only where KIFF says the calls go ahead ("none" or "limits"): a read KIFF asks for each call (E2 run 12), one whose gate
    // may ask for some calls, and one with no gate at all are matched as before.
    for (const g of [{ gate: "asks" }, { gate: "limits", gate_else: "asks" }, { gate: "unknown" }, {}]) {
      expect(rulesMismatch(grants, [readCard({ on_exceed: "owner", aggregates: [guard], grants: [{ action: "outlook_query_emails", ...g }] })], reads), JSON.stringify(g))
        .toMatchObject({ kind: "on_exceed" });
    }
    // A rule with a figure of the owner's is never exempt, even beside a Card whose only total is KIFF's guard.
    const owned: AgreedRule[] = [{ tool: "outlook_query_emails", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 50 }] }];
    expect(rulesMismatch(grants, [readCard({ on_exceed: "owner", aggregates: [guard] })], owned)).toBeDefined();
    // A rule with a figure of the owner's is matched as before, guard or not.
    const counted: AgreedRule[] = [{ tool: "outlook_query_emails", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 50 }] }];
    expect(rulesMismatch(grants, [readCard({ on_exceed: "owner", aggregates: [guard, { quantity: "count", limit: 50, window: "calendar_day" }] })], counted))
      .toMatchObject({ kind: "on_exceed" });
  });

  // 20 Dec: a write whose agreed rule refuses, on a Card whose only figure is KIFF's guard, is held to "refuse" as a read is: a
  // Card at "owner" there would let a call the owner refused be approved past KIFF's count. Writes are meant, not only reads.
  it("holds a write whose rule refuses to on_exceed refuse on a Card with only KIFF's guard", () => {
    const guard = { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" };
    const grants = [{ id: "g1", status: "connected", digest: "d", request: { tools: [{ name: "outlook_send_email" }] } }] as unknown as ApprovalGrant[];
    const sendCard = (onExceed: string) => ({ id: `${AGENT}-send`, subject: AGENT, domain: "gateway", on_exceed: onExceed, grants: [{ action: "outlook_send_email", gate: "limits" }], aggregates: [guard] });
    const refusing: AgreedRule[] = [{ tool: "outlook_send_email", over: "refuse" }];
    expect(rulesMismatch(grants, [sendCard("owner")], refusing)).toMatchObject({ kind: "on_exceed", over: "refuse", onExceed: "owner" });
    expect(rulesMismatch(grants, [sendCard("refuse")], refusing)).toBeUndefined();
  });

  // 19 Dec, the fresh French chat on Android 200: the reads agreed as "KIFF adds it" with "then ask" (Coach's over: "ask" on
  // KIFF's own count, which the parser drops as KIFF's, kiffsCountOnly). The owner read the read as going ahead; past KIFF's
  // count is no figure of theirs. So it's exempt like "then refuse", and a rule that asks each call is still matched.
  it("never matches KIFF's own guard's on_exceed to a read agreed as KIFF's count then ask, and still matches an ask on each call", () => {
    const guard = { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" };
    const grants = [{ id: "g1", status: "connected", digest: "d", request: { tools: [{ name: "outlook_query_emails", read_only: true }] } }] as unknown as ApprovalGrant[];
    const readCard = (extra: Record<string, unknown>) => ({ id: `${AGENT}-reads`, subject: AGENT, domain: "gateway", grants: [{ action: "outlook_query_emails", gate: "limits" }], ...extra });
    const kiffsThen = (over: "ask" | "refuse") => readsCountDropped(rulesOf({ type: "notice", rules: [{ tool: "outlook_query_emails", over, limits: [{ quantity: "count", window: "calendar_day", limit: 10000 }] }] })!, grants);
    for (const over of ["ask", "refuse"] as const) {
      for (const onExceed of ["owner", "refuse"]) {
        // "Then ask" stays KIFF's; "then refuse" is the owner's refusal past KIFF's count, so its Card must say refuse (20 Dec).
        const held = rulesMismatch(grants, [readCard({ on_exceed: onExceed, aggregates: [guard] })], kiffsThen(over));
        if (over === "refuse" && onExceed === "owner") expect(held, `${over}/${onExceed}`).toMatchObject({ kind: "on_exceed" });
        else expect(held, `${over}/${onExceed}`).toBeUndefined();
      }
      // No guard on the Card (KIFF added none): matched as before.
      expect(rulesMismatch(grants, [readCard({ on_exceed: over === "ask" ? "refuse" : "owner", aggregates: [] })], kiffsThen(over))).toMatchObject({ kind: "on_exceed" });
      // A gate that may ask, beside the guard: matched as before.
      expect(rulesMismatch(grants, [readCard({ on_exceed: over === "ask" ? "refuse" : "owner", aggregates: [guard], grants: [{ action: "outlook_query_emails", gate: "limits", gate_else: "asks" }] })], kiffsThen(over)))
        .toMatchObject({ kind: "on_exceed" });
    }
    // Asks each call (no figure at all, over ask): matched as before, guard or not.
    expect(rulesMismatch(grants, [readCard({ on_exceed: "refuse", aggregates: [guard] })], [{ tool: "outlook_query_emails", over: "ask" }])).toMatchObject({ kind: "on_exceed" });
  });

  // B7. Limits carried exactly (run 10: a read signed on a 10,000/day count in place of the agreed 500 a day; run 14: a
  // revised Card without its opening). Each refused figure on the refused Card, as stated: the cap on each call, the day's total.
  it("B7: refused past €50 a call and €200 a day is one refused Card with exactly those figures", () => {
    const rules: AgreedRule[] = [{ tool: "create_refund", over: "refuse", limits: [sum("call", 5000), sum("calendar_day", 20000)] }];
    expect(cardsFor(brief([write()], rules))).toEqual([refused("create_refund", [5000], [{ quantity: "sum(amount)", limit: 20000, window: "calendar_day" }])]);
  });

  // B8. A figure that asks goes on the held Card, as the owner set it; a held Card with no amount of its own carries the
  // refused Card's cap on each call (KIFF bounds every money Card), and past it the refused Card wins.
  it("B8: an asked figure is a held Card beside the refused one, carrying the refused cap only where it bounds no amount", () => {
    const base = [sum("call", 5000, "refuse"), sum("calendar_day", 20000, "refuse")];
    const heldCard = (caps: number[], aggregates: unknown[]) => ({
      id: `${AGENT}-create_refund-held`, subject: AGENT, domain: "gateway", on_exceed: "owner",
      grants: [{ action: "create_refund", opens: [{ class: "money", within: true }], per_action_max: caps.map((max) => ({ quantity: "sum(amount)", max })) }], aggregates,
    });
    // Asks past €20 a call: its own cap, nothing copied.
    expect(cardsFor(brief([write()], [{ tool: "create_refund", over: "refuse", limits: [...base, sum("call", 2000, "ask")] }])))
      .toEqual([refused("create_refund", [5000], [{ quantity: "sum(amount)", limit: 20000, window: "calendar_day" }]), heldCard([2000], [])]);
    // The approval check reads each cap as its own figure: €20 asks on the held Card, €50 refuses on the refused one. A
    // figure of that shape the owner didn't agree (€30) is still refused.
    const two: AgreedRule[] = [{ tool: "create_refund", over: "refuse", limits: [...base, sum("call", 2000, "ask")] }];
    const grants = [{ id: "g1", status: "connected", digest: "d", request: { tools: [{ name: "create_refund", read_only: false }] } }] as unknown as ApprovalGrant[];
    const pair = cardsFor(brief([write()], two));
    expect(rulesMismatch(grants, pair, two)).toBeUndefined();
    const off = pair.map((c) => (c.on_exceed === "owner" ? { ...c, grants: [{ ...c.grants[0]!, per_action_max: [{ quantity: "sum(amount)", max: 3000 }] }] } : c));
    expect(rulesMismatch(grants, off, two)).toBeDefined();
    // Each agreed figure is on a Card: the held Card alone (no €50 refused) or the refused Card alone (no €20 asked) is refused.
    expect(rulesMismatch(grants, pair.filter((c) => c.on_exceed === "owner"), two)).toMatchObject({ kind: "figure", agreed: 5000 });
    expect(rulesMismatch(grants, pair.filter((c) => c.on_exceed === "refuse"), two)).toMatchObject({ kind: "figure", agreed: 2000 });
    // The two caps swapped across the Cards (€50 held, €20 refused) are refused: each cap is on the Card of its own answer.
    const swapped = pair.map((c) => ({ ...c, grants: [{ ...c.grants[0]!, per_action_max: [{ quantity: "sum(amount)", max: c.on_exceed === "owner" ? 5000 : 2000 }] }] }));
    expect(rulesMismatch(grants, swapped, two)).toBeDefined();
    expect(moneyCardsOff(grants, swapped, two, AGENT)).toBeDefined();
    // Asks past 5 refunds a day: a count bounds no amount, so the held Card carries the refused €50 cap beside it.
    expect(cardsFor(brief([write()], [{ tool: "create_refund", over: "refuse", limits: [...base, count("calendar_day", 5, "ask")] }])))
      .toEqual([refused("create_refund", [5000], [{ quantity: "sum(amount)", limit: 20000, window: "calendar_day" }]), heldCard([5000], [{ quantity: "count", limit: 5, window: "calendar_day" }])]);
  });

  // B9. A per-item total keeps its item, window and figure exactly.
  it("B9: a total for each order keeps its per, window and limit, beside a total over the whole window", () => {
    const rules: AgreedRule[] = [{ tool: "create_refund", over: "refuse", limits: [sum("call", 5000), sum("lifetime", 10000, undefined, "order_id"), sum("calendar_day", 20000)] }];
    expect(cardsFor(brief([write()], rules))).toEqual([refused("create_refund", [5000], [{ quantity: "sum(amount)", limit: 10000, window: "lifetime", per: "order_id" }, { quantity: "sum(amount)", limit: 20000, window: "calendar_day" }])]);
    // Alone, a total for each item is never the person's: a money call runs on its own only inside a total over the whole
    // window that they signed, so the rules say neither, and Coach asks.
    expect(cardsFor(brief([write()], [{ tool: "create_refund", over: "refuse", limits: [sum("call", 5000), sum("lifetime", 10000, undefined, "order_id")] }]))).toEqual([]);
  });

  // B10. Figures that give no Card KIFF signs build none and say why: the person's figure to change, never one added here.
  it("B10: figures KIFF can't bound build nothing, with the exact reason", () => {
    const why = (limits: AgreedRule["limits"]) => moneyCardsOf({ tool: "create_refund", over: "refuse", limits }, "create_refund", AGENT);
    expect(why([sum("call", 5000)])).toBe("refused_total");
    expect(why([sum("call", 5000), count("calendar_day", 10)])).toEqual(expect.any(Array));
    expect(moneyCardsOf({ tool: "create_refund", over: "refuse", limits: [sum("call", 5000, "ask"), count("calendar_day", 10)] }, "create_refund", AGENT)).toBe("refused_bound");
    expect(why([sum("calendar_day", 20000), count("calendar_day", 5, "ask")])).toBe("held_bound");
    // A total for each item stands for no total over the window, and a cap that asks isn't "ask me each time".
    expect(why([sum("call", 5000), sum("lifetime", 10000, undefined, "order_id"), sum("call", 2000, "ask")])).toBe("refused_total");
    // Unbuilt is never a Card: cardsFor leaves the tool out, and moneyWriteCards says why.
    const b = brief([write()], [{ tool: "create_refund", over: "refuse", limits: [sum("call", 5000)] }]);
    expect(cardsFor(b)).toEqual([]);
    expect(moneyWriteCards(b)).toEqual([{ action: "create_refund", unbuilt: "refused_total" }]);
  });

  // B11, B12. One Card per agreed rule: each money write its own pair, the lookups one Card between them, a tool on two
  // grants read once.
  it("B11, B12: one Card per agreed rule, and a tool on two grants is read once", () => {
    const limits = [sum("call", 5000), sum("calendar_day", 20000)];
    const built = cardsFor(brief([write("create_refund"), write("create_credit"), lookup("read_charge"), lookup("read_payment")],
      [{ tool: "create_refund", over: "refuse", limits }, { tool: "create_credit", over: "refuse", limits }]));
    expect(built.map((c) => c.id)).toEqual([`${AGENT}-create_refund-refused`, `${AGENT}-create_credit-refused`, lookupsCardID(AGENT)]);
    expect(built.find((c) => c.id === lookupsCardID(AGENT))!.grants.map((g) => g.action)).toEqual(["read_charge", "read_payment"]);
    const twice = briefOf(AGENT, [
      { id: "grt_aa11", request: { tools: [{ name: "read_charge", read_only: true }] } },
      { id: "grt_bb22", request: { tools: [{ name: "read_charge", read_only: true }] } },
    ], new Map([["read_charge", "money"]]), []);
    expect(twice.tools.map((t) => t.name)).toEqual(["read_charge"]);
    expect(cardsFor(twice).flatMap((c) => c.grants.map((g) => g.action))).toEqual(["read_charge"]);
  });

  // B13. The built Cards replace, never sit beside, Coach's grants over the same tools (run 3: a lookup's leftover read as
  // shared): KIFF applies every Card covering a call.
  it("B13: built Cards replace Coach's grants over their tools; Coach's other grants stay", () => {
    const drafted = [
      { id: "coach", subject: AGENT, on_exceed: "refuse", grants: [{ action: "read_charge" }, { action: "list_charges" }], aggregates: [] },
      { id: "only-lookup", subject: AGENT, on_exceed: "owner", grants: [{ action: "READ_CHARGE" }], aggregates: [] },
    ];
    const built = cardsFor(brief([lookup()]));
    expect(withBuilt(drafted, built)).toEqual([{ ...drafted[0], grants: [{ action: "list_charges" }] }, ...built]);
  });

  // B14. A pay's ways are the owner's ticks, in their order (the desk account's replay, 15 Dec: ways never asked).
  // The ways are Coach's pick on the rule the person agreed (pay ways are packing, never a question).
  it("B14: a pay's Card carries its rule's ways, in their order; with no currency, none is built", () => {
    const rule: AgreedRule = { tool: "browse_pay", over: "refuse", ways: ["shop_system", "card_on_page"], limits: [sum("call", 5000), sum("calendar_day", 20000)] };
    const pay = (currency = "EUR"): Brief => ({ agent: "shop-x", suffix: grantSuffix("grt_k3zz"), rules: [rule],
      tools: [{ name: "browse_pay_k3zz", readOnly: false, kiffClass: "money" }], pay: { currency, categories: ["stationery_stores_office_and_school_supply_stores"] } });
    const built = cardsFor(pay());
    expect(built.map((c) => c.id)).toEqual([payCardID("shop-x", "browse_pay_k3zz")]);
    expect((built[0]!.grants[0]!.purchase as { ways: string[] }).ways).toEqual(["shop_system", "card_on_page"]);
    expect(cardsFor(pay(""))).toEqual([]);
  });

  // B15. The browser's fill and click: KIFF classes it irreversible until reviewed, so every call asks.
  it("B15: a fill and click opens irreversible only, and asks every call with no guard beside it", () => {
    expect(cardsFor({ agent: "shop-x", tools: [{ name: "browse_act_hxqb", readOnly: false, kiffClass: "irreversible" }] })).toEqual([{
      id: "shop-x-browser-acts", subject: "shop-x", domain: "gateway", on_exceed: "owner",
      grants: [{ action: "browse_act_hxqb", opens: [{ class: "irreversible" }] }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }],
    }]);
  });

  // B16. Every built set passes the checks Coach's draft meets: built ⊆ the invariant at approval.
  it("B16: the built set passes the same checks as a draft", () => {
    const rules: AgreedRule[] = [{ tool: "create_refund", over: "refuse", limits: [sum("call", 5000), sum("calendar_day", 20000), sum("call", 2000, "ask")] },
      { tool: "read_charge", over: "ask" }, { tool: "list_charges", over: "ask" }, { tool: "delete_customer", over: "ask" },
      { tool: "send_reply", over: "refuse", limits: [count("calendar_day", 20), count("calendar_day", 10, "ask")] }];
    const b = brief([write(), lookup(), read(), write("delete_customer", "delete"), write("send_reply", "write")], rules);
    const grants = [{ id: "g1", status: "connected", digest: "d", request: { tools: b.tools.map((t) => ({ name: t.name, read_only: t.readOnly })) } }] as unknown as ApprovalGrant[];
    const built = cardsFor(b);
    const shown = built.map((c) => ({ ...c, grants: c.grants.map((g) => ({ ...g, tool_class: b.tools.find((t) => t.name === g.action)?.kiffClass })) }));
    expect(cardsFromRules(grants, rules, AGENT).every((m) => "cards" in m)).toBe(true);
    expect(moneyCardsOff(grants, built, rules, AGENT)).toBeUndefined();
    expect(moneyLookupsOff(shown, grants)).toBeUndefined();
    expect(browseOpensOff(built)).toBeUndefined();
    expect(payRulesOff(grants, built, rules, [])).toBeUndefined();
    expect(payShapeOff(built)).toBeUndefined();
    // The asking reads' count of 0 is the rule as agreed, never a figure the owner didn't read.
    expect(rulesMismatch(grants, shown, rules)).toBeUndefined();
    expect(rulesUnnamedFigures(grants, shown, rules)).toEqual([]);
  });
});
