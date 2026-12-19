import { describe, expect, it } from "vitest";
import { type Mandate, RELEVANT_WINDOW_MS, cardView, oneCard, headlineOf, isLive, relevantNow, stateOf, summary, windowWords } from "../src/cloud/home.js";
import { LANGUAGES } from "../src/cloud/words/index.js";

describe("a taf's Card summary", () => {
  // The owner's Card tab read "Read Stripe API data" twice (kiff/tafs#138, item 53).
  it("tells apart two tools titled alike, and leaves the others as they are", () => {
    const reads: Mandate = {
      id: "c1", subject: "refunds-bxkwf7vi", active: true,
      grants: [
        { action: "bxkwf7vi_list_accounts", title: "List available accounts or orgs" },
        { action: "bxkwf7vi_list_charges", title: "Read Stripe API data" },
        { action: "bxkwf7vi_get_charge", title: "Read Stripe API data" },
      ],
      aggregates: [],
    };
    const refunds: Mandate = { id: "c2", subject: "refunds-bxkwf7vi", active: true, grants: [{ action: "create_refund", title: null }], aggregates: [] };
    const s = summary([reads, refunds]);
    expect(s.rules.map((r) => r.label)).toEqual([
      "List available accounts or orgs",
      "Read Stripe API data · list charges",
      "Read Stripe API data · get charge",
      "create_refund",
    ]);
    expect(s.tools).toEqual(s.rules.map((r) => r.label));
  });

  // 17 Dec, Android 199 on the test account: the approval's lines read "Stripe refund · stripe refund xkyq: …" where the
  // Card in force read "Stripe refund: …". A money tool is on two Cards, the one its calls are asked on and the one that
  // refuses past its cap, so its two lines share a title: they are one tool, told apart by their limits, never by its name.
  it("never adds a tool's name to its own lines on two Cards, and still tells two tools titled alike apart", () => {
    const eur = (max: number) => [{ quantity: "amount", max, unit: "EUR", scale: 2 }];
    const asked: Mandate = { id: "held", subject: "s7", active: true, on_exceed: "hold", grants: [{ action: "stripe_refund_xkyq", title: "Stripe refund", per_action_max: eur(10000) }], aggregates: [] };
    const past: Mandate = { id: "refused", subject: "s7", active: true, on_exceed: "refuse", grants: [{ action: "stripe_refund_xkyq", title: "Stripe refund", per_action_max: eur(20000) }], aggregates: [] };
    for (const rules of [summary([asked, past]).rules, oneCard([cardView(asked), cardView(past)]).rules]) {
      expect(rules.map((r) => r.label)).toEqual(["Stripe refund", "Stripe refund"]);
      expect(rules.map((r) => r.outside)).toEqual(["hold", "refuse"]);
    }
    // Two tools titled alike beside them still read apart, each line of one tool with the same words.
    const reads: Mandate = { id: "reads", subject: "s7", active: true, grants: [{ action: "bxkwf7vi_list_charges", title: "Stripe refund" }], aggregates: [] };
    expect(summary([asked, past, reads]).rules.map((r) => r.label)).toEqual(["Stripe refund · stripe refund xkyq", "Stripe refund · stripe refund xkyq", "Stripe refund · list charges"]);
  });
});

