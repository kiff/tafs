// The look (docs/chrome.md, "The look"): a picture of the run's page that planque asks for once, after the call's own read, for
// the taf's model to see that step and no other. Its stops are vectors/page-look.json's, in that order, the same as planque's
// hosted browser: on one, nothing is taken and the step answers why. Otherwise the run's tab is captured, every drawn password
// field and every frame of another origin is painted over on the image (never in the page), the boxes are measured again, and
// the WebP goes to planque over HTTPS, signed over {chrome_id, step, sha256} under its own label, `tafs-chrome/look/v1`, so a
// look can't pass as a kept screenshot. The step answers the picture's hash and the page's address, which planque checks.

import { sign, LABEL, b64u } from "./crypto.js";
import { hostOf, sensitive } from "./sites.js";
import { encode, sha256Hex } from "./shot.js";

/** The stops, in the order they're checked (vectors/page-look.json `why`). */
export const WHY = Object.freeze(["look_hidden", "look_sensitive", "look_uncovered", "look_payment", "look_code", "look_secret_text"]);

/**
 * The first stop that holds for a page, or "" and the covers' refs (vectors/page-look.json `pages`). `p` is the page as its
 * browser saw it: `host`, `hidden`, `loaded`, `checkout`, `places_order`, `fields` (each `{ref, kind}`), `frames` (each `{ref,
 * same_origin, payment}`), `text_secret` and `measured`.
 */
export function lookWhy(p) {
  if (p.hidden) return { look: "look_hidden" };
  if (sensitive(p.host)) return { look: "look_sensitive" };
  if (!p.loaded) return { look: "look_uncovered" };
  if (p.checkout || p.places_order || p.frames.some((f) => f.payment) || p.fields.some((f) => f.kind === "card")) return { look: "look_payment" };
  if (p.fields.some((f) => f.kind === "code")) return { look: "look_code" };
  if (p.text_secret) return { look: "look_secret_text" };
  if (!p.measured) return { look: "look_uncovered" };
  return { look: "", covers: [...p.fields.filter((f) => f.kind === "password").map((f) => f.ref), ...p.frames.filter((f) => !f.same_origin).map((f) => f.ref)] };
}

/** The signature planque checks: the look's label, then JCS `{chrome_id, step, sha256}`. */
export function signLook(privateKey, { chromeId, step, sha256 }) {
  return sign(privateKey, LABEL.look, { chrome_id: chromeId, step, sha256 });
}

/** Two measures of the same boxes, within a pixel: the page didn't move between them. */
export function sameBoxes(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  return a.every((x, i) => ["x", "y", "w", "h"].every((k) => Math.abs(x[k] - b[i][k]) <= 1));
}

const CAPTURE_MS = 3000;

/**
 * Takes looks. `chrome` is the extension API, `inTab(tabId, func)` runs a function in the run's page, `keys()` and `pairing()`
 * say who signs and for which Chrome, `base` is planque's address. `take` never throws: it answers `{look}` (a stop, or "" with
 * `sha256` and `url`), and on a stop nothing leaves this Chrome.
 */
export class Looks {
  constructor({ chrome, inTab, keys, pairing, base, fetch = globalThis.fetch.bind(globalThis), deps = { createImageBitmap: globalThis.createImageBitmap, OffscreenCanvas: globalThis.OffscreenCanvas }, timeout = CAPTURE_MS }) {
    Object.assign(this, { chrome, inTab, keys, pairing, base, fetch, deps, timeout });
  }

  /** The look: `{look: why}` for a stop, `{look: "", sha256, url}` for a picture, or `{error}` when `ref` isn't on the page. */
  async take({ tabId, windowId, stepId, ref }) {
    try {
      const tab = await this.chrome.tabs.get(tabId);
      // It's never brought forward to take one: a tab that isn't in front of the run's window isn't shown.
      const hidden = !tab || !tab.active || tab.windowId !== windowId;
      const host = tab ? hostOf(tab.url) : "";
      if (hidden) return { look: "look_hidden" };
      if (sensitive(host)) return { look: "look_sensitive" };
      if (!tab.url || new URL(tab.url).protocol !== "https:") return { look: "look_uncovered" };
      // A look at one element (planque's `ref`, as its hosted browser takes one): scrolled into view first, as an act would.
      if (ref !== undefined) {
        const aimed = await this.inTab(tabId, (r) => globalThis.TafsPage.lookAt(r), [ref]);
        if (!aimed || !aimed.ok) return { error: { code: (aimed && aimed.code) || "page_changed" } };
      }
      const facts = await this.inTab(tabId, () => globalThis.TafsPage.lookFacts());
      if (!facts || facts.url !== tab.url) return { look: "look_uncovered" };
      const why = lookWhy({ ...facts, host, hidden: false, fields: facts.fields.map((f, i) => ({ ...f, ref: "f" + i })), frames: facts.frames.map((f, i) => ({ ...f, ref: "x" + i })) });
      if (why.look) return { look: why.look };
      const keys = this.keys();
      const pairing = this.pairing();
      if (!keys || !keys.privateKey || !pairing || !pairing.chromeId) return { look: "look_uncovered" };
      let timer;
      const late = new Promise((resolve) => (timer = setTimeout(() => resolve(null), this.timeout)));
      const png = await Promise.race([this.chrome.tabs.captureVisibleTab(windowId, { format: "png" }), late]).finally(() => clearTimeout(timer));
      if (!png) return { look: "look_uncovered" };
      // The tab, its window and its page again, and the boxes measured again: anything that moved means the covers may be off.
      const after = await this.chrome.tabs.get(tabId);
      if (!after || !after.active || after.windowId !== windowId || after.url !== tab.url) return { look: "look_uncovered" };
      const again = await this.inTab(tabId, () => globalThis.TafsPage.lookMeasure());
      if (!again || again.url !== tab.url || again.width !== facts.width || !sameBoxes(facts.boxes, again.boxes)) return { look: "look_uncovered" };
      const webp = await encode(await (await this.fetch(png)).blob(), this.deps, { boxes: facts.boxes, cssWidth: facts.width });
      if (!webp) return { look: "look_uncovered" };
      const bytes = new Uint8Array(await webp.arrayBuffer());
      const sha256 = await sha256Hex(bytes);
      const sig = await signLook(keys.privateKey, { chromeId: pairing.chromeId, step: stepId, sha256 });
      const res = await this.fetch(this.base + "/v1/extension/steps/" + encodeURIComponent(stepId) + "/look", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chrome_id: pairing.chromeId, image: b64u(bytes), sig }),
      });
      // No picture reached planque: the answer names none, so planque has nothing to hand the model.
      if (!res.ok) return { look: "look_uncovered" };
      return { look: "", sha256, url: tab.url };
    } catch {
      return { look: "look_uncovered" };
    }
  }
}
