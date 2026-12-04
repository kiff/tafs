// A picture of an act, kept for the record (docs/chrome.md, "Screenshots of a run's acts"). One image for each act, taken just
// before it, with every secret field covered; never of a read, a blocked or sensitive site, a checkout or a payment frame.
// It is encoded here (WebP, at most 1280 px wide, about 50 KB) and sent to planque over HTTPS, signed with the extension's key
// over the step it belongs to. It can only ever add: whatever goes wrong here, the act goes ahead.

import { sign, LABEL, b64u } from "./crypto.js";
import { hostOf, sensitive } from "./sites.js";
import { lookOf, secretInText } from "./look.js";

export const MAX_WIDTH = 1280;
export const MAX_HEIGHT = 8000; // planque keeps none taller
/** What planque takes: more than this, or anything but WebP, is refused. */
export const MAX_BYTES = 120 * 1024;
const QUALITY = [0.6, 0.4];

/** Whether the page in front may be pictured at all: an https site that isn't sensitive, not a checkout, not a payment frame. */
export function canCapture(url, page) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:") return false;
  if (sensitive(hostOf(url))) return false;
  if (page && (page.payment_frame || page.checkout)) return false;
  return true;
}

/**
 * The picture as WebP: scaled to at most MAX_WIDTH, at quality 0.6, and once more at 0.4 when it came out over MAX_BYTES; null
 * when it is still too big. `deps` are the browser's (`createImageBitmap`, `OffscreenCanvas`), so a test can stand in.
 */
export async function encode(blob, { createImageBitmap, OffscreenCanvas }) {
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, MAX_WIDTH / bitmap.width, MAX_HEIGHT / bitmap.height);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, width, height);
    for (const quality of QUALITY) {
      const out = await canvas.convertToBlob({ type: "image/webp", quality });
      if (out.type !== "image/webp") return null;
      if (out.size <= MAX_BYTES) return out;
    }
    return null;
  } finally {
    if (typeof bitmap.close === "function") bitmap.close();
  }
}

