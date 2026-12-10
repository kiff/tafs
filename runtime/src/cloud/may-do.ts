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
import { createHmac, hkdfSync } from "node:crypto";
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

/**
 * A site on the card (the design's section 3, step 2): read-only opens reading and searching there, act-on opens what the
 * job needs. The grant enforces the sites; the card's lines say the categories on each.
 */
export interface MayDoSite {
  host: string;
  mode: "read" | "act";
}

/** A category the job opened, with the person's own words that called for it, kept for the record. */
export interface MayDoOpened {
  category: CategoryId;
  words: string;
}

/** "What this taf may do" on an approval card: what the job opened, its sites, and the card's lines. */
export interface MayDoBlock {
  opened: MayDoOpened[];
  sites: MayDoSite[];
  lines: MayDoLine[];
}

/** Why a card's block is refused: its lines' reason (mayDoOff), or the block's own shape. */
export type MayDoBlockOff =
  | MayDoOff
  | { code: "may_do_block_shape" }
  | { code: "may_do_sites_shape"; site?: number }
  | { code: "may_do_no_act_site"; category: CategoryId };

/** At most as many sites as a browser grant takes. */
const MAX_SITES = 20;
/** The person's words for one category, and one line's words: bounded, never read. */
const MAX_WORDS = 500;
const MAX_TEXT = 300;
/**
 * The fewest letters and digits the person's words for one category may have, once folded: a short token ("a", "to") is
 * found whole in nearly any message, so it would stand for any category. By length alone, never a word list.
 */
export const MIN_WORDS = 6;

/** Categories that act on a site, so a job that opens one has a site to act on. Reading and searching don't. */
const ACTS: readonly CategoryId[] = ["change", "send", "data_leaving", "money"];

/** A host as a grant names one: lowercase labels, at least two, the last with a letter (never an address by number). */
const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]*[a-z][a-z0-9-]*$/;

function exactly(v: unknown, keys: readonly string[]): v is Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const own = Object.keys(v);
  return own.length === keys.length && keys.every((k) => own.includes(k));
}

/**
 * The first reason a card's "What this taf may do" block is refused, or undefined when it holds: its shape, its sites
 * (each a host, read-only or act-on, at most once), a job that acts with no site to act on, then its lines against what
 * it opened (mayDoOff). Words, the person's or a line's, are bounded and never read.
 */
export function mayDoBlockOff(block: unknown, live: readonly CategoryId[] = LIVE): MayDoBlockOff | undefined {
  if (!exactly(block, ["opened", "sites", "lines"])) return { code: "may_do_block_shape" };
  const opened = block.opened;
  if (!Array.isArray(opened) || opened.some((o) => !exactly(o, ["category", "words"]) || typeof o.words !== "string" || o.words.length > MAX_WORDS || wordChars(o.words) < MIN_WORDS)) {
    return { code: "may_do_opened_shape" };
  }
  const sites = block.sites;
  if (!Array.isArray(sites) || sites.length === 0 || sites.length > MAX_SITES) return { code: "may_do_sites_shape" };
  const hosts = new Set<string>();
  for (const [i, s] of sites.entries()) {
    if (!exactly(s, ["host", "mode"]) || typeof s.host !== "string" || !HOST.test(s.host) || (s.mode !== "read" && s.mode !== "act") || hosts.has(s.host)) {
      return { code: "may_do_sites_shape", site: i };
    }
    hosts.add(s.host);
  }
  if (Array.isArray(block.lines)) {
    for (const [i, l] of block.lines.entries()) {
      if (typeof l === "object" && l !== null && typeof (l as { text?: unknown }).text === "string" && (l as { text: string }).text.length > MAX_TEXT) {
        return { code: "may_do_shape", line: i };
      }
    }
  }
  const ids = opened.map((o) => (o as { category: unknown }).category);
  const off = mayDoOff(block.lines, ids, live);
  if (off) return off;
  if (!sites.some((s) => (s as MayDoSite).mode === "act")) {
    const acting = ACTS.find((c) => ids.includes(c));
    if (acting) return { code: "may_do_no_act_site", category: acting };
  }
  return undefined;
}

/** Why a card's block is refused once it's read with the chat and the grant: the block's own reason, or one of these. */
export type MayDoProofOff =
  | MayDoBlockOff
  | { code: "may_do_words_unsaid"; category: CategoryId }
  | { code: "may_do_sites_grant"; site?: number };

/** How many letters and digits are in words, as the floor counts them. */
function wordChars(words: string): number {
  return [...fold(words)].filter((ch) => /[\p{L}\p{N}]/u.test(ch)).length;
}

/**
 * The mark tafs cloud keeps for a message the person typed: a keyed hash (HMAC-SHA256) of its `said` (the masked text
 * kiff/agents gets), folded, never the words. Its key is the account's own, derived (HKDF) from tafs cloud's
 * `may_do_marks` key, which no other service holds and the store never keeps, so a mark can't be guessed back from a list
 * of likely phrases by anyone reading the store, and an account's marks never match another's. A thread message counts as
 * the person's typed words only when its masked text has its run's mark.
 */