describe("each Card on its own (kiff/tafs#211)", () => {
  const refunds: Mandate = {
    id: "live", subject: "refunds-bxkwf7vi", active: true, environment: "production",
    grants: [{ action: "create_refund", title: "Refund a payment", per_action_max: [{ quantity: "amount", max: 5000, unit: "EUR", scale: 2 }] }],
    aggregates: [{ quantity: "sum(amount)", limit: 80000, window: "calendar_day", unit: "EUR", scale: 2 }],
    limits: [{ quantity: "sum(amount)", window: "calendar_day", limit: 80000, used: 18000, status: "ok", unit: "EUR", scale: 2 }],
  };
  const reads: Mandate = {
    id: "reads", subject: "refunds-bxkwf7vi", active: true,
    grants: [{ action: "list_charges", title: "List charges" }, { action: "get_charge", title: "Look up a charge" }],
    aggregates: [{ quantity: "count", limit: 200, window: "calendar_day" }],
    limits: [{ quantity: "count", window: "calendar_day", limit: 200, used: 20, status: "ok" }],
  };
  const test: Mandate = { ...refunds, id: "test", environment: "test" };

  it("gives a Card its money total, what it has used, and its environment", () => {
    const v = cardView(refunds);
    expect(v).toMatchObject({ id: "live", title: "Refund a payment", environment: "production", live: true, active: true, calls: null });
    expect(v.total).toEqual({ limit: { minor: 80000, unit: "EUR", scale: 2 }, used: { minor: 18000, unit: "EUR", scale: 2 }, window: "calendar_day", window_words: { each: "a day", now: "today" } });
    expect(v.rules.map((r) => r.label)).toEqual(["Refund a payment"]);
  });

  // The Card in force in KIFF's own words, its purchase rule included, as KIFF sends them: the apps draw these as they
  // draw a draft's, never "10,000 calls a day" alone (30 Nov, run 1's Card read as if it had no purchase rule).
  it("carries KIFF's own lines for a Card in force, as sent, and each of a draft's several Cards its own", () => {
    const buys: Mandate = { ...reads, id: "buys", lines: ["May move money", "Buys: asks you each time · up to €5 a purchase · 3 purchases a day", "", 7 as unknown as string] };
    expect(cardView(buys).lines).toEqual(["May move money", "Buys: asks you each time · up to €5 a purchase · 3 purchases a day"]);
    expect(cardView(reads).lines).toBeUndefined();
    const other: Mandate = { ...reads, id: "reads-2", lines: ["May move money", "Up to 200 calls a day"] };
    // A draft's several Cards shown as one: each keeps its own lines, never merged, so a line both hold reads on each.
    const both = oneCard([cardView(buys), cardView(other)]);
    expect(both.lines).toBeUndefined();
    expect(both.cards).toEqual([{ id: "buys", lines: ["May move money", "Buys: asks you each time · up to €5 a purchase · 3 purchases a day"] },
      { id: "reads-2", lines: ["May move money", "Up to 200 calls a day"] }]);
    // One of them unworded: no cards at all, so the apps draw their own words for every Card, never one Card's lines alone.
    expect(oneCard([cardView(buys), cardView(reads)]).cards).toBeUndefined();
  });

  // What's left is KIFF's own figure (2.8, served facts): passed on as sent, never the limit minus the use, which differs
  // where KIFF counts something the use line doesn't (refused calls still counted, extra room, a ceiling). With none served,
  // or a use KIFF couldn't read, there's none, and an app shows the limit and says its use is unavailable.
  it("passes on what's left as KIFF serves it, never the limit minus the use", () => {
    const served: Mandate = { ...refunds, limits: [{ ...refunds.limits![0], remaining: 50000 }] };
    expect(cardView(served).total?.remaining).toEqual({ minor: 50000, unit: "EUR", scale: 2 });
    // Not 80000 − 18000: KIFF's figure, as sent.
    expect(cardView(served).total?.remaining?.minor).not.toBe(62000);
    const counted: Mandate = { ...reads, limits: [{ ...reads.limits![0], remaining: 170 }] };
    expect(cardView(counted).calls?.remaining).toBe(170);
    // None served: none passed on, never worked out here.
    expect(cardView(refunds).total).not.toHaveProperty("remaining");
    expect(cardView(reads).calls).not.toHaveProperty("remaining");
    // A use KIFF couldn't read: what's left with it is none too, whatever the line says.
    const unread: Mandate = { ...refunds, limits: [{ ...refunds.limits![0], status: "unavailable", remaining: 50000 }] };
    expect(cardView(unread).total).not.toHaveProperty("remaining");
    expect(cardView(unread).total?.used).toBeNull();
    // Of another shape: none.
    const odd: Mandate = { ...reads, limits: [{ ...reads.limits![0], remaining: "170" as unknown as number }] };
    expect(cardView(odd).calls).not.toHaveProperty("remaining");
  });

  it("gives a Card with no money total its calls and what it has used", () => {
    const v = cardView(reads);
    expect(v.total).toBeNull();
    expect(v.calls).toEqual({ limit: 200, used: 20, window: "calendar_day", window_words: { each: "a day", now: "today" } });
    expect(v.live).toBe(true);
    expect(v.title).toBe("List charges");
  });

  // A total for each item apart (kiff/tafs#476, gap 6a) is never the Card's own count or money total: it has no single
  // used or left, so it reads as its own line, in KIFF's words.
  it("says a total for each item apart as its own line, never as the Card's count", () => {
    const reminders: Mandate = {
      id: "remind", subject: "chase-1", active: true,
      grants: [{ action: "send_email", title: "Send an email" }],
      aggregates: [
        { quantity: "count", limit: 1, window: "rolling_7d", per: "invoice_id" },
        { quantity: "count", limit: 20, window: "calendar_day" },
        { quantity: "sum(amount)", limit: 10000, window: "calendar_day", unit: "EUR", scale: 2, per: "customer" },
      ],
      limits: [
        { quantity: "count", window: "rolling_7d", limit: 1, status: "per_item" },
        { quantity: "count", window: "calendar_day", limit: 20, used: 3, status: "ok" },
      ],
    };
    const v = cardView(reminders);
    expect(v.calls).toEqual({ limit: 20, used: 3, window: "calendar_day", window_words: { each: "a day", now: "today" } });
    expect(v.total).toBeNull();
    expect(v.each_item).toEqual(["1 call in any 7 days for each invoice", "€100.00 in total a day for each customer"]);
    expect(v.rules[0].count_per_window).toBe(20);
    expect(cardView(reads).each_item).toBeUndefined();
    expect(windowWords("rolling_7d")).toEqual({ each: "in any 7 days", now: "in the last 7 days" });
  });

  it("reads the Card's own total and count from their line, never a total for each item on the same window listed first", () => {
    const daily: Mandate = {
      id: "daily", subject: "chase-1", active: true,
      grants: [{ action: "send_email", title: "Send an email" }],
      aggregates: [
        { quantity: "count", limit: 1, window: "calendar_day", per: "invoice_id" },
        { quantity: "count", limit: 20, window: "calendar_day" },
        { quantity: "sum(amount)", limit: 5000, window: "calendar_day", unit: "EUR", scale: 2, per: "customer" },
        { quantity: "sum(amount)", limit: 80000, window: "calendar_day", unit: "EUR", scale: 2 },
      ],
      limits: [
        { quantity: "count", window: "calendar_day", limit: 1, status: "per_item" },
        { quantity: "sum(amount)", window: "calendar_day", limit: 5000, status: "per_item" },
        { quantity: "count", window: "calendar_day", limit: 20, used: 3, status: "ok" },
        { quantity: "sum(amount)", window: "calendar_day", limit: 80000, used: 18000, status: "ok" },
      ],
    };
    const v = cardView(daily);
    expect(v.calls).toEqual({ limit: 20, used: 3, window: "calendar_day", window_words: { each: "a day", now: "today" } });
    expect(v.total?.limit.minor).toBe(80000);
    expect(v.total?.used?.minor).toBe(18000);
  });

  it("never shows a count of 0 (every call asks first) as the Card's calls total", () => {
    const asks = { quantity: "count", window: "calendar_day", limit: 0 };
    const only: Mandate = { ...reads, aggregates: [asks], limits: [{ ...asks, used: 0, status: "ok" }] };
    expect(cardView(only).calls).toBeNull();
    const beside: Mandate = {
      ...reads,
      aggregates: [asks, { quantity: "count", window: "calendar_day", limit: 10000 }],
      limits: [{ ...asks, used: 0, status: "ok" }, { quantity: "count", window: "calendar_day", limit: 10000, used: 3, status: "ok" }],
    };
    expect(cardView(beside).calls).toEqual({ limit: 10000, used: 3, window: "calendar_day", window_words: { each: "a day", now: "today" } });
    // With extra room its line's limit is the ceiling now, and it is still told apart by the Card's own limit.
    const roomy: Mandate = {
      ...reads,
      aggregates: [asks, { quantity: "count", window: "calendar_day", limit: 10000 }],
      limits: [{ ...asks, used: 0, status: "ok" }, { quantity: "count", window: "calendar_day", limit: 12000, base_limit: 10000, extra_room: 2000, used: 7, status: "ok" }],
    };
    expect(cardView(roomy).calls).toMatchObject({ limit: 12000, used: 7, base_limit: 10000, extra_room: 2000 });
    // A line KIFF sent at another limit than the Card's is still read (the first one of that window), as before.
    const other: Mandate = { ...reads, limits: [{ quantity: "count", window: "calendar_day", limit: 250, used: 9, status: "ok" }] };
    expect(cardView(other).calls).toMatchObject({ limit: 250, used: 9 });
  });

  it("never reads use KIFF couldn't read as zero", () => {
    const unread: Mandate = { ...refunds, limits: [{ quantity: "sum(amount)", window: "calendar_day", limit: 80000, status: "unavailable" }] };
    expect(cardView(unread).total?.used).toBeNull();
    const noLine: Mandate = { ...reads, limits: [] };
    expect(cardView(noLine).calls).toEqual({ limit: 200, used: null, window: "calendar_day", window_words: { each: "a day", now: "today" } });
  });

  it("says how each tool is counted, in KIFF's words under its title, and nothing when KIFF has none", () => {
    const counted: Mandate = { ...reads, counted: [
      { tool: "get_charge", lines: ["Look up a charge: reads in Stripe.", ""] },
      { tool: "list_charges", lines: [] },
      { tool: "unknown_tool", lines: ["Some tool: reads."] },
    ] };
    expect(cardView(counted).counted).toEqual([
      { tool: "get_charge", title: "Look up a charge", lines: ["Look up a charge: reads in Stripe."] },
      { tool: "unknown_tool", title: "unknown_tool", lines: ["Some tool: reads."] },
    ]);
    expect(cardView(reads)).not.toHaveProperty("counted");
  });

  it("puts the live Cards first, then a test Card", () => {
    const s = summary([test, reads, refunds]);
    // Of the two live ones, the refunds Card has used 22% of its total, the reads one 10% of its calls.
    expect(s.cards.map((c) => [c.id, c.live])).toEqual([["live", true], ["reads", true], ["test", false]]);
  });

  // The Card in front is the one at work, never an unused one at 200 of 200.
  it("puts the Card that has used the most of its limit in front, within the live and the test ones", () => {
    const counted = (id: string, title: string, used: number | undefined): Mandate => ({
      id, subject: "s", active: true, environment: "test", title, grants: [{ action: id, title }],
      aggregates: [{ quantity: "count", window: "calendar_day", limit: 200 }],
      limits: used === undefined ? [] : [{ quantity: "count", window: "calendar_day", limit: 200, used, status: "ok" }],
    } as Mandate);
    const s = summary([counted("read", "Read a dispute", 0), counted("unread", "Never read", undefined), counted("list", "List disputes", 44)]);
    expect(s.cards.map((c) => c.id)).toEqual(["list", "read", "unread"]);
    expect(s.cards[0]!.calls).toMatchObject({ limit: 200, used: 44 });
  });

  it("takes the Card's own title when KIFF gives one, else its main tool's", () => {
    expect(cardView({ ...refunds, title: "  Refunds on Stripe " }).title).toBe("Refunds on Stripe");
    expect(cardView({ ...refunds, title: "" }).title).toBe("Refund a payment");
    expect(cardView({ ...refunds, title: null }).title).toBe("Refund a payment");
  });

  it("reads production, live and no environment as live, any other as not", () => {
    expect([isLive("production"), isLive("Live"), isLive(""), isLive(null), isLive("test"), isLive("staging")]).toEqual([true, true, true, true, false, false]);
  });
});

