import { exponentOf } from "./buying.js";
import { ITEM_CARDS } from "./items-mcp.js";

/**
 * The Card as lines by category (design/card-lines.md, building protect-the-job §4): a draft carries the lines the person
 * reads, each in one of four groups and naming one category, and tafs cloud checks their ids against what the Cards do,
 * never their words. KIFF enforces the Cards; a line can only change what's shown, so the check's one job is that no line
 * says something the Cards don't do.
 *
 * - A tool's category comes from structure: KIFF's class for an app tool (a money lookup, read-only in its app, is a
 *   read), a browser tool's own, and `unclear` for a grant KIFF's draft view marks `kind_unknown`.
 * - Every category the Cards open has exactly one line, in the group its Cards make true: `asks_first` where a Card holds
 *   every call, `goes_ahead` where calls run within the Cards' figures, `hands_to_you` for a hand-over.
 * - No `goes_ahead` for a category that isn't live (LIVE_CATEGORIES), failing closed: Coach never decides it.
 * - One `unclear` line: under `asks_first` only where a Card holds such calls, else under `cant`.
 * - `cant` only for a category no Card opens.
 * - A digit in a line is one of the agreed rules' figures, which the approval's tap agrees to, never one Coach worked
 *   out; the money line names every amount the agreed rules set, per item too, each in its own currency.
 * - A door that replies has its own line: `goes_ahead` on `auto`, `asks_first` on `ask`.
 */

export type LineGroup = "goes_ahead" | "asks_first" | "hands_to_you" | "cant";
export type LineCategory = "read" | "search" | "change" | "send" | "identity" | "data_out" | "money" | "closed" | "unclear";
export interface CardLine { group: LineGroup; category: LineCategory; words: string; door?: string }

const GROUPS: readonly string[] = ["goes_ahead", "asks_first", "hands_to_you", "cant"];
const CATEGORIES: readonly string[] = ["read", "search", "change", "send", "identity", "data_out", "money", "closed", "unclear"];

/** The categories whose enforcement is live: only these may be drawn under Goes ahead. */
export const LIVE_CATEGORIES: readonly LineCategory[] = ["read", "search", "change", "send", "money"];

export type LinesOff =
  | { code: "line_shape"; index: number }
  | { code: "door_line"; door: string }
  | { code: "line_missing" | "line_twice" | "line_not_live" | "line_group" | "line_unopened"; category: LineCategory; want?: LineGroup[] }
  | { code: "unclear_line"; want: LineGroup }
  | { code: "unclear_unheld" }
  | { code: "money_figures_unsaid"; figure: string }
  | { code: "money_card_unagreed"; amount: number }
  | { code: "line_figure"; figure: string }
  | { code: "figure_elsewhere"; figure: string; category: LineCategory };

interface Grant { action?: unknown; tool_class?: unknown; kind_unknown?: unknown; gate?: unknown; gate_why?: unknown; gate_else?: unknown; opens?: unknown }
interface Card { on_exceed?: unknown; grants?: unknown; aggregates?: unknown }
interface Limit { quantity: string; limit: number; window?: string; per?: string; origin?: "owner" | "proposed" }

const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
/** A browser tool's name without its grant's four-letter suffix (browse_open_4vxj). */
const browserTool = (action: string) => /^(browse_[a-z_]+?)(?:_[a-z0-9]{4})?$/.exec(action)?.[1];
const BROWSER_READS = new Set(["browse_open", "browse_read", "browse_find", "browse_view", "browse_look", "browse_product", "browse_product_data", "browse_checkout"]);

