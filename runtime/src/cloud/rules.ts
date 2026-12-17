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
 * one, and to the letter, on a rule that names none too, once `TAFS_RULES_PER=on` (when Coach's rules carry them).
 *
 * A figure may say what happens past it (`over`), when it isn't the tool's: "ask past €5 a refund, refuse past €50 a
 * day" is one tool, `over: refuse`, whose call figure says `over: ask`. A Card's `on_exceed` is then the `over` of the
 * agreed figures it carries (the tool's for one that carries none), so two figures with different answers are never on
 * one Card: one Card has one `on_exceed`.
 */
import { caseless, type MoneyMark, moneyAround, moneyMark } from "./currency.js";
import { EVERY_CALL_AMOUNTS, EVERY_CALL_AMOUNTS_AFTER, EVERY_CALL_CONDITIONS, EVERY_CALL_JOINS } from "./every-call-thresholds.js";
import { EVERY_CALL_CLAUSE_STARTS, EVERY_CALL_SPACED, EVERY_CALL_UNSPACED } from "./every-call-words.js";
import { RUNS_ALONE_SAID, RUNS_ALONE_SPACED, RUNS_ALONE_UNSPACED } from "./runs-alone-words.js";
import type { ApprovalGrant } from "./approval.js";
import { HIDDEN } from "./brand.js";
import { type Way, WAYS } from "./buy-route.js";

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
  | { state: "agreed"; notice: string; rules: AgreedRule[]; text: string; lines?: NoticeLine[]; connection: ConnectionLine[]; payLineOff?: PayLineOff; ways?: Way[]; kiffsCountSaid?: string[] }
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

/** Each number the text writes, with every value its separators allow (as numbersIn reads them), and whether it's money. */
function numbersWritten(text: string): Array<{ values: number[]; money: MoneyMark }> {
  const out: Array<{ values: number[]; money: MoneyMark }> = [];
  for (const m of text.matchAll(/\d(?:[\d\s.,\u00a0\u202f']*\d)?/g)) {
    const raw = m[0].replace(/[\s\u00a0\u202f']/g, "");
    const values = new Set<number>();
    const add = (v: string) => { const n = Number(v); if (Number.isFinite(n)) values.add(n); };
    const last = Math.max(raw.lastIndexOf(","), raw.lastIndexOf("."));
    if (last >= 0) add(raw.slice(0, last).replace(/[.,]/g, "") + "." + raw.slice(last + 1));
    add(raw.replace(/[.,]/g, ""));
    const end = m.index + m[0].trimEnd().length;
    out.push({ values: [...values], money: moneyAround(text.slice(0, m.index), text.slice(end)) });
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
function payLineOffOf(c: Record<string, unknown>, rules: readonly AgreedRule[]): PayLineOff | undefined {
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
    if ("missing" in found) return { text: said.join("\n"), tool: pay.tool, address: found.missing };
    const at = payLines[found.at]!;
    texts[at] = cutAddress(pay.deliver_to, said[at]!);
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
/** A figure's quantity, as a Card writes it and kiff/agents' schema takes it: a count of calls, or the sum of one argument. */
const QUANTITY = /^(count|sum\([A-Za-z0-9_.]{1,64}\))$/;
/** A total for each item's `per`, as a Card's aggregate writes it: the argument each item is counted by. */
const PER = /^[A-Za-z0-9_.]{1,64}$/;
/** The windows of a Card's aggregate, as kiff/agents' drafts take them: a total for each item may be over any of them. */
const PER_WINDOWS: ReadonlySet<string> = new Set(["calendar_day", "rolling_1h", "rolling_24h", "rolling_7d", "lifetime"]);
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
    const at = { ...(deliverTo ? { deliver_to: deliverTo } : {}), ...(ways ? { ways } : {}) };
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
    out.push(owners.length ? { tool: tool.trim(), over, limits: owners, ...at } : { tool: tool.trim(), over, ...at });
  }
  return out;
}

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

/** A notice's words, its text and each of its lines', that write KIFF's own count as a figure (guardCountWritten). */
function saidOf(c: Record<string, unknown>): string[] {
  const lines = Array.isArray(c.lines) ? (c.lines as unknown[]).map((l) => (l as { text?: unknown } | null)?.text) : [];
  return [c.text, ...lines].filter((t): t is string => typeof t === "string" &&
    numbersWritten(t).some((f) => f.money !== "money" && f.values.includes(KIFF_COUNT_A_DAY)));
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
  return said.find((t) => numbersWritten(t).some((f) => f.money !== "money" && f.values.includes(KIFF_COUNT_A_DAY)));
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

/** The ways the owner ticked on a ways question, in the order the answer gives them: undefined for anything else. */
function waysTickedOf(answer: unknown, question: string): Way[] | undefined {
  const a = (answer && typeof answer === "object" && !Array.isArray(answer) ? (answer as Record<string, unknown>)[question] : undefined) as { value?: unknown; values?: unknown } | undefined;
  const given = Array.isArray(a?.values) ? a.values : typeof a?.value === "string" ? [a.value] : undefined;
  const ways = given === undefined ? undefined : waysGiven(given);
  return ways?.length ? ways : undefined;
}

/**
 * The rules this conversation agreed, read from its events in order. Only the person's own tap counts: an `answered`
 * event for a confirm with `agrees`, answered `agree`, with no `answered_by` (tafs cloud's own answers carry it), not
 * words written while the card waited, and not a card that stopped waiting unanswered. `agrees` must name a rules notice
 * shown in this conversation before the answer; anything else agrees to nothing. The newest agreement counts, and a
 * rules notice shown after the one it agreed (another id, or the same id with other rules or other lines) leaves it unagreed.
 * An agreement also carries the ways the owner last ticked on a ways question before it (waysQuestionOf), by the
 * person's own answer as a confirm's is: a pay's rule names those ways or none is drafted (payRulesOff).
 */
/**
 * `approveAgrees`: the Card's lines are on for the account (TAFS_CARD_LINES), so the person agrees once, with the approval's
 * own tap on the lines they read (one approval per job, no separate Agree): the conversation's newest rules notice is the
 * one agreed, read from the notice as shown, with nothing agreed after it to replace it.
 */
export function rulesAgreement(events: readonly Event[], opts: { approveAgrees?: boolean } = {}): RulesAgreement {
  const notices = new Map<string, { rules: AgreedRule[]; at: number; text: string; words: NoticeLine[]; connection: ConnectionLine[]; lines: string; payLineOff?: PayLineOff; said: string[] }>();
  const confirms: Array<{ run: string; id: string; agrees?: string }> = [];
  let agreed: { notice: string; rules: AgreedRule[]; shownAt: number; text: string; words: NoticeLine[]; connection: ConnectionLine[]; lines: string; payLineOff?: PayLineOff; ways?: Way[]; said: string[] } | undefined;
  // The ways questions shown, by run and card id (the latest), and the ways the owner last ticked on one.
  const waysQuestions = new Map<string, string | undefined>();
  let ticked: Way[] | undefined;
  let newest: { id: string; rules: AgreedRule[]; at: number; lines: string } | undefined;
  events.forEach((e, at) => {
    const body = (e.body ?? {}) as Record<string, unknown>;
    if (e.kind === "component") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) return;
      const rules = rulesOf(body);
      if (rules) {
        const lines = linesKeyOf(body);
        notices.set(id, { rules, at, text: typeof body.text === "string" ? body.text : "", words: noticeLinesOf(body), connection: connectionLinesOf(body), lines, payLineOff: payLineOffOf(body, rules), said: saidOf(body) });
        newest = { id, rules, at, lines };
      } else if (body.type === "notice") notices.delete(id);
      if (body.type === "confirm") confirms.push({ run: e.run ?? "", id, ...(typeof body.agrees === "string" && body.agrees ? { agrees: body.agrees } : {}) });
      if (body.type === "questions") waysQuestions.set(`${e.run ?? ""}|${id}`, waysQuestionOf(body));
      return;
    }
    if (e.kind === "answered" && body.type === "questions" && typeof body.id === "string") {
      // Only the person's own answer: never tafs cloud's, or words written while the card waited.
      if (body.unanswered === true || body.answered_by || (typeof body.wrote === "string" && body.wrote.trim())) return;
      const question = waysQuestions.get(`${e.run ?? ""}|${body.id}`);
      // Any answer to a ways question replaces the tick: one that ticks none, or can't be read, clears it (fails closed).
      if (question) ticked = waysTickedOf(body.answer, question);
      return;
    }
    if (e.kind !== "answered" || body.type !== "confirm") return;
    if (body.answer !== AGREE || body.unanswered === true || (typeof body.wrote === "string" && body.wrote.trim()) || body.answered_by) return;
    // The run's latest confirm by that id, as the thread places an answer.
    const card = confirms.findLast((c) => c.run === (e.run ?? "") && c.id === body.id);
    const notice = card?.agrees ? notices.get(card.agrees) : undefined;
    if (card?.agrees && notice) agreed = { notice: card.agrees, rules: notice.rules, shownAt: notice.at, text: notice.text, words: notice.words, connection: notice.connection, lines: notice.lines, payLineOff: notice.payLineOff, said: notice.said, ...(ticked ? { ways: ticked } : {}) };
  });
  if (!newest) return { state: "none" };
  if (opts.approveAgrees) {
    const n = notices.get(newest.id);
    if (n && (!agreed || agreed.notice !== newest.id || !sameRules(newest.rules, agreed.rules) || newest.lines !== agreed.lines)) {
      agreed = { notice: newest.id, rules: n.rules, shownAt: n.at, text: n.text, words: n.words, connection: n.connection, lines: n.lines, payLineOff: n.payLineOff, said: n.said, ...(ticked ? { ways: ticked } : {}) };
    }
  }
  if (!agreed) return { state: "unagreed", notice: newest.id };
  const shownAfter = newest.at > agreed.shownAt && !(newest.id === agreed.notice && sameRules(newest.rules, agreed.rules) && newest.lines === agreed.lines);
  return shownAfter ? { state: "unagreed", notice: newest.id } : { state: "agreed", notice: agreed.notice, rules: agreed.rules, text: agreed.text, ...(agreed.words.length ? { lines: agreed.words } : {}), connection: agreed.connection, ...(agreed.payLineOff ? { payLineOff: agreed.payLineOff } : {}), ...(agreed.ways ? { ways: agreed.ways } : {}), ...(agreed.said.length ? { kiffsCountSaid: agreed.said } : {}) };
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

export type RulesMismatch =
  | { kind: "on_exceed"; tool: string; over: "ask" | "refuse"; onExceed: "owner" | "refuse" }
  | { kind: "mixed"; tool: string }
  | { kind: "missing"; tool: string }
  | { kind: "figure"; tool: string; quantity: string; window: string; per?: string; agreed: number; drafted?: number };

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
        // What happens past this Card's limits: the `over` of the agreed figures it carries, else the tool's. On a held
        // Card, a refused call's cap that a refusing Card covering the tool also carries, at the same figure, is that
        // Card's: KIFF needs every Card on a money tool to bound its amount, and a call past it is refused, since a
        // refusing Card wins over a held one (cardsFromRules).
        const held = (raw as { on_exceed?: unknown }).on_exceed !== "refuse";
        const refusedToo = (l: AgreedLimit, f: Figure) => held && l.window === "call" && (l.over ?? rule.over) === "refuse" &&
          covering.some((o) => o !== raw && (o as { on_exceed?: unknown }).on_exceed === "refuse" &&
            figuresOn([o], name).some((g) => sameFigure(l, g) && g.limit === f.limit && f.limit === l.limit));
        const carried = new Set(figuresOn([raw], name)
          .map((f) => ({ f, l: rule.limits?.find((l) => sameFigure(l, f)) }))
          .filter((x): x is { f: Figure; l: AgreedLimit } => x.l !== undefined && !refusedToo(x.l, x.f))
          .map(({ l }) => l.over ?? rule.over));
        if (carried.size > 1) return { kind: "mixed", tool: shown };
        const over = carried.size === 1 ? [...carried][0]! : rule.over;
        const onExceed = (raw as { on_exceed?: unknown }).on_exceed === "refuse" ? "refuse" : "owner";
        if (onExceed !== (over === "ask" ? "owner" : "refuse")) return { kind: "on_exceed", tool: shown, over, onExceed };
      }
      for (const l of rule.limits ?? []) {
        const drafted = figuresOn(covering, name).filter((f) => sameFigure(l, f)).map((f) => f.limit);
        // Missing on every Card, or another figure on any of them: what the owner read isn't what's signed.
        const other = drafted.find((d) => d !== l.limit);
        const per = l.per ? { per: l.per } : {};
        if (!drafted.length) return { kind: "figure", tool: shown, quantity: l.quantity, window: l.window, ...per, agreed: l.limit };
        if (other !== undefined) return { kind: "figure", tool: shown, quantity: l.quantity, window: l.window, ...per, agreed: l.limit, drafted: other };
      }
    }
  }
  return undefined;
}

/**
 * The agreed rules as the checks read them for these grants: on a read tool (`read_only` or `setup_reads`), a figure of
 * exactly KIFF's own count (KIFF_COUNT_A_DAY a calendar day, for no item) is KIFF's, whatever its `over`. Reads refuse past
 * KIFF's count anyway, so Coach may write it with `over: "refuse"`; read as the owner's, it was asked for in each read
 * tool's words, and the notice's one 10,000 line per read tool then didn't match the reads Card's one count (an Eval,
 * 26 Nov, run 2: "it merges the two limits into one count"). Writes and money keep their figures as agreed, so an owner's
 * "refuse past 10,000 sends a day" stays theirs. A read rule left with no figure keeps its `over`.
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
    return kept.length ? { ...r, limits: kept } : { tool: r.tool, over: r.over };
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
function ruleOf(t: GrantTool, suffix: string, rules: readonly AgreedRule[]): AgreedRule | undefined {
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
  | { kind: "within_limits"; tool: string }
  /** The agreed rule names no way to pay: ask the owner, and show the rules again with their ways. */
  | { kind: "ways"; tool: string }
  /** The agreed rule's ways aren't the ones the owner ticked on the ways question (Coach's own, or another order). */
  | { kind: "ways_unasked"; tool: string };

const PURCHASE_LIMITS = ["per_purchase", "per_day", "purchases_per_day", "purchases_per_hour"] as const;

/**
 * The first checkout pay whose drafted Cards aren't the purchase rule its agreed rules give, or undefined. An agreed
 * figure maps to the pay's purchase rule (30 Nov, a test purchase: the rules check built sum(amount) Cards for a pay, which KIFF
 * refused, and moved "3 purchases a day" into the taf's instructions): an amount for each call is per_purchase, a
 * day's amount per_day, a count a calendar day purchases_per_day, a count in a rolling hour purchases_per_hour. A figure
 * that asks (or a count of 0 a day, every purchase asks) makes it ask each time, else it buys within its limits. Any
 * other figure (an item's total, a week's) is one a purchase rule can't hold: refused, never moved anywhere. The
 * drafted purchase must be exactly that, with no other limit, no per_action_max on the pay, and no total on a Card
 * covering it but KIFF's own count. Its currency and categories are the owner's words (Coach's skill and KIFF hold
 * them), never a figure here. Unless `withinLimits` (false by default, so a caller that doesn't say so never allows it), a
 * pay that would buy without asking (agreed or drafted so) is refused as such: only asking each time is signed.
 */
export function payRulesOff(grants: readonly ApprovalGrant[], cards: readonly unknown[], rules: readonly AgreedRule[], withinLimits = false, ticked?: readonly Way[]): PayOff | undefined {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  for (const g of grants) {
    const suffix = grantSuffix(g.id);
    for (const t of g.request.tools ?? []) {
      const name = fold(t.name || t.tool);
      if (!name || t.read_only || !isCheckoutPay(t)) continue;
      const covering = cards.filter((raw) => covers(raw, name));
      if (!covering.length) continue;
      const tool = t.title || t.name || t.tool || name;
      const rule = ruleOf(t, suffix, rules);
      if (!rule) return { kind: "missing", tool };
      if (!rule.ways?.length) return { kind: "ways", tool };
      // The ways are the owner's own pick, on the ways question, in its order: never ways Coach wrote on the rule itself
      // (the desk account's replay, 15 Dec, draft-the-card@83: ways ["shop_page"], never asked).
      if (!ticked || !sameWays(rule.ways, ticked)) return { kind: "ways_unasked", tool };
      let asks = rule.over === "ask";
      const want: Omit<PayPurchase, "mode"> = {};
      for (const l of rule.limits ?? []) {
        const q = fold(l.quantity), w = fold(l.window);
        if ((l.over ?? rule.over) === "ask") asks = true;
        if (fold(l.per)) return { kind: "unheld", tool, limit: l };
        if (q.startsWith("sum(") && w === "call") want.per_purchase = l.limit;
        else if (q.startsWith("sum(") && w === "calendar_day") want.per_day = l.limit;
        else if (q === "count" && w === "calendar_day" && l.limit === 0) asks = true;
        else if (q === "count" && w === "calendar_day" && l.limit === KIFF_COUNT_A_DAY) continue;
        else if (q === "count" && w === "calendar_day") want.purchases_per_day = l.limit;
        else if (q === "count" && w === "rolling_1h") want.purchases_per_hour = l.limit;
        else return { kind: "unheld", tool, limit: l };
      }
      const wanted: PayPurchase = { mode: asks ? "ask_each_time" : "within_limits", ...want, ...(rule.deliver_to ? { deliver_to: rule.deliver_to } : {}), ways: rule.ways };
      // Until KIFF's Card lines word a purchase rule, a pay that buys without asking would have the owner sign its limits
      // unseen: only asking each time is signed (withinLimits off), whatever was drafted.
      const draftedWithin = covering.some((raw) => {
        const grants = (raw as { grants?: unknown }).grants;
        return Array.isArray(grants) && (grants as Array<{ action?: unknown; purchase?: { mode?: unknown } } | null>)
          .some((x) => fold(x?.action) === name && x?.purchase?.mode === "within_limits");
      });
      if (!withinLimits && (wanted.mode === "within_limits" || draftedWithin)) return { kind: "within_limits", tool };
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
          const kiffs = fold(a.quantity) === "count" && fold(a.window) === "calendar_day" && !fold(a.per) && a.limit === KIFF_COUNT_A_DAY;
          if (!kiffs) return { kind: "total", tool, quantity: String(a.quantity ?? ""), window: String(a.window ?? ""), limit: num(a.limit) };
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
  grants: [{ action: string; opens: [{ class: "money" }]; per_action_max?: Array<{ quantity: string; max: number }> }];
  aggregates: Array<{ quantity: string; limit: number; window: string; per?: string; origin?: "guard" }>;
  on_exceed: "owner" | "refuse";
}

/**
 * Why a money tool's agreed rules give no Cards KIFF signs: a refused limit with no refused total (KIFF needs a total on
 * every Card), a held Card that would bound no amount, a held Card with no total of its own and no refused day's total
 * beside it for KIFF's count, a count of a money tool's calls (its limits are its amounts), or words that don't say every
 * call asks the owner, which KIFF does for every money call.
 */
export type MoneyUnbuilt = "refused_total" | "held_bound" | "held_total" | "count" | "asks_unsaid";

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
 * Every other tool is the checks' as before. `agent` is the Cards' subject. `words` are the agreed notice's (moneyWordsOf).
 */
export function cardsFromRules(grants: readonly ApprovalGrant[], rules: readonly AgreedRule[], agent: string, words: string | NoticeWords = ""): MoneyCards[] {
  const notice: NoticeWords = typeof words === "string" ? { text: words } : words;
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
    const words = moneyWordsOf(notice, rule, action, money.length);
    const built = moneyCardsOf(rule, action, agent, saysEveryCallAsks(words), saysRunsAlone(words));
    return typeof built === "string" ? { tool, action, unbuilt: built } : { tool, action, cards: built };
  });
}

/**
 * The words a money tool's rule is read by, for whether they say every call asks (moneyCardsOf): the notice's lines that
 * name the tool (by planque's name, or KIFF's), and only those, so one rule's "every refund asks you first" never answers
 * for another's "up to €5 each on its own" (a review of tafs#3624, 17 Dec: the notice was read once, whole). A tool no line
 * names is read by the notice's text and its lines naming no tool, when it's the notice's one money tool; beside another,
 * nothing it says is its own, so it reads as unsaid, and the notice says it on the tool's own line.
 */
function moneyWordsOf(notice: NoticeWords, rule: AgreedRule, action: string, moneyTools: number): string {
  const names = new Set([fold(rule.tool), fold(action)]);
  const lines = notice.lines ?? [];
  const own = lines.filter((l) => l.tools.some((t) => names.has(fold(t))));
  if (own.length) return own.map((l) => l.text).join("\n");
  if (moneyTools > 1) return "";
  return [notice.text, ...lines.filter((l) => !l.tools.length).map((l) => l.text)].join("\n");
}

function moneyCardsOf(rule: AgreedRule, action: string, agent: string, everyCall = false, alone = false): MoneyCard[] | MoneyUnbuilt {
  const limits = rule.limits ?? [];
  if (limits.some((l) => l.quantity === "count" && l.limit > 0 && !l.per)) return "count";
  // KIFF asks the owner before every call of a money tool where a Card covering it comes home (kiff/cloud, handlers: a money
  // call's owner ask, each_call, which no count or cap answers; the Card view's gate "asks"); with none, its refused Card
  // refuses the ask (withOwnerAsk). So the words the owner agrees to say
  // every call asks, and a figure is never a point under which a refund runs by itself: "up to €5 each on its own, above
  // €5 asks you first" was refused by nothing and held every €4 refund all the same (Eval 49994267521, 17 Dec). A figure
  // that asks still goes on the held Card, as the owner set it; a rule whose figures all refuse is its refused Card alone.
  const over = (l: AgreedLimit) => l.over ?? rule.over;
  // Only a figure that asks puts a held Card over the call, so only then do the words have to say every call asks. Under a
  // rule whose figures all refuse KIFF refuses every call, and its true lines never say it asks: its refused Card is built
  // from them, and its draft stops at ask_refused_rules, where the owner is asked before anything is approved. Words that say
  // a call runs on its own (saysRunsAlone) are untrue either way, asked or refused, so they never build.
  if (alone || (limits.some((l) => over(l) === "ask") && !everyCall)) return "asks_unsaid";
  const cap = (l: AgreedLimit) => ({ quantity: l.quantity, max: l.limit });
  const total = (l: AgreedLimit) => ({ quantity: l.quantity, limit: l.limit, window: l.window, ...(l.per ? { per: l.per } : {}) });
  const card = (kind: "refused" | "held", caps: Array<{ quantity: string; max: number }>, totals: MoneyCard["aggregates"]): MoneyCard => ({
    id: `${agent}-${action}-${kind}`, subject: agent, domain: "gateway",
    grants: [{ action, opens: [{ class: "money" }], ...(caps.length ? { per_action_max: caps } : {}) }], aggregates: totals,
    on_exceed: kind === "refused" ? "refuse" : "owner",
  });
  const refused = limits.filter((l) => over(l) === "refuse");
  const asked = limits.filter((l) => over(l) === "ask");
  const out: MoneyCard[] = [];
  if (refused.length) {
    const totals = refused.filter((l) => l.window !== "call").map(total);
    if (!totals.length) return "refused_total";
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
      if (!refused.some((l) => l.window !== "call" && summed(l.quantity) && !l.per)) return "held_total";
      totals.push({ quantity: "count", limit: KIFF_COUNT_A_DAY, window: "calendar_day", origin: "guard" });
    }
    out.push(card("held", caps, totals));
  }
  return out;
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
export function moneyCardsOff(grants: readonly ApprovalGrant[], cards: readonly unknown[], rules: readonly AgreedRule[], agent: string, words: string | NoticeWords = ""): MoneyCards | undefined {
  for (const m of cardsFromRules(grants, rules, agent, words)) {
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
// Eval's Setup chat over the refunds taf, agents run 49720116756).
const KIFF_SHOWN_ON_CARD = ["lines", "revises", "current", "unchanged", "kinds_said"];
const KIFF_SHOWN_ON_GRANT = ["title", "tool_class", "kind_floor", "kind_known", "app", "kind_unknown", "gate", "gate_why", "gate_else", "gate_when", "gate_from", "gate_limit"];
const KIFF_SHOWN_ON_LINE = ["quantity_of", "unit", "scale", "pending_text", "unit_missing", "unit_words"];

/** A drafted Card without what KIFF writes on it as it shows it (KIFF_SHOWN_*), each where KIFF writes it; anything else as it is. */
function kiffShownAside(raw: unknown): unknown {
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
const OPENING_FIELDS = new Set(["class"]);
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
  if (raw.on_exceed !== undefined && raw.on_exceed !== "owner" && raw.on_exceed !== "refuse") return undefined;
  if (!Array.isArray(raw.grants) || !Array.isArray(raw.aggregates)) return undefined;
  const grants: string[] = [];
  for (const g of raw.grants) {
    if (!within(g, GRANT_FIELDS) || typeof g.action !== "string") return undefined;
    const caps = g.per_action_max === undefined ? [] : g.per_action_max;
    if (!Array.isArray(caps) || !caps.every((c) => within(c, CAP_FIELDS))) return undefined;
    // What the grant opens is part of what limits it: money's alone, or nothing (a money write's call refused unopened).
    const opens = g.opens === undefined ? [] : g.opens;
    if (!Array.isArray(opens) || !opens.every((o) => within(o, OPENING_FIELDS) && typeof o.class === "string")) return undefined;
    grants.push(JSON.stringify([fold(g.action), (caps as Array<Record<string, unknown>>).map((c) => JSON.stringify([c.quantity, c.max])).sort(),
      (opens as Array<Record<string, unknown>>).map((o) => fold(o.class)).sort()]));
  }
  const totals: string[] = [];
  for (const a of raw.aggregates) {
    if (!within(a, TOTAL_FIELDS) || typeof a.quantity !== "string") return undefined;
    if (a.measure !== undefined && a.measure !== (a.quantity.trim() === "count" ? "attempts" : "effects")) return undefined;
    // Whose total it is counts too: KIFF's count drafted as the owner's would be shown and said as a limit they set.
    if (a.origin !== undefined && a.origin !== "owner" && a.origin !== "guard") return undefined;
    totals.push(JSON.stringify([a.quantity, a.limit, a.window, a.per ?? null, a.origin === "guard" ? "guard" : "owner"]));
  }
  return JSON.stringify([grants.sort(), totals.sort(), raw.on_exceed ?? "owner"]);
}

/**
 * KIFF's own count, never the owner's: KIFF refuses a Card with no total ("a mandate with no aggregate bounds nothing"),
 * so a Card the owner gave no total carries this one, 10,000 calls a day, shown as "KIFF adds it". The reads' Card has
 * it, and so does a held Card whose only figure is each call's: "ask past €5 a refund, refuse past €50 a day" is that
 * Card beside a refused one with the day's €50, since KIFF's Cards are conjunctive (Eval 43975057022, Setup run 3:
 * refused as a count beside the amount, the held Card had no total left, and Coach changed the agreed rule to get out).
 */
export const KIFF_COUNT_A_DAY = 10_000;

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
export function isKiffsGuard(a: unknown): boolean {
  const x = (a ?? {}) as { quantity?: unknown; window?: unknown; per?: unknown; limit?: unknown };
  return isGuard(a) && fold(x.quantity) === "count" && fold(x.window) === "calendar_day" && !fold(x.per) && x.limit === KIFF_COUNT_A_DAY;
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
export interface CardUnit { unit: string; scale?: number }

/**
 * Each agreed money figure's currency as KIFF's Cards hold it: the Cards of `cards` covering the rule's tool, through
 * `grants`' tools as the rules check maps them (ruleOf), and on them the figure the rules check matches (the same
 * quantity, window and per). Said only when every such figure is the agreed one and carries the same unit, with one
 * scale or none: the Card is the boundary KIFF holds, so its unit is what a line may say, never a currency the notice
 * or the connection names. A count, a figure no Card holds, one on two units, or one a Card holds at another figure has
 * none, and its line stays unsaid (`rules_unsaid`).
 */
export function cardUnitOf(grants: readonly ApprovalGrant[], cards: readonly unknown[], rules: readonly AgreedRule[]): (tool: string, l: AgreedLimit) => CardUnit | undefined {
  return (tool, l) => {
    if (!l.quantity.startsWith("sum(")) return undefined;
    const found: CardUnit[] = [];
    for (const g of grants) {
      const suffix = grantSuffix(g.id);
      for (const t of g.request.tools ?? []) {
        const name = fold(t.name || t.tool);
        if (!name || isCheckoutPay(t) || ruleOf(t, suffix, rules)?.tool !== tool) continue;
        for (const f of figuresOn(cards.filter((raw) => covers(raw, name)), name)) {
          if (!sameFigure(l, f)) continue;
          if (f.limit !== l.limit || !f.unit) return undefined;
          found.push({ unit: f.unit, ...(f.scale === undefined ? {} : { scale: f.scale }) });
        }
      }
    }
    const first = found[0];
    if (!first || found.some((u) => u.unit !== first.unit || u.scale !== first.scale)) return undefined;
    return first;
  };
}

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
 * The figures the Cards add that the agreed rules don't name: on a tool whose rule has figures, each call's or a total
 * over any window (a day's, an hour's, a week's, a lifetime's) on a quantity and window the rule doesn't give. Refused at
 * Approve (Eval 43927756622: after a refused draft, Coach signed a rolling hour's €50 on refunds beside the agreed €5 a
 * refund and €50 a day, and held past it where the rules said refuse). A total for each item (`per`) is named by a figure
 * with the same quantity, window and per: on a rule that names a per total, every one is held to it; on a rule that names
 * none, only with `perToTheLetter` (TAFS_RULES_PER=on, once Coach's rules carry them; until then the shape checks before
 * this one judge them). Not named: a count of 0 (each call asks), which only asks, and KIFF's own count (kiffsOwnCount). The tool is named as the connection
 * titles it.
 */
export function rulesUnnamedFigures(grants: readonly ApprovalGrant[], cards: readonly unknown[], rules: readonly AgreedRule[], perToTheLetter = false): UnnamedFigure[] {
  const out: UnnamedFigure[] = [];
  for (const g of grants) {
    for (const t of g.request.tools ?? []) {
      const name = fold(t.name || t.tool);
      if (!name || isCheckoutPay(t) || moneyLookup(t, cards, name)) continue;
      const before = fold(t.tool || t.name);
      const rule = rules.find((r) => fold(r.tool) === before) ?? rules.find((r) => fold(r.tool) === name);
      if (!rule?.limits) continue;
      const namesPer = rule.limits.some((l) => l.per);
      for (const f of figuresInAnyWindow(cards, name)) {
        if (f.quantity === "count" && f.limit === 0) continue;
        if (f.per && !namesPer && !perToTheLetter) continue;
        if (!rule.limits.some((l) => sameFigure(l, f))) {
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
function figuresInAnyWindow(cards: readonly unknown[], name: string): Figure[] {
  const out: Figure[] = figuresOn(cards, name).filter((f) => f.window === "call");
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : -1);
  const trim = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  for (const raw of cards) {
    const card = raw as { grants?: unknown; aggregates?: unknown };
    const grants = (Array.isArray(card.grants) ? card.grants : []) as Array<{ action?: unknown }>;
    if (!grants.some((g) => fold(g.action) === name)) continue;
    for (const a of (Array.isArray(card.aggregates) ? card.aggregates : []) as Array<{ quantity?: unknown; window?: unknown; per?: unknown; limit?: unknown }>) {
      if (kiffsOwnCount(cards, card, a)) continue;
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
      if (!said.has(l.limit) && !said.has(l.limit / 100)) out.push(`${r.tool} ${l.quantity} ${l.window} ${l.limit}${l.per ? ` per ${l.per}` : ""}`);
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

/**
 * Whether a rules notice's words say every call asks the owner: "every refund asks you first", "chaque remboursement attend
 * votre accord". Read in the languages tafs cloud speaks to Coach in most (en, fr, de, es, it, nl, pl, pt), as each says it:
 * a word for every or each, then the verb that asks, with no digit between them, since "every refund over 50 EUR asks" is a
 * figure that asks, not every call; nor with a figure after the verb set by an amount word right beside it, in the same clause
 * ("every refund asks you first when it's over 5 EUR"; "over the phone" and a condition word alone set nothing), up to a
 * comma or the language's "and" or "but". Used to hold a money rule's words to what KIFF does with each of its calls, ask
 * the owner (moneyCardsOf); every app language is read (every-call-words.ts).
 */
export function saysEveryCallAsks(text: string): boolean {
  return EVERY_CALL_ASKS.some((re) => re.test(foldWords(text)));
}

/**
 * Whether words say a call runs without the owner: "on its own", "by itself", "automatically", "without asking you", in
 * every app language (runs-alone-words.ts), denied or not. A money tool's words that say it give no Cards, whatever else
 * they say (moneyCardsOf, asks_unsaid): "Every refund asks you first; up to €5 each runs on its own" promises a €4 refund
 * runs by itself, which KIFF never does (a review of tafs#3620, 17 Dec).
 */
export function saysRunsAlone(text: string): boolean {
  return RUNS_ALONE.test(foldWords(text));
}

// Turkish and Azerbaijani İ lower-cases to i with a combining dot (U+0307): dropped, so "SİZE" reads as "size". Catalan's
// l·l is read as ll, so its middle dot (U+00B7, which is also the Greek semicolon after NFC) never ends a clause.
function foldWords(text: string): string {
  return text.normalize("NFC").toLowerCase().replace(/\u0307/g, "").replace(/l\u00b7l/g, "ll");
}

// The patterns, and the reviewed phrases as said (escaped): word-edged, but anywhere in a script written without spaces
// and in Korean, whose particles join the word.
const aloneSaid = (unspaced: boolean) => Object.entries(RUNS_ALONE_SAID).filter(([lang]) => (lang in RUNS_ALONE_UNSPACED) === unspaced)
  .flatMap(([, phrases]) => phrases.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
const RUNS_ALONE = new RegExp([
  `(?<![\\p{L}\\p{N}])(?:${[...Object.values(RUNS_ALONE_SPACED).flat(), ...aloneSaid(false)].join("|")})(?![\\p{L}\\p{N}])`,
  `(?:${[...Object.values(RUNS_ALONE_UNSPACED).flat(), ...aloneSaid(true)].join("|")})`,
].join("|"), "u");

const between = "[^\\d.;:!?\\n]{1,60}?";
// Words that set an amount's threshold with the figure right beside them, in the same order as the languages below: one
// with its figure after the verb, in the same clause, is a figure that asks, not every call ("every refund asks you first
// when it's over 5 EUR"; an Eval, 26 Nov, read it as every call, the rules were held to a count of 0 a day, and a €4 refund
// was held). A condition word ("when", "if") sets nothing alone, nor an amount word with no figure right after it: "every
// refund asks you first over the phone, up to €50 a day" is every call ("over the phone", "über das Handy" read as a
// threshold whenever any figure followed, which failed open). "up to €50 a day" names no threshold either.
const AMOUNTS = [
  "over|above|past|beyond|more than|greater than|exceeds?|exceeding",
  "au-delà de|au-dessus de|plus de|dépasse|dépassant|supérieure? à",
  "über|ab|mehr als|übersteigt|oberhalb von|höher als",
  "más de|por encima de|supera|superior a|a partir de",
  "oltre|sopra|più di|supera|superiore a",
  "boven|meer dan|vanaf|overschrijdt|hoger dan",
  "powyżej|ponad|więcej niż|przekracza|przekroczy",
  "acima de|mais de|ultrapassa|ultrapassar|excede|superior a|passa de|passar de|a partir de",
];
// The same with the figure right before them ("€5 or more", "wenn sie 5 € übersteigt").
const AMOUNTS_AFTER = [
  "or more|or above|or over|and (?:more|above|over|up)", "ou plus|et plus|et au-delà", "oder mehr|und mehr|übersteigt|überschreitet",
  "o más|y más", "o più|e oltre", "of meer|en meer|overschrijdt|overstijgt", "lub więcej|i więcej", "ou mais|e acima",
];
// Where the clause after the verb ends for that look: a comma (unless a word that opens a condition follows it), or the
// language's "and" or "but", as well as a stop. So
// "every refund asks you first, and refunds over €200 a day are refused" still reads as every call: that figure is another
// rule's.
const CLAUSE_JOINS = ["and|but|while", "et|mais", "und|aber", "y|pero", "e|ma", "en|maar", "i|a|ale", "e|mas"];
// The words that open a condition after a comma ("…asks you first, when it's over 5 EUR"): German and Polish put a comma
// there by rule, and the others often do, so a comma ends the look only when what follows isn't one of these. A comma
// before "over …" or anything else still ends it, so "…, over a day refunds stop at 50 EUR" stays every call.
const CONDITIONS = [
  // "once" opens a condition only before what it's about ("…, once it's over 5 EUR"), not in "…, once a day at 9".
  "when|whenever|if|once(?= (?:it|they|its|the|that|this|a refund|a payment)(?![\\p{L}\\p{N}]))", "quand|si|s'il|s’il|dès que|dès qu'il|dès qu’il|lorsque|lorsqu'il|lorsqu’il", "wenn|falls|sobald",
  "cuando|si|una vez que", "quando|se|una volta che", "als|wanneer|zodra", "gdy|jeśli|jeżeli|kiedy", "quando|se|caso",
];
// A clause's end in each script's own punctuation too: ، ؛ ؟ ۔ । ॥, Armenian ։, Khmer ។ ៕, full-width ； ：, and the Greek
// semicolon (U+0387, which NFC writes as U+00B7, the form read here).
const CLAUSE_ENDS = "،؛؟۔।॥։។៕；：\\u00b7";
const COMMAS = ",،、，";
const STOPS = `.;:!?\\n。．！？；：${CLAUSE_ENDS}`;
const wordIn = (w: string, unspaced = false) => (unspaced ? `(?:${w})` : `(?<![\\p{L}\\p{N}])(?:${w})(?![\\p{L}\\p{N}])`);
// Between an amount word and its figure: a currency sign or code, and a word of up to three letters (an article: "τα 5 €").
const TO_FIGURE = `\\s{0,2}(?:\\p{L}{1,3}\\s{1,2})?(?:[^\\p{L}\\p{Nd}\\s${COMMAS}${STOPS}]{1,2}\\s{0,2}|(?:eur|euros?|usd|gbp|chf)\\s{0,2})?\\p{Nd}`;
interface AmountWords { amounts?: string; after?: string; joins: string; conditions: string; unspaced?: boolean }
// After the verb that asks: an amount word with its figure, in the same clause. The look ends at a stop, at a comma unless a
// condition word follows it, and at the language's "and" or "but" (joins, a whole pattern).
const amountLook = ({ amounts, after, joins, conditions, unspaced }: AmountWords) => {
  const sets = [
    amounts ? `${wordIn(amounts, unspaced)}${TO_FIGURE}` : "",
    after ? `\\p{Nd}[^\\p{Nd}${COMMAS}${STOPS}]{0,15}?${wordIn(after, unspaced)}` : "",
  ].filter(Boolean);
  if (!sets.length) return "";
  return `(?!(?:(?!${joins})(?:[^${COMMAS}${STOPS}]|[${COMMAS}](?=\\s*${wordIn(conditions, unspaced)}))){0,80}?(?:${sets.join("|")}))`;
};
const EVERY_CALL_ASKS: RegExp[] = [
  ["every|each", [
    "(?:will |must |should |always |first )?asks? (?:you|first)",
    "(?:will |must |should |always )?waits? for (?:your|you)",
    "(?:will |must |should )?(?:needs?|requires?) (?:your (?:approval|ok|okay|yes|confirmation)|you to (?:approve|confirm|ok))",
    "(?:is|are|will be|must be|gets?|has to be) (?:approved|confirmed|okayed|ok'?d|checked) by you",
    "(?:goes|go|will go|is sent|comes|will come) to you first",
  ].join("|")],
  ["chaque|tout|toute", [
    "vous (?:demande|demandera|sera soumise?|est soumise?|est envoyée?)",
    "(?:attend|attendra|nécessite|nécessitera|requiert|demande|demandera) votre (?:accord|approbation|validation|feu vert)",
    "(?:est|sera|doit être) (?:validée?|approuvée?|confirmée?) par vous",
    "passe (?:d'abord |d’abord )?par vous",
  ].join("|")],
  ["jede|jeder|jedes|jeden", [
    "fragt (?:dich|sie)", "wird (?:dich|sie) (?:zuerst )?fragen",
    "(?:wartet|wird) auf (?:deine|ihre) (?:zustimmung|freigabe|genehmigung)",
    "(?:braucht|benötigt|erfordert|muss|wird) (?:deine|ihre) (?:zustimmung|freigabe|genehmigung)",
    "(?:wird|muss) (?:zuerst )?von (?:dir|ihnen) (?:freigegeben|genehmigt|bestätigt)",
    "geht (?:zuerst )?an (?:dich|sie)",
  ].join("|")],
  ["cada|todo|toda", [
    "(?:te|le) (?:pregunta|preguntará)",
    "(?:espera|esperará|necesita|necesitará|requiere|requerirá) (?:tu|su) (?:aprobación|visto bueno|autorización|confirmación)",
    "(?:es|será|debe ser) (?:aprobad[oa]|confirmad[oa]|autorizad[oa]) por (?:ti|usted)",
    "(?:pasa|pasará|va) (?:primero )?por (?:ti|usted)",
  ].join("|")],
  ["ogni", [
    "(?:ti|le) (?:chiede|chiederà)",
    "(?:aspetta|aspetterà|attende|attenderà|richiede|richiederà) la (?:tua|sua) (?:approvazione|conferma|autorizzazione)",
    "ha bisogno della (?:tua|sua) (?:approvazione|conferma)",
    "(?:è|sarà|deve essere) (?:approvat[oa]|confermat[oa]|autorizzat[oa]) da te",
    "passa (?:prima )?da te",
  ].join("|")],
  ["elke|iedere|ieder", [
    "vraagt (?:je|jou|u)", "zal (?:je|jou|u) (?:eerst )?vragen",
    "(?:wacht|zal wachten) op (?:je|jouw|uw) (?:goedkeuring|akkoord|ok)",
    "(?:heeft|vereist|vraagt) (?:je|jouw|uw) (?:goedkeuring|akkoord)",
    "(?:wordt|moet worden|zal worden) (?:eerst )?(?:goedgekeurd|bevestigd) door (?:jou|u)",
    "gaat (?:eerst )?naar (?:jou|u)",
  ].join("|")],
  ["każdy|każda|każde|każdego|każdej", [
    "pyta (?:cię|ciebie|pana|panią)", "zapyta (?:cię|ciebie|pana|panią)",
    "(?:czeka|będzie czekać) na (?:twoją|pana|pani) (?:zgodę|akceptację|zatwierdzenie)",
    "(?:wymaga|potrzebuje|będzie wymagać) (?:twojej|pana|pani) (?:zgody|akceptacji|zatwierdzenia)",
    "(?:jest|będzie|musi być) (?:najpierw )?(?:zatwierdzan[yae]|zatwierdzon[yae]|akceptowan[yae]) przez (?:ciebie|pana|panią)",
    "trafia (?:najpierw )?do (?:ciebie|pana|pani)",
  ].join("|")],
  ["cada|todo|toda", [
    "(?:lhe|te) (?:pergunta|perguntará)", "(?:pergunta|perguntará)-(?:lhe|te)",
    "(?:espera|esperará|aguarda|aguardará|precisa|precisará|requer|exige) (?:da |a |pela )?(?:sua|tua) (?:aprovação|autorização|confirmação)",
    "(?:é|será|tem de ser|deve ser) (?:aprovad[oa]|confirmad[oa]|autorizad[oa]) por (?:você|ti)",
    "(?:passa|vai) (?:primeiro )?por (?:você|ti)",
  ].join("|")],
].map(([every, asks], i) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${every})\\s${between}(?:${asks})(?![\\p{L}\\p{N}])${amountLook({ amounts: AMOUNTS[i]!, after: AMOUNTS_AFTER[i]!, joins: wordIn(CLAUSE_JOINS[i]!), conditions: CONDITIONS[i]! })}`, "u"));

// The other 35 app languages, and pt-BR's own forms (every-call-words.ts): a gap that may be empty (Mongolian's "бүр" sits
// right before the verb), and, in scripts written without spaces, no word boundaries, within 40 characters of one clause.
// In the languages that put "over €5" before the noun (EVERY_CALL_CLAUSE_STARTS), never after a figure earlier in the same
// clause. Elsewhere the gap's refusal of a digit already keeps "every refund over €5 asks you" a cap, and a guard would miss
// "€50 a day and every refund asks you first".
// A figure in any script's digits (٥, ५, ５…), and a clause's end in its own punctuation (CLAUSE_ENDS).
// The guard: no figure within 30 characters before "every", unless a stop or the language's "and" or "but" comes between.
const noFigureBefore = (starts: string) => `(?<!\\p{Nd}(?:(?!${starts})[^\\p{Nd}.,;:!?\\n、，。．！？${CLAUSE_ENDS}]){0,30})`;
const betweenOrNone = `[^\\p{Nd}.;:!?\\n${CLAUSE_ENDS}]{0,60}?`;
const guardFor = (lang: string) => (EVERY_CALL_CLAUSE_STARTS[lang] ? noFigureBefore(EVERY_CALL_CLAUSE_STARTS[lang]!) : "");
// After the verb, as for the eight (amountLook), in each language's own words (every-call-thresholds.ts).
const UNSPACED_THRESHOLDS = new Set(["zh-Hant", "th", "lo", "km"]);
const lookFor = (lang: string) => amountLook({
  amounts: EVERY_CALL_AMOUNTS[lang], after: EVERY_CALL_AMOUNTS_AFTER[lang], joins: EVERY_CALL_JOINS[lang] ?? "(?!)",
  conditions: EVERY_CALL_CONDITIONS[lang] ?? "(?!)", unspaced: UNSPACED_THRESHOLDS.has(lang),
});
EVERY_CALL_ASKS.push(
  ...Object.entries(EVERY_CALL_SPACED).map(([lang, [every, asks]]) =>
    new RegExp(`${guardFor(lang)}(?<![\\p{L}\\p{N}])(?:${every})\\s${betweenOrNone}(?:${asks.join("|")})(?![\\p{L}\\p{N}])${lookFor(lang)}`, "u")),
  ...Object.entries(EVERY_CALL_UNSPACED).map(([lang, [every, asks]]) =>
    new RegExp(`${guardFor(lang)}(?:${every})[^\\p{Nd}。．！？!?.\\n${CLAUSE_ENDS}]{0,40}?(?:${asks.join("|")})${lookFor(lang)}`, "u")),
);