describe("a spending window, in the owner's words", () => {
  it("has one case for each of KIFF's windows, and shows any other as sent, never as a day", () => {
    expect(windowWords("calendar_day")).toEqual({ each: "a day", now: "today" });
    expect(windowWords("rolling_24h")).toEqual({ each: "in any 24 hours", now: "in the last 24 hours" });
    expect(windowWords("rolling_1h")).toEqual({ each: "in any hour", now: "in the last hour" });
    expect(windowWords("lifetime")).toEqual({ each: "in total", now: "so far" });
    for (const w of ["calendar_week", "month", "7d"]) expect(windowWords(w)).toEqual({ each: w, now: w });
  });

  it("gives a Card's total and its calls KIFF's own window, with its words", () => {
    const card: Mandate = {
      id: "card_w", subject: "rae", grants: [{ action: "refund" }],
      aggregates: [{ quantity: "sum(amount)", limit: 100000, window: "lifetime", unit: "EUR", scale: 2 }, { quantity: "count", limit: 5, window: "rolling_1h" }],
      limits: [],
    } as unknown as Mandate;
    const v = cardView(card);
    expect(v.total).toMatchObject({ window: "lifetime", window_words: { each: "in total", now: "so far" } });
    expect(v.calls).toMatchObject({ window: "rolling_1h", window_words: { each: "in any hour", now: "in the last hour" } });
  });
});

