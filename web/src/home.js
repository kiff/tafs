// Home's Overview (docs/web.md, "Home"; tafs-macos docs/overview.md): `GET /v1/home` on tafs cloud, which counts and words
// everything. The web reads it as the macOS 12 app's `Home` does, and draws it.

import { readSettingUp } from "./sidebar.js";
import { readLabels, labelIDs } from "./overview.js";
import { readHealth } from "./activity.js";

/** A taf as drawn, or undefined for one that doesn't read (no id or name). */
function tafOf(t) {
  if (!t || typeof t !== "object" || typeof t.id !== "string" || typeof t.name !== "string") return undefined;
  const str = (v) => (typeof v === "string" && v ? v : undefined);
  return {
    id: t.id,
    name: t.name,
    agent: str(t.kiff_agent),
    color: Number.isInteger(t.color) ? t.color : 0,
    state: str(t.state) ?? "",
    // tafs cloud's own status ("paused" for one whose schedule is off), which its page's Runs reads, never Home's state.
    status: str(t.status),
    unscheduled: t.unscheduled === true,
    nextRunWords: str(t.next_run_words),
    nextRun: str(t.next_run),
    lastRun: str(t.last_run),
    lastChange: str(t.last_change),
    // Whether it belongs in the sidebar now, as tafs cloud decides for every app; undefined from a tafs cloud that sends none.
    relevantNow: typeof t.relevant_now === "boolean" ? t.relevant_now : undefined,
    jobSummary: str(t.job_summary),
    waiting: Number.isInteger(t.waiting) ? t.waiting : 0,
    workLine: str(t.work?.line),
    workStatus: str(t.work?.status),
    // tafs cloud's words for the zone its times are in, and for a schedule kept in another zone, as sent.
    timeZoneWords: str(t.time_zone_words),
    scheduleTimeZoneWords: str(t.schedule_time_zone_words),
    attention: t.work?.attention === true,
    healthLevel: str(t.health?.level),
    healthLine: Array.isArray(t.health?.lines) ? str(t.health.lines[0]) : undefined,
    // Every line of its health, each read on its own, for its page's Activity.
    health: readHealth(t.health),
    finishWords: str(t.finish?.words),
    // Its Cards as tafs cloud sends them with the list (`card.cards`); the Overview's Card column says the first.
    cards: Array.isArray(t.card?.cards) ? t.card.cards.filter((c) => c && typeof c === "object") : [],
    labels: labelIDs(t.labels),
  };
}

/**
 * Home as drawn: `{tafs, headline, needsYou, settingUp, labels, labelsAll}`, or `{unreadable: true}` when the list of tafs doesn't read
 * (never "No tafs yet").
 */
export function readHome(answer) {
  if (!answer || !Array.isArray(answer.tafs)) return { unreadable: true };
  const tafs = answer.tafs.map(tafOf);
  if (tafs.some((t) => !t)) return { unreadable: true };
  const headline = typeof answer.headline?.words === "string" ? answer.headline.words : undefined;
  const n = answer.needs_you;
  const needsYou = n && Number.isInteger(n.count) && typeof n.words === "string" ? { count: n.count, words: n.words } : undefined;
  const labelsAll = typeof answer.labels_words?.all === "string" && answer.labels_words.all.trim() ? answer.labels_words.all.trim() : undefined;
  return { tafs: order(tafs), headline, needsYou, settingUp: readSettingUp(answer.setting_up), labels: readLabels(answer.labels), labelsAll };
}

/**
 * The order to list tafs in, as the apps' `ListOrder`: a taf waiting on the person first, then the one at work most recently
 * (by `last_run`, as the macOS 12 app goes by it), then tafs cloud's own order.
 */
export function order(tafs) {
  return tafs
    .map((t, i) => ({ t, i }))
    .sort((a, b) => {
      const wa = a.t.waiting > 0 || a.t.state === "waiting", wb = b.t.waiting > 0 || b.t.state === "waiting";
      if (wa !== wb) return wa ? -1 : 1;
      const ra = a.t.lastRun ? Date.parse(a.t.lastRun) : -Infinity, rb = b.t.lastRun ? Date.parse(b.t.lastRun) : -Infinity;
      if (ra !== rb) return rb - ra;
      return a.i - b.i;
    })
    .map((x) => x.t);
}

/** **Now**, by the taf's state, as the macOS 12 app's `Home.Taf.now` and the iPad's `KIFFMapping.taf`. */
export function nowLine(taf, w, time) {
  if (taf.finishWords) return taf.finishWords;
  switch (taf.state) {
    case "waiting": return w("taf.now.waiting_on_you");
    case "paused": return w("taf.state.paused");
    case "halted": return w("taf.now.halted");
    case "working":
      if (taf.unscheduled) return taf.workLine ?? w("taf.now.works_from_chat");
      return taf.nextRunWords ?? (taf.nextRun ? w("taf.now.next_run", { time: time(taf.nextRun) }) : w("taf.now.running"));
    case "idle": return w("taf.now.acting_under_kiff");
    default: return w("taf.now.card_not_active");
  }
}

/** **What went wrong**, in tafs cloud's work line: when it flags it, or when an idle taf's health needs attention (`healthNow`). */
export function healthNow(taf) {
  if (taf.attention && taf.workLine) return taf.workLine;
  if (taf.state === "idle" && taf.healthLevel && taf.healthLevel !== "healthy") return taf.workLine ?? taf.healthLine;
  return undefined;
}
