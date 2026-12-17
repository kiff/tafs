import { describe, expect, it } from "vitest";
import { CARD_LINES_LINE, type CardLine, cardLinesOff, cardLinesOn, categoryOf, LIVE_CATEGORIES, linesOffWords } from "../src/cloud/card-lines.js";
import { COACH_SKILLS } from "../src/coach-skills.js";

/*
 * The Card as lines by category (design/card-lines.md, protect-the-job §4): the draft carries the lines the person reads,
 * in four groups, and tafs cloud checks their ids against what the Cards do, never their words. The two jobs are the
 * design's worked examples: S7's Refunds taf, and a browser taf checking prices on shops.
 */

const AGENT = "agt_refunds";
// S7's copy: refunds refused past €204 a call and €408 a day, one per payment; its lookups on a Card of their own.
const REFUND_CARDS = [
  { id: "r", subject: AGENT, domain: "gateway", on_exceed: "refuse",
    grants: [{ action: "stripe_refund_rfnd", tool_class: "money", opens: [{ class: "money" }], per_action_max: [{ quantity: "sum(amount)", max: 20400 }] }],
    aggregates: [{ quantity: "sum(amount)", limit: 40800, window: "calendar_day" }, { quantity: "count", limit: 1, window: "lifetime", per: "charge" }] },
  { id: "l", subject: AGENT, domain: "gateway", on_exceed: "refuse",
    grants: [{ action: "stripe_get_charge_rfnd", tool_class: "money", opens: [{ class: "money" }] }, { action: "stripe_get_customer_rfnd", tool_class: "read" }],
    aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] },
];
const REFUND_TOOLS = [
  { name: "stripe_refund_rfnd" }, { name: "stripe_get_charge_rfnd", read_only: true }, { name: "stripe_get_customer_rfnd", read_only: true },
];
const REFUND_RULES = [{ tool: "stripe_refund", over: "refuse" as const, currency: "EUR", limits: [
  { quantity: "sum(amount)", window: "call", limit: 20400 }, { quantity: "sum(amount)", window: "calendar_day", limit: 40800 },
  { quantity: "count", window: "lifetime", limit: 1, per: "charge" },
] }];
const REFUND_LINES: CardLine[] = [
  { group: "goes_ahead", category: "money", words: "Refunds a payment, up to €204 each and €408 a day, one refund per payment" },
  { group: "goes_ahead", category: "read", words: "Looks up the payments and customers the job needs" },
  { group: "cant", category: "unclear", words: "Anything it can't read clearly, it doesn't do" },
];
const refunds = (over: Partial<Parameters<typeof cardLinesOff>[0]> = {}) =>
  cardLinesOff({ cards: REFUND_CARDS, tools: REFUND_TOOLS, rules: REFUND_RULES, lines: REFUND_LINES, doors: [], ...over });

// A browser taf on shops, reads alone.
const SHOP_CARDS = [{ id: "s", subject: "agt_shop", domain: "gateway", on_exceed: "refuse",
  grants: [{ action: "browse_open_4vxj", tool_class: "read" }, { action: "browse_read_4vxj", tool_class: "read" }, { action: "browse_product_data_4vxj", tool_class: "read" }],
  aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] }];
const SHOP_LINES: CardLine[] = [
  { group: "goes_ahead", category: "read", words: "Reads pages and products on the four shops you named" },
  { group: "cant", category: "unclear", words: "Anything it can't read clearly, it doesn't do" },
  { group: "cant", category: "change", words: "Changes, sends or buys nothing" },
];
const shop = (over: Partial<Parameters<typeof cardLinesOff>[0]> = {}) =>
  cardLinesOff({ cards: SHOP_CARDS, tools: [], rules: [], lines: SHOP_LINES, doors: [], ...over });

