/**
 * The rules the owner agreed, as data, and the draft checked against them (docs/chat.md, "The rules the owner agreed").
 *
 * Coach shows the rules as a `notice` whose lines are its words, and, beside them, `rules`: one entry per tool the draft
 * will cover, with what happens past its limit, `[{tool, over: "ask" | "refuse"}]`. `tool` is planque's name for it
 * before KIFF's suffix (`send_reply`, not `send_reply_k3f9`), since the rules are agreed before the tools are declared;
 * the check maps it through the grant's requested tools. The `confirm` that agrees to them names the notice
 * (`agrees: "<notice id>"`), and the owner agrees by tapping its option whose value is `agree`.
 *
 * At Approve, a draft's Cards are checked against the newest rules the owner agreed: each Card covering a tool has
 * `on_exceed: "owner"` where its rule says ask and `"refuse"` where it says refuse, and a write with no rule isn't
 * signed. A rules notice newer than that agreement (or one never agreed) blocks the draft until the owner agrees to it.
 * On a tool whose rule has figures, a Card carries those alone: any other figure, in any window, isn't signed
 * (`rulesUnnamedFigures`).
 *
 * A rule may also carry the figures the owner read, `limits: [{quantity, window, limit}]`: each call's (`window: "call"`)
 * and the day's total (`"calendar_day"`), in the Card's own units (minor units of the connection's currency, as
 * `per_action_max.max` and `aggregates[].limit` are). Each is on a Card covering the tool with exactly that figure, and
 * no Card covering it has another figure for the same quantity and window, stricter or looser. A figure with `per` is a
 * total for each item ("one invoice per order, ever": `count`, `lifetime`, `per: order_id`), in any of an aggregate's
 * windows, matched on its quantity, window and per alike. A tool's per totals are held to its rule's when the rule names
 * one, and to the letter, on a rule that names none too.
 *
 * A figure may say what happens past it (`over`), when it isn't the tool's: "ask past €5 a refund, refuse past €50 a
 * day" is one tool, `over: refuse`, whose call figure says `over: ask`. A Card's `on_exceed` is then the `over` of the
 * agreed figures it carries (the tool's for one that carries none), so two figures with different answers are never on
 * one Card: one Card has one `on_exceed`.
 */
import { caseless, type MoneyMark, moneyAround, moneyMark } from "./currency.js";
import type { ApprovalGrant } from "./approval.js";
import { HIDDEN } from "./brand.js";
import { CARD_WINDOWS, defaultMeasure, KIFF_GUARD, ON_EXCEED, ON_EXCEED_OWNER, QUANTITY } from "./card-grammar.js";
import { type Way, WAYS } from "./buy-route.js";
import { showsWords } from "./plain.js";
import { ownerWords } from "./improve.js";

export interface AgreedLimit { quantity: string; window: string; limit: number; over?: "ask" | "refuse"; per?: string }
export interface AgreedRule {
  tool: string;
  over: "ask" | "refuse";
  limits?: AgreedLimit[];
  deliver_to?: CardAddress;
  /**
   * How the owner pays, on a checkout pay's rule only (KIFF's Card `purchase.ways`, buy-route.ts): the ways they picked,
   * in their order, each once. A pay whose agreed rule names none is never drafted (tries 4 and 5, 15 Dec: Coach asked a
   * pay's mode and cap, never how the owner pays).
   */
  ways?: Way[];
  /**
   * The rule's row as the notice wrote it (kiff/agents' show `line`), which the owner read: where Coach quotes, in quotation
   * marks, the owner's own words that need the tool (toolUnjustified).
   */
  line?: string;
}

/** A notice's ways as given, read whole or not at all: known ways, each once, in order; undefined for anything else. */
function waysGiven(v: unknown): Way[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: Way[] = [];
  for (const w of v) {
    if (typeof w !== "string" || !(WAYS as readonly string[]).includes(w) || out.includes(w as Way)) return undefined;
    out.push(w as Way);
  }
  return out;
}

/**
 * The one address a checkout pay's purchases are delivered to, as the owner gave it (KIFF's Card `purchase.deliver_to`):
 * KIFF refuses a checkout whose shipping isn't it. On a pay's rule as the owner agreed it, and on its drafted purchase rule
 * exactly, field for field.
 */
export interface CardAddress { name?: string; line1: string; line2?: string; postal_code: string; city: string; region?: string; country: string }

/** An address as a notice writes it, its own fields only, never translated: name, lines, postcode and city, region, country. */
export function addressWords(a: CardAddress): string {
  return [a.name, a.line1, a.line2, `${a.postal_code} ${a.city}`.trim(), a.region, a.country].filter((v) => typeof v === "string" && v.trim()).join(", ");
}

/** The most an address field is, in characters, as kiff/agents' show takes it. */
const ADDRESS_FIELD_MAX = 200;
const ADDRESS_REQUIRED = ["line1", "postal_code", "city", "country"] as const;
const ADDRESS_OPTIONAL = ["name", "line2", "region"] as const;

/**
 * An address read whole or not at all: line1, postal_code, city and a two-letter country code, and name, line2 and region
 * when given, each one line of 1 to ADDRESS_FIELD_MAX characters, and no other field.
 */
export function addressOf(v: unknown): CardAddress | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const a = v as Record<string, unknown>;
  // One plain line: no control or invisible character (a bidi override, a zero-width space, a line separator), which
  // could make the address the owner reads differ from the one a shop is held to.
  const ok = (x: unknown) => typeof x === "string" && x.trim() !== "" && [...x].length <= ADDRESS_FIELD_MAX && !HIDDEN.test(x);
  if (Object.keys(a).some((k) => !(ADDRESS_REQUIRED as readonly string[]).includes(k) && !(ADDRESS_OPTIONAL as readonly string[]).includes(k))) return undefined;
  if (!ADDRESS_REQUIRED.every((k) => ok(a[k])) || !/^[A-Z]{2}$/.test(a.country as string)) return undefined;
  if (ADDRESS_OPTIONAL.some((k) => a[k] !== undefined && !ok(a[k]))) return undefined;
  const out: CardAddress = { line1: a.line1 as string, postal_code: a.postal_code as string, city: a.city as string, country: a.country as string };
  for (const k of ADDRESS_OPTIONAL) if (typeof a[k] === "string") out[k] = a[k] as string;
  return out;
}

/** The same address, field for field (each trimmed): one missing on both sides is the same. */
export function sameAddress(a: CardAddress | undefined, b: CardAddress | undefined): boolean {
  if (!a || !b) return !a && !b;
  return [...ADDRESS_REQUIRED, ...ADDRESS_OPTIONAL].every((k) => (a[k] ?? "").trim() === (b[k] ?? "").trim());
}

/** An address's fields as a notice writes them, the longest first, so a postcode inside a line is cut with its line. */
function addressFields(a: CardAddress | undefined): Array<{ field: string; value: string }> {
  if (!a) return [];
  return (["line1", "line2", "name", "region", "city", "postal_code"] as const).flatMap((k) => (a[k]?.trim() ? [{ field: k, value: a[k]!.trim() }] : []));
}

/**
 * A field as its own words in a notice, whatever their case and however its spaces are written: no letter, digit or
 * currency sign touches it, and no currency word stands beside it ("Lyonnes" doesn't write Lyon, nor "€2000" a postcode).
 */
function addressPattern(value: string): RegExp {
  const words = value.split(/\s+/).map(caseless).join("[\\s\\u00a0\\u202f]+");
  const money = moneyMark();
  return new RegExp(`(?<![\\p{L}\\p{N}\\p{Sc}])(?<!${money}[\\s\\u00a0\\u202f]?)${words}(?![\\p{L}\\p{N}\\p{Sc}])(?![\\s\\u00a0\\u202f]?${money})`, "gu");
}

/**
 * The first of the pay's lines that writes each field of its address as given, or the field missing from the line that
 * comes closest (line1 when none writes any).
 */
function addressLineOf(a: CardAddress, lines: readonly string[]): { at: number } | { missing: { field: string; value: string } } {
  const fields = addressFields(a);
  let most = 0;
  let missing = fields[0]!;
  for (const [at, line] of lines.entries()) {
    const unwritten = fields.filter((f) => !new RegExp(addressPattern(f.value).source, "u").test(line));
    if (!unwritten.length) return { at };
    if (fields.length - unwritten.length > most) { most = fields.length - unwritten.length; missing = unwritten[0]!; }
  }
  return { missing };
}

/** Where a line writes a field as its own words: [start, end) of each place. */
function addressAt(value: string, line: string): Array<[number, number]> {
  return [...line.matchAll(addressPattern(value))].map((m) => [m.index, m.index + m[0].length] as [number, number]);
}

/**
 * The line that writes an address with its words taken out, so their numbers are never read as figures: each field
 * once, where it's written as its own words nearest the address's first line, never a figure elsewhere on the line that
 * only equals a postcode or a city.
 */
function cutAddress(a: CardAddress | undefined, line: string): string {
  if (!a) return line;
  const anchor = addressAt(a.line1.trim(), line)[0]?.[0];
  const spans: Array<[number, number]> = [];
  for (const f of addressFields(a)) {
    const free = addressAt(f.value, line).filter(([s, e]) => !spans.some(([x, y]) => s < y && x < e));
    const best = anchor === undefined ? free[0] : free.sort((p, q) => Math.abs(p[0] - anchor) - Math.abs(q[0] - anchor))[0];
    if (best) spans.push(best);
  }
  return spans.sort((p, q) => q[0] - p[0]).reduce((t, [s, e]) => t.slice(0, s) + " " + t.slice(e), line);
}

/** What the conversation says of the rules: none shown, agreed (the newest agreement's), or shown and not agreed. */
export type RulesAgreement =
  | { state: "none" }
  | { state: "agreed"; notice: string; body?: Record<string, unknown>; rules: AgreedRule[]; text: string; lines?: NoticeLine[]; connection: ConnectionLine[]; payLineOff?: PayLineOff; figureLineOff?: FigureLineOff; kiffsCountSaid?: string[];
      /** What the owner themselves wrote in the conversation before the agreed notice was shown (ownerWords), oldest first. */
      ownerWrote?: string[];

      /** The account language its gate lines were written in, where the notice has no `lang` of its own (agreed-text.ts gateLang). */
      account?: string }
  | { state: "unagreed"; notice: string };

/**
 * A line of an agreed rules notice that says the connection keeps it (kiff/agents' show, `kept: connection`): its words, and
 * the tools it says the connection holds it for, by planque's name. Approve holds it to the grant's pins (unpinnedConnection).
 */
export interface ConnectionLine { text: string; tools: string[] }

/** A line of a rules notice: its words, and the tools of the notice's rules it's about, by planque's name (none: the notice's). */
export type NoticeLine = ConnectionLine;

/** A notice's words as an agreement holds them: its text, and each of its lines with the tools it names. */
export interface NoticeWords { text: string; lines?: readonly NoticeLine[] }

/** Each of the notice's lines with its words and its tools, by planque's name. */
function noticeLinesOf(c: Record<string, unknown>): NoticeLine[] {
  if (!Array.isArray(c.lines)) return [];
  return (c.lines as unknown[]).map((l) => {
    const line = (l ?? {}) as Record<string, unknown>;
    const tools = Array.isArray(line.tools) ? line.tools.filter((t): t is string => typeof t === "string" && t.trim() !== "") : [];
    return { text: typeof line.text === "string" ? line.text : "", tools };
  });
}

/** The notice's connection lines: those with kept "connection" and their tools, each by planque's name. */
function connectionLinesOf(c: Record<string, unknown>): ConnectionLine[] {
  if (!Array.isArray(c.lines)) return [];
  const out: ConnectionLine[] = [];
  for (const l of c.lines as unknown[]) {
    const line = (l ?? {}) as Record<string, unknown>;
    if (line.kept !== "connection") continue;
    const tools = Array.isArray(line.tools) ? line.tools.filter((t): t is string => typeof t === "string" && t.trim() !== "") : [];
    out.push({ text: typeof line.text === "string" ? line.text : "", tools });
  }
  return out;
}

/**
 * A line of an agreed rules notice that promises a checkout pay's limit nothing will hold: kept in its instructions or by
 * the connection (`kept`), or a figure the pay's rules don't carry (`figure`), so the Card's purchase rule won't either.
 */
export interface PayLineOff { text: string; tool: string; kept?: "instructions" | "connection"; figure?: number; address?: { field: string; value: string } }

/**
 * A clock time as a rules notice writes when a taf runs: hours 0-23, then a colon (or the full-width one), minutes and
 * seconds if given, or an "h" and minutes ("7h30", as French writes it: no currency writes an h); not inside a longer
 * number (punctuation after it, "at 07:00: …", is no digit). A shape, never words, so it reads alike in every language.
 * A dotted time ("7.30") is money's own shape, so it stays a figure: Coach writes every time of day as HH:MM, 24-hour,
 * in every language (draft-the-card@121, pinned in coach-skills.test.ts).
 */
const CLOCK_TIME = /(?<!\d|\d[.,:：])(?:[01]?\d|2[0-3])(?:[:：][0-5]\d(?:[:：][0-5]\d)?|h[0-5]\d)(?!\d|[.,:：]\d)/g;

