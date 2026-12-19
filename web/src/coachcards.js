// Coach's cards in its chat (docs/web.md, "Coach's cards"), read as the Mac reads them (tafs-macos `Thread.Card`,
// `ApprovalLines`): each card tafs cloud placed in the chat's one ordered list, its kind, and where an approval or a
// sign-in stands. A browser draws them and answers none of them: an approval and a sign-in are the phone's, and a
// choice or a question is answered by writing in the chat, which tafs cloud takes as the answer (docs/chat.md, "Cards
// that wait for an answer").

import { visible, visibleText } from "./record.js";
import { escaped } from "./cloud.js";
import { readQuestions } from "./questions.js";

/** Words that draw nothing: none, or only spaces and format characters. */
function said(value) {
  if (typeof value !== "string") return undefined;
  return value.replace(/[\s\p{Cf}]/gu, "") ? value : undefined;
}

/** Every kind the Mac knows (`Thread.Card.known`); any other is a card a newer tafs draws. */
export const KNOWN_KINDS = new Set(["steps", "notice", "confirm", "questions", "approval", "sign_in", "result", "knob",
  "drive", "door", "app_event", "ask_coach", "ask_owner", "phone_line"]);

/** The kinds drawn as what they ask (`Thread.Card.drawnAsChoice`). */
const AS_CHOICE = new Set(["confirm", "ask_owner", "result"]);

/** Kinds the Mac draws with a page of their own (a door, a dial, an app event, a phone line): on the web, said to open elsewhere. */
const ELSEWHERE = new Set(["door", "knob", "app_event", "phone_line", "ask_coach"]);

/**
 * One card as tafs cloud sends it, `{at, session, key, component, answer?}`, read leniently as the Mac's `Thread.Card`:
 * null with no id; an answer whose `state`, `words` or `by` isn't text is no answer; a missing `state` is "answered".
 */
export function readCard(raw) {
  if (!raw || typeof raw !== "object" || !raw.component || typeof raw.component !== "object") return null;
  const c = raw.component;
  const id = said(c.id) ?? said(raw.key);
  if (!id) return null;
  let state, words, stored;
  const a = raw.answer;
  if (a && typeof a === "object" && [a.state, a.words, a.by].every((v) => v === undefined || v === null || typeof v === "string")) {
    state = a.state ?? "answered";
    words = a.words ?? "";
    stored = typeof a.answer === "string" ? a.answer : undefined;
  }
  const options = (Array.isArray(c.options) ? c.options : [])
    .filter((o) => o && said(o.label) && typeof o.value === "string" && o.value)
    .map((o) => ({ label: visible(o.label), value: o.value }));
  const plan = (Array.isArray(c.steps) ? c.steps : [])
    .filter((s) => s && typeof s.label === "string" && s.label)
    .map((s) => ({ label: visible(s.label), status: typeof s.status === "string" ? s.status : "pending" }));
  const taf = c.taf && typeof c.taf === "object" ? c.taf : null;
  const named = (v) => (typeof v === "string" && v ? v : undefined);
  const o = a && state !== undefined && a.outcome && typeof a.outcome === "object" ? a.outcome : null;
  return {
    key: said(raw.key) ?? id,
    id,
    type: said(c.type) ?? "",
    session: said(raw.session),
    at: typeof raw.at === "string" ? raw.at : undefined,
    // Drawn as text with no direction mark that could reorder what's beside it, as Card lines are.
    title: said(c.title) && visible(said(c.title)),
    text: said(c.text) && visibleText(said(c.text)),
    options,
    waits: said(c.waits),
    grant: said(c.grant),
    // The KIFF draft of Cards an approval names, read with the session and only read: confirming it is the phone's.
    draft: said(c.draft),
    state,
    // What the person chose, in tafs cloud's words: only for an answer they chose.
    answered: state === "answered" ? said(words) : undefined,
    stored,
    plan,
    line: said(c.line),
    tone: said(c.tone),
    service: said(c.service),
    note: said(c.note),
    yes: said(c.yes),
    tafName: named(taf?.name),
    tafAgent: named(taf?.agent),
    improves: named(taf?.improves),
    tafNote: said(taf?.note),
    // What a `questions` card asks, each in Coach's words.
    questions: (Array.isArray(c.questions) ? c.questions : []).map((q) => said(q?.text)).filter(Boolean),
    // The same questions with their ids and Coach's options, when every one of them reads: the card is then answered here
    // (`readQuestions`); otherwise by writing in the chat.
    asked: c.type === "questions" ? readQuestions(c.questions) : null,
    expires: said(c.expires),
    outcome: o ? {
      failed: typeof o.failed === "string" ? o.failed : undefined,
      version: Number.isInteger(o.version) ? o.version : undefined,
      planNeeded: typeof o.plan_needed?.words === "string" ? o.plan_needed.words : undefined,
    } : null,
  };
}

