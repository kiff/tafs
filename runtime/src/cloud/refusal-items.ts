/**
 * Which of KIFF's refusals need the person, and what each one's Needs you item lets them do (work#604, frame 4): an
 * answerable item in place of a notice the taf wrote. The codes are KIFF's gateway's (`nextSteps`, result.go); an item
 * is decided from the code alone, never from the model's words. Retries and setup faults (a reused key, a permit KIFF
 * couldn't issue, a check KIFF couldn't make) get no item: the taf retries or the account's setup is fixed elsewhere.
 */

/** What an item's one button does, in the apps. `none` is an item that says what happened, with no button. */
export type RefusalAction = "open_card" | "raise_limit" | "renew_card" | "ask_again" | "plan_usage" | "none";

/**
 * KIFF's refusal codes that need the person, and their action:
 * - the Card doesn't cover the call, or holds its kind closed: Coach drafts the change, the person signs it;
 * - over a limit: the limit is raised, as Home's Raise the limit does;
 * - the Card ended: a new version is signed;
 * - a held call nobody answered in time: the taf asks again, as a new call;
 * - the owner refused, the run's call was withdrawn, KIFF can't yet tell what the tool does, or the taf is halted:
 *   said, with nothing to press (the taf never asks again on its own);
 * - the plan or its ceiling: Plan & usage.
 */
const ACTIONS: Readonly<Record<string, RefusalAction>> = {
  mandate_category_closed: "open_card",
  mandate_resource_not_on_card: "open_card",
  mandate_not_covered: "open_card",
  no_mandate_issued: "open_card",
  mandate_per_action_exceeded: "raise_limit",
  mandate_limit_reached: "raise_limit",
  mandate_expired: "renew_card",
  mandate_owner_expired: "ask_again",
  mandate_owner_rejected: "none",
  mandate_withdrawn: "none",
  class_unknown: "none",
  class_asks_owner: "none",
  halted: "none",
  ceiling_reached: "plan_usage",
  plan_limit_reached: "plan_usage",
  plan_not_started: "plan_usage",
  plan_trial_ended: "plan_usage",
};

/** The action for a refusal code, or undefined for a code that gets no item. */
export function refusalAction(code: string): RefusalAction | undefined {
  return Object.prototype.hasOwnProperty.call(ACTIONS, code) ? ACTIONS[code] : undefined;
}

/**
 * The codes in KIFF's refusal text, as the gateway writes it: "Refused by KIFF (<outcome>: <code>, <code>). …" (result.go
 * `refusalMessage`, whose codes stay in the text for support). The first code that has an item wins, as KIFF's own next
 * step does. Only the parenthesis right after "Refused by KIFF" is read, so words the tool or the model wrote later in the
 * text can't name a code.
 */
export function refusalCode(said: string): string | undefined {
  const m = /^Refused by KIFF \(([a-z_]+)(?:: ([a-z_, ]+))?\)/.exec(said.trim());
  if (!m) return undefined;
  const codes = (m[2] ?? "").split(",").map((c) => c.trim()).filter(Boolean);
  return codes.find((c) => refusalAction(c) !== undefined);
}

/** The codes that get an item, for the table in docs and tests. */
export const REFUSAL_CODES: readonly string[] = Object.keys(ACTIONS);