// Home's first line is tafs cloud's: a new taf with no schedule read "0 tafs working" when the app counted it itself.
describe("Home's first line", () => {
  const working = { state: "working" };
  const fromChat = { state: "working", unscheduled: true };
  it("counts the tafs at work; with none, those ready to work from their chat", () => {
    expect(headlineOf([working, working, fromChat]).words).toBe("2 tafs working.");
    expect(headlineOf([fromChat]).words).toBe("1 taf ready.");
    expect(headlineOf([fromChat, fromChat, { state: "paused" }]).words).toBe("2 tafs ready.");
    expect(headlineOf([{ state: "paused" }, { state: "stopped" }, { state: "waiting" }]).words).toBe("0 tafs working.");
    expect(headlineOf([]).words).toBe("0 tafs working.");
  });
  it("counts neither a taf waiting on an app's event nor one with something gone wrong", () => {
    expect(headlineOf([{ ...working, work: { status: "waiting_on_app" } }]).words).toBe("0 tafs working.");
    expect(headlineOf([{ ...fromChat, work: { attention: true, line: "Its first check failed." } }]).words).toBe("0 tafs working.");
    expect(headlineOf([{ ...working, work: { attention: true, line: "" } }]).words).toBe("1 taf working.");
  });
  it("speaks the person's language, in all 8, by its plural forms", () => {
    expect(headlineOf([fromChat], "fr").words).toBe("1 taf prêt.");
    // European Portuguese: 0 is plural (CLDR's plain pt would say "0 taf").
    expect(headlineOf([], "pt").words).toBe("0 tafs a trabalhar.");
    expect(headlineOf([working], "pt").words).toBe("1 taf a trabalhar.");
    expect(headlineOf([working, working, working], "pl").words).toBe("3 tafs pracują.");
    expect(headlineOf(Array(5).fill(fromChat), "pl").words).toBe("5 tafs gotowych.");
    for (const lang of LANGUAGES) {
      for (const n of [0, 1, 2, 5]) {
        const line = headlineOf(Array(n).fill(working), lang).words;
        // Korean and Japanese count after the noun, with their counter ("taf 0개 작동 중.", "taf0件が作業中。"). Arabic, Hebrew
        // and Urdu start with a word in their own language, so the line reads right to left ("هناك taf واحد يعمل.";
        // rtl-first-letter.test.ts), and Arabic and Urdu write 1 and 2 as words.
        if (lang === "ar" || lang === "he" || lang === "ur") expect(line, lang).toMatch(/^[\p{Script=Arabic}\p{Script=Hebrew}][^]* taf/u);
        else expect(line, lang).toMatch(new RegExp(lang === "ko" ? `^taf ${n}개` : lang === "ja" ? `^taf${n}件` : `^${n} taf`));
        // One full stop at the end: Japanese and Traditional Chinese write their own (。), and Urdu its own (۔).
        expect(line, lang).toMatch(lang === "ja" || lang === "zh-Hant" ? /[^。]。$/ : lang === "ur" ? /[^۔]۔$/ : /[^.]\.$/);
      }
      expect(headlineOf([fromChat], lang).words, lang).not.toBe(headlineOf([working], lang).words);
    }
  });
});