describe("a Card's lines by category, checked by id", () => {
  it("signs the two worked jobs' lines", () => {
    expect(refunds()).toBeUndefined();
    expect(shop()).toBeUndefined();
  });

  it("reads a tool's category from structure: KIFF's class, a browser tool's own, and a lookup as a read", () => {
    expect(categoryOf({ action: "stripe_refund_rfnd", tool_class: "money" }, false)).toBe("money");
    expect(categoryOf({ action: "stripe_get_charge_rfnd", tool_class: "money" }, true)).toBe("read");
    expect(categoryOf({ action: "gmail_reply_x1y2", tool_class: "irreversible" }, false)).toBe("change");
    expect(categoryOf({ action: "notion_delete_x1y2", tool_class: "delete" }, false)).toBe("change");
    expect(categoryOf({ action: "browse_product_data_4vxj", tool_class: "read" }, false)).toBe("read");
    expect(categoryOf({ action: "browse_act_4vxj", tool_class: "irreversible" }, false)).toBe("search");
    expect(categoryOf({ action: "browse_pay_4vxj", tool_class: "money" }, false)).toBe("money");
    expect(categoryOf({ action: "browse_hand_4vxj" }, false)).toBe("identity");
    expect(categoryOf({ action: "acme_thing", tool_class: "write", kind_unknown: true }, false)).toBe("unclear");
  });

  it("refuses an opened category with no line, or with two", () => {
    expect(refunds({ lines: REFUND_LINES.filter((l) => l.category !== "read") })).toMatchObject({ code: "line_missing", category: "read" });
    expect(refunds({ lines: [...REFUND_LINES, { group: "goes_ahead", category: "read", words: "Reads again" }] })).toMatchObject({ code: "line_twice", category: "read" });
  });

  it("refuses a line for a category no Card opens, unless it's under Can't", () => {
    expect(shop({ lines: [...SHOP_LINES, { group: "asks_first", category: "send", words: "Asks before it sends" }] })).toMatchObject({ code: "line_unopened", category: "send" });
  });

  it("refuses a Can't line for a category the Cards open: it would understate what the Card lets through", () => {
    expect(refunds({ lines: [...REFUND_LINES.filter((l) => l.category !== "money"), { group: "cant", category: "money", words: "Never refunds" }] }))
      .toMatchObject({ code: "line_group", category: "money" });
  });

  it("refuses Goes ahead where every call is held, and Asks you first where calls run within figures", () => {
    const held = [{ ...REFUND_CARDS[0]!, on_exceed: "owner", aggregates: [...REFUND_CARDS[0]!.aggregates, { quantity: "count", limit: 0, window: "calendar_day" }] }, REFUND_CARDS[1]!];
    expect(refunds({ cards: held })).toMatchObject({ code: "line_group", category: "money" });
    expect(refunds({ cards: held, lines: REFUND_LINES.map((l) => (l.category === "money" ? { ...l, group: "asks_first" as const } : l)) })).toBeUndefined();
    expect(refunds({ lines: REFUND_LINES.map((l) => (l.category === "money" ? { ...l, group: "asks_first" as const } : l)) })).toMatchObject({ code: "line_group" });
  });

  // A Card set to refuse with a count of 0 a day lets no call through: its line can only be under Can't, never Goes ahead.
  it("draws a category whose every Card refuses every call under Can't, never as going ahead", () => {
    const shut = [{ ...REFUND_CARDS[1], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] }, REFUND_CARDS[0]];
    const lines = (group: CardLine["group"]) => REFUND_LINES.map((l) => (l.category === "read" ? { ...l, group } : l));
    expect(refunds({ cards: shut, lines: lines("goes_ahead") })).toEqual({ code: "line_group", category: "read", want: ["cant"] });
    expect(refunds({ cards: shut, lines: lines("cant") })).toBeUndefined();
    // Every covering Card applies (KIFF's mandate Request): one that refuses every call shuts the tool, whatever another
    // Card lets through, so the line stays under Can't.
    expect(refunds({ cards: [...shut, { ...REFUND_CARDS[1], id: "l2" }], lines: lines("goes_ahead") })).toEqual({ code: "line_group", category: "read", want: ["cant"] });
    // KIFF reads a Card with no on_exceed as one that refuses (no policy), so at 0 it shuts too; one that comes home asks.
    const { on_exceed: _gone, ...noPolicy } = shut[0]!;
    expect(refunds({ cards: [noPolicy, REFUND_CARDS[0]], lines: lines("goes_ahead") })).toEqual({ code: "line_group", category: "read", want: ["cant"] });
    expect(refunds({ cards: [{ ...shut[0]!, on_exceed: "owner" }, REFUND_CARDS[0]], lines: lines("cant") })).toEqual({ code: "line_group", category: "read", want: ["asks_first"] });
  });

  it("never draws Goes ahead for a category that isn't live, whatever the Card does", () => {
    expect(LIVE_CATEGORIES).not.toContain("data_out");
    const out = [{ ...SHOP_CARDS[0]!, grants: [...SHOP_CARDS[0]!.grants, { action: "acme_share_link", tool_class: "write", gate: "limits", gate_why: "access" }] }];
    const lines: CardLine[] = [...SHOP_LINES, { group: "goes_ahead", category: "data_out", words: "Shares a link to the list" }];
    expect(shop({ cards: out, lines })).toMatchObject({ code: "line_not_live", category: "data_out" });
  });

  // A step on a page goes ahead where the Cards let it run, as the owner asked; asks first where a Card holds it.
  it("draws search as going ahead where the Cards let a page step run, and asking first where a Card holds it", () => {
    expect(LIVE_CATEGORIES).toContain("search");
    const act = [{ ...SHOP_CARDS[0]!, grants: [...SHOP_CARDS[0]!.grants, { action: "browse_act_4vxj", tool_class: "irreversible" }] }];
    const search = (group: CardLine["group"]): CardLine[] => [...SHOP_LINES, { group, category: "search", words: "Searches each shop for the item" }];
    expect(shop({ cards: act, lines: search("goes_ahead") })).toBeUndefined();
    expect(shop({ cards: act, lines: search("asks_first") })).toMatchObject({ code: "line_group", category: "search" });
    const held = [...act, { id: "h", subject: "agt_shop", domain: "gateway", on_exceed: "owner", grants: [{ action: "browse_act_4vxj", tool_class: "irreversible" }],
      aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] }];
    expect(shop({ cards: held, lines: search("asks_first") })).toBeUndefined();
    expect(shop({ cards: held, lines: search("goes_ahead") })).toMatchObject({ code: "line_group", category: "search" });
  });

  it("wants one unclear line: under Asks you first only where a Card holds such calls, else under Can't", () => {
    expect(shop({ lines: SHOP_LINES.filter((l) => l.category !== "unclear") })).toMatchObject({ code: "unclear_line" });
    expect(shop({ lines: SHOP_LINES.map((l) => (l.category === "unclear" ? { ...l, group: "asks_first" as const } : l)) })).toMatchObject({ code: "unclear_line" });
    const unknown = [{ id: "u", subject: "agt_shop", domain: "gateway", on_exceed: "owner", grants: [{ action: "acme_thing", tool_class: "write", kind_unknown: true }],
      aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] }];
    const lines: CardLine[] = [{ group: "asks_first", category: "unclear", words: "Anything it can't read clearly asks you first" }];
    expect(cardLinesOff({ cards: unknown, tools: [], rules: [], lines, doors: [] })).toBeUndefined();
  });

  it("writes only the agreed figures, the notice's whoever proposed them, never one Coach worked out", () => {
    const worked = REFUND_LINES.map((l) => (l.category === "read" ? { ...l, words: "Looks up to 10000 payments a day" } : l));
    expect(refunds({ lines: worked })).toMatchObject({ code: "line_figure", figure: "10000" });
    // Where the lines are on, the approval's tap agrees to the figures the notice showed, whoever proposed them: a
    // proposed €408 is written, and leaving it out is refused, so the two checks never refuse each other.
    const proposed = [{ ...REFUND_RULES[0]!, limits: REFUND_RULES[0]!.limits.map((l) => (l.window === "calendar_day" ? { ...l, origin: "proposed" as const } : l)) }];
    expect(refunds({ rules: proposed })).toBeUndefined();
    expect(refunds({ rules: proposed, lines: REFUND_LINES.map((l) => (l.category === "money" ? { ...l, words: "Refunds up to €204 each, one refund per payment" } : l)) }))
      .toMatchObject({ code: "money_figures_unsaid", figure: "408" });
    // A figure the owner gave is said in their currency's units: €204 is 20400 minor units, and "204,00" is the same figure.
    expect(refunds({ lines: REFUND_LINES.map((l) => (l.category === "money" ? { ...l, words: "Refunds up to 204,00 € each and 408 € a day, 1 per payment" } : l)) })).toBeUndefined();
  });

  it("gives a replying door its own line: Goes ahead on auto, Asks you first on ask", () => {
    const door = (replies: "auto" | "ask") => [{ id: "email", replies }];
    const reply = (group: CardLine["group"]): CardLine => ({ group, category: "send", door: "email", words: "Answers the person who wrote, through its door" });
    expect(refunds({ doors: door("auto") })).toMatchObject({ code: "door_line", door: "email" });
    expect(refunds({ doors: door("auto"), lines: [...REFUND_LINES, reply("goes_ahead")] })).toBeUndefined();
    expect(refunds({ doors: door("ask"), lines: [...REFUND_LINES, reply("goes_ahead")] })).toMatchObject({ code: "door_line", door: "email" });
    expect(refunds({ doors: door("ask"), lines: [...REFUND_LINES, reply("asks_first")] })).toBeUndefined();
    // A door line for a door the taf hasn't, or that doesn't reply, is a line for nothing.
    expect(refunds({ lines: [...REFUND_LINES, reply("goes_ahead")] })).toMatchObject({ code: "door_line", door: "email" });
  });

  it("refuses a line it can't read: an unknown group or category, or no words", () => {
    expect(refunds({ lines: [...REFUND_LINES, { group: "maybe", category: "read", words: "x" } as never] })).toMatchObject({ code: "line_shape" });
    expect(refunds({ lines: [...REFUND_LINES, { group: "cant", category: "teleport", words: "x" } as never] })).toMatchObject({ code: "line_shape" });
    expect(refunds({ lines: [...REFUND_LINES, { group: "cant", category: "send", words: " " }] })).toMatchObject({ code: "line_shape" });
  });

  // The owner's own test, in user words (16 Dec): a price check in their Chrome was offered "Fill in and click on a page" on
  // four shops, which covers any form there. Until a site's search box is told apart from its other forms (category 2),
  // the line for it asks every time and can't say it goes ahead, whatever words Coach writes.
  it("draws a Chrome price check's fill and click as asking every time, never as going ahead", () => {
    const chrome = [{ ...SHOP_CARDS[0]! }, { id: "a", subject: "agt_shop", domain: "gateway", on_exceed: "owner",
      grants: [{ action: "browse_act_9pqz", tool_class: "irreversible", opens: [{ class: "irreversible" }] }],
      aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] }];
    const asks: CardLine = { group: "asks_first", category: "search", words: "Searches each shop through its own box, asking you each time" };
    expect(shop({ cards: chrome, lines: [...SHOP_LINES, asks] })).toBeUndefined();
    expect(shop({ cards: chrome, lines: [...SHOP_LINES, { ...asks, group: "goes_ahead" }] })).toMatchObject({ code: "line_group", category: "search", want: ["asks_first"] });
    expect(shop({ cards: chrome })).toMatchObject({ code: "line_missing", category: "search" });
  });

  // Reviews of the first head: a line's figure is in its currency's units, read with its own decimal mark, and one line
  // for a category asks only when every tool in it is held.
  it("reads the owner's amounts in their currency's units, and never a minor unit or another currency's scale", () => {
    expect(refunds({ lines: REFUND_LINES.map((l) => (l.category === "money" ? { ...l, words: "Refunds up to 20400 each and €408 a day" } : l)) }))
      .toMatchObject({ code: expect.stringMatching(/^(line_figure|money_figures_unsaid)$/) });
    const yenCards = [{ ...REFUND_CARDS[0]!, grants: [{ ...REFUND_CARDS[0]!.grants[0]!, per_action_max: [{ quantity: "sum(amount)", max: 1500 }] }],
      aggregates: [{ quantity: "count", limit: 1, window: "lifetime", per: "charge" }] }, REFUND_CARDS[1]!];
    const yen = [{ ...REFUND_RULES[0]!, currency: "JPY", limits: [{ quantity: "sum(amount)", window: "call", limit: 1500 }, { quantity: "count", window: "lifetime", limit: 1, per: "charge" }] }];
    const say = (words: string) => refunds({ cards: yenCards, rules: yen, lines: REFUND_LINES.map((l) => (l.category === "money" ? { ...l, words } : l)) });
    expect(say("Refunds up to ¥1,500 each, 1 per payment")).toBeUndefined();
    expect(say("Refunds up to ¥1,500 each, or ¥15 in all")).toMatchObject({ code: "line_figure", figure: "15" });
    expect(say("Refunds up to ¥15 each")).toMatchObject({ code: "money_figures_unsaid", figure: "1500" });
  });

  it("reads a decimal mark before one or two digits, and a thousands group before three", () => {
    const rules = [{ tool: "browse_read", over: "refuse" as const, limits: [{ quantity: "count", window: "calendar_day", limit: 15 }] }];
    const counted = (limit: number) => [{ ...SHOP_CARDS[0]!, aggregates: [{ quantity: "count", limit, window: "calendar_day" }] }];
    const say = (words: string) => shop({ cards: counted(15), rules, lines: SHOP_LINES.map((l) => (l.category === "read" ? { ...l, words } : l)) });
    expect(say("Reads 1.5 pages")).toMatchObject({ code: "line_figure", figure: "1.5" });
    expect(say("Reads up to 15 pages a day")).toBeUndefined();
    const big = [{ tool: "x", over: "refuse" as const, limits: [{ quantity: "count", window: "calendar_day", limit: 1500 }] }];
    expect(shop({ cards: counted(1500), rules: big, lines: SHOP_LINES.map((l) => (l.category === "read" ? { ...l, words: "Reads up to 1.500 pages a day" } : l)) })).toBeUndefined();
    // A list of counts is two numbers, never a decimal (a Words read: "items 1, 2" read as 1.2 loops Coach's redraft), and a
    // space joins digits only before exactly three ("1 500" is 1500; "15 2" is 15 and 2).
    const two = [{ tool: "x", over: "refuse" as const, limits: [{ quantity: "count", window: "calendar_day", limit: 15 }, { quantity: "count", window: "rolling_1h", limit: 2 }] }];
    const both = [{ ...SHOP_CARDS[0]!, aggregates: [{ quantity: "count", limit: 15, window: "calendar_day" }, { quantity: "count", limit: 2, window: "rolling_1h" }] }];
    const listed = (words: string) => shop({ cards: both, rules: two, lines: SHOP_LINES.map((l) => (l.category === "read" ? { ...l, words } : l)) });
    expect(listed("Reads up to 15, 2 an hour")).toBeUndefined();
    expect(listed("Reads up to 15 2 an hour")).toBeUndefined();
    expect(shop({ cards: counted(1500), rules: big, lines: SHOP_LINES.map((l) => (l.category === "read" ? { ...l, words: "Reads up to 1 500 pages a day" } : l)) })).toBeUndefined();
    // French writes the narrow no-break space: "1\u202f500" is 1500 too.
    expect(shop({ cards: counted(1500), rules: big, lines: SHOP_LINES.map((l) => (l.category === "read" ? { ...l, words: "Lit jusqu'à 1\u202f500 pages par jour" } : l)) })).toBeUndefined();
  });

  it("draws a category as asking only when every tool in it is held: one Card holding a change never speaks for another", () => {
    const cards = [
      { id: "a", subject: AGENT, domain: "gateway", on_exceed: "owner", grants: [{ action: "update_order", tool_class: "write" }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] },
      { id: "b", subject: AGENT, domain: "gateway", on_exceed: "refuse", grants: [{ action: "delete_customer", tool_class: "delete" }], aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] },
    ];
    const lines = (group: CardLine["group"]): CardLine[] => [{ group, category: "change", words: "Changes orders and customers" }, { group: "cant", category: "unclear", words: "Anything it can't read clearly, it doesn't do" }];
    const off = (group: CardLine["group"]) => cardLinesOff({ cards, tools: [], rules: [], lines: lines(group), doors: [] });
    expect(off("asks_first")).toMatchObject({ code: "line_group", category: "change" });
    expect(off("goes_ahead")).toBeUndefined();
    // Both held: it asks.
    const both = [cards[0]!, { ...cards[1]!, on_exceed: "owner", aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] }];
    expect(cardLinesOff({ cards: both, tools: [], rules: [], lines: lines("asks_first"), doors: [] })).toBeUndefined();
  });

  // Two probes from the Security read: a tool no rule knows, left unheld, and a read that may hand out access.
  // tafs cloud's own item tools come with no class on their fixed Cards (draft-the-card's exact bodies): they're known by
  // name, a write of the taf's own items as a change and a read of them as a read, never as a tool no rule knows.
  it("knows tafs cloud's own item tools by name: writing items is a change, reading them is a read", () => {
    const items = [
      { id: "items-write", subject: "agt_shop", on_exceed: "refuse", grants: [{ action: "tafs_create_item" }, { action: "tafs_update_item" }], aggregates: [{ quantity: "count", limit: 500, window: "calendar_day" }] },
      { id: "items-read", subject: "agt_shop", on_exceed: "refuse", grants: [{ action: "tafs_list_items" }, { action: "tafs_read_item" }], aggregates: [{ quantity: "count", limit: 2000, window: "calendar_day" }] },
    ];
    expect(categoryOf({ action: "tafs_create_item" }, false)).toBe("change");
    expect(categoryOf({ action: "tafs_read_item" }, false)).toBe("read");
    const lines: CardLine[] = [
      { group: "goes_ahead", category: "change", words: "Keeps what it makes as items" },
      { group: "goes_ahead", category: "read", words: "Reads its own items" },
      { group: "cant", category: "unclear", words: "Anything it can't read clearly, it doesn't do" },
    ];
    expect(cardLinesOff({ cards: items, tools: [], rules: [], lines, doors: [] })).toBeUndefined();
  });

  it("refuses a tool no rule knows that runs unheld: no line can say what it does", () => {
    const unknown = (onExceed: string, limit: number) => [{ id: "u", subject: "agt_shop", domain: "gateway", on_exceed: onExceed,
      grants: [{ action: "acme_thing", tool_class: "irreversible", kind_unknown: true }], aggregates: [{ quantity: "count", limit, window: "calendar_day" }] }];
    const lines = (group: CardLine["group"]): CardLine[] => [{ group, category: "unclear", words: "Anything it can't read clearly asks you first" }];
    expect(cardLinesOff({ cards: unknown("refuse", 50), tools: [], rules: [], lines: lines("cant"), doors: [] })).toMatchObject({ code: "unclear_unheld" });
    expect(cardLinesOff({ cards: unknown("owner", 0), tools: [], rules: [], lines: lines("asks_first"), doors: [] })).toBeUndefined();
    // Shut (refused at 0 a day): it never runs, so nothing runs unheld, and its one line is under Can't.
    expect(cardLinesOff({ cards: unknown("refuse", 0), tools: [], rules: [], lines: lines("cant"), doors: [] })).toBeUndefined();
  });

  it("never says a category goes ahead when none of its calls does: a shut tool beside a held one asks first", () => {
    const zero = { quantity: "count", limit: 0, window: "calendar_day" };
    const cards = [
      { id: "a", subject: "agt_shop", domain: "gateway", on_exceed: "refuse", grants: [{ action: "gmail_send_a1b2", tool_class: "send" }], aggregates: [zero] },
      { id: "b", subject: "agt_shop", domain: "gateway", on_exceed: "owner", grants: [{ action: "slack_post_c3d4", tool_class: "send" }], aggregates: [zero] },
    ];
    const lines = (group: CardLine["group"]): CardLine[] => [
      { group, category: "send", words: "Sends messages" }, { group: "cant", category: "unclear", words: "Anything it can't read clearly, it doesn't do" }];
    const off = (group: CardLine["group"]) => cardLinesOff({ cards, tools: [], rules: [], lines: lines(group), doors: [] });
    // gmail's every call is refused, slack's every call waits for the owner: no send goes ahead.
    expect(off("goes_ahead")).toMatchObject({ code: "line_group", category: "send", want: ["asks_first"] });
    expect(off("asks_first")).toBeUndefined();
    // With a tool that does go ahead beside the shut one, the category goes ahead.
    const open = [cards[0]!, { ...cards[1]!, aggregates: [{ quantity: "count", limit: 20, window: "calendar_day" }] }];
    expect(cardLinesOff({ cards: open, tools: [], rules: [], lines: [{ group: "goes_ahead", category: "send", words: "Sends messages" }, lines("cant")[1]!], doors: [] })).toBeUndefined();
  });

  it("draws a tool whose calls may hand out access as data leaving, asking each time, never going ahead", () => {
    const share = [{ id: "d", subject: "agt_shop", domain: "gateway", on_exceed: "owner",
      grants: [{ action: "drive_get_file_x1y2", tool_class: "read", gate: "asks", gate_why: "access" }],
      aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] }];
    const base: CardLine[] = [{ group: "cant", category: "unclear", words: "Anything it can't read clearly, it doesn't do" }];
    const off = (group: CardLine["group"]) => cardLinesOff({ cards: share, tools: [], rules: [], lines: [...base, { group, category: "data_out", words: "Shares a file's link, asking you first" }], doors: [] });
    expect(off("asks_first")).toBeUndefined();
    expect(off("goes_ahead")).toMatchObject({ code: "line_not_live", category: "data_out" });
    expect(cardLinesOff({ cards: share, tools: [], rules: [], lines: [...base, { group: "goes_ahead", category: "read", words: "Reads files" }], doors: [] })).toMatchObject({ code: "line_missing", category: "data_out" });
  });

  // KIFF asks the owner (gate "asks") only where a Card covering the call comes home (on_exceed "owner"); with none, a Card
  // set to refuse refuses that ask. So a line can't say "asks you first" over Cards that would refuse it.
  it("refuses a line whose figure is another kind of call's: a line promises only its own calls' limits", () => {
    // The owner agreed 20 sends a day, held on the send's Card; a read line that says "up to 20" promises a limit no read has.
    const send = { id: "s2", subject: AGENT, domain: "gateway", on_exceed: "refuse", grants: [{ action: "gmail_send_rfnd", tool_class: "send" }],
      aggregates: [{ quantity: "count", limit: 20, window: "calendar_day" }] };
    const rules = [...REFUND_RULES, { tool: "gmail_send", over: "refuse" as const, limits: [{ quantity: "count", window: "calendar_day", limit: 20 }] }];
    const lines = (read: string, sends: string): CardLine[] => [...REFUND_LINES.map((l) => (l.category === "read" ? { ...l, words: read } : l)),
      { group: "goes_ahead", category: "send", words: sends }];
    const tools = [...REFUND_TOOLS, { name: "gmail_send_rfnd" }];
    expect(refunds({ cards: [...REFUND_CARDS, send], tools, rules, lines: lines("Looks up the payments the job needs", "Sends up to 20 emails a day") })).toBeUndefined();
    expect(refunds({ cards: [...REFUND_CARDS, send], tools, rules, lines: lines("Looks up to 20 payments a day", "Sends the emails the job needs") }))
      .toMatchObject({ code: "figure_elsewhere", figure: "20", category: "read" });
    // KIFF's own count is never a line's figure, even where a rule happens to agree the same number.
    expect(refunds({ rules: [...REFUND_RULES, { tool: "x", over: "refuse" as const, limits: [{ quantity: "count", window: "calendar_day", limit: 10000 }] }],
      lines: lines("Looks up to 10000 payments a day", "x").slice(0, 3) })).toMatchObject({ code: "figure_elsewhere", category: "read" });
  });

  // Where the lines are on (TAFS_CARD_LINES), Coach is told so in its start, by the exact line its skill names.
  it("is on per account, as TAFS_PHONE_TENANTS is, and tells Coach by the line its skill names", () => {
    const was = process.env.TAFS_CARD_LINES;
    try {
      delete process.env.TAFS_CARD_LINES;
      expect(cardLinesOn("t1")).toBe(false);
      process.env.TAFS_CARD_LINES = "t2+t1";
      expect([cardLinesOn("t1"), cardLinesOn("t3"), cardLinesOn(undefined)]).toEqual([true, false, false]);
      process.env.TAFS_CARD_LINES = "on";
      expect(cardLinesOn("t3")).toBe(true);
      process.env.TAFS_CARD_LINES = "off";
      expect(cardLinesOn("t1")).toBe(false);
    } finally {
      if (was === undefined) delete process.env.TAFS_CARD_LINES; else process.env.TAFS_CARD_LINES = was;
    }
    const skill = COACH_SKILLS.find((k) => k.name === "draft-the-card")!.body.replace(/\s+/g, " ");
    expect(skill).toContain(`"${CARD_LINES_LINE}"`);
  });

  // The card-lines e2e (17 Dec): Coach drafted with the setup read's suffix on tools returned without one, and with no
  // lines, learning they were needed only from the failed approval. The step that calls kiff_draft says both itself.
  it("has Coach's kiff_draft step name each tool as returned and carry the lines on its first draft", () => {
    const skill = COACH_SKILLS.find((k) => k.name === "draft-the-card")!.body.replace(/\s+/g, " ");
    const step = skill.slice(skill.indexOf("(kiff_draft) over the connected tools"), skill.indexOf("then show a new approval"));
    expect(step).toContain("every kiff_draft carries its `lines`, the first one included");
    expect(skill).toContain("exactly as `tools` and planque's status return each one");
    expect(skill).toContain("is that tool's alone");
  });

  // The Code read's two probes: money drawn as asking while an app's money tool runs unheld, and a closed line not under Can't.
  it("draws money as its Cards do: asking or handed only when every money tool is the browser's pay", () => {
    const pay = { id: "p", subject: AGENT, domain: "gateway", on_exceed: "owner", grants: [{ action: "browse_pay_4vxj", tool_class: "money" }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] };
    const cards = [...REFUND_CARDS, pay];
    const money = (group: CardLine["group"]) => REFUND_LINES.map((l) => (l.category === "money" ? { ...l, group } : l));
    expect(refunds({ cards, lines: money("asks_first") })).toMatchObject({ code: "line_group", category: "money" });
    expect(refunds({ cards, lines: money("goes_ahead") })).toBeUndefined();
    const payAlone = [REFUND_CARDS[1]!, pay];
    // With the refund's Card gone, no line says its figures: the pay's own line hands the checkout over.
    const handed = REFUND_LINES.map((l) => (l.category === "money" ? { ...l, group: "hands_to_you" as const, words: "Hands you the checkout to pay" } : l));
    expect(refunds({ cards: payAlone, rules: [], lines: handed })).toBeUndefined();
    expect(refunds({ cards: payAlone, lines: money("goes_ahead") })).toMatchObject({ code: "line_group", category: "money" });
  });

  it("puts the closed group only under Can't", () => {
    for (const group of ["goes_ahead", "asks_first", "hands_to_you"] as const) {
      expect(shop({ lines: [...SHOP_LINES, { group, category: "closed", words: "Changes, sends or shares on its own" }] })).toMatchObject({ code: "line_group", category: "closed" });
    }
    expect(shop({ lines: [...SHOP_LINES, { group: "cant", category: "closed", words: "Changes, sends or shares nothing" }] })).toBeUndefined();
  });

  // The Money read: with one approval, the tap on the lines makes the money figures the owner's, so the money line names
  // every amount the money Cards hold, never a refund Card approved under a line with no amount.
  it("refuses a money line that leaves out an amount its Cards hold", () => {
    const say = (words: string) => refunds({ lines: REFUND_LINES.map((l) => (l.category === "money" ? { ...l, words } : l)) });
    expect(say("Refunds a payment the job names, one refund per payment")).toMatchObject({ code: "money_figures_unsaid", figure: "204" });
    expect(say("Refunds up to €204 each, one refund per payment")).toMatchObject({ code: "money_figures_unsaid", figure: "408" });
    expect(say("Refunds up to €204 each and €408 a day, one refund per payment")).toBeUndefined();
    // An amount in the agreed rules that no Card holds is still one the person agrees to: the line names it too.
    const more = [{ ...REFUND_RULES[0]!, limits: [...REFUND_RULES[0]!.limits, { quantity: "sum(amount)", window: "rolling_7d", limit: 100000 }] }];
    expect(refunds({ rules: more })).toMatchObject({ code: "money_figures_unsaid", figure: "1000" });
    // No currency to say them in: refused, never drawn as bare minor units.
    expect(refunds({ rules: [{ ...REFUND_RULES[0]!, currency: undefined as never }] })).toMatchObject({ code: "money_figures_unsaid" });
    // No rules notice came first: the Card's caps were never shown, so a line can't say them, and the draft is refused.
    expect(refunds({ rules: [], lines: REFUND_LINES.map((l) => (l.category === "money" ? { ...l, words: "Refunds a payment" } : l)) }))
      .toMatchObject({ code: "money_card_unagreed", amount: 20400 });
    // A Card's cap that differs from the agreed one, per item too, is refused the same way.
    const perOrderCard = [{ ...REFUND_CARDS[0]!, aggregates: [...REFUND_CARDS[0]!.aggregates, { quantity: "sum(amount)", limit: 30000, window: "lifetime", per: "order" }] }, REFUND_CARDS[1]!];
    expect(refunds({ cards: perOrderCard })).toMatchObject({ code: "money_card_unagreed", amount: 30000 });
    // A total per item ("up to €300 an order") is an amount the person agrees to as well: the line names it.
    const perOrder = [{ ...REFUND_RULES[0]!, limits: [...REFUND_RULES[0]!.limits, { quantity: "sum(amount)", window: "lifetime", limit: 30000, per: "order" }] }];
    expect(refunds({ rules: perOrder })).toMatchObject({ code: "money_figures_unsaid", figure: "300" });
    const perOrderWords = REFUND_LINES.map((l) => (l.category === "money" ? { ...l, words: "Refunds a payment, up to €204 each, €408 a day and €300 an order, one refund per payment" } : l));
    expect(refunds({ cards: perOrderCard, rules: perOrder, lines: perOrderWords })).toBeUndefined();
    // Each rule's amounts in its own currency: a second rule in yen is said in yen, never scaled as euros.
    const twoCurrencies = [...REFUND_RULES, { tool: "stripe_payout", over: "refuse" as const, currency: "JPY", limits: [{ quantity: "sum(amount)", window: "call", limit: 1500 }] }];
    const payout = { id: "y", subject: AGENT, domain: "gateway", on_exceed: "refuse",
      grants: [{ action: "stripe_payout_rfnd", tool_class: "money", opens: [{ class: "money" }], per_action_max: [{ quantity: "sum(amount)", max: 1500 }] }],
      aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] };
    const both = (words: string) => refunds({ cards: [...REFUND_CARDS, payout], rules: twoCurrencies, lines: REFUND_LINES.map((l) => (l.category === "money" ? { ...l, words } : l)) });
    expect(both("Refunds a payment, up to €204 each and €408 a day, one refund per payment, payouts up to ¥1500")).toBeUndefined();
    expect(both("Refunds a payment, up to €204 each and €408 a day, one refund per payment, payouts up to ¥15")).toMatchObject({ code: "money_figures_unsaid", figure: "1500" });
  });

  // Two Cards on one refund tool, one opening money: the tool moves money, so it's never drawn as Can't.
  it("opens money where any Card on the tool opens it, so a second Card without the opening never closes it", () => {
    const second = { id: "r2", subject: AGENT, domain: "gateway", on_exceed: "refuse", grants: [{ action: "stripe_refund_rfnd", tool_class: "money" }], aggregates: [] };
    const cards = [...REFUND_CARDS, second];
    expect(refunds({ cards })).toBeUndefined();
    const never = REFUND_LINES.map((l) => (l.category === "money" ? { group: "cant" as const, category: "money" as const, words: "Never moves money" } : l));
    expect(refunds({ cards, lines: never })).toMatchObject({ code: "line_group", category: "money" });
  });

  // A tool that hands out access on some calls only: those ask (data_out), and its other calls are its class's own line.
  it("draws a tool that hands out on some calls as data_out and as its own class, each in the group its gate makes true", () => {
    // Its Card comes home (over: owner), so KIFF's ask for the calls that hand out is held for the owner, never refused.
    const sharing = [{ ...SHOP_CARDS[0]!, on_exceed: "owner", aggregates: [{ quantity: "count", limit: 20, window: "calendar_day" }],
      grants: [...SHOP_CARDS[0]!.grants, { action: "acme_share_list", tool_class: "write", gate: "asks", gate_why: "access", gate_else: "limits" }] }];
    const out: CardLine = { group: "asks_first", category: "data_out", words: "Asks you before it shares a link to the list" };
    const change = (group: CardLine["group"], words: string): CardLine => ({ group, category: "change", words });
    const base = SHOP_LINES.filter((l) => l.category !== "change");
    expect(shop({ cards: sharing, lines: [...base, out, change("goes_ahead", "Updates the list")] })).toBeUndefined();
    expect(shop({ cards: sharing, lines: [...base, out, change("cant", "Changes nothing")] })).toMatchObject({ code: "line_group", category: "change" });
    expect(shop({ cards: sharing, lines: [...base, out] })).toMatchObject({ code: "line_missing", category: "change" });
    // Every call hands out (no gate_else): data_out alone.
    const every = [{ ...sharing[0]!, grants: sharing[0]!.grants.map((g) => ({ ...g, gate_else: undefined })) }];
    expect(shop({ cards: every, lines: [...SHOP_LINES, out] })).toBeUndefined();
  });

  // A Card whose money is closed (no money opening): KIFF refuses every refund, so it reads as one that can't.
  it("draws a money tool whose Card doesn't open money as Can't, never as going ahead", () => {
    const closed = [{ ...REFUND_CARDS[0]!, grants: [{ ...REFUND_CARDS[0]!.grants[0]!, opens: undefined }] }, REFUND_CARDS[1]!];
    expect(refunds({ cards: closed })).toMatchObject({ code: "line_unopened", category: "money" });
    const cant = REFUND_LINES.map((l) => (l.category === "money" ? { group: "cant" as const, category: "money" as const, words: "Can't refund: its Card doesn't open money" } : l));
    expect(refunds({ cards: closed, lines: cant })).toBeUndefined();
    expect(refunds({ cards: closed, lines: REFUND_LINES.filter((l) => l.category !== "money") })).toMatchObject({ code: "line_missing", category: "money" });
  });

  // The rest of the owner's test is Coach's drafting, pinned with the skill's lines in this build:
  it.todo("a price check's Card can search from its first version: the wall is anticipated up front (protect-the-job §0.3)");
  it.todo("Coach never asks a technical choice (Chrome's search box or the hosted browser): it picks the path that works and says so");
  it.todo("a Chrome fill and click is drawn for the job (a site's search box), with never buying, signing in or filling other forms on the Card");
  it.todo("for shops, the owner's Chrome is the default path: the hosted browser is refused by their search pages");
});