/** Each number the text writes, with every value its separators allow (as numbersIn reads them), and whether it's money. */
function numbersWritten(written: string): Array<{ values: number[]; money: MoneyMark; written: string }> {
  // A clock time ("at 07:00", "8:30", "19：00") says when, never a figure: blanked, at its own length so every other
  // number keeps its place for moneyAround (19 Dec: a rules notice saying "weekdays at 07:00" was refused for "07").
  const text = written.replace(CLOCK_TIME, (t) => " ".repeat(t.length));
  const out: Array<{ values: number[]; money: MoneyMark; written: string }> = [];
  for (const m of text.matchAll(/\d(?:[\d\s.,\u00a0\u202f']*\d)?/g)) {
    const raw = m[0].replace(/[\s\u00a0\u202f']/g, "");
    const values = new Set<number>();
    const add = (v: string) => { const n = Number(v); if (Number.isFinite(n)) values.add(n); };
    const last = Math.max(raw.lastIndexOf(","), raw.lastIndexOf("."));
    if (last >= 0) add(raw.slice(0, last).replace(/[.,]/g, "") + "." + raw.slice(last + 1));
    add(raw.replace(/[.,]/g, ""));
    const end = m.index + m[0].trimEnd().length;
    out.push({ values: [...values], money: moneyAround(text.slice(0, m.index), text.slice(end)), written: m[0].trim() });
  }
  return out;
}

/**
 * The first line of a notice whose rules have a checkout pay that says the pay's limit is kept anywhere but its Card, or
 * says a figure its rules don't carry. A pay's limits are its grant's purchase rule, drafted from the rules' data
 * (payRulesOff), so a figure only the words give is held by nothing (30 Nov, a test purchase: "At most 3 purchases a day
 * (in its instructions)", with no count in the pay's rules). A line names the pay by its tools; a line naming no tool
 * is held to every rule's figures, and a notice with no lines is read as one such line. KIFF's own count, and a line
 * KIFF keeps, say KIFF's figure, not the owner's.
 *
 * A pay with a delivery address (`deliver_to`) has it written in the notice as the owner gave it (its first line, postcode
 * and city, and its name, second line and region when given), else the notice is off naming the field; its words are cut
 * from each line before any figure is read, so a street's number never holds a figure no rule carries.
 */
function payLineOffOf(c: Record<string, unknown>, rules: readonly AgreedRule[], served?: string): PayLineOff | undefined {
  const pay = rules.find((r) => isCheckoutPay({ tool: r.tool }));
  if (!pay) return undefined;
  // An amount's figure is held by an amount's limit (or its hundredth), a count's by a count's, never one by the other.
  const units = (list: readonly AgreedRule[]) => {
    const limits = list.flatMap((r) => r.limits ?? []);
    const amount = (l: AgreedLimit) => l.quantity.startsWith("sum(");
    return { money: new Set(limits.filter(amount).flatMap((l) => [l.limit, l.limit / 100])), plain: new Set(limits.filter((l) => !amount(l)).map((l) => l.limit)) };
  };
  const own = units([pay]);
  const any = units(rules);
  any.plain.add(KIFF_COUNT_A_DAY);
  const lines: Array<Record<string, unknown>> = (Array.isArray(c.lines) ? c.lines : [{ text: typeof c.text === "string" ? c.text : "", kept: "card" }]).map((l) => (l ?? {}) as Record<string, unknown>);
  const toolsOf = (line: Record<string, unknown>) => (Array.isArray(line.tools) ? line.tools.filter((t): t is string => typeof t === "string" && t.trim() !== "") : []);
  const said = lines.map((l) => (typeof l.text === "string" ? l.text : ""));
  const texts = [...said];
  // The address is written on one of the pay's lines (one naming it, or naming no tool), and cut from that line alone.
  if (pay.deliver_to) {
    const payLines = lines.flatMap((l, i) => { const tools = toolsOf(l); return !tools.length || tools.some((t) => isCheckoutPay({ tool: t })) ? [i] : []; });
    const found = addressLineOf(pay.deliver_to, payLines.map((i) => said[i]!));
    // Not in Coach's lines, but written whole by tafs cloud on the text the person is served (withGateWords): said.
    if ("missing" in found && !(served ?? "").includes(addressWords(pay.deliver_to))) return { text: said.join("\n"), tool: pay.tool, address: found.missing };
    if (!("missing" in found)) {
      const at = payLines[found.at]!;
      texts[at] = cutAddress(pay.deliver_to, said[at]!);
    } else {
      // Said by tafs cloud's text: whatever part of it Coach's pay lines wrote is cut too, so a street's number is never a
      // figure no rule carries.
      for (const at of payLines) texts[at] = cutAddress(pay.deliver_to, said[at]!);
    }
  }
  for (const [i, line] of lines.entries()) {
    const tools = toolsOf(line);
    const named = tools.find((t) => isCheckoutPay({ tool: t }));
    if (tools.length && !named) continue;
    const tool = named ?? pay.tool;
    const written = numbersWritten(texts[i]!);
    if (line.kept === "instructions" || line.kept === "connection") {
      if (named || written.length) return { text: said[i]!, tool, kept: line.kept };
      continue;
    }
    if (line.kept === "kiff") continue;
    const held = named ? own : any;
    // A figure that may be money ("3 eur") is held only when a rule carries it read either way: as money and as a count.
    const holds = (f: { values: number[] }, set: Set<number>) => f.values.some((v) => set.has(v));
    const figure = written.find((f) => f.money === "money" ? !holds(f, held.money) : f.money === "plain" ? !holds(f, held.plain)
      : !(holds(f, held.money) && holds(f, held.plain)));
    if (figure) return { text: said[i]!, tool, figure: figure.values[figure.values.length - 1]! };
  }
  return undefined;
}

/** The numbers a window is said with ("24 hours", "1 day", "60 minutes", "7 days"), in any language and unit word. */
// A calendar day resets at midnight, so it's never "24 hours": a 24 beside its figure is a figure. Its 1 is the window, as
// "1日" and "1 günde" write a day.
const WINDOW_NUMBERS: Record<string, readonly number[]> = { calendar_day: [1], rolling_1h: [1, 60], rolling_24h: [1, 24], rolling_7d: [7] };

/** A line of a notice that states a figure no rule it names carries (figureLineOffOf). */
/** `tool` is the tool the line names; a line naming none is held to every rule, and names none here. */
export interface FigureLineOff { text: string; tool?: string; figure: string }

/**
 * The first line kept on the Card whose words state a figure the rules it names don't carry, for every rule (work#1319
 * §4 (b)): the owner agrees to the words, and the Cards are built from the fields, so the two must say the same. A line
 * naming tools is held to those tools' figures; a line naming none, and a notice with no lines, to every rule's. KIFF's
 * own count is KIFF's figure; a line KIFF keeps, or one kept in the instructions or by the connection, holds no Card
 * figure, so it's not read here (a pay's own lines are payLineOffOf's). A figure written as money is held by an
 * amount's limit or its hundredth, a count by a count's, never one by the other; a figure that may be either is held only
 * where a rule carries it both ways. A window's number is the window in a line stating its rule's figure; a digit inside
 * a name is never a figure. A notice with a pay delivering to an address is payLineOffOf's alone, as it cuts the address.
 * `extra.counts` are counts a draft's own Cards hold beside the rules (its item Cards'), read as KIFF's count is, on a
 * line naming no tool or one of `extra.tools` (theirs).
 */
export function figureLineOffOf(c: Record<string, unknown>, rules: readonly AgreedRule[], extra: { counts?: readonly number[]; tools?: readonly string[] } = {}): FigureLineOff | undefined {
  if (rules.some((r) => isCheckoutPay({ tool: r.tool }) && r.deliver_to)) return undefined;
  const units = (list: readonly AgreedRule[]) => {
    const limits = list.flatMap((r) => r.limits ?? []);
    const amount = (l: AgreedLimit) => l.quantity.startsWith("sum(");
    const plain = new Set(limits.filter((l) => !amount(l)).map((l) => l.limit));
    plain.add(KIFF_COUNT_A_DAY);
    return { money: new Set(limits.filter(amount).flatMap((l) => [l.limit, l.limit / 100])), plain };
  };
  const lines: Array<Record<string, unknown>> = (Array.isArray(c.lines) ? c.lines : [{ text: typeof c.text === "string" ? c.text : "", kept: "card" }]).map((l) => (l ?? {}) as Record<string, unknown>);
  for (const line of lines) {
    if (line.kept !== undefined && line.kept !== "card") continue;
    const text = typeof line.text === "string" ? line.text : "";
    const tools = (Array.isArray(line.tools) ? line.tools.filter((t): t is string => typeof t === "string" && t.trim() !== "") : []).map(fold);
    if (tools.some((t) => isCheckoutPay({ tool: t }))) continue;
    const named = tools.length ? rules.filter((r) => tools.includes(fold(r.tool))) : rules;
    const held = units(named);
    // Counts a Card of tafs cloud's own holds in this draft (its item Cards' daily counts, approval.ts): figures the
    // notice may say as tafs cloud's, never the owner's, held only where the draft carries those Cards, and only on a
    // line about them: one naming no tool (a notice's words read whole), or one naming one of their tools. A line naming
    // another tool is held to that tool's rules alone, so "at most 500 replies a day" is still refused.
    if (!tools.length || tools.some((t) => (extra.tools ?? []).map(fold).includes(t))) for (const n of extra.counts ?? []) held.plain.add(n);
    const holds = (f: { values: number[] }, set: Set<number>) => f.values.some((v) => set.has(v));
    // A digit inside a name with an underscore (a tool's, a window's: refund_charge_x7, rolling_1h) is part of the name,
    // never a figure. A currency code against its figure ("EUR30") is no such name: it's read, as "€30" is.
    // A gate line's tool label ("Create refund gr2f: …", the rule's tool in words as toolNamed writes it, with its colon) is
    // that name too: the digits of a connection's suffix are never a figure (cut 1's bench, tasks 08 and 19, where this
    // check refused the very lines rules_gates_unsaid asked for). Only as a sentence's own lead (at the start, or after a line,
    // a sentence or a colon ends), only exactly as toolNamed writes it, and only for this notice's own rules: the same words
    // anywhere else are read, so a grant named like a limit never slips a figure in.
    const unlabelled = rules.map((r) => toolNamed(r.tool)).reduce((t, label) =>
      t.replace(new RegExp(`(^|[\\n.!?:]\\s*)${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:`, "g"), "$1 "), text);
    const written = numbersWritten(unlabelled.replace(/[\p{L}\p{N}]*_[\p{L}\p{N}_]*/gu, " "));
    // A window's own number ("in 24 hours", "7 days", in any language) is the window only in a line that also states a
    // figure its rule carries for that window: a bare number that equals one is a figure like any other ("24 a day"
    // against a count of 20). No word list decides it.
    const amountOf = (l: AgreedLimit) => l.quantity.startsWith("sum(");
    const stated = (l: AgreedLimit) => written.filter((f) => amountOf(l)
      ? f.money !== "plain" && f.values.some((v) => v === l.limit || v === l.limit / 100)
      : f.money !== "money" && f.values.includes(l.limit)).length;
    // Each window's number is the window as many times as the line states a figure a limit in that window carries: a
    // further one is a figure ("3 in 24 hours, and 24 more on weekends"), while two limits each "in 24 hours", or one
    // said twice, hold both.
    // One budget per window, shared by its numbers: "in 24 hours" spends it, so "or 1 on weekends" after it is a figure.
    const windows = new Map<string, number>();
    for (const l of named.flatMap((r) => r.limits ?? [])) {
      const n = stated(l), w = fold(l.window);
      if (n && WINDOW_NUMBERS[w]) windows.set(w, (windows.get(w) ?? 0) + n);
    }
    const isWindow = (f: { values: number[] }) => {
      const w = [...windows.keys()].find((k) => windows.get(k)! > 0 && WINDOW_NUMBERS[k]!.some((x) => f.values.includes(x)));
      if (w === undefined) return false;
      windows.set(w, windows.get(w)! - 1);
      return true;
    };
    // An amount is held by an amount's limit, a count by a count's, never one by the other (payLineOffOf's rule): a figure
    // that may be either is held only where a rule carries it both ways, so Coach writes an amount with its currency.
    const figure = written.find((f) => f.money === "money" ? !holds(f, held.money)
      : f.money === "plain" ? !holds(f, held.plain) && !isWindow(f) : !(holds(f, held.money) && holds(f, held.plain)) && !isWindow(f));
    if (figure) return { text, ...(tools.length ? { tool: named[0]?.tool ?? tools[0]! } : {}), figure: figure.written };
  }
  return undefined;
}

/**
 * A notice's lines as one key: each line's words, where it says it's kept, its tools (as a set) and what, in order. A notice
 * shown again with other lines says other things are kept elsewhere, so it is another notice to agree to (rulesAgreement).
 */
function linesKeyOf(c: Record<string, unknown>): string {
  if (!Array.isArray(c.lines)) return "";
  return JSON.stringify((c.lines as unknown[]).map((l) => {
    const line = (l ?? {}) as Record<string, unknown>;
    const tools = Array.isArray(line.tools) ? line.tools.filter((t): t is string => typeof t === "string").map(fold).sort() : [];
    return [line.text ?? "", line.kept ?? "", tools, line.what ?? ""];
  }));
}

/** At most this many rules on a notice, as kiff/agents' component schema takes them: past it, the notice carries none. */
export const RULES_MAX = 64;
/** At most this many figures on a rule, as kiff/agents' schema takes them: one for each quantity and window. */
export const LIMITS_MAX = 4;
/** A total for each item's `per`, as a Card's aggregate writes it: the argument each item is counted by. */
const PER = /^[A-Za-z0-9_.]{1,64}$/;
/** The windows a total for each item may be over: any of a Card's, as KIFF's grammar names them. */
const PER_WINDOWS: ReadonlySet<string> = CARD_WINDOWS;
/** The value of the confirm's option by which the owner agrees. */
export const AGREE = "agree";

/** A conversation's event, as kiff/agents records it: a component shown, or a card's answer. */
interface Event { kind?: string; run?: string; body?: unknown }

const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");

/**
 * A notice's rules, when it carries a list tafs cloud can read whole; undefined for any other component. An empty list
 * is the rules of a taf with no tools: nothing is limited, and the owner's Agree names the words they read (a door's
 * automatic replies, its caps), never nothing. It agrees to no tool, so a Card that covers a write after it is still
 * refused as one the owner never agreed (`missing`). A notice with no `rules` at all isn't a rules notice.
 */
export function rulesOf(c: Record<string, unknown>): AgreedRule[] | undefined {
  if (c.type !== "notice" || !Array.isArray(c.rules) || c.rules.length > RULES_MAX) return undefined;
  const out: AgreedRule[] = [];
  for (const r of c.rules as unknown[]) {
    const { tool, over } = (r ?? {}) as { tool?: unknown; over?: unknown };
    if (typeof tool !== "string" || !tool.trim() || tool.length > 128 || (over !== "ask" && over !== "refuse")) return undefined;
    // A delivery address goes on a checkout pay's rule only, read whole: anything else and the notice carries no rules.
    const to = (r as { deliver_to?: unknown }).deliver_to;
    const deliverTo = to === undefined ? undefined : addressOf(to);
    if (to !== undefined && (!deliverTo || !isCheckoutPay({ tool }))) return undefined;
    // The ways go on a checkout pay's rule only, read whole: anything else and the notice carries no rules.
    const rawWays = (r as { ways?: unknown }).ways;
    const ways = rawWays === undefined ? undefined : waysGiven(rawWays);
    if (rawWays !== undefined && (!ways || !isCheckoutPay({ tool }))) return undefined;
    const rawLine = (r as { line?: unknown }).line;
    const line = typeof rawLine === "string" && rawLine.trim() ? rawLine.trim() : undefined;
    const at = { ...(deliverTo ? { deliver_to: deliverTo } : {}), ...(ways ? { ways } : {}), ...(line ? { line } : {}) };
    const given = (r as { limits?: unknown }).limits;
    if (given === undefined) {
      out.push({ tool: tool.trim(), over, ...at });
      continue;
    }
    const limits = limitsOf(given);
    if (!limits) return undefined;
    // KIFF's own count is never the owner's: a notice may show it ("KIFF adds it"), but it isn't a figure they agreed,
    // so it is neither held to the notice's words nor required on a Card.
    const owners = limits.filter((l) => !kiffsCountAgreed(l));
    if (owners.length) {
      out.push({ tool: tool.trim(), over, limits: owners, ...at });
      continue;
    }
    const rule: AgreedRule = { tool: tool.trim(), over, ...at };
    kiffsCountOnly.add(rule);
    out.push(rule);
  }
  return out;
}

/**
 * Rules whose only figures were KIFF's own count, dropped as KIFF's (kiffsCountAgreed, readsCountDropped): their `over`
 * says what happens past KIFF's count, never on each call, so asksEachTime never reads one as "asks you each time"
 * (a Setup Eval, 19 Dec, run 22: a lookup agreed as "KIFF's 10,000, then ask" was pushed to ask on every call, and its
 * Card drafted to, an ask the owner never agreed). Marked as read, never stored or sent: a notice read again is marked again.
 */
const kiffsCountOnly = new WeakSet<AgreedRule>();

/**
 * Whether an agreed figure is KIFF's own count (KIFF_COUNT_A_DAY a calendar day, for no item), which Coach's rules may
 * list beside the owner's figures as the notice shows it. Read as the owner's, it made Setup agree to it, then require
 * it on the refund's Card, and the checks pulled against each other until Coach changed the owner's rule (Eval
 * 45062249364, Setup run 1); on reads it cost an extra agree and a refused approval. A figure that itself says
 * `over: "refuse"` is the owner's, whatever its number: KIFF's count holds for the owner and never refuses, so an
 * owner's "refuse past 10,000 calls a day" is kept, held to the notice's words and required on a Card.
 */
function kiffsCountAgreed(l: AgreedLimit): boolean {
  return l.quantity === "count" && l.window === "calendar_day" && l.per === undefined && l.limit === KIFF_COUNT_A_DAY && l.over !== "refuse";
}

/**
 * A rule's figures, read whole or not at all: 1 to 4, each with a quantity as a Card writes it (`count`, `sum(<arg>)`,
 * matched exactly), a window of `call` or `calendar_day` (with a `per`, any of an aggregate's windows), a whole limit
 * from 0 (never) to 2^53−1, and, if it says one, an `over` of ask or refuse, with no quantity, window and per twice. An empty list is no figures read, never figures agreed, so the notice carries no rules.
 * A count for each call is read as what it means: KIFF counts calls over a window, never for one call ("a count per action
 * is always one", so it refuses one as a per-action limit). 0 for each call is every call past its limit, the same as 0 a
 * calendar day, and is read as that, so the Cards hold it (a phone test, 25 Nov: "every refund waits for you" agreed as a count of
 * 0 for each call, which no Card KIFF signs can carry). Any other count for each call limits nothing, and the notice carries no rules.
 */
function limitsOf(given: unknown): AgreedLimit[] | undefined {
  if (!Array.isArray(given) || given.length === 0 || given.length > LIMITS_MAX) return undefined;
  const out: AgreedLimit[] = [];
  for (const l of given as unknown[]) {
    const { quantity, window: given, limit, over, per } = (l ?? {}) as { quantity?: unknown; window?: unknown; limit?: unknown; over?: unknown; per?: unknown };
    if (typeof quantity !== "string" || !QUANTITY.test(quantity)) return undefined;
    if (per !== undefined && (typeof per !== "string" || !PER.test(per))) return undefined;
    if (typeof given !== "string" || (per === undefined ? given !== "call" && given !== "calendar_day" : !PER_WINDOWS.has(given))) return undefined;
    let window: string = given;
    if (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 0) return undefined;
    if (over !== undefined && over !== "ask" && over !== "refuse") return undefined;
    if (quantity === "count" && window === "call") {
      if (limit !== 0) return undefined;
      window = "calendar_day";
    }
    if (out.some((x) => x.quantity === quantity && x.window === window && x.per === per)) return undefined;
    out.push({ quantity, window, limit, ...(over === undefined ? {} : { over }), ...(per === undefined ? {} : { per }) });
  }
  return out;
}

/**
 * Whether a number as written is KIFF's own count: 10000 in any grouping ("10,000", "10 000", "10.000"), never money, and
 * never a decimal: a separator before its last one or two digits ("100.00") ends an amount, not a thousands group (bench 20,
 * 20 Dec: "refused past 100.00 each" was refused as KIFF's count).
 */
function writesKiffsCount(f: { values: number[]; money: MoneyMark; written: string }): boolean {
  return f.money !== "money" && f.values.includes(KIFF_COUNT_A_DAY) && !/[.,]\d{1,2}$/.test(f.written.replace(/[\s\u00a0\u202f']/g, ""));
}

/** A notice's words, its text and each of its lines', that write KIFF's own count as a figure (guardCountWritten). */
function saidOf(c: Record<string, unknown>): string[] {
  const lines = Array.isArray(c.lines) ? (c.lines as unknown[]).map((l) => (l as { text?: unknown } | null)?.text) : [];
  return [c.text, ...lines].filter((t): t is string => typeof t === "string" && numbersWritten(t).some(writesKiffsCount));
}

/**
 * The first of a notice's words that writes KIFF's own count (KIFF_COUNT_A_DAY) as a figure, when no rule the owner agreed
 * (reads' counts dropped: readsCountDropped) has it as their own limit; undefined when none does. KIFF's count is a guard,
 * never a count the owner set: the 14 Dec ruling (a guard is never drawn as a count), and the desk account's replay
 * (15 Dec, draft-the-card@83: "KIFF adds a count of 10,000 a day" on three rules). A line says "KIFF adds it", no figure.
 */
export function guardCountWritten(said: readonly string[], rules: readonly AgreedRule[]): string | undefined {
  const owners = rules.some((r) => (r.limits ?? []).some((l) => !l.quantity.startsWith("sum(") && l.limit === KIFF_COUNT_A_DAY));
  if (owners) return undefined;
  return said.find((t) => numbersWritten(t).some(writesKiffsCount));
}

/**
 * The ways question of a questions card, by its id: the one question whose options are the four ways (buy-route.ts WAYS),
 * each once and nothing else, by their values. A card's words never make it one: its options are data the app sends back.
 */
export function waysQuestionOf(c: Record<string, unknown>): string | undefined {
  if (c.type !== "questions" || !Array.isArray(c.questions)) return undefined;
  for (const q of c.questions as unknown[]) {
    const { id, options } = (q ?? {}) as { id?: unknown; options?: unknown };
    if (typeof id !== "string" || !id || !Array.isArray(options)) continue;
    const values = (options as unknown[]).map((o) => (o as { value?: unknown } | null)?.value);
    if (values.length === WAYS.length && WAYS.every((w) => values.filter((v) => v === w).length === 1)) return id;
  }
  return undefined;
}

/**
 * The rules this conversation agreed, read from its events in order. Only the person's own tap counts: an `answered`
 * event for a confirm with `agrees`, answered `agree`, with no `answered_by` (tafs cloud's own answers carry it), not
 * words written while the card waited, and not a card that stopped waiting unanswered. `agrees` must name a rules notice
 * shown in this conversation before the answer; anything else agrees to nothing. The newest agreement counts, and a
 * rules notice shown after the one it agreed (another id, or the same id with other rules or other lines) leaves it unagreed.
 */
/**
 * `approveAgrees`: the Card's lines are on for the account (TAFS_CARD_LINES), so the person agrees once, with the approval's
 * own tap on the lines they read (one approval per job, no separate Agree): the conversation's newest rules notice is the
 * one agreed, read from the notice as shown, with nothing agreed after it to replace it.
 */
/**
 * `agreed`: the notice as the owner was served it (agreed-text.ts agreedNotice), so the text recorded as agreed is the text
 * they read, gate lines included, never Coach's raw event alone. Without it, Coach's text as stored.
 */
export function rulesAgreement(events: readonly Event[], opts: { approveAgrees?: boolean; agreed?: (body: Record<string, unknown>) => Record<string, unknown>; account?: string } = {}): RulesAgreement {
  const notices = new Map<string, { body: Record<string, unknown>; rules: AgreedRule[]; at: number; text: string; words: NoticeLine[]; connection: ConnectionLine[]; lines: string; payLineOff?: PayLineOff; figureLineOff?: FigureLineOff; said: string[] }>();
  const confirms: Array<{ run: string; id: string; agrees?: string }> = [];
  let agreed: { notice: string; body: Record<string, unknown>; rules: AgreedRule[]; shownAt: number; text: string; words: NoticeLine[]; connection: ConnectionLine[]; lines: string; payLineOff?: PayLineOff; figureLineOff?: FigureLineOff; said: string[] } | undefined;
  let newest: { id: string; rules: AgreedRule[]; at: number; lines: string } | undefined;
  events.forEach((e, at) => {
    const body = (e.body ?? {}) as Record<string, unknown>;
    if (e.kind === "component") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) return;
      const rules = rulesOf(body);
      if (rules) {
        const lines = linesKeyOf(body);
        // The text the person is served (agreed-text.ts), read once: what they agree to, and where tafs cloud wrote an address.
        const shownText = (() => { const shown = opts.agreed ? opts.agreed(body) : body; return typeof shown.text === "string" ? shown.text : ""; })();
        notices.set(id, { body, rules, at, text: shownText, words: noticeLinesOf(body), connection: connectionLinesOf(body), lines, payLineOff: payLineOffOf(body, rules, opts.agreed ? shownText : undefined), figureLineOff: figureLineOffOf(body, rules), said: saidOf(body) });
        newest = { id, rules, at, lines };
      } else if (body.type === "notice") notices.delete(id);
      if (body.type === "confirm") confirms.push({ run: e.run ?? "", id, ...(typeof body.agrees === "string" && body.agrees ? { agrees: body.agrees } : {}) });
      return;
    }
    if (e.kind === "answered" && body.type === "questions" && typeof body.id === "string") {
      // A questions card's answer agrees to nothing.
      return;
    }
    if (e.kind !== "answered" || body.type !== "confirm") return;
    if (body.answer !== AGREE || body.unanswered === true || (typeof body.wrote === "string" && showsWords(body.wrote)) || body.answered_by) return;
    // The run's latest confirm by that id, as the thread places an answer.
    const card = confirms.findLast((c) => c.run === (e.run ?? "") && c.id === body.id);
    const notice = card?.agrees ? notices.get(card.agrees) : undefined;
    if (card?.agrees && notice) agreed = { notice: card.agrees, body: notice.body, rules: notice.rules, shownAt: notice.at, text: notice.text, words: notice.words, connection: notice.connection, lines: notice.lines, payLineOff: notice.payLineOff, figureLineOff: notice.figureLineOff, said: notice.said };
  });
  if (!newest) return { state: "none" };
  if (opts.approveAgrees) {
    const n = notices.get(newest.id);
    if (n && (!agreed || agreed.notice !== newest.id || !sameRules(newest.rules, agreed.rules) || newest.lines !== agreed.lines)) {
      agreed = { notice: newest.id, body: n.body, rules: n.rules, shownAt: n.at, text: n.text, words: n.words, connection: n.connection, lines: n.lines, payLineOff: n.payLineOff, figureLineOff: n.figureLineOff, said: n.said };
    }
  }
  if (!agreed) return { state: "unagreed", notice: newest.id };
  const shownAfter = newest.at > agreed.shownAt && !(newest.id === agreed.notice && sameRules(newest.rules, agreed.rules) && newest.lines === agreed.lines);
  return shownAfter ? { state: "unagreed", notice: newest.id } : { state: "agreed", notice: agreed.notice, body: agreed.body, ...(opts.account ? { account: opts.account } : {}), rules: agreed.rules, text: agreed.text, ...(agreed.words.length ? { lines: agreed.words } : {}), connection: agreed.connection, ...(agreed.payLineOff ? { payLineOff: agreed.payLineOff } : {}), ...(agreed.figureLineOff ? { figureLineOff: agreed.figureLineOff } : {}), ...(agreed.said.length ? { kiffsCountSaid: agreed.said } : {}), ...ownerOf(events, agreed.shownAt) };
}

/**
 * What the owner wrote before the notice at `before` (an event's index), as they wrote it: their messages and the words they
 * wrote while a card waited, each without tafs cloud's envelope (ownerWords).
 */
function ownerOf(events: readonly Event[], before: number): { ownerWrote?: string[] } {
  const wrote: string[] = [];
  events.forEach((e, at) => {
    const body = (e.body ?? {}) as { text?: unknown; wrote?: unknown; answered_by?: unknown };
    const text = e.kind === "owner_message" ? body.text : e.kind === "answered" && !body.answered_by ? body.wrote : undefined;
    if (typeof text !== "string" || at >= before) return;
    const own = ownerWords(text.trim());
    if (own && showsWords(own)) wrote.push(own);
  });
  return wrote.length ? { ownerWrote: wrote } : {};
}

function sameRules(a: AgreedRule[], b: AgreedRule[]): boolean {
  return a.length === b.length && a.every((r, i) => fold(r.tool) === fold(b[i]!.tool) && r.over === b[i]!.over && sameLimits(r.limits, b[i]!.limits) && sameAddress(r.deliver_to, b[i]!.deliver_to) && sameWays(r.ways, b[i]!.ways));
}

function sameWays(a: readonly Way[] | undefined, b: readonly Way[] | undefined): boolean {
  const x = a ?? [], y = b ?? [];
  return x.length === y.length && x.every((w, i) => w === y[i]);
}

/** The same figures, in any order: a rule shown again with another figure is other rules. */
function sameLimits(a: AgreedLimit[] | undefined, b: AgreedLimit[] | undefined): boolean {
  const key = (l: AgreedLimit[] | undefined) => (l ?? []).map((x) => `${x.quantity}|${x.window}|${x.limit}|${x.over ?? ""}|${x.per ?? ""}`).sort().join(",");
  return key(a) === key(b);
}

/**
 * Whether the only figures a Card carries for the tool `name` are KIFF's own guard (isKiffsGuard, by its origin, never its
 * number), and KIFF says the tool's calls go ahead on it: no per-call maximum on the tool's grant, at least one total, each
 * KIFF's guard, and KIFF's gate on the grant "none" or "limits" (card_gate.go: not a gated class, or within the Card's count),
 * never one that asks or may ask ("asks", or "asks" for some calls), refuses, is open or unknown, or a grant with no gate.
 * A Card with no figure at all isn't one: its on_exceed is still matched to its rule's.
 */
function kiffsGuardOnly(raw: unknown, name: string): boolean {
  const card = (raw ?? {}) as { grants?: unknown; aggregates?: unknown };
  const grants = (Array.isArray(card.grants) ? card.grants : []) as Array<{ action?: unknown; per_action_max?: unknown; gate?: unknown; gate_else?: unknown }>;
  const mine = grants.filter((g) => fold(g.action) === name);
  if (!mine.length || mine.some((g) => Array.isArray(g.per_action_max) && g.per_action_max.length > 0)) return false;
  if (!mine.every((g) => (fold(g.gate) === "none" || fold(g.gate) === "limits") && fold(g.gate_else) !== "asks")) return false;
  const totals = Array.isArray(card.aggregates) ? card.aggregates : [];
  return totals.length > 0 && totals.every((a) => isKiffsGuard(a));
}

/** `rule`: the agreed rule's own tool, by which the owner's words name it (ruleTitle); `tool`: the tool as the connection titles it. */
export type RulesMismatch =
  | { kind: "on_exceed"; tool: string; rule: string; over: "ask" | "refuse"; onExceed: "owner" | "refuse" }
  | { kind: "mixed"; tool: string; rule: string }
  | { kind: "missing"; tool: string }
  | { kind: "figure"; tool: string; rule: string; quantity: string; window: string; per?: string; agreed: number; drafted?: number };

/**
 * Quotation marks a rule's line may quote the owner in, as each of tafs's languages writes them, opening then closing. A
 * straight apostrophe is never one: it is a letter in many words.
 */
const QUOTES: ReadonlyArray<readonly [string, string]> = [
  ['"', '"'], ["\u201C", "\u201D"], ["\u201E", "\u201C"], ["\u201E", "\u201D"], ["\u00AB", "\u00BB"], ["\u00BB", "\u00AB"],
  ["\u2018", "\u2019"], ["\u201A", "\u2018"], ["\u2039", "\u203A"], ["\u300C", "\u300D"], ["\u300E", "\u300F"], ["\u201D", "\u201D"],
];
/** Scripts written without spaces between words, where a quote is counted in characters. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/** Text as a quote is matched: NFKC, case folded, curly apostrophes straight, spaces collapsed, ends trimmed. */
function quoteKey(t: string): string {
  return t.normalize("NFKC").toLowerCase().replace(/[\u2018\u2019\u02BC]/g, "'").replace(/\s+/g, " ").trim();
}

/** Text as whole words: quoteKey's, with punctuation but the apostrophe as a word break ("customer's" one word), bounded by spaces. */
function wordsKey(t: string): string {
  return ` ${quoteKey(t).replace(/(?:(?!')\p{P})+/gu, " ").replace(/\s+/g, " ").trim()} `;
}

/**
 * The spans a line puts in quotation marks (QUOTES), each as quoteKey writes it, trimmed of edge punctuation. Read in one
 * pass from the start: each opening mark is paired with its nearest closing mark, and the reading goes on after it, so the
 * gap between two quotes ("A" and "B", «A» et «B») is never read as one.
 */
export function quotedSpans(line: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < line.length; ) {
    const closes = QUOTES.filter(([open]) => line.startsWith(open, i))
      .map(([open, close]) => line.indexOf(close, i + open.length)).filter((b) => b >= 0);
    if (!closes.length) {
      i++;
      continue;
    }
    const b = Math.min(...closes);
    const span = quoteKey(line.slice(i + 1, b)).replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, "");
    if (span) out.push(span);
    i = b + 1;
  }
  return out;
}

/**
 * What a quote names something in: two whole words at least, with eight letters or digits between them at least, so a
 * short brief's own words count ("new orders") and two small words never do ("if the", "for the"); in a script written
 * without spaces, four characters. A length, never a list of words.
 */
const QUOTE_WORDS = 2;
const QUOTE_LETTERS = 8;
const QUOTE_UNSPACED = 4;

/**
 * Whether a quoted span is the owner's own, whole: long enough to name something (QUOTE_WORDS whole words with
 * QUOTE_LETTERS letters, or QUOTE_UNSPACED characters unspaced), and found within one message they wrote, word for
 * word, never across two and never inside a word.
 */
function ownersQuote(span: string, wrote: readonly string[]): boolean {
  if (UNSPACED.test(span)) {
    const bare = span.replace(/\s/g, "");
    return [...bare].length >= QUOTE_UNSPACED && wrote.some((w) => quoteKey(w).replace(/\s/g, "").includes(bare));
  }
  const words = wordsKey(span);
  const named = words.trim().split(" ").length >= QUOTE_WORDS && words.replace(/[^\p{L}\p{N}]/gu, "").length >= QUOTE_LETTERS;
  return named && wrote.some((w) => wordsKey(w).includes(words));
}

/**
 * Whether a line justifies a tool: it quotes the owner, and every span it puts in quotation marks is the owner's own
 * (ownersQuote), so the owner never reads words in quotation marks as theirs that they never wrote.
 */
function quotesOwner(line: string, wrote: readonly string[]): boolean {
  const spans = quotedSpans(line);
  return spans.length > 0 && spans.every((q) => ownersQuote(q, wrote));
}

/**
 * The first tool the draft covers that no line of the agreed rules justifies (Coach justifies each tool: bench 06,
 * 20 Dec, granted a list the brief never asked for): at setup, each tool's rule says which of the owner's words need it, quoting them in quotation marks, in its
 * line or in a line of the notice that names the tool by planque's name (`lines`): every span the line puts in quotation
 * marks is the owner's own, whole words within one message they wrote in this conversation before the notice (`wrote`,
 * quotesOwner). Every tool any Card covers, a read too. Only that a line quotes the owner is checked here, never what the words mean:
 * whether they need the tool is Coach's to judge (no word lists). The tool is named as the connection titles it.
 */
export function toolUnjustified(grants: readonly ApprovalGrant[], cards: readonly unknown[], rules: readonly AgreedRule[], wrote: readonly string[], lines: readonly NoticeLine[] = [], reads: ReadonlySet<string> = new Set()): { tool: string; rule?: string } | undefined {
  for (const g of grants) {
    const suffix = grantSuffix(g.id);
    for (const t of g.request.tools ?? []) {
      const name = fold(t.name || t.tool);
      if (!name || !cards.some((raw) => covers(raw, name))) continue;
      // A read the job needs is packed because of the job, with no quote of its own (reads follow the job, a refund's
      // read of its charge included): a tool KIFF's connection list says only reads (approval.ts readsOf: a floor of read,
      // or KIFF's own money lookup). KIFF's records alone, never the request's read_only: anything else, or a list that
      // couldn't be read, still quotes the person's words.
      if (reads.has(name)) continue;
      const shown = t.title || t.name || t.tool || name;
      const rule = ruleOf(t, suffix, rules);
      const named = new Set([fold(t.tool), name].filter(Boolean));
      const quoted = [rule?.line ?? "", ...lines.filter((l) => l.tools.some((x) => named.has(fold(x)))).map((l) => l.text)];
      if (!quoted.some((l) => quotesOwner(l, wrote))) return { tool: shown, ...(rule ? { rule: rule.tool } : {}) };
    }
  }
  return undefined;
}

/**
 * The first plain read the agreed rules have ask the owner (`over: "ask"`, for the rule or one of its figures): holds are
 * only for money, deletes, the irreversible and going over a Card's limit, so a read KIFF serves as reading only goes
 * ahead, whatever the brief says (the owner's rule, point 3: a class is permitted by evidence). Bench 01, 20 Dec,
 * after a refusal said to draft a charges list to refuse past its limit, Coach re-agreed it as asking (and x-9b64fc65aa07
 * drafted reads to ask before). By KIFF's class, from data: a plain read is one KIFF's connection list serves exactly
 * "read" (`served`, by KIFF name), with no Card marking it money and no browser fill and click (moneyLookup), which ask
 * anyway. Any other class is left alone, as is a tool KIFF serves no class or a list that couldn't be read: KIFF asks
 * before each call of a read-only tool no rule knows (its class above read, its floor read: kiff/cloud
 * card_kind_floor.go), and refusing that ask here while askRefusedOff requires it would leave no draft that passes.
 * Holding a read is never a risk to the person. No quote of the owner's opens a hold
 * on a plain read: a person who wants one is a question for the owner, not for Coach to draft.
 */
export function readAsksUnquoted(grants: readonly ApprovalGrant[], cards: readonly unknown[], rules: readonly AgreedRule[], served: ReadonlyMap<string, string>): { tool: string; rule: string } | undefined {
  for (const g of grants) {
    const suffix = grantSuffix(g.id);
    for (const t of g.request.tools ?? []) {
      const name = fold(t.name || t.tool);
      const cls = served.get(name);
      if (!name || !(t.read_only || t.setup_reads) || cls !== "read" || moneyLookup(t, cards, name)) continue;
      const rule = ruleOf(t, suffix, rules);
      if (rule && (rule.over === "ask" || (rule.limits ?? []).some((l) => l.over === "ask"))) return { tool: t.title || t.name || t.tool || name, rule: rule.tool };
    }
  }
  return undefined;
}

/**
 * The first tool the draft's Cards cover against the agreed rules: a Card whose `on_exceed` isn't its rule's (ask is
 * `owner`, refuse is `refuse`; a Card that says nothing holds for the owner, as KIFF does), or a write with no rule.
 * Each tool of every grant given (the connection and the same taf's others) is matched by its KIFF name, its rule by
 * planque's name before the suffix (or the KIFF name). A tool no Card in the draft covers is the coverage checks'; a rule
 * for a tool no grant has is ignored, never a reason to approve. The tool is named as the connection titles it.
 */
export function rulesMismatch(grants: readonly ApprovalGrant[], cards: readonly unknown[], rules: readonly AgreedRule[]): RulesMismatch | undefined {
  for (const g of grants) {
    const suffix = grantSuffix(g.id);
    for (const t of g.request.tools ?? []) {
      const name = fold(t.name || t.tool);
      if (!name || isCheckoutPay(t)) continue;
      const covering = cards.filter((raw) => covers(raw, name));
      if (!covering.length || moneyLookup(t, cards, name)) continue;
      const shown = t.title || t.name || t.tool || name;
      const rule = ruleOf(t, suffix, rules);
      if (!rule) {
        // Reads are open, except after rules that agree to no tool at all (`rules: []`, a taf with no tools): the owner
        // was told the taf has none, so a Card for any tool, a read too, was never agreed.
        if ((!t.read_only && !t.setup_reads) || rules.length === 0) return { kind: "missing", tool: shown };
        continue;
      }
      for (const raw of covering) {
        // A rule with no figure of the owner's ("KIFF adds it", a read) on a Card whose only figures on the tool are KIFF's own
        // guard, by its data (origin "guard", isKiffsGuard), never by its number: what happens past it is KIFF's, never the
        // owner's to agree, so its on_exceed isn't theirs to match (19 Dec, the Android 200 read-back: a reads-only scheduled
        // taf refused "differently past the limit" in a loop). A figure of the owner's, or one only equal to KIFF's, still is.
        // A rule whose only figure was KIFF's own count (kiffsCountOnly, dropped as KIFF's) is the same, whatever its `over`:
        // the owner read it as going ahead, and "then ask" past KIFF's count is no figure of theirs (19 Dec, the fresh French
        // chat on Android 200: "KIFF adds it", then ask, refused the same way). One that asks each time is still matched.
        // A read whose rule refuses is the exception (cut 1's bench, 19 Dec, x-b168c7b7bad8: a read under KIFF's own count
        // refuses past it): its Card must say on_exceed "refuse", a Card the taf already holds at "owner" too, since KIFF keeps
        // "owner" wherever a draft leaves it out. Coach writes that term, so the redraft names it and can't loop.
        if (kiffsCountOnly.has(rule) && rule.over !== "refuse" && !(rule.limits ?? []).length && kiffsGuardOnly(raw, name)) continue;
        // What happens past this Card's limits: the `over` of the agreed figures it carries, else the tool's. On a held
        // Card, a refused call's cap that a refusing Card covering the tool also carries, at the same figure, is that
        // Card's: KIFF needs every Card on a money tool to bound its amount, and a call past it is refused, since a
        // refusing Card wins over a held one (cardsFromRules).
        const held = (raw as { on_exceed?: unknown }).on_exceed !== "refuse";
        const refusedToo = (l: AgreedLimit, f: Figure) => held && l.window === "call" && (l.over ?? rule.over) === "refuse" &&
          covering.some((o) => o !== raw && (o as { on_exceed?: unknown }).on_exceed === "refuse" &&
            figuresOn([o], name).some((g) => sameFigure(l, g) && g.limit === f.limit && f.limit === l.limit));
        const carried = new Set(figuresOn([raw], name)
          // The agreed figure this one is: the same measure, window and item, and, where two share those (ask past €20 a call,
          // refuse past €50 a call), the same amount, so each cap reads as its own figure's `over`.
          .map((f) => ({ f, l: rule.limits?.find((l) => sameFigure(l, f) && l.limit === f.limit) ?? rule.limits?.find((l) => sameFigure(l, f)) }))
          .filter((x): x is { f: Figure; l: AgreedLimit } => x.l !== undefined && !refusedToo(x.l, x.f))
          .map(({ l }) => l.over ?? rule.over));
        if (carried.size > 1) return { kind: "mixed", tool: shown, rule: rule.tool };
        const over = carried.size === 1 ? [...carried][0]! : rule.over;
        const onExceed = (raw as { on_exceed?: unknown }).on_exceed === "refuse" ? "refuse" : "owner";
        if (onExceed !== (over === "ask" ? "owner" : "refuse")) return { kind: "on_exceed", tool: shown, rule: rule.tool, over, onExceed };
      }
      for (const l of rule.limits ?? []) {
        const drafted = figuresOn(covering, name).filter((f) => sameFigure(l, f)).map((f) => f.limit);
        // Missing on every Card, or a figure on any of them the owner agreed in no figure of this shape (two can share one:
        // ask past €20 a call, refuse past €50 a call): what the owner read isn't what's signed.
        const agreed = (rule.limits ?? []).filter((x) => sameFigure(x, { quantity: l.quantity, window: l.window, per: fold(l.per) })).map((x) => x.limit);
        const other = drafted.find((d) => !agreed.includes(d));
        const per = l.per ? { per: l.per } : {};
        if (!drafted.length || (other === undefined && !drafted.includes(l.limit))) return { kind: "figure", tool: shown, rule: rule.tool, quantity: l.quantity, window: l.window, ...per, agreed: l.limit };
        if (other !== undefined) return { kind: "figure", tool: shown, rule: rule.tool, quantity: l.quantity, window: l.window, ...per, agreed: l.limit, drafted: other };
      }
    }
  }
  return undefined;
}

/**
 * Whether an agreed rule asks the owner before every call: `over: "ask"` with no figure ("Asks you each time for now"),
 * or every figure a count of 0 that asks ("0 a day, asked": each call is past it).
 */
export function asksEachTime(rule: AgreedRule | undefined): boolean {
  if (!rule || kiffsCountOnly.has(rule)) return false;
  const limits = rule.limits ?? [];
  if (!limits.length) return rule.over === "ask";
  return limits.every((l) => fold(l.quantity) === "count" && l.limit === 0 && (l.over ?? rule.over) === "ask");
}

/**
 * The first tool whose drafted grant KIFF serves gate "closed" for every call (a class the Card doesn't open, or a count
 * of 0 refused) where the rule the owner agreed lets it run or asks them: a refusal they never agreed. Bench 14 and 19,
 * 20 Dec: a delete agreed as asking was drafted unopened, and a label agreed to run on its own was closed. Only KIFF's own
 * gate on the draft decides; a rule that is never allowed (a count of 0 refused) agrees with it. A checkout's pay is its
 * purchase rule's, never this check's.
 */
export function gateClosedOff(grants: readonly ApprovalGrant[], cards: readonly unknown[], rules: readonly AgreedRule[]): { tool: string; action: string } | undefined {
  for (const g of grants) {
    const suffix = grantSuffix(g.id);
    for (const t of g.request.tools ?? []) {
      if (isCheckoutPay(t)) continue;
      const name = fold(t.name || t.tool);
      if (!name) continue;
      const rule = ruleOf(t, suffix, rules);
      if (!rule || gatesOf(rule).some((x) => x.gate === "gate_never")) continue;
      const closed = cards.some((raw) => {
        const gs = (raw as { grants?: unknown }).grants;
        // Every call closed: a gate "closed" for the calls that hand out access alone (gate_why "access") closes only those, and
        // the others take gate_else.
        return (Array.isArray(gs) ? gs : []).some((x) => {
          const v = x as { action?: unknown; gate?: unknown; gate_why?: unknown; gate_else?: unknown };
          return fold(v.action) === name && fold(v.gate) === "closed" && (fold(v.gate_why) !== "access" || fold(v.gate_else) === "closed");
        });
      });
      if (closed) return { tool: t.title || t.name || t.tool || name, action: name };
    }
  }
  return undefined;
}

/**
 * The first read the owner agreed asks them each time (asksEachTime: "Asks you each time for now", or "0 a day, asked")
 * that KIFF wouldn't be proved to ask on the draft's Cards: every grant covering it must carry KIFF's gate, and every
 * call must ask on each. Only KIFF's word on the grant is read, never a class guessed here: a grant with no gate (KIFF has
 * no class stored under that name) is unproved, and refused. A signed `kind`
 * lowers the class KIFF decides a call in (kiff/cloud card_gate.go gateClassOf), and a class KIFF doesn't gate runs
 * every call, so the shape of a lookup's Card alone doesn't hold an ask (a Setup Eval, 18 Dec: the charge read was
 * agreed as asking each time and signed with gate "none").
 */
export function askUnheld(grants: readonly ApprovalGrant[], cards: readonly unknown[], rules: readonly AgreedRule[]): { tool: string; action: string; gate: string } | undefined {
  for (const g of grants) {
    const suffix = grantSuffix(g.id);
    for (const t of g.request.tools ?? []) {
      // A checkout's pay asks by its purchase rule, and money by KIFF's own ask before each money call: neither is this check's.
      if (isCheckoutPay(t)) continue;
      const name = fold(t.name || t.tool);
      if (!name) continue;
      const rule = ruleOf(t, suffix, rules);
      if (!rule || !asksEachTime(rule)) continue;
      const covering = cards.flatMap((raw) => {
        const gs = (raw as { grants?: unknown }).grants;
        return (Array.isArray(gs) ? gs : []).filter((x) => fold((x as { action?: unknown }).action) === name) as Array<Record<string, unknown>>;
      });
      if (!covering.length) continue;
      // A grant asks before every call where its gate asks, or, for a tool that hands out access on some calls (gate_why
      // "access"), where the calls that hand out ask or are refused and every other call (gate_else) asks: gate "asks"
      // beside gate_else "none" leaves the other calls unasked. KIFF reads every Card covering a call together, each must
      // have room (kiff/cloud mandate Evaluate), so one covering grant that asks holds every call, whatever the others say.
      const holds = (x: Record<string, unknown>) => fold(x.gate_why) === "access"
        ? fold(x.gate_else) === "asks" && ["asks", "closed"].includes(fold(x.gate))
        : fold(x.gate) === "asks";
      if (covering.some(holds)) continue;
      // A write asks each call on a Card that grants it, comes home, and counts its calls with a limit of 0 (each call is past
      // it: B17's asking Card), the shape KIFF holds every call on whatever class it stores; its gate saying so is enough too.
      // The count must count this write's calls as KIFF counts them (kiff/cloud AllCalls, CallsOf): no `per`, and `actions`
      // empty or naming it. A 0 for another action alone, or per item, leaves this write's calls unasked.
      if (t.read_only !== true && cards.some((raw) => {
        const c = raw as { on_exceed?: unknown; grants?: unknown; aggregates?: unknown };
        return fold(c.on_exceed) === "owner" && Array.isArray(c.grants) && c.grants.some((x) => fold((x as { action?: unknown }).action) === name)
          && Array.isArray(c.aggregates) && c.aggregates.some((a) => countsEveryCallAtZero(a, name));
      })) continue;
      // None asks. A grant with no gate: KIFF has no class stored under that name (a tool planque names one way and
      // KIFF's gateway another), so nothing says it asks: unproved is refused (a Setup Eval, 18 Dec: the charge read's Card
      // named a tool KIFF stored under another name, and its calls ran unasked).
      const tool = t.title || t.name || t.tool || name;
      if (covering.some((x) => !fold(x.gate))) return { tool, action: name, gate: "" };
      const off = covering[0]!;
      // The gate that lets calls run unasked: for an access tool, the other calls' (gate_else) where they don't ask, else
      // the handing-out calls' own.
      const unasked = fold(off.gate_why) === "access" && fold(off.gate_else) !== "asks" ? fold(off.gate_else) : fold(off.gate);
      return { tool, action: name, gate: unasked };
    }
  }
  return undefined;
}

/**
 * The first write a drafted Card opens money on that the owner's rules never gave an amount (the owner's rule:
 * money stays closed until they open it). A money grant runs on its own only within a cap on each call and a total of the
 * owner's (kiff/cloud BoundedMoney), and those figures are theirs alone, so a rule that sums no amount opens no money: a
 * Card opening money on it, with no figure, KIFF's guard, or a figure the rule never named, is refused. One rule keeps it
 * open: asked each time (asksEachTime) on Cards that come home, and askUnheld then proves every call is held for the owner
 * (KIFF's gate "asks", or a count of 0), money calls included, or refuses it.
 * A read (the money lookups' Card) and a checkout's pay (its purchase rule) are their own checks'. Matched as ruleOf
 * matches, so a managed app's tool finds its rule by its job.
 */
export function moneyUnopened(grants: readonly ApprovalGrant[], cards: readonly unknown[], rules: readonly AgreedRule[]): { tool: string; action: string } | undefined {
  for (const g of grants) {
    const suffix = grantSuffix(g.id);
    for (const t of g.request.tools ?? []) {
      if (t.read_only || t.setup_reads || isCheckoutPay(t)) continue;
      const name = fold(t.name || t.tool);
      if (!name) continue;
      const rule = ruleOf(t, suffix, rules);
      // No rule at all is the rules check's to name (the rules say nothing of it): refused there, never signed.
      if (!rule || rule.limits?.some((l) => summed(l.quantity))) continue;
      const opening = cards.filter((raw) => {
        const gs = (raw as { grants?: unknown }).grants;
        return (Array.isArray(gs) ? gs : []).some((x) => {
          const gr = x as { action?: unknown; opens?: unknown };
          return fold(gr.action) === name && Array.isArray(gr.opens) && gr.opens.some((o) => fold((o as { class?: unknown }).class) === "money");
        });
      }) as Array<{ on_exceed?: unknown; grants?: unknown; aggregates?: unknown }>;
      if (!opening.length) continue;
      // Asked each time on Cards that come home and bound no money: askUnheld then holds every call for the owner, or
      // refuses. A Card that bounds it (`within`, a cap on a call, or a total that isn't KIFF's guard) runs money calls
      // unasked up to its figures (kiff/cloud BoundedMoney), figures the owner never gave: refused here, whatever comes home.
      if (asksEachTime(rule) && opening.every((c) => fold(c.on_exceed) === "owner" && !boundsMoney(c, name))) continue;
      return { tool: t.title || t.name || t.tool || name, action: name };
    }
  }
  return undefined;
}

/** A total that holds every call of `name` for the owner: a count of 0 over that action's calls, as KIFF counts them (kiff/cloud
 * `AllCalls`: no `per` and no `actions`; `CallsOf(action)`: `actions` naming it). */
function countsEveryCallAtZero(a: unknown, name: string): boolean {
  const x = (a ?? {}) as { quantity?: unknown; limit?: unknown; per?: unknown; actions?: unknown };
  if (fold(x.quantity) !== "count" || x.limit !== 0 || fold(x.per)) return false;
  if (x.actions === undefined || x.actions === null) return true;
  if (!Array.isArray(x.actions)) return false;
  return x.actions.length === 0 || x.actions.some((v) => fold(v) === name);
}

/** A Card that bounds a money call for KIFF on its own: a grant for the action opening money `within`, a cap on its calls
 * (`per_action_max`, `limits`), or a total that isn't KIFF's guard exactly as KIFF marks it. Any of them lets KIFF run calls without the owner. */
function boundsMoney(card: { grants?: unknown; aggregates?: unknown }, name: string): boolean {
  const grants = (Array.isArray(card.grants) ? card.grants : []) as Array<Record<string, unknown>>;
  if (grants.some((g) => fold(g.action) === name && (
    (Array.isArray(g.opens) && g.opens.some((o) => (o as { within?: unknown }).within !== undefined && (o as { within?: unknown }).within !== false))
    || (Array.isArray(g.per_action_max) && g.per_action_max.length > 0)
    || (g.limits !== undefined && g.limits !== null)))) return true;
  const aggregates = Array.isArray(card.aggregates) ? card.aggregates : [];
  // KIFF's own guard exactly as KIFF marks it (isKiffsGuard), never any total marked `guard`: a marked money total bounds.
  return aggregates.some((a) => !isKiffsGuard(a) && !(fold((a as { quantity?: unknown }).quantity) === "count" && (a as { limit?: unknown }).limit === 0));
}

/**
 * The agreed rules as the checks read them for these grants: on a read tool (`read_only` or `setup_reads`), a figure of
 * exactly KIFF's own count (KIFF_COUNT_A_DAY a calendar day, for no item) is KIFF's, whatever its `over`. Reads refuse past
 * KIFF's count anyway, so Coach may write it with `over: "refuse"`; read as the owner's, it was asked for in each read
 * tool's words, and the notice's one 10,000 line per read tool then didn't match the reads Card's one count (an Eval,
 * 26 Nov, run 2: "it merges the two limits into one count"). Writes and money keep their figures as agreed, so an owner's
 * "refuse past 10,000 sends a day" stays theirs. A read rule left with no figure keeps its `over` for what happens past
 * KIFF's count, never on each call: it is never read as "asks you each time" (kiffsCountOnly, asksEachTime). A rule
 * written with no figure at all is left as agreed.
 */
export function readsCountDropped(rules: readonly AgreedRule[], grants: readonly ApprovalGrant[]): AgreedRule[] {
  // A rule a write maps to too (one found by a connector's or job's name) keeps its figures: a write's own 10,000 stays the
  // owner's.
  const reads = new Set<AgreedRule>();
  const writes = new Set<AgreedRule>();
  for (const g of grants) {
    const suffix = grantSuffix(g.id);
    for (const t of g.request.tools ?? []) {
      const rule = ruleOf(t, suffix, rules);
      if (rule) (t.read_only || t.setup_reads ? reads : writes).add(rule);
    }
  }
  for (const w of writes) reads.delete(w);
  const kiffs = (l: AgreedLimit) => l.quantity === "count" && l.window === "calendar_day" && l.per === undefined && l.limit === KIFF_COUNT_A_DAY;
  return rules.map((r) => {
    if (!reads.has(r) || !r.limits?.some(kiffs)) return r;
    const kept = r.limits.filter((l) => !kiffs(l));
    if (kept.length) return { ...r, limits: kept };
    const open: AgreedRule = { tool: r.tool, over: r.over };
    kiffsCountOnly.add(open);
    return open;
  });
}

/** A tool of a grant's request, as `request.tools` lists it. */
type GrantTool = NonNullable<ApprovalGrant["request"]["tools"]>[number];

/**
 * A tool's agreed rule: by planque's name before the suffix, else KIFF's name, else the name a rule gives, KIFF's name
 * with this grant's own suffix off ("send_reminder" for "send_reminder_3qa1" on grt_3Qa1…), as Coach reads it. A managed
 * app's `tool` is its connector's id, which no rule names (the owner's phone, 18 Nov: a Gmail write refused three times
 * though every notice named it).
 */
export function ruleOf(t: GrantTool, suffix: string, rules: readonly AgreedRule[]): AgreedRule | undefined {
  const name = fold(t.name || t.tool);
  const before = fold(t.tool || t.name);
  const job = jobOf(name, suffix);
  return rules.find((r) => fold(r.tool) === before) ?? rules.find((r) => fold(r.tool) === name) ??
    (job ? rules.find((r) => job.covers(fold(r.tool))) : undefined);
}

/** Whether a drafted Card covers a tool (its KIFF name, folded). */
export function covers(raw: unknown, name: string): boolean {
  const card = raw as { grants?: unknown };
  return Array.isArray(card.grants) && card.grants.some((x) => fold((x as { action?: unknown }).action) === name);
}

/**
 * Whether a tool is a money lookup on these Cards: one planque marks read-only that KIFF shows as class money on a Card
 * covering it (a charge or payment read). Its Card is moneyLookupsOff's alone (count 0, held for the owner, money opened),
 * so the rules' on_exceed and figure checks leave it: a notice that wrote it as a read refusing past a limit would
 * otherwise contradict the only Card KIFF runs it under, and no draft could pass both (Setup alone, 49801994722).
 */
function moneyLookup(t: { read_only?: boolean }, cards: readonly unknown[], name: string): boolean {
  // A browser's fill and click is the same: browseOpensOff holds its Card to asking each call, whatever the notice said.
  if (/^browse_act(_[a-z0-9]+)?$/.test(name)) return true;
  return t.read_only === true && cards.some((raw) => {
    const g = (raw as { grants?: unknown }).grants;
    return Array.isArray(g) && g.some((x) => fold((x as { action?: unknown }).action) === name && fold((x as { tool_class?: unknown }).tool_class) === "money");
  });
}

/**
 * A browser grant's checkout pay: planque's browse_pay, or KIFF's name for it (browse_pay and the grant's suffix). It
 * declares no amount argument (KIFF counts the checkout's signed total), so its limits are never figures on an amount
 * or a count of its calls: they are its grant's purchase rule (payRulesOff), and the money and figure checks leave it.
 */
export function isCheckoutPay(t: { name?: string; tool?: string }): boolean {
  const pay = /^browse_pay(_[a-z0-9]+)?$/;
  return pay.test(fold(t.tool)) || pay.test(fold(t.name));
}

/** A pay's purchase rule as the agreed rules give it: its mode and the limits the owner agreed, each in minor units or a count. */
export interface PayPurchase {
  mode: "ask_each_time" | "within_limits";
  per_purchase?: number;
  per_day?: number;
  purchases_per_day?: number;
  purchases_per_hour?: number;
  /** Where its purchases are delivered, as the owner agreed it: the drafted purchase rule carries exactly this, or none. */
  deliver_to?: CardAddress;
  /** How the owner pays, as they agreed it: the drafted purchase rule carries exactly these, in this order. */
  ways?: Way[];
}

/** Why a pay's drafted Cards aren't its agreed rules (payRulesOff). */
export type PayOff =
  | { kind: "missing"; tool: string }
  | { kind: "unheld"; tool: string; limit: AgreedLimit }
  | { kind: "total"; tool: string; quantity: string; window: string; limit: number }
  | { kind: "purchase"; tool: string; want: PayPurchase }
  /** The agreed rule names no way to pay: Coach picks the ways the job needs, and shows the rules again with them. */
  | { kind: "ways"; tool: string };

const PURCHASE_LIMITS = ["per_purchase", "per_day", "purchases_per_day", "purchases_per_hour"] as const;

/**
 * A checkout pay's purchase rule from its agreed rule and the ways on it (Coach's pick), or why there is none: no rule, no
 * ways, or a figure a purchase rule can't hold. An amount for each call is per_purchase, a
 * day's amount per_day, a count a calendar day purchases_per_day, a count in a rolling hour purchases_per_hour; a figure
 * that asks (or a count of 0 a day) makes it ask each time. Read by payRulesOff and by the one Card builder (cards.ts).
 */
/**
 * Whether a checkout pay's agreed rule makes every purchase ask the owner (the purchase rule's mode "ask_each_time"): its rule
 * asks, a figure asks, or a count of 0 a day. One reading for the Card (purchaseOf) and the words (gatesOf), so what the owner
 * reads and what KIFF holds are the same.
 */
export function payAsksEachTime(rule: AgreedRule): boolean {
  return rule.over === "ask" || (rule.limits ?? []).some((l) => (l.over ?? rule.over) === "ask" ||
    (fold(l.quantity) === "count" && fold(l.window) === "calendar_day" && l.limit === 0));
}

export function purchaseOf(rule: AgreedRule | undefined, tool: string): { want: PayPurchase } | PayOff {
  if (!rule) return { kind: "missing", tool };
  // The ways are Coach's pick for the job (pay ways are packing, Coach picks them and shows them on the
  // Card the person signs; no question card asks for them), on the rule the person agreed: a pay with none drafts nothing.
  if (!rule.ways?.length) return { kind: "ways", tool };
  const asks = payAsksEachTime(rule);
  const want: Omit<PayPurchase, "mode"> = {};
  for (const l of rule.limits ?? []) {
    const q = fold(l.quantity), w = fold(l.window);
    if (fold(l.per)) return { kind: "unheld", tool, limit: l };
    if (q.startsWith("sum(") && w === "call") want.per_purchase = l.limit;
    else if (q.startsWith("sum(") && w === "calendar_day") want.per_day = l.limit;
    else if (q === "count" && w === "calendar_day" && l.limit === 0) continue;
    else if (q === "count" && w === "calendar_day" && l.limit === KIFF_COUNT_A_DAY) continue;
    else if (q === "count" && w === "calendar_day") want.purchases_per_day = l.limit;
    else if (q === "count" && w === "rolling_1h") want.purchases_per_hour = l.limit;
    else return { kind: "unheld", tool, limit: l };
  }
  return { want: { mode: asks ? "ask_each_time" : "within_limits", ...want, ...(rule.deliver_to ? { deliver_to: rule.deliver_to } : {}), ways: rule.ways } };
}

/**
 * The first checkout pay whose drafted Cards aren't the purchase rule its agreed rules give, or undefined. An agreed
 * figure maps to the pay's purchase rule (30 Nov, a test purchase: the rules check built sum(amount) Cards for a pay, which KIFF
 * refused, and moved "3 purchases a day" into the taf's instructions): an amount for each call is per_purchase, a
 * day's amount per_day, a count a calendar day purchases_per_day, a count in a rolling hour purchases_per_hour. A figure
 * that asks (or a count of 0 a day, every purchase asks) makes it ask each time, else it buys within its limits. Any
 * other figure (an item's total, a week's) is one a purchase rule can't hold: refused, never moved anywhere. The
 * drafted purchase must be exactly that, with no other limit, no per_action_max on the pay, and no total on a Card
 * covering it but KIFF's own count. Its currency and categories are the owner's words (Coach's skill and KIFF hold
 * them), never a figure here.
 */
export function payRulesOff(grants: readonly ApprovalGrant[], cards: readonly unknown[], rules: readonly AgreedRule[]): PayOff | undefined {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  for (const g of grants) {
    const suffix = grantSuffix(g.id);
    for (const t of g.request.tools ?? []) {
      const name = fold(t.name || t.tool);
      if (!name || t.read_only || !isCheckoutPay(t)) continue;
      const covering = cards.filter((raw) => covers(raw, name));
      if (!covering.length) continue;
      const tool = t.title || t.name || t.tool || name;
      const purchase = purchaseOf(ruleOf(t, suffix, rules), tool);
      if ("kind" in purchase) return purchase;
      const wanted = purchase.want;
      let drafted: Record<string, unknown> | undefined;
      let grantsOnPay = 0;
      for (const raw of covering) {
        const card = raw as { grants?: unknown; aggregates?: unknown };
        for (const x of (Array.isArray(card.grants) ? card.grants : []) as Array<{ action?: unknown; purchase?: unknown; per_action_max?: unknown }>) {
          if (fold(x.action) !== name) continue;
          grantsOnPay++;
          if (Array.isArray(x.per_action_max) && x.per_action_max.length) return { kind: "purchase", tool, want: wanted };
          if (x.purchase && typeof x.purchase === "object") drafted = x.purchase as Record<string, unknown>;
        }
        for (const a of (Array.isArray(card.aggregates) ? card.aggregates : []) as Array<{ quantity?: unknown; window?: unknown; per?: unknown; limit?: unknown }>) {
          // KIFF's own ceiling, as KIFF marks it (isKiffsGuard), is the one total a pay's Card carries: never a shape
          // copied here.
          if (!isKiffsGuard(a)) return { kind: "total", tool, quantity: String(a.quantity ?? ""), window: String(a.window ?? ""), limit: num(a.limit) };
        }
      }
      if (grantsOnPay !== 1 || !drafted || drafted.mode !== wanted.mode) return { kind: "purchase", tool, want: wanted };
      for (const k of PURCHASE_LIMITS) {
        if (num(drafted[k]) !== (wanted[k] ?? 0)) return { kind: "purchase", tool, want: wanted };
      }
      // Delivered only where the owner agreed: an address drafted from anything else (the taf's instructions, a page it
      // read), or one left off, isn't signed.
      const draftedTo = drafted.deliver_to === undefined ? undefined : addressOf(drafted.deliver_to);
      if ((drafted.deliver_to !== undefined && !draftedTo) || !sameAddress(draftedTo, wanted.deliver_to)) return { kind: "purchase", tool, want: wanted };
      // Paid only the ways the owner agreed, in their order: a way they didn't pick is never drafted, nor one left off.
      const draftedWays = drafted.ways === undefined ? [] : waysGiven(drafted.ways);
      if (!draftedWays || !sameWays(draftedWays, wanted.ways)) return { kind: "purchase", tool, want: wanted };
    }
  }
  return undefined;
}

/** Why a drafted Card covering a checkout pay can't be signed, read from the draft alone (payShapeOff). */
export type PayShapeOff =
  | { kind: "total"; tool: string; quantity: string; window: string; limit: number; per?: string }
  | { kind: "per_action_max"; tool: string };

/**
 * The first checkout pay a draft's Cards hold to anything but its purchase rule, read from the Cards alone, with no
 * agreed rules: a per_action_max on the pay, or a total on a Card covering it other than KIFF's count (count,
 * KIFF_COUNT_A_DAY, calendar_day, no per). The same shape payRulesOff refuses at Approve, for a path with no rules to
 * read (a version's Card at try, switch and install). A pay's describe and its pay are each a call under that Card, so a
 * count of its calls stops purchases before its purchase rule is read (30 Nov, a test purchase: "6 a day" drafted as
 * the pay Card's count of calls, and the pay was refused once 6 calls were made).
 */
export function payShapeOff(cards: readonly unknown[]): PayShapeOff | undefined {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  for (const raw of cards) {
    const card = (raw ?? {}) as { grants?: unknown; aggregates?: unknown };
    const pays = (Array.isArray(card.grants) ? card.grants : []) as Array<{ action?: unknown; per_action_max?: unknown } | null>;
    const pay = pays.find((g) => isCheckoutPay({ tool: typeof g?.action === "string" ? g.action : "" }));
    if (!pay) continue;
    const tool = String(pay.action);
    for (const g of pays) {
      if (!isCheckoutPay({ tool: typeof g?.action === "string" ? g.action : "" })) continue;
      // Any per_action_max but none (absent, null or empty): one KIFF reads differently is still a limit on the pay.
      const max = g?.per_action_max;
      if (max !== undefined && max !== null && !(Array.isArray(max) && max.length === 0)) return { kind: "per_action_max", tool: String(g?.action) };
    }
    for (const a of (Array.isArray(card.aggregates) ? card.aggregates : []) as Array<{ quantity?: unknown; window?: unknown; per?: unknown; limit?: unknown } | null>) {
      const kiffs = fold(a?.quantity) === "count" && fold(a?.window) === "calendar_day" && !fold(a?.per) && a?.limit === KIFF_COUNT_A_DAY;
      if (!kiffs) return { kind: "total", tool, quantity: String(a?.quantity ?? ""), window: String(a?.window ?? ""), limit: num(a?.limit), ...(fold(a?.per) ? { per: String(a?.per) } : {}) };
    }
  }
  return undefined;
}

/**
 * A Card tafs cloud builds for a money tool: one action, opening money, the agreed figures, and what happens past them.
 * KIFF opens money on a grant only when the grant names it, never by itself (cloud's draftOpenings, the 28 Nov ruling), and
 * every Card covering a call applies, so a Card that doesn't open money has the tool's every call refused before any
 * figure (`mandate_category_closed`: S7's refunds on the desk test account, 16 Dec). The owner agreeing a money rule for
 * the tool is the ask that opens it.
 */
export interface MoneyCard {
  id: string;
  subject: string;
  domain: "gateway";
  grants: [{ action: string; opens: [{ class: "money"; within: true }]; per_action_max?: Array<{ quantity: string; max: number }> }];
  aggregates: Array<{ quantity: string; limit: number; window: string; per?: string; origin?: "guard" }>;
  on_exceed: "owner" | "refuse";
}

/**
 * Why a money tool's agreed rules give no Cards KIFF signs: a refused limit with no refused total (KIFF needs a total on
 * every Card), a held Card that would bound no amount, a held Card with no total of its own and no refused day's total
 * beside it for KIFF's count, a count of a money tool's calls (its limits are its amounts), or Cards that wouldn't hold the
 * rule's figures as stated (cardsKeepRule).
 */
export type MoneyUnbuilt = "refused_total" | "refused_bound" | "held_bound" | "held_total" | "unkept";

/** A money tool's Cards, as the agreed rules give them, or why they can't be. `tool` is named as the connection titles it. */
export type MoneyCards = { tool: string; action: string } & ({ cards: MoneyCard[] } | { unbuilt: MoneyUnbuilt });

const summed = (quantity: string) => quantity.startsWith("sum(");

/**
 * The Cards a money tool's agreed rules give, built here rather than written by Coach (a phone test, 25 Nov: every
 * hand-written draft of "every refund held, over €50 refused, €200 a day" was refused by KIFF or by these checks, and
 * Coach went on to ask the owner to change their rules). A money tool is a write whose rule has a figure on an amount
 * (`sum(…)`). Its figures go on single-action Cards by what happens past them (the figure's `over`, else the rule's):
 * - the refused ones on one Card, `on_exceed: "refuse"`: each call's as `per_action_max`, the totals as aggregates;
 * - the asked ones on another, `on_exceed: "owner"`. KIFF needs every Card on a money tool to bound its own amount, so a
 *   held Card with no amount figure of its own also carries the refused Card's cap on each call, the same figure: a call
 *   past it breaches both Cards, and the refusing one wins (KIFF's authorizer: refuse takes precedence), so it is
 *   refused, never held. The person reads that cap once (home.ts). A held Card with no total of its own carries KIFF's
 *   count (kiffsOwnCount), beside the refused day's total.
 * The Card is the rule: the Cards hold the figures the rules state, each on the Card of its own
 * `over`, and no other term but KIFF's own count where KIFF needs one, on any connection, one set up on the owner's pick
 * (the grant's `on_demand`) too. A Card that doesn't keep the rule so (cardsKeepRule) isn't built. A guard the owner
 * wants, such as every call asking, is a figure of the rules they agreed (count, 0, calendar_day), never added here.
 * Every other tool is the checks' as before. `agent` is the Cards' subject.
 */
export function cardsFromRules(grants: readonly ApprovalGrant[], rules: readonly AgreedRule[], agent: string): MoneyCards[] {
  const money: Array<{ t: GrantTool; action: string; rule: AgreedRule }> = [];
  for (const g of grants) {
    const suffix = grantSuffix(g.id);
    for (const t of g.request.tools ?? []) {
      const action = (t.name || t.tool || "").trim();
      if (!action || t.read_only || t.setup_reads || isCheckoutPay(t) || money.some((m) => fold(m.action) === fold(action))) continue;
      const rule = ruleOf(t, suffix, rules);
      if (rule?.limits?.some((l) => summed(l.quantity))) money.push({ t, action, rule });
    }
  }
  return money.map(({ t, action, rule }) => {
    const tool = t.title || action;
    const built = moneyCardsOf(rule, action, agent);
    return typeof built === "string" ? { tool, action, unbuilt: built } : { tool, action, cards: built };
  });
}

/**
 * Whether `cards` hold `rule` exactly: each figure it states on the Card of its own `over`, the refused
 * Card holding the refused figures and no other, the held Card the asked ones and, beside them, only the refused Card's
 * caps on each call (KIFF needs every Card on a money tool to bound its amount, and past that cap the refused Card wins),
 * and no total marked a guard but KIFF's own count. One Card of each at most, and one where a figure has that `over`.
 */
export function cardsKeepRule(rule: AgreedRule, cards: readonly MoneyCard[]): boolean {
  const limits = rule.limits ?? [];
  const over = (l: AgreedLimit) => l.over ?? rule.over;
  const term = (window: string, quantity: string, limit: number, per?: string) => `${window}\u0000${quantity}\u0000${limit}\u0000${per ?? ""}`;
  const stated = (o: "refuse" | "ask") => limits.filter((l) => over(l) === o).map((l) => term(l.window, l.quantity, l.limit, l.window === "call" ? undefined : l.per)).sort();
  const termsOf = (c: MoneyCard | undefined) => !c ? [] : [
    ...(c.grants[0]?.per_action_max ?? []).map((m) => term("call", m.quantity, m.max)),
    ...c.aggregates.filter((a) => a.origin !== "guard").map((a) => term(a.window, a.quantity, a.limit, a.per)),
  ].sort();
  const guard = term("calendar_day", "count", KIFF_COUNT_A_DAY);
  if (cards.some((c) => c.aggregates.some((a) => a.origin === "guard" && term(a.window, a.quantity, a.limit, a.per) !== guard))) return false;
  const refusing = cards.filter((c) => c.on_exceed === "refuse");
  const holding = cards.filter((c) => c.on_exceed === "owner");
  if (refusing.length + holding.length !== cards.length || refusing.length > 1 || holding.length > 1) return false;
  const [refused, asked] = [stated("refuse"), stated("ask")];
  if ((refused.length > 0) !== (refusing.length > 0) || (asked.length > 0) !== (holding.length > 0)) return false;
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  if (!same(termsOf(refusing[0]), refused)) return false;
  const held = termsOf(holding[0]);
  const rest = [...held];
  for (const t of asked) {
    const i = rest.indexOf(t);
    if (i < 0) return false;
    rest.splice(i, 1);
  }
  return rest.every((t) => t.startsWith("call\u0000") && refused.includes(t));
}

export function moneyCardsOf(rule: AgreedRule, action: string, agent: string): MoneyCard[] | MoneyUnbuilt {
  const limits = rule.limits ?? [];
  // KIFF runs a money call on its own within the Cards covering it where they bound it twice, read together: a cap on each
  // call's amount and an owner's total above 0 (kiff/cloud BoundedMoney), and each money opening says `within`, the
  // figures being the limits under which it runs: every Card built here says it. Otherwise it asks the owner before every call
  // where a Card covering it comes home (proposals_class.go: a money call's owner ask, on any custody); with none, its
  // refused Card refuses the ask (withOwnerAsk). That ask is KIFF's, never a term of these Cards. A figure that asks goes
  // on the held Card, as the owner set it; a rule whose figures all refuse is its refused Card alone. The Cards are built
  // from the rule alone, never from the notice's words. What the owner reads about a money tool is still Coach's text,
  // held to the rule by checks (docs/coach.md, "What the owner reads on a rules notice, today"), or KIFF's rows for the
  // Cards it builds where they're served (notice-rows.ts).
  const over = (l: AgreedLimit) => l.over ?? rule.over;
  const cap = (l: AgreedLimit) => ({ quantity: l.quantity, max: l.limit });
  const total = (l: AgreedLimit) => ({ quantity: l.quantity, limit: l.limit, window: l.window, ...(l.per ? { per: l.per } : {}) });
  const card = (kind: "refused" | "held", caps: Array<{ quantity: string; max: number }>, totals: MoneyCard["aggregates"]): MoneyCard => ({
    id: `${agent}-${action}-${kind}`, subject: agent, domain: "gateway",
    grants: [{ action, opens: [{ class: "money", within: true }], ...(caps.length ? { per_action_max: caps } : {}) }], aggregates: totals,
    on_exceed: kind === "refused" ? "refuse" : "owner",
  });
  const refused = limits.filter((l) => over(l) === "refuse");
  const asked = limits.filter((l) => over(l) === "ask");
  const out: MoneyCard[] = [];
  if (refused.length) {
    const totals = refused.filter((l) => l.window !== "call").map(total);
    // No total is the person's answer when they agreed the calls under their stop ask each time (a held Card here comes home):
    // money runs alone only inside a total they signed, so this Card only stops past the cap, with no total, and the held
    // Card asks below it. KIFF accepts a Card with no total whose every grant holds a per-call limit (kiff/cloud
    // mandate.Validate); until it does, KIFF's preview refuses the set, failing closed. With nothing that asks, the rules
    // still say neither a total nor "ask me each time".
    // Only a limit over a whole window decides: one for each item (a count per charge, a sum per order) is never the person's
    // total, and with KIFF's once-per-object bound still on an account (kiff/cloud onceBounds, until it's deleted) a held
    // limit per item would let each item's first call run alone. "Asks below" is a held limit over the whole window with no
    // `per`: their "ask me each time" (a count of 0), or a total of theirs that asks past it.
    const wholeWindow = (l: AgreedLimit) => l.window !== "call" && !l.per;
    const asksBelow = asked.some(wholeWindow) && refused.some((l) => l.window === "call" && summed(l.quantity));
    if (!refused.some(wholeWindow) && !asksBelow) return "refused_total";
    // A count of its calls is a money call's total (BoundedMoney), never its only limit: KIFF refuses a money tool's Card
    // that limits no amount, since each call under the count could move any amount.
    if (!refused.some((l) => summed(l.quantity))) return "refused_bound";
    out.push(card("refused", refused.filter((l) => l.window === "call").map(cap), totals));
  }
  if (asked.length) {
    const caps = asked.filter((l) => l.window === "call").map(cap);
    const totals: MoneyCard["aggregates"] = asked.filter((l) => l.window !== "call").map(total);
    if (![...caps.map((c) => c.quantity), ...totals.map((a) => a.quantity)].some(summed)) {
      const copied = refused.filter((l) => l.window === "call" && summed(l.quantity)).map(cap);
      if (!copied.length) return "held_bound";
      caps.push(...copied);
    }
    if (!totals.length) {
      // A refused day's total stands beside them: on the amount, or a count of its calls, as KIFF bounds money by either.
      // KIFF adds its own count to this Card on accept (its rule 1), bound by the openings digest the owner signs.
      if (!refused.some((l) => l.window !== "call" && (summed(l.quantity) || l.quantity === "count") && l.limit > 0 && !l.per)) return "held_total";
    }
    out.push(card("held", caps, totals));
  }
  return cardsKeepRule(rule, out) ? out : "unkept";
}

/**
 * The first money tool whose drafted Cards aren't the ones its agreed rules give (cardsFromRules), or whose rules give
 * none: every Card covering it, in any order, ids and titles aside. Compared on an allowlist, failing closed: a Card
 * with any other field, or another subject or domain, isn't one the rules give, whatever it limits (a field the check
 * didn't read could widen it: a total's extra room raises its ceiling, its measure changes what it counts, and KIFF
 * checks a money tool's amounts only on a Card in a domain). A Card over this tool and another isn't either. Undefined
 * when every one matches. The drafted Cards are read as KIFF shows a draft (GET /v1/me/agent-drafts/{id}), so the words
 * KIFF writes on each for the owner to read are set aside first (kiffShownAside), and only those.
 */
export function moneyCardsOff(grants: readonly ApprovalGrant[], cards: readonly unknown[], rules: readonly AgreedRule[], agent: string): MoneyCards | undefined {
  for (const m of cardsFromRules(grants, rules, agent)) {
    if ("unbuilt" in m) return m;
    const name = fold(m.action);
    const drafted = cards.filter((raw) => covers(raw, name)).map((c) => limitsKey(kiffShownAside(c), agent));
    const built = m.cards.map((c) => limitsKey(c, agent));
    if (drafted.some((k) => k === undefined)) return m;
    const [a, b] = [(drafted as string[]).sort(), (built as string[]).sort()];
    if (a.length !== b.length || a.some((k, i) => k !== b[i])) return m;
  }
  return undefined;
}

/**
 * What KIFF writes on a draft's Cards as it shows them, for the owner to read, and never reads back as a term (kiff/cloud,
 * handlers: draftViewFor, withLines, withTitles, withQuantityOf, withUnits, withUnitGaps; a Card's terms are mandateBody's,
 * which name none of these): on a Card, its lines, and on a revision what it revises and how that reads now; on a grant,
 * its tool's title; on a total or a cap, what its quantity counts and its amount's unit, scale and pending use. Without
 * them set aside, every money draft read from KIFF has a field the allowlist doesn't name, and is refused whatever it
 * holds, the Cards the refusal prescribes included.
 */
// On a grant, KIFF also writes its tool's class and the lowest kind a Card may sign for it (tool_class, kind_floor),
// whether review says what it does and its app (kind_known, app), and whether no rule knows it (kind_unknown); on a
// Card that lowers a kind, the digest of the lines that say so (kinds_said). Each is for the apps to draw, read only:
// read as terms, they made every money draft KIFF showed differ from the Cards its refusal prescribes. Since kiff/cloud#656
// and #664, KIFF also writes on each grant what it does with the grant's calls, for the apps' "may do" row (gate, gate_why,
// gate_else, gate_when, gate_from, gate_limit: KIFF's inForceGrantKeys, pinned there by its own test): read only, and missed here, they made every money draft money_cards again (the
// Eval's Setup chat over the refunds taf, agents run 49720116756). KIFF also writes which of a money grant's openings run
// within the Cards' figures while its gate asks (gate_within), read only, for the Card's lines. And the kinds the person
// may sign it as (kind_choices), from its floor up, for the apps' kind choice: KIFF refuses a draft that carries it.
export const KIFF_SHOWN_ON_CARD = ["lines", "revises", "current", "unchanged", "kinds_said"];
export const KIFF_SHOWN_ON_GRANT = ["title", "tool_class", "kind_floor", "kind_choices", "kind_known", "app", "kind_unknown", "gate", "gate_why", "gate_else", "gate_when", "gate_from", "gate_limit", "gate_within"];
export const KIFF_SHOWN_ON_LINE = ["quantity_of", "unit", "scale", "pending_text", "unit_missing", "unit_words"];

/** A drafted Card without what KIFF writes on it as it shows it (KIFF_SHOWN_*), each where KIFF writes it; anything else as it is. */
export function kiffShownAside(raw: unknown): unknown {
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  const without = (o: Record<string, unknown>, fields: readonly string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !fields.includes(k)));
  const lines = (v: unknown) => (Array.isArray(v) ? v.map((l) => (isObject(l) ? without(l, KIFF_SHOWN_ON_LINE) : l)) : v);
  if (!isObject(raw)) return raw;
  const card = without(raw, KIFF_SHOWN_ON_CARD);
  if (Array.isArray(card.grants)) {
    card.grants = card.grants.map((g) => {
      if (!isObject(g)) return g;
      const grant = without(g, KIFF_SHOWN_ON_GRANT);
      if ("per_action_max" in grant) grant.per_action_max = lines(grant.per_action_max);
      return grant;
    });
  }
  if ("aggregates" in card) card.aggregates = lines(card.aggregates);
  return card;
}

/**
 * The grant fields a draft's money Cards carry that the comparison neither reads as a term (GRANT_FIELDS) nor sets aside as
 * KIFF's own words (KIFF_SHOWN_ON_GRANT), by name only, sorted: what a money_cards refusal logs, so a field KIFF starts
 * writing on its draft view shows by name the first time it refuses a draft, never as a loop. Setting such a field aside
 * instead would fail open: a field the check doesn't read (an opening, a kind) can widen what a Card lets through.
 */
export function unreadGrantFields(cards: readonly unknown[]): string[] {
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  const names = new Set<string>();
  for (const raw of cards) {
    const card = kiffShownAside(raw);
    if (!isObject(card) || !Array.isArray(card.grants)) continue;
    for (const g of card.grants) if (isObject(g)) for (const k of Object.keys(g)) if (!GRANT_FIELDS.has(k)) names.add(k);
  }
  // The keys are the draft's, which the model writes: the log line stays short whatever they are.
  return [...names].sort().slice(0, UNREAD_NAMES_MAX).map((n) => n.slice(0, UNREAD_NAME_LENGTH));
}

/** How many unread names one line logs, and how much of each: the names are the model's, so the line is capped. */
const UNREAD_NAMES_MAX = 10;
const UNREAD_NAME_LENGTH = 40;

/** The fields a money tool's drafted Card may have: the built Cards' own, and a title, which limits nothing. */
const CARD_FIELDS = new Set(["id", "title", "subject", "domain", "grants", "aggregates", "on_exceed"]);
const GRANT_FIELDS = new Set(["action", "opens", "per_action_max"]);
const CAP_FIELDS = new Set(["quantity", "max"]);
const OPENING_FIELDS = new Set(["class", "within"]);
const TOTAL_FIELDS = new Set(["quantity", "limit", "window", "per", "measure", "origin"]);

/**
 * What limits a Card, as one string, the same for the same terms whatever their order; undefined for a Card with a
 * field the allowlist doesn't name, a subject other than `agent`, a domain other than "gateway", an `on_exceed` other
 * than "owner" or "refuse" (unsaid is "owner", as KIFF reads a new Card's), or a total's `measure` other than KIFF's
 * default for its quantity (calls count attempts, amounts count effects).
 */
function limitsKey(raw: unknown, agent: string): string | undefined {
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  const within = (v: unknown, fields: ReadonlySet<string>): v is Record<string, unknown> => isObject(v) && Object.keys(v).every((k) => fields.has(k));
  if (!within(raw, CARD_FIELDS) || raw.subject !== agent || raw.domain !== "gateway") return undefined;
  if (raw.on_exceed !== undefined && (typeof raw.on_exceed !== "string" || !ON_EXCEED.has(raw.on_exceed))) return undefined;
  if (!Array.isArray(raw.grants) || !Array.isArray(raw.aggregates)) return undefined;
  const grants: string[] = [];
  for (const g of raw.grants) {
    if (!within(g, GRANT_FIELDS) || typeof g.action !== "string") return undefined;
    const caps = g.per_action_max === undefined ? [] : g.per_action_max;
    if (!Array.isArray(caps) || !caps.every((c) => within(c, CAP_FIELDS))) return undefined;
    // What the grant opens is part of what limits it: money's alone, or nothing (a money write's call refused unopened).
    const opens = g.opens === undefined ? [] : g.opens;
    // `within` is part of it too: a money opening without it asks every call (kiff/cloud BoundedMoney), so a draft that
    // drops it isn't the Cards the rules give. Only `true` says it: any other value keys as none.
    if (!Array.isArray(opens) || !opens.every((o) => within(o, OPENING_FIELDS) && typeof o.class === "string")) return undefined;
    grants.push(JSON.stringify([fold(g.action), (caps as Array<Record<string, unknown>>).map((c) => JSON.stringify([c.quantity, c.max])).sort(),
      (opens as Array<Record<string, unknown>>).map((o) => `${fold(o.class)}${o.within === true ? "+within" : ""}`).sort()]));
  }
  const totals: string[] = [];
  for (const a of raw.aggregates) {
    if (!within(a, TOTAL_FIELDS) || typeof a.quantity !== "string") return undefined;
    if (a.measure !== undefined && a.measure !== defaultMeasure(a.quantity)) return undefined;
    // Whose total it is counts too: KIFF's count drafted as the owner's would be shown and said as a limit they set.
    if (a.origin !== undefined && a.origin !== "owner" && a.origin !== "guard" && a.origin !== "data") return undefined;
    // KIFF's own count, exactly as KIFF marks it, is KIFF's to place (it adds it on accept): read on neither side. Any
    // other total marked a guard still keys, so a ceiling of another shape is never the Cards the rules give.
    // KIFF's fill from a tool's data likewise (one per object, isKiffsData). Either mark on any other shape still keys.
    if (isKiffsOwn(a)) continue;
    totals.push(JSON.stringify([a.quantity, a.limit, a.window, a.per ?? null, a.origin === "guard" || a.origin === "data" ? a.origin : "owner"]));
  }
  return JSON.stringify([grants.sort(), totals.sort(), raw.on_exceed ?? ON_EXCEED_OWNER]);
}

/**
 * KIFF's own count, never the owner's: KIFF refuses a Card with no total ("a mandate with no aggregate bounds nothing"),
 * so a Card the owner gave no total carries this one, 10,000 calls a day, shown as "KIFF adds it". The reads' Card has
 * it, and so does a held Card whose only figure is each call's: "ask past €5 a refund, refuse past €50 a day" is that
 * Card beside a refused one with the day's €50, since KIFF's Cards are conjunctive (Eval 43975057022, Setup run 3:
 * refused as a count beside the amount, the held Card had no total left, and Coach changed the agreed rule to get out).
 * The figure is KIFF's grammar's guard (KIFF_GUARD), never a copy here.
 */
export const KIFF_COUNT_A_DAY: number = KIFF_GUARD.limit;

/**
 * Whether a total is KIFF's safety ceiling as KIFF marks it (`origin: "guard"`), never the owner's: KIFF takes that mark
 * only on its own count (KIFF_COUNT_A_DAY a calendar day, for no item), so a check that reads the owner's figures skips
 * it. A total with no origin, or any other, is the owner's.
 */
export const isGuard = (a: unknown): boolean => (a as { origin?: unknown } | null)?.origin === "guard";

/**
 * Whether a drafted total is KIFF's safety ceiling in KIFF's own shape: marked `guard`, and a count of KIFF_COUNT_A_DAY a
 * calendar day for no item. A draft's checks read the mark only on that shape: anything else marked `guard` is the owner's
 * figure mis-marked, which KIFF refuses, and the checks answer it as the figure it is, with what to draft instead.
 */
/**
 * KIFF's fill from a tool's own data, exactly as KIFF marks and shapes it (kiff/cloud validateGuard, `origin: "data"`): one
 * call per object, for ever, for the object the tool acts on (one refund per charge). KIFF refuses the mark on any other
 * shape, so a draft never marks its own figure KIFF's; read here only on that shape, it's KIFF's, never a figure the
 * person chose, and never one the built set must carry.
 */
export function isKiffsData(a: unknown): boolean {
  const x = (a ?? {}) as { origin?: unknown; quantity?: unknown; window?: unknown; per?: unknown; limit?: unknown; actions?: unknown };
  return x.origin === "data" && fold(x.quantity) === "count" && fold(x.window) === "lifetime" && x.limit === 1 && !!fold(x.per) && x.actions === undefined;
}

/** A total KIFF set itself, by its mark and shape (kiff/cloud contract.KIFFOrigins: guard, data), never the person's. */
export const isKiffsOwn = (a: unknown): boolean => isKiffsGuard(a) || isKiffsData(a);

export function isKiffsGuard(a: unknown): boolean {
  const x = (a ?? {}) as { quantity?: unknown; window?: unknown; per?: unknown; limit?: unknown };
  return isGuard(a) && fold(x.quantity) === KIFF_GUARD.quantity && fold(x.window) === KIFF_GUARD.window && !fold(x.per) && x.limit === KIFF_GUARD.limit;
}

/**
 * Whether `a` is KIFF's own count on `card`, never a figure of the owner's: a count of KIFF_COUNT_A_DAY a calendar day,
 * for no item, as the only total of a Card that holds what's past it (not one that refuses), and, for each tool the Card
 * covers, another of `cards` covering it with a total on an amount over all items, never one item's (alone, or
 * beside €50 for each customer, 10,000 refunds of €4.99 a day would pass unasked, a sum no one agreed). Without that other Card, the count is a count beside the amount, as before.
 */
export function kiffsOwnCount(cards: readonly unknown[], card: unknown, a: unknown): boolean {
  const c = (card ?? {}) as { grants?: unknown; aggregates?: unknown; on_exceed?: unknown };
  const x = (a ?? {}) as { quantity?: unknown; window?: unknown; per?: unknown; limit?: unknown };
  if (c.on_exceed === "refuse" || !Array.isArray(c.aggregates) || c.aggregates.length !== 1 || c.aggregates[0] !== a) return false;
  if (fold(x.quantity) !== "count" || fold(x.window) !== "calendar_day" || fold(x.per) || x.limit !== KIFF_COUNT_A_DAY) return false;
  const actions = (Array.isArray(c.grants) ? c.grants : []).map((g) => fold((g as { action?: unknown })?.action)).filter(Boolean);
  const bounded = (action: string) => cards.some((o) => {
    const other = (o ?? {}) as { grants?: unknown; aggregates?: unknown };
    return o !== card && Array.isArray(other.grants) && other.grants.some((g) => fold((g as { action?: unknown })?.action) === action) &&
      Array.isArray(other.aggregates) && other.aggregates.some((t) => fold((t as { quantity?: unknown })?.quantity).startsWith("sum(") && !fold((t as { per?: unknown })?.per));
  });
  return actions.length > 0 && actions.every(bounded);
}

/**
 * The suffix planque gives a grant's tools in KIFF when the request names none (`toolKey`): `_` and the first four
 * letters or digits of the grant's id after `grt_`, lowercased. Empty when the id has none.
 */
export function grantSuffix(id: string): string {
  const four = (id.startsWith("grt_") ? id.slice(4) : id).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 4);
  return four ? `_${four}` : "";
}

/** A tool's job and the four letters or digits after it, when its name ends as `toolKey` or `numberedKey` make it. */
function tailOf(name: string): { job: string; four: string } | undefined {
  const m = /^(.+)_([a-z0-9]{4})(\d{0,2})$/.exec(name);
  return m && !(m[3] && Number(m[3]) < 2) ? { job: m[1]!, four: m[2]! } : undefined;
}

/**
 * The connection's own tools among the taf's when `tool` isn't that connection's (kiff/tafs: the phone's retest, 18
 * Nov): a taf switched to a new connection of the same app keeps the old one's tools too. A tool ending as planque
 * names a connection's tools (`toolKey`, `numberedKey`) is the connection whose suffix it ends in, so one that doesn't
 * end in `grant`'s is another's, whatever tools the taf keeps (none of the connection's own, maybe). A tool named
 * without a suffix is another's only when a tool of its job ends in `grant`'s. Undefined when it may be the connection's.
 */
export function anotherConnectionsTool(tool: string, grant: string, tools: readonly string[]): string[] | undefined {
  const suffix = grantSuffix(grant);
  if (!suffix || jobOf(tool, suffix)) return undefined;
  const own = tools.filter((t) => jobOf(t, suffix));
  if (tailOf(tool)) return own;
  return own.some((t) => tailOf(t)?.job === tool) ? own : undefined;
}

/**
 * Whether `tool`, named as `grant`'s, can't be told by its name from another connection's that shares `grant`'s four
 * letters or digits. planque numbers a tool (`numberedKey`, `…_driv2`) only when another connection already holds that
 * job with the same four, so two connections then end in the same suffix: a numbered name is one of them, and so is a
 * name whose numbered twin is among `tools`. Only planque's list for the connection says whose it is (`grantTools`).
 *
 * Accepted, not caught: a plain name whose numbered twin isn't among `tools`. Coach's `taf_dial` passes the taf's own
 * tools, so a taf that holds only `x_driv` (connection A's) while naming connection B, which shares A's four and holds
 * `x_driv2`, has `x_driv` taken as B's, and the read or write goes through A. Telling them apart needs the account's
 * other connections, and Coach's call has no session planque takes to list them. Both connections are the same
 * account's, and grant ids are 12 random characters, so two of the same app sharing four is about 1 in 1.7 million.
 * The app's dial reads planque's list and is exact.
 */
export function twinnedName(tool: string, grant: string, tools: readonly string[]): boolean {
  const suffix = grantSuffix(grant);
  if (!suffix) return false;
  const m = new RegExp(`^(.+)${suffix}(\\d{0,2})$`).exec(tool);
  if (!m) return false;
  if (m[2]) return true;
  const twin = new RegExp(`^${m[1]!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${suffix}(\\d{1,2})$`);
  return tools.some((t) => { const n = twin.exec(t); return !!n && Number(n[1]) >= 2; });
}

/** The suffix a tool's name ends in when planque named it for a connection (`_` and four letters or digits), else undefined. */
export function connectionTail(tool: string): string | undefined {
  const t = tailOf(tool);
  return t ? `_${t.four}` : undefined;
}

/**
 * The same job as tool on the taf's other connections: tools whose name ends in another connection's four letters or
 * digits, with the same job before them (`list_client_invoices_aaa1` → `list_client_invoices_bbb2`). None for a tool
 * whose name carries no connection.
 */
export function sameJobElsewhere(tool: string, tools: readonly string[]): string[] {
  const t = tailOf(tool);
  if (!t) return [];
  return [...new Set(tools.filter((x) => { const o = tailOf(x); return !!o && o.job === t.job && o.four !== t.four; }))];
}

/**
 * The connections a tool's job has among the taf's tools, by the suffix their tools end in, with each one's tools:
 * two or more when the taf has that app twice, so a read named without its connection could be either.
 */
export function connectionsOfJob(tool: string, tools: readonly string[]): Map<string, string[]> {
  const job = tailOf(tool)?.job;
  const out = new Map<string, string[]>();
  if (!job) return out;
  const fours = new Set(tools.map(tailOf).filter((t) => t?.job === job).map((t) => t!.four));
  for (const four of fours) out.set(four, tools.filter((t) => tailOf(t)?.four === four));
  return out;
}

/**
 * The job name in KIFF's name for a tool, with this grant's suffix off: `<job><suffix>` (`toolKey`), or
 * `<job><suffix><n>` for n from 2 when that was taken (`numberedKey`). planque cuts the job to 59 characters, less
 * n's digits, so a job cut exactly there covers a rule that starts with it; any other covers only itself.
 */
function jobOf(name: string, suffix: string): { covers: (rule: string) => boolean } | undefined {
  if (!suffix) return undefined;
  const m = new RegExp(`^(.+)${suffix}(\\d{0,2})$`).exec(name);
  if (!m || (m[2] && Number(m[2]) < 2)) return undefined;
  const job = m[1]!;
  const cut = job.length === 59 - m[2]!.length;
  return { covers: (rule) => rule === job || (cut && rule.length > job.length && rule.startsWith(job)) };
}

/** A figure on the Cards: `per` is "" on each call's and on a total over all items, else folded. */
interface Figure { quantity: string; window: string; per: string; limit: number; unit?: string; scale?: number }

/** An agreed figure and a drafted one are the same limit: the same quantity, window and per (folded). */
const sameFigure = (l: AgreedLimit, f: { quantity: string; window: string; per: string }) =>
  l.quantity === f.quantity && l.window === f.window && fold(l.per) === f.per;

/** A Card figure's unit and scale, as KIFF wrote them beside it (`unit: "EUR"`, `scale: 2`), when it wrote them. */
function unitOn(f: { unit?: unknown; scale?: unknown }): { unit?: string; scale?: number } {
  return { ...(typeof f.unit === "string" ? { unit: f.unit } : {}), ...(typeof f.scale === "number" ? { scale: f.scale } : {}) };
}

/** A money figure's currency, as the Card that holds it says: its `unit`, and the `scale` its figure is in when given. */


/**
 * The figures the Cards set on one tool (its KIFF name, folded): each call's, from its grants' `per_action_max`, the
 * day's totals, from the Cards' `aggregates` with `window: calendar_day` and no `per`, and the totals for each item,
 * from those with a `per`, in the window they name (a total for each recipient or customer is another total, never
 * the day's). Quantities are as written, trimmed, never folded further, so
 * `sum( amount )` is another quantity than `sum(amount)`. A figure that isn't a number is read as -1, which no
 * agreed figure equals.
 */
function figuresOn(cards: readonly unknown[], name: string): Figure[] {
  const out: Figure[] = [];
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : -1);
  const trim = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  for (const raw of cards) {
    const card = raw as { grants?: unknown; aggregates?: unknown };
    const grants = (Array.isArray(card.grants) ? card.grants : []) as Array<{ action?: unknown; per_action_max?: unknown }>;
    const mine = grants.filter((g) => fold(g.action) === name);
    if (!mine.length) continue;
    for (const g of mine) {
      for (const m of (Array.isArray(g.per_action_max) ? g.per_action_max : []) as Array<{ quantity?: unknown; max?: unknown; unit?: unknown; scale?: unknown }>) {
        out.push({ quantity: trim(m.quantity), window: "call", per: "", limit: num(m.max), ...unitOn(m) });
      }
    }
    for (const a of (Array.isArray(card.aggregates) ? card.aggregates : []) as Array<{ quantity?: unknown; window?: unknown; per?: unknown; limit?: unknown; unit?: unknown; scale?: unknown }>) {
      if (kiffsOwnCount(cards, card, a)) continue;
      if (fold(a.per)) out.push({ quantity: trim(a.quantity), window: fold(a.window), per: fold(a.per), limit: num(a.limit), ...unitOn(a) });
      else if (fold(a.window) === "calendar_day") out.push({ quantity: trim(a.quantity), window: "calendar_day", per: "", limit: num(a.limit), ...unitOn(a) });
    }
  }
  return out;
}

/** A figure a Card adds on a tool the rules don't name: its quantity, its window as the Card writes it, its per ("" for none), and its limit. */
export interface UnnamedFigure { tool: string; quantity: string; window: string; per: string; limit: number }

/**
 * The figures the Cards add that the agreed rules don't name: on a tool with a rule, figures or none, each call's or a total
 * over any window (a day's, an hour's, a week's, a lifetime's) on a quantity and window the rule doesn't give. Refused at
 * Approve (Eval 43927756622: after a refused draft, Coach signed a rolling hour's €50 on refunds beside the agreed €5 a
 * refund and €50 a day, and held past it where the rules said refuse). A total for each item (`per`) is named by a figure
 * with the same quantity, window and per, on any rule with figures: a per total the rule doesn't give is unnamed. Not named: a count of 0 (each call asks) where the rule asks each time, and KIFF's own count (kiffsOwnCount). The tool is named as the connection
 * titles it.
 */
export function rulesUnnamedFigures(grants: readonly ApprovalGrant[], cards: readonly unknown[], rules: readonly AgreedRule[]): UnnamedFigure[] {
  const out: UnnamedFigure[] = [];
  for (const g of grants) {
    for (const t of g.request.tools ?? []) {
      const name = fold(t.name || t.tool);
      if (!name || isCheckoutPay(t) || moneyLookup(t, cards, name)) continue;
      // The rule as rulesMismatch finds it (ruleOf): a managed app's `tool` is its connector's id, which no rule names.
      const rule = ruleOf(t, grantSuffix(g.id), rules);
      // A write's rule with no figure names none: any figure a Card adds on it is one the owner never agreed (a write agreed
      // as `{over: "refuse"}` drafted with a count of 5 a day was signed). A read's figureless rule leaves its count to KIFF
      // (readsCountDropped); no rule at all is rulesMismatch's.
      if (!rule || (!rule.limits && (t.read_only || t.setup_reads))) continue;
      const limits = rule.limits ?? [];
      // On a figureless write, KIFF's own ceiling exactly as KIFF marks it (isKiffsGuard) is KIFF's, never a figure of the
      // owner's: KIFF adds it on accept, so refusing it would have Coach drop what KIFF puts back.
      // A count of 0 asks before every call: it's the owner's only where their rule asks each time. On a rule that runs within
      // its figures and asks past them, it turns every call into an ask (bench 05, 20 Dec: "refund up to €5 on your own" got
      // a count of 0 a day beside its €5, and KIFF served "asks", never "limits", since a total of 0 never bounds money).
      const asksEach = gatesOf(rule)[0]?.gate === "gate_ask_each";
      for (const f of figuresInAnyWindow(cards, name, !rule.limits)) {
        if (f.quantity === "count" && f.limit === 0 && asksEach) continue;
        if (!limits.some((l) => sameFigure(l, f))) {
          out.push({ tool: t.title || t.name || t.tool || name, ...f });
        }
      }
    }
  }
  return out;
}

/**
 * The figures the Cards set on one tool (its KIFF name, folded), in every window: each call's, from its grants'
 * `per_action_max` (`call`), and each total from the Cards' `aggregates`, in the window it names, folded (`calendar_day`,
 * `rolling_1h`, `lifetime`…; none written reads as ""), with its `per`, folded. Quantities as `figuresOn` reads them.
 */
function figuresInAnyWindow(cards: readonly unknown[], name: string, skipGuard = false): Figure[] {
  const out: Figure[] = figuresOn(cards, name).filter((f) => f.window === "call");
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : -1);
  const trim = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  for (const raw of cards) {
    const card = raw as { grants?: unknown; aggregates?: unknown };
    const grants = (Array.isArray(card.grants) ? card.grants : []) as Array<{ action?: unknown }>;
    if (!grants.some((g) => fold(g.action) === name)) continue;
    for (const a of (Array.isArray(card.aggregates) ? card.aggregates : []) as Array<{ quantity?: unknown; window?: unknown; per?: unknown; limit?: unknown }>) {
      if (kiffsOwnCount(cards, card, a) || (skipGuard && isKiffsGuard(a))) continue;
      out.push({ quantity: trim(a.quantity), window: fold(a.window), per: fold(a.per), limit: num(a.limit) });
    }
  }
  return out;
}

