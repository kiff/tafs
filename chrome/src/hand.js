// A step handed to the person (docs/chrome-panel.md, "A step handed to the person"): the taf needs one thing done in the page, by the
// person, and says so; the panel shows "Your turn" with the taf's words, and the person's Done or Not now goes back to planque as its
// own signed message (`tafs-chrome/hand/v1`), kept until planque says it has it. The extension never types, clicks or fills for the person.

import { LABEL, sign } from "./crypto.js";

/** How long a hand-over stays open: planque's own limit, so the two end together. */
export const HAND_MAX_MS = 30 * 60_000;
/** The taf's words: at most this many characters, plain text. */
export const WORDS_MAX = 280;
// Control characters (a newline included) and the marks that reverse or isolate text direction: refused, never stripped, so
// the taf's words can't be drawn as something other than what they say.
const CONTROL = /\p{Cc}/u;
const DIRECTION = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;
// Characters that draw nothing, so words could hide inside them: refused the same way (tafs cloud's UNSEEN, plain.ts).
const UNSEEN = /[\u00ad\u180e\u2060-\u2064\u206a-\u206f\ufeff\u{e0000}-\u{e007f}]/u;

/** Whether `words` is what a hand-over may say: a string of 1 to 280 characters, no control, direction or unseen characters. */
export function validWords(words) {
  if (typeof words !== "string") return false;
  const n = [...words].length;
  return n >= 1 && n <= WORDS_MAX && words.trim().length > 0 && !CONTROL.test(words) && !DIRECTION.test(words) && !UNSEEN.test(words);
}

/**
 * A read for the taf after the person typed into the page: the same read without **what is in the fields**. Every field's
 * `value` (a text, the checked state, a select's chosen option) is left out, so the taf learns the field is there and nothing of
 * what was typed, and so is what a press would send (`sends`), which holds it. A page that echoes what was typed into its own text is read as text, as any read is.
 */
export function withoutValues(page) {
  if (!page || typeof page !== "object") return null;
  const without = (list) => (Array.isArray(list) ? list : []).map(({ value, sends, ...rest }) => rest); // eslint-disable-line no-unused-vars
  return { ...page, fields: without(page.fields), ...(page.controls && { controls: without(page.controls) }) };
}

/** How many of a checkout's lines the Your turn card lists; the rest are counted. */
export const CARD_LINES = 5;

/**
 * What the Your turn card shows of a hand-over on a page that takes a payment, from the extension's own read of the page the
 * hand-over was planned from, never from the taf: the shop's host, the checkout's total and currency when the page shows one
 * (null when it doesn't: the card then says to check the total on the page), and its first lines. Null on a page that takes
 * no payment.
 */
export function checkoutCard(page) {
  if (!takesPayment(page)) return null;
  let host = "";
  try {
    host = new URL(page.url).hostname;
  } catch {
    host = "";
  }
  const c = page.checkout;
  if (!c || typeof c.total !== "string" || typeof c.currency !== "string") return { host, total: null, currency: null, lines: [], more: 0 };
  const all = Array.isArray(c.lines) ? c.lines.filter((l) => l && typeof l.item === "string") : [];
  return {
    host,
    total: c.total,
    currency: c.currency,
    lines: all.slice(0, CARD_LINES).map((l) => ({ item: l.item, quantity: Number.isSafeInteger(l.quantity) ? l.quantity : 1, price: String(l.price || "") })),
    more: Math.max(0, all.length - CARD_LINES),
  };
}

// What a shop's page says once an order is placed, in the languages the read vectors cover: a thank-you for the order, the
// order confirmed or placed, or its number. Read only from a page that takes no payment, and only ever as the page's claim.
const ORDER_SAID = new RegExp(
  [
    "thank(s| you) for (your|the) (order|purchase)", "order (is )?(confirmed|placed|received|complete)", "order (number|no\\.?|#)", "your order has been",
    "merci pour (votre|ta) (commande|achat)", "commande (confirm[ée]e|valid[ée]e|enregistr[ée]e)", "num[ée]ro de commande",
    "(vielen )?dank f[üu]r (ihre|deine) bestellung", "bestellung (best[äa]tigt|eingegangen|aufgegeben)", "bestellnummer",
    "gracias por (tu|su) (pedido|compra)", "pedido (confirmado|realizado|recibido)", "n[úu]mero de pedido",
    "grazie per (il tuo|il suo|l'|l’)ordine", "ordine (confermato|ricevuto|effettuato)", "numero (d'|d’)?ordine",
    "bedankt voor (je|uw) bestelling", "bestelling (bevestigd|geplaatst|ontvangen)", "bestelnummer",
    "obrigad[oa] pel[ao] (sua |tua )?(encomenda|compra|pedido)", "(encomenda|pedido) confirmad[oa]", "n[úu]mero d[ao] (encomenda|pedido)",
    "dzi[ęe]kujemy za (zam[óo]wienie|zakup)", "zam[óo]wienie (zosta[łl]o )?(potwierdzone|przyj[ęe]te|z[łl]o[żz]one)", "numer zam[óo]wienia",
  ].join("|"),
  "i",
);
const ORDER_PATH = /\/(thank[-_]?you|thanks|order[-_]?(confirmation|received|complete|success)|checkout\/(success|complete|thank[-_]?you)|confirmation)(\/|$|\?)/i;

