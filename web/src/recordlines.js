// A Record line's words, as the Mac's RecordLines.swift (the iPad's RecordView): who decided, what became of it at the
// tool, the receipt sheet's facts, and the checks a line is held against. Every word is a Strings key's or KIFF's and tafs
// cloud's as sent.

import { keeps } from "./record.js";
import { written } from "./overview.js";

/** Who answered, in words: "you", or by KIFF's role for them ("an admin"), never who they are. */
export function answerer(e, w) {
  if (e.answeredByYou) return w("record.answerer.you");
  const role = e.answerBy;
  if (!role) return w("record.answerer.someone_else");
  if (["admin", "approver", "editor", "member", "manager", "owner", "viewer"].includes(role)) return w(`people.role_phrase.${role}`);
  return w("people.role_phrase.other", { role: role.replaceAll("_", " ") });
}

/** Who decided: its Card, the owner or another person (approving or refusing), or KIFF's refusal. */
export function decidedLine(e, w) {
  if (e.answer) return w(e.answer === "refused" ? "record.decided.refused_by" : "record.decided.approved_by", { who: answerer(e, w) });
  switch (e.kind) {
    case "refused": return w("record.decided.refused_by_card");
    case "held": return w("record.decided.waiting_for_you");
    case "revoked": return w("card.card_revoked");
    case "started": return w("record.decided.card_issued");
    default: return w(e.ownerApproved ? "record.decided.approved_by_you" : "record.decided.within_card");
  }
}

/** What became of it at the tool. */
export function resultLine(e, w) {
  switch (e.kind) {
    case "done": case "approved": return w("record.result.done");
    case "refused": case "revoked": return w("record.nothing_sent");
    case "not_done": return w("record.result.not_done");
    case "held": return w("record.result.nothing_sent_yet");
    case "sending": return w("record.result.no_answer_yet");
    case "started": return w("record.result.started");
    case "in_tafs": return "";
    default: return w("record.result.unknown");
  }
}

/** "payment …QbstR": what the call acted on, once named; a value longer than 6 shows its last 5. */
export function onText(e, w) {
  if (e.onValue === undefined) return undefined;
  const noun = (e.onArg ?? w("record.on.it")).replaceAll("_", " ");
  const chars = [...e.onValue];
  return chars.length > 6 ? `${noun} …${chars.slice(-5).join("")}` : `${noun} ${e.onValue}`;
}

/**
 * A line's second line, as the Mac's `Entry.line`: what it acted on when named; then, for a held call KIFF no longer
 * holds, "no longer waiting · nothing sent"; else, for a call with a receipt or an answer, who decided and the result;
 * else tafs cloud's words for it.
 */
export function line(e, w, waiting = true) {
  const parts = [];
  const on = onText(e, w);
  if (on) parts.push(on);
  if (e.kind === "held" && !waiting) parts.push(w("record.no_longer_waiting"), w("record.nothing_sent"));
  else if (e.receipt || e.answer) parts.push(...[decidedLine(e, w), resultLine(e, w)].filter(Boolean));
  else parts.push(e.detail);
  return parts.join(" · ");
}

/** Whether a held line still waits: until KIFF's held list is read it does; after, only while KIFF holds its call. */
export function isWaiting(e, held) {
  if (!held || !e.proposalId) return true;
  return held.has(e.proposalId);
}

/** The receipt sheet's state line: the owner's answer and who gave it, else how the call went. */
export function receiptLabel(e, w) {
  if (e.answer) return w(e.answer === "refused" ? "receipt.refused_by" : "receipt.approved_once_by", { who: answerer(e, w) });
  const keys = { done: "receipt.label.done", approved: "receipt.label.approved", refused: "record.filter.refused", held: "receipt.label.held",
    not_done: "receipt.label.not_done", sending: "receipt.label.sending", revoked: "card.card_revoked", started: "receipt.label.started", in_tafs: "receipt.label.in_tafs" };
  return w(keys[e.kind] ?? "receipt.label.unknown");
}

/** The receipt's Outcome fact. */
export function receiptOutcome(e, w) {
  switch (e.kind) {
    case "done": case "approved": return e.amount && e.amountText ? w("receipt.outcome.moved", { amount: e.amountText }) : w("receipt.outcome.done");
    case "refused": return e.answer === "refused" ? w("receipt.outcome.refused_by", { who: answerer(e, w) }) : w("receipt.outcome.card_refused");
    case "held": return w("receipt.outcome.waiting");
    default: return e.detail;
  }
}

/** The receipt's decision, in its facts line: who answered a held call, else what its Card did. */
export function decisionWords(e, w) {
  if (e.answer) return w(e.answer === "refused" ? "receipt.decision.held_refused_by" : "receipt.decision.held_approved_once_by", { who: answerer(e, w) });
  if (e.kind === "refused") return w("receipt.decision.refused_by_card");
  if (e.kind === "held") return w("receipt.decision.held_by_card");
  return w(e.ownerApproved ? "receipt.decision.held_approved_by_you" : "receipt.decision.allowed_by_card");
}

const firstCapital = (s, lang) => (s ? s[0].toLocaleUpperCase(lang) + s.slice(1) : s);

