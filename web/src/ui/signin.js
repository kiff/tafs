// Sign-in (docs/web.md, "Signing in"; tafs-macos docs/pairing.md, "Signing in inside the app"): the welcome's one tick, then
// Sign in with KIFF and Continue, which goes to KIFF's page. Every word is a shared line.

import { firstRunArt } from "./illustration.js";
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
/**
 * The welcome, as the iPad's (`OnboardingView`): Board 1, "tafs", what a taf does, and the three things a Card means, each
 * with its colour; then the terms to agree to and Continue, which signs in with KIFF. The iPad's "Sign in with your phone"
 * and "Try it with sample data" aren't here: a browser adds itself from Account, and the web has no sample. Nor is the
 * old line on approving this device in KIFF, which the iPad's welcome hasn't drawn since the Terms tick became the one way in.
 */
export function signInView({ w, ticked, note, onTick, onContinue }) {
  const point = (lead, rest, tone) => h("li", { class: `point ${tone}` }, h("span", { class: "dot", "aria-hidden": "true" }),
    h("span", {}, h("strong", {}, w(lead)), " ", h("span", { class: "soft" }, w(rest))));
  return h("main", { class: "sign-in welcome" },
    firstRunArt(),
    h("h1", { class: "display welcome-title" }, w("sign_in.welcome.title")),
    h("p", { class: "soft welcome-lead" }, w("sign_in.welcome.lead")),
    h("ul", { class: "points" },
      point("sign_in.welcome.inside_lead", "sign_in.welcome.inside_rest", "ok"),
      point("sign_in.welcome.outside_lead", "sign_in.welcome.outside_rest", "amber"),
      point("sign_in.welcome.revoked_lead", "sign_in.welcome.revoked_rest", "no")),
    h("div", { class: "welcome-foot" },
      consentView({ w, ticked, onTick }),
      // The age line, as the iPad's (`Onboarding.ageLine`), 12 dim.
      h("p", { class: "dim age" }, w("onboarding.age")),
      note ? h("p", { class: "no", role: "alert" }, note) : null,
      h("button", { id: "continue", class: "brand", disabled: !ticked, onclick: onContinue }, w("common.continue"))));
}

export function connectedView({ w, onGo }) {
  return h("main", { class: "sign-in" }, h("section", { class: "half connected" }, h("h1", {}, w("sign_in.connected")), h("p", {}, w("sign_in.connected_line")), h("button", { id: "lets-go", onclick: onGo, autofocus: true }, w("sign_in.lets_go"))));
}
