// Writing to the taf while it works, from the side panel (docs/chrome.md, "Writing while the taf works"): which messages go
// to the run at work, and what tafs cloud's answer to one means. The phones' contract (docs/chat.md): `hold: true` on every
// write, each message sent once, never again on a refusal.

/**
 * The run a message from the panel's box is written to, or null when it goes as a new message: only while the chat says
 * its taf works and names the run, and only words, since a message with files always waits for a message of its own.
 * While the taf's question waits, a typed message is its answer (docs/chat.md, "A taf's question"), so it goes as a message.
 */
export function steerRun({ working, run, files, question = null }) {
  if (question || !working || typeof run !== "string" || !run) return null;
  return Array.isArray(files) && files.length ? null : run;
}

/**
 * A refused write as the worker hands it to the panel: its code (`"failed"` when tafs cloud sent none), its HTTP status, and
 * tafs cloud's words. The status is what tells an older tafs cloud's 409 from a failure (`afterSteer`).
 */
export function steerRefusal(e) {
  return { error: (e && e.code) || "failed", status: e && e.status, words: String((e && e.message) || "") };
}

/**
 * Whether a write settled the message (`afterSteer`'s answer): anything but `"send"`, which still sends it as a new message.
 */
export function settled(next) {
  return next !== "send";
}

/**
 * What the panel does with tafs cloud's answer to a write (`taf_steer`):
 * - `"done"`: taken (202, `sent` or `held`); the thread's next read shows it, read at the next step or held;
 * - `"full"`: what waits in the chat is full (409 `held_full`); tafs cloud's words show as they are, and the person's own go
 *   back in the box to send later. Nothing was held;
 * - `"send"`: an older tafs cloud's 409 with no code (the run took nothing); the message goes as a new message, as before;
 * - `"failed"`: anything else; the words go back in the box, with the panel's own line.
 */
export function afterSteer(r) {
  if (!r || !r.error) return "done";
  if (r.error === "held_full") return "full";
  if (r.status === 409 && r.error === "failed") return "send";
  return "failed";
}
