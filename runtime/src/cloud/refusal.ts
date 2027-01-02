import { type Lang, type Words, wordsIn } from "./words/index.js";

/** The refusal codes a connection gives, by their words' catalog key. */
const REASONS: Record<string, keyof Words> = {
  halt_unknown: "rw_halt_unknown", halted: "rw_halted", halted_before: "rw_halted_before", not_granted: "rw_not_granted",
  permit_invalid: "rw_permit_invalid", permit_expired: "rw_permit_expired", bad_arguments: "rw_bad_arguments",
  record_unavailable: "rw_record_unavailable", profile_not_applied: "rw_profile_not_applied",
  definition_invalid: "rw_definition_invalid", definition_unread: "rw_definition_unread",
};

/** KIFF carries connection provenance only after validating a structured, unsent error result. In the person's language. */
export function connectionRefusalWords(outcome: { status: string; refused_by?: string; code?: string } | null | undefined, lang: Lang = "en"): string | undefined {
  if (outcome?.status !== "refused_by_tool" || outcome.refused_by !== "connection" || !/^[a-z_]{1,40}$/.test(outcome.code ?? "")) return;
  const w = wordsIn(lang);
  // A site that turned the taf's browser away: the call may have reached it with the page's address, so it's never said as
  // refused before sending, nor as "Nothing was sent" (planque's `site_refused`, for a call refused or one stopped after it).
  if (outcome.code === "site_refused") return w.refused_site;
  const key = Object.hasOwn(REASONS, outcome.code!) ? REASONS[outcome.code!] : undefined;
  return key ? w.refused_conn(w[key] as string) : w.refused_conn_none;
}

/**
 * A call that its connection stopped part of the way (KIFF's `stopped_by: "connection"`, never beside `refused_by`): the steps
 * before it ran, and nothing after. Never said as refused before sending, or as the app's own refusal. In the person's language.
 */
export function connectionStoppedWords(outcome: { status: string; refused_by?: string; stopped_by?: string } | null | undefined, lang: Lang = "en"): string | undefined {
  if (outcome?.status !== "refused_by_tool" || outcome.stopped_by !== "connection" || outcome.refused_by !== undefined) return;
  return wordsIn(lang).stopped_conn;
}
