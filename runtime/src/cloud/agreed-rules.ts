/**
 * The rules a person agreed, in the one shape a notice, Coach's draft and KIFF all have (kiff/cloud `cardrules.Rule`), and
 * what KIFF says its Cards hold, compared with them (docs/coach.md, "KIFF writes the Card").
 *
 * KIFF writes the Cards from the rules and answers two things: the digest of the rules it was given, and what the Cards it
 * wrote hold, tool by tool, read from the Cards and never from the rules. The digest is made here a second time, from the
 * notice the person's yes is for, so a draft made from other rules is never theirs. Then each tool is held to its rule, so
 * a Card that says anything else is never signed. No part writes the rules in another shape on the way.
 */
import { createHash } from "node:crypto";
import { CARD_WINDOWS } from "./card-grammar.js";

/** One figure: of what, how much, over what, and what happens past it. */
interface Figure { of: string; most: number; currency?: string; window: string; past: "asks" | "refused"; per?: string }
/** The account's tool a rule is for, by the name on the rule. */
interface RuleName { tool: string; on?: string }
/** A figure on a rule. `with` names the other rules it counts too: one total over them all ("never more than €410 a day in all"). */
export interface RuleLimit extends Figure { with?: RuleName[] }
/** A figure as KIFF reads it from a Card, on each tool it counts: `with` is then the other tools' own names (`action`). */
export interface HeldLimit extends Figure { with?: string[]; suggested?: boolean }
/** What may be bought, on the rule of the tool that pays a shop's checkout, and of no other. */
export interface RulePurchase { currency: string; ways?: string[]; categories: string[] }
/** What a person agreed for one tool. A field they gave no answer for isn't there. */
export interface CardRule { tool: string; on?: string; each_call: "runs" | "asks"; limits?: RuleLimit[]; wait?: string; purchase?: RulePurchase }

/**
 * Whose idea a thing of the rules was, as KIFF takes it: a tool, or one limit by its place in its rule, that was Coach's; or
 * with `words` a limit of the person's own, by the words they gave it in, as they typed them. KIFF shows them
 * beside the limit, for the person to read before they sign. With `kinds`, it's the kinds of shop of a rule that buys: a Card
 * names some, so where the person said none, Coach picked them. With `kind`, it's one of them that they named, with `words`,
 * what they typed for it: a quote shows that they said it, and not which kind they meant, so they read the two side by side.
 * With `for`, a tool of Coach's that it chose for another of the
 * rules: whether the person reads it as needed or as an idea is KIFF's to say, which knows what each of the two does.
 */
export interface RuleMark { tool: string; on?: string; limit?: number; words?: string; kinds?: true; kind?: string; for?: RuleName }

/** Whether a mark is of the tool itself, and of nothing on its rule. */
const ofTool = (m: RuleMark) => m.limit === undefined && !m.kinds && m.kind === undefined;

/** Whether two marks are of one thing: the same tool on the same connection, and there the tool, its kinds of shop, one of them or one figure. */
export const sameMark = (a: RuleMark, b: RuleMark) => a.tool === b.tool && (a.on ?? "") === (b.on ?? "") && a.limit === b.limit && !!a.kinds === !!b.kinds && a.kind === b.kind;

/** What a person agreed: the rules, whose idea they were, and what of them only stays as they signed it before (staysOn). */
export interface Agreed { rules: CardRule[]; marks: RuleMark[]; stays?: RuleMark[] }

/** A rule on a notice: the rule, and beside it what is no part of it (the person's words it and its limits are for, and Coach's own marks). */
interface NoticeRule { rule: CardRule; asked?: string; for?: RuleName; suggested: boolean; stays: boolean; marked: boolean[]; kept: boolean[]; said: Array<string | undefined>; /** On a purchase, what Coach says of its kinds of shop: that they were its pick, or the words each is from. */ kinds?: { suggested: boolean; asked: Array<Record<string, unknown> | undefined> } }

const RULES_MAX = 64;
/** The most of what somebody typed that KIFF takes beside a limit, in characters. */
const QUOTE_MAX = 120;
const named = (r: RuleName) => `${r.tool}\n${r.on ?? ""}`;
const text = (v: unknown, max = 128): v is string => typeof v === "string" && v.trim() === v && v !== "" && v.length <= max;
const only = (o: Record<string, unknown>, ...fields: string[]) => Object.keys(o).every((k) => fields.includes(k));
const object = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
const texts = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every((x) => text(x)) && new Set(v).size === v.length;