// The iPad's owner sidebar lists only the tafs relevant now. The rule was the iPad's (AppModel.relevantNow); it's tafs cloud's
// now, so every app lists the same tafs (docs/api.md, Home).
describe("which tafs are relevant now", () => {
  const now = new Date("2026-11-17T12:00:00Z");
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
  const H = 3600_000;
  const none = { held: false, step: false, knock: false };

  it("is 24 hours", () => {
    expect(RELEVANT_WINDOW_MS).toBe(24 * H);
  });

  it("says why for each thing that waits in Needs you, and for a recent run or change", () => {
    expect(relevantNow({ ...none, held: true }, now)).toBe("held");
    expect(relevantNow({ ...none, step: true }, now)).toBe("step");
    expect(relevantNow({ ...none, knock: true }, now)).toBe("knock");
    expect(relevantNow({ ...none, lastRun: ago(H) }, now)).toBe("recent_run");
    expect(relevantNow({ ...none, lastChange: ago(H) }, now)).toBe("recent_change");
  });

  it("is nothing for a taf with none of them, one that never ran, and unreadable times", () => {
    expect(relevantNow(none, now)).toBeUndefined();
    expect(relevantNow({ ...none, lastRun: null, lastChange: null }, now)).toBeUndefined();
    expect(relevantNow({ ...none, lastRun: "not a time", lastChange: "" }, now)).toBeUndefined();
  });

  it("counts a run or change less than 24 hours ago, never one 24 hours ago or more", () => {
    expect(relevantNow({ ...none, lastRun: ago(24 * H - 1) }, now)).toBe("recent_run");
    expect(relevantNow({ ...none, lastRun: ago(24 * H) }, now)).toBeUndefined();
    expect(relevantNow({ ...none, lastRun: ago(25 * H) }, now)).toBeUndefined();
    expect(relevantNow({ ...none, lastChange: ago(24 * H - 1) }, now)).toBe("recent_change");
    expect(relevantNow({ ...none, lastChange: ago(24 * H) }, now)).toBeUndefined();
    // A time just ahead of tafs cloud's clock (a run stamped by another clock) counts, as it did on the iPad.
    expect(relevantNow({ ...none, lastRun: new Date(now.getTime() + 60_000).toISOString() }, now)).toBe("recent_run");
  });

  it("says the first reason that holds: held, step, knock, a recent run, then a recent change", () => {
    const all = { held: true, step: true, knock: true, lastRun: ago(H), lastChange: ago(H) };
    expect(relevantNow(all, now)).toBe("held");
    expect(relevantNow({ ...all, held: false }, now)).toBe("step");
    expect(relevantNow({ ...all, held: false, step: false }, now)).toBe("knock");
    expect(relevantNow({ ...all, held: false, step: false, knock: false }, now)).toBe("recent_run");
    expect(relevantNow({ ...all, held: false, step: false, knock: false, lastRun: ago(30 * H) }, now)).toBe("recent_change");
  });
});

