// Coach's cards as the web reads them (docs/web.md, "Coach's cards"), as the Mac's `Thread.Card` and `ApprovalLines` do.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readCard, readCards, cardKind, currentStep, approvalAnswer, approvalState, signInState, replaced, approvalOutcome, setupShape, stepMark, waitingKey, readDraft, draftTitle, draftIDs, draftPath, readGrants, grantsPath, vendorWords } from "../src/coachcards.js";
import { cardsOf } from "../../chrome/src/coach.js";
import { escaped } from "../src/cloud.js";

const card = (component, extra = {}) => readCard({ at: "2026-12-19T10:00:00Z", session: "s1", key: "s1#" + (component.id ?? "x"), component, ...extra });
const w = (k, v = {}) => k + JSON.stringify(v);

test("the contract's thread: its cards in order, each read and drawn by its kind", () => {
  const items = JSON.parse(readFileSync(new URL("../../contracts/coach-conversation.json", import.meta.url), "utf8")).answer.items;
  const cards = readCards(cardsOf(items));
  assert.deepEqual(cards.map((c) => [c.key, cardKind(c)]), [["sess1#limits", "questions"], ["sess1#connect-stripe", "approval"], ["sess1#done", "handover"]]);
  assert.equal(cards[0].state, "wrote");
  assert.equal(cards[0].answered, undefined, "words written past a card are no answer chosen");
  assert.deepEqual(cards[0].questions, ["Most for one refund?"]);
  assert.equal(approvalState(cards[1]), "done");
  assert.equal(cards[2].tafAgent, "refunds-x");
  assert.deepEqual(cardsOf([{ type: "message" }, { type: "card", card: {} }, null, { type: "card" }]), [], "only cards with a component");
});

test("a card is read leniently: no id is no card, an answer that isn't text is none, blank words are none", () => {
  assert.equal(readCard({ component: { type: "notice" } }), null);
  assert.equal(readCard({ key: "k", component: { type: "notice" } }).id, "k");
  assert.equal(card({ id: "a", type: "confirm", title: "Go?" }, { answer: { state: 3 } }).state, undefined);
  assert.equal(card({ id: "a", type: "confirm", title: "Go?" }, { answer: { words: "Yes" } }).state, "answered", "a missing state is answered");
  assert.equal(card({ id: "a", type: "notice", title: " \u200b " }).title, undefined);
  const c = card({ id: "a", type: "confirm", options: [{ label: "Yes", value: "y" }, { label: "", value: "n" }, { label: "No", value: "" }] });
  assert.deepEqual(c.options, [{ label: "Yes", value: "y" }]);
});

test("each kind draws as the Mac draws it; a kind no app here knows says to open it elsewhere while it waits", () => {
  assert.equal(cardKind(card({ id: "p", type: "steps", steps: [{ label: "Connect" }] })), "plan");
  assert.equal(cardKind(card({ id: "p", type: "steps", steps: [] })), null);
  assert.equal(cardKind(card({ id: "r", type: "result", taf: { name: "Rae", improves: "taf-1" } })), "improvement");
  assert.equal(cardKind(card({ id: "r", type: "result", text: "Done" })), "choice");
  assert.equal(cardKind(card({ id: "d", type: "drive", text: "Open Mail" })), "drive");
  assert.equal(cardKind(card({ id: "k", type: "knob", taf_id: "t" })), "elsewhere");
  assert.equal(cardKind(card({ id: "n", type: "hologram" })), "other");
  assert.equal(cardKind(card({ id: "n", type: "hologram" }, { answer: { state: "answered" } })), null);
  assert.equal(cardKind(card({ id: "c", type: "confirm" })), null, "a choice with nothing to say draws nothing");
});

test("a plan is at its active step, else its first not done, else its last", () => {
  assert.equal(currentStep([{ label: "a", status: "done" }, { label: "b", status: "active" }, { label: "c", status: "pending" }]).label, "b");
  assert.equal(currentStep([{ label: "a", status: "done" }, { label: "b", status: "skipped" }, { label: "c", status: "pending" }]).label, "c");
  assert.equal(currentStep([{ label: "a", status: "done" }]).label, "a");
});