/** Whether a notice's rules are in this shape at all: the ones before it say `over`, and never `each_call`. */
export function inCardShape(notice: Record<string, unknown>): boolean {
  return notice.type === "notice" && Array.isArray(notice.rules) && notice.rules.some((r) => object(r)?.each_call !== undefined);
}

/** The longest time a total is over, on what a taf buys and on nothing else: KIFF has it for no other limit, so its grammar doesn't list it. */
export const BUYS_WINDOW = "rolling_30d";

function figureOf(l: Record<string, unknown>, buys: boolean): Figure | undefined {
  if (!only(l, "of", "most", "currency", "window", "past", "per", "asked", "suggested")) return undefined;
  if (l.of !== "count" && !(text(l.of) && /^sum\([A-Za-z0-9_.]{1,64}\)$/.test(l.of))) return undefined;
  if (!Number.isSafeInteger(l.most) || (l.most as number) < 0 || (l.past !== "asks" && l.past !== "refused")) return undefined;
  if (l.window !== "each" && !(typeof l.window === "string" && CARD_WINDOWS.has(l.window)) && !(buys && l.window === BUYS_WINDOW && l.of !== "count")) return undefined;
  if ((l.currency !== undefined && !(text(l.currency) && /^[A-Za-z]{3}$/.test(l.currency))) || (l.per !== undefined && !text(l.per, 64))) return undefined;
  return { of: l.of as string, most: l.most as number, window: l.window as string, past: l.past, ...(l.currency ? { currency: l.currency as string } : {}), ...(l.per ? { per: l.per as string } : {}) };
}

/** `with` as `one` reads each of its entries: none where the figure has none, and nothing at all where it isn't a total over a time or an entry can't be read. */
function counted<T>(v: unknown, window: string, one: (x: unknown) => T | undefined): { with?: T[] } | undefined {
  if (v === undefined) return {};
  if (!Array.isArray(v) || !v.length || v.length > RULES_MAX || window === "each") return undefined;
  const all = v.map(one);
  return all.some((x) => x === undefined) ? undefined : { with: all as T[] };
}

function nameOf(v: unknown): RuleName | undefined {
  const o = object(v);
  return o && only(o, "tool", "on") && text(o.tool) && (o.on === undefined || text(o.on)) ? { tool: o.tool, ...(o.on ? { on: o.on } : {}) } : undefined;
}

/** Whether `stays` says something else than that this only stays, or says it of what's marked as Coach's idea beside it: what stays was signed as it is. */
const staysUnread = (stays: unknown, ...suggested: unknown[]) => stays !== undefined && (stays !== true || suggested.some((s) => s !== undefined));

function limitOf(v: unknown, buys: boolean): RuleLimit | undefined {
  const { with: others, stays, ...l } = object(v) ?? {};
  const figure = staysUnread(stays, l.suggested) ? undefined : figureOf(l, buys);
  const and = figure && counted(others, figure.window, nameOf);
  return and && { ...figure, ...and };
}

