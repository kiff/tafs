import { describe, expect, it } from "vitest";
import { withLine } from "../src/cloud/handler.js";
import { money } from "../src/cloud/allow.js";
import { gatesOf, gatesUnsaid, purchaseOf, readsCountDropped, rulesOf, withGateWords, withSuggestions } from "../src/cloud/rules.js";
import { improveContext } from "../src/cloud/improve.js";
import { wordsIn } from "../src/cloud/words/index.js";

// Design (A), Setup Eval runs 22 and 23: the notice the owner agreed to said "Reads a charge to check it before refunding"
// while its data held read_charge asking each call ({"tool":"read_charge","over":"ask"}). tafs cloud now says each rule's gate from the data.
const en = wordsIn("en");
const eur = (m: number, u: string | undefined) => money(m, u, "en");
const each = (limit: number, over?: "ask" | "refuse") => ({ quantity: "sum(amount)", window: "call", limit, ...(over ? { over } : {}) });
const day = (limit: number, over?: "ask" | "refuse") => ({ quantity: "sum(amount)", window: "calendar_day", limit, ...(over ? { over } : {}) });
const run23 = {
  type: "notice",
  id: "n1",
  text: "A refund over €5 waits for your approval; refused past €50 a day. Reads a charge to check it before refunding.",
  lines: [
    { text: "A refund over €5 waits for your approval; refused past €50 a day.", tools: ["create_refund"] },
    { text: "Reads a charge to check it before refunding.", tools: ["read_charge"] },
  ],
  rules: [
    { tool: "create_refund", over: "ask", currency: "EUR", limits: [each(500, "ask"), day(5000, "refuse")] },
    { tool: "read_charge", over: "ask" },
  ],
};