/** The category a drafted grant opens, read from structure only. `readOnly`: its app marks the tool read-only. */
export function categoryOf(g: Grant, readOnly: boolean): LineCategory {
  if (g.kind_unknown === true) return "unclear";
  // tafs cloud's own item tools, on its fixed item Cards with no class: writing the taf's items is a change, reading them a read.
  const item = ITEM_CARDS.find((c) => (c.actions as readonly string[]).includes(fold(g.action)));
  if (item) return item.id === "items-write" ? "change" : "read";
  // A tool whose calls may hand out access (a share link, an invite): KIFF asks for those whatever its class (gate_why).
  if (fold(g.gate_why) === "access") return "data_out";
  const action = fold(g.action);
  const browser = browserTool(action);
  if (browser && (BROWSER_READS.has(browser) || browser === "browse_act" || browser === "browse_pay" || browser === "browse_hand" || browser === "browse_hand_result")) {
    if (BROWSER_READS.has(browser)) return "read";
    if (browser === "browse_act") return "search";
    if (browser === "browse_pay") return "money";
    return "identity";
  }
  switch (fold(g.tool_class)) {
    case "read": return "read";
    case "money": return readOnly ? "read" : "money";
    case "send": return "send";
    case "write": case "delete": case "irreversible": return "change";
    default: return "unclear";
  }
}

/** The amounts (in minor units) the Cards cap on money tools: each call's cap and every total on an amount, per item too. */
function moneyAmounts(cards: readonly unknown[], tools: ReadonlyMap<string, { category: LineCategory }>): number[] {
  const out = new Set<number>();
  for (const raw of cards) {
    const card = raw as Card;
    const grants = (Array.isArray(card.grants) ? card.grants : []) as Array<Grant & { per_action_max?: unknown }>;
    const money = grants.filter((g) => tools.get(fold(g.action))?.category === "money");
    if (!money.length) continue;
    for (const g of money) for (const c of (Array.isArray(g.per_action_max) ? g.per_action_max : []) as Array<{ quantity?: unknown; max?: unknown }>) {
      if (fold(c.quantity).startsWith("sum(") && typeof c.max === "number") out.add(c.max);
    }
    for (const a of (Array.isArray(card.aggregates) ? card.aggregates : []) as Array<{ quantity?: unknown; limit?: unknown }>) {
      if (fold(a.quantity).startsWith("sum(") && typeof a.limit === "number") out.add(a.limit);
    }
  }
  return [...out];
}

/**
 * The figures the Cards covering these tools hold, as a person reads them: a count as is, an amount in each of the rules'
 * currencies' units (the Cards keep minor units).
 */
function cardFigures(cards: readonly unknown[], actions: readonly string[], exps: readonly number[]): number[] {
  const out: number[] = [];
  const add = (quantity: unknown, value: unknown) => {
    if (typeof value !== "number") return;
    if (fold(quantity).startsWith("sum(")) for (const e of exps) out.push(value / 10 ** e);
    else out.push(value);
  };
  for (const raw of cards) {
    const card = raw as Card;
    const grants = (Array.isArray(card.grants) ? card.grants : []) as Array<Grant & { per_action_max?: unknown }>;
    const mine = grants.filter((g) => actions.includes(fold(g.action)));
    if (!mine.length) continue;
    for (const g of mine) for (const c of (Array.isArray(g.per_action_max) ? g.per_action_max : []) as Array<{ quantity?: unknown; max?: unknown }>) add(c.quantity, c.max);
    for (const a of (Array.isArray(card.aggregates) ? card.aggregates : []) as Array<{ quantity?: unknown; limit?: unknown; origin?: unknown }>) {
      if (fold(a.origin) !== "guard") add(a.quantity, a.limit);
    }
  }
  return out;
}

/** Whether a Card's count is 0 a calendar day for every call it covers: no call fits within it. */
function zeroADay(card: Card): boolean {
  const totals = (Array.isArray(card.aggregates) ? card.aggregates : []) as Array<{ quantity?: unknown; limit?: unknown; window?: unknown; per?: unknown }>;
  return totals.some((a) => fold(a.quantity) === "count" && a.limit === 0 && fold(a.window) === "calendar_day" && !fold(a.per));
}

/** A Card that comes home at 0 a day: it holds every call it covers for the owner. */
function holdsEveryCall(card: Card): boolean {
  return fold(card.on_exceed) === "owner" && zeroADay(card);
}