function noticeRule(v: unknown): NoticeRule | undefined {
  const r = object(v);
  if (!r || !only(r, "tool", "on", "each_call", "limits", "wait", "purchase", "asked", "suggested", "for", "stays") || staysUnread(r.stays, r.suggested, object(r.purchase)?.suggested)) return undefined;
  const chosenFor = r.for === undefined ? undefined : nameOf(r.for);
  if (r.for !== undefined && !chosenFor) return undefined;
  if (!text(r.tool) || (r.on !== undefined && !text(r.on)) || (r.each_call !== "runs" && r.each_call !== "asks") || (r.wait !== undefined && !text(r.wait, 16))) return undefined;
  if (r.limits !== undefined && !Array.isArray(r.limits)) return undefined;
  const given = (r.limits ?? []) as unknown[];
  const limits = given.map((l) => limitOf(l, r.purchase !== undefined));
  if (limits.some((l) => !l)) return undefined;
  const p = object(r.purchase);
  if (r.purchase !== undefined && !(p && only(p, "currency", "ways", "categories", "asked", "suggested") && text(p.currency) && /^[A-Za-z]{3}$/.test(p.currency) && texts(p.categories) && (p.ways === undefined || texts(p.ways)))) return undefined;
  return {
    rule: { tool: r.tool, ...(r.on ? { on: r.on as string } : {}), each_call: r.each_call, ...(limits.length ? { limits: limits as RuleLimit[] } : {}),
      ...(r.wait ? { wait: r.wait as string } : {}), ...(p ? { purchase: { currency: p.currency as string, ...(p.ways ? { ways: p.ways as string[] } : {}), categories: p.categories as string[] } } : {}) },
    ...(typeof r.asked === "string" ? { asked: r.asked } : {}),
    ...(chosenFor ? { for: chosenFor } : {}),
    suggested: r.suggested === true,
    stays: r.stays === true,
    kept: given.map((l) => object(l)?.stays === true),
    marked: given.map((l) => object(l)?.suggested === true),
    said: given.map((l) => { const a = object(l)?.asked; return typeof a === "string" ? a : undefined; }),
    ...(p ? { kinds: { suggested: p.suggested === true, asked: Array.isArray(p.asked) ? p.asked.map(object) : [] } } : {}),
  };
}

/**
 * A notice's rules, whole or not at all: a field this doesn't know is never left out in silence, since the digest would then
 * be of other rules than the person read. An empty list is no rules in this shape: a taf with no tools has no Card.
 */
function noticeRules(notice: Record<string, unknown>): NoticeRule[] | undefined {
  if (!inCardShape(notice) || (notice.rules as unknown[]).length > RULES_MAX) return undefined;
  const out = (notice.rules as unknown[]).map(noticeRule);
  if (out.some((r) => !r)) return undefined;
  const rules = out as NoticeRule[], names = new Set(rules.map(({ rule }) => named(rule)));
  // A total counts other rules of this notice, each once, and never its own a second time.
  const counts = (rule: CardRule, l: RuleLimit) => { const w = (l.with ?? []).map(named); return new Set([...w, named(rule)]).size === w.length + 1 && w.every((n) => names.has(n)); };
  const another = ({ rule, for: f }: NoticeRule) => !f || (named(f) !== named(rule) && names.has(named(f)));
  return names.size === rules.length && rules.every(another) && rules.every(({ rule }) => (rule.limits ?? []).every((l) => counts(rule, l))) ? rules : undefined;
}

export function cardRulesOf(notice: Record<string, unknown>): CardRule[] | undefined {
  return noticeRules(notice)?.map((r) => r.rule);
}

/** Go's order of strings, which KIFF sorts by: their bytes. JavaScript's own is another for what lies past U+FFFF. */
const byBytes = (a = "", b = "") => Buffer.compare(Buffer.from(a), Buffer.from(b));
const inOrder = (a: RuleLimit, b: RuleLimit) => byBytes(a.of, b.of) || byBytes(a.per, b.per) || byBytes(a.window, b.window) || byBytes(a.past, b.past) || a.most - b.most || eachByName(a.with ?? [], b.with ?? []);
const byName = (a: RuleName, b: RuleName) => byBytes(a.tool, b.tool) || byBytes(a.on, b.on);
const eachByName = (a: readonly RuleName[], b: readonly RuleName[]) => a.reduce((d, x, i) => d || (b[i] ? byName(x, b[i]) : 1), 0) || a.length - b.length;

/** Canonical JSON (RFC 8785) of what rules are made of: objects by their keys' order, strings and whole numbers as JSON writes them. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(",")}}`;
  return JSON.stringify(v);
}

/** The digest of the rules, as KIFF makes it (`cardrules.Digest`): KIFF's own file of examples holds both to the same bytes. */
export function rulesDigest(rules: readonly CardRule[]): string {
  const upper = (s: string | undefined) => s?.toUpperCase() || undefined;
  const all = rules.map((r) => ({
    ...r,
    limits: r.limits?.length ? r.limits.map((l) => ({ ...l, currency: upper(l.currency), per: l.per || undefined, with: l.with && [...l.with].sort(byName) })).sort(inOrder) : undefined,
    purchase: r.purchase && { ...r.purchase, currency: upper(r.purchase.currency), categories: [...r.purchase.categories].sort(byBytes) },
  })).sort(byName);
  return createHash("sha256").update(`kiff.rules.v1\n${canonical(all)}`).digest("hex");
}

