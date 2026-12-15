/**
 * The words for each way to pay (buy-route.ts WAYS, contracts/payment-ways.json), as an option of the ways question: what the
 * owner reads beside the box whose tick signs that way. tafs cloud draws them in place of the labels Coach wrote, so a label
 * can never describe another way than its value. A language with no words here yet keeps the card as Coach showed it; the
 * value it signs is held either way (rules.ts, the agreement's ticked ways).
 */
import type { Way } from "./buy-route.js";
import type { Lang } from "./words/index.js";

export const PAY_WAY_WORDS: Partial<Record<Lang, Record<Way, string>>> = {
  en: {
    shop_system: "A card made just for this order, through the shop's own system",
    card_on_page: "A card made just for this order, filled in on the shop's page",
    chrome_ready: "Your Chrome, where you pay yourself",
    shop_page: "The shop's own page, where you pay yourself",
  },
};

/** The ways' words in lang, or undefined when tafs has none for it yet. */
export function payWayWords(lang: Lang): Record<Way, string> | undefined {
  return PAY_WAY_WORDS[lang];
}