/** The chat's cards, read; one that doesn't read is left out. */
export function readCards(list) {
  return (Array.isArray(list) ? list : []).map(readCard).filter(Boolean);
}

/** Whether a card waits on the person (`waitsForPerson`): one tafs cloud marks so, or a taf's question, not answered yet. */
export function waitsForPerson(card) {
  return (card.waits === "owner" || card.type === "ask_owner") && card.state === undefined;
}

/**
 * How a card draws, in the Mac's order (`CoachView.card`): `plan`, `improvement`, `handover`, `sign_in`, `approval`,
 * `notice`, `questions`, `drive`, `choice`, `elsewhere` (a kind the Mac draws with a page the web doesn't have yet),
 * `other` (a kind no app here knows, unanswered), or null for nothing.
 */
export function cardKind(card) {
  const t = card.type;
  if (t === "steps") return card.plan.length ? "plan" : null;
  if (t === "result" && card.improves) return "improvement";
  if (t === "result" && card.tafName) return "handover";
  if (t === "sign_in") return "sign_in";
  if (t === "approval") return "approval";
  if (t === "notice") return "notice";
  if (t === "questions") return "questions";
  if (t === "drive") return "drive";
  if (AS_CHOICE.has(t)) return card.title || card.text || waitsForPerson(card) || card.answered ? "choice" : null;
  if (ELSEWHERE.has(t)) return card.state === undefined ? "elsewhere" : null;
  if (t && !KNOWN_KINDS.has(t) && card.state === undefined) return "other";
  return null;
}

/** The step a plan is at: the active one, else the first not done or skipped, else the last. */
export function currentStep(plan) {
  return plan.find((s) => s.status === "active") ?? plan.find((s) => s.status !== "done" && s.status !== "skipped") ?? plan.at(-1);
}

const DIDNT_GO_THROUGH = " · it didn't go through: ";

/**
 * An approval's answer, as the Mac's `ApprovalLines.answer`: from tafs cloud's settled `answer` when it sends one, else
 * its exact English words. Nothing reads as approved by default. `{kind: approved|already|declined|failed|noted, note?,
 * refused?}`, or null before the person answered.
 */
export function approvalAnswer(card) {
  if (card.type !== "approval" || card.state !== "answered") return null;
  const words = card.answered ?? "";
  let text;
  const s = card.stored;
  if (s !== undefined) {
    if (s === "approved" || s === "connected") text = "approved";
    else if (s === "declined") text = "declined";
    else if (s === "asked again" || s === "rules first") return { kind: "noted", note: words.trim() || undefined };
    else if (s === "already approved" || s.startsWith("already approved:")) text = "already approved";
    else if (s.startsWith("failed: ")) text = s;
    else text = "failed: " + words;
  } else if (words.includes(DIDNT_GO_THROUGH)) text = "failed";
  else text = { Approved: "approved", "Already approved": "already approved", Declined: "declined" }[words] ?? "failed";
  if (text === "approved") return { kind: "approved" };
  if (text === "already approved") return { kind: "already" };
  if (text === "declined") return { kind: "declined" };
  return { kind: "failed", refused: s?.startsWith("failed: ") && words.trim() ? words.trim() : undefined };
}