/** Words as they're compared: one case, one width, one space. */
const plainly = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();

/**
 * `quote` as it stands in what the person typed, in their own letters, or nothing where it doesn't. A fact and no reading of what they meant: Coach says which of
 * their words a tool is for, and this sees only that the words are theirs. Not a part of a longer word, where words have
 * spaces around them; a single letter is nobody's request.
 */
export function theirWords(quote: string | undefined, typed: readonly string[]): string | undefined {
  const q = plainly(quote ?? "");
  if ([...q].filter((c) => /[\p{L}\p{N}]/u.test(c)).length < 2) return undefined;
  const spaced = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c) && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Hangul}]/u.test(c);
  for (const t of typed) {
    const written = t.normalize("NFKC").replace(/\s+/gu, " ").trim(), said = plainly(t);
    for (let at = said.indexOf(q); at >= 0; at = said.indexOf(q, at + 1)) {
      const before = [...said.slice(0, at)].at(-1), after = [...said.slice(at + q.length)][0];
      if (!(spaced(before) && spaced(q[0])) && !(spaced(after) && spaced([...q].at(-1)))) {
        return written.length === said.length ? written.slice(at, at + q.length) : q;
      }
    }
  }
  return undefined;
}

/**
 * Each of a purchase's kinds of shop with the words its person named it in, or nothing unless every one has some: "from
 * stationery shops only" had stood on a card for two kinds, and its person had named one. So no kind goes twice, and none by
 * words that are another's or a part of them. That the words mean that kind is theirs to see.
 */
function kindsNamed(kinds: readonly string[], asked: ReadonlyArray<Record<string, unknown> | undefined>, typed: readonly string[]): Array<{ kind: string; words: string }> | undefined {
  if (asked.length !== kinds.length) return undefined;
  const each = kinds.flatMap((kind) => {
    const said = asked.find((a) => a?.kind === kind)?.words;
    const words = typeof said === "string" ? theirWords(said, typed) : undefined;
    return words && [...words].length <= QUOTE_MAX ? [{ kind, words }] : [];
  });
  const plain = each.map((k) => plainly(k.words));
  return each.length === kinds.length && !plain.some((a, i) => plain.some((b, j) => i !== j && b.includes(a))) ? each : undefined;
}

/**
 * What there is to say of whose idea a notice's rules were, in the notice's order. A figure is theirs when `figure` finds it
 * among their own; a tool when the words Coach says it's for are theirs, and never by a limit's, which can stand behind two
 * tools where they asked for one. A limit that Coach says is from words of theirs is
 * said with those words where they typed them, its figure found or not: "never more than €410 a day" had stood on a card that
 * asked past it, with nothing beside it to hold it against. A figure that isn't found, with no such words, is Coach's. Coach's own mark only ever adds
 * one: that it's missing proves nothing. What only stays at a change is asked of nobody: its person signed it as it is, in
 * whatever chat that was (staysOn). A tool or figure they signed before is theirs (`signed`). Kinds of shop are theirs
 * only where each has words of its own among what they typed (`kindsNamed`), and Coach's in every other case.
 */
export function marksOn(notice: Record<string, unknown>, typed: readonly string[], figure: (l: RuleLimit) => boolean, signed: ReadonlySet<string> = new Set()): RuleMark[] {
  return (noticeRules(notice) ?? []).flatMap(({ rule, asked, for: chosenFor, suggested, stays, marked, kept, said, kinds }): RuleMark[] => {
    const of = { tool: rule.tool, ...(rule.on ? { on: rule.on } : {}) };
    const own = stays || !suggested && (signed.has(rule.tool) || theirWords(asked, typed) !== undefined);
    const quoted = kinds && !stays && !kinds.suggested ? kindsNamed(rule.purchase!.categories, kinds.asked, typed) : undefined;
    return [...(own ? [] : [{ ...of, ...(chosenFor ? { for: chosenFor } : {}) }]), ...(quoted ? quoted.map((k) => ({ ...of, ...k })) : kinds && !stays ? [{ ...of, kinds: true as const }] : []), ...(rule.limits ?? []).flatMap((l, limit) => {
      if (kept[limit]) return [];
      const quote = marked[limit] ? undefined : theirWords(said[limit], typed);
      const words = quote && [...quote].length <= QUOTE_MAX ? { words: quote } : undefined;
      // A figure of their own needs no mark. With the words it's from beside it, they see where the rule says something else.
      return !marked[limit] && figure(l) && !words ? [] : [{ ...of, limit, ...words }];
    })];
  });
}

