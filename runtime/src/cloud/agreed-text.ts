/**
 * A rules notice as the owner is served it and agrees to it (option 3, after Setup Eval runs 22 to 24 and the E3 bench of
 * 19 Dec): Coach's text with each rule's gate line, from the rule's data (rules.ts withGateWords). One function for every
 * reader — what the apps are served (withLine), what tafs cloud records as agreed (rulesAgreement), what Approve checks and
 * what the Eval grades (POST /v1/test/notice-served) — so they are the same bytes by construction, never re-derived apart.
 */
import { money } from "./allow.js";
import type { KiffAsks } from "./agreed-asks.js";
import { type CardAddress, withGateWords } from "./rules.js";
import { LANGUAGES, type Lang, wordsIn } from "./words/index.js";

/**
 * The language a rules notice's gate lines are in: the notice's own `lang`, else the account's kept language. Never the
 * reader's app language, so two readers, the record and the check all read one text.
 */
export function gateLang(body: Record<string, unknown>, account: Lang): Lang {
  const own = typeof body.lang === "string" ? body.lang.trim().toLowerCase() : "";
  return (LANGUAGES as readonly string[]).includes(own) ? (own as Lang) : account;
}

/**
 * The notice with its gate lines, in gateLang. A rule with no line of its own is named by its tool, never by a title one path
 * has and another hasn't. `asks`: where KIFF asks on every call, as every reader tells it from the same two halves
 * (agreed-asks.ts): a tool it asks about reads "asks you before each use", and one it may but can't be told is left unsaid.
 * Every reader of one notice passes the same, `deliverTo` too: the person's one saved address (approval.ts savedAddress).
 */
export function agreedNotice(body: Record<string, unknown>, account: Lang, asks?: KiffAsks, deliverTo?: CardAddress, rowsFor?: ReadonlySet<string>): Record<string, unknown> {
  const gl = gateLang(body, account);
  return withGateWords(body, wordsIn(gl), (m, u) => money(m, u, gl), undefined, asks?.asks, asks?.unknown, deliverTo, rowsFor);
}