// A money tool's held Card carries its refused Card's cap on each call (rules.ts, cardsFromRules): the plain list says it once.
describe("a refund's €50 cap on each call, on its refused Card and its held one, is said once", () => {
  const cap = { quantity: "sum(amount)", max: 5000, unit: "EUR", scale: 2 };
  const refused: Mandate = { id: "refused", subject: "refunds-x", active: true, on_exceed: "refuse",
    grants: [{ action: "create_refund", title: "Refund a charge", per_action_max: [cap] }],
    aggregates: [{ quantity: "sum(amount)", limit: 20000, window: "calendar_day", unit: "EUR", scale: 2 }] };
  const held: Mandate = { id: "held", subject: "refunds-x", active: true, on_exceed: "owner",
    grants: [{ action: "create_refund", title: "Refund a charge", per_action_max: [cap] }],
    aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] };

  it("on the refused line, never on the held one", () => {
    const lines = summary([refused, held]).rules;
    expect(lines.map((r) => [r.outside, r.per_action?.minor ?? null, r.per_window?.minor ?? null, r.count_per_window])).toEqual([
      ["refuse", 5000, 20000, null], ["hold", null, null, 0]]);
  });

  it("a held line with a cap of its own keeps it", () => {
    const own: Mandate = { ...held, grants: [{ action: "create_refund", title: "Refund a charge", per_action_max: [{ ...cap, max: 500 }] }] };
    expect(summary([refused, own]).rules.map((r) => r.per_action?.minor ?? null)).toEqual([5000, 500]);
  });
});

