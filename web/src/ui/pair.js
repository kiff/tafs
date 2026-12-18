// Adding this browser with the phone (docs/web.md; tafs-macos docs/pairing.md, the phone's half): the title, the QR, where to
// scan it on the phone, the check code before this browser's name, the wait, and Cancel. Every word is a shared line.

import { h, qrSVG } from "./dom.js";
import { qrCode, qrPath } from "../../../chrome/src/qr.js";

export function pairView({ w, device, name, p, failure, onCancel, onTryAgain }) {
  const title = h("h1", {}, w("pair.title", { device }));
  const cancel = h("button", { class: "quiet", id: "pair-cancel", onclick: onCancel }, w("common.cancel"));
  if (failure) return h("main", { class: "sign-in" }, h("section", { class: "half" }, title, h("p", { class: "no", role: "alert" }, w("pair.failed", { device, why: failure })), h("button", { id: "pair-again", onclick: onTryAgain }, w("common.try_again")), cancel));
  if (!p) return h("main", { class: "sign-in" }, h("section", { class: "half" }, title, h("p", { class: "soft" }, w("common.loading")), cancel));
  const code = qrCode(p.text);
  return h("main", { class: "sign-in" }, h("section", { class: "half" },
    title,
    qrSVG(code, qrPath(code), w("pair.title", { device })),
    h("p", { class: "soft" }, w("sign_in.pair_how", { account: w("settings.title"), devices: w("settings.devices.title"), add: w("settings.devices.pair") })),
    h("div", { class: "code-panel" },
      h("div", { class: "eyebrow" }, w("sign_in.your_code")),
      h("div", { class: "check", id: "check-code" }, p.check),
      h("div", {}, name),
      h("div", { class: "soft", "aria-live": "polite" }, w("sign_in.pair_waiting"))),
    cancel));
}
