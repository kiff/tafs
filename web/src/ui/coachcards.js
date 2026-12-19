// Coach's cards in its chat (docs/web.md, "Coach's cards"; the Mac's `CoachView.card`, `ApprovalLines`, `DriveAsk` and
// `ImprovementCard`): the plan, a note, the hand-over, a new version, and what an approval, a sign-in, a drive, a choice or
// questions ask. Nothing here answers a card: an approval, a sign-in and a drive are the phone's, and a choice or a
// question is answered by writing in the chat.

import { h } from "./dom.js";
import { cardKind, currentStep, waitsForPerson, approvalState, approvalAnswer, approvalOutcome, signInState, replaced, setupShape, stepMark, grantOf } from "../coachcards.js";

/** A one-line outcome, as the Mac's `outcomeLine`: its mark's tone and the words. */
function outcome(tone, words, key) {
  return h("div", { class: `card-outcome ${tone}`, "data-card": key }, h("span", { class: "mark", "aria-hidden": "true" }), h("span", {}, words));
}

/** "Needs you · …", amber, with its dot, as the Mac's `waiting`. */
function waiting(words) {
  return h("p", { class: "held-needs" }, h("span", { class: "dot", "aria-hidden": "true" }), words);
}

function panel(tone, key, ...children) {
  return h("section", { class: `coach-card ${tone}`, "data-card": key }, ...children);
}

function eyebrow(tone, words) {
  return h("p", { class: `eyebrow ${tone}` }, words);
}

/**
 * One card, or null for none. `cards` is the chat's cards (for an approval a newer one replaced); `grants` planque's
 * list of the account's connections, as read; `planOpen` whether the plan shows every step; `openTaf(agent)` opens a
 * listed taf's page, or is null for one not listed.
 */
export function coachCardView({ w, card, cards, drafts = {}, grants = [], planOpen, onPlan, openTaf, tafName }) {
  const kind = cardKind(card);
  // Beside the chat while "Taking shape" shows (a wide Coach), the plan is the panel's: in the chat it shows only when narrow.
  if (kind === "plan") return planView(w, card, planOpen, onPlan);
  if (kind === "notice") {
    const tone = { error: "bad", warning: "amber", success: "good" }[card.tone] ?? "soft";
    return panel(`notice ${tone}`, card.key,
      card.title ? h("p", { class: "cc-title" }, card.title) : null,
      card.text ? h("p", { class: "cc-text" }, card.text) : null);
  }
  if (kind === "handover") return handOver(w, card, openTaf);
  if (kind === "improvement") return improvement(w, card, tafName?.(card.improves));
  if (kind === "sign_in") return signIn(w, card, grants);
  if (kind === "approval") return approval(w, card, cards, card.draft ? drafts[card.draft] : undefined, grantOf(card, grants));
  if (kind === "questions") {
    if (card.state === "answered") return outcome("good", w("coach.questions.your_answers") + (card.answered ?? ""), card.key);
    return asking(w, card);
  }
  if (kind === "drive") return drive(w, card);
  if (kind === "choice") {
    if (card.answered) return outcome("good", [card.title ?? card.text, card.answered].filter(Boolean).join(" · "), card.key);
    return asking(w, card);
  }
  if (kind === "elsewhere" || kind === "other") {
    return panel("soft", card.key, h("p", { class: "cc-text" }, w("coach.card_other_device")));
  }
  return null;
}