/** The grant a card names, from planque's list, if read. */
export function grantOf(card, grants = []) {
  return card.grant ? grants.find((g) => g.id === card.grant) : undefined;
}

/**
 * Where an approval stands (the Mac's `setupCardState`): `done`, `declined`, `failed`, `noted`, or `needs_you`. Finished
 * only by its answer: planque's state alone never approves it. A grant planque failed or disconnected since reads failed,
 * whatever the answer said, but a decline stays one.
 */
export function approvalState(card, grants = []) {
  const a = approvalAnswer(card);
  if (a?.kind === "declined") return "declined";
  if (grantOf(card, grants)?.failed) return "failed";
  if (!a) return "needs_you";
  return { approved: "done", already: "done", failed: "failed", noted: "noted" }[a.kind];
}

/**
 * A sign-in's state (`ApprovalLines.signInState`, `setupCardState`): from its answer, else done once planque holds the
 * sign-in or its grant connected, failed once planque failed it: `done`, `declined`, `failed`, or `needs_you`.
 */
export function signInState(card, grants = []) {
  if (card.state === "answered") {
    const words = card.answered ?? "";
    if (words.includes(DIDNT_GO_THROUGH)) return "failed";
    return words === "Signed in" ? "done" : "declined";
  }
  const grant = grantOf(card, grants);
  if (grant?.connected || grant?.listed) return "done";
  if (grant?.failed) return "failed";
  return "needs_you";
}

/**
 * Whether a newer approval in the chat asks about the same connection (`Thread.Page.replaced`): then this one is history.
 * Newer is a later `at`, or a later place when either has none. A card with no grant never is.
 */
export function replaced(card, cards) {
  if (!card.grant) return false;
  const mine = cards.findIndex((c) => c.key === card.key);
  if (mine < 0) return false;
  return cards.some((other, i) => {
    if (other.id === card.id || other.type !== "approval" || other.grant !== card.grant) return false;
    const a = Date.parse(other.at ?? ""), b = Date.parse(card.at ?? "");
    if (!Number.isNaN(a) && !Number.isNaN(b)) return a > b;
    return i > mine;
  });
}

/**
 * The line an answered approval folds to (the iPad's `outcome`): already approved with its title or vendor; else
 * approved or declined with its title; else by its vendor, said connected once planque's grant is.
 */
export function approvalOutcome(w, card, state, draft, grant) {
  const named = grant?.vendor ?? card.service;
  const vendor = named ? vendorWords(named) : w("coach.the_vendor");
  const title = card.title?.trim() || undefined;
  // The Card an approved card signed: KIFF took the signature, and it holds tools.
  const signed = state === "done" && draft?.signed && draft.holdsTools ? draftTitle(w, draft) : undefined;
  if (state === "done" && approvalAnswer(card)?.kind === "already") return `${w("coach.already_approved")} · ${signed ?? title ?? vendor}`;
  if (signed) return w("coach.answer.approved_title", { title: signed });
  if (title) return w(state === "declined" ? "coach.answer.declined_title" : "coach.answer.approved_title", { title });
  if (draft?.holdsTools) return w(state === "declined" ? "coach.answer.declined_title" : "coach.answer.approved_title", { title: draftTitle(w, draft) });
  if (state === "declined") return w("coach.answer.declined_title", { title: vendor });
  if (grant?.connected) return w("coach.answer.approved_connected", { vendor });
  return w("coach.approved_signed", { vendor });
}

/** The kinds of card that ask something of the person (`SetupShape.asks`). */
const ASKS = new Set(["confirm", "questions", "approval", "sign_in", "drive"]);

/**
 * The card that waits for the person, by key (`SetupShape.waiting`): the latest ask that still waits, an approval or a
 * sign-in only while it needs them.
 */