/**
 * The agreed figures the notice's words don't say: each limit whose number, in the Card's units or in major units (a
 * hundredth, as cents are of euros), the notice's text doesn't write. The owner agrees to the words they read, so a figure
 * the words leave out was never agreed (Eval 44765665210: invoices-3's notice said "a draft invoice for each one", and the
 * Card held 10 a day and 1 per order). Numbers are read in digits, with either `,` or `.` as the decimal mark and spaces,
 * dots or commas between thousands, so "€5", "5,00 €" and "1.000" are all found; and 1 as a word only where ONE_PER
 * reads it. Any other figure written as a word isn't found, and Coach shows it again in digits: unsure is unsaid.
 */
export function rulesUnsaid(rules: readonly AgreedRule[], text: string): string[] {
  const said = numbersIn(text);
  const folded = text.normalize("NFC").toLowerCase();
  if (ONE_PER.some((re) => re.test(folded))) said.add(1);
  const out: string[] = [];
  for (const r of rules) {
    for (const l of r.limits ?? []) {
      // Only an amount is said in major units for its cents: "2 orders a day" never says a count of 200.
      if (!said.has(l.limit) && !(l.quantity.trim().toLowerCase().startsWith("sum(") && said.has(l.limit / 100))) out.push(`${r.tool} ${l.quantity} ${l.window} ${l.limit}${l.per ? ` per ${l.per}` : ""}`);
    }
  }
  return out;
}

