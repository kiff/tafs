// A halt of one taf or, with none, of every taf (docs/web.md, "Halt"; tafs-macos `Sources/Core/taf/Halt.swift`, from the
// iPad's `TafsCloud.Halt` and `HaltScreen`). Halting is one click with no key: it only takes authority away. It reads
// Halted only once kiff/agents, KIFF and planque all hold it, Halting… until then. Resuming gives authority back, so it is
// signed, and the web never signs it: a halted taf says where to resume instead.

import { escaped, refusalWords } from "./cloud.js";

const filled = (s) => (typeof s === "string" && s.trim() ? s : undefined);

/** tafs cloud's path for a taf's halt, or the account's with none. */
export const haltPath = (taf) => (taf ? `/v1/tafs/${escaped(taf)}/halt` : "/v1/halt");

/** Halt all's ⓘ sheet in tafs cloud's words (the Mac's `SwitchSheet`): whole, a title and each section's heading and text, or none. */
export function readSheet(served) {
  if (!served || typeof served !== "object") return undefined;
  const title = filled(served.title);
  const sections = Array.isArray(served.sections) ? served.sections : [];
  if (!title || !sections.length) return undefined;
  const whole = sections.map((s) => ({ heading: filled(s?.heading), text: filled(s?.text) }));
  return whole.every((s) => s.heading && s.text) ? { title, sections: whole } : undefined;
}

/**
 * Where a halt stands, from tafs cloud's `{halt, sheet}` answer: its state, when, who holds it (kiff/agents: no run starts;
 * KIFF: it refuses the calls; planque: it sends nothing), whether it's held with the whole account, and Halt all's sheet.
 * Undefined when the state doesn't read, which is never Running.
 */
export function readHalt(answer) {
  const h = answer?.halt;
  if (!h || typeof h !== "object" || !["running", "halting", "halted"].includes(h.state)) return undefined;
  const held = (k) => h[k] === true;
  return {
    state: h.state,
    haltedAt: filled(h.halted_at) && !Number.isNaN(Date.parse(h.halted_at)) ? h.halted_at : undefined,
    runtime: held("runtime"), kiff: held("kiff"), planque: held("planque"), account: held("account"),
    // Served beside the halt (`GET /v1/halt`), in a language that has its words; none otherwise.
    sheet: readSheet(answer.sheet ?? h.sheet),
    // Resume's line on what runs first once it's resumed, in tafs cloud's words, only when something waits.
    heldLine: typeof answer.held_line === "string" && answer.held_line.trim() ? answer.held_line.trim() : undefined,
  };
}

/** The screen's headline key: Running, Halting…, or Halted. */
export const headlineKey = (state) => ({ running: "taf.now.running", halting: "taf.halt.halting", halted: "taf.state.halted" })[state];

/** What halting does, or where it stands, as the iPad's `HaltScreen.explanation`. */
export function explanation(halt, all, w, time) {
  if (halt.state === "running") return w("halt.halting_stops_no_run_starts", { who: all ? w("halt.your_tafs_lower") : w("record.on.it") });
  if (halt.state === "halting") return w("halt.explain.halting");
  return halt.haltedAt ? w("halt.explain.halted_since", { time: time(halt.haltedAt) }) : w("halt.explain.halted");
}

/** Whether the person manages the account's Cards: KIFF's `cards.manage`, or a session KIFF sent no capabilities for. */
export const managesCards = (capabilities) => (Array.isArray(capabilities) ? capabilities.includes("cards.manage") : true);

/**
 * The sidebar's Halt all, as the iPad's `showsAccountHalt` (the Mac's `AccountHalt.shown`): for someone who manages the
 * account's Cards (`managesCards`), while a taf runs at tafs
 * cloud, and whenever the account is halted or halting, tafs or not, since that row is where it stands.
 */
export function haltAllShown({ capabilities, tafs, state }) {
  return managesCards(capabilities) && ((tafs ?? []).length > 0 || (state !== undefined && state !== "running"));
}

/** Why a halt wasn't taken, in the shared words: tafs cloud's own, else its status, else that it didn't reach it. */
export function notTakenWhy(r, w) {
  if (r.status === 0) return w("error.offline");
  if (r.status >= 200 && r.status < 300) return w("error.ours");
  return refusalWords(r.status, r.data, w);
}

/** While it is halting: read again every 2 seconds, at most 60 times (the Mac's `HaltModel.follow`). */
export const FOLLOW = Object.freeze({ every: 2000, times: 60 });
