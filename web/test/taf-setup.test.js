import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ringNodes, jobOf, readTafSetup, readNotes, noteTitle, readKnob, tafRowOf, liveBuiltIns, underAttention } from "../src/taf.js";

const contract = (f) => JSON.parse(readFileSync(new URL(`../../contracts/${f}`, import.meta.url), "utf8")).answer;

test("a taf's whole job from tafs cloud's list, by its id; none for another taf, an empty job or no list", () => {
  const tafs = contract("tafs.json");
  assert.equal(jobOf(tafs, tafs.tafs[0].id), tafs.tafs[0].job);
  assert.equal(jobOf(tafs, "taf-nobody"), undefined);
  assert.equal(jobOf({ tafs: [{ id: "t", job: "  " }] }, "t"), undefined);
  assert.equal(jobOf({}, "t"), undefined);
  assert.equal(jobOf(null, "t"), undefined);
});

test("a Setup's notes as tafs cloud words them: its count, its title, its latest only when there is one", () => {
  assert.deepEqual(readTafSetup(contract("taf-setup.json")).memory, { count: 0, title: "0 notes" });
  assert.deepEqual(readTafSetup({ memory: { count: 2, title: "2 notes", latest: "Regulars get a same-morning reply." } }).memory,
    { count: 2, title: "2 notes", latest: "Regulars get a same-morning reply." });
  assert.equal(readTafSetup({ memory: { count: "2", title: "2 notes" } }), undefined);
  assert.equal(readTafSetup({}), undefined);
});

test("a note's name from its path, as the iPad's", () => {
  assert.equal(noteTitle("/customers/acme-co.md"), "customers · acme co");
  assert.equal(noteTitle("/how-you-like-it.md"), "how you like it");
});

test("every note as tafs cloud sends them, in its order; one without its text, path or time is left out", () => {
  const notes = readNotes({ notes: [
    { id: "n-2", path: "/customers/regulars.md", content: "Regulars first.", updated_at: "2026-11-01T10:17:00.000Z" },
    { id: "n-x", path: "/x.md", updated_at: "2026-11-01T10:00:00.000Z" },
    { id: "n-1", path: "/how-you-like-it.md", content: "One line.", updated_at: "2026-11-01T09:17:00.000Z" },
  ] });
  assert.deepEqual(notes.map((n) => [n.id, n.title]), [["n-2", "customers · regulars"], ["n-1", "how you like it"]]);
  assert.deepEqual(readNotes({ notes: [] }), []);
  assert.equal(readNotes({}), undefined);
});

test("what starts a taf: its schedules and app events in tafs cloud's words (else their label), and what it does when busy", () => {
  const k = readKnob({ wakes: [
    { id: "s1", kind: "schedule", label: "Weekdays 09:00", words: "Every weekday at 09:00" },
    { id: "s2", kind: "schedule", label: "Fridays 17:00", words: " " },
    { id: "e1", kind: "app_event", label: "New ticket", words: "When a ticket comes in" },
    { id: "d1", kind: "door", label: "Its door" },
  ], setting: { busy: "latest" } });
  assert.deepEqual(k, { schedules: [{ id: "s1", label: "Weekdays 09:00", words: "Every weekday at 09:00" }, { id: "s2", label: "Fridays 17:00", words: "Fridays 17:00" }],
    events: [{ id: "e1", label: "New ticket", words: "When a ticket comes in" }], followUps: [], results: [], busy: "latest" });
  assert.deepEqual(readKnob({ wakes: [] }), { schedules: [], events: [], followUps: [], results: [] });
  assert.deepEqual(readKnob({ wakes: [{ id: "f1", kind: "follow_up", label: "Check again", words: "Check dispute #4825 again", expires: "2026-11-04T09:00:00.000Z" }] }).followUps,
    [{ id: "f1", words: "Check dispute #4825 again", at: "2026-11-04T09:00:00.000Z" }]);
  assert.equal(readKnob({}), undefined);
});

