/**
 * This Chrome's own choices, kept by tafs cloud with the account (docs/chrome.md "Its choices", vectors/chrome-choices.json):
 * read, never written, here. Two are read: `go_on_after_you`, whether a run the person paused by using its tab goes on by itself
 * once they stop, still under the six conditions (runner.js `goOn`); and `ask_no_sale`, whether a run's own tabs send Global
 * Privacy Control (runner.js `fence`, gpc.js). Neither presses anything: a consent banner stays the person's in every case
 * (docs/chrome.md "A consent wall").
 */

/**
 * The choices' words' version this build knows: tafs cloud's CHROME_CHOICES_VERSION. A yes counts only to these words: an
 * entry to other words, older or newer, counts as no yes.
 */
export const CHROME_CHOICES_VERSION = "2";

/** How long a read may take before the run waits for Resume, as with no yes. */
export const CHOICES_READ_MS = 3000;

/**
 * Whether [answer], tafs cloud's `GET /v1/me/chromes/choices`, holds a yes for this Chrome ([chromeId], planque's id kept with
 * the pairing) to go on after the person: its own entry, answered, to the words this build knows, with `go_on_after_you` true.
 * Anything else is no: another Chrome's entry, none, an unanswered one whatever its choices read, other words, a malformed answer.
 */
export function goesOnAfterYou(answer, chromeId) {
  const c = answeredChoices(answer, chromeId);
  return !!c && c.go_on_after_you === true;
}

/**
 * Whether [answer] holds a yes for this Chrome's run tabs to ask each site not to sell or share the person's data (Global Privacy
 * Control): its own entry, answered, to the words this build knows, with `ask_no_sale` true. Anything else is no.
 */
export function asksNoSale(answer, chromeId) {
  const c = answeredChoices(answer, chromeId);
  return !!c && c.ask_no_sale === true;
}

/** This Chrome's own choices from [answer], when its one entry is answered to the words this build knows; else null. */
function answeredChoices(answer, chromeId) {
  if (typeof chromeId !== "string" || !chromeId) return null;
  const chromes = answer && Array.isArray(answer.chromes) ? answer.chromes : [];
  const mine = chromes.filter((c) => c && c.chrome_id === chromeId);
  if (mine.length !== 1) return null;
  const c = mine[0];
  if (c.answered !== true || c.version !== CHROME_CHOICES_VERSION || !c.choices || typeof c.choices !== "object") return null;
  return c.choices;
}

/**
 * Reads the yes at tafs cloud ([read] answers the GET) for [chromeId]: false on a refusal (`503 chromes_unread` included), a
 * failure, or a read slower than [ms], so the run waits for Resume as it does without one.
 */
export async function goOnAfterYou({ read, chromeId, ms = CHOICES_READ_MS, timer = setTimeout, yes = goesOnAfterYou }) {
  if (typeof chromeId !== "string" || !chromeId) return false;
  let late;
  const slow = new Promise((resolve) => (late = timer(() => resolve(null), ms)));
  try {
    const answer = await Promise.race([Promise.resolve().then(read), slow]);
    return yes(answer, chromeId);
  } catch {
    return false;
  } finally {
    clearTimeout(late);
  }
}

/**
 * The runner's `goOnAfterUse`: at each pause the person's use of a run's tab caused, one fresh read of this Chrome's yes, matched
 * on the id kept with its pairing ([pairing]), never on one the answer offers. Nothing is kept between pauses, so a choice the
 * phone turned off holds from the next pause. [choices] reads tafs cloud (Coach.chromeChoices).
 */
export function goOnAfterUseOf({ pairing, choices, ms = CHOICES_READ_MS, timer = setTimeout }) {
  return async () => {
    const p = pairing();
    return goOnAfterYou({ chromeId: p && p.chromeId, read: choices, ms, timer });
  };
}

/**
 * The runner's `askNoSale`: once at a run's start, one fresh read of this Chrome's yes to ask sites not to sell or share,
 * matched on the id kept with its pairing ([pairing]). The run holds the answer to its end; a choice the phone turned off holds
 * from the next run. No yes, a refusal, a failure or a read slower than [ms]: no signal is sent.
 */
export function askNoSaleOf({ pairing, choices, ms = CHOICES_READ_MS, timer = setTimeout }) {
  return async () => {
    const p = pairing();
    return goOnAfterYou({ chromeId: p && p.chromeId, read: choices, ms, timer, yes: asksNoSale });
  };
}
