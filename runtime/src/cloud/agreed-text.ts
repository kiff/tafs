/**
 * A rules notice as the person is served it, and as the tap on its approval is held to: Coach's sentence as written, with no
 * rules on it (rules.ts servedNotice). One function for every reader, what the apps are served (withLine) and what Approve
 * checks (rulesAgreement), so they are the same bytes by construction.
 */
import { money } from "./allow.js";
import { withoutRows } from "./notice-rows.js";
import { servedNotice } from "./rules.js";
import { LANGUAGES, type Lang, wordsIn } from "./words/index.js";

/**
 * The language of what tafs cloud says on a notice (whose idea a figure was): the notice's own `lang`, else the account's
 * kept language. Never the reader's app language, so two readers and the check all read one text.
 */
function noticeLang(body: Record<string, unknown>, account: Lang): Lang {
  const own = typeof body.lang === "string" ? body.lang.trim().toLowerCase() : "";
  return (LANGUAGES as readonly string[]).includes(own) ? (own as Lang) : account;
}

export function noticeAsServed(body: Record<string, unknown>, account: Lang): Record<string, unknown> {
  const lang = noticeLang(body, account);
  return servedNotice(withoutRows(body), wordsIn(lang), (m, u) => money(m, u, lang));
}
