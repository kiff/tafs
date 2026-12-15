import type { Lang, Words } from "./words/index.js";
import { dayOf, standing, timeIn } from "./work.js";

/**
 * Activity as the record, in sections (the support taf's frames): cases, and messages from senders the door doesn't
 * know, each a list of rows that say what happened and when, served a page at a time with its own cursor. A row has no
 * buttons: it only opens where its item is (a case's thread, or the door's page, where a knock's Do it, Pair and Ignore
 * are). Runs keep Activity's own entries, filters and cursor.
 */

/** Rows a section's page serves: every list pages at 20. */
export const SECTION_PAGE = 20;

export type SectionKind = "cases" | "unknown";
export const SECTION_KINDS: readonly SectionKind[] = ["cases", "unknown"];

export type SectionOpen = { screen: "case"; taf: string; case: string } | { screen: "door"; taf: string; door: string };

export interface SectionEntry {
  id: string;
  kind: "case" | "knock";
  /** tafs cloud's words for the row, or a case's own subject as the case list serves it. */
  title: string;
  /** A case's own subject, as the case list serves it, beside its handle. */
  subject?: string;
  line?: string;
  source_line?: string;
  /** When it last moved, by the served date rule, and its day's title. */
  time: string;
  day_title: string;
  at: string;
  open: SectionOpen;
  /** For a case waiting on the person: where its answer is, in words ("Answer in Refunds's chat"). */
  link?: string;
}

export interface Section { kind: SectionKind; title: string; entries: SectionEntry[]; next?: string }

export class SectionCursorError extends Error {}

/** A row's time and its day's title, in the account's zone and the person's language. */
export function whenOf(at: string, zone: string, now: Date, lang: Lang, w: Words): { time: string; day_title: string } {
  const day = dayOf(new Date(at), zone, now, lang, "long").day;
  return { time: timeIn(at, zone, now, lang), day_title: day === undefined ? w.act_today : standing(day, lang) };
}

/** A section's title in the person's language. */
export function sectionTitle(kind: SectionKind, w: Words): string {
  return kind === "cases" ? w.act_section_cases : w.act_section_knocks;
}

/**
 * One page of a section's rows, newest first: the next SECTION_PAGE after `cursor`, a keyset on (at, id), so a newer
 * row never shifts a later page. Ids and times compare by code unit, as the cursor does.
 */
export function sectionPage(kind: SectionKind, title: string, rows: readonly SectionEntry[], cursor?: string): Section {
  const after = cursor === undefined ? undefined : readCursor(cursor);
  const unit = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
  const sorted = [...rows].sort((a, b) => unit(b.at, a.at) || unit(b.id, a.id))
    .filter((r) => !after || r.at < after.at || (r.at === after.at && r.id < after.id));
  const entries = sorted.slice(0, SECTION_PAGE);
  const end = entries.at(-1);
  return { kind, title, entries, ...(end && sorted.length > SECTION_PAGE ? { next: Buffer.from(JSON.stringify({ a: end.at, i: end.id })).toString("base64url") } : {}) };
}

function readCursor(c: string): { at: string; id: string } {
  try {
    const v = JSON.parse(Buffer.from(c, "base64url").toString("utf8")) as { a?: unknown; i?: unknown };
    if (typeof v.a === "string" && typeof v.i === "string" && !Number.isNaN(Date.parse(v.a))) return { at: v.a, id: v.i };
  } catch { /* below */ }
  throw new SectionCursorError("not a cursor of this section");
}