/** A Card that doesn't come home (set to refuse, or with no policy, as KIFF reads it) at 0 a day: it lets no call through. */
function refusesEveryCall(card: Card): boolean {
  return fold(card.on_exceed) !== "owner" && zeroADay(card);
}

/**
 * The figures the owner gave, as a person reads them: an amount in its currency's units (20400 EUR minor units is 204;
 * 1500 JPY is 1500), a count as is. An amount in a currency whose units aren't known writes no figure at all.
 */
function ownersFigures(rules: ReadonlyArray<{ limits?: Limit[]; currency?: string }>): number[] {
  // The lines are checked only where they're on, and there the approval's tap agrees to the figures the rules notice
  // showed, whoever proposed them: so every agreed figure may be written, and the money line must write its amounts.
  const out: number[] = [];
  for (const r of rules) for (const l of r.limits ?? []) {
    if (!fold(l.quantity).startsWith("sum(")) {
      out.push(l.limit);
      continue;
    }
    const exp = exponentOf(r.currency ?? "");
    if (exp !== null) out.push(l.limit / 10 ** exp);
  }
  return out;
}

/**
 * The numbers a line's words say, each with how it was written. A separator before exactly three digits groups thousands
 * ("1.500", "1,500", "1 500" are 1500); a point or comma before one or two is the decimal mark ("204,00" is 204, "1.5" is
 * 1.5). A space joins only a thousands group, and a separator followed by a space ends the number: "15 2" and "1, 2" are
 * two numbers, never 152 or 1.2 (a list of counts read as a decimal would send Coach to redraft a line that holds).
 */
function numbersIn(words: string): Array<{ written: string; value: number }> {
  const out: Array<{ written: string; value: number }> = [];
  // A space between digits may be a plain one, a no-break space, or the narrow no-break space French writes ("1 500").
  for (const m of words.matchAll(/\d+(?:[.,\u00a0\u202f ]\d+)*/g)) {
    const pieces = m[0].split(/([.,\u00a0\u202f ])/);
    let written = pieces[0]!;
    let whole = pieces[0]!;
    let frac = "";
    const flush = () => out.push({ written, value: Number(whole) + (frac ? Number(frac) / 10 ** frac.length : 0) });
    for (let i = 1; i < pieces.length; i += 2) {
      const sep = pieces[i]!;
      const group = pieces[i + 1]!;
      const space = sep === " " || sep === "\u00a0" || sep === "\u202f";
      if (group.length === 3 && frac === "") whole += group;
      else if (!space && frac === "") frac = group;
      else {
        flush();
        written = whole = group;
        frac = "";
        continue;
      }
      written += sep + group;
    }
    flush();
  }
  return out;
}

/**
 * The first way the draft's lines say something its Cards don't do, or undefined when they hold. `tools` are the grant's
 * tools as its app lists them (read_only marks a money lookup); `doors` are the taf's doors and their replies.
 */
