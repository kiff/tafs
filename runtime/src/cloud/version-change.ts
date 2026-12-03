/**
 * What a version changes against the live one, and whether a plain tap may install it (the approval levels: a
 * fingerprint only when a version widens powers). Deterministic, never a model: the version's stored definition is
 * compared with the live one's field by field, its own settings are read, and the Cards in force are read for whether
 * they hold every write. Anything unread or unknown counts as widening, so the fingerprint is asked.
 */
import type { AgentDefinition } from "./agents.js";
import { isGuard } from "./rules.js";

/** words: only its instructions change; narrow: its Card draft widens nothing in force (KIFF's own read); widen: the rest. */
export type ChangeKind = "words" | "narrow" | "widen";

/**
 * A version's change as the apps take it. `confirm` is "tap" only when nothing widens and the Cards in force hold every
 * write, since new words can redirect a write a Card lets run unattended. `changed` names what differs, for the note.
 */
export interface VersionChange {
  kind: ChangeKind;
  changed: string[];
  confirm: "tap" | "fingerprint";
}

/** The definition's fields a version may change on a tap: its words. Every other field is a power, or unknown. */
const WORD_FIELDS: ReadonlySet<string> = new Set(["instructions"]);

/**
 * The fields kiff/agents adds to a stored definition (registry.Definition): never a change of the version's own. `version`
 * is the stored version's number, the live one's on a read of the agent, outside what its digest covers.
 */
const STORED_FIELDS: ReadonlySet<string> = new Set(["tenant", "id", "version"]);

/**
 * The definition's top-level fields that differ, by name, in order: each compared whole, by its JSON with keys in order,
 * so a field added, dropped or changed anywhere inside counts. The fields kiff/agents adds are left out.
 */
export function definitionChanges(live: AgentDefinition, next: AgentDefinition): string[] {
  const a = live as unknown as Record<string, unknown>, b = next as unknown as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !STORED_FIELDS.has(k)).sort();
  return keys.filter((k) => canonical(a[k]) !== canonical(b[k]));
}

function canonical(v: unknown): string {
  return JSON.stringify(sorted(v)) ?? "undefined";
}

function sorted(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sorted);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])]));
  return v;
}

/** A Card in force, as KIFF's list reads it: what it covers, and how it counts. */
export interface CardInForce {
  on_exceed?: unknown;
  grants?: unknown;
  aggregates?: unknown;
  limits?: unknown;
}

/** A tool as the gateway lists it: by KIFF's name, the vendor's own name for it, and whether it only reads. */
export interface GatewayTool {
  name: string;
  vendor_tool?: unknown;
  read_only?: unknown;
}

const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");

/**
 * A read whose words leave for a third party: a web search, a page or URL fetch, a crawl, a page read in a browser, a
 * query or lookup. New words could send private data out through it, so it counts as a write here, read_only or not
 * (browse_open is classed a write already). Matched
 * as a stem anywhere in KIFF's name or the vendor's, lowercased, so camelCase and joined names count (webSearch, fetchUrl,
 * websearch, read_webpage): a name that only looks like one costs a fingerprint, never a tap.
 */
const OUTBOUND = /search|fetch|crawl|scrape|web|http|url|browse|query|lookup/;

/** Whether a listed tool only reads, with nothing it reads with leaving for a third party. */
function onlyReads(t: GatewayTool): boolean {
  return t.read_only === true && !OUTBOUND.test(fold(t.name)) && !OUTBOUND.test(fold(t.vendor_tool));
}

/**
 * Whether the Cards in force hold every write: each action on them that the gateway doesn't list as only reading (a
 * write, a read whose words leave for a third party, or a tool it doesn't list at all) is only on Cards that let no call run unattended. A Card lets none run when its
 * count for the whole Card is 0 and nothing raised it (no count line with room above 0, as extra room given on a held
 * call is). A Card with no grants list, no Card in force at all, or Cards that can't be read, say no.
 */
export function cardsHoldEveryWrite(cards: readonly CardInForce[] | undefined, tools: readonly GatewayTool[] | undefined): boolean {
  // No Card read, none in force, or no tool list: never a yes (an empty list may be a read that missed them).
  if (!cards?.length || !tools) return false;
  const readOnly = new Set(tools.filter(onlyReads).map((t) => fold(t.name)));
  for (const card of cards) {
    if (!Array.isArray(card.grants)) return false;
    const writes = card.grants.map((g) => fold((g as { action?: unknown } | null)?.action)).filter((a) => !readOnly.has(a));
    if (writes.length && !holdsEveryCall(card)) return false;
  }
  return true;
}

function holdsEveryCall(card: CardInForce): boolean {
  const counts = (Array.isArray(card.aggregates) ? card.aggregates : []).filter((a) => fold((a as { quantity?: unknown }).quantity) === "count" && !(a as { per?: unknown }).per);
  if (!counts.some((a) => (a as { limit?: unknown }).limit === 0)) return false;
  // The room now, extra room included: a count line above 0 lets a call run. KIFF's safety ceiling beside a count of 0
  // lets none: the 0 binds first.
  // The ceiling is told by its mark alone (isGuard, not isKiffsGuard), which is safe only because KIFF refuses a guard
  // line of any other shape on a Card (validateGuard in kiff/cloud's api/internal/mandate/validate.go: a count of
  // attempts at exactly KIFF's limit, per calendar day, no per, no extra room, one a Card). If KIFF ever took a looser
  // one, an owner's count could pass here as the ceiling and turn a fingerprint into a tap: check the shape here first.
  const room = (Array.isArray(card.limits) ? card.limits : []).filter((l) => fold((l as { quantity?: unknown }).quantity) === "count" && !isGuard(l));
  return !room.some((l) => { const limit = (l as { limit?: unknown }).limit; return typeof limit !== "number" || limit > 0; });
}

/** A version's own settings beyond its definition, as tafs cloud keeps them per version: each set one is a power. */
export interface VersionOwn {
  /** Its KIFF Card draft, and the key KIFF says confirms it ("window": it widens nothing in force). */
  draft?: { confirmKey?: "window" | "critical" };
  /** The settings it carries of its own, by name: sources, browse, keep_both, dial. */
  settings: string[];
}

/**
 * The change, from what was read. `defChanged` undefined means a definition couldn't be read: widen. A draft is KIFF's
 * to judge: "window" is narrow, anything else widen. With no draft, only the words changed and no setting of its own: words.
 */
export function versionChange(defChanged: string[] | undefined, own: VersionOwn, holdsEveryWrite: boolean): VersionChange {
  const changed = defChanged === undefined ? ["definition_unread"] : [...defChanged, ...own.settings, ...(own.draft ? ["card"] : [])];
  let kind: ChangeKind;
  if (defChanged === undefined || own.settings.length || defChanged.some((f) => !WORD_FIELDS.has(f))) kind = "widen";
  else if (own.draft) kind = own.draft.confirmKey === "window" ? "narrow" : "widen";
  else kind = "words";
  return { kind, changed, confirm: kind !== "widen" && holdsEveryWrite ? "tap" : "fingerprint" };
}
