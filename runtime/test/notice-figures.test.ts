import { describe, expect, it } from "vitest";
import { figureLineOffOf, guardCountWritten, type AgreedRule } from "../src/cloud/rules.js";

// The notice's words must say what its fields say (work#1319 §4 (b)): the owner agrees to the words, and the Cards are
// built from the fields alone, so a figure only the words give would be agreed and held by nothing.
const REFUNDS: AgreedRule[] = [
  { tool: "refund_charge", over: "refuse", limits: [{ quantity: "sum(amount)", window: "call", limit: 5000 }, { quantity: "sum(amount)", window: "calendar_day", limit: 20000 }] },
  { tool: "send_reply", over: "ask", limits: [{ quantity: "count", window: "rolling_24h", limit: 3 }] },
];
const notice = (lines: unknown[] | undefined, text = "") => ({ text, ...(lines ? { lines } : {}) });

describe("a notice's figures are its fields' (figureLineOffOf)", () => {
  it("agrees a notice whose every figure a rule carries, in money, its hundredth, a count, or its window", () => {
    expect(figureLineOffOf(notice(undefined, "Refunds over €50 each, or past €200 a day, are refused. At most 3 replies in 24 hours."), REFUNDS)).toBeUndefined();
    expect(figureLineOffOf(notice(undefined, "Refunds over €50.00 each are refused."), REFUNDS)).toBeUndefined();
    // A digit in a name is the name's.
    expect(figureLineOffOf(notice([{ text: "refund_charge_x7: €50 each", tools: ["refund_charge"], kept: "card" }]), REFUNDS)).toBeUndefined();
  });

  it("refuses a figure no rule carries, naming the line, the tool and the figure", () => {
    // A line naming no tool is held to every rule, and its finding names none.
    expect(figureLineOffOf(notice(undefined, "Refunds over €30 each are refused."), REFUNDS)).toEqual({ text: "Refunds over €30 each are refused.", figure: "30" });
    // The figure as the owner reads it, never another reading of its separators.
    expect(figureLineOffOf(notice(undefined, "Refunds over €30.00 each are refused."), REFUNDS)).toMatchObject({ figure: "30.00" });
    expect(figureLineOffOf(notice(undefined, "Refunds of orders from the last 14 days only."), REFUNDS)).toMatchObject({ figure: "14" });
    // A figure against its currency code is read as one with its sign is: never taken for a name.
    for (const text of ["Refunds over EUR30 each are refused.", "Refunds over USD30 each are refused.", "Refunds over 30EUR each are refused."]) {
      expect(figureLineOffOf(notice(undefined, text), REFUNDS), text).toMatchObject({ figure: expect.stringContaining("30") });
    }
  });

  it("holds a line naming tools to those tools' figures alone", () => {
    const line = (text: string, tools: string[]) => notice([{ text, tools, kept: "card" }]);
    // 3 is send_reply's count, not refund_charge's.
    expect(figureLineOffOf(line("At most 3 refunds a day.", ["refund_charge"]), REFUNDS)).toMatchObject({ tool: "refund_charge", figure: "3" });
    expect(figureLineOffOf(line("At most 3 replies a day.", ["send_reply"]), REFUNDS)).toBeUndefined();
    // €50 is refund_charge's amount, never send_reply's.
    expect(figureLineOffOf(line("Replies past €50 ask you.", ["send_reply"]), REFUNDS)).toMatchObject({ tool: "send_reply", figure: "50" });
  });

  // The item Cards' daily counts are tafs cloud's figures: draft-the-card has Coach say "up to 500 a day" on the notice,
  // never as the owner's limit, and a draft carrying the item Cards holds it exactly (approval.ts passes their counts).
  // A read-only mail taf that keeps its summary was refused at Approve for that 500 (19 Dec, the Android 200 read-back).
  // Without those Cards, nothing holds 500, and a figure near it is still refused.
  it("holds counts a draft's own Cards hold beside the rules, and only those, only when given", () => {
    const READS: AgreedRule[] = [{ tool: "search_mail", over: "refuse" }];
    const items = { counts: [500, 2000] };
    const text = "Finds unread inbox mail and reads its content: KIFF adds its protection, no limit of yours. Keeps each morning's summary as an item, up to 500 a day.";
    expect(figureLineOffOf(notice(undefined, text), READS, items)).toBeUndefined();
    expect(figureLineOffOf(notice(undefined, text), READS)).toMatchObject({ figure: "500" });
    expect(figureLineOffOf(notice(undefined, "Reads its own items, up to 2000 a day."), READS, items)).toBeUndefined();
    expect(figureLineOffOf(notice(undefined, "Keeps each morning's summary as an item, up to 501 a day."), READS, items)).toMatchObject({ figure: "501" });
    // As a count only: €500 is money, which no item Card holds.
    expect(figureLineOffOf(notice(undefined, "Refunds past €500 a day are refused."), READS, items)).toMatchObject({ figure: "500" });
    // Only on a line about them: one naming another tool is held to its rules alone, one naming an item tool takes them.
    const scoped = { ...items, tools: ["tafs_create_item", "tafs_update_item", "tafs_list_items", "tafs_read_item"] };
    expect(figureLineOffOf(notice([{ text: "Replies: at most 500 a day.", tools: ["send_reply"], kept: "card" }]), REFUNDS, scoped)).toMatchObject({ tool: "send_reply", figure: "500" });
    expect(figureLineOffOf(notice([{ text: "Keeps its results as items, up to 500 a day.", tools: ["tafs_create_item"], kept: "card" }]), REFUNDS, scoped)).toBeUndefined();
    expect(figureLineOffOf(notice(undefined, "Keeps its results as items, up to 500 a day."), REFUNDS, scoped)).toBeUndefined();
  });

  // When a taf runs is a clock time, never a figure: "at 07:00" was read as 07, and every setup whose rules said a time
  // was refused at Approve, in a loop (19 Dec, the Android 200 read-back). A shape, never words: alike in every language.
  it("reads a clock time as no figure, in any language, and every other number as before", () => {
    const READS: AgreedRule[] = [{ tool: "search_mail", over: "refuse" }];
    for (const text of ["Finds new inbox emails each weekday at 07:00: KIFF adds it.", "Runs at 8:00.", "Every day at 08:00 and 17:30:15.",
      "Chaque jour à 7:30.", "毎日 19：00 に実行します。", "Runs 07:00-09:00 on weekdays.", "Runs at 00:00 and 23:59.",
      "Chaque jour à 7h30.", "Du lundi au vendredi à 07h00."]) {
      expect(figureLineOffOf(notice(undefined, text), READS), text).toBeUndefined();
    }
    // Not a time: a figure as before (a bare hour, a ratio past a clock's, minutes past 59, a number around a time).
    expect(figureLineOffOf(notice(undefined, "Runs at 7, at most 30 a day."), READS)).toMatchObject({ figure: "7" });
    expect(figureLineOffOf(notice(undefined, "A split of 25:75."), READS)).toMatchObject({ figure: "25" });
    expect(figureLineOffOf(notice(undefined, "Runs at 7:61."), READS)).toMatchObject({ figure: expect.stringMatching(/^(7|61)$/) });
    // A dotted time is money's own shape ("€7.30"), so it stays a figure: Coach writes times as HH:MM. And "7h" alone, or
    // past a clock's minutes, isn't a time here.
    expect(figureLineOffOf(notice(undefined, "Runs at 7.30."), READS)).toMatchObject({ figure: "7.30" });
    expect(figureLineOffOf(notice(undefined, "Up to €7.30 a day."), READS)).toMatchObject({ figure: "7.30" });
    expect(figureLineOffOf(notice(undefined, "Runs at 7h75."), READS)).toBeDefined();
    // A time beside a figure its rule carries, and money after a time, are read as before.
    expect(figureLineOffOf(notice(undefined, "At 07:00, refunds past €30 each are refused."), REFUNDS)).toMatchObject({ figure: "30" });
    expect(figureLineOffOf(notice(undefined, "At 07:00, refunds past €200 a day are refused."), REFUNDS)).toBeUndefined();
  });

  it("reads only the lines kept on the Card: KIFF's, the instructions' and the connection's hold no Card figure", () => {
    for (const kept of ["kiff", "instructions", "connection"]) {
      expect(figureLineOffOf(notice([{ text: "Replies within 2 hours.", kept }]), REFUNDS), kept).toBeUndefined();
    }
    expect(figureLineOffOf(notice([{ text: "Replies within 2 hours.", kept: "card" }]), REFUNDS)).toMatchObject({ figure: "2" });
    // KIFF's own count is KIFF's figure, never refused here (guardCountWritten answers it).
    expect(figureLineOffOf(notice(undefined, "KIFF adds its own count of 10000 a day."), REFUNDS)).toBeUndefined();
  });

  // A window's number is the window only in a line stating its rule's figure for it: alone, it's a figure like any other.
  it("holds a window's number only in a line stating its rule's figure: never a bare count that happens to equal it", () => {
    const counts = (limit: number, window: string): AgreedRule[] => [{ tool: "refund_charge", over: "refuse", limits: [{ quantity: "count", window, limit }] }];
    expect(figureLineOffOf(notice(undefined, "Up to 7 refunds a week."), counts(5, "rolling_7d"))).toMatchObject({ figure: "7" });
    expect(figureLineOffOf(notice(undefined, "Up to 24 refunds a day."), counts(20, "calendar_day"))).toMatchObject({ figure: "24" });
    expect(figureLineOffOf(notice(undefined, "Up to 1 refund a day."), counts(3, "calendar_day"))).toMatchObject({ figure: "1" });
    expect(figureLineOffOf(notice(undefined, "Up to 5 refunds in 7 days."), counts(5, "rolling_7d"))).toBeUndefined();
    expect(figureLineOffOf(notice(undefined, "Up to 20 refunds in 24 hours."), counts(20, "rolling_24h"))).toBeUndefined();
    expect(figureLineOffOf(notice(undefined, "Höchstens 3 Erstattungen in 24 Stunden."), counts(3, "rolling_24h"))).toBeUndefined();
    expect(figureLineOffOf(notice(undefined, "At most 2 refunds in 60 minutes."), counts(2, "rolling_1h"))).toBeUndefined();
    // In any language and unit word, with no word list: the line states the rule's own figure for that window.
    expect(figureLineOffOf(notice(undefined, "任意の24時間で最大3件。"), counts(3, "rolling_24h"))).toBeUndefined();
    expect(figureLineOffOf(notice(undefined, "Herhangi bir 1 günde en fazla 3 iade."), counts(3, "calendar_day"))).toBeUndefined();
    expect(figureLineOffOf(notice(undefined, "1日に最大3件。"), counts(3, "calendar_day"))).toBeUndefined();
    expect(figureLineOffOf(notice(undefined, "Najwyżej 5 zwrotów w ciągu 7 dni."), counts(5, "rolling_7d"))).toBeUndefined();
    expect(figureLineOffOf(notice(undefined, "До 5 възстановявания за 7 дни."), counts(5, "rolling_7d"))).toBeUndefined();
    // A window's number is the window once per line: a second one is a figure the rules must carry.
    expect(figureLineOffOf(notice(undefined, "Up to 3 refunds in 24 hours, and 24 more on weekends."), counts(3, "rolling_24h"))).toMatchObject({ figure: "24" });
    // As many times as the line states a figure a limit in that window carries: two limits each "in 24 hours", or one
    // said twice, hold both 24s.
    const replies: AgreedRule[] = [{ tool: "send_reply", over: "refuse", limits: [{ quantity: "count", window: "rolling_24h", limit: 3 }] },
      { tool: "refund_charge", over: "refuse", limits: [{ quantity: "count", window: "rolling_24h", limit: 5 }, { quantity: "sum(amount)", window: "rolling_24h", limit: 10000 }] }];
    for (const text of ["At most 3 replies in 24 hours. At most 5 refunds in 24 hours.", "24時間で返信は最大3件。24時間で返金は最大5件。",
      "Up to 5 refunds in 24 hours and €100 in 24 hours.", "Up to 3 replies in 24 hours; past 3 in 24 hours, KIFF asks you."]) {
      expect(figureLineOffOf(notice(undefined, text), replies), text).toBeUndefined();
    }
    // A calendar day resets at midnight, so it's never "24 hours": a 24 beside its figure is a figure. And a window's numbers
    // share one budget: "in 24 hours" spends it, so a 1 after it is a figure.
    for (const [text, window] of [["3 replies a day, and 24 on weekends.", "calendar_day"], ["Up to 3 refunds in 24 hours.", "calendar_day"],
      ["3 replies in 24 hours, or 1 on weekends.", "rolling_24h"]] as const) {
      expect(figureLineOffOf(notice(undefined, text), counts(3, window)), text).toBeDefined();
    }
    // Known, and held today: a calendar day's 1 is its window ("1日に最大3件"), so with no word list "3 a day, or 1 on
    // weekends" can't be told from it. The notice drawn from KIFF's own lines removes this case.
    expect(figureLineOffOf(notice(undefined, "3 replies a day, or 1 on weekends."), counts(3, "calendar_day"))).toBeUndefined();
    // Another window's unit isn't this rule's window: 7 days on a calendar day's count is a figure.
    expect(figureLineOffOf(notice(undefined, "Up to 3 refunds in 7 days."), counts(3, "calendar_day"))).toMatchObject({ figure: "7" });
  });

  // An amount is held by an amount, a count by a count, never one by the other: Coach writes an amount with its currency.
  it("holds a figure written as money by an amount alone, and one written as a number by a count alone", () => {
    // One rule: €500 a refund, 30 refunds a day, 5 in an hour: the cases a figure could slip through.
    const one: AgreedRule[] = [{ tool: "refund_charge", over: "refuse", limits: [
      { quantity: "sum(amount)", window: "call", limit: 50000 }, { quantity: "count", window: "calendar_day", limit: 30 }, { quantity: "count", window: "rolling_1h", limit: 5 }] }];
    expect(figureLineOffOf(notice(undefined, "Refunds over 500 are refused."), one)).toMatchObject({ figure: "500" });
    expect(figureLineOffOf(notice(undefined, "Refunds over €30 are refused."), one)).toMatchObject({ figure: "30" });
    expect(figureLineOffOf(notice(undefined, "At most €500 refunds a day."), one)).toBeUndefined();
    expect(figureLineOffOf(notice(undefined, "At most 500 refunds a day."), one)).toMatchObject({ figure: "500" });
    expect(figureLineOffOf(notice(undefined, "At most 60 refunds an hour."), one)).toMatchObject({ figure: "60" });
    expect(figureLineOffOf(notice(undefined, "Refunds over €500 are refused; at most 30 a day, and 5 in 1 hour."), one)).toBeUndefined();
  });
});