test("an approval reads approved only from tafs cloud's settled answer or its exact English: nothing by default", () => {
  const a = (answer) => card({ id: "ap", type: "approval", title: "Connect Stripe", waits: "owner" }, { answer });
  assert.equal(approvalState(a(undefined)), "needs_you");
  assert.equal(approvalState(a({ state: "answered", words: "Approuvé", answer: "approved" })), "done");
  assert.equal(approvalState(a({ state: "answered", words: "Approved" })), "done");
  assert.equal(approvalState(a({ state: "answered", words: "Approuvé" })), "failed", "words in another language alone never approve");
  assert.equal(approvalState(a({ state: "answered", words: "Declined", answer: "declined" })), "declined");
  assert.deepEqual(approvalAnswer(a({ state: "answered", words: "Coach asks for the rules first", answer: "rules first" })), { kind: "noted", note: "Coach asks for the rules first" });
  assert.deepEqual(approvalAnswer(a({ state: "answered", words: "Stripe refused the key", answer: "failed: refused" })), { kind: "failed", refused: "Stripe refused the key" });
  assert.equal(approvalAnswer(a({ state: "answered", words: "x", answer: "already approved: Stripe" })).kind, "already");
  assert.equal(approvalOutcome(w, a({ state: "answered", answer: "already approved" }), "done"), 'coach.already_approved{} · Connect Stripe');
  assert.equal(approvalOutcome(w, a({ state: "answered", answer: "declined" }), "declined"), 'coach.answer.declined_title{"title":"Connect Stripe"}');
  const untitled = card({ id: "ap", type: "approval", service: "Stripe" }, { answer: { state: "answered", answer: "approved", words: "Approved" } });
  assert.equal(approvalOutcome(w, untitled, "done"), 'coach.approved_signed{"vendor":"Stripe"}');
});

test("a sign-in is done only on tafs cloud's Signed in", () => {
  const s = (words) => card({ id: "si", type: "sign_in" }, words === undefined ? {} : { answer: { state: "answered", words } });
  assert.equal(signInState(s()), "needs_you");
  assert.equal(signInState(s("Signed in")), "done");
  assert.equal(signInState(s("Not now")), "declined");
  assert.equal(signInState(s("Stripe · it didn't go through: no key")), "failed");
});

test("an approval a newer one for the same connection follows is history; one with no grant never is", () => {
  const one = readCard({ at: "2026-12-19T10:00:00Z", key: "s#a", component: { id: "a", type: "approval", grant: "g1" } });
  const two = readCard({ at: "2026-12-19T10:05:00Z", key: "s#b", component: { id: "b", type: "approval", grant: "g1" } });
  const other = readCard({ at: "2026-12-19T10:06:00Z", key: "s#c", component: { id: "c", type: "approval", grant: "g2" } });
  const bare = readCard({ key: "s#d", component: { id: "d", type: "approval" } });
  const cards = [one, two, other, bare];
  assert.equal(replaced(one, cards), true);
  assert.equal(replaced(two, cards), false);
  assert.equal(replaced(bare, cards), false);
});

test("Taking shape: the plan's steps, its active step needs you while a card waits, else it's at work", () => {
  const plan = readCard({ key: "s#p", component: { id: "p", type: "steps", title: "Connect Stripe", steps: [{ label: "a", status: "done" }, { label: "b", status: "active" }, { label: "c" }, { label: "d", status: "skipped" }, { label: "e", status: "failed" }] } });
  const ask = readCard({ key: "s#q", component: { id: "q", type: "confirm", text: "Go?", options: [{ label: "Yes", value: "y" }], waits: "owner" } });
  const result = readCard({ key: "s#r", component: { id: "r", type: "result", taf: { name: "Refunds", agent: "x" } } });
  const s = setupShape([plan, ask, result], w);
  assert.equal(s.name, "Refunds");
  assert.equal(s.title, "Connect Stripe");
  assert.deepEqual(s.steps.map((x) => x.state), ["done", "needs_you", "to_do", "skipped", "failed"]);
  assert.equal(setupShape([plan], w).steps[1].state, "now", "with nothing waiting, the active step is at work");
  assert.deepEqual(["done", "needs_you", "now", "to_do", "failed", "skipped"].map(stepMark), ["done", "active", "active", "pending", "failed", "pending"]);
  assert.equal(setupShape([], w).empty, true);
});