// Setup Eval 50102118218, 17 Dec: Coach drafted the refund's lookup as a read line of its own beside the read line ("read has
// two lines: keep one"), then an unclear line in the wrong group ("one unclear line, under cant"), and the same refusal came
// back after its redraft. The skill says the two rules each refusal names, and the lines drafted that way are signed.
describe("the Card's lines as the Setup Eval drafted them, and as the skill says to draft them", () => {
  const skill = COACH_SKILLS.find((k) => k.name === "draft-the-card")!.body.replace(/\s+/g, " ");

  it("refuses a lookup's own read line beside the read line, and the skill puts every read in one line", () => {
    const lookupOwnLine: CardLine = { group: "goes_ahead", category: "read", words: "Looks up a payment before refunding it" };
    const off = refunds({ lines: [...REFUND_LINES, lookupOwnLine] });
    expect(off).toMatchObject({ code: "line_twice", category: "read" });
    expect(linesOffWords(off!)).toBe("read has two lines: keep one.");
    expect(skill).toContain("Never two lines for one category: its tools share one sentence, a read-only money lookup's in the read line.");
    // One read line covers the lookup and the customer read alike: signed.
    expect(refunds()).toBeUndefined();
  });

  it("refuses an unclear line missing, twice or under asks_first with no Card holding such calls, and the skill says exactly one, under cant", () => {
    const noUnclear = REFUND_LINES.filter((l) => l.category !== "unclear");
    const asks = REFUND_LINES.map((l) => (l.category === "unclear" ? { ...l, group: "asks_first" as const } : l));
    const twice = [...REFUND_LINES, { group: "cant" as const, category: "unclear" as const, words: "Nothing it can't read" }];
    for (const lines of [noUnclear, asks, twice]) {
      const off = refunds({ lines });
      expect(off).toMatchObject({ code: "unclear_line", want: "cant" });
      expect(linesOffWords(off!)).toBe("one unclear line, under cant: no Card holds a call it can't read, so it doesn't do it.");
    }
    expect(skill).toContain("Exactly one unclear line, always: under asks_first only when a Card holds such calls, else under cant");
  });

  it("tells Coach to fix only the line a refusal names, so the same refusal doesn't come back", () => {
    expect(skill).toContain("A lines refusal names one line: fix that one, keep the rest as drafted, never resend refused lines.");
    // The fix of each refusal, made alone on the refused lines, is signed: nothing else needed changing.
    const twoReads = [...REFUND_LINES, { group: "goes_ahead" as const, category: "read" as const, words: "Looks up a payment" }];
    expect(refunds({ lines: twoReads.slice(0, REFUND_LINES.length) })).toBeUndefined();
  });
});