export function waitingKey(cards, grants = []) {
  return cards.findLast((c) => {
    if (!ASKS.has(c.type) || !waitsForPerson(c)) return false;
    if (c.type === "approval") return approvalState(c, grants) === "needs_you";
    if (c.type === "sign_in") return signInState(c, grants) === "needs_you";
    return true;
  })?.key;
}

/**
 * What Coach's conversation has made so far, for the "Taking shape" panel beside it (the Mac's `SetupShape`), from its
 * cards, planque's grants and KIFF's drafts: the taf's name, the plan's title, its steps, each `{label, state:
 * done|needs_you|now|to_do|failed|skipped}` (with no plan shown, what Coach asked of the person and where each stands),
 * the connections its cards name with their tools, and the Card KIFF drafted.
 */
export function setupShape(cards, w, drafts = {}, grants = []) {
  const waiting = waitingKey(cards, grants);
  const name = cards.findLast((c) => c.type === "result" && c.tafName)?.tafName;
  const plan = cards.findLast((c) => c.type === "steps");
  let steps;
  if (plan) {
    let waited = false;
    steps = plan.plan.map((s) => {
      if (s.status === "done") return { label: s.label, state: "done" };
      if (s.status === "failed") return { label: s.label, state: "failed" };
      if (s.status === "skipped") return { label: s.label, state: "skipped" };
      if (s.status === "active") {
        const needsYou = waiting !== undefined && !waited;
        waited ||= needsYou;
        return { label: s.label, state: needsYou ? "needs_you" : "now" };
      }
      return { label: s.label, state: "to_do" };
    });
  } else {
    steps = cards.filter((c) => ASKS.has(c.type)).map((c) => {
      const vendor = grantOf(c, grants)?.vendor ?? c.service;
      const label = c.type === "approval" ? w("coach.shape.approve_named", { vendor: vendor ?? w("coach.shape.the_connection") })
        : c.type === "sign_in" ? (vendor ? w("coach.sign_in.at", { vendor }) : w("coach.sign_in.at_vendor"))
        : c.text ?? c.title ?? w("needs_you.answer");
      if (c.key === waiting) return { label, state: "needs_you" };
      if (c.type === "confirm") return { label, state: c.state === "answered" ? "done" : "skipped" };
      const state = c.type === "approval" ? approvalState(c, grants) : c.type === "sign_in" ? signInState(c, grants) : "needs_you";
      return { label, state: { done: "done", declined: "skipped", noted: "skipped", failed: "failed" }[state] ?? "to_do" };
    });
  }
  // The latest draft an approval names that KIFF has shown, holding tools: the taf's Card.
  const draft = cards.filter((c) => c.type === "approval" && c.draft).map((c) => drafts[c.draft]).filter((d) => d?.holdsTools).at(-1);
  const card = draft ? { title: draftTitle(w, draft), lines: draft.lines, confirmed: draft.confirmed } : undefined;
  // The connections the cards name, in the order they came, each once: its state, and its tools once connected.
  const seen = new Set();
  const tools = cards.flatMap((c) => {
    const grant = grantOf(c, grants);
    if (!grant || seen.has(grant.id)) return [];
    seen.add(grant.id);
    const state = grant.connected ? "connected" : grant.failed ? "failed" : grant.holdsSignIn ? "signed_in" : "waiting";
    return [{ id: grant.id, vendor: grant.vendor, state, why: state === "failed" ? grant.statusWords : undefined, actions: grant.connected ? grant.actions : [] }];
  });
  return { name, title: plan?.title, steps, tools, card, empty: !name && !steps.length && !tools.length && !card };
}

/** A shape step's mark (`SetupShape.Step.mark`). */
export function stepMark(state) {
  return { done: "done", failed: "failed", needs_you: "active", now: "active" }[state] ?? "pending";
}

/** The path of a KIFF draft of Cards (`GET /v1/me/agent-drafts/{id}`), its id one segment. */
export function draftPath(id) {
  return "/v1/me/agent-drafts/" + escaped(id);
}

