// How tafs works (docs/web.md, "How tafs works"; the iPad's `OnboardingPage`, `OnboardingSteps` and `Onboarding`): the four
// cards after the first sign-in on this browser, before the first Home, and again from How tafs works. Nothing is worded here.

/** The cards, in order: what a taf is, Coach, the Card, and credits. */
export const PAGES = Object.freeze(["tafs", "coach", "card", "credits"]);

/** Each card's title. */
export function pageTitle(page) {
  return { tafs: "onboarding.tafs_title", coach: "onboarding.coach_title", card: "onboarding.card_title", credits: "onboarding.credits_title" }[page];
}

/**
 * Each card's lines, each its own paragraph (no language joins two sentences with a space it may not use). The Card card's
 * own way to approve on this device isn't said: a browser approves nothing, and no line yet says so for the web.
 */
export function pageLines(page) {
  return { tafs: ["onboarding.tafs_lead"], coach: ["onboarding.home_lead"], card: ["onboarding.card_lead"], credits: ["billing.credits_buy"] }[page];
}

/**
 * Where the person is in the cards (`OnboardingSteps`): Next goes on, the arrow keys go on and back, the last card's
 * button ends them, and Skip ends them from any card. `{page, finished}`; each step returns the next state.
 */
export function steps(start = "tafs") {
  return { page: PAGES.includes(start) ? start : "tafs", finished: false };
}
const at = (s, d) => PAGES[PAGES.indexOf(s.page) + d];
export const isLast = (s) => at(s, 1) === undefined;
export const advance = (s) => (isLast(s) ? { ...s, finished: true } : { ...s, page: at(s, 1) });
export const forward = (s) => (isLast(s) ? s : { ...s, page: at(s, 1) });
export const back = (s) => (at(s, -1) === undefined ? s : { ...s, page: at(s, -1) });
export const skip = (s) => ({ ...s, finished: true });

/** Where this browser keeps that the cards were seen: shown once, after the first sign-in here (`Onboarding.showsCards`). */
export const CARDS_SEEN_KEY = "tafs.cards_seen";

/** Whether the cards follow the sign-in: only on a browser that hasn't seen them. */
export function showsCards(store) {
  try { return store?.getItem(CARDS_SEEN_KEY) !== "1"; } catch { return false; }
}

/** The cards were seen: Skip or Get started. A browser that keeps nothing shows them again next time, as it would anyway. */
export function cardsSeen(store) {
  try { store?.setItem(CARDS_SEEN_KEY, "1"); } catch {}
}