/** What of a notice's rules it says only stays, each as a mark names it: the rule but for its limits, and each limit by its place. */
export function staysOn(notice: Record<string, unknown>): RuleMark[] {
  return (noticeRules(notice) ?? []).flatMap(({ rule, stays, kept }) => keptOf(rule, stays, kept.flatMap((k, i) => (k ? [i] : []))));
}

const keptOf = (rule: CardRule, whole: boolean, limits: number[]): RuleMark[] => {
  const of = { tool: rule.tool, ...(rule.on ? { on: rule.on } : {}) };
  return [...(whole ? [of] : []), ...limits.map((limit) => ({ ...of, limit }))];
};

/**
 * What a change left as its owner signed it, by KIFF's own draft: `stays`, one for each of its rules and in their order. KIFF has
 * the Cards in force, and nobody else can say it. None where KIFF says nothing of it; undefined where it can't be read, and then
 * no yes is taken.
 */
export function keptByKIFF(rules: readonly CardRule[], said: unknown): RuleMark[] | undefined {
  if (said === undefined || said === null) return [];
  if (!Array.isArray(said) || said.length !== rules.length) return undefined;
  const out: RuleMark[] = [];
  for (const [i, s] of said.entries()) {
    const stay = object(s), rule = rules[i]!, limits = stay?.limits;
    if (!stay || typeof stay.each_call !== "boolean" || !Array.isArray(limits) || !limits.every((l): l is number => Number.isInteger(l) && l >= 0 && l < (rule.limits?.length ?? 0)) || new Set(limits).size !== limits.length) return undefined;
    out.push(...keptOf(rule, stay.each_call, limits));
  }
  return out;
}

/**
 * Whether the notice says nothing against what KIFF's draft says stays. A notice that says so has to say the same, all of it:
 * it's believed only from KIFF. One that says nothing of it is as every notice was before, and hides nothing.
 */
export function staysAgree(made: { rules: readonly CardRule[]; stays?: readonly RuleMark[] }, given: Agreed): boolean {
  if (!made.stays) return false;
  const theirs = given.stays ?? [], here = marksIn(made.rules, { rules: given.rules, marks: theirs });
  return !theirs.length || (here.length === theirs.length && here.length === made.stays.length && made.stays.every((m) => here.some((h) => sameMark(h, m))));
}

/**
 * The marks of `given` that hold for this draft: whose idea something was is no question where KIFF says that it only stays, since
 * its person signed it before. Whoever finishes the draft says these to KIFF, and whoever takes the yes looks for these on its Cards.
 */
export function marksOfDraft(made: { rules: readonly CardRule[]; stays?: readonly RuleMark[] }, given: Agreed): RuleMark[] {
  const stays = marksIn(given.rules, { rules: made.rules, marks: made.stays ?? [] });
  return given.marks.filter((m) => m.words !== undefined || !stays.some((s) => s.tool === m.tool && (s.on ?? "") === (m.on ?? "") && s.limit === m.limit));
}

/** A notice as it's shown, with each of `marks` that says an idea was Coach's on it, so that whoever reads it next finds them there. */
export function withMarks(notice: Record<string, unknown>, all: readonly RuleMark[]): Record<string, unknown> {
  const marks = all.filter((m) => m.words === undefined);
  if (!marks.length) return notice;
  const of = (r: Record<string, unknown>) => marks.filter((m) => m.tool === r.tool && (m.on ?? "") === ((r.on as string | undefined) ?? ""));
  return { ...notice, rules: (notice.rules as Array<Record<string, unknown>>).map((r) => ({
    ...r, ...(of(r).some(ofTool) ? { suggested: true } : {}),
    ...(of(r).some((m) => m.kinds) ? { purchase: { ...(r.purchase as Record<string, unknown>), suggested: true } } : {}),
    ...(Array.isArray(r.limits) ? { limits: r.limits.map((l: Record<string, unknown>, i) => (of(r).some((m) => m.limit === i) ? { ...l, suggested: true } : l)) } : {}),
  })) };
}