/** The plan: tafs cloud's line and the step in hand with its mark, opening to every step (the Mac's `plan`). */
function planView(w, card, open, onPlan) {
  const done = card.plan.filter((s) => s.status === "done").length;
  const head = card.line ?? w("coach.plan.progress", { done, total: card.plan.length });
  const current = currentStep(card.plan);
  const button = h("button", { class: "plan-head quiet", "aria-expanded": String(Boolean(open)), "aria-label": w(open ? "coach.plan.fold" : "coach.plan.show"), "data-card": card.key, onclick: () => onPlan(card.key) },
    !open && current ? h("span", { class: `step-mark ${current.status}`, "aria-hidden": "true" }) : null,
    h("span", { class: "plan-words" }, h("span", { class: "eyebrow" }, head), !open && current ? h("span", { class: "step-now" }, current.label) : null));
  const steps = open ? h("ol", { class: "plan-steps" }, card.plan.map((s) =>
    h("li", { class: `step ${s.status}` }, h("span", { class: `step-mark ${s.status}`, "aria-hidden": "true" }), h("span", {}, s.label)))) : null;
  return h("section", { class: "coach-card plan" }, button, steps);
}

/** A taf set up (the Mac's `handOver`): its name, tafs cloud's words, and See it once the taf is listed. */
function handOver(w, card, openTaf) {
  const name = card.tafName;
  const failed = card.outcome?.failed;
  const open = failed ? null : openTaf(card.tafAgent);
  return panel("good", card.key,
    eyebrow("good", w("coach.result.set_up", { taf: name })),
    card.text ? h("p", { class: "cc-text" }, card.text) : null,
    failed ? h("p", { class: "bad" }, w("coach.not_set_up", { name, why: failed })) : null,
    failed ? h("p", { class: "soft" }, w("coach.coach_knows")) : null,
    !failed && card.outcome?.planNeeded ? h("p", { class: "amber" }, card.outcome.planNeeded) : null,
    failed ? null : open
      ? h("button", { class: "approve", id: `see-taf-${card.key}`, onclick: open }, card.yes ?? w("coach.result.see_it", { taf: name }))
      : h("p", { class: "soft" }, w("coach.setting_up", { name })));
}

/** A taf's next version (the Mac's `ImprovementCard`): made, not made (tafs cloud's why), or being made. */
function improvement(w, card, listedName) {
  const o = card.outcome;
  const failed = o?.failed?.replace(/^[. ]+|[. ]+$/g, "");
  // The name the taf goes by, listed, else the result's own.
  const name = listedName ?? card.tafName ?? "";
  return panel("good", card.key,
    eyebrow("good", w("coach.result.new_version", { taf: card.tafName ?? "" })),
    card.text ? h("p", { class: "cc-text" }, card.text) : null,
    card.tafNote ? h("p", { class: "soft" }, card.tafNote) : null,
    failed ? h("p", { class: "bad" }, w("coach.not_improved", { owner: name, why: failed })) : null,
    failed ? h("p", { class: "soft" }, w("coach.coach_knows")) : null,
    !failed && o?.version !== undefined ? h("p", { class: "soft" }, w("coach.result.version_made", { version: o.version })) : null,
    !failed && o?.version === undefined ? h("p", { class: "soft" }, w("coach.result.preparing")) : null);
}

/**
 * A sign-in (the Mac's `signIn`): answered, one line; signed in or failed by planque's grant with no answer yet, its
 * line in the shared words; waiting, where to sign in, said to be done on another device.
 */
function signIn(w, card, grants) {
  const grant = grantOf(card, grants);
  const vendor = grant?.vendor ?? card.service;
  if (card.answered !== undefined || !waitsForPerson(card)) {
    if (!card.answered) return null;
    const state = signInState(card, grants);
    return outcome(state === "done" ? "good" : state === "failed" ? "bad" : "dim", [card.answered, vendor].filter(Boolean).join(" · "), card.key);
  }
  const state = signInState(card, grants);
  if (state === "done") return outcome("good", [w("coach.answer.signed_in"), vendor].filter(Boolean).join(" · "), card.key);
  if (state === "failed") return outcome("bad", [vendor, grant.statusWords ?? w("coach.shape.not_connected")].filter(Boolean).join(" · "), card.key);
  return panel("amber", card.key,
    eyebrow("amber", w("coach.sign_in.eyebrow")),
    h("p", { class: "cc-big" }, vendor ? w("coach.sign_in.at", { vendor }) : w("coach.sign_in.at_vendor")),
    card.note ?? card.text ? h("p", { class: "soft" }, card.note ?? card.text) : null,
    h("p", { class: "soft small" }, w("approval.device_can_not_approve_approve")));
}