test("Taking shape with no plan: what Coach asked, and where each stands; only the latest that waits needs you", () => {
  const c = (id, component, answer) => readCard({ key: "s#" + id, component: { id, ...component }, ...(answer ? { answer } : {}) });
  const cards = [
    c("a1", { type: "approval", service: "Stripe", waits: "owner" }, { state: "answered", words: "Approved", answer: "approved" }),
    c("c1", { type: "confirm", text: "Refund now?", waits: "owner" }, { state: "wrote", words: "later" }),
    c("s1", { type: "sign_in", service: "Shippo", waits: "owner" }),
    c("a2", { type: "approval", waits: "owner" }),
  ];
  assert.equal(waitingKey(cards), "s#a2");
  assert.deepEqual(setupShape(cards, w).steps, [
    { label: 'coach.shape.approve_named{"vendor":"Stripe"}', state: "done" },
    { label: "Refund now?", state: "skipped" },
    { label: 'coach.sign_in.at{"vendor":"Shippo"}', state: "to_do" },
    { label: 'coach.shape.approve_named{"vendor":"coach.shape.the_connection{}"}', state: "needs_you" },
  ]);
});

test("KIFF's draft: its Cards' own lines, a line that draws nothing left out, no direction character kept; signed once confirmed or claimed", () => {
  const d = readDraft({ id: "drf_1", status: "draft", label: "Refunds", cards: [{ lines: ["Refund up to €50 a call", " \u200b ", "\u202eAsk you past €200 a day"] }, { lines: ["Read orders"] }, null] });
  assert.deepEqual(d.lines, ["Refund up to €50 a call", "Ask you past €200 a day", "Read orders"]);
  assert.equal(d.holdsTools, true);
  assert.equal(d.signed, false);
  assert.equal(readDraft({ id: "x", status: "claimed" }).signed, true);
  assert.equal(readDraft({ id: "x", status: "confirmed" }).confirmed, true);
  assert.equal(readDraft({ id: "x", status: "draft", no_tools: true }).holdsTools, false);
  assert.equal(readDraft({ status: "draft" }), null);
  const en = (k, v = {}) => ({ "coach.card_of": `${v.owner}' Card`, "card.the_tafs_card": "The taf's Card" })[k] ?? k;
  assert.equal(draftTitle(en, d), "Refunds' Card");
  assert.equal(draftTitle(en, readDraft({ id: "x", status: "draft", label: "  " })), "The taf's Card");
  assert.equal(draftPath("drf/1"), "/v1/me/agent-drafts/" + escaped("drf/1"));
});

test("the drafts approvals name, each once; Taking shape's Card is the latest that holds tools, and an approval signed with one is titled by it", () => {
  const a = (id, draft, answer) => readCard({ key: "s#" + id, component: { id, type: "approval", title: "Connect Stripe", draft, waits: "owner" }, ...(answer ? { answer } : {}) });
  const cards = [a("a1", "drf_setup"), a("a2", "drf_1"), a("a3", "drf_1"), a("a4")];
  assert.deepEqual(draftIDs(cards), ["drf_setup", "drf_1"]);
  const drafts = { drf_setup: readDraft({ id: "drf_setup", status: "claimed", no_tools: true }), drf_1: readDraft({ id: "drf_1", status: "draft", label: "Refunds", cards: [{ lines: ["Refund up to €50"] }] }) };
  assert.deepEqual(setupShape(cards, w, drafts).card, { title: 'coach.card_of{"owner":"Refunds"}', lines: ["Refund up to €50"], confirmed: false });
  assert.equal(setupShape(cards, w, {}).card, undefined);
  const signed = readDraft({ id: "drf_1", status: "confirmed", label: "Refunds", cards: [] });
  const done = a("a5", "drf_1", { state: "answered", words: "Approved", answer: "approved" });
  assert.equal(approvalOutcome(w, done, "done", signed), 'coach.answer.approved_title{"title":"coach.card_of{\\"owner\\":\\"Refunds\\"}"}');
  assert.equal(approvalOutcome(w, done, "done", drafts.drf_1), 'coach.answer.approved_title{"title":"Connect Stripe"}', "a draft not signed yet doesn't title it");
});