export function cardLinesOff(input: {
  cards: readonly unknown[];
  tools: ReadonlyArray<{ name?: string; tool?: string; read_only?: boolean }>;
  rules: ReadonlyArray<{ limits?: Limit[]; currency?: string }>;
  lines: readonly CardLine[];
  doors: ReadonlyArray<{ id: string; replies?: "ask" | "auto" }>;
}): LinesOff | undefined {
  const { cards, tools, rules, lines, doors } = input;
  for (const [index, l] of lines.entries()) {
    if (!l || !GROUPS.includes(l.group) || !CATEGORIES.includes(l.category) || typeof l.words !== "string" || !l.words.trim()) return { code: "line_shape", index };
  }

  // A door that replies writes to the person who wrote: its line says so, in the group its replies make true.
  const replying = new Map(doors.filter((d) => d.replies === "auto" || d.replies === "ask").map((d) => [d.id, d.replies!]));
  for (const l of lines) if (l.door !== undefined && !replying.has(l.door)) return { code: "door_line", door: l.door };
  for (const [id, replies] of replying) {
    const want: LineGroup = replies === "auto" ? "goes_ahead" : "asks_first";
    const mine = lines.filter((l) => l.door === id);
    if (mine.length !== 1 || mine[0]!.group !== want || mine[0]!.category !== "send") return { code: "door_line", door: id };
  }

  // What the Cards open, and whether a Card holds every call of a category.
  const readOnly = new Set(tools.filter((t) => t.read_only).map((t) => fold(t.name || t.tool)));
  // Every Card covering a call applies, so a tool's calls are held when any Card covering it holds every call; a category
  // asks only when every tool in it is held, since its one line speaks for all of them.
  const heldTool = new Map<string, { category: LineCategory; held: boolean; shut?: boolean }>();
  // A tool that hands out access on only some calls (gate_why access, with gate_else for the others) opens two
  // categories: data_out for the calls that hand out, and its own class's for the rest, held as gate_else says.
  const otherCalls = new Map<string, { category: LineCategory; held: boolean; shut?: boolean }>();
  const opensMoneyTool = new Set<string>();
  for (const raw of cards) {
    const card = raw as Card;
    for (const g of (Array.isArray(card.grants) ? card.grants : []) as Grant[]) {
      const action = fold(g.action);
      const seen = heldTool.get(action);
      // KIFF's own word on the grant (gate "asks": every call asks its owner) holds it too, whatever the Card counts.
      heldTool.set(action, { category: seen?.category ?? categoryOf(g, readOnly.has(action)), held: (seen?.held ?? false) || holdsEveryCall(card) || fold(g.gate) === "asks", shut: (seen?.shut ?? false) || refusesEveryCall(card) });
      const otherwise = fold(g.gate_else);
      if (fold(g.gate_why) === "access" && otherwise && otherwise !== "closed") {
        const was = otherCalls.get(action);
        otherCalls.set(action, { category: was?.category ?? categoryOf({ ...g, gate_why: undefined }, readOnly.has(action)), held: (was?.held ?? false) || holdsEveryCall(card) || otherwise === "asks", shut: (was?.shut ?? false) || refusesEveryCall(card) });
      }
      if (Array.isArray(g.opens) && (g.opens as Array<{ class?: unknown }>).some((o) => fold(o.class) === "money")) opensMoneyTool.add(action);
    }
  }
  // A money tool no Card opens money for is refused by KIFF on every call: closed, never opened, and drawn in a Can't line,
  // so a refund Card that can't move money never reads like one that can. One Card opening it is enough to open it.
  const closedMoney = new Set<string>();
  for (const [action, { category }] of [...heldTool, ...otherCalls]) {
    if (category === "money" && browserTool(action) !== "browse_pay" && !opensMoneyTool.has(action)) closedMoney.add(action);
  }
  // A tool is shut when any Card covering it refuses every call: KIFF applies every covering Card. A category is shut
  // when every tool in it is: its line is under Can't.
  const opened = new Map<LineCategory, { held: boolean; shut: boolean }>();
  for (const [action, { category, held, shut }] of [...heldTool, ...otherCalls]) {
    if (closedMoney.has(action) && category === "money") continue;
    const seen = opened.get(category);
    opened.set(category, { held: (seen?.held ?? true) && (held || !!shut), shut: (seen?.shut ?? true) && !!shut });
  }

  const own = lines.filter((l) => l.door === undefined);
  for (const [category, { held, shut }] of opened) {
    if (category === "unclear") continue;
    const mine = own.filter((l) => l.category === category);
    if (mine.length === 0) return { code: "line_missing", category };
    if (mine.length > 1) return { code: "line_twice", category };
    const line = mine[0]!;
    const live = LIVE_CATEGORIES.includes(category);
    if (line.group === "goes_ahead" && !live && !shut) return { code: "line_not_live", category };
    // A money line hands the step to the person only when every money tool is the browser's pay, which hands its checkout
    // over; otherwise money follows what its Cards do, like every category.
    const moneyTools = [...heldTool.entries()].filter(([, t]) => t.category === "money");
    const payOnly = moneyTools.length > 0 && moneyTools.every(([action]) => browserTool(action) === "browse_pay");
    const want: LineGroup[] = shut ? ["cant"] : category === "identity" ? ["hands_to_you"]
      : category === "money" && payOnly ? (held ? ["asks_first", "hands_to_you"] : ["hands_to_you"])
      : held || !live ? ["asks_first"] : ["goes_ahead"];
    if (!want.includes(line.group)) return { code: "line_group", category, want };
  }
  if (closedMoney.size && !opened.has("money") && !own.some((l) => l.category === "money")) return { code: "line_missing", category: "money", want: ["cant"] };
  for (const l of own) {
    // The closed group names what no Card lets through (change, send, data leaving): only ever under Can't.
    if (l.category === "closed" && l.group !== "cant") return { code: "line_group", category: "closed", want: ["cant"] };
    if (l.category === "unclear" || l.category === "closed" || l.group === "cant") continue;
    if (!opened.has(l.category)) return { code: "line_unopened", category: l.category };
  }

  // A tool no rule knows that runs unheld: no line can say what it does, so it goes on a Card that holds it, or off.
  // A shut one never runs, so nothing runs unheld; its line is under Can't.
  if (opened.has("unclear") && !opened.get("unclear")!.held && !opened.get("unclear")!.shut) return { code: "unclear_unheld" };
  // One unclear line: it asks only where a Card holds such calls; else nothing would ever ask, so it can't.
  const unclear = own.filter((l) => l.category === "unclear");
  const wantUnclear: LineGroup = opened.get("unclear")?.held && !opened.get("unclear")?.shut ? "asks_first" : "cant";
  if (unclear.length !== 1 || unclear[0]!.group !== wantUnclear) return { code: "unclear_line", want: wantUnclear };

  // The money line names every amount the agreed rules set: with one approval, the person's tap on the lines is what makes
  // those figures theirs, so a refund Card is never approved under a line that shows no amount.
  const moneyLine = own.find((l) => l.category === "money" && l.group !== "cant");
  if (moneyLine) {
    // Each amount a money Card holds is one the agreed rules set, so the line below says it: a Card's cap no rules notice
    // showed (none came first, or it differs) can't be said, since the person never saw it, so it's refused, never unsaid.
    const agreed = new Set(rules.flatMap((r) => (r.limits ?? []).filter((l) => fold(l.quantity).startsWith("sum(")).map((l) => l.limit)));
    const unagreed = moneyAmounts(cards, heldTool).find((a) => !agreed.has(a));
    if (unagreed !== undefined) return { code: "money_card_unagreed", amount: unagreed };
    const said = numbersIn(moneyLine.words).map((n) => n.value);
    // Every amount the agreed rules set, per item too ("up to 300 a order"), each in its own rule's currency. The Cards on a
    // money tool are those rules exactly (money_cards refuses any other), so their amounts are these.
    for (const r of rules) {
      const exp = exponentOf(r.currency ?? "");
      for (const l of r.limits ?? []) {
        if (!fold(l.quantity).startsWith("sum(")) continue;
        const value = exp === null ? undefined : l.limit / 10 ** exp;
        if (value === undefined || !said.some((v) => Math.abs(v - value) < 1e-9)) return { code: "money_figures_unsaid", figure: String(value ?? l.limit) };
      }
    }
  }

  const figures = ownersFigures(rules);
  for (const l of lines) for (const n of numbersIn(l.words)) {
    if (!figures.some((f) => Math.abs(f - n.value) < 1e-9)) return { code: "line_figure", figure: n.written };
  }
  // A line's figure is its own Cards': "on its own up to 20 a day" over sends is a figure a Card covering a send holds, never
  // one agreed for another kind of call, so a line never promises a limit the calls it speaks for don't have.
  const exps = [...new Set(rules.map((r) => exponentOf(r.currency ?? "")).filter((e): e is number => e !== null))];
  for (const l of own) {
    if (l.group === "cant" || l.category === "closed" || l.category === "unclear") continue;
    const held = cardFigures(cards, [...heldTool, ...otherCalls].filter(([, t]) => t.category === l.category).map(([a]) => a), exps);
    for (const n of numbersIn(l.words)) {
      if (!held.some((f) => Math.abs(f - n.value) < 1e-9)) return { code: "figure_elsewhere", figure: n.written, category: l.category };
    }
  }
  return undefined;
}