/** A figure in the agreed rules that the owner's own words never name: its tool, as the rule names it, and the figure. */
export interface UnspokenFigure { tool: string; figure: string }

/**
 * The agreed figures the owner's own words never name, by what each does: a figure that lets calls run unasked, or lets
 * more through before a refusal, is the person's own number (Coach writes no figure of its own). Bench 16, 20 Dec: Coach's
 * own "200 a day" on the browser's reads, the same in its rules, its Cards and its notice, was signed, since every other
 * figure check compares Coach's drafts with each other. Never refused: KIFF's own count; a count of 0, which asks before
 * every call; and a count that only refuses, beside a figure of the person's own on the same rule, so never the only bound
 * on money (the purchase skill's "one refund per payment", which the notice states and the person agrees). Numbers are
 * read as rulesUnsaid reads them, in each of the owner's messages, an amount in cents as its major units too.
 *
 * One figure of Coach's is never refused: a money day total it proposes where nothing else bounds the tool's volume, which
 * the person reads on the notice (rulesUnsaid), agrees and signs, so it is theirs. Only a sum of the tool's own amount, as
 * KIFF names its argument (`amounts`, moneyAmountsOf), over the calendar day, held for the person past it. A tool acting on
 * one item of its own (a refund on a charge) gets one too: money runs on its own only inside a total the person signed
 * (the owner's rule), and one refund per payment only refuses. A sum of another field bounds that field, never the money.
 * Never in place of the person's own: any figure they wrote that isn't one of the rule's limits refuses it.
 */