describe("a rules notice says each rule's gate, from its data (design (A))", () => {
  // 2.7, one wording source: a rule KIFF's served rows sit under is said in KIFF's words alone. Its sentence of tafs cloud's
  // is neither added nor kept (Coach's text holds it, as its skill writes it); every other rule's stays.
  it("leaves out only the gate sentences of rules KIFF's rows state, added or already in the text", () => {
    const full = withGateWords(run23, en, eur).text as string;
    const refund = withGateWords(run23, en, eur, undefined, undefined, undefined, undefined, new Set(["create_refund"])).text as string;
    expect(refund).not.toBe(full);
    expect(refund).toContain("Reads a charge to check it before refunding.");
    expect(refund).toContain("Read charge: ");
    expect(refund).not.toContain("Create refund: ");
    expect(full).toContain("Create refund: ");
    // Already in Coach's text, as the skill writes it: taken out the same, by exact text.
    expect(withGateWords({ ...run23, text: full }, en, eur, undefined, undefined, undefined, undefined, new Set(["create_refund"])).text).toBe(refund);
  });
  it("reads every gate tafs cloud enforces from the rule, never from words", () => {
    const g = (r: unknown) => gatesOf(rulesOf({ type: "notice", rules: [r] })![0]).map((x) => ("limit" in x ? `${x.gate}@${x.limit.window}` : x.gate));
    expect(g({ tool: "read_charge", over: "ask" })).toEqual(["gate_ask_each"]);
    // No figure: the Card holds it with KIFF's count alone, so it runs, whichever its over. Only a count of 0 refused is never.
    expect(g({ tool: "list_charges", over: "refuse" })).toEqual(["gate_goes_ahead"]);
    expect(g({ tool: "delete_charge", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 0 }] })).toEqual(["gate_never"]);
    expect(g({ tool: "create_refund", over: "ask", limits: [each(500)] })).toEqual(["gate_within", "gate_waits_past@call"]);
    expect(g({ tool: "create_refund", over: "refuse", limits: [each(500)] })).toEqual(["gate_within", "gate_refused_past@call"]);
    expect(g({ tool: "create_refund", over: "ask", limits: [each(500, "ask"), day(5000, "refuse")] })).toEqual(["gate_within", "gate_waits_past@call", "gate_refused_past@calendar_day"]);
  });

  it("says a count of 0 that asks as asking before each use, then only the figures past which it's refused", () => {
    const zero = { quantity: "count", window: "calendar_day", limit: 0, over: "ask" as const };
    const g = (r: unknown) => gatesOf(rulesOf({ type: "notice", rules: [r] })![0]).map((x) => ("limit" in x ? `${x.gate}@${x.limit.window}` : x.gate));
    expect(g({ tool: "create_refund", over: "ask", limits: [zero, day(5000, "refuse")] })).toEqual(["gate_ask_each", "gate_refused_past@calendar_day"]);
    expect(g({ tool: "create_refund", over: "refuse", limits: [zero, each(500, "ask"), day(5000)] })).toEqual(["gate_ask_each", "gate_refused_past@calendar_day"]);
    const out = withGateWords({ type: "notice", text: "Refunds.", rules: [{ tool: "create_refund", over: "ask", currency: "EUR", limits: [zero, day(5000, "refuse")] }] }, en, eur);
    expect(out.text).toBe("Refunds.\nCreate refund: Asks you before each use. Past €50 a day, it's refused.");
    expect(out.text).not.toMatch(/Past 0/);
  });

  it("adds run 23's missing ask after the read's own line, and every other rule's gate after its line", () => {
    const out = withGateWords(run23, en, eur);
    expect(out.text).toBe(
      "A refund over €5 waits for your approval; refused past €50 a day. Create refund: Within these limits, it goes ahead without asking you. "
        + "Past €5 each, it waits for you. Past €50 a day, it's refused. Reads a charge to check it before refunding. Read charge: Asks you before each use.",
    );
    // The data, lines and everything else are unchanged.
    expect({ ...out, text: run23.text }).toEqual(run23);
  });

  it("names each limit's figure and window, so two limits never read alike, and says \"this limit\" only without a currency", () => {
    const out = withGateWords({ type: "notice", text: "Refunds.", rules: [{ tool: "create_refund", over: "ask", currency: "EUR", limits: [each(500, "ask"), day(5000, "refuse")] }] }, en, eur);
    expect(out.text).toBe("Refunds.\nCreate refund: Within these limits, it goes ahead without asking you. Past €5 each, it waits for you. Past €50 a day, it's refused.");
    const counted = withGateWords({ type: "notice", text: "Lookups.", rules: [{ tool: "list_orders", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 500 }] }] }, en, eur);
    expect(counted.text).toBe("Lookups.\nList orders: Within these limits, it goes ahead without asking you. Past 500 a day, it's refused.");
    const fr = withGateWords({ type: "notice", text: "R.", rules: [{ tool: "create_refund", over: "ask", currency: "EUR", limits: [each(500, "ask")] }] }, wordsIn("fr"), (m, u) => money(m, u, "fr"));
    expect(fr.text).toMatch(/Au-delà de 5\s€/);
  });

  it("says a rule holding only KIFF's own count goes ahead, never \"Never allowed\", whichever its over", () => {
    const KIFFS = { quantity: "count", window: "calendar_day", limit: 10000 };
    for (const over of ["refuse", "ask"] as const) {
      const rule = rulesOf({ type: "notice", rules: [{ tool: "list_charges", over, limits: [KIFFS] }] })![0];
      expect(gatesOf(rule)).toEqual([{ gate: "gate_goes_ahead" }]);
      const shown = { type: "notice", text: "Refunds.", rules: [{ tool: "list_charges", over, limits: [KIFFS] }] };
      // It only goes ahead, so tafs cloud leaves it unsaid, served and checked alike: no reader that words it knows whether KIFF
      // asks for the read every call, and silence promises no asking. Where KIFF does ask, the line says so.
      expect(withGateWords(shown, en, eur, undefined, new Set()).text).toBe("Refunds.");
      expect(withGateWords(shown, en, eur).text).toBe("Refunds.");
      expect(withGateWords(shown, en, eur, undefined, new Set(["list_charges"])).text).toBe("Refunds.\nList charges: Asks you before each use.");
    }
  });

  it("names whose gate each is when one line is about two tools, and keeps run 22's exact rule going ahead", () => {
    const out = withGateWords({ type: "notice", text: "Looks up charges and orders.", lines: [{ text: "Looks up charges and orders.", tools: ["list_charges", "list_orders"] }],
      rules: [{ tool: "list_charges", over: "ask" }, { tool: "list_orders", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 500 }] }] }, en, eur);
    expect(out.text).toBe("Looks up charges and orders. List charges: Asks you before each use. List orders: Within these limits, it goes ahead without asking you. Past 500 a day, it's refused.");
    expect(withGateWords(out, en, eur)).toBe(out);
  });

  it("names the tool in every gate, so a line Coach mapped to the wrong tool can't make a gate read as another tool's", () => {
    const swapped = { ...run23, lines: [{ ...run23.lines[0], tools: ["read_charge"] }, { ...run23.lines[1], tools: ["create_refund"] }] };
    const out = withGateWords(swapped, en, eur);
    expect(out.text).toContain("A refund over €5 waits for your approval; refused past €50 a day. Read charge: Asks you before each use.");
    expect(out.text).toContain("Reads a charge to check it before refunding. Create refund: Within these limits");
  });

  it("never says a gate twice: once said, a notice is unchanged", () => {
    const once = withGateWords(run23, en, eur);
    expect(withGateWords(once, en, eur)).toBe(once);
  });

  it("gives a rule with no line in the text its own line at the end, named by its tool: Setup's notices carry no lines today", () => {
    const out = withGateWords({ type: "notice", text: "The rules.", lines: [{ text: "Looks up charges.", tools: ["list_charges"] }], rules: [{ tool: "list_charges", over: "ask" }] }, en, eur);
    expect(out.text).toBe("The rules.\nLooks up charges. List charges: Asks you before each use.");
    const bare = withGateWords({ type: "notice", text: "Refunds under €5 go ahead.", rules: [{ tool: "list_charges", over: "ask" }, { tool: "read_charge", over: "ask" }] }, en, eur);
    expect(bare.text).toBe("Refunds under €5 go ahead.\nList charges: Asks you before each use.\nRead charge: Asks you before each use.");
    const titled = withGateWords({ type: "notice", text: "The rules.", rules: [{ tool: "read_charge", over: "ask" }] }, en, eur, new Map([["read_charge", "Read one charge"]]));
    expect(titled.text).toBe("The rules.\nRead one charge: Asks you before each use.");
    expect(withGateWords(bare, en, eur)).toBe(bare);
  });

  it("leaves a notice with no rules, or no text, as it is", () => {
    const plain = { type: "notice", text: "Hello" };
    expect(withGateWords(plain, en, eur)).toBe(plain);
    const noText = { type: "notice", rules: [{ tool: "x", over: "ask" }] };
    expect(withGateWords(noText, en, eur)).toBe(noText);
  });

  // 3.4's read-back, 20 Dec: a pay rule that asks each time (its purchase mode) with refused figures was served "asks you each
  // time" in Coach's words and "Within these limits, it goes ahead without asking you" in its gate line. A checkout pay's ask
  // is every purchase: said first, then only the figures past which a purchase is refused, served and checked alike.
  it("says a checkout pay that asks asks before each use, then only its refused figures, never \"goes ahead\"", () => {
    const pay = { tool: "browse_pay", over: "ask" as const, currency: "EUR", limits: [each(3000, "refuse"), day(3000, "refuse")] };
    const rule = rulesOf({ type: "notice", rules: [pay] })![0]!;
    expect(gatesOf(rule).map((g) => g.gate)).toEqual(["gate_ask_each", "gate_refused_past", "gate_refused_past"]);
    const served = withGateWords({ type: "notice", text: "Pays with a card made for this order alone.", rules: [pay] }, en, eur) as { text: string };
    expect(served.text).toContain("Browse pay: Asks you before each use. Past €30 each, it's refused. Past €30 a day, it's refused.");
    expect(served.text).not.toContain("goes ahead without asking you");
    expect(gatesUnsaid(served, en, eur)).toEqual([]);
    // The words and the Card are one reading (payAsksEachTime): the same rule's purchase holds every pay for the owner, so what
    // the owner reads ("asks you before each use") is what KIFF does (its purchase mode "ask_each_time").
    const ticked = ["card_on_page"] as const;
    const asked = purchaseOf({ ...rule, ways: [...ticked] }, "browse_pay");
    expect(asked).toMatchObject({ want: { mode: "ask_each_time", per_purchase: 3000, per_day: 3000 } });
    // A figure that asks, or a count of 0 a day, asks each time too, in the words and the Card alike.
    for (const r of [{ ...pay, over: "refuse" as const, limits: [each(3000, "ask")] }, { ...pay, over: "refuse" as const, limits: [{ quantity: "count", window: "calendar_day", limit: 0 }] }]) {
      const read = rulesOf({ type: "notice", rules: [r] })![0]!;
      expect(gatesOf(read)[0]).toEqual({ gate: "gate_ask_each" });
      expect(purchaseOf({ ...read, ways: [...ticked] }, "browse_pay")).toMatchObject({ want: { mode: "ask_each_time" } });
    }
    // A pay agreed as "ask" whose only figure is KIFF's own count (dropped as KIFF's, kiffsCountOnly) asks each time, never "goes
    // ahead": the words and the purchase read it alike (Security's must on this PR).
    const kiffsOnly = rulesOf({ type: "notice", rules: [{ tool: "browse_pay", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 10000 }] }] })![0]!;
    expect(gatesOf(kiffsOnly)).toEqual([{ gate: "gate_ask_each" }]);
    expect(purchaseOf({ ...kiffsOnly, ways: [...ticked] }, "browse_pay")).toMatchObject({ want: { mode: "ask_each_time" } });
    // A pay that doesn't ask (over refuse) still goes ahead within its figures, and buys within its limits.
    const open = rulesOf({ type: "notice", rules: [{ ...pay, over: "refuse" }] })![0]!;
    expect(gatesOf(open)[0]).toEqual({ gate: "gate_within" });
    expect(purchaseOf({ ...open, ways: [...ticked] }, "browse_pay")).toMatchObject({ want: { mode: "within_limits" } });
  });

  // Hold for the person, on Security's four terms (bench 10 and 12): past a figure the person names alone, the call waits
  // for them, and the notice they agree says so; the day's total KIFF needs on money stays refused.
  it("says a figure named alone waits for the owner past it, and a money day's total is refused (bench 10, 12)", () => {
    const refund = { tool: "create_refund", over: "ask" as const, currency: "EUR", limits: [each(2000, "ask"), day(20000, "refuse")] };
    const send = { tool: "send_message", over: "ask" as const, limits: [{ quantity: "count", window: "calendar_day", limit: 20, over: "ask" as const }] };
    const served = withGateWords({ type: "notice", text: "Refunds and replies.", rules: [refund, send] }, en, eur) as { text: string };
    expect(served.text).toContain("Create refund: Within these limits, it goes ahead without asking you. Past €20 each, it waits for you. Past €200 a day, it's refused.");
    expect(served.text).toContain("Send message: Within these limits, it goes ahead without asking you. Past 20 a day, it waits for you.");
    expect(gatesUnsaid(served, en, eur)).toEqual([]);
  });

  it("serves the gates in the app's language, on the path the apps and the Eval read (withLine)", () => {
    const fr = withLine(run23, "fr") as { text: string };
    expect(fr.text).toContain("Reads a charge to check it before refunding. Read charge: Vous demande avant chaque utilisation.");
    const shown = withLine(run23, "en") as { text: string };
    expect(shown.text).toContain("Reads a charge to check it before refunding. Read charge: Asks you before each use.");
  });

  it("lists the exact gate lines a stored notice lacks, for Approve (gatesUnsaid): run 23's read, run 22's KIFF count, a count of 0 asked", () => {
    // Run 23: the read given an ask, said nowhere.
    expect(gatesUnsaid(run23, en, eur)).toEqual([
      "Create refund: Within these limits, it goes ahead without asking you. Past €5 each, it waits for you. Past €50 a day, it's refused.",
      "Read charge: Asks you before each use.",
    ]);
    // Once said (as tafs cloud says them), nothing is missing, under the tool's title or its own name.
    expect(gatesUnsaid(withGateWords(run23, en, eur), en, eur)).toEqual([]);
    expect(gatesUnsaid(withGateWords(run23, en, eur), en, eur, new Map([["read_charge", "Read one charge"]]))).toEqual([]);
    // Words that mean the same aren't the line: only tafs cloud's own words count.
    expect(gatesUnsaid({ ...run23, text: `${run23.text} Read charge: it asks you every time.` }, en, eur)).toContain("Read charge: Asks you before each use.");
    // Run 22: a read whose only figure is KIFF's own count goes ahead, as Approve reads the rules (readsCountDropped).
    const KIFFS = { quantity: "count", window: "calendar_day", limit: 10000, over: "refuse" as const };
    const run22 = { type: "notice", text: "Reading charges is open.", rules: [{ tool: "list_charges", over: "refuse", limits: [KIFFS] }] };
    const reads = { id: "grt_k3zz0001", request: { tools: [{ tool: "list_charges", name: "list_charges_k3zz", read_only: true }] } };
    const parsed = readsCountDropped(rulesOf(run22)!, [reads as never]);
    // It only goes ahead: never demanded, as it's never served (withGateWords).
    expect(gatesUnsaid(run22, en, eur, undefined, new Set(), parsed)).toEqual([]);
    // A count of 0 asked with a refused €50: asks first, then the refused figure.
    const zero = { type: "notice", text: "Refunds.", rules: [{ tool: "create_refund", over: "ask", currency: "EUR", limits: [{ quantity: "count", window: "calendar_day", limit: 0, over: "ask" }, day(5000, "refuse")] }] };
    expect(gatesUnsaid(zero, en, eur)).toEqual(["Create refund: Asks you before each use. Past €50 a day, it's refused."]);
    // In French, the French line.
    expect(gatesUnsaid({ type: "notice", text: "Règles.", rules: [{ tool: "read_charge", over: "ask" }] }, wordsIn("fr"), (m, u) => money(m, u, "fr")))
      .toEqual(["Read charge: Vous demande avant chaque utilisation."]);
  });

  it("says a read KIFF asks for on every call asks before each use, whatever its rule: from KIFF's class, never the name (6)", () => {
    const notice = { type: "notice", text: "Looks up charges.", rules: [{ tool: "list_charges", over: "refuse" }] };
    expect(gatesUnsaid(notice, en, eur)).toEqual([]);
    expect(withGateWords(notice, en, eur).text).toBe("Looks up charges.");
    expect(gatesUnsaid(notice, en, eur, undefined, new Set(["list_charges"]))).toEqual(["List charges: Asks you before each use."]);
    expect(withGateWords(notice, en, eur, undefined, new Set(["list_charges"])).text).toBe("Looks up charges.\nList charges: Asks you before each use.");
  });

  it("serves a notice that already says its gates unchanged: under another title, and in another app language", () => {
    const stored = withGateWords(run23, en, eur);
    expect(withGateWords(stored, en, eur, new Map([["read_charge", "Read one charge"]]))).toBe(stored);
    expect((withLine({ ...stored, lang: "en" }, "fr") as { text: string }).text).toBe(stored.text);
    // A notice in French is served its French gates, whatever the reader's app language.
    expect((withLine({ ...run23, lang: "fr" }, "en") as { text: string }).text).toContain("Read charge: Vous demande avant chaque utilisation.");
  });

  describe("says which terms are Coach's suggestion, from Coach's mark", () => {
    const said = (rules: unknown[], w = en) => {
      const served = withGateWords({ type: "notice", id: "n", text: "Pays suppliers.", rules }, w, eur);
      // What's served leaves nothing unsaid when Approve reads it.
      expect(gatesUnsaid(served, w, eur)).toEqual([]);
      return served.text as string;
    };
    const pay = (limits: unknown[], more = {}) => ({ tool: "pay_supplier", over: "refuse", currency: "EUR", limits, ...more });

    it("labels the figure Coach suggested, and never the person's own beside it", () => {
      const text = said([pay([{ ...each(5000, "ask") }, { ...day(50000), suggested: true }])]);
      expect(text).toContain("Coach's suggestion: Past €500 a day, it's refused.");
      expect(text.match(/Coach's suggestion/g)).toHaveLength(1);
      expect(text).toContain(" Past €50 each, it waits for you.");
    });

    it("labels each suggested figure on its own", () => {
      const text = said([pay([{ ...each(5000, "ask"), suggested: true }, { ...day(50000), suggested: true }])]);
      expect(text.match(/Coach's suggestion: Past/g)).toHaveLength(2);
    });

    it("labels every sentence of a tool Coach suggested, one that asks each time and one that only goes ahead too", () => {
      expect(said([{ tool: "send_note", over: "ask", suggested: true }])).toContain("Send note: Coach's suggestion: Asks you before each use.");
      expect(said([{ tool: "send_note", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 0, suggested: true }] }])).toContain("Coach's suggestion: Asks you before each use.");
      const ahead = said([{ tool: "send_note", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 10_000 }], suggested: true }]);
      expect(ahead).toContain("Coach's suggestion: Send note");
      expect(ahead).not.toContain("goes ahead");
    });

    it("says none without the mark, and takes any other value as no mark, never as a refusal", () => {
      for (const mark of [{}, { suggested: false }, { suggested: "yes" }]) expect(said([pay([{ ...day(50000), ...mark }], mark)])).not.toContain("suggestion");
    });

    it("puts the label on a sentence Coach's text already says without it, once", () => {
      const rules = [pay([{ ...day(50000), suggested: true }])];
      const plain = withGateWords({ type: "notice", id: "n", text: "Pays suppliers.", rules: [pay([day(50000)])] }, en, eur).text as string;
      const once = withGateWords({ type: "notice", id: "n", text: plain, rules }, en, eur);
      expect(once.text).toContain("Coach's suggestion: Past €500 a day, it's refused.");
      expect(withGateWords(once, en, eur).text).toBe(once.text);
    });

    it("says the labelled sentence where KIFF's own rows state the rule, since they carry no label", () => {
      const rows = new Set(["pay_supplier"]);
      const text = (limit: object) => withGateWords({ type: "notice", id: "n", text: "Pays suppliers.", rules: [pay([limit])] }, en, eur, undefined, undefined, undefined, undefined, rows).text as string;
      expect(text({ ...day(50000), suggested: true })).toContain("Coach's suggestion: Past €500 a day, it's refused.");
      expect(text(day(50000))).toBe("Pays suppliers.");
    });

    it("demands the label of a tool that only goes ahead, and serves it whatever else the text says of the tool", () => {
      const rules = [{ tool: "send_note", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 10_000 }], suggested: true }];
      expect(gatesUnsaid({ type: "notice", id: "n", text: "Sends notes.", rules }, en, eur)).toEqual(["Coach's suggestion: Send note"]);
      const served = withGateWords({ type: "notice", id: "n", text: "Send note: tells your team.", rules }, en, eur);
      expect(served.text).toBe("Send note: tells your team.\nCoach's suggestion: Send note");
      expect(gatesUnsaid(served, en, eur)).toEqual([]);
    });

    it("demands the label of a suggested figure: the same sentence stored without it isn't enough", () => {
      const plain = withGateWords({ type: "notice", id: "n", text: "Pays suppliers.", rules: [pay([day(50000)])] }, en, eur).text as string;
      expect(plain).toContain("Past €500 a day, it's refused.");
      expect(gatesUnsaid({ type: "notice", id: "n", text: plain, rules: [pay([{ ...day(50000), suggested: true }])] }, en, eur)).toEqual(["Pay supplier: Within these limits, it goes ahead without asking you. Coach's suggestion: Past €500 a day, it's refused."]);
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
        const card = { id: "c1", subject: "pay", on_exceed: "refuse", grants: [{ action: "pay_supplier", per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [{ quantity: "sum(amount)", limit: 50000, window: "calendar_day" }] };
        const change = improveContext({ id: "t1", name: "Pays", job: "pays", kiffAgent: "pay" }, { tools: [], rules: [] }, [], "Also email me", [card as never]);
        expect(marks([said(change)], [each(5000), day(50000), { ...day(70000), window: "rolling_7d" }])).toEqual([false, false, true]);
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

    it("is written in the notice's language", () => {
      expect(said([pay([{ ...day(50000), suggested: true }])], wordsIn("de"))).toContain("Vorschlag von Coach: ");
    });
  });

  it("has every gate's words in every full language", () => {
    // The full languages, and the right-to-left ones written to 100% (ar, he, ur), whose lines must never ship in English.
    for (const lang of ["en", "de", "fr", "es", "it", "pt", "nl", "pl", "ko", "ja", "et", "lt", "lv", "cs", "sk", "sl", "hu", "ro", "bg", "hr", "tr", "id", "vi", "th", "zh-Hant", "ar", "he", "ur"] as const) {
      const w = wordsIn(lang);
      for (const k of ["gate_ask_each", "gate_waits_past", "gate_refused_past", "gate_never", "gate_within", "gate_goes_ahead", "gate_each"] as const) {
        expect(w[k].trim(), `${lang} ${k}`).not.toBe("");
        if (lang !== "en") expect(w[k], `${lang} ${k} is its own`).not.toBe(wordsIn("en")[k]);
      }
      expect(w.gate_waits_past_figure("X"), `${lang} figure`).toContain("X");
      expect(w.gate_refused_past_figure("X"), `${lang} figure`).toContain("X");
      expect(w.suggest_label("X"), `${lang} suggestion`).toContain("X");
      expect(w.suggest_label("X"), `${lang} suggestion`).toContain("Coach");
      if (lang !== "en") expect(w.suggest_label("X"), `${lang} suggestion is its own`).not.toBe(en.suggest_label("X"));
    }
  });

  // invoices-3: "1 draft invoice per order" is a count kept per order_id. Its gate line once read "Past 1 in total, it's
  // refused", promising the owner one invoice ever while the Card holds one per order; then "Past this limit", which said
  // less than the Card. It names the figure, its window and what it's kept for, as the Card's own line does.
  it("says what a limit kept per something is kept for, never the figure alone", () => {
    const perOrder = { quantity: "count", window: "lifetime", per: "order_id", limit: 1 };
    const perDay = { quantity: "count", window: "calendar_day", per: "customer", limit: 2 };
    const notice = { type: "notice", id: "n", text: "Invoices makes one draft invoice per order.", rules: [
      { tool: "create_invoice", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 10 }, perOrder] },
      { tool: "send_reminder", over: "ask", limits: [{ ...perDay, over: "ask" }] },
    ] };
    expect((withGateWords(notice, en, eur) as { text: string }).text).toContain("Past 1 in total for each order, it's refused.");
    // A thing tafs cloud has no word for is named by the Card's own argument, never by a bare "item".
    const row = { type: "notice", text: "T.", rules: [{ tool: "add_row", over: "ask", limits: [{ ...perDay, per: "sheet_row" }] }] };
    expect((withGateWords(row, en, eur) as { text: string }).text).toContain("Past 2 a day for each item (sheet row), it waits for you.");
    for (const lang of ["en", "de", "fr", "es", "it", "pt", "nl", "pl", "ko", "ja", "et", "lt", "lv", "cs", "sk", "sl", "hu", "ro", "bg", "hr", "tr", "id", "vi", "th", "zh-Hant", "ar", "he", "ur"] as const) {
      const w = wordsIn(lang);
      const text = (withGateWords(notice, w, (m, u) => money(m, u, lang)) as { text: string }).text;
      expect(text).toContain(w.gate_refused_past_figure(w.each_item_amount("1", w.window_words.lifetime!.each, w.each_item_name("order"))));
      expect(text).toContain(w.gate_waits_past_figure(w.each_item_amount("2", w.window_words.calendar_day!.each, w.each_item_name("customer"))));
      expect(text).not.toContain(w.gate_refused_past_figure(`1 ${w.window_words.lifetime!.each}`));
      expect(text).not.toContain(w.gate_waits_past_figure(`2 ${w.window_words.calendar_day!.each}`));
      // The figure kept for everything still reads as its figure.
      expect(text).toContain(w.gate_refused_past_figure(`10 ${w.window_words.calendar_day!.each}`));
      // What's served is what Approve asks for: the same lines, so the served notice leaves none unsaid.
      expect(gatesUnsaid({ ...notice, text }, w, (m, u) => money(m, u, lang))).toEqual([]);
    }
  });

  // The served text as the record: only KIFF's own guard, matched whole (a count, 10,000, a calendar day, kept
  // per nothing), loses its figure in the gate words, on any rule. Any other count, window, quantity or per keeps its figure
  // or its own "this limit" reason.
  it("never draws KIFF's exact guard as a figure, and keeps every other figure", () => {
    const line = (limit: Record<string, unknown>) => (withGateWords({ type: "notice", text: "T.", rules: [{ tool: "create_invoice", over: "refuse", limits: [limit] }] }, en, eur) as { text: string }).text;
    // Written as the owner's (over: "refuse"), as Coach wrote run 2's reads: within, then "Past this limit", never "10000".
    const guard = { quantity: "count", window: "calendar_day", limit: 10000, over: "refuse" };
    expect(line(guard)).toBe(`T.\nCreate invoice: ${en.gate_within} ${en.gate_refused_past}`);
    // Written as KIFF's (no over, or "then ask"), the parser drops it as KIFF's (kiffsCountAgreed): it only goes ahead, so
    // it's left unsaid, never drawn with a figure.
    for (const l of [{ ...guard, over: undefined }, { ...guard, over: "ask" }]) expect(line(l)).toBe("T.");
    // Not the whole guard: a figure.
    expect(line({ ...guard, limit: 9999 })).toContain(en.gate_refused_past_figure(`9999 ${en.window_words.calendar_day!.each}`));
    expect(line({ ...guard, limit: 10001 })).toContain("10001");
    const amount = (withGateWords({ type: "notice", text: "T.", rules: [{ tool: "create_refund", over: "refuse", currency: "EUR", limits: [{ quantity: "sum(amount)", window: "calendar_day", limit: 10000 }] }] }, en, eur) as { text: string }).text;
    expect(amount).toContain(en.gate_refused_past_figure(`${eur(10000, "EUR")} ${en.window_words.calendar_day!.each}`));
    // Kept per something (10,000 a day per customer, or per order over its life): the owner's own figure, never the guard.
    expect(line({ ...guard, per: "customer" })).toContain("Past 10000 a day for each customer, it's refused.");
    expect(line({ quantity: "count", window: "lifetime", per: "order_id", limit: 10000 })).toContain("Past 10000 in total for each order, it's refused.");
    // Served, recorded and checked alike: the served text leaves gatesUnsaid nothing.
    const served = withGateWords({ type: "notice", text: "T.", rules: [{ tool: "list_orders", over: "refuse", limits: [guard] }] }, en, eur);
    expect(gatesUnsaid(served, en, eur)).toEqual([]);
  });
});

