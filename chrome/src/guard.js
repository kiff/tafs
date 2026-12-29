// The extension's own check of an act on the page it was planned from (docs/chrome.md, "The guard"). planque refuses the
// same steps first (internal/browser Refuse); this holds even if planque didn't. A fill of a secret field, a click that pays,
// places an order or sends money out, any click on a checkout or payment page, and a ref the page lacks are refused, and nothing
// runs.

export const CODE = Object.freeze({
  paymentStep: "payment_step",
  secretField: "secret_field",
  refUnknown: "ref_unknown",
  badStep: "bad_step",
});

/** The words of a control that pays or places an order (en, fr, de, es, it, nl, pt), as planque's `payWords`. */
export const PAY_WORDS = new RegExp(
  "\\b(" +
    // en
    "pay|pay now|place (your |the |my )?order|buy( it)?( now)?|complete (the |your |my )?(purchase|order|payment)|confirm (and pay|purchase|order|payment)|purchase|subscribe|checkout now|order now|" +
    // fr
    "commander|acheter|payer|payer maintenant|(confirmer|valider|passer|finaliser) (la |ma )?commande|r[ée]gler|" +
    // de
    "kaufen|jetzt kaufen|bestellen|bezahlen|jetzt bezahlen|(zahlungspflichtig|kostenpflichtig) bestellen|bestellung (abschicken|absenden|aufgeben)|kauf abschlie[sß]+en|" +
    // es
    "comprar|comprar ahora|pagar|pagar ahora|realizar (el )?pedido|confirmar (el |la )?(pedido|compra|pago)|finalizar (la )?compra|tramitar pedido|" +
    // it
    "acquista( ora)?|compra( ora)?|paga( ora)?|ordina( ora)?|(conferma|completa) (l'?)?(ordine|acquisto|pagamento)|procedi al pagamento|" +
    // nl
    "kopen|nu kopen|koop nu|betalen|nu betalen|afrekenen|bestelling (plaatsen|bevestigen)|" +
    // pt
    "comprar agora|pagar agora|(finalizar|concluir) (a )?compra|confirmar (o |a )?(pedido|compra|pagamento)|efetuar pagamento|fazer pedido" +
    ")\\b",
  "i",
);

/** ISO codes an amount may carry after a money word ("Refund 50 EUR"): checkout's own, and the other common ones. */
const CURRENCIES = "EUR|USD|GBP|CHF|SEK|NOK|DKK|PLN|CZK|HUF|JPY|CAD|AUD|BRL|MXN|NZD|SGD|HKD|INR|CNY|ZAR|TRY|RON|BGN|ILS|AED|SAR|KRW|TWD|THB|IDR|MYR|PHP|COP|CLP|ARS|PEN";

/**
 * A control or link whose whole label sends money out (a refund, a payout, a transfer, a withdrawal), in the same languages,
 * with at most an amount after it ("Refund €50.00", "Refund 50 EUR"). A label that only mentions it ("Refund policy", "Transfer history") isn't
 * one, nor a list's name ("Refunds", "Payouts"), nor a verb that more often means something else without its money ("Retirer",
 * "Transfer", "Withdraw" alone are Remove, a seat's or a domain's transfer, an application's withdrawal): those need the money named. On a merchant's console these are how money leaves an account outside any Card, so a taf clicks none of them, as it
 * pays nothing.
 */