test("planque's grants as Coach's cards read them: each on its own, its vendor and status words drawn safely, its tools by their KIFF names", () => {
  const gs = readGrants({ grants: [
    { id: "g1", status: "connected", vendor: "Stripe", status_words: "Connected", request: { server: "https://mcp.stripe.com", tools: [{ tool: "refunds.create", name: "stripe_refund" }, { tool: "charges.read" }, { tool: "\u200b" }] } },
    { id: "g2", status: "pending", signed_in: true, request: { server: "mcp.shippo.com", tools: [] } },
    { id: "g3", status: "listed", vendor: "Gmail", request: { server: "x" } },
    { id: "g4", status: "failed", vendor: "\u202eQonto", status_words: "Signed out by Qonto · sign in again", request: {} },
    { id: "g5", status: "disconnected", vendor: "Slack", status_words: "  ", request: {} },
    { id: "", status: "connected", vendor: "x" }, { id: "g6" }, null, { id: "g7", status: "connected", request: {} },
  ] });
  assert.deepEqual(gs.map((g) => g.id), ["g1", "g2", "g3", "g4", "g5"], "one it can't read is left out, never the list");
  assert.deepEqual(gs[0].actions, ["stripe_refund", "charges.read"]);
  assert.equal(gs[1].vendor, "mcp.shippo.com", "no vendor name: its server");
  assert.equal(gs[1].holdsSignIn, true);
  assert.equal(gs[2].holdsSignIn, true);
  assert.equal(gs[3].vendor, "Qonto", "no direction character drawn");
  assert.equal(gs[3].failed, true);
  assert.equal(gs[4].statusWords, undefined, "blank words are none");
  assert.deepEqual(readGrants(null), []);
  assert.equal(grantsPath("01ten/ant"), "/v1/accounts/" + escaped("01ten/ant") + "/grants");
  assert.deepEqual(["stripe-mcp", "mcp.stripe.com", "Stripe", "google-calendar_mcp"].map(vendorWords), ["Stripe", "Stripe", "Stripe", "Google calendar"]);
});

test("with planque's grants: a sign-in planque holds is done, a failed grant fails an approval but not a decline, and nothing is approved by planque alone", () => {
  const c = (id, component, answer) => readCard({ key: "s#" + id, component: { id, waits: "owner", ...component }, ...(answer ? { answer } : {}) });
  const grants = readGrants({ grants: [
    { id: "g1", status: "connected", vendor: "Stripe", request: { tools: [{ tool: "refund" }] } },
    { id: "g2", status: "listed", vendor: "Shippo", request: {} },
    { id: "g3", status: "failed", vendor: "Qonto", status_words: "Signed out by Qonto", request: {} },
    { id: "g4", status: "pending", vendor: "Slack", request: {} },
  ] });
  const signIn = c("s1", { type: "sign_in", grant: "g2" });
  assert.equal(signInState(signIn), "needs_you");
  assert.equal(signInState(signIn, grants), "done");
  assert.equal(signInState(c("s2", { type: "sign_in", grant: "g3" }), grants), "failed");
  const waiting = c("a1", { type: "approval", grant: "g1" });
  assert.equal(approvalState(waiting, grants), "needs_you", "a connected grant alone never approves the card");
  assert.equal(approvalState(c("a2", { type: "approval", grant: "g3" }, { state: "answered", words: "Approved", answer: "approved" }), grants), "failed");
  assert.equal(approvalState(c("a3", { type: "approval", grant: "g3" }, { state: "answered", words: "Declined", answer: "declined" }), grants), "declined");
  const done = c("a4", { type: "approval", grant: "g1", service: "stripe-mcp" }, { state: "answered", words: "Approved", answer: "approved" });
  assert.equal(approvalOutcome(w, done, "done", undefined, grants[0]), 'coach.answer.approved_connected{"vendor":"Stripe"}');
  assert.equal(approvalOutcome(w, done, "done"), 'coach.approved_signed{"vendor":"Stripe"}', "the vendor as people know it");
  const cards = [done, signIn, c("a5", { type: "approval", grant: "g4" }), c("a6", { type: "approval", grant: "g1" }), c("a7", { type: "approval", grant: "g3" })];
  const shape = setupShape(cards, w, {}, grants);
  assert.deepEqual(shape.tools, [
    { id: "g1", vendor: "Stripe", state: "connected", why: undefined, actions: ["refund"] },
    { id: "g2", vendor: "Shippo", state: "signed_in", why: undefined, actions: [] },
    { id: "g4", vendor: "Slack", state: "waiting", why: undefined, actions: [] },
    { id: "g3", vendor: "Qonto", state: "failed", why: "Signed out by Qonto", actions: [] },
  ], "each connection once, in the order the cards name them");
  assert.equal(shape.steps[1].label, 'coach.sign_in.at{"vendor":"Shippo"}', "the step named by planque's vendor");
  assert.equal(setupShape([], w, {}, grants).empty, true, "grants no card names aren't shown");
});
