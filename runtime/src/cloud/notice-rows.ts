/**
 * The rules notice's rows (2.7 (c), the seat): KIFF's own lines for the Cards tafs cloud builds from the notice's rules,
 * one row per Card under the rule it holds, so what the owner reads before Agree is what KIFF will sign, worded by KIFF.
 * Coach's text is a short lead-in; its rules are the headings. Behind `TAFS_NOTICE_ROWS`, per account, off.
 *
 * Pure here: which Cards a notice builds (or why none), which rule each sits under, and the notice as served with
 * KIFF's preview. The chat read (handler.ts, noticeRowsShown) reads the grants, KIFF's classes and KIFF's preview.
 */
import { createHash } from "node:crypto";
import { canonical } from "./jcs.js";
import { type Brief, cardsFor, moneyWriteCards } from "./cards.js";
import { type AgreedRule, isCheckoutPay, ruleOf } from "./rules.js";

/**
 * Whether a rules notice is served with KIFF's rows for this account (`TAFS_NOTICE_ROWS`): `on` for every account, or
 * the accounts it's on for, joined with `+` (or `;`), as `TAFS_PHONE_TENANTS` is. Unset or `off`, none: served as before.
 */
export function noticeRowsOn(tenant?: string): boolean {
  const v = (process.env.TAFS_NOTICE_ROWS ?? "").trim();
  if (v === "on") return true;
  if (!v || v === "off" || !tenant) return false;
  return v.split(/[+;,]/).map((t) => t.trim()).filter(Boolean).includes(tenant);
}

/**
 * Why a notice has no rows to agree to, as served in `lines_error`: a money rule whose figures give no Card KIFF signs
 * (the owner's figure to change), a pay whose purchase isn't answered yet, rules that build no Card at all, no connection
 * asked for yet in the notice's conversation, or KIFF's preview (or the grants or classes it's built from) that couldn't be
 * read. With one, the apps show no Agree.
 */
export type RowsError = "money_unbuilt" | "pay_unanswered" | "no_cards" | "no_grants" | "preview";

/** A built Card as it goes to KIFF's preview: its id and the actions it grants. */
interface Built { id: string; grants: ReadonlyArray<{ action: string }> }

/** The Cards a notice's rules build from the brief, as one draft for KIFF's preview, or why there are none. */
export function noticeDraft(brief: Brief): { body: { agent_id: string; label: string; cards: Built[] } } | { error: RowsError } {
  if (moneyWriteCards(brief).some((m) => "unbuilt" in m)) return { error: "money_unbuilt" };
  const cards = cardsFor(brief) as Built[];
  // A pay the rules name but whose Card isn't built yet (its ways, currency or kinds of shop still unanswered).
  const pays = brief.tools.filter((t) => isCheckoutPay({ name: t.name }));
  if (pays.some((t) => !cards.some((c) => c.grants.some((g) => g.action === t.name)))) return { error: "pay_unanswered" };
  if (!cards.length) return { error: "no_cards" };
  return { body: { agent_id: brief.agent, label: "rules", cards } };
}

/**
 * The rule a built Card sits under: the index, in the notice's rules, of the first rule naming a tool the Card grants
 * (each tool read with its own grant's suffix, as Approve reads it). None for a Card under no rule (the money lookups',
 * the browser's fill and click): the apps draw those after the rules, under the lead-in.
 */
export function ruleIndexOf(card: Built, brief: Brief, rules: readonly AgreedRule[]): number | undefined {
  let at: number | undefined;
  for (const g of card.grants) {
    const tool = brief.tools.find((t) => t.name === g.action);
    const rule = ruleOf({ name: g.action }, tool?.suffix ?? brief.suffix ?? "", rules);
    const i = rule ? rules.indexOf(rule) : -1;
    if (i >= 0 && (at === undefined || i < at)) at = i;
  }
  return at;
}

/**
 * The keys only tafs cloud sets on a rules notice (its rows, KIFF's title for them, their digest, why there are none), and
 * Coach's `limit_lines`. Any a stored notice brings are Coach's own words, never KIFF's: they're dropped before anything is
 * served or checked, so no app draws Coach's lines as the rows KIFF signs, and no Agree stands on a digest Coach wrote.
 */