/** What the agent's Cards hold of one tool once the draft is confirmed, as KIFF reads it from the Cards (`holds`). */
export interface HeldTool {
  action: string;
  each_call: string;
  limits: HeldLimit[];
  suggested?: boolean;
  purchase?: RulePurchase;
  deliver_to?: Record<string, unknown>;
  wait_seconds?: number;
}

/** KIFF's `holds`, whole or not at all: one tool this can't read, a field nobody here knows among it, and there's nothing to take
 *  a yes on. `opens` and `ceiling` are known and not compared: what they mean for a call is in `each_call`. */
export function heldTools(v: unknown): HeldTool[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: HeldTool[] = [];
  for (const x of v) {
    const h = object(x);
    if (!h || !only(h, "action", "each_call", "limits", "suggested", "purchase", "deliver_to", "wait_seconds", "opens", "ceiling") || !text(h.action, 256) || !text(h.each_call) || !Array.isArray(h.limits)) return undefined;
    const limits: HeldTool["limits"] = [];
    for (const raw of h.limits) {
      const { wait_seconds: _wait, with: others, ...l } = object(raw) ?? {};
      const one = figureOf(l, h.purchase !== undefined), and = one && counted(others, one.window, (x) => (text(x, 256) ? x : undefined));
      if (!and) return undefined;
      limits.push({ ...one, ...and, ...(l.suggested === true ? { suggested: true } : {}) });
    }
    const p = object(h.purchase);
    if (h.purchase !== undefined && !(p && only(p, "currency", "ways", "categories") && text(p.currency) && texts(p.categories) && (p.ways === undefined || texts(p.ways)))) return undefined;
    if (h.wait_seconds !== undefined && !Number.isSafeInteger(h.wait_seconds)) return undefined;
    out.push({ action: h.action, each_call: h.each_call, limits, ...(h.suggested === true ? { suggested: true } : {}), ...(p ? { purchase: p as unknown as RulePurchase } : {}),
      ...(object(h.deliver_to) ? { deliver_to: object(h.deliver_to)! } : {}), ...(h.wait_seconds !== undefined ? { wait_seconds: h.wait_seconds as number } : {}) });
  }
  // A tool held twice is a shape KIFF never serves: compared once, the other would go unread.
  return new Set(out.map((h) => h.action.toLowerCase())).size === out.length ? out : undefined;
}

/**
 * `marks`, said of rules as another keeps them: each limit by its place there, since the order of a rule's limits is no part
 * of what was agreed. A mark on a rule or a limit that isn't there is left out, and the digest says that they differ.
 */
export function marksIn(kept: readonly CardRule[], given: { rules: readonly CardRule[]; marks: readonly RuleMark[] }): RuleMark[] {
  const at = (rules: readonly CardRule[], m: RuleMark) => rules.find((r) => r.tool === m.tool && (r.on ?? "") === (m.on ?? ""));
  return given.marks.flatMap((m) => {
    const there = at(kept, m), said = m.limit === undefined ? undefined : at(given.rules, m)?.limits?.[m.limit];
    if (!there) return [];
    if (m.limit === undefined) return [m];
    const limit = said ? (there.limits ?? []).findIndex((l) => same(l, said) && sameSet((l.with ?? []).map(named), (said.with ?? []).map(named))) : -1;
    return limit < 0 ? [] : [{ ...m, limit }];
  });
}

/** A rule and the account's tool it's for, as planque lists it. */
export interface RuleFor { rule: CardRule; action: string }

/** How a Card KIFF wrote says something else than the rule agreed: on which tool, and of what. */
export interface HeldOff { tool: string; what: "no_rule" | "no_card" | "asks" | "each_call" | "limit" | "extra_limit" | "wait" | "purchase" | "mark"; figure?: RuleLimit | HeldLimit; held?: string }

const HOUR = { h: 3600, m: 60, s: 1 } as const;
/** A wait as a Card spells one ("2h", "1h30m"), in seconds. */
function seconds(wait: string): number | undefined {
  if (!/^(\d+h)?(\d+m)?(\d+s)?$/.test(wait) || !wait) return undefined;
  return [...wait.matchAll(/(\d+)([hms])/g)].reduce((n, [, x, u]) => n + Number(x) * HOUR[u as keyof typeof HOUR], 0);
}

