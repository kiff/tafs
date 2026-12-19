// One Record line's sheet, as the Mac's `ReceiptSheet` (the iPad's `ReceiptView`; docs/web.md, "The Record"): the line's
// facts and Open in the taf's chat; then, for a line with a KIFF receipt, what happened (only once the receipt checks out as
// KIFF's and matches the line) and the check itself; then Report this payment where tafs cloud offers it. Nothing opens
// outside the app. Every word is a Strings key's, KIFF's or tafs cloud's; the receipt is drawn as text, never as markup.

import { h } from "./dom.js";
import { offersReport, tone } from "../record.js";
import { decisionWords, receiptDecidedBy, receiptLabel, receiptOn, receiptOutcome } from "../recordlines.js";
import { showsWhatHappened } from "../receipt.js";

const firstCapital = (s, lang) => (s ? s[0].toLocaleUpperCase(lang) + s.slice(1) : s);

function fact(name, value, bold = false) {
  return h("div", { class: "fact" }, h("span", { class: "dim" }, name), h(bold ? "strong" : "span", {}, value));
}

/** "0x2f29…fcbe", as the Mac's full receipt shortens a signer or a signature. */
const short = (s, head, tail) => (s.length > head + tail ? `${s.slice(0, head)}…${s.slice(-tail)}` : s);

/** Every step KIFF signed, with its hash, and the signature, as the Mac's `fullLines`. */
function fullLines(r, steps, signer, fmt) {
  const trace = r.entry.receipt?.traceId ?? "";
  const lines = [[`receipt ${trace}`, signer ? `signer ${short(signer, 6, 4)}` : undefined].filter(Boolean).join(" · ")];
  steps.steps.forEach((s, i) => lines.push(`${i + 1}  ${s.message} · ${s.at ? fmt.time(s.at) : ""}\n   hash ${s.hash}`));
  if (steps.signature) {
    const sig = steps.signature.replace(/^0x/, "");
    lines.push(`✎  trace ${trace} · secp256k1 + keccak256\n   sig 0x${sig.slice(0, 4)}…${sig.slice(-4)}`);
  }
  return lines.join("\n");
}

/** The decision and when KIFF issued it, in the checked and the failed panel. */
function receiptFacts(r, ctx) {
  const lines = [decisionWords(r.entry, ctx.w), ...(r.steps?.issuedAt ? [ctx.w("receipt.issued", { at: ctx.fmt.dateTime(r.steps.issuedAt) })] : [])];
  return h("p", { class: "mono dim receipt-facts" }, lines.join(" · "));
}

function fullAndCopy(r, signer, ctx) {
  return [
    r.steps?.steps.length
      ? h("details", { class: "full-receipt" }, h("summary", {}, ctx.w("receipt.show_full")), h("pre", { class: "mono dim" }, fullLines(r, r.steps, signer, ctx.fmt)))
      : null,
    r.text !== undefined ? h("button", { class: "outline", type: "button", id: "receipt-copy", onclick: ctx.on.copyReceipt }, ctx.w("receipt.copy")) : null,
  ];
}

/** The receipt's check, as the Mac's `checkPanel`: checked, not signed yet, doesn't check out, or still being read. */
function checkPanel(r, ctx) {
  const { w, device } = ctx;
  const panel = (cls, ...children) => h("section", { class: `panel receipt-check check-${cls}`, id: "receipt-check", "data-check": cls }, ...children);
  const failed = (what, why) => panel("no",
    h("p", { class: "no strong" }, w("record.kiff_receipt_does_not_check")),
    h("p", { class: "soft" }, what), why ? h("p", { class: "soft" }, why) : null,
    receiptFacts(r, ctx), fullAndCopy(r, undefined, ctx));
  const c = r.check;
  if (c?.verified && r.mismatch) return failed(w(r.mismatch));
  if (c?.verified) {
    return panel("ok",
      h("p", { class: "ok strong" }, w("receipt.checked_on_device", { device })),
      h("p", { class: "soft" }, w("receipt.checked_why")),
      receiptFacts(r, ctx), fullAndCopy(r, c.verified, ctx));
  }
  if (c?.notSignedYet) {
    const late = ctx.now - Date.parse(r.entry.at) > 10 * 60 * 1000;
    return panel("pending",
      h("p", { class: "strong" }, w("receipt.not_signed_yet")),
      h("p", { class: "soft" }, w("receipt.signs_within")),
      late ? h("p", { class: "soft" }, w("receipt.if_it_stays")) : null,
      late ? h("p", { class: "mono dim", id: "receipt-trace" }, r.entry.receipt.traceId) : null);
  }
  if (c?.failed) return failed(w("receipt.changed"), w(c.failed));
  return panel("loading", r.error
    ? [h("p", { class: "no", role: "alert", id: "receipt-error" }, w("receipt.not_loaded", { why: r.error })),
      h("button", { class: "outline", type: "button", id: "receipt-retry", onclick: ctx.on.loadReceipt }, w("common.try_again"))]
    : h("p", { class: "soft", id: "receipt-loading" }, w("receipt.checking_on_device", { device })));
}