/**
 * An approval (the Mac's `approval`): tafs cloud's note alone; one a newer request replaced, a line of history; answered,
 * the line it folds to; waiting or failed, the card, approved on another device. With planque's grant read: a connection
 * already connected or signed in says so in place of what it asks, and one planque failed says why in planque's words.
 */
function approval(w, card, cards, draft, grant) {
  const state = approvalState(card, grant ? [grant] : []);
  if (state === "noted") {
    const note = approvalAnswer(card)?.note;
    return note ? outcome("dim", note, card.key) : null;
  }
  if (replaced(card, cards)) {
    const a = approvalAnswer(card)?.kind;
    return outcome("dim", w(a === "approved" ? "coach.answer.approved_more_below" : a === "declined" ? "coach.answer.declined_again_below" : "coach.setup_changed_request_see_below"), card.key);
  }
  if (state === "done" || state === "declined") return outcome(state === "done" ? "good" : "dim", approvalOutcome(w, card, state, draft, grant), card.key);
  if (state !== "failed" && !waitsForPerson(card)) return null;
  const failed = state === "failed";
  const refused = failed ? approvalAnswer(card)?.refused ?? (grant?.failed ? grant.statusWords : undefined) : undefined;
  // Connected first, or signed in and reading what the vendor offers: the request's words aren't shown again as if it waited.
  const held = !failed && grant ? (grant.connected ? w("coach.connected_keys_kept_sealed", { vendor: grant.vendor })
    : grant.listed ? w("coach.signed_reading_what_offers", { vendor: grant.vendor }) : undefined) : undefined;
  return panel(failed ? "bad" : "amber", card.key,
    eyebrow(failed ? "bad" : "amber", w(failed ? "coach.answer.failed_short" : "coach.needs_you_approve")),
    card.title ? h("p", { class: "cc-big" }, card.title) : null,
    held ? h("p", { class: "cc-held good" }, h("span", { class: "mark", "aria-hidden": "true" }), held) : null,
    card.text && !held ? h("p", { class: "cc-text" }, card.text) : null,
    refused ? h("p", { class: "bad" }, refused) : null,
    failed ? null : h("p", { class: "soft small" }, w("approval.device_can_not_approve_approve")));
}

/** Coach asking to drive the phone (the Mac's `DriveAsk`): approved on the phone only. */
function drive(w, card) {
  const task = card.text ?? card.title ?? w("drive.drive_app");
  const answer = card.stored;
  if (answer === "declined") return outcome("dim", w("drive.declined_line"), card.key);
  if (answer !== undefined || card.state === "answered") return outcome("good", w("drive.coach_drove_app", { task }), card.key);
  return panel("amber", card.key,
    eyebrow("amber", w("drive.needs_you_let_coach_drive")),
    h("p", { class: "cc-big" }, task),
    h("p", { class: "soft small" }, w("approval.security_key.on_phone")));
}

/** What a choice or questions ask, as Coach wrote it, and "Needs you · a question" while it waits: answered by writing. */
function asking(w, card) {
  const parts = [
    card.title ? h("p", { class: "cc-title" }, card.title) : null,
    card.text ? h("p", { class: "cc-text" }, card.text) : null,
    ...(card.questions ?? []).map((q) => h("p", { class: "cc-text" }, q)),
    waitsForPerson(card) ? waiting(w("coach.needs_you_question")) : null,
  ].filter(Boolean);
  return parts.length ? h("section", { class: "coach-card asking", "data-card": card.key }, ...parts) : null;
}

/** A step's mark, read out in the shared words (the Mac's `StepMark`). */
const MARK_WORDS = { done: "coach.plan.step_done", failed: "coach.plan.step_failed", active: "coach.plan.step_active", pending: "coach.plan.step_pending" };

