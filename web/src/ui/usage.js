// Plan & usage's screen, as the Mac's `UsageView` (docs/web.md, "Plan & usage"): the balance, the period's credits with
// each taf's line, Coach's own use, what wasn't counted and tafs cloud's note, then who bills the plan. Every line is
// tafs cloud's or KIFF's as sent, or a Strings key's. Nothing is bought here.

import { h } from "./dom.js";
import { APPLE_SUBSCRIPTIONS, PERIODS, balanceTone } from "../usage.js";

/** The balance: its words (red while the tafs wait), how much is used, the detail and the warning, and where to buy. */
function balancePanel(x, { w, phone }) {
  if (x.why) return failed("usage-balance", w("usage.balance_not_read", { why: x.why }), x.on.balance, w);
  const b = x.balance;
  if (!b) return h("p", { class: "soft", id: "usage-balance-reading" }, w("usage.reading"));
  const tone = balanceTone(b);
  return h("section", { class: `panel usage-balance ${tone}`, id: "usage-balance" },
    h("p", { class: tone === "bad" ? "no strong" : "strong", id: "usage-words" }, b.words),
    b.meter !== undefined
      ? h("progress", { class: tone === "good" ? "meter ok" : "meter amber", id: "usage-meter", max: "100", value: String(b.meter), "aria-label": b.words }, `${b.meter}%`)
      : null,
    b.detail ? h("p", { class: "soft", id: "usage-detail" }, b.detail) : null,
    b.warning ? h("p", { class: tone === "bad" ? "no" : "amber", id: "usage-warning" }, b.warning) : null,
    phone ? h("p", { class: "soft", id: "usage-buy-phone" }, w("billing.credits_buy"), " ", w("billing.buy_on_phone")) : null);
}

/** A half that couldn't be read: why, with Read it again. The other half stays. */
function failed(id, line, again, w) {
  return h("div", { class: "panel", role: "alert", id: `${id}-unread` },
    h("p", { class: "no" }, line),
    h("button", { class: "quiet", type: "button", id: `${id}-again`, onclick: again }, w("usage.read_again")));
}

/**
 * The credits, as the iPad's `CreditsPanel`: one panel with its eyebrow, the Last period / This period segmented switch and
 * the total at 17 semibold; then each taf's line, Coach's, what wasn't counted, each on its own panel, and the note.
 */
function creditsParts(x, { w }) {
  const switcher = h("div", { class: "seg usage-periods", role: "group", "aria-label": w("usage.credits"), id: "usage-periods" },
    // The iPad's two-part switch: the last period first, as it reads left to right.
    [...PERIODS].reverse().map((p) => h("button", { type: "button", "data-period": p, "aria-pressed": x.period === p ? "true" : "false", onclick: () => x.on.period(p) },
      w(p === "previous" ? "usage.last_period" : "usage.this_period"))));
  const panel = (...body) => h("section", { class: "panel usage-credits", id: "usage-credits" }, h("h2", { class: "eyebrow usage-heading" }, w("usage.credits")), switcher, ...body);
  if (x.creditsWhy) return [panel(failed("usage-credits", w("usage.credits_not_read", { why: x.creditsWhy }), x.on.credits, w))];
  const c = x.credits;
  if (!c) return [panel(h("p", { class: "soft", id: "usage-credits-reading" }, w("usage.reading")))];
  return [
    panel(h("p", { class: "usage-total", id: "usage-total" }, c.words)),
    ...c.rows.map((r, i) => h("section", { class: "panel usage-taf", "data-row": String(i), "data-taf": r.taf ?? "" },
      h("p", {}, r.words), r.pace ? h("p", { class: "soft" }, r.pace) : null)),
    c.coach ? h("section", { class: "panel", id: "usage-coach" }, h("p", {}, c.coach)) : null,
    c.notCounted || c.notCountedLines.length
      ? h("section", { class: "panel", id: "usage-not-counted" },
        c.notCounted ? h("p", {}, c.notCounted) : null,
        c.notCountedLines.map((l) => h("p", { class: "soft" }, l)))
      : null,
    c.note ? h("p", { class: "soft", id: "usage-note" }, c.note) : null,
  ];
}

/** Who bills the plan, as the iPad's `billingPanel`: one line; Manage beside Apple's; Solo still renewing after a move. */
function billingPanel(x, { w, longDate }) {
  if (x.billingWhy) return h("p", { class: "soft", id: "usage-billing-unread" }, w("billing.plan_could_not_read_kiff", { why: x.billingWhy }));
  const b = x.billing;
  if (!b) return null;
  const apple = (label, id) => h("a", { class: "button quiet", id, href: APPLE_SUBSCRIPTIONS, target: "_blank", rel: "noopener noreferrer" }, label);
  return h("section", { class: "panel usage-billing", id: "usage-billing" },
    h("div", { class: "row" }, h("p", { id: "usage-billed" }, w(b.line)), b.apple ? apple(w("usage.manage"), "usage-manage") : null),
    b.soloRenews
      ? h("div", { class: "row" }, h("p", { class: "soft", id: "usage-solo-renews" }, w("usage.company_billed_kiff_solo_bought", { time: longDate(b.soloRenews) })),
        apple(w("usage.cancel_solo"), "usage-cancel-solo"))
      : null);
}

/**
 * Plan & usage. `x` is the model: `{balance, why, period, credits, creditsWhy, billing, billingWhy, on}`, with `on`'s
 * `balance` and `credits` (read again) and `period`. `phone` says whether the phone's buying line shows.
 */
export function usageView({ w, x, phone, longDate }) {
  return h("main", { class: "usage wide" },
    // The title in the bar, as the iPad's `navigationTitle`.
    h("header", { class: "top chat-bar" }, h("h1", { class: "chat-title" }, w("usage.title"))),
    balancePanel(x, { w, phone }),
    x.balance?.creditsPanel === false ? null : creditsParts(x, { w }),
    billingPanel(x, { w, longDate }));
}