/** The receipt's Decided by fact, in KIFF's mode: the browser signs no answer of its own. */
export function receiptDecidedBy(e, w, lang) {
  if (e.answer) {
    let how = e.answeredByYou ? w("receipt.decided_by.you") : firstCapital(answerer(e, w), lang);
    if (e.answerSigned) how = w("receipt.decided_by.signed_on", { who: how, device: e.answerDevice ?? w("receipt.decided_by.your_device") });
    return how;
  }
  if (e.kind === "approved" || e.ownerApproved) return w("receipt.decided_by.you_approving_once");
  if (e.kind === "revoked") return w("receipt.decided_by.you_revoking");
  if (e.kind === "started") return w("receipt.decided_by.you_issuing");
  return w("receipt.decided_by.kiff");
}

/** The receipt's On fact: the argument's name and the whole value, once the line is named. */
export const receiptOn = (e) => (e.onValue === undefined ? undefined : `${(e.onArg ?? "").replaceAll("_", " ")} ${e.onValue}`);

/** Whether `value` is what KIFF's hash names: "sha256:" and the lowercase hex SHA-256 of its UTF-8 bytes, exactly. */
export async function isOn(value, hash, sha256) {
  const digest = await sha256(new TextEncoder().encode(value));
  return hash === "sha256:" + [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The person's listed tafs with a line KIFF hashed and not yet named, each once, in order: their calls name it. */
export function tafsToName(entries, listed) {
  const out = [];
  for (const e of entries) if (e.onHash && e.onValue === undefined && listed.has(e.taf.id) && !out.includes(e.taf.id)) out.push(e.taf.id);
  return out;
}

/** The lines with what each acted on, from the tafs' calls by KIFF's key: only a value whose hash is KIFF's. */
export async function naming(groups, refs, sha256) {
  const named = async (e) => {
    const value = e.entityId === undefined ? undefined : refs.get(e.entityId);
    return value !== undefined && e.onHash && (await isOn(value, e.onHash, sha256)) ? { ...e, onValue: value } : e;
  };
  return Promise.all(groups.map(async (g) => ({ ...g, entries: await Promise.all(g.entries.map(named)) })));
}

/** One of a taf's calls (`GET /v1/tafs/{id}/calls`): KIFF's key for it and the value it acted on; the answer reads whole or not at all. */
export function readCalls(a) {
  if (!a || !Array.isArray(a.calls)) return undefined;
  const out = a.calls.map((c) => (c && typeof c.invocation === "string" && typeof c.value === "string" ? [c.invocation, c.value] : undefined));
  return out.some((x) => !x) ? undefined : out;
}

/**
 * The calls KIFF holds for an answer, by proposal id, from `GET /v1/me/card-exceptions?status=held`, as the Mac's
 * `HeldCall.heldProposals`: a Card unit request isn't a held call. A list that doesn't read whole is none (undefined), so
 * every held line still waits: never "no longer waiting" from a call this browser couldn't read.
 */
export function heldProposals(answer) {
  if (!Array.isArray(answer?.exceptions)) return undefined;
  const out = new Set();
  for (const c of answer.exceptions) {
    if (!c || typeof c !== "object" || typeof c.id !== "string" || !c.id) return undefined;
    if (c.kind === "card_unit") continue;
    out.add(typeof c.proposal_id === "string" && c.proposal_id ? c.proposal_id : c.id);
  }
  return out;
}

/**
 * The money a day moved, as the Mac's `Record.spent`: a sum for each currency, in the order first met, of the calls Money
 * moved keeps, each at the larger number of decimals of its parts. A unit ISO 4217 gives no digits (a metal, the SDR, a
 * count of anything) isn't money and isn't summed: `digits` is tafs's own table (`vectors/currency-digits.json`), never
 * the browser's list. Sums are exact (BigInt); one past what a number writes exactly is left out, never drawn wrong.
 */
export function spent(entries, digits) {
  const sums = new Map();
  for (const e of entries) {
    if (!keeps("money_moved", e) || !e.amount?.unit || !Object.hasOwn(digits, e.amount.unit)) continue;
    const m = /^(-?)([0-9]{1,15})(?:\.([0-9]{1,6}))?$/.exec(e.amount.value);
    if (!m) continue;
    const scale = (m[3] ?? "").length;
    const minor = BigInt(m[1] + m[2] + (m[3] ?? ""));
    const sum = sums.get(e.amount.unit);
    if (!sum) { sums.set(e.amount.unit, { minor, scale }); continue; }
    const to = Math.max(sum.scale, scale);
    const at = (x) => x.minor * 10n ** BigInt(to - x.scale);
    sums.set(e.amount.unit, { minor: at(sum) + at({ minor, scale }), scale: to });
  }
  return [...sums].map(([unit, s]) => ({ unit, ...s }));
}

/** "€190.50 + $20 spent", as the Mac's `spentWords`; undefined when the day moved no money. */
export function spentWords(entries, digits, w) {
  const sums = spent(entries, digits)
    .filter((s) => s.minor <= BigInt(Number.MAX_SAFE_INTEGER) && s.minor >= -BigInt(Number.MAX_SAFE_INTEGER))
    .map((s) => written({ minor: Number(s.minor), scale: s.scale, unit: s.unit }, w.lang));
  return sums.length ? w("record.day_spent", { amount: sums.join(" + ") }) : undefined;
}