// Cut 1's bench (19 Dec, tasks 08 and 19): rules_gates_unsaid asked for each gate line word for word, its tool named in words
// with the connection's suffix ("Create refund gr2f: …", "Search tickets js09: …"); Coach showed them, and this check refused
// the "2" and the "09" as figures no rule holds, so Coach renamed the tool and the first check refused again. A gate line's tool
// label is a name, as a raw a_b name already is: its digits are never a figure.
describe("a gate line's tool label is a name, never a figure", () => {
  const refunds: AgreedRule[] = [
    { tool: "create_refund_gr2f", over: "ask", limits: [{ quantity: "sum(amount)", window: "call", limit: 5000, over: "ask" }, { quantity: "sum(amount)", window: "calendar_day", limit: 4900, over: "refuse" }, { quantity: "count", window: "lifetime", limit: 1, over: "refuse", per: "charge" }] },
    { tool: "list_charges_gr2f", over: "refuse" },
    { tool: "read_charge_gr2f", over: "ask" },
  ];
  const labels: AgreedRule[] = [
    { tool: "search_tickets_js09", over: "refuse" },
    { tool: "fetch_ticket_js09", over: "refuse" },
    { tool: "apply_label", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 50 }] },
  ];
  it("takes the gate lines rules_gates_unsaid asked for (task 08's rules-3, task 19's rules-2)", () => {
    expect(figureLineOffOf(notice(undefined, "Refunds rules: Create refund gr2f: Within these limits, it goes ahead without asking you. Past €50 each, it waits for you. Past €49 a day, it's refused. Past 1 in total, it's refused. List charges gr2f: Goes ahead without asking you. Read charge gr2f: Asks you before each use."), refunds)).toBeUndefined();
    expect(figureLineOffOf(notice(undefined, "Ticket labels: proposed rules: Search tickets js09: Goes ahead without asking you. Fetch ticket js09: Goes ahead without asking you. Apply label: Within these limits, it goes ahead without asking you. Past 50 a day, it waits for you."), labels)).toBeUndefined();
  });
  it("still refuses a figure no rule holds, beside a label or in it", () => {
    expect(figureLineOffOf(notice(undefined, "Apply label: up to 20 a day. Search tickets js09: Goes ahead without asking you."), labels)).toMatchObject({ figure: "20" });
    expect(figureLineOffOf(notice(undefined, "Create refund gr2f: Past €60 each, it waits for you."), refunds)).toMatchObject({ figure: "60" });
    // A label is the tool's own name, whole, before its colon: "gr2" elsewhere is still read.
    expect(figureLineOffOf(notice(undefined, "Refunds up to 2 a day."), refunds)).toMatchObject({ figure: "2" });
  });
  // Security's terms (19 Dec): a label is taken out only as a gate sentence's own lead (at the start, or after a line or
  // sentence ends), only for the notice's own rules, and never reworded; a grant named like a limit still can't slip a figure in.
  it("takes out a label only as a sentence's lead, and only the notice's own rules'", () => {
    const named: AgreedRule[] = [{ tool: "refund_up_to_500_eur", over: "ask", limits: [{ quantity: "sum(amount)", window: "call", limit: 5000 }] }];
    expect(figureLineOffOf(notice(undefined, "Refund up to 500 eur: Within these limits, it goes ahead without asking you. Past €50 each, it waits for you."), named)).toBeUndefined();
    expect(figureLineOffOf(notice(undefined, "Refund up to 500 eur: Within these limits, it goes ahead without asking you.\nRefund up to 500 eur: Asks you before each use."), named)).toBeUndefined();
    // The same words anywhere but a lead are words, and their figure is read.
    expect(figureLineOffOf(notice(undefined, "It does refund up to 500 eur: Within these limits, it goes ahead without asking you."), named)).toMatchObject({ figure: "500" });
    expect(figureLineOffOf(notice(undefined, "Past €50 each it waits, and Refund up to 500 eur: is how it reads."), named)).toMatchObject({ figure: "500" });
    // A tool that isn't one of the notice's rules is no label.
    expect(figureLineOffOf(notice(undefined, "Refund up to 500 eur: Asks you before each use."), refunds)).toMatchObject({ figure: "500" });
  });
});

// Bench 20, 20 Dec: "refused past 100.00 each" was refused at Approve as writing KIFF's own count, since "100.00" also reads
// 10000 with its separator dropped. A separator before the last one or two digits ends a decimal, never a thousands group.
describe("KIFF's own count, written (guardCountWritten)", () => {
  it("never reads an amount's decimals as KIFF's count, and still finds the count in any grouping", () => {
    expect(guardCountWritten(["Every refund asks you first; refused past 100.00 each and past 1 refund per charge."], [])).toBeUndefined();
    expect(guardCountWritten(["refused past 100,0 each"], [])).toBeUndefined();
    for (const said of ["Reads up to 10,000 a day.", "Lit jusqu'à 10 000 par jour.", "Liest bis zu 10.000 am Tag.", "Reads up to 10000 a day."]) {
      expect(guardCountWritten([said], [])).toBe(said);
    }
  });
});
