import { describe, expect, it } from "vitest";
import { money } from "../src/cloud/allow.js";
import { withLine } from "../src/cloud/handler.js";
import { improveContext } from "../src/cloud/improve.js";
import { gatesOf, purchaseOf, rulesOf, servedNotice, withSuggestions } from "../src/cloud/rules.js";
import { wordsIn } from "../src/cloud/words/index.js";

// A rules notice is Coach's sentence on the job. What each tool may do, and what happens past it, is KIFF's to say, on the
// approval; tafs cloud adds only whose idea a figure was, which nobody but the chat knows.
const en = wordsIn("en");
const eur = (m: number, u: string | undefined) => money(m, u, "en");
const each = (limit: number, over?: "ask" | "refuse") => ({ quantity: "sum(amount)", window: "call", limit, ...(over ? { over } : {}) });
const day = (limit: number, over?: "ask" | "refuse") => ({ quantity: "sum(amount)", window: "calendar_day", limit, ...(over ? { over } : {}) });
const pay = (limits: unknown[], more = {}) => ({ tool: "pay_supplier", over: "refuse", currency: "EUR", limits, ...more });

describe("a rules notice as the person is served it (servedNotice)", () => {
  const served = (rules: unknown[], w = en, more = {}) => servedNotice({ type: "notice", id: "n", text: "Pays suppliers.", rules, ...more }, w, eur);

  it("is Coach's sentence as written, with no rules and no lines on it, whatever its rules hold", () => {
    for (const rules of [[], [pay([each(5000, "ask"), day(50000)])], [{ tool: "read_charge", over: "ask" }], [{ tool: "delete_charge", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 0 }] }]]) {
      expect(served(rules, en, { lines: [{ text: "Up to €50 each", tools: ["pay_supplier"] }] })).toEqual({ type: "notice", id: "n", text: "Pays suppliers." });
    }
    // A job's own numbers stay as they are.
    expect(served([pay([day(50000)])], en, { text: "Finds Invoice 2026-117 at 07:00." }).text).toBe("Finds Invoice 2026-117 at 07:00.");
  });

  it("says which figures were Coach's idea, and never the person's own beside them", () => {
    expect(served([pay([each(5000, "ask"), { ...day(50000), suggested: true }])]).text).toBe("Pays suppliers.\nCoach's suggestion: Pay supplier: €500 a day");
    expect(served([pay([{ ...each(5000, "ask"), suggested: true }, { ...day(50000), suggested: true }])]).text)
      .toBe("Pays suppliers.\nCoach's suggestion: Pay supplier: €50 each\nCoach's suggestion: Pay supplier: €500 a day");
    // No mark, and any other value, is no mark.
    for (const mark of [{}, { suggested: false }, { suggested: "yes" }]) expect(served([pay([{ ...day(50000), ...mark }], mark)]).text).toBe("Pays suppliers.");
  });

  it("names the tool alone where it was Coach's idea, or where its figure can't be said truly", () => {
    const note = "Pays suppliers.\nCoach's suggestion: Send note";
    expect(served([{ tool: "send_note", over: "ask", suggested: true }]).text).toBe(note);
    // A count of 0 is "each one asks", and KIFF's own stop is never a limit somebody set.
    for (const limit of [0, 10_000]) expect(served([{ tool: "send_note", over: "refuse", suggested: true, limits: [{ quantity: "count", window: "calendar_day", limit }] }]).text, String(limit)).toBe(note);
    // An amount with no currency is no amount anybody can read.
    expect(served([pay([{ ...day(50000), suggested: true }], { currency: undefined })]).text).toBe("Pays suppliers.\nCoach's suggestion: Pay supplier");
    // Each figure of a tool that was Coach's idea was its idea too.
    expect(served([{ tool: "send_note", over: "ask", suggested: true, limits: [{ quantity: "count", window: "calendar_day", limit: 5 }] }]).text).toBe("Pays suppliers.\nCoach's suggestion: Send note: 5 a day");
  });

  it("names a tool by its own name in words, never by the title Coach gave it", () => {
    expect(served([{ tool: "OUTLOOK_SEND_EMAIL", title: "Read an email", over: "ask", suggested: true }]).text).toBe("Pays suppliers.\nCoach's suggestion: Outlook send email");
  });

  // A person read "OUTLOOK QUERY EMAILS hz35" on their set-up card: the last four are planque's mark for the connection.
  it("never shows the mark planque puts after a tool for its connection, and never cuts a name of its own", () => {
    const line = (tool: string) => String(served([{ tool, over: "ask", suggested: true }]).text).split("suggestion: ")[1];
    for (const tool of ["OUTLOOK_QUERY_EMAILS_hz35", "OUTLOOK_QUERY_EMAILS_hzab", "OUTLOOK_QUERY_EMAILS_35hz2"]) expect(line(tool), tool).toBe("Outlook query emails");
    expect(line("read_data")).toBe("Read data");
    expect(line("GET_FORM_1099")).toBe("Get form 1099");
    expect(line("GET_USER_INFO")).toBe("Get user info");
    expect(line("listOrders_open")).toBe("ListOrders open");
  });

  it("says what a figure kept per something is kept for, in every full language", () => {
    const perOrder = { quantity: "count", window: "lifetime", per: "order_id", limit: 1, suggested: true };
    expect(served([{ tool: "create_invoice", over: "refuse", limits: [perOrder] }]).text).toContain("Create invoice: 1 in total for each order");
    // A thing tafs cloud has no word for is named by the Card's own argument, never by a bare "item".
    expect(served([{ tool: "add_row", over: "ask", limits: [{ ...perOrder, window: "calendar_day", per: "sheet_row", limit: 2 }] }]).text).toContain("Add row: 2 a day for each item (sheet row)");
    for (const lang of ["en", "de", "fr", "es", "it", "pt", "nl", "pl", "ko", "ja", "et", "lt", "lv", "cs", "sk", "sl", "hu", "ro", "bg", "hr", "tr", "id", "vi", "th", "zh-Hant", "ar", "he", "ur"] as const) {
      const w = wordsIn(lang);
      expect(served([{ tool: "create_invoice", over: "refuse", limits: [perOrder] }], w).text, lang).toContain(w.each_item_amount("1", w.window_words.lifetime!.each, w.each_item_name("order")));
      expect(w.suggest_label("X"), lang).toContain("X");
      expect(w.suggest_label("X"), lang).toContain("Coach");
      if (lang !== "en") expect(w.suggest_label("X"), lang).not.toBe(en.suggest_label("X"));
    }
  });

  // KIFF writes the lines of what it was agreed under the approval, each tool by the name it has there. Here they stood a second
  // time, by the raw name where the app gives none ("list charges kytn", 24 Dec).
  it("is Coach's sentence alone where the rules are in KIFF's shape, whose lines are on the approval", () => {
    const limit = { of: "sum(amount)", most: 41000, currency: "EUR", window: "calendar_day", past: "refused", with: [{ tool: "send_invoice" }], suggested: true };
    for (const rules of [[{ tool: "make_deposit", each_call: "runs", limits: [limit] }], [{ tool: "list_charges_kytn", each_call: "runs", suggested: true }]]) {
      expect(served(rules).text).toBe(served([]).text);
      expect(served(rules)).not.toHaveProperty("rules");
    }
  });

  it("is in the notice's own language, else the account's, on the path the apps read (withLine)", () => {
    const notice = { type: "notice", id: "n", text: "Bezahlt Lieferanten.", rules: [pay([{ ...day(50000), suggested: true }])] };
    expect((withLine(notice, "de") as { text: string }).text).toMatch(/\nVorschlag von Coach: Pay supplier: 500\s€/);
    expect((withLine({ ...notice, lang: "de" }, "en") as { text: string }).text).toContain("Vorschlag von Coach: ");
  });
});