const same = (a: Figure, b: Figure) => a.of === b.of && a.most === b.most && a.window === b.window && a.past === b.past && (a.per ?? "") === (b.per ?? "")
  // A figure of money is held in the currency they read it in; KIFF names none only where it knows none.
  && (a.currency ?? "").toUpperCase() === (b.currency ?? "").toUpperCase();
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);

/**
 * Every way what KIFF's Cards hold isn't what was agreed; none when it's the same. Read from KIFF's data alone, never from a
 * sentence of its lines. KIFF may be stricter than a rule in one way without its being another rule: it asks about some calls
 * of a tool agreed to run (an event that invites somebody), and its line says so above the yes. A tool agreed to run that
 * asks each time is told apart (`asks`): it's money with no total, or a purchase
 * on an account where KIFF pays none that nobody approved, and the person is to hear it before they agree.
 * One total over several tools stands on one rule, and KIFF's Card holds it on each tool it counts, naming the others: held
 * on one of them alone, or beside other tools, it's another total than the one they agreed.
 */
export function heldOff(rules: readonly RuleFor[], holds: readonly HeldTool[], marks: readonly RuleMark[]): HeldOff[] {
  const out: HeldOff[] = [];
  const fold = (s: string) => s.toLowerCase();
  // A rule may be for one tool on two connections: each of them is one of its actions.
  const actions = (r: RuleName) => rules.filter((x) => named(x.rule) === named(r)).map((x) => fold(x.action));
  // Each figure on every tool it counts, with the rest of those tools, and whose idea it was.
  const agreed = [...new Map(rules.map(({ rule }) => [named(rule), rule])).values()].flatMap((rule) => (rule.limits ?? []).flatMap((figure, i) => {
    const suggested = marks.some((m) => m.limit === i && m.words === undefined && named(m) === named(rule));
    const all = [rule, ...(figure.with ?? [])].flatMap(actions);
    // What each call may be stands on each tool alone; a total over a time is one, over every tool it counts.
    return all.map((at) => ({ at, figure, suggested, beside: figure.window === "each" ? [] : all.filter((a) => a !== at) }));
  }));
  type Agreed = (typeof agreed)[number];
  const holdsIt = (l: Agreed, x: HeldLimit) => same(l.figure, x) && sameSet(l.beside, (x.with ?? []).map(fold));
  for (const h of holds) if (!rules.some((r) => fold(r.action) === fold(h.action))) out.push({ tool: h.action, what: "no_rule" });
  for (const { rule, action } of rules) {
    const off = (what: HeldOff["what"], more: Partial<HeldOff> = {}) => out.push({ tool: rule.tool, what, ...more });
    const h = holds.find((x) => fold(x.action) === fold(action));
    if (!h) { off("no_card"); continue; }
    const limits = agreed.filter((l) => l.at === fold(action));
    // What no Card needs to hold: a figure past which a call asks, where every call asks already.
    const needless = (l: Agreed) => l.figure.past === "asks" && h.each_call === "asks";
    if (rule.purchase || h.purchase) {
      const a = rule.purchase, b = h.purchase;
      if (!a || !b || a.currency.toUpperCase() !== b.currency.toUpperCase() || (a.ways ?? []).join() !== (b.ways ?? []).join() || !sameSet(a.categories, b.categories)) off("purchase");
    }
    if (rule.each_call === "asks" ? h.each_call !== "asks" : h.each_call !== "runs" && h.each_call !== "some") {
      off(rule.each_call === "runs" && h.each_call === "asks" ? "asks" : "each_call", { held: h.each_call });
    }
    for (const l of limits) if (!needless(l) && !h.limits.some((x) => holdsIt(l, x))) off("limit", { figure: l.figure });
    for (const x of h.limits) if (!limits.some((l) => holdsIt(l, x))) off("extra_limit", { figure: x });
    if (rule.wait && h.wait_seconds !== seconds(rule.wait)) off("wait");
    const mine = marks.filter((m) => m.tool === rule.tool && (m.on ?? "") === (rule.on ?? ""));
    if (mine.some(ofTool) !== !!h.suggested) off("mark");
    for (const l of limits) {
      const x = h.limits.find((y) => holdsIt(l, y));
      if (x && l.suggested !== !!x.suggested) off("mark", { figure: l.figure });
    }
  }
  return out;
}
