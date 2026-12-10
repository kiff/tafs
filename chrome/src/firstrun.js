// The panel's first run (docs/chrome.md, "The first run"): a walkthrough of up to three steps, shown once per pairing,
// right after the panel first reads the pairing. Done is kept with the pairing (sw.js `FIRST_RUN`), so an unpair wipes it
// and a new pairing shows it again. Skip and Done both close it for good; Settings opens it again.

/** Whether the walkthrough comes up by itself: paired, and not yet done on this pairing. */
export function firstRunDue(paired, done) {
  return Boolean(paired) && !done;
}

/**
 * The steps, in order: how tafs works here, the page in front, and ready. The page step is left out when the page consent
 * already holds: it asks the same question, and an allowed page needs nothing.
 */
export function firstRunSteps(consent) {
  return consent ? ["how", "ready"] : ["how", "page", "ready"];
}

/** What the ready step says was chosen, in the words Settings uses for the same consent. */
export function chosenWords(consent) {
  return consent ? "settings_reads_on" : "page_consent_off";
}