export const MONEY_OUT = new RegExp(
  "^\\s*(" +
    // en
    "(issue |send |make )?(a )?refund( (payment|order|charge|now))?|pay ?out|send (a )?payout|(make|send) (a )?(bank )?transfer|bank transfer|transfer (funds|money)|withdraw (funds|money)|send money|wire (funds|money|transfer)|" +
    // fr
    "rembourser|(émettre|effectuer) (un |le )?remboursement|(effectuer|faire) (un |le )?virement|retirer (des fonds|de l'argent)|envoyer (de l'|l')argent|" +
    // de
    "(rück)?erstatten|rückerstattung (veranlassen|ausführen)|überweisen|überweisung (ausführen|senden)|auszahlen|auszahlung veranlassen|geld (senden|abheben)|" +
    // es
    "reembolsar|(emitir|hacer) (un |el )?reembolso|transferir (fondos|dinero)|hacer (una )?transferencia|retirar (fondos|dinero)|enviar dinero|" +
    // it
    "rimborsa|(emetti|effettua) (il |un )?rimborso|trasferisci (fondi|denaro)|(effettua|esegui) (il |un )?bonifico|preleva (fondi|denaro|contanti)|invia denaro|" +
    // nl
    "terugbetalen|terugbetaling (doen|uitvoeren)|overmaken|uitbetalen|geld (overmaken|versturen|opnemen)|" +
    // pt
    "reembolsar|(emitir|fazer) (o |um )?reembolso|transferir (fundos|dinheiro)|fazer (uma )?transferência|sacar (dinheiro|fundos)|enviar dinheiro" +
    ")(?:[^\\p{L}]|\\b(?:" + CURRENCIES + ")\\b)*$",
  "iu",
);

/** Whether a label pays or places an order (`PAY_WORDS`) or sends money out (`MONEY_OUT`). */
export function moves(label) {
  return PAY_WORDS.test(label || "") || MONEY_OUT.test(label || "");
}

export function secret(field) {
  return field.kind === "password" || field.kind === "card" || field.kind === "code";
}

export function pays(control) {
  return control.places_order === true || moves(control.label);
}

export function payment(page) {
  if (page.payment_frame) return true;
  if ((page.fields || []).some((f) => f.kind === "card")) return true;
  return (page.controls || []).some(pays);
}

export const KINDS = Object.freeze(["click", "fill", "select", "check", "press", "scroll", "back"]);

/** The keys a taf may press on a ref (page.js `KEYS`): no Tab, no shortcuts. */
export const KEYS = Object.freeze(["Enter", "Escape", "ArrowDown", "ArrowUp"]);