/**
 * KIFF's draft as the Mac reads it (`AccountClient.Draft`), as far as Taking shape and an approval's line go: its status,
 * the name it was submitted with, whether it holds tools, and each Card's own lines (KIFF's, a line that draws nothing
 * left out). Null for an answer with no id or status.
 */
export function readDraft(data) {
  if (!data || typeof data !== "object" || typeof data.id !== "string" || typeof data.status !== "string") return null;
  const cards = Array.isArray(data.cards) ? data.cards.filter((c) => c && typeof c === "object") : [];
  return {
    id: data.id,
    status: data.status,
    label: typeof data.label === "string" ? data.label : undefined,
    holdsTools: data.no_tools !== true,
    confirmed: data.status === "confirmed",
    signed: data.status === "confirmed" || data.status === "claimed",
    // Through `visible`, as every app draws KIFF's lines: no direction character can make a cap read otherwise.
    lines: cards.flatMap((c) => (Array.isArray(c.lines) ? c.lines : []).filter((l) => said(l)).map(visible)),
  };
}

/** "Refunds' Card": the name the draft was submitted with, else "The taf's Card" (`Draft.cardTitle`). */
export function draftTitle(w, draft) {
  const name = draft.label?.trim();
  return name ? w("coach.card_of", { owner: name }) : w("card.the_tafs_card");
}

/** The drafts the chat's approvals name, each once, in the order they came. */
export function draftIDs(cards) {
  return [...new Set(cards.filter((c) => c.type === "approval" && c.draft).map((c) => c.draft))];
}

/** "Stripe" for `stripe-mcp`, `mcp.stripe.com` or `Stripe`: a vendor as people know it (`KIFFMapping.vendorWords`). */
export function vendorWords(vendor) {
  let v = vendor.toLowerCase();
  if (v.startsWith("mcp.")) v = v.slice(4);
  for (const suffix of ["-mcp", "_mcp", ".mcp"]) if (v.endsWith(suffix)) { v = v.slice(0, -suffix.length); break; }
  const dot = v.indexOf(".");
  if (dot >= 0) v = v.slice(0, dot);
  if (!v) return visible(vendor);
  return visible(v[0].toUpperCase() + v.slice(1).replaceAll("-", " "));
}

/** planque's list of the account's connections (`GET /v1/accounts/{tenant}/grants`), the tenant one segment. */
export function grantsPath(tenant) {
  return `/v1/accounts/${escaped(tenant)}/grants`;
}

/**
 * planque's grants as the Mac reads them (`PlanqueClient.Grant`), as far as Coach's cards and Taking shape go, each read
 * on its own: one this page can't read is left out, never the list with it. Its vendor as planque names it (else its
 * server), planque's words for its status (through `visible`, none when blank), and the tools the taf calls through it.
 */
export function readGrants(data) {
  const list = Array.isArray(data?.grants) ? data.grants : [];
  return list.flatMap((g) => {
    if (!g || typeof g !== "object" || typeof g.id !== "string" || !g.id || typeof g.status !== "string") return [];
    const request = g.request && typeof g.request === "object" ? g.request : {};
    const vendor = typeof g.vendor === "string" && g.vendor ? g.vendor : typeof request.server === "string" ? request.server : "";
    if (!said(vendor)) return [];
    const listed = g.status === "listed";
    const tools = Array.isArray(request.tools) ? request.tools.filter((t) => t && typeof t === "object") : [];
    return [{
      id: g.id,
      status: g.status,
      vendor: visible(vendor),
      statusWords: said(g.status_words) ? visible(g.status_words) : undefined,
      connected: g.status === "connected",
      listed,
      // planque holds a sign-in no taf uses yet: listed, or waiting for its tools' approval, signed in.
      holdsSignIn: listed || (g.status === "pending" && g.signed_in === true),
      failed: g.status === "failed" || g.status === "disconnected",
      // Each tool by its name in KIFF and at the relay (the Card's action), else the vendor's.
      actions: tools.map((t) => (typeof t.name === "string" && t.name ? t.name : t.tool)).filter((a) => said(a)).map(visible),
    }];
  });
}