export function typedMark(said: string, key: string, tenant: string): string {
  const own = Buffer.from(hkdfSync("sha256", key, "tafs may_do typed marks", tenant, 32));
  return createHmac("sha256", own).update(fold(said)).digest("hex");
}

/** Case and spacing folded, as kiff/agents folds a typed value (`agent/provenance.go` `fold`). */
export function fold(s: string): string {
  return s.toLowerCase().split(/\s+/u).filter(Boolean).join(" ");
}

const WORD = /[\p{L}\p{N}\p{M}]/u;

/**
 * Whether `v` is in `s` on token edges, as kiff/agents matches a typed value (`wholeIn`): the character before it and
 * the one after it, where there are any, are neither a letter, a digit nor a mark, so "dune" isn't found in "dunes".
 */
export function wholeIn(v: string, s: string): boolean {
  if (!v) return false;
  for (let from = 0; from <= s.length - v.length;) {
    const at = s.indexOf(v, from);
    if (at < 0) return false;
    const end = at + v.length;
    const before = at > 0 ? [...s.slice(0, at)].pop() ?? "" : "";
    const after = end < s.length ? [...s.slice(end)][0] ?? "" : "";
    if (!WORD.test(before) && !WORD.test(after)) return true;
    from = at + ([...s.slice(at)][0]?.length ?? 1);
  }
  return false;
}

/**
 * A grant's browser sites in one shape, `{host, mode}`: a plain host is act-on, as every grant made before sites had a
 * mode; an object names its mode, `read` or `act`, and one with none, or any other, is refused, never defaulted.
 * Undefined when they can't be read so.
 */
function grantSitesOf(sites: unknown): MayDoSite[] | undefined {
  if (!Array.isArray(sites)) return undefined;
  const out: MayDoSite[] = [];
  for (const s of sites) {
    if (typeof s === "string") out.push({ host: s, mode: "act" });
    else if (exactly(s, ["host", "mode"]) && typeof s.host === "string" && (s.mode === "read" || s.mode === "act")) out.push({ host: s.host, mode: s.mode });
    else return undefined;
  }
  return out;
}

/**
 * The first reason a card's block is refused, read with the chat it's in and the grant it carries, or undefined when it
 * holds: the block itself (mayDoBlockOff); then each opened category's words, which must be the person's own, found
 * whole in one of the messages they typed in that chat before the card (`said`), folded as kiff/agents folds a typed
 * value; then its sites, which must be the grant's exactly, each with the grant's mode (`grantSites`, the grant's
 * `request.browser.sites`), so a site the card shows as read-only is read-only in what planque enforces.
 */
export function mayDoProofOff(block: unknown, said: readonly string[], grantSites: unknown, live: readonly CategoryId[] = LIVE): MayDoProofOff | undefined {
  const off = mayDoBlockOff(block, live);
  if (off) return off;
  const b = block as MayDoBlock;
  const typed = said.map(fold);
  for (const o of b.opened) {
    const words = fold(o.words);
    if (!typed.some((t) => wholeIn(words, t))) return { code: "may_do_words_unsaid", category: o.category };
  }
  const granted = grantSitesOf(grantSites);
  if (!granted || granted.length !== b.sites.length) return { code: "may_do_sites_grant" };
  for (const [i, s] of b.sites.entries()) {
    const g = granted.filter((x) => x.host === s.host);
    if (g.length !== 1 || g[0]!.mode !== s.mode) return { code: "may_do_sites_grant", site: i };
  }
  return undefined;
}

/** Where a shown card keeps its block between the read of its run and its check: a key no answer ever carries (JSON drops it). */
export const HELD_MAY_DO: unique symbol = Symbol("may_do");

/**
 * An approval card as it's read from its run: its "What this taf may do" block taken off, so no app gets it unchecked,
 * and kept on the card under HELD_MAY_DO only when it's on (TAFS_MAY_DO) and the block's shape holds.
 */
export function heldMayDo(card: Record<string, unknown>, on: boolean, live: readonly CategoryId[] = LIVE): Record<string, unknown> {
  if (!("may_do" in card)) return card;
  const { may_do, ...rest } = card;
  return on && !mayDoBlockOff(may_do, live) ? { ...rest, [HELD_MAY_DO]: may_do } : rest;
}

/**
 * The card as the apps get it, once its chat and its grant are read: its held block back as `may_do` when it holds
 * (mayDoProofOff), else the card as before, with the reason. A block that fails is never shown in part.
 */
export function provedMayDo(card: Record<string | symbol, unknown>, said: readonly string[], grantSites: unknown, live: readonly CategoryId[] = LIVE): { card: Record<string, unknown>; off?: MayDoProofOff } {
  if (!(HELD_MAY_DO in card)) return { card };
  const { [HELD_MAY_DO]: block, ...rest } = card;
  const off = mayDoProofOff(block, said, grantSites, live);
  return off ? { card: rest, off } : { card: { ...rest, may_do: block } };
}
