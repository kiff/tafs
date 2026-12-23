/**
 * What the person agreed, held to what KIFF will do. A draft made from rules (kiff/cloud, reference-agent-drafts, "From
 * rules, in place of Cards") answers their digest and `holds`: for each tool, what its Cards do once the draft is
 * confirmed, read from the Cards by the code that decides a call, never from the rules it was given.
 *
 * `rulesDigest` is this side's own digest of the rules, made from what the person's yes is bound to. `heldOff` is every
 * difference between the rules and `holds`, both ways round: a rule KIFF doesn't hold, and a tool nobody agreed to.
 */
import { createHash } from "node:crypto";
import { canonical } from "./jcs.js";

/** One figure: of what (`count`, `sum(<argument>)`), how much, over what (`each` call, or a Card's window), and what happens past it. */
export interface RuleLimit { of: string; most: number; currency?: string; window: string; past: "asks" | "refused"; per?: string }
/** What the person agreed for one tool. A field they gave no answer for isn't there. */
export interface Rule { tool: string; on?: string; each_call: "runs" | "asks"; limits?: RuleLimit[]; wait?: string }
/** Which of the account's tools a rule is for, by KIFF's name for it. */
export interface RuleAction { tool: string; on?: string; action: string }
/** What KIFF holds of one tool (a draft's `holds`). `some`: it asks about some of the tool's calls, by what they do. */
export interface HeldTool {
  action: string;
  each_call: "runs" | "asks" | "some" | "refused";
  limits: RuleLimit[];
  wait_seconds?: number;
  opens: Array<{ class: string; argument?: string; value?: string; within?: boolean }>;
  ceiling: boolean;
}

/** One difference between what was agreed and what KIFF holds. */
export type HeldOff =
  | { kind: "no_tool"; tool: string } // a rule for none of the account's tools
  | { kind: "not_held"; tool: string; action: string } // a rule's tool on no Card
  | { kind: "not_agreed"; action: string } // a tool on a Card, and in no rule
  | { kind: "each_call"; tool: string; action: string; agreed: Rule["each_call"]; held: HeldTool["each_call"] }
  | { kind: "limit_missing" | "limit_added"; tool: string; action: string; limit: RuleLimit }
  | { kind: "wait"; tool: string; action: string; agreed: string; held?: number }
  | { kind: "opening"; tool: string; action: string; class: string };

const RULE_FIELDS = new Set(["tool", "on", "each_call", "limits", "wait"]);
const LIMIT_FIELDS = new Set(["of", "most", "currency", "window", "past", "per"]);

/** Byte order, as KIFF's: UTF-16's own puts some letters elsewhere. */
const bytes = (a: string | undefined, b: string | undefined) => Buffer.compare(Buffer.from(a ?? ""), Buffer.from(b ?? ""));

const inOrder = (a: RuleLimit, b: RuleLimit) =>
  bytes(a.of, b.of) || bytes(a.per, b.per) || bytes(a.window, b.window) || bytes(a.past, b.past) || a.most - b.most;

/** An object without what nobody answered; one with a field this side doesn't know is refused, never left out in silence. */
function known(o: object, fields: ReadonlySet<string>): Record<string, unknown> {
  const said = Object.entries(o).filter(([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && !v.length));
  const other = said.find(([k]) => !fields.has(k));
  if (other) throw new Error(`rules: "${other[0]}" is a field this side doesn't know`);
  return Object.fromEntries(said);
}

/** The digest of the rules, the same as KIFF's (its contract/testdata/rules.json). Throws on a field it doesn't know. */
export function rulesDigest(rules: readonly Rule[]): string {
  const said = [...rules].sort((a, b) => bytes(a.tool, b.tool) || bytes(a.on, b.on)).map((r) => known({
    ...r,
    limits: [...(r.limits ?? [])].sort(inOrder).map((l) => known({ ...l, currency: l.currency?.toUpperCase() }, LIMIT_FIELDS)),
  }, RULE_FIELDS));
  return createHash("sha256").update(`kiff.rules.v1\n${canonical(said)}`, "utf8").digest("hex");
}

const sameLimit = (a: RuleLimit, b: RuleLimit) => a.most === b.most && inOrder(a, b) === 0 && (a.currency ?? "").toUpperCase() === (b.currency ?? "").toUpperCase();

/** A wait as a rule writes it ("2h", "1h30m"), in seconds. */
function seconds(wait: string): number | undefined {
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(wait);
  return m && wait ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : undefined;
}

/**
 * Every difference between the rules and what KIFF holds, none when they're the same. `classOf` is KIFF's class of a tool,
 * as the draft's Cards say it: the one class an opening of KIFF's may be of.
 *
 * What KIFF adds and may: its ceiling; how long a question waits when nobody said; asking about some calls of a tool that
 * runs; and the opening a tool's own class needs. A money opening that isn't within the Card's figures, on a tool that
 * runs, is none of those.
 */
export function heldOff(rules: readonly Rule[], actions: readonly RuleAction[], holds: readonly HeldTool[], classOf: (action: string) => string | undefined): HeldOff[] {
  const off: HeldOff[] = [];
  const agreed = new Set<string>();
  const name = (action: string) => action.toLowerCase();
  for (const rule of rules) {
    const { tool } = rule;
    const mine = actions.filter((a) => a.tool === tool && (!rule.on || a.on === rule.on));
    if (!mine.length) off.push({ kind: "no_tool", tool });
    for (const { action } of mine) {
      agreed.add(name(action));
      const held = holds.find((h) => name(h.action) === name(action));
      if (!held) {
        off.push({ kind: "not_held", tool, action });
        continue;
      }
      if (held.each_call !== rule.each_call && !(rule.each_call === "runs" && held.each_call === "some")) {
        off.push({ kind: "each_call", tool, action, agreed: rule.each_call, held: held.each_call });
      }
      // Where every call asks, a figure for one call past which it asks says nothing more, and KIFF writes no Card for it.
      const limits = (rule.limits ?? []).filter((l) => !(rule.each_call === "asks" && l.window === "each" && l.past === "asks"));
      for (const limit of limits) if (!held.limits.some((h) => sameLimit(limit, h))) off.push({ kind: "limit_missing", tool, action, limit });
      for (const limit of held.limits) if (!limits.some((l) => sameLimit(l, limit))) off.push({ kind: "limit_added", tool, action, limit });
      if (rule.wait && seconds(rule.wait) !== held.wait_seconds) {
        off.push({ kind: "wait", tool, action, agreed: rule.wait, ...(held.wait_seconds === undefined ? {} : { held: held.wait_seconds }) });
      }
      for (const o of held.opens) {
        if (o.class !== classOf(action) || (o.class === "money" && !o.within && held.each_call !== "asks")) off.push({ kind: "opening", tool, action, class: o.class });
      }
    }
  }
  for (const { action } of holds) if (!agreed.has(name(action))) off.push({ kind: "not_agreed", action });
  return off;
}
