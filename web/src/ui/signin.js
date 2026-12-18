// Sign-in (docs/web.md, "Signing in"; tafs-macos docs/pairing.md, "Signing in inside the app"): the welcome's one tick, then
// Sign in with KIFF and Continue, which goes to KIFF's page. Every word is a shared line.

import { h, withLinks } from "./dom.js";
import { legal } from "./legal.js";

export function consentView({ w, ticked, onTick }) {
  const link = (href, text) => h("a", { href, target: "_blank", rel: "noopener noreferrer" }, text);
  const box = h("input", { type: "checkbox", id: "consent", checked: ticked, onchange: (e) => onTick(e.target.checked) });
  const terms = withLinks(w("onboarding.consent_tick"), {
    kiff_terms: link(legal.kiffTerms(w.lang), w("onboarding.kiff_terms")),
    tafs_terms: link(legal.tafsTerms(w.lang), w("onboarding.tafs_terms")),
  });
  const privacy = withLinks(w("onboarding.privacy_links"), {
    kiff_privacy: link(legal.kiffPrivacy(w.lang), w("onboarding.kiff_privacy")),
    tafs_privacy: link(legal.tafsPrivacy(w.lang), w("onboarding.tafs_privacy")),
  });
  // The box is its own control: a link opens its page and never ticks it.
  return h("div", { class: "consent" }, h("div", { class: "tick" }, box, h("label", { for: "consent" }, terms)), h("p", { class: "soft small" }, privacy));
}

/** The sign-in screen: the welcome, what signing in does, the tick, Continue (only once ticked), and a failure's line. */
export function signInView({ w, device, ticked, note, onTick, onContinue }) {
  return h("main", { class: "sign-in" },
    h("section", { class: "half" },
      h("h1", {}, w("sign_in.with_kiff")),
      h("p", { class: "soft" }, w("sign_in.lead", { device })),
      consentView({ w, ticked, onTick }),
      note ? h("p", { class: "no", role: "alert" }, note) : null,
      h("button", { id: "continue", disabled: !ticked, onclick: onContinue }, w("common.continue"))));
}

export function connectedView({ w, onGo }) {
  return h("main", { class: "sign-in" }, h("section", { class: "half connected" }, h("h1", {}, w("sign_in.connected")), h("p", {}, w("sign_in.connected_line")), h("button", { id: "lets-go", onclick: onGo, autofocus: true }, w("sign_in.lets_go"))));
}