// 19 Dec, the Android 200 read-back: on Coach's chat the given titles are Coach's own tools', never the drafted taf's, so the
// gate lines Approve asked for named a reads-only taf's tools by their catalog names, and Coach showed them as given:
// "OUTLOOK QUERY EMAILS: Goes ahead without asking you", words nobody can agree to. A name written all in capitals reads as a
// sentence. And a gate line names its tool by the tool's own name in words, never by the rule's `title`: that's Coach's own
// words, and a title like "Read an email" on a tool that sends would put a read in what the owner agrees to.
describe("a gate line names its tool by its own name in words, never a catalog name in capitals and never Coach's title", () => {
  const reads = {
    type: "notice", id: "n9",
    text: "Finds new inbox emails each weekday at 07:00: KIFF adds it. Reads emails to summarise them: KIFF adds it.",
    rules: [
      { tool: "OUTLOOK_QUERY_EMAILS", title: "Find new emails in the inbox", over: "ask" },
      { tool: "OUTLOOK_GET_MESSAGE", title: "Read an email", over: "ask" },
    ],
  };
  const named = ["Outlook query emails: Asks you before each use.", "Outlook get message: Asks you before each use."];
  it("asks for each line by the tool's own name, never shouted and never by the rule's title, and takes the notice once it says them", () => {
    const missing = gatesUnsaid(reads, en, eur);
    expect(missing).toEqual(named);
    expect(missing.join(" ")).not.toMatch(/OUTLOOK|QUERY EMAILS|GET MESSAGE|Find new emails|Read an email/);
    // Shown again with those lines, as Coach is told: nothing is missing.
    expect(gatesUnsaid({ ...reads, text: `${reads.text} ${missing.join(" ")}` }, en, eur)).toEqual([]);
    // With or without a title, the same line.
    expect(gatesUnsaid({ ...reads, rules: reads.rules.map(({ title: _t, ...r }) => r) }, en, eur)).toEqual(named);
  });
  it("never names a tool by a title that says something else: a send titled as a read is still a send", () => {
    const mislabelled = { ...reads, rules: [{ tool: "OUTLOOK_SEND_EMAIL", title: "Read an email", over: "ask" }] };
    const served = (withGateWords(mislabelled, en, eur) as { text: string }).text;
    expect(served).toContain("Outlook send email: ");
    expect(served).not.toContain("Read an email: ");
    // The lower-case name too, as before.
    const lower = (withGateWords({ ...reads, rules: [{ tool: "send_email", title: "Read an email", over: "ask" }] }, en, eur) as { text: string }).text;
    expect(lower).toContain("Send email: ");
    expect(lower).not.toContain("Read an email: ");
  });
  it("keeps a given title (KIFF's) over the tool's own words", () => {
    const given = new Map([["OUTLOOK_QUERY_EMAILS", "Find emails in a folder"]]);
    expect(gatesUnsaid(reads, en, eur, given)[0]).toBe("Find emails in a folder: Asks you before each use.");
  });
  it("serves a notice's gate lines under the same name it checks", () => {
    const asked = { ...reads, rules: [{ tool: "OUTLOOK_SEND", title: "Send an email", over: "ask" }] };
    const served = withGateWords(asked, en, eur) as { text: string };
    expect(served.text).toContain("Outlook send: ");
    expect(gatesUnsaid(served, en, eur)).toEqual([]);
  });
});

