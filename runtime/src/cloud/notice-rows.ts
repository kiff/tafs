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
import type { Way } from "./buy-route.js";
import { type AgreedRule, isCheckoutPay, ruleOf } from "./rules.js";

/**
 * Whether a rules notice is served with KIFF's rows for this account (`TAFS_NOTICE_ROWS`): `on` for every account, or
 * the accounts it's on for, joined with `+` (or `;`), as `TAFS_CARD_LINES` is. Unset or `off`, none: served as before.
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

/**
 * A checkout pay's answers for the builder (Brief.pay), from its agreed rule and the ways ticked: undefined until the rule
 * carries the currency and the kinds of shop the owner gave. The ways are the tick's, so purchaseOf holds the rule's to it.
 */
export function payOf(rules: readonly AgreedRule[], ticked: readonly Way[] | undefined): Brief["pay"] {
  const rule = rules.find((r) => isCheckoutPay({ tool: r.tool }));
  if (!rule?.currency || !rule.categories?.length) return undefined;
  return { ticked: [...(ticked ?? [])], currency: rule.currency, categories: [...rule.categories] };
}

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

/** The digest of the rows the owner is shown: the Agree is signed over exactly these (rulesAgreement checks it). */
export function rowsDigest(cards: readonly unknown[]): string {
  return createHash("sha256").update(canonical(cards)).digest("hex");
}

/**
 * The notice as served with its rows: KIFF's preview Cards, each exactly as KIFF sent it plus `rule`, in the built
 * order; KIFF's `card_title`; and the rows' digest. Its `limit_lines` (tafs cloud's own words) go: KIFF's lines say it.
 * A preview whose Cards aren't the built ones, by id, is no row the owner can agree to (`preview`).
 */
export function withRows(notice: Record<string, unknown>, built: readonly Built[], brief: Brief, rules: readonly AgreedRule[], preview: { card_title?: unknown; cards: unknown[] }): Record<string, unknown> {
  const { limit_lines: _lines, ...rest } = notice;
  const byID = new Map(preview.cards.map((c) => [(c as { id?: unknown })?.id, c as Record<string, unknown>]));
  if (byID.size !== built.length || built.some((b) => !byID.has(b.id))) return withError(notice, "preview");
  const cards = built.map((b) => {
    const rule = ruleIndexOf(b, brief, rules);
    return { ...byID.get(b.id)!, ...(rule === undefined ? {} : { rule }) };
  });
  return { ...rest, cards, ...(preview.card_title === undefined ? {} : { card_title: preview.card_title }), rows_digest: rowsDigest(cards) };
}

/** The notice as served with no rows to agree to, and why: no `cards`, no `limit_lines`, no Agree in the apps. */
export function withError(notice: Record<string, unknown>, error: RowsError): Record<string, unknown> {
  const { limit_lines: _lines, cards: _cards, card_title: _title, rows_digest: _digest, ...rest } = notice;
  return { ...rest, lines_error: error };
}
