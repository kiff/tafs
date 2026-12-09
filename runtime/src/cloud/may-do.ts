/**
 * The check on a Card's generated lines, "What this taf may do" (the protect-the-job design, section 4; frame 1 and J1;
 * vectors/may-do-lines.json). Coach writes each line in its own words; each line carries the id of the category it
 * says (`read` … `money`, the shared words' `may_do.category.<id>`) or `closed`, the line naming what the job didn't
 * open that a page could still reach. tafs cloud checks the ids, never the words:
 *
 * - every category the job opened has exactly one line: "Goes ahead" where the runtime enforces it today (the live
 *   list below, held here so Coach never decides it), else "Asks you first";
 * - every "Goes ahead" or "Asks you first" line names an opened category, or is the closed group's ("Asks you first"
 *   only);
 * - "Hands to you" is sign-in, or money the job didn't open under the purchase rule; "Can't" is a category the job
 *   didn't open;
 * - sign-in is never opened, and a send, data leaving or money never goes ahead: each asks every time, whatever the
 *   live list says;
 * - no category has two lines.
 *
 * The words of a line are never read here: the copy rules for card lines hold them, and the app draws the category's own
 * name beside each line by its id, so a line that understates what's enforced is caught by its label. A card that
 * fails is refused with the first reason found.
 */
import { CATEGORY_IDS, type CategoryId } from "./protect-ask.js";

export type LineKind = "goes_ahead" | "asks_first" | "hands_to_you" | "cant";
export type LineId = CategoryId | "closed";

export interface MayDoLine {
  kind: LineKind;
  category: LineId;
  text: string;
}

/** Why a card's lines are refused, with the category or line it's about. */
export type MayDoOff =
  | { code: "may_do_shape"; line?: number }
  | { code: "may_do_opened_shape" }
  | { code: "may_do_sign_in_opened" }
  | { code: "may_do_twice"; category: LineId }
  | { code: "may_do_missing"; category: CategoryId }
  | { code: "may_do_not_live"; category: CategoryId }
  | { code: "may_do_never_goes_ahead"; category: CategoryId }
  | { code: "may_do_not_opened"; category: LineId }
  | { code: "may_do_kind"; category: LineId };

const KINDS: readonly LineKind[] = ["goes_ahead", "asks_first", "hands_to_you", "cant"];
const IDS: readonly CategoryId[] = Object.values(CATEGORY_IDS);

/** Categories that ask every time whatever the job opened: never a "Goes ahead" line. */
const ALWAYS_ASKS: readonly CategoryId[] = ["send", "data_leaving", "money"];

/**
 * The categories the runtime enforces as going ahead today. Reading is; searching through a site's own box waits for
 * KIFF's step condition and the drivers' method mark, and a change on a site waits for KIFF to count per site, so
 * both are drawn under "Asks you first" until they're added here. Money is never live: every purchase is confirmed
 * on its own, so a list that names it still draws it under "Asks you first".
 */
export const LIVE: readonly CategoryId[] = ["read"];

function lineOf(v: unknown): MayDoLine | undefined {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return undefined;
  const l = v as Record<string, unknown>;
  if (Object.keys(l).some((k) => k !== "kind" && k !== "category" && k !== "text")) return undefined;
  if (!KINDS.includes(l.kind as LineKind)) return undefined;
  if (l.category !== "closed" && !IDS.includes(l.category as CategoryId)) return undefined;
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

  const seen = new Set<LineId>();
  for (const l of parsed) {
    if (seen.has(l.category)) return { code: "may_do_twice", category: l.category };
    seen.add(l.category);
  }

  for (const l of parsed) {
    const c = l.category;
    if (c === "closed") {
      if (l.kind !== "asks_first") return { code: "may_do_kind", category: c };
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
        if (open.has(c) || (c !== "sign_in" && c !== "money")) return { code: "may_do_kind", category: c };
        break;
      case "cant":
        if (open.has(c)) return { code: "may_do_kind", category: c };
        break;
    }
  }

  for (const c of IDS) if (open.has(c) && !seen.has(c)) return { code: "may_do_missing", category: c };
  return undefined;
}