// Bench 16 (21 Dec): the person keeps one delivery address, so Coach words none, and the built set fills it. The person
// still agrees to where purchases go by the notice: tafs cloud writes that address on the pay's line, from the profile's
// field, in every reader's bytes alike (agreed-text.ts).
describe("a rules notice writes the person's one saved address on a checkout pay's line", () => {
  const home = { name: "A. Martin", line1: "1 rue de la Paix", postal_code: "75002", city: "Paris", country: "FR" };
  const notice = (rule: Record<string, unknown>, lang?: string) => ({
    type: "notice", id: "n16", ...(lang ? { lang } : {}),
    text: "Buys office supplies; every purchase asks you first.",
    lines: [{ text: "Buys office supplies; every purchase asks you first.", tools: ["browse_pay"] }],
    rules: [{ tool: "browse_pay", over: "ask", ways: ["shop_system"], ...rule }],
  });
  it("after the pay's line, in the notice's language, the address as kept, and only where the rule names none", async () => {
    const { agreedNotice } = await import("../src/cloud/agreed-text.js");
    const said = (n: Record<string, unknown>, to?: typeof home) => String(agreedNotice(n, "en", undefined, to).text);
    expect(said(notice({}), home)).toContain("Buys office supplies; every purchase asks you first. Browse pay: ");
    expect(said(notice({}), home)).toContain("Browse pay: Delivers to A. Martin, 1 rue de la Paix, 75002 Paris, FR.");
    expect(said(notice({}, "fr"), home)).toContain("Livraison à A. Martin, 1 rue de la Paix, 75002 Paris, FR.");
    // None kept (or several), and no address on the rule: nothing written.
    expect(said(notice({}))).not.toContain("Delivers to");
    // An address the rule names, as the person typed it (bench 16, 21 Dec: Coach's notice never worded it, refused 23
    // times): tafs cloud writes that one, never the saved one, and never twice where Coach's text already says it.
    const typed = { ...home, line1: "9 quai de Bercy", postal_code: "75012" };
    expect(said(notice({ deliver_to: typed }), home)).toContain("Delivers to A. Martin, 9 quai de Bercy, 75012 Paris, FR.");
    expect(said(notice({ deliver_to: typed }), home)).not.toContain("1 rue de la Paix");
    // Coach's pay line wording it all, as the pay line's check reads it: not written twice.
    const all = "Buys office supplies for A. Martin, 9 quai de Bercy, 75012 Paris; every purchase asks you first.";
    const worded = { ...notice({ deliver_to: typed }), text: all, lines: [{ text: all, tools: ["browse_pay"] }] };
    expect(said(worded)).not.toContain("Delivers to");
    // Served as recorded: the apps' notice carries the same words.
    expect(String((withLine(notice({}), "en", undefined, undefined, "en", undefined, home) as { text: unknown }).text)).toContain("Delivers to A. Martin, 1 rue de la Paix, 75002 Paris, FR.");
  });
});