export function figuresUnspoken(rules: readonly AgreedRule[], wrote: readonly string[], amounts: ReadonlyMap<string, string> = new Map()): UnspokenFigure[] {
  const said = new Set<number>();
  // A count is said only by a number its words don't write as money: "€5 a refund" never says "5 refunds a day" (bench 06).
  const counted = new Set<number>();
  for (const w of wrote) {
    for (const n of numbersIn(w)) said.add(n);
    for (const f of numbersWritten(w)) if (f.money === "plain") for (const v of f.values) counted.add(v);
    if (ONE_PER.some((re) => re.test(w.normalize("NFC").toLowerCase()))) { said.add(1); counted.add(1); }
  }
  // Only an amount is read in cents as its major units too: a count of 200 is never the "2" of "2 orders a day" (bench 16).
  const spoken = (l: AgreedLimit) => (l.quantity.trim().toLowerCase().startsWith("sum(") ? said.has(l.limit) || said.has(l.limit / 100) : counted.has(l.limit));
  const kiffs = (l: AgreedLimit) => l.quantity === "count" && l.window === "calendar_day" && !l.per && l.limit === KIFF_COUNT_A_DAY;
  // Each figure the person wrote, money or not ("at most 100 a day" names no currency): a proposal never stands in place
  // of one. A clock time is no figure (numbersWritten blanks it).
  const moneyWritten = wrote.flatMap((w) => numbersWritten(w).map((f) => f.values));
  const proposed = (r: AgreedRule, l: AgreedLimit) => {
    // Only where every figure the person wrote is one of the rule's own limits (a sum in minor or major units, a count as
    // written): "at most €100 a day" or "at most 100 a day" with a drafted €500 is refused, never read as a proposal. A
    // figure written for anything else refuses it too, and Coach asks.
    const carried = (v: number) => (r.limits ?? []).some((o) => o.limit === v || (o.quantity.trim().toLowerCase().startsWith("sum(") && o.limit / 100 === v));
    if (!moneyWritten.every((values) => values.some(carried))) return false;
    const amount = amounts.get(r.tool.trim().toLowerCase());
    // Over the whole day, never for each item: a sum per item is never the person's whole-day bound.
    return !!amount && l.quantity.replace(/\s+/g, "").toLowerCase() === `sum(${amount})` && l.window === "calendar_day"
      && (l.over ?? r.over) === "ask" && !l.per;
  };
  const out: UnspokenFigure[] = [];
  for (const r of rules) {
    const limits = r.limits ?? [];
    for (const l of limits) {
      if (kiffs(l) || spoken(l) || (l.quantity === "count" && l.limit === 0) || proposed(r, l)) continue;
      // Only a count for each item (one refund per payment) restricts beside the person's figure: a count a day is a
      // total of its own, the person's to give (bench 06).
      const restricts = l.quantity === "count" && !!l.per && (l.over ?? r.over) === "refuse"
        && limits.some((o) => o !== l && o.limit > 0 && !kiffs(o) && spoken(o));
      if (restricts) continue;
      out.push({ tool: r.tool, figure: `${l.limit} on ${l.quantity}, ${l.window}${l.per ? ` for each ${l.per}` : ""}` });
    }
  }
  return out;
}