/** Why `act` may not run on `page`: `{code, why}`, or null when it may. */
export function refuse(page, act) {
  // The extension keeps no saved sign-in: a step naming one is refused first, whatever its kind or field.
  if (act && act.sealed !== undefined) return { code: CODE.secretField, why: "the extension keeps no saved sign-in, and a saved value comes only by the phone's sealed fill" };
  // A fill the phone sealed (`fields`) goes only by the runner's sealed fill, behind its switch: never as an act of one ref.
  if (act && act.fields !== undefined) return { code: CODE.secretField, why: "a sealed fill goes only by the phone's release" };
  if (!act || !KINDS.includes(act.kind)) {
    return { code: CODE.badStep, why: "an act is a click, fill, select, check, press or scroll of one ref, a scroll of the page, or back" };
  }
  // Back and a scroll of the page name no ref. Back goes where the tab was, and the page there is read and fenced as any.
  if (act.kind === "back") return act.ref === undefined ? null : { code: CODE.badStep, why: "back names no ref" };
  if (act.kind === "scroll" && act.ref === undefined) {
    return act.value === undefined || act.value === "up" || act.value === "down" ? null : { code: CODE.badStep, why: "a page scrolls up or down" };
  }
  if (typeof act.ref !== "string" || !act.ref) return { code: CODE.badStep, why: "that act names one ref" };
  if (act.kind === "scroll") {
    const known = ["fields", "controls", "links"].some((k) => (page[k] || []).some((x) => x.ref === act.ref));
    return known ? null : { code: CODE.refUnknown, why: "the page has no ref " + act.ref };
  }
  if (act.kind === "press") {
    // Enter on a control or a link presses it as a click does (the page's own key handlers act on it): the same refusals,
    // before anything else here can let it through.
    if (act.value === "Enter" && ["controls", "links"].some((k) => (page[k] || []).some((x) => x.ref === act.ref))) {
      return refuse(page, { kind: "click", ref: act.ref });
    }
    if (!KEYS.includes(act.value)) return { code: CODE.badStep, why: "a press is one of " + KEYS.join(", ") };
    // Enter submits: on a checkout or payment page it's refused, as any click there is.
    if (act.value === "Enter" && (page.checkout || payment(page))) {
      return { code: CODE.paymentStep, why: "on a checkout or payment page a taf submits nothing" };
    }
    const field = (page.fields || []).find((f) => f.ref === act.ref);
    if (field && field.kind === "card") return { code: CODE.paymentStep, why: "a taf never types card details" };
    if (field && secret(field)) return { code: CODE.secretField, why: "a sign-in, card or code is the person's" };
    const known = field || ["controls", "links"].some((k) => (page[k] || []).some((x) => x.ref === act.ref));
    return known ? null : { code: CODE.refUnknown, why: "the page has no ref " + act.ref };
  }
  if (act.kind === "click") {
    const control = (page.controls || []).find((c) => c.ref === act.ref);
    if (control) {
      if (pays(control)) return { code: CODE.paymentStep, why: "that click would pay, place an order or send money out; only a pay held for the owner may" };
      if (page.checkout || payment(page)) return { code: CODE.paymentStep, why: "on a checkout or payment page a taf clicks no control" };
      return null;
    }
    const link = (page.links || []).find((l) => l.ref === act.ref);
    if (link) {
      // A link whose words pay is refused as a control would be. On a checkout or payment page no link is followed at
      // all: neither its URL nor its words can prove that following it places no order (a GET to /place-order).
      if (moves(link.label)) return { code: CODE.paymentStep, why: "that link's words pay, place an order or send money out" };
      if (page.checkout || payment(page)) return { code: CODE.paymentStep, why: "on a checkout or payment page a taf follows no link" };
      return null;
    }
    return { code: CODE.refUnknown, why: "the page has no control or link " + act.ref };
  }
  const field = (page.fields || []).find((f) => f.ref === act.ref);
  if (!field) return { code: CODE.refUnknown, why: "the page has no field " + act.ref };
  if (field.kind === "card") return { code: CODE.paymentStep, why: "a taf never types card details" };
  if (secret(field)) return { code: CODE.secretField, why: "a taf never types a password or a code" };
  if (act.kind === "fill" && typeof act.value !== "string") return { code: CODE.badStep, why: "a fill has a value" };
  if (act.kind === "fill" && act.keys !== undefined && act.keys !== true) return { code: CODE.badStep, why: "keys is true or absent" };
  // A line break typed key by key into a one-line field is an Enter there (page.js `typedEnter`): it submits, so it's refused
  // where a pressed Enter is, on a checkout or payment page.
  if (act.kind === "fill" && act.keys === true && field.kind !== "textarea" && /[\r\n]/.test(act.value) && (page.checkout || payment(page))) {
    return { code: CODE.paymentStep, why: "on a checkout or payment page a taf submits nothing" };
  }
  if (act.kind === "select" && typeof act.value !== "string") return { code: CODE.badStep, why: "a select names its option" };
  return null;
}

/** Whether a field holds the person's own details (`personal: true` in a read): an email, a phone, a name, a street address or a
 * birthday. A fill into one counts as submitting, since a page's suggest-as-you-type request would carry it. */
export function personal(field) {
  return !!field && field.personal === true;
}

/** Whether a press sends a line: Enter, or a value typed key by key that carries a line break into a one-line field. In a
 * textarea a line break typed key by key is text, as the page types it (page.js `typedEnter`: only an `input` takes it as
 * Enter, and `typeInto` sends its key as "\n", never "Enter"), so it sends nothing there. */
function enters(act, field) {
  if (act.kind === "press") return act.value === "Enter";
  return act.kind === "fill" && act.keys === true && /[\r\n]/.test(act.value || "") && !(field && field.kind === "textarea");
}

/**
 * Whether `act` submits, as the page says, never as the step declares: a click on a control the read marks `submits` (a form's
 * submit, or a control whose own words are a refused word), any Enter, or a fill into a personal field. An act that doesn't
 * submit runs under the send fence (runner.js `fenced`).
 */
