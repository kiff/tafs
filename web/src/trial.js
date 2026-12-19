// A taf's open trial (docs/web.md, "A taf's page"; tafs-macos `Sources/Core/taf/Trials.swift`, the iPad's `TrialScreen`):
// the person chats with version n under a Card of its own, while the live version keeps its schedule, Card and budget.
// Starting one, Install and Go back are signed, so the web starts none and answers none: it shows the trial's bar, tafs
// cloud's guide and the trial's own chat, and says where it's answered.

const filled = (v) => (typeof v === "string" && v.trim() ? v : undefined);
const time = (v) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : undefined);

/**
 * tafs cloud's `GET /v1/tafs/{id}/trial`: the open trial, `null` for none, or undefined when the answer doesn't read. A
 * trial needs its id, version, draft (empty for one with no Card of its own), start and last use; its guide is tafs
 * cloud's words, each left out when it isn't.
 */
export function readTrial(answer) {
  if (!answer || typeof answer !== "object" || !("trial" in answer)) return undefined;
  const t = answer.trial;
  if (t === null) return null;
  if (!t || typeof t !== "object" || !filled(t.id) || !Number.isInteger(t.n) || t.n < 1 || typeof t.draft !== "string"
    || !time(t.started) || !time(t.used)) return undefined;
  const words = Array.isArray(t.words) ? t.words.filter(filled) : [];
  return {
    id: t.id, n: t.n, draft: t.draft, session: filled(t.session), started: t.started, used: t.used,
    changed: filled(t.changed), tryWith: filled(t.try), ends: time(t.ends),
    // One with no Card of its own says what it is in tafs cloud's words, never the app's lines about a Card.
    cardless: t.cardless === true || t.draft === "", words,
  };
}

/**
 * Before the trial's first message, what it is (the iPad's `TrialScreen.guide`): what the version changes, then for a
 * trial with no Card tafs cloud's own lines, else the task to try it with (or to give it one), that the live taf keeps
 * working, when the trial ends unused, and what Install and Go back do. `{text, soft}` each.
 */
export function guideLines(trial, name, w, day) {
  const lines = [];
  if (trial.changed) lines.push({ text: w("version.guide.whats_new", { changed: trial.changed }) });
  if (trial.cardless) {
    trial.words.forEach((text, i) => lines.push({ text, soft: i > 0 }));
    return lines;
  }
  lines.push({ text: trial.tryWith ? w("version.guide.try_with", { try_with: trial.tryWith }) : w("version.guide.give_task", { name }) });
  lines.push({ text: [w("version.guide.keeps_working", { name }), trial.ends ? w("version.guide.trial_ends", { date: day(trial.ends) }) : undefined,
    w("version.guide.install_or_back")].filter(Boolean).join(" "), soft: true });
  return lines;
}