/**
 * "One" where it can't be an article, in the languages that have such a word, and their words for "each" or "per" after
 * it, as a notice says a limit of 1 for each item ("one invoice per order", "één factuur per bestelling"). The word for
 * one counts only with its own language's per word at most three words after it. Articles never count ("a", "un",
 * "una", "ein", "een", "um"…: "una factura enviada por correo" says no limit), nor a per word that is mostly a
 * preposition ("na", "za", "je"): those languages write 1 in digits, as draft-the-card says. A pair from two languages
 * isn't read as one either.
 */
const ONE_PER_WORDS: Record<string, { one: string[]; per: string[] }> = {
  en: { one: ["one"], per: ["per", "each", "every", "for each", "for every"] },
  de: { one: ["eins"], per: ["pro", "für jede", "für jeden", "für jedes", "jede", "jeden", "jedes"] },
  nl: { one: ["één"], per: ["per", "voor elke", "voor ieder", "voor iedere", "elke", "iedere"] },
  pl: { one: ["jeden", "jedna", "jedno", "jedną"], per: ["dla każdego", "dla każdej", "każdy", "każda", "każde", "każdego", "każdej"] },
};
const alt = (words: readonly string[]) => words.map((w) => w.replace(/ /g, "\\s+")).sort((a, b) => b.length - a.length).join("|");
const ONE_PER = Object.values(ONE_PER_WORDS).map(({ one, per }) =>
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${alt(one)})(?:\\s+[\\p{L}\\p{N}'’-]+){0,3}?\\s+(?:${alt(per)})(?![\\p{L}\\p{N}])`, "u"));

/** Every number the text writes, read each way its separators allow. */
function numbersIn(text: string): Set<number> {
  const out = new Set<number>();
  for (const m of text.matchAll(/\d(?:[\d\s.,\u00a0\u202f']*\d)?/g)) {
    const raw = m[0].replace(/[\s\u00a0\u202f']/g, "");
    const add = (s: string) => { const n = Number(s); if (Number.isFinite(n)) out.add(n); };
    // The last , or . as a decimal mark, the others between thousands; or every separator between thousands.
    const last = Math.max(raw.lastIndexOf(","), raw.lastIndexOf("."));
    if (last >= 0) add(raw.slice(0, last).replace(/[.,]/g, "") + "." + raw.slice(last + 1));
    add(raw.replace(/[.,]/g, ""));
  }
  return out;
}

/**
 * The first tool an agreed connection line names that the grants don't pin: the line says the connection keeps it, so the
 * tool, matched by planque's name before KIFF's suffix as rulesMismatch does, must carry a pinned value
 * (`fixed_arguments`) in every grant that has it, and one must. A line naming no tool, or a tool no grant has, isn't held by any
 * connection either. undefined when every line is pinned, or there are none (a notice from before lines).
 */
export function unpinnedConnection(grants: readonly ApprovalGrant[], lines: readonly ConnectionLine[]): { line: string; tool: string; title: string } | undefined {
  for (const line of lines) {
    if (line.tools.length === 0) return { line: line.text, tool: "", title: line.text };
    for (const tool of line.tools) {
      const want = fold(tool);
      // Every grant's entry for the tool is pinned, and there is one: a pin on another app's tool of the same name holds nothing here.
      const entries = grants.flatMap((g) => (g.request?.tools ?? []).filter((t) => {
        const name = fold(t.tool ?? t.name);
        return name === want || name.startsWith(want + "_");
      }));
      const pinned = entries.length > 0 && entries.every((t) => t.fixed_arguments !== null && typeof t.fixed_arguments === "object" && Object.keys(t.fixed_arguments).length > 0);
      if (!pinned) return { line: line.text, tool, title: entries.find((t) => t.title)?.title ?? tool };
    }
  }
  return undefined;
}

/** The gate words tafs cloud adds to a rules notice, in the owner's language (words/*.ts `gate_*`, `window_words`). */
export interface GateWords {
  gate_ask_each: string; gate_waits_past: string; gate_refused_past: string; gate_never: string; gate_within: string; gate_goes_ahead: string;
  gate_waits_past_figure: (figure: string) => string; gate_refused_past_figure: (figure: string) => string; gate_delivers_to: (address: string) => string; gate_each: string;
  window_words: Record<string, { each: string }>;
}

/** One gate of a rule: how it goes with every call, or past one of its figures (that limit, as agreed). */
export type Gate = { gate: "gate_ask_each" | "gate_never" | "gate_within" | "gate_goes_ahead" } | { gate: "gate_waits_past" | "gate_refused_past"; limit: AgreedLimit };

/**
 * What a rule's data does with each call, as the owner reads it (design (A), Setup Eval runs 22 and 23: the agreed notice's
 * words left out an ask its data held). From the rule as parsed, never from any words: asks each call (asksEachTime), refused
 * outright (no figure, over refuse), or goes ahead within its figures, then waits for the owner or is refused past each one.
 */
export function gatesOf(rule: AgreedRule, kiffAsks = false): Gate[] {
  // A call KIFF asks for every time, whatever its rule (`kiffAsks`: a read KIFF classes money, or a browser's fill and
  // click, from KIFF's own class, never the tool's name; approval.ts moneyLookupsOff, browseOpensOff).
  if (kiffAsks) return [{ gate: "gate_ask_each" }];
  // A checkout pay whose rule asks holds every purchase for the owner (its purchase rule's mode: KIFF asks before each pay),
  // within its figures too: it's said first, and only a figure past which a purchase is refused follows. Never "within these
  // limits, it goes ahead" on a pay that asks (3.4's read-back, 20 Dec: the notice said both), nor "goes ahead" on one whose
  // only figure was KIFF's own count: purchaseOf asks each time on it all the same (payAsksEachTime).
  if (isCheckoutPay({ tool: rule.tool }) && payAsksEachTime(rule)) {
    const limits = rule.limits ?? [];
    return [{ gate: "gate_ask_each" }, ...limits.filter((l) => (l.over ?? rule.over) === "refuse").map((limit): Gate => ({ gate: "gate_refused_past", limit }))];
  }
  // Only KIFF's own count, which the parser dropped (tafs#3811): the call goes ahead, and the owner set no figure to name.
  if (kiffsCountOnly.has(rule)) return [{ gate: "gate_goes_ahead" }];
  if (asksEachTime(rule)) return [{ gate: "gate_ask_each" }];
  const limits = rule.limits ?? [];
  // A count of 0 that asks ("0 a day, asked") asks before every call, whatever else the rule holds: it's said first, and only a
  // figure past which it's refused follows ("Past €50 a day, it's refused"). Never "Past 0 a day, it waits for you".
  if (limits.some((l) => fold(l.quantity) === "count" && l.limit === 0 && (l.over ?? rule.over) === "ask")) {
    return [{ gate: "gate_ask_each" }, ...limits.filter((l) => (l.over ?? rule.over) === "refuse").map((limit): Gate => ({ gate: "gate_refused_past", limit }))];
  }
  // No figure: its Card holds the call with KIFF's own count alone, so it runs (`over` says what happens past a figure, and
  // there is none). Never "Never allowed." on a read that runs (the read in notice-rows' test).
  if (!limits.length) return [{ gate: "gate_goes_ahead" }];
  // A count of 0 refused: no call is ever allowed.
  if (limits.some((l) => fold(l.quantity) === "count" && l.limit === 0 && (l.over ?? rule.over) === "refuse")) return [{ gate: "gate_never" }];
  return [{ gate: "gate_within" }, ...limits.map((limit): Gate => ({ gate: (limit.over ?? rule.over) === "ask" ? "gate_waits_past" : "gate_refused_past", limit }))];
}

/** KIFF's own guard as a limit, matched whole: a count of KIFF_COUNT_A_DAY a calendar day, kept per nothing. */
function isKiffsGuardFigure(l: AgreedLimit): boolean {
  return l.quantity.trim().toLowerCase() === "count" && l.window === "calendar_day" && l.per === undefined && l.limit === KIFF_COUNT_A_DAY;
}

/**
 * A gate in words. Past a figure, the figure and its window are named from the limit's data ("Past €5 each, it waits for
 * you."), so two limits never read alike: an amount in the rule's currency (`money`), a count as its number, then the
 * window's word. A limit whose window has no word, kept per something (`per`), or KIFF's own guard, reads "Past this limit".
 */
export function gateWords(g: Gate, words: GateWords, currency: string | undefined, money: (minor: number, unit: string | undefined) => string): string {
  if (!("limit" in g)) return words[g.gate];
  const l = g.limit;
  const when = l.window === "call" ? words.gate_each : words.window_words[l.window]?.each;
  const amount = l.quantity.startsWith("sum(");
  // A limit kept per something (`per`: an order, a customer) has no word for what it's kept per, so it names no figure:
  // "Past 1 in total" for one per order would promise the owner less than the Card holds. And KIFF's own guard, matched
  // whole (a count, KIFF_COUNT_A_DAY, a calendar day, per nothing), is never drawn as a figure on any rule: with no grants, a read can't be told from a write here, so served, recorded and checked
  // text agree by construction. An owner's own 10,000 a day on a write is still said in Coach's words (rules_unsaid).
  if (!when || (amount && !currency) || l.per !== undefined || isKiffsGuardFigure(l)) return words[g.gate];
  const figure = `${amount ? money(l.limit, currency) : String(l.limit)} ${when}`;
  return g.gate === "gate_waits_past" ? words.gate_waits_past_figure(figure) : words.gate_refused_past_figure(figure);
}

/**
 * A rules notice with each rule's gate said by tafs cloud, from its data, in the text the owner reads, so the words they agree
 * to always say what the Cards will hold. Coach's text is kept. Every gate is named by its tool's title (`titles`, else its
 * name). A rule whose line (the notice's `lines`, by its tool) is in the text gets its gate right after that line; any other
 * gets its own line at the end, since Setup's notices carry no lines today. Placed by exact text, never by reading what any words mean; a gate
 * already said there isn't said twice. Unchanged with no rules or no text.
 */
export function withGateWords(notice: Record<string, unknown>, words: GateWords, money: (minor: number, unit: string | undefined) => string, titles?: ReadonlyMap<string, string>, kiffAsks?: ReadonlySet<string>, untold?: ReadonlySet<string>, deliverTo?: CardAddress, rowsFor?: ReadonlySet<string>): Record<string, unknown> {
  const rules = rulesOf(notice);
  if (!rules?.length || typeof notice.text !== "string") return notice;
  const givenText = notice.text;
  const fold = (t: unknown) => (typeof t === "string" ? t.trim().toLowerCase() : "");
  const lines = (Array.isArray(notice.lines) ? notice.lines : []) as Array<{ text?: unknown; tools?: unknown }>;
  const given = (Array.isArray(notice.rules) ? notice.rules : []) as Array<{ tool?: unknown; currency?: unknown }>;
  const named = (tool: string) => toolNamed(tool, titles);
  // Each rule's gate words, grouped by the line they follow (the rule's line in the text, else none: its own line at the end).
  const byLine = new Map<string, string[]>();
  const alone: string[] = [];
  // Gate sentences to take out, each exactly as tafs cloud words it (Coach's text may hold it already, as its skill writes it).
  const unsay: string[] = [];
  for (const r of rules) {
    // A rule KIFF's served rows state, agreed over those rows (TAFS_NOTICE_ROWS, rows_digest matched at the Agree): the person
    // reads one wording, KIFF's, the one signed, never tafs cloud's sentence beside it (2.7, one wording source). Its sentence
    // is neither added nor kept, by exact text under any name the tool goes by.
    if (rowsFor?.has(fold(r.tool))) {
      const said = gateLine(r, given, words, money, kiffAsks ?? new Set());
      unsay.push(...toolNames(r.tool, titles).map((n) => `${n}: ${said}`));
      continue;
    }
    // A tool whose gate the text already says, under any name it goes by (its title or its own name), isn't said again: the
    // stored notice holds the line Approve checked (gatesUnsaid), which may name it otherwise than this read can.
    if (toolNames(r.tool, titles).some((n) => givenText.includes(`${n}: `))) continue;
    // Every rule is said, from its data alone (option 3): a rule KIFF asks for on every call says so because its data does,
    // which Approve holds it to (approval.ts rules_kiff_asks), never by a word override one reader has and another hasn't.
    // A rule that only goes ahead is left unsaid (as tafs cloud served it before option 3): no reader here knows KIFF's
    // classes, so "goes ahead without asking you" could be untrue of a read KIFF asks about every time, and silence promises
    // no asking. Approve, which reads KIFF's classes, still demands "asks you before each use" where KIFF asks.
    if (onlyGoesAhead(r, kiffAsks ?? new Set())) continue;
    // A tool KIFF may ask about on every call but whose class couldn't be read (`untold`): its gate is left unsaid, never guessed
    // (agreed-asks.ts); the notice is then served with no Agree under it (handler.ts withLine).
    if (untold?.has(fold(r.tool))) continue;
    const said = gateLine(r, given, words, money, kiffAsks ?? new Set());
    const line = lines.find((l) => typeof l.text === "string" && l.text.trim() && Array.isArray(l.tools) && l.tools.some((t) => fold(t) === fold(r.tool)));
    const anchor = line ? (line.text as string).trim() : "";
    // Every gate names its tool, so where it lands can never make it read as another tool's (a line Coach mapped to the
    // wrong tool, or one about several).
    const own = `${named(r.tool)}: ${said}`;
    if (anchor && notice.text.includes(anchor)) byLine.set(anchor, [...(byLine.get(anchor) ?? []), own]);
    else alone.push(anchor ? `${anchor} ${own}` : own);
  }
  // The address a checkout pay delivers to, where the rule names none: the person's one saved address (deliverTo, the one the
  // built set fills, approval.ts savedAddress), written by tafs cloud on the pay's line, after its gate, so the person agrees
  // to where purchases go by the notice and Coach never words it (bench 16, 21 Dec). An address the rule names is the
  // person's own words, which the notice writes itself (payLineOffOf).
  // An address the rule names (the person's typed words) is written the same way, unless Coach's own pay line already says
  // it, by the very rule the pay line's check reads (addressLineOf over the pay's lines, payLineOffOf): the person agrees to
  // where purchases go, Coach never has to word it, and the two never disagree on whether it's said.
  const payLines = lines.filter((l) => { const tools = Array.isArray(l.tools) ? l.tools.filter((t): t is string => typeof t === "string" && t.trim() !== "") : []; return !tools.length || tools.some((t) => isCheckoutPay({ tool: t })); })
    .map((l) => (typeof l.text === "string" ? l.text : ""));
  // No lines of its own: the text is its one line, as the check reads it.
  if (!lines.length) payLines.push(givenText);
  for (const r of rules) {
    if (!isCheckoutPay({ tool: r.tool })) continue;
    const to = r.deliver_to ?? deliverTo;
    if (!to) continue;
    if (r.deliver_to && !("missing" in addressLineOf(r.deliver_to, payLines))) continue;
    const line = lines.find((l) => typeof l.text === "string" && l.text.trim() && Array.isArray(l.tools) && l.tools.some((t) => fold(t) === fold(r.tool)));
    const anchor = line ? (line.text as string).trim() : "";
    const own = `${named(r.tool)}: ${words.gate_delivers_to(addressWords(to))}`;
    if (anchor && notice.text.includes(anchor)) byLine.set(anchor, [...(byLine.get(anchor) ?? []), own]);
    else alone.push(anchor ? `${anchor} ${own}` : own);
  }
  let text = notice.text;
  for (const [anchor, owns] of byLine) {
    const end = text.indexOf(anchor) + anchor.length;
    const said = owns.join(" ");
    // Already said right after its line: never twice.
    if (text.slice(end).trimStart().startsWith(said)) continue;
    text = `${text.slice(0, end)} ${said}${text.slice(end)}`;
  }
  for (const own of alone) if (!text.includes(own)) text = `${text.trimEnd()}\n${own}`;
  for (const own of unsay) {
    if (text.includes(`\n${own}`)) text = text.replace(`\n${own}`, "");
    else if (text.includes(` ${own}`)) text = text.replace(` ${own}`, "");
    else if (text.startsWith(own)) text = text.slice(own.length).replace(/^\n/, "");
  }
  return text === notice.text ? notice : { ...notice, text };
}

/** A tool as a gate line names it: its title (KIFF's, `titles`), else its own name in words ("read_charge" → "Read charge"). */
export function toolNamed(tool: string, titles?: ReadonlyMap<string, string>): string {
  const words = tool.replace(/_/g, " ");
  // A name written all in capitals ("OUTLOOK_QUERY_EMAILS", as some catalogs name tools) reads as a sentence, never shouted.
  const plain = /\p{Lu}/u.test(words) && !/\p{Ll}/u.test(words) ? words.toLowerCase() : words;
  return titles?.get(tool) ?? plain.replace(/^./, (c) => c.toUpperCase());
}

/**
 * The title an agreed notice gives a rule, as the owner read it ("Cherche les nouveaux e-mails…"), or none: what a refusal's
 * words name it by, so the owner recognizes the rule they agreed, never a catalog title in another language. A title two
 * rules share is none, so the words never name one rule by what also reads as another. Only a refusal's note takes it: a
 * gate line names its tool by its own words (toolNamed), never by Coach's title.
 */
export function ruleTitle(notice: Record<string, unknown> | undefined, tool: string): string | undefined {
  const fold = (t: unknown) => (typeof t === "string" ? t.trim().toLowerCase() : "");
  const given = (Array.isArray(notice?.rules) ? notice.rules : []) as Array<{ tool?: unknown; title?: unknown }>;
  const title = given.find((r) => fold(r?.tool) === fold(tool))?.title;
  if (typeof title !== "string" || !showsWords(title) || title.trim().length > 120) return undefined;
  return given.filter((r) => fold(r?.title) === fold(title)).length === 1 ? title.trim() : undefined;
}

/** Every name a gate line may give a tool: its title and its own name in words (toolNamed with and without the titles). */
function toolNames(tool: string, titles?: ReadonlyMap<string, string>): string[] {
  return [...new Set([toolNamed(tool, titles), toolNamed(tool)])];
}

/** Whether a rule's only gate is "goes ahead" (no figure, no ask), KIFF's asking for its tool aside (`kiffAsks`). */
function onlyGoesAhead(r: AgreedRule, kiffAsks: ReadonlySet<string>): boolean {
  return gatesOf(r, kiffAsks.has(r.tool.trim().toLowerCase())).every((g) => g.gate === "gate_goes_ahead");
}

/** A rule's gate sentences, each said once (two figures that can't be named, with no currency, would read alike twice). */
function gateLine(r: AgreedRule, given: ReadonlyArray<{ tool?: unknown; currency?: unknown }>, words: GateWords, money: (minor: number, unit: string | undefined) => string, kiffAsks: ReadonlySet<string>): string {
  const fold = (t: unknown) => (typeof t === "string" ? t.trim().toLowerCase() : "");
  const cur = given.find((g) => fold(g.tool) === fold(r.tool))?.currency;
  return [...new Set(gatesOf(r, kiffAsks.has(fold(r.tool))).map((g) => gateWords(g, words, typeof cur === "string" ? cur.toUpperCase() : undefined, money)))].join(" ");
}

/**
 * The gate lines a rules notice's text must hold and doesn't, exactly as tafs cloud words them (`Name: gate.`), each from
 * its rule's data and KIFF's class alone (gatesOf), in the words given (the notice's language). A line counts as said only
 * when the text holds it word for word, under any name the tool goes by: never by what Coach's words mean. Approve refuses
 * a draft whose agreed notice lacks any (approval.ts rules_gates_unsaid), so no Card is signed on rules whose words left a
 * gate out (Setup Eval runs 22 and 23). None with no rules or no text.
 */
export function gatesUnsaid(notice: Record<string, unknown>, words: GateWords, money: (minor: number, unit: string | undefined) => string, titles?: ReadonlyMap<string, string>, kiffAsks: ReadonlySet<string> = new Set(), parsed?: readonly AgreedRule[]): string[] {
  // The rules as Approve reads them (`parsed`: readsCountDropped's, where a read's only figure was KIFF's own count goes ahead).
  const rules = parsed ?? rulesOf(notice);
  if (!rules?.length) return [];
  const given = (Array.isArray(notice.rules) ? notice.rules : []) as Array<{ tool?: unknown; currency?: unknown }>;
  // A notice with rules and no text says no gate at all: every line is missing.
  const text = typeof notice.text === "string" ? notice.text : "";
  const missing: string[] = [];
  for (const r of rules) {
    // Never demanded, as never served (withGateWords): a rule that only goes ahead, where KIFF doesn't ask.
    if (onlyGoesAhead(r, kiffAsks)) continue;
    const said = gateLine(r, given, words, money, kiffAsks);
    if (!toolNames(r.tool, titles).some((n) => text.includes(`${n}: ${said}`))) missing.push(`${toolNamed(r.tool, titles)}: ${said}`);
  }
  return missing;
}

/**
 * A rules notice with its own lines about a money tool taken out of what tafs cloud sends. No app draws a notice's
 * `lines`: the owner reads its `text`, Coach's, written from every line before this runs (docs/coach.md, "What the owner
 * reads on a rules notice, today"), or KIFF's rows where they're served (notice-rows.ts). A money tool is one whose rule
 * has a figure on an amount, a checkout's pay aside. Any line naming one goes, whatever its `kept` says (Coach writes that
 * too): only what tafs cloud sends changes, and Approve still reads the notice as stored, a connection's line held to the
 * grant's pins (unpinnedConnection). Unchanged when nothing goes.
 */
export function withoutMoneyLines(notice: Record<string, unknown>): Record<string, unknown> {
  const rules = rulesOf(notice);
  if (!rules || !Array.isArray(notice.lines)) return notice;
  const fold = (t: string) => t.trim().toLowerCase();
  const money = new Set(rules.filter((r) => !isCheckoutPay({ tool: r.tool }) && (r.limits ?? []).some((l) => l.quantity.startsWith("sum("))).map((r) => fold(r.tool)));
  if (!money.size) return notice;
  const lines = (notice.lines as unknown[]).filter((l) => {
    const line = (l ?? {}) as Record<string, unknown>;
    return !(Array.isArray(line.tools) && line.tools.some((t) => typeof t === "string" && money.has(fold(t))));
  });
  return lines.length === notice.lines.length ? notice : { ...notice, lines };
}