export function submitting(page, act) {
  if (!act || !act.ref) return false;
  const field = (page.fields || []).find((f) => f.ref === act.ref);
  if (enters(act, field)) return true;
  if (act.kind === "click") return (page.controls || []).some((c) => c.ref === act.ref && c.submits === true);
  if (act.kind === "fill") return personal(field);
  return false;
}

/**
 * The kind of write [act] is on [page] under the owner's full scope, as planque's `stepAct` reads it, from the page's structure
 * alone: `sign_in`, `submit`, or "" for an act that writes nothing. A click on anything but a link, Enter, an arrow key, any fill,
 * a select and a check submit, or sign in on a page with a password field: a page's own script reads a field as it changes and a
 * key as it's pressed, with no submit, so none of them can be shown to send nothing (an arrow on a list the page drives picks as
 * a select does). A fill into a personal field submits, and one into a password field signs in. A link, Escape, a scroll and back
 * write nothing (a link's page is read and fenced before anything runs on it). The extension reads no file field, so it never
 * uploads; the phone's sealed fill, which the runner checks itself, is a sign-in.
 */
export function writeKind(page, act) {
  if (!act || typeof act.ref !== "string" || !act.ref) return "";
  const fields = page.fields || [];
  const field = fields.find((f) => f.ref === act.ref);
  const submits = () => (fields.some((f) => f.kind === "password") ? "sign_in" : "submit");
  if (act.kind === "press") return act.value === "Escape" ? "" : submits();
  if (act.kind === "click") return (page.links || []).some((l) => l.ref === act.ref) ? "" : submits();
  if (act.kind === "fill") {
    if (!field) return "submit";
    if (field.kind === "password") return "sign_in";
    if (enters(act, field)) return submits();
    return personal(field) ? "submit" : submits();
  }
  if (act.kind === "select" || act.kind === "check") return submits();
  return "";
}

/** The same words: spaces folded, case kept (planque's `sameWords`). */
function sameWords(a, b) {
  const fold = (s) => String(s || "").split(/\s+/).filter(Boolean).join(" ");
  return fold(a) === fold(b);
}

/** Whether a step's `form` is the mark the read gave, key for key: a site alone, or the method and address, with a GET's names and
 * their counts or without them, and with `search` or without it where the read says it. A site that couldn't be read is never named (page.js `sameMark`). */
function sameForm(read, step) {
  if (!read || !step || typeof step !== "object" || Array.isArray(step)) return false;
  const keys = Object.keys(step).sort().join();
  if (keys === "host") return !!read.host && read.host === step.host && !read.holds;
  if (keys === "holds,host") {
    const holds = Array.isArray(step.holds) && Array.isArray(read.holds) ? step.holds : null;
    return !!read.host && read.host === step.host && !!holds && holds.length === read.holds.length && holds.every((h, i) => h === read.holds[i]);
  }
  const search = keys === "action,enctype,fields,method,search";
  if (keys !== "action,method" && keys !== "action,enctype,fields,method" && !search) return false;
  if (search && (step.search !== true || read.search !== true)) return false;
  if (read.host !== undefined || step.method !== read.method || step.action !== read.action) return false;
  if (keys === "action,method") return true;
  const said = read.fields || {};
  const names = step.fields && typeof step.fields === "object" ? Object.keys(step.fields) : null;
  return step.enctype === read.enctype && !!names && names.length === Object.keys(said).length && names.every((n) => Object.hasOwn(said, n) && said[n] === step.fields[n]);
}

/**
 * Why a step's `form` (row 5: what the submit sends, or the site it goes to) isn't the page's: `{code: "form_mismatch", why}`, or
 * null. Only an act that sends a form says it: a click on a control that submits, or Enter. The read's mark decides (page.js
 * `formSends`), and the page checks it again at the submit itself.
 */