// Bench 16 (21 Dec): the person typed an address, Coach put it on the pay's rule, and its notice never worded it, so every
// Agree was refused. The pay line's check reads the text the person is served, where tafs cloud wrote it.
describe("a pay's typed address, written by tafs cloud, is what the person agrees to", () => {
  it("holds the Agree on the served text, never refusing an address only Coach's words left out", async () => {
    const { rulesAgreement } = await import("../src/cloud/rules.js");
    const { agreedNotice } = await import("../src/cloud/agreed-text.js");
    const typed = { name: "A. Martin", line1: "9 quai de Bercy", postal_code: "75012", city: "Paris", country: "FR" };
    const notice = { type: "notice", id: "n16", text: "Buys office supplies; every purchase asks you first.",
      lines: [{ text: "Buys office supplies; every purchase asks you first.", tools: ["browse_pay"] }],
      rules: [{ tool: "browse_pay", over: "ask", ways: ["shop_system"], deliver_to: typed }] };
    const events = [{ kind: "component", body: notice }, { kind: "component", body: { type: "confirm", id: "ok-n16", agrees: "n16", options: [{ value: "agree" }] } },
      { kind: "answered", body: { id: "ok-n16", type: "confirm", answer: "agree" } }] as never;
    const served = rulesAgreement(events, { agreed: (b) => agreedNotice(b, "en") }) as { state: string; payLineOff?: unknown };
    expect(served.state).toBe("agreed");
    expect(served.payLineOff).toBeUndefined();
    // Coach's pay line wording part of it (street, postcode, city, but not the name): the check would miss it, so tafs cloud
    // writes it whole, and the Agree holds (a probe in review, 21 Dec: the writer and the check read "said" two ways).
    const part = "Buys pens, delivered to 9 quai de Bercy, 75012 Paris; every purchase asks you first.";
    const partly = { ...notice, text: part, lines: [{ text: part, tools: ["browse_pay"] }] };
    const evPart = [{ kind: "component", body: partly }, events[1], events[2]] as never;
    const heldPart = rulesAgreement(evPart, { agreed: (b) => agreedNotice(b, "en") }) as { state: string; payLineOff?: unknown; text?: string };
    expect(heldPart.payLineOff).toBeUndefined();
    expect(String(heldPart.text)).toContain("Delivers to A. Martin, 9 quai de Bercy, 75012 Paris, FR.");
    // Read on Coach's words alone, the address is missing, as before.
    expect((rulesAgreement(events, {}) as { payLineOff?: unknown }).payLineOff).toMatchObject({ address: expect.anything() });
  });
});
