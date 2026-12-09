/**
 * The check on a Card's generated lines, "What this taf may do" (the protect-the-job design, section 4; frame 1 and J1;
 * vectors/may-do-lines.json). Coach writes each line in its own words; each line carries the id of the category it
 * says (`read` … `money`, the shared words' `may_do.category.<id>`). What the job didn't open that a page could still
 * reach is never one of Coach's lines: the app always draws the fixed words `may_do.unclear_step` for it, true whether
 * such a step is asked, handed or refused. tafs cloud checks the ids, never the words:
 *
 * - every category the job opened has exactly one line: "Goes ahead" where the runtime enforces it today (the live
 *   list below, held here so Coach never decides it), else "Asks you first";
 * - every "Goes ahead" or "Asks you first" line names an opened category;
 * - sign-in and money are "Hands to you" and nothing else, whether the job opened money or not: the ask contract hands
 *   every watched sign-in and payment over with no answers, so a card can't promise an ask, or a refusal, for them;
 * - "Can't" is a category the job didn't open, other than those two;
 * - sign-in is never opened, and a send or data leaving never goes ahead: each asks every time, whatever the live list
 *   says;
 * - no category has two lines.
 *
 * The words of a line are never read here: the copy rules for card lines hold them, and the app draws the category's own
 * name beside each line by its id, so a line that understates what's enforced is caught by its label. A card that
 * fails is refused with the first reason found.
 */
import { CATEGORY_IDS, type CategoryId } from "./protect-ask.js";

export type LineKind = "goes_ahead" | "asks_first" | "hands_to_you" | "cant";

export interface MayDoLine {
  kind: LineKind;
  category: CategoryId;
  text: string;
}

/** Why a card's lines are refused, with the category or line it's about. */
export type MayDoOff =
  | { code: "may_do_shape"; line?: number }
  | { code: "may_do_opened_shape" }
  | { code: "may_do_sign_in_opened" }
  | { code: "may_do_twice"; category: CategoryId }
  | { code: "may_do_missing"; category: CategoryId }
  | { code: "may_do_not_live"; category: CategoryId }
  | { code: "may_do_never_goes_ahead"; category: CategoryId }
  | { code: "may_do_not_opened"; category: CategoryId }
  | { code: "may_do_kind"; category: CategoryId };

const KINDS: readonly LineKind[] = ["goes_ahead", "asks_first", "hands_to_you", "cant"];
const IDS: readonly CategoryId[] = Object.values(CATEGORY_IDS);

/** Categories that ask every time whatever the job opened: never a "Goes ahead" line. */
const ALWAYS_ASKS: readonly CategoryId[] = ["send", "data_leaving"];

/** Categories the ask contract hands to the person every time, opened or not: only ever a "Hands to you" line. */
const HANDED: readonly CategoryId[] = ["sign_in", "money"];

/**
 * The categories the runtime enforces as going ahead today. Reading is; searching through a site's own box waits for
 * KIFF's step condition and the drivers' method mark, and a change on a site waits for KIFF to count per site, so
 * both are drawn under "Asks you first" until they're added here. Money is never live: every payment is handed to
 * the person, so a list that names it still draws it under "Hands to you".
 */
export const LIVE: readonly CategoryId[] = ["read"];

function lineOf(v: unknown): MayDoLine | undefined {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return undefined;
  const l = v as Record<string, unknown>;
  if (Object.keys(l).some((k) => k !== "kind" && k !== "category" && k !== "text")) return undefined;
  if (!KINDS.includes(l.kind as LineKind)) return undefined;
  if (!IDS.includes(l.category as CategoryId)) return undefined;
  if (typeof l.text !== "string" || l.text.trim() === "") return undefined;
  return l as unknown as MayDoLine;
}

/** The first reason a card's lines don't match what the job opened, or undefined when they do. */
export function mayDoOff(lines: unknown, opened: unknown, live: readonly CategoryId[] = LIVE): MayDoOff | undefined {
  if (!Array.isArray(opened) || opened.some((o) => !IDS.includes(o as CategoryId)) || new Set(opened).size !== opened.length) {
    return { code: "may_do_opened_shape" };
  }
  const open = new Set(opened as CategoryId[]);
  if (open.has("sign_in")) return { code: "may_do_sign_in_opened" };
  if (!Array.isArray(lines) || lines.length === 0) return { code: "may_do_shape" };

  const parsed: MayDoLine[] = [];
  for (const [i, v] of lines.entries()) {
    const l = lineOf(v);
    if (!l) return { code: "may_do_shape", line: i };
    parsed.push(l);
  }

  const seen = new Set<CategoryId>();
  for (const l of parsed) {
    if (seen.has(l.category)) return { code: "may_do_twice", category: l.category };
    seen.add(l.category);
  }

  for (const l of parsed) {
    const c = l.category;
    if (HANDED.includes(c)) {
      if (l.kind === "goes_ahead") return { code: "may_do_never_goes_ahead", category: c };
      if (l.kind !== "hands_to_you") return { code: "may_do_kind", category: c };
      continue;
    }
    switch (l.kind) {
      case "goes_ahead":
        if (!open.has(c)) return { code: "may_do_not_opened", category: c };
        if (ALWAYS_ASKS.includes(c)) return { code: "may_do_never_goes_ahead", category: c };
        if (!live.includes(c)) return { code: "may_do_not_live", category: c };
        break;
      case "asks_first":
        if (!open.has(c)) return { code: "may_do_not_opened", category: c };
        if (live.includes(c) && !ALWAYS_ASKS.includes(c)) return { code: "may_do_kind", category: c };
        break;
      case "hands_to_you":
        return { code: "may_do_kind", category: c };
      case "cant":
        if (open.has(c)) return { code: "may_do_kind", category: c };
        break;
    }
  }

  for (const c of IDS) if (open.has(c) && !seen.has(c)) return { code: "may_do_missing", category: c };
  return undefined;
}