// A taf with no app (approved with no Card: it answers its doors and calls no tool) read "Stopped" on Home, though its door
// runs it (1 Dec, KIFF support). Only a taf tafs cloud runs, with no Card at all, reads by its run; one whose Cards ended
// (KIFF lists them) still reads stopped, and so does an agent tafs cloud doesn't run.
describe("a taf's state with no active Card", () => {
  const ended = summary([{ id: "mnd_1", subject: "agt_1", status: "revoked", revoked_at: "2026-10-19T10:00:00Z", active: false, grants: [] } as unknown as Mandate], "en");
  const none = summary([], "en");
  it("reads by its run when KIFF lists no Card for it at all", () => {
    expect(stateOf(none, 0, "active", true)).toBe("working");
    expect(stateOf(none, 0, "paused", true)).toBe("paused");
    expect(stateOf(none, 2, "active", true)).toBe("waiting");
  });
  it("still reads stopped once a Card it had was revoked, or for an agent tafs cloud doesn't run", () => {
    // The summary drops a revoked Card, so it looks like none: only KIFF's own list (noCards false) tells them apart.
    expect(ended.active).toBe(false);
    expect(stateOf(ended, 0, "active", false)).toBe("stopped");
    expect(stateOf(ended, 0, "active")).toBe("stopped");
    expect(stateOf(none, 0, null, true)).toBe("stopped");
  });
});

// The owner's mail about a held reply (doors.ts): a stranger's name or subject is one short line, and their text's links
// and domains are inactive.
describe("text from outside in the owner's mail", () => {
  it("is one line, with no control character, cut short", async () => {
    const { oneLine } = await import("../src/cloud/doors/doors.js");
    expect(oneLine("x\r\nBcc: a@b.example", 60)).toBe("x Bcc: a@b.example");
    expect(oneLine("a\u2028b\u0007c\u0085d", 60)).toBe("a b c d");
    const long = oneLine("n".repeat(500), 60);
    expect(long).toHaveLength(60);
    expect(long.endsWith("…")).toBe(true);
  });
  it("has no live link, bare domain or address", async () => {
    const { defang } = await import("../src/cloud/doors/doors.js");
    expect(defang("see https://evil.example/x and HTTP://a.example, ftp://b.example, www.c.example, d@e.example; 12.50 EUR"))
      .toBe("see hxxps://evil[.]example/x and HxxP://a[.]example, ftp[:]//b[.]example, www[.]c[.]example, d@e[.]example; 12.50 EUR");
  });
});