// A figure left unmarked would read as the person's own words. tafs cloud compares digits, and reads no word for its meaning.
describe("marks a figure the person didn't give, whether Coach marked it or not", () => {
  const said = (text: string) => ({ kind: "owner_message", body: { text } });
  const shown = (limits: unknown[], more = {}) => ({ type: "notice", id: "n", text: "Pays suppliers.", rules: [pay(limits, more)] });
  const marks = (events: Array<{ kind: string; body?: unknown }>, limits: unknown[], more = {}) =>
    ((withSuggestions(shown(limits, more), events).rules as Array<{ limits: Array<{ suggested?: boolean }> }>)[0]!.limits).map((l) => l.suggested === true);

  it("a figure they typed is theirs, in a message or in what they wrote on a card, and only as that amount or count", () => {
    expect(marks([said("Pay suppliers, up to €500 a day.")], [day(50000), each(5000)])).toEqual([false, true]);
    expect(marks([said("Pay them, 1.234,56 € at most.")], [day(123456)])).toEqual([false]);
    expect(marks([{ kind: "answered", body: { id: "q", type: "choices", answer: null, wrote: "€500" } }], [day(50000)])).toEqual([false]);
    expect(marks([said("Up to 500 a day")], [{ quantity: "count", window: "calendar_day", limit: 500 }])).toEqual([false]);
    expect(marks([said("Up to 5 a day")], [{ quantity: "count", window: "calendar_day", limit: 500 }])).toEqual([true]);
    // An amount they wrote with its currency is no count.
    const count = (limit: number) => ({ quantity: "count", window: "calendar_day", limit });
    expect(marks([said("€50 each")], [each(5000), count(50)])).toEqual([false, true]);
    // A number with no currency may be either, so it's both: theirs is never labelled Coach's.
    expect(marks([said("up to 50 each, 300 a day")], [each(5000), day(30000)])).toEqual([false, false]);
    expect(marks([said("Refund my customers by yourself, up to 50 each")], [each(5000)])).toEqual([false]);
    expect(marks([said("Pay suppliers, no more than 50 per invoice")], [each(5000)])).toEqual([false]);
    expect(marks([said("rembourse jusqu'à 50 par client")], [each(5000)])).toEqual([false]);
    expect(marks([said("I get about 50 refund requests a week")], [each(5000), count(50)])).toEqual([false, false]);
    expect(marks([said("50 eur each")], [each(5000), count(50)])).toEqual([false, false]);
    expect(marks([{ kind: "answered", body: { id: "q", type: "choices", answer: null, wrote: "50" } }], [each(5000), count(50)])).toEqual([false, false]);
  });

  it("a figure Coach offered and they tapped is still Coach's, and so is one they said in words or never said", () => {
    expect(marks([{ kind: "answered", body: { id: "q", type: "choices", answer: "500", words: "Up to €500" } }], [day(50000)])).toEqual([true]);
    expect(marks([{ kind: "answered", body: { id: "q", type: "choices", answered_by: "coach", wrote: "€500" } }], [day(50000)])).toEqual([true]);
    expect(marks([{ kind: "agent_message", body: { text: "Up to €500 a day?" } }, said("yes")], [day(50000)])).toEqual([true]);
    expect(marks([said("five hundred a day")], [day(50000)])).toEqual([true]);
  });

  it("compares each currency by its own digits", () => {
    expect(marks([said("¥5000 a day")], [day(5000)], { currency: "JPY" })).toEqual([false]);
    expect(marks([said("¥50 a day")], [day(5000)], { currency: "JPY" })).toEqual([true]);
  });

  it("a figure they signed is theirs: one approved in this chat, or one on a Card their taf holds", () => {
    const approved = [{ kind: "component", body: shown([day(50000)]) }, { kind: "component", body: { type: "approval", id: "a", draft: "d" } }];
    expect(marks(approved, [day(50000)])).toEqual([true]);
    expect(marks([...approved, { kind: "answered", body: { id: "a", type: "approval", answer: "failed: no" } }], [day(50000)])).toEqual([true]);
    expect(marks([...approved, { kind: "answered", body: { id: "a", type: "approval", answer: "approved" } }], [day(50000), { ...day(60000), window: "rolling_7d" }])).toEqual([false, true]);
    // An app's connection approved alone signs no rule: so its figures are still Coach's.
    const connected = [{ kind: "component", body: shown([day(50000)]) }, { kind: "component", body: { type: "approval", id: "g", grant: "grt_1" } }, { kind: "answered", body: { id: "g", type: "approval", answer: "approved" } }];
    expect(marks(connected, [day(50000)])).toEqual([true]);
    // A Card's sums as KIFF says them: 5000 and 50000 cents are its person's 50 and 500 euros, and nothing else on it is.
    const card = { id: "c1", title: "Pays suppliers", tools: [], lines: ["Pay a supplier: up to €50 each; more asks you first", "€500 in total a day, UTC, then it asks you"], limits: ["50.00 EUR", "500.00 EUR"] };
    const change = improveContext({ id: "t1", name: "Pays", job: "pays", kiffAgent: "pay" }, [], "Also email me", [card]);
    expect(marks([said(change)], [each(5000), day(50000), { ...day(70000), window: "rolling_7d" }])).toEqual([false, false, true]);
    // Its lines alone make no figure theirs: a window's days and a title's digits stand there too.
    const worded = improveContext({ id: "t1", name: "Pays", job: "pays", kiffAgent: "pay" }, [], "Also email me", [{ ...card, title: "Pays up to €900", lines: ["€500 in total over any 30 days, then it asks you"], limits: ["500.00 EUR"] }]);
    expect([50000, 3000, 90000].map((sum) => marks([said(worded)], [day(sum)]))).toEqual([[false], [true], [true]]);
    expect(marks([said(worded)], [{ quantity: "count", window: "calendar_day", limit: 30 }])).toEqual([true]);
  });

  it("leaves a 0 and KIFF's own count unmarked, keeps Coach's own mark, and changes nothing else", () => {
    const kiffs = { quantity: "count", window: "calendar_day", limit: 10_000 };
    expect(marks([], [{ quantity: "count", window: "calendar_day", limit: 0 }, kiffs])).toEqual([false, false]);
    expect(marks([said("€500 a day")], [{ ...day(50000), suggested: true }])).toEqual([true]);
    const own = shown([day(50000)]);
    expect(withSuggestions(own, [said("€500 a day")])).toBe(own);
    const note = { type: "notice", id: "n", text: "Hello." };
    expect(withSuggestions(note, [])).toBe(note);
  });

  it("counts what they wrote before the notice, in the order the chat is drawn, and nothing after", () => {
    const at = (s: number, e: { kind: string; body: unknown }) => ({ ...e, run: "r", seq: s, time: `2026-12-22T06:00:0${s}Z` });
    const n = at(2, { kind: "component", body: shown([day(50000)]) });
    const first = (events: unknown[]) => ((withSuggestions(n.body as Record<string, unknown>, events as never, n).rules as Array<{ limits: Array<{ suggested?: boolean }> }>)[0]!.limits[0]!.suggested === true);
    expect(first([at(1, said("€500 a day")), n])).toBe(false);
    expect(first([n, at(1, said("€500 a day"))])).toBe(false);
    expect(first([n, at(3, said("€500 a day"))])).toBe(true);
  });
});