/**
 * "Taking shape", beside Coach's conversation on a wide Coach (the Mac's `SetupShapePanel`): the taf's name or the plan's
 * title, the plan with where each step stands, the connections it uses with their tools, and the Card KIFF drafted;
 * before anything, what will show here. Only what the page already read.
 */
export function setupShapeView(w, cards, drafts, grants = []) {
  const shape = setupShape(cards, w, drafts, grants);
  const done = shape.steps.filter((s) => s.state === "done").length;
  const heading = shape.name ?? shape.title;
  return h("aside", { class: "shape-panel", "aria-label": w("coach.shape.taking_shape") },
    h("p", { class: "eyebrow" }, w("coach.shape.taking_shape")),
    heading ? h("h2", { class: "shape-name" }, heading) : null,
    shape.empty ? h("p", { class: "soft" }, w("billing.conversation_goes_plan_tools_being")) : null,
    shape.steps.length ? h("section", { class: "shape-plan" },
      h("p", { class: "eyebrow" }, w("coach.plan.progress", { done, total: shape.steps.length })),
      h("ol", { class: "plan-steps" }, shape.steps.map((s) => {
        const mark = stepMark(s.state);
        return h("li", { class: `step ${s.state}` },
          h("span", { class: `step-mark ${mark}`, role: "img", "aria-label": w(s.state === "skipped" ? "coach.plan.step_skipped" : MARK_WORDS[mark]) }),
          h("span", { class: "step-words" }, h("span", { class: "step-label" }, s.label),
            s.state === "needs_you" ? h("span", { class: "step-needs" }, w("needs_you.title")) : null));
      }))) : null,
    shape.tools.length ? shapeTools(w, shape.tools) : null,
    shape.card ? shapeCard(w, shape.card) : null);
}

/** Each connection's status, in the shared words and its tone (the Mac's `SetupShapePanel.status`). */
const TOOL_STATUS = {
  connected: ["connect.status.connected", "good"],
  signed_in: ["coach.answer.signed_in", "amber"],
  waiting: ["chat.waiting_for_you", "amber"],
  failed: ["coach.shape.not_connected", "bad"],
};

/** The connections the conversation uses: the vendor, where it stands, its tools once connected, planque's words when it failed. */
function shapeTools(w, tools) {
  return h("section", { class: "shape-tools" },
    h("p", { class: "eyebrow" }, w("coach.tools_eyebrow")),
    h("ul", { class: "shape-tool-list" }, tools.map((t) => {
      const [key, tone] = TOOL_STATUS[t.state];
      return h("li", { class: "shape-tool", "data-grant": t.id },
        h("p", { class: "shape-tool-head" }, h("span", { class: "shape-tool-vendor" }, t.vendor), h("span", { class: `shape-tool-status ${tone}` }, w(key))),
        t.actions.length ? h("p", { class: "shape-tool-actions" }, t.actions.join(", ")) : null,
        t.why ? h("p", { class: "soft small" }, t.why) : null);
    })),
    h("p", { class: "soft small" }, w("connect.sign_ins_kept_sealed_no")));
}

/** The Card KIFF drafted, in KIFF's lines: dashed until the owner confirms it (the Mac's `ShapeCard`). */
function shapeCard(w, card) {
  return h("section", { class: "shape-card" },
    h("p", { class: "eyebrow" }, w(card.confirmed ? "card.card_confirmed_kiff" : "card.card_draft_kiff")),
    h("div", { class: `shape-card-face${card.confirmed ? " confirmed" : ""}` },
      h("p", { class: "shape-card-title" }, card.title),
      ...(card.lines.length ? card.lines.map((l) => h("p", { class: "shape-card-line" }, l)) : [h("p", { class: "shape-card-line" }, w("card.no_actions_short"))])),
    card.confirmed ? null : h("p", { class: "soft small" }, w("coach.shape.draft_until_approved")));
}