/** What KIFF signed for this line: drawn only once this browser checked it as KIFF's and it matches the line. */
function whatHappened(r, ctx) {
  if (!r.steps?.steps.length || !showsWhatHappened(r.check, r.mismatch)) return null;
  return h("section", { class: "what-happened", id: "receipt-what-happened" },
    h("h3", { class: "eyebrow" }, ctx.w("receipt.what_happened")),
    r.steps.steps.map((s) => h("div", { class: "receipt-step" },
      h("div", {}, firstCapital(s.words, ctx.lang)),
      s.at ? h("div", { class: "mono dim" }, ctx.fmt.time(s.at)) : null)));
}

/** "Report this payment", as the Mac's `reportPanel`: one click reports it and halts its taf. */
function reportPanel(r, ctx) {
  const { w } = ctx;
  const e = r.entry;
  if (r.report === "done") return h("p", { id: "record-report-done" }, w("record.report.done", { taf: e.taf.name }));
  if (!offersReport(e)) return null;
  const date = ctx.fmt.longDate(e.report?.at ?? e.at);
  return h("section", { class: "panel report-payment" },
    h("h3", { class: "eyebrow" }, w("record.report.title")),
    h("p", {}, w("record.report.intro", { taf: e.taf.name, amount: e.amountText ?? "", date })),
    r.report === "failed" ? h("p", { class: "no strong", role: "alert", id: "record-report-failed" }, w("record.report.failed")) : null,
    h("button", { class: "outline no", type: "button", id: "record-report", disabled: r.report === "sending" ? "" : undefined,
      "aria-busy": r.report === "sending" ? "true" : undefined, onclick: ctx.on.report }, w("record.report.submit", { taf: e.taf.name })));
}

/**
 * The sheet. `r` is `{entry, text, steps, check, mismatch, error, report}`: the line; the receipt as KIFF wrote it (its
 * text, its steps) and this browser's check of it, once read; `ctx` has `w, lang, device, tafs, now, fmt {time, dateTime,
 * longDate}` and `on {closeReceipt, loadReceipt, copyReceipt, report, openTaf}`.
 */
export function receiptSheet(r, ctx) {
  const { w, tafs, on } = ctx;
  const e = r.entry;
  const taf = tafs.find((t) => t.id === e.taf.id);
  const on_ = receiptOn(e);
  return h("div", { class: "sheet-backdrop" },
    h("div", { class: "sheet record-receipt", role: "dialog", "aria-modal": "true", "aria-labelledby": "receipt-title",
      onkeydown: (ev) => { if (ev.key === "Escape") on.closeReceipt(); } },
      h("header", { class: "sheet-head" },
        h("p", { class: `receipt-label ${tone(e.kind)}` }, h("span", { class: `kind-dot ${tone(e.kind)}`, "aria-hidden": "true" }), receiptLabel(e, w)),
        h("button", { class: "quiet", type: "button", id: "receipt-done", onclick: on.closeReceipt }, w("common.done"))),
      h("h2", { id: "receipt-title" }, [e.title, e.amountText].filter(Boolean).join(" · ")),
      h("section", { class: "panel facts", id: "receipt-facts" },
        fact(w("receipt.fact.taf"), taf?.name ?? "–"),
        fact(w("receipt.fact.at"), ctx.fmt.dateTime(e.at)),
        on_ !== undefined ? fact(w("receipt.fact.on"), on_) : null,
        fact(w("receipt.fact.outcome"), receiptOutcome(e, w), true),
        e.reason ? fact(w("receipt.fact.why"), e.reason) : null,
        fact(w("receipt.fact.decided_by"), receiptDecidedBy(e, w, ctx.lang))),
      taf ? h("button", { class: "primary", type: "button", id: "receipt-open-taf", onclick: () => on.openTaf(taf) }, w("record.open_taf_chat")) : null,
      e.receipt ? [whatHappened(r, ctx), checkPanel(r, ctx)] : null,
      reportPanel(r, ctx)));
}