/**
 * What a page read after the person's Done says of the order (`page_says`): "order_confirmed" when a page that takes no
 * payment thanks for the order, confirms it or gives its number (in its title or text), or sits at a confirmation address;
 * else "not_seen". It's the page's own claim, which a page can fake: never a purchase, never a spend against a Card.
 */
export function pageSays(page) {
  if (!page || typeof page !== "object" || takesPayment(page)) return "not_seen";
  const text = [page.title, page.text].filter((x) => typeof x === "string").join("\n");
  let path = "";
  try {
    path = new URL(page.url).pathname;
  } catch {
    path = "";
  }
  return ORDER_SAID.test(text) || ORDER_PATH.test(path) ? "order_confirmed" : "not_seen";
}

/** Whether a read is of a page that takes a payment: a checkout read, a payment frame, or a card field on the page itself. */
export function takesPayment(page) {
  if (!page || typeof page !== "object") return false;
  return !!(page.checkout || page.payment_frame || (Array.isArray(page.fields) && page.fields.some((f) => f && f.kind === "card")));
}

/**
 * Done's read of a checkout or a payment page: its address, its title, and the checkout's lines, total and currency as the
 * extension read them (`page.checkout`), with `payment_frame` when the page has one. No text, no fields, no controls: nothing a
 * card preview could have copied from what the person typed.
 */
export function checkoutOnly(page) {
  const out = { read_id: page.read_id, url: page.url, title: page.title, text: "", fields: [], controls: [], checkout_only: true };
  if (page.checkout) out.checkout = page.checkout;
  if (page.payment_frame) out.payment_frame = true;
  return out;
}

/** The message that gives planque the person's answer, signed by this Chrome's key over `{hand, outcome, page?}`. */
export async function handMessage(privateKey, { hand, outcome, page = null }) {
  const body = { hand, outcome, ...(page ? { page } : {}) };
  return { type: "hand_result", ...body, sig: await sign(privateKey, LABEL.hand, body) };
}

/**
 * The answers waiting to reach planque: kept until planque says it has one (`hand_kept`), or that it never will (`unknown_hand`,
 * `expired`). `store` is a small key-value area that survives the worker stopping.
 */
export class HandAnswers {
  constructor(store) {
    this.store = store;
  }

  async all() {
    return (await this.store.get()) || [];
  }

  async add(answer) {
    const kept = (await this.all()).filter((a) => a.hand !== answer.hand);
    await this.store.set([...kept, answer]);
  }

  async drop(hand) {
    await this.store.set((await this.all()).filter((a) => a.hand !== hand));
  }

  /**
   * planque's answer to one: done with it, or (too large) once more without the page. Resolves to the hand-over to send again **now**
   * (only the too-large one, without its page), else null: an answer planque couldn't store (`not_kept`) waits for the next welcome, so a
   * failing store is not answered by a loop.
   */
  async heard(m) {
    if (!m || typeof m.hand !== "string") return null;
    if (m.type === "hand_kept") return this.drop(m.hand).then(() => null);
    if (m.type !== "hand_refused") return null;
    if (m.code === "too_large") {
      const a = (await this.all()).find((x) => x.hand === m.hand);
      if (a && a.page) return this.add({ ...a, page: null }).then(() => m.hand);
    }
    // planque couldn't keep it just now (a store failure): it stays, and goes again on the next welcome, until it is kept or too old.
    if (m.code === "not_kept") return null;
    return this.drop(m.hand).then(() => null); // unknown_hand, expired, unsigned: sending it again changes nothing
  }
}