/**
 * Whether the Card's lines are checked at Approve for this account (`TAFS_CARD_LINES`): `on` for every account, or the
 * accounts it's on for, joined with `+` (or `;`), as `TAFS_PHONE_TENANTS` is. Unset or `off`, no account: a draft is
 * signed as before, with or without lines.
 */
export function cardLinesOn(tenant?: string): boolean {
  const v = (process.env.TAFS_CARD_LINES ?? "").trim();
  if (v === "on") return true;
  if (!v || v === "off" || !tenant) return false;
  return v.split(/[+;,]/).map((t) => t.trim()).filter(Boolean).includes(tenant);
}

/** What Coach hears for a refusal: what's wrong with the lines, in the check's own terms, and what to draft instead. */
export function linesOffWords(off: LinesOff | { code: "lines_none" }): string {
  switch (off.code) {
    case "lines_none": return "the draft carries no lines: beside its Cards it needs the Card's lines, one per category the Cards open plus one unclear line, each {group, category, words}.";
    case "line_shape": return `line ${off.index + 1} isn't {group, category, words}: a group (goes_ahead, asks_first, hands_to_you, cant), a category (read, search, change, send, identity, data_out, money, closed, unclear) and one sentence.`;
    case "door_line": return `the door "${off.door}" needs exactly one line of its own (door: "${off.door}", category send): goes_ahead when it answers on its own, asks_first when its replies wait for the owner; and a line names only a door that replies.`;
    case "line_missing": return `the Cards open ${off.category}, and no line says so: add one line for ${off.category}, in the group its Cards make true.`;
    case "line_twice": return `${off.category} has two lines: keep one.`;
    case "figure_elsewhere": return `The ${off.category} line says ${off.figure}, and no Card covering those calls holds that figure: a line's figures are its own calls' limits. Say the figure on the line of the calls it limits, or leave it off.`;
    case "line_not_live": return `${off.category} can't go ahead yet, whatever the Card does: its line goes under asks_first.`;
    case "line_group": return `the line for ${off.category} is in a group its Cards don't make true: put it under ${(off.want ?? []).join(" or ")}.`;
    case "line_unopened": return `no Card opens ${off.category}, so its line can only be under cant, or dropped.`;
    case "unclear_line": return `one unclear line, under ${off.want}: ${off.want === "cant" ? "no Card holds a call it can't read, so it doesn't do it" : "a Card holds such calls for the owner"}.`;
    case "unclear_unheld": return "a tool no rule knows runs within the Card's figures, unheld, so no line can say what it does: put it on a Card that asks the owner each call (a count of 0 a day, over ask), or leave it off.";
    case "money_card_unagreed": return `a money Card holds an amount (${off.amount} in minor units) the rules notice didn't show, so no line can say it: show the owner the rules notice with each amount first, then draft the Cards from it.`;
    case "money_figures_unsaid": return `the money line doesn't say ${off.figure}, an amount the agreed rules set: the person agrees once, on the lines, so the money line names every amount the rules notice showed, per item too, each in its rule's currency.`;
    case "line_figure": return `a line says "${off.figure}", which isn't one of the owner's own figures: write only a figure the owner gave, never one you worked out or KIFF's own count.`;
  }
}

/** The line Coach's start carries where the Card's lines are on: the approval is the agreement, with no separate Agree. */
export const CARD_LINES_LINE = "The Card's lines are on for this account (from tafs cloud, cards).";