export const ROW_KEYS = ["cards", "card_title", "rows_digest", "lines_error", "limit_lines"] as const;

/** A notice with none of tafs cloud's row keys: what Coach wrote, less anything it can't say for KIFF. */
export function withoutRows(notice: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...notice };
  for (const k of ROW_KEYS) delete rest[k];
  return rest;
}

/**
 * The digest of the rows as every app draws them, so an Agree stands on exactly what the owner read (rowsAgreeOff checks
 * it): KIFF's `card_title`, then each Card in the served order with KIFF's `lines`, the `rule` it sits under (which places it)
 * and that rule's own `title` (its heading). Nothing no app draws (a Card's id, KIFF's other fields), so a preview read again
 * with the same rows asks no new Agree. Each string as served, never stripped: a change any app draws always changes it.
 */
export function rowsDigest(notice: { cards?: unknown; card_title?: unknown; rules?: unknown }): string {
  const rules = Array.isArray(notice.rules) ? notice.rules : [];
  const cards = Array.isArray(notice.cards) ? notice.cards : [];
  const rows = cards.map((raw) => {
    const c = (raw ?? {}) as { lines?: unknown; rule?: unknown };
    const at = typeof c.rule === "number" && Number.isInteger(c.rule) && c.rule >= 0 && c.rule < rules.length ? c.rule : null;
    const title = at === null ? undefined : (rules[at] as { title?: unknown } | null)?.title;
    return { lines: Array.isArray(c.lines) ? c.lines : [], rule: at, under: typeof title === "string" ? title : null };
  });
  return createHash("sha256").update(canonical({ card_title: typeof notice.card_title === "string" ? notice.card_title : null, rows })).digest("hex");
}

/**
 * The notice as served with its rows: KIFF's preview Cards, each exactly as KIFF sent it plus `rule`, in the built
 * order; KIFF's `card_title`, or none; and the rows' digest. Any row key it brings (Coach's) goes first (withoutRows).
 * A preview whose Cards aren't the built ones, by id, is no row the owner can agree to (`preview`).
 */
export function withRows(notice: Record<string, unknown>, built: readonly Built[], brief: Brief, rules: readonly AgreedRule[], preview: { card_title?: unknown; cards: unknown[] }): Record<string, unknown> {
  const rest = withoutRows(notice);
  const byID = new Map(preview.cards.map((c) => [(c as { id?: unknown })?.id, c as Record<string, unknown>]));
  if (byID.size !== built.length || built.some((b) => !byID.has(b.id))) return withError(notice, "preview");
  const cards = built.map((b) => {
    const rule = ruleIndexOf(b, brief, rules);
    return { ...byID.get(b.id)!, ...(rule === undefined ? {} : { rule }) };
  });
  const served = { ...rest, cards, ...(preview.card_title === undefined ? {} : { card_title: preview.card_title }) };
  return { ...served, rows_digest: rowsDigest(served) };
}

/**
 * The text a notice is served with under KIFF's rows (2.7, one wording source): `render` writes it again without tafs cloud's
 * gate sentence for each rule a row sits under. Undefined, the text as it was, where there are no rows to agree to
 * (`lines_error`, whatever Cards it still holds) or no row sits under a rule: every sentence stays.
 */
export function textUnderRows(served: Record<string, unknown>, rules: readonly AgreedRule[], render?: (rowsFor: ReadonlySet<string>) => unknown): string | undefined {
  if (served.lines_error !== undefined || !render) return undefined;
  const under = new Set((Array.isArray(served.cards) ? served.cards : []).map((k) => (k as { rule?: unknown } | null)?.rule)
    .filter((i): i is number => typeof i === "number").map((i) => rules[i]?.tool.trim().toLowerCase()).filter((t): t is string => !!t));
  if (!under.size) return undefined;
  const text = render(under);
  return typeof text === "string" ? text : undefined;
}

/** The notice as served with no rows to agree to, and why: no `cards`, no `limit_lines`, no Agree in the apps. */
export function withError(notice: Record<string, unknown>, error: RowsError): Record<string, unknown> {
  return { ...withoutRows(notice), lines_error: error };
}