export async function sha256Hex(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The signature planque checks: the label, then JCS `{chrome_id, step, sha256}`. */
export function signScreenshot(privateKey, { chromeId, step, sha256 }) {
  return sign(privateKey, LABEL.screenshot, { chrome_id: chromeId, step, sha256 });
}

/** The signature planque checks on a look's picture: the look label, then JCS `{chrome_id, step, sha256}`. */
export function signLook(privateKey, { chromeId, step, sha256 }) {
  return sign(privateKey, LABEL.look, { chrome_id: chromeId, step, sha256 });
}

/** Why a look has no picture, as the agent reads it: a capture's word mapped to the codes the hosted browser's look uses. */
export const LOOK_WHY = Object.freeze({
  site: "look_sensitive",
  hidden: "look_hidden",
  unpaired: "look_unpaired",
  mask: "look_uncovered",
  size: "look_too_big",
  upload: "look_failed",
  error: "look_failed",
});

/** How long the browser gets to hand the picture over, so a window it can't draw never holds an act up. */
const CAPTURE_MS = 3000;

/**
 * Takes the pictures. `chrome` is the extension API, `inTab(tabId, func, args)` runs a function in the run's page, and
 * `keys()` and `pairing()` say who signs and for which Chrome. `base` is planque's address. Nothing here throws, and the act
 * goes ahead whatever happens: `capture` is what must finish before it (the page's secret fields covered, the picture taken,
 * the covers off again), `send` is what doesn't (the encoding and the upload).
 */
export class Shots {
  constructor({ chrome, inTab, keys, pairing, base, fetch = globalThis.fetch.bind(globalThis), deps = { createImageBitmap: globalThis.createImageBitmap, OffscreenCanvas: globalThis.OffscreenCanvas }, timeout = CAPTURE_MS }) {
    Object.assign(this, { chrome, inTab, keys, pairing, base, fetch, deps, timeout });
  }

  /** The picture of the run's front tab, as a data URL, or a word for why there isn't one ("site", "hidden", "unpaired", "mask"). */
  async capture({ tabId, windowId, page }) {
    try {
      const tab = await this.chrome.tabs.get(tabId);
      if (!tab || !canCapture(tab.url, page)) return { why: "site" };
      // The picture is of the window's front tab: a run's other tabs are not in it.
      if (!tab.active) return { why: "hidden" };
      // captureVisibleTab takes the window it is given, not the tab: a tab the person dragged into another window
      // would be pictured as whatever is in front of the run's old window, which was never covered.
      if (tab.windowId !== windowId) return { why: "hidden" };
      const keys = this.keys();
      const pairing = this.pairing();
      if (!keys || !keys.privateKey || !pairing || !pairing.chromeId) return { why: "unpaired" };
      const masked = await this.inTab(tabId, () => globalThis.TafsPage.maskForShot(), []);
      try {
        if (!masked || !masked.ok) return { why: "mask" };
        let timer;
        const late = new Promise((resolve) => (timer = setTimeout(() => resolve(null), this.timeout)));
        const shot = await Promise.race([this.chrome.tabs.captureVisibleTab(windowId, { format: "png" }), late]).finally(() => clearTimeout(timer));
        if (!shot) return { why: "hidden" };
        // The tab was checked before the covers went on and the capture ran; captureVisibleTab takes whatever is in front of
        // the window when it fires. Keep the picture only if the tab is still the front one, in this window, on the page
        // that was allowed: otherwise it may show a tab or a page that was never covered.
        const after = await this.chrome.tabs.get(tabId);
        if (!after || !after.active || after.windowId !== windowId || after.url !== tab.url) return { why: "hidden" };
        return { png: shot };
      } finally {
        // The boxes come off whatever happened, before the act.
        await this.inTab(tabId, () => globalThis.TafsPage.unmaskShot(), []).catch(() => {});
      }
    } catch {
      return { why: "error" };
    }
  }

  /** Encodes the picture and posts it for the step `stepId`: "sent", or a word for why not ("size", "upload", "error"). */
  async send(png, stepId) {
    try {
      const keys = this.keys();
      const pairing = this.pairing();
      const webp = await encode(await (await this.fetch(png)).blob(), this.deps);
      if (!webp) return "size";
      const bytes = new Uint8Array(await webp.arrayBuffer());
      const sha256 = await sha256Hex(bytes);
      const sig = await signScreenshot(keys.privateKey, { chromeId: pairing.chromeId, step: stepId, sha256 });
      const url = this.base + "/v1/extension/steps/" + encodeURIComponent(stepId) + "/screenshot";
      const body = JSON.stringify({ chrome_id: pairing.chromeId, image: b64u(bytes), sig });
      const res = await this.fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body });
      return res.ok ? "sent" : "upload";
    } catch {
      return "error";
    }
  }

  /**
   * A look (docs/chrome.md): the agent's own picture of the run's front tab, for the step `stepId`. Taken as an act's is,
   * covers on, then encoded, signed over the look label and posted to planque, which passes it to the agent once and keeps
   * only its hash. Nothing of it is kept here: `{sha256}` or `{why}` (a LOOK_WHY code) is all that's answered. A checkout
   * or a payment frame is refused before anything is covered; a sensitive site, even one the owner allowed, by `canCapture`;
   * a tab that isn't in front is `look_hidden`, never brought forward.
   */
  async look({ tabId, windowId, page, stepId }) {
    if (page && (page.checkout || page.payment_frame)) return { why: "look_payment" };
    // The page as it is now, decided by the rule both browsers share (look.js, vectors/page-look.json), before anything is
    // covered or taken. The read's checkout and order-placing flags join what the page itself shows.
    let seen;
    try {
      seen = await this.inTab(tabId, () => globalThis.TafsPage.lookPage(), []);
    } catch {
      seen = null;
    }
    if (!seen || typeof seen !== "object") return { why: "look_uncovered" };
    const decided = lookOf({
      host: seen.host,
      hidden: seen.hidden,
      loaded: seen.loaded,
      checkout: !!(page && page.checkout),
      places_order: !!(page && Array.isArray(page.controls) && page.controls.some((c) => c && c.places_order)),
      fields: seen.fields,
      frames: seen.frames,
      text_secret: secretInText(seen.text),
      measured: !seen.incomplete,
    });
    if (decided.look) return { why: decided.look };
    const got = await this.capture({ tabId, windowId, page });
    if (!got.png) return { why: LOOK_WHY[got.why] || "look_failed" };
    try {
      const keys = this.keys();
      const pairing = this.pairing();
      const webp = await encode(await (await this.fetch(got.png)).blob(), this.deps);
      if (!webp) return { why: LOOK_WHY.size };
      const bytes = new Uint8Array(await webp.arrayBuffer());
      const sha256 = await sha256Hex(bytes);
      const sig = await signLook(keys.privateKey, { chromeId: pairing.chromeId, step: stepId, sha256 });
      const url = this.base + "/v1/extension/steps/" + encodeURIComponent(stepId) + "/look";
      const body = JSON.stringify({ chrome_id: pairing.chromeId, image: b64u(bytes), sig });
      const res = await this.fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body });
      return res.ok ? { sha256 } : { why: LOOK_WHY.upload };
    } catch {
      return { why: LOOK_WHY.error };
    }
  }

  /** Both, in order: for a caller that has nothing to do between them. */
  async take({ tabId, windowId, page, stepId }) {
    const got = await this.capture({ tabId, windowId, page });
    return got.png ? this.send(got.png, stepId) : got.why;
  }
}