test("a taf's line for Starts when: its next run in tafs cloud's words, its zone, chat-only, paused", () => {
  const list = JSON.parse(readFileSync(new URL("../../contracts/tafs.json", import.meta.url), "utf8")).answer;
  const t = list.tafs[0];
  assert.deepEqual(tafRowOf(list, t.id), { nextRunWords: t.next_run_words, timeZone: t.time_zone, liveResults: t.results, worksFromChat: false, paused: false });
  assert.deepEqual(tafRowOf({ tafs: [{ id: "c", unscheduled: true, status: "paused" }] }, "c"), { worksFromChat: true, paused: true });
  assert.equal(tafRowOf(list, "taf-nobody"), undefined);
});

test("tafs' own places on: the live taf's results first, else the knob's own places that are on, in the iPad's order", () => {
  const knob = readKnob({ wakes: [], results: [
    { id: "r1", place: "owner_email", label: "Email me", on: true }, { id: "r2", place: "app", label: "Alert", on: false },
    { id: "r3", place: "notion", label: "A row in Notion", words: "Each one", on: true }] });
  assert.deepEqual(knob.results.map((r) => [r.place, r.on]), [["owner_email", true], ["app", false], ["notion", true]]);
  assert.deepEqual(liveBuiltIns({ liveResults: ["owner_email", "door_reply"] }, knob), ["door_reply", "owner_email"]);
  assert.deepEqual(liveBuiltIns(undefined, knob), ["owner_email"]);
  assert.deepEqual(liveBuiltIns({ liveResults: [] }, knob), []);
  // A version waiting to go live: its places never show as the live taf's.
  assert.deepEqual(liveBuiltIns(undefined, { ...knob, pending: true }), []);
});

test("under attention as the iPad's: a working or ready taf with attention and a work line; no next run is drawn then", () => {
  assert.equal(underAttention({ attention: true, workLine: "Oldest case waiting 5 h", state: "working" }), true);
  assert.equal(underAttention({ attention: true, workLine: "Oldest case waiting 5 h", state: "idle" }), true);
  assert.equal(underAttention({ attention: true, workLine: "x", state: "waiting" }), false);
  assert.equal(underAttention({ attention: true, workLine: " ", state: "working" }), false);
  assert.equal(underAttention({ attention: false, workLine: "x", state: "working" }), false);
});

test("the ring's apps as the iPad's nodes: one per name in first-seen order, the sign-in with actions first, else one to sign in again", () => {
  const nodes = ringNodes([
    { id: "g1", name: "Gmail", action_count: 0, reconnect: false, action_words: "No actions", running: false },
    { id: "z1", name: "Zendesk", action_count: 0, reconnect: true, action_words: "Sign in again", running: false },
    { id: "g2", name: "Gmail", action_count: 2, reconnect: false, action_words: "2 actions", running: true },
    { id: "z2", name: "Zendesk", action_count: 0, reconnect: false, action_words: "No actions", running: false },
  ]);
  assert.deepEqual(nodes, [{ id: "g2", name: "Gmail", actionWords: "2 actions", running: true }, { id: "z1", name: "Zendesk", actionWords: "Sign in again", running: false }]);
  const connected = readTafSetup(contract("taf-setup-connected.json"));
  assert.deepEqual(connected.connections.map((c) => c.name), ["Gmail"]);
  assert.equal(readTafSetup({ memory: { count: 0, title: "0 notes" }, connections: [], connections_error: "Connect this device" }).connectionsError, "Connect this device");
});

test("a workflow's steps keep their number and which one is running", () => {
  const v = readTafSetup({ memory: { count: 0, title: "0 notes" }, workflow: { title: "Workflow", summary: "s", steps: [
    { number: 1, label: "Read", words: "", running: false }, { number: 2, label: "Reply", words: "w", app: "Zendesk", running: true }] } });
  assert.deepEqual(v.workflow.steps, [{ number: 1, label: "Read", words: "", running: false }, { number: 2, label: "Reply", words: "w", running: true, app: "Zendesk" }]);
});