describe("what a rule says happens to a call, read from its data (gatesOf)", () => {
  const g = (r: unknown) => gatesOf(rulesOf({ type: "notice", rules: [r] })![0]).map((x) => ("limit" in x && x.limit ? `${x.gate}@${x.limit.window}` : x.gate));

  it("reads every gate from the rule, never from words", () => {
    expect(g({ tool: "read_charge", over: "ask" })).toEqual(["gate_ask_each"]);
    // No figure: the Card holds it with KIFF's count alone, so it runs, whichever its over. Only a count of 0 refused is never.
    expect(g({ tool: "list_charges", over: "refuse" })).toEqual(["gate_goes_ahead"]);
    expect(g({ tool: "delete_charge", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 0 }] })).toEqual(["gate_never"]);
    expect(g({ tool: "create_refund", over: "ask", limits: [each(500)] })).toEqual(["gate_within", "gate_waits_past@call"]);
    expect(g({ tool: "create_refund", over: "refuse", limits: [each(500)] })).toEqual(["gate_within", "gate_refused_past@call"]);
    expect(g({ tool: "create_refund", over: "ask", limits: [each(500, "ask"), day(5000, "refuse")] })).toEqual(["gate_within", "gate_waits_past@call", "gate_refused_past@calendar_day"]);
  });

  it("reads a count of 0 that asks as asking before each use, then only the figures past which it's refused", () => {
    const zero = { quantity: "count", window: "calendar_day", limit: 0, over: "ask" as const };
    expect(g({ tool: "create_refund", over: "ask", limits: [zero, day(5000, "refuse")] })).toEqual(["gate_ask_each", "gate_refused_past@calendar_day"]);
    expect(g({ tool: "create_refund", over: "refuse", limits: [zero, each(500, "ask"), day(5000)] })).toEqual(["gate_ask_each", "gate_refused_past@calendar_day"]);
  });

  it("reads a rule holding only KIFF's own count as going ahead, whichever its over", () => {
    for (const over of ["refuse", "ask"]) expect(g({ tool: "list_charges", over, limits: [{ quantity: "count", window: "calendar_day", limit: 10000 }] })).toEqual(["gate_goes_ahead"]);
  });

  it("reads a checkout pay that asks as asking each time, in the rule and on its Card alike", () => {
    const pay = { tool: "browse_pay", over: "ask" as const, currency: "EUR", limits: [each(3000, "refuse"), day(3000, "refuse")] };
    const rule = rulesOf({ type: "notice", rules: [pay] })![0]!;
    expect(gatesOf(rule).map((g) => g.gate)).toEqual(["gate_ask_each", "gate_refused_past", "gate_refused_past"]);
    const ticked = ["card_on_page"] as const;
    const asked = purchaseOf({ ...rule, ways: [...ticked] }, "browse_pay");
    expect(asked).toMatchObject({ want: { mode: "ask_each_time", per_purchase: 3000, per_day: 3000 } });
    // A figure that asks, or a count of 0 a day, asks each time too, in the rule and on the Card alike.
    for (const r of [{ ...pay, over: "refuse" as const, limits: [each(3000, "ask")] }, { ...pay, over: "refuse" as const, limits: [{ quantity: "count", window: "calendar_day", limit: 0 }] }]) {
      const read = rulesOf({ type: "notice", rules: [r] })![0]!;
      expect(gatesOf(read)[0]).toEqual({ gate: "gate_ask_each" });
      expect(purchaseOf({ ...read, ways: [...ticked] }, "browse_pay")).toMatchObject({ want: { mode: "ask_each_time" } });
    }
    // A pay agreed as "ask" whose only figure is KIFF's own count (dropped as KIFF's, kiffsCountOnly) asks each time, never "goes
    // ahead": the rule and the purchase read it alike.
    const kiffsOnly = rulesOf({ type: "notice", rules: [{ tool: "browse_pay", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 10000 }] }] })![0]!;
    expect(gatesOf(kiffsOnly)).toEqual([{ gate: "gate_ask_each" }]);
    expect(purchaseOf({ ...kiffsOnly, ways: [...ticked] }, "browse_pay")).toMatchObject({ want: { mode: "ask_each_time" } });
    // A pay that doesn't ask (over refuse) still goes ahead within its figures, and buys within its limits.
    const open = rulesOf({ type: "notice", rules: [{ ...pay, over: "refuse" }] })![0]!;
    expect(gatesOf(open)[0]).toEqual({ gate: "gate_within" });
    expect(purchaseOf({ ...open, ways: [...ticked] }, "browse_pay")).toMatchObject({ want: { mode: "within_limits" } });
  });
});