function formOff(act, item, sends) {
  // What a form holds of a person is read where it's named: a step that sends one names its mark, to the page's own site too.
  if (act.form === undefined && sends && item && item.form && item.form.host && Array.isArray(item.form.holds) && item.form.holds.length) {
    return { code: "form_mismatch", why: act.ref + " sends a form that holds " + item.form.holds.join(", ") + ": say form: " + JSON.stringify(item.form) + " in the step" };
  }
  if (act.form === undefined) return null;
  const off = (why) => ({ code: "form_mismatch", why });
  if (!sends) return off(act.ref + " sends no form here: form goes with the act that submits one");
  if (!item || !item.form) return off(act.ref + " has no form a step may name");
  if (item.form.host === "") return off(act.ref + " sends its form where it can't be read, so no step names it");
  if (!sameForm(item.form, act.form)) return off(act.ref + " sends " + JSON.stringify(item.form) + ", not " + JSON.stringify(act.form));
  return null;
}

/**
 * Why a step's own words don't match the page it acts on: `{code: "label_mismatch", why}`, or null. A signed step names the
 * `label` the read gave its ref, says `submits` when it submits, and `to` (a host) when it follows a link; the page decides, as
 * planque's `Matches` does. A step that declares none of the three is checked by planque alone.
 */
export function mismatch(page, act) {
  if (act && act.form !== undefined && (!act.ref || act.kind === "scroll")) return { code: "form_mismatch", why: "back and a scroll send no form: form goes with the act that submits one" };
  if (!act || !act.ref || act.kind === "scroll") return null;
  if (act.label === undefined && act.submits === undefined && act.to === undefined && act.form === undefined) return null;
  const off = (why) => ({ code: "label_mismatch", why });
  const label = (kind, want) => (sameWords(act.label, want) ? null : off(act.ref + " is the " + kind + " " + JSON.stringify(want) + " on this page, not " + JSON.stringify(act.label ?? "")));
  const submits = act.submits === true;
  const field = (page.fields || []).find((f) => f.ref === act.ref);
  if (field) {
    const sends = enters(act, field) || (act.kind === "fill" && personal(field));
    if (act.to !== undefined) return off(act.ref + " is a field: to goes with a link");
    if (sends && !submits) return off(act.ref + " (" + JSON.stringify(field.label) + ") sends what's in it: say submits: true");
    if (!sends && submits) return off(act.ref + " is a field: submits goes with a control, Enter, or a personal field's fill");
    const form = formOff(act, field, enters(act, field));
    if (form) return form;
    return label("field", field.label);
  }
  const control = (page.controls || []).find((c) => c.ref === act.ref);
  if (control) {
    if (!String(control.label || "").trim()) return off(act.ref + " has no words on the page: a step never names it");
    if (act.to !== undefined) return off(act.ref + " is a control: to goes with a link");
    // As `submitting` says: a control sends on a click when the read marks it, or on Enter. Escape or an arrow on "Send"
    // activates nothing, so it's a fenced act that leaves submits out. A key that activates a button as a click does (a
    // space) would go in `enters`, with Enter.
    const sends = (act.kind === "click" && control.submits === true) || enters(act);
    if (sends && !submits) return off(act.ref + " (" + JSON.stringify(control.label) + ") submits: say submits: true");
    if (!sends && submits) return off(act.ref + " (" + JSON.stringify(control.label) + ") submits nothing: leave submits out");
    const form = formOff(act, control, sends);
    if (form) return form;
    return label("control", control.label);
  }
  const link = (page.links || []).find((l) => l.ref === act.ref);
  if (link) {
    let host = "";
    try {
      host = new URL(link.url).hostname.toLowerCase();
    } catch {
      host = "";
    }
    if (!String(link.label || "").trim()) return off(act.ref + " has no words on the page: a step never names it");
    if (enters(act) && !submits) return off("Enter on " + act.ref + " counts as submitting: say submits: true");
    if (submits && !enters(act)) return off(act.ref + " is a link: submits goes with a control");
    if (act.form !== undefined) return { code: "form_mismatch", why: act.ref + " is a link: form goes with the act that submits one" };
    if (String(act.to ?? "").trim().toLowerCase() !== host) return off(act.ref + " (" + JSON.stringify(link.label) + ") goes to " + host + ": say to: " + JSON.stringify(host));
    return label("link", link.label);
  }
  return null;
}
