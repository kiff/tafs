// Global Privacy Control in a run's own tabs (docs/chrome.md, "Asking sites not to sell or share"): the page's
// `navigator.globalPrivacyControl` reads true while the tab is the run's. It runs in the page's own world, as the dialog guard
// does, as soon as each document of the tab commits; a page script that reads it before then sees it unset. The `Sec-GPC: 1`
// header, set by the tab's own network rule from its first request (runner.js `fence`), is the signal that holds.
//
// Both functions are handed to chrome.scripting.executeScript as functions, so they must not close over anything.

/** Sets `navigator.globalPrivacyControl` to true in this document, unless it already reads true. */
export function installPrivacyControl() {
  try {
    if (navigator.globalPrivacyControl === true) return;
    Object.defineProperty(navigator, "globalPrivacyControl", { get: () => true, configurable: true, enumerable: true });
  } catch {
    // a document that won't take it keeps the header alone
  }
}

/** Takes it away again, when the tab goes back to the person: only the one this extension set on the document. */
export function removePrivacyControl() {
  try {
    if (Object.prototype.hasOwnProperty.call(navigator, "globalPrivacyControl")) delete navigator.globalPrivacyControl;
  } catch {
    // nothing set here
  }
}
