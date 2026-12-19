// How tafs works (docs/web.md, "How tafs works"; the iPad's `OnboardingCards`, `OnboardingPicture` and `HowTafsWorksView`):
// the four cards, each drawn with the page's own parts and the sample's words, and the page that opens them again with
// KIFF's and tafs's privacy and terms pages.

import { h } from "./dom.js";
import { cardFace } from "./taf.js";
import { legal, legalLabel } from "./legal.js";
import { PAGES, pageTitle, pageLines, isLast } from "../onboarding.js";

/** The sample's own tafs, in the order Home shows them: the ones that never move money. */
const SAMPLE_TAFS = ["support", "parcels", "leads"];

/** Each card's picture: the page's own parts with the sample's words, a picture and not a control (hidden from readers). */
function picture(w, page) {
  if (page === "tafs") {
    return h("div", { class: "ob-picture" }, SAMPLE_TAFS.map((k, i) => h("div", { class: "ob-taf" },
      h("span", { class: `avatar c${i}` }),
      h("span", { class: "lines" }, h("span", { class: "strong" }, w(`sample.${k}.name`)), h("span", { class: "soft one-line" }, w(`sample.${k}.job`))))));
  }
  if (page === "coach") {
    return h("div", { class: "ob-picture" },
      h("p", { class: "ob-bubble mine" }, w("sample.coach.ask")),
      h("div", { class: "ob-bubble theirs" }, h("p", { class: "eyebrow" }, w("sample.coach.plan_line")), h("p", {}, w("sample.coach.connect_first"))));
  }
  if (page === "card") {
    // "Support replies · Zendesk", 28 replies left of 40 today, issued by you, as the screenshots show it.
    const card = { id: "onboarding-support", title: w("sample.card.refunds_stripe"), rules: [{}, {}, {}], calls: { limit: 40, used: 12, window: "day" }, active: true };
    return h("div", { class: "ob-picture" },
      cardFace({ w, taf: { color: 0 }, card, issuedBy: w("common.you"), day: () => "" }),
      h("div", { class: "hold ob-held" },
        h("p", { class: "eyebrow" }, w("sample.deploys.name")),
        h("p", { class: "strong" }, w("sample.deploys.deploy_api")),
        h("p", { class: "soft small" }, w("needs_you.nothing_sent")),
        h("span", { class: "approve" }, w("needs_you.approve_once"))));
  }
  const meter = h("progress", { class: "meter ok", max: "500", value: "260" });
  return h("div", { class: "ob-picture" }, h("div", { class: "panel ob-credits" },
    h("p", { class: "strong" }, w("sample.credits.balance_words")), meter, h("p", { class: "soft small" }, w("sample.credits.note"))));
}

/**
 * One card: Skip, its picture, its title and lines, where it is among the four, and Next (Get started on the last).
 * The arrow keys go on and back, as a swipe does on a phone.
 */
export function onboardingCardsView({ w, state, onNext, onForward, onBack, onSkip }) {
  const page = state.page;
  return h("main", { class: "onboarding", "aria-labelledby": "ob-title",
    onkeydown: (e) => {
      if (e.target?.tagName === "BUTTON" && (e.key === "Enter" || e.key === " ")) return;
      if (e.key === "ArrowRight") { e.preventDefault(); onForward(); } else if (e.key === "ArrowLeft") { e.preventDefault(); onBack(); }
    } },
    h("div", { class: "ob-top" }, h("button", { class: "quiet", id: "onboarding-skip", onclick: onSkip }, w("onboarding.skip"))),
    h("div", { class: "ob-art", "aria-hidden": "true", inert: "" }, picture(w, page)),
    h("div", { class: "ob-words" }, h("h1", { id: "ob-title" }, w(pageTitle(page))), pageLines(page).map((k) => h("p", { class: "soft" }, w(k)))),
    h("div", { class: "ob-dots", "aria-hidden": "true" }, PAGES.map((p) => h("span", { class: p === page ? "on" : "" }))),
    h("button", { id: "onboarding-next", autofocus: true, onclick: onNext }, w(isLast(state) ? "onboarding.get_started" : "common.next")));
}

/** How tafs works, any time: the four cards, each opening where it's chosen, and KIFF's and tafs's privacy and terms pages. */
export function howTafsWorksView({ w, language, onOpen, onBack }) {
  const link = (id, words, href) => h("a", { class: "row link amber", id, href, target: "_blank", rel: "noopener noreferrer" }, legalLabel(w, words, language));
  return h("main", { class: "settings how-it-works" },
    h("header", { class: "top" }, h("button", { class: "quiet", id: "back", onclick: onBack }, w("common.back")), h("h1", {}, w("onboarding.how_it_works"))),
    h("section", { class: "group" }, h("div", { class: "panel" }, PAGES.map((p) =>
      h("button", { class: "row link", id: `how-${p}`, onclick: () => onOpen(p) }, h("span", {}, w(pageTitle(p))), h("span", { class: "soft value", "aria-hidden": "true" }, "›"))))),
    h("section", { class: "group" }, h("div", { class: "panel" },
      link("how-kiff-privacy", w("onboarding.row_kiff_privacy"), legal.kiffPrivacy(language)),
      link("how-tafs-privacy", w("onboarding.row_tafs_privacy"), legal.tafsPrivacy(language)),
      link("how-kiff-terms", w("onboarding.row_kiff_terms"), legal.kiffTerms(language)),
      link("how-tafs-terms", w("onboarding.row_tafs_terms"), legal.tafsTerms(language)))));
}
