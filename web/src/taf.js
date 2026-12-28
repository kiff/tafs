// A taf's page as the Mac draws it (tafs-macos docs/taf.md, TafView and TafCardTab): its head, and its Cards as tafs
// cloud sends them with the list (`card.cards`). The limits and what was used are KIFF's numbers, the words tafs cloud's
// or the shared words; the page only takes one number from the other and writes the result.

import { amountOf, written } from "./overview.js";
import { visible } from "./record.js";

const str = (v) => (typeof v === "string" && v.trim() ? v : undefined);
const isInt = (v) => Number.isInteger(v);

/** The tabs of a taf's page, in the iPad's order, each with its shared title (`taf.section.*`). */
export const TABS = ["chat", "activity", "card", "setup"];

/**
 * The state chip for a taf (the Mac's `TafState.chip`): its word's key and tone, or undefined for none. A taf at work
 * that needs the person draws no chip: its attention line says it.
 */
export function stateChip(state, attention) {
  switch (state) {
    case "working": return attention ? undefined : { key: "taf.state.working", tone: "ok" };
    case "waiting": return { key: "taf.state.waiting", tone: "amber" };
    case "idle": return { key: "taf.state.ready", tone: "soft" };
    case "paused": return { key: "taf.state.paused", tone: "soft" };
    case "stopped": case "revoked": return { key: "taf.state.stopped", tone: "no" };
    case "halted": return { key: "taf.state.halted", tone: "no" };
    default: return undefined;
  }
}

/**
 * What the page's head shows at its right (the Mac's `TafState.head`): `working` says only that the taf is on, so
 * "Working" is drawn only while tafs cloud's `work.status` says a run is open; between runs, tafs cloud's `work.line`
 * ("Next run Thu 19:00"), else Ready. A list without `work.status` draws the state as before.
 */
export function tafHead(taf) {
  if (taf.state === "working" && taf.workStatus && taf.workStatus !== "working") {
    if (taf.attention) return undefined;
    const line = str(taf.workLine)?.trim();
    return line ? { line } : { chip: { key: "taf.state.ready", tone: "soft" } };
  }
  const chip = stateChip(taf.state, taf.attention);
  return chip ? { chip } : undefined;
}

/** Whether a taf's Halt and Revoke show (the Mac's `TafView.halts`): for whoever manages it, on a taf that is live. */
export const halts = (manages, state) => Boolean(manages) && ["working", "waiting", "idle", "paused", "halted"].includes(state);

/** Who issued a taf's Cards, on the Card's face (the Mac's `TafCard.issuer`): "You" for whoever manages the taf, else the account's name. */
export const issuer = (manages, account, w) => (manages ? w("common.you") : str(account) ?? w("card.issued_by_account"));

// KIFF's windows in the app's own words (the Mac's `CardWindow`): a window the app knows reads in the shared words.
const WINDOWS = {
  calendar_day: ["card.window.a_day", "card.window.today"],
  week: ["card.window.a_week", "card.window.this_week"],
  month: ["card.window.a_month", "card.window.this_month"],
  rolling_24h: ["card.window.any_day", "card.window.last_day"],
  rolling_7d: ["card.window.any_week", "card.window.last_week"],
  rolling_1h: ["card.window.any_hour", "card.window.last_hour"],
  lifetime: ["card.window.in_total", "card.window.so_far"],
};
const windowWords = (raw, sent, w) => {
  const keys = WINDOWS[raw === "day" ? "calendar_day" : raw];
  return { each: keys ? w(keys[0]) : str(sent?.each) ?? "", now: keys ? w(keys[1]) : str(sent?.now) ?? "" };
};

/** Lines kept as sent, blank ones left out, each drawn visible: no direction mark, and no line break of its own. */
const kept = (lines) => (Array.isArray(lines) ? lines.filter((l) => typeof l === "string" && l.trim()).map(visible) : []);

/** One rule of a Card (the Mac's `TafCard.Rule`): what it lets the taf do, what happens outside it, and KIFF's limits. */
function readRule(r) {
  if (!r || typeof r !== "object" || typeof r.label !== "string") return undefined;
  return {
    label: r.label,
    outside: r.outside === "hold" ? "hold" : r.outside === "refuse" ? "refuse" : "unknown",
    countPerWindow: isInt(r.count_per_window) ? r.count_per_window : undefined,
    window: str(r.window),
    windowSent: r.window_words && typeof r.window_words === "object" ? r.window_words : undefined,
    perAction: amountOf(r.per_action),
    perWindow: amountOf(r.per_window),
    extraRoom: amountOf(r.extra_room),
    baseLimit: amountOf(r.base_limit),
  };
}

/** A Card's total for a window, and what was used of it; `used` is undefined when KIFF couldn't read it. */
function readTotal(t, read) {
  if (!t || typeof t !== "object") return undefined;
  const limit = read(t.limit);
  if (limit === undefined) return undefined;
  return {
    limit, used: read(t.used), window: str(t.window),
    windowSent: t.window_words && typeof t.window_words === "object" ? t.window_words : undefined,
    pendingText: str(t.pending_text)?.trim(), unitWords: str(t.unit_words)?.trim(),
  };
}

/** How KIFF counts one tool the Card covers (`counted`): its title and KIFF's lines; a tool with no title or no line is none. */
function readCounted(c) {
  if (!c || typeof c !== "object" || typeof c.tool !== "string" || typeof c.title !== "string" || !c.title.trim() || !Array.isArray(c.lines)) return undefined;
  if (c.lines.some((l) => typeof l !== "string")) return undefined;
  const lines = kept(c.lines);
  return lines.length ? { tool: c.tool, title: visible(c.title), lines } : undefined;
}

/**
 * One Card of a taf as tafs cloud sends it with the list (the Mac's `TafCard`), or undefined when it has no id or title.
 * KIFF's own lines (`kiffLines`) are one group for a Card (`lines`), or one per Card when a draft's several are shown as one
 * (`ids`, each with its `cards[].lines`): drawn only when every Card of it is worded, never some.
 */
export function readCard(c) {
  if (!c || typeof c !== "object" || typeof c.id !== "string" || typeof c.title !== "string") return undefined;
  const expires = str(c.expires) && !Number.isNaN(Date.parse(c.expires)) ? c.expires : undefined;
  let kiffLines = [];
  const ids = Array.isArray(c.ids) ? c.ids.filter((i) => typeof i === "string") : [];
  if (!ids.length) {
    const own = kept(c.lines);
    kiffLines = own.length ? [own] : [];
  } else {
    const byId = new Map();
    for (const g of Array.isArray(c.cards) ? c.cards : []) if (g && typeof g.id === "string" && !byId.has(g.id)) byId.set(g.id, kept(g.lines));
    const groups = ids.map((i) => byId.get(i) ?? []);
    kiffLines = groups.every((g) => g.length) ? groups : [];
  }
  return {
    id: c.id, title: c.title,
    active: typeof c.active === "boolean" ? c.active : true,
    live: c.live === true,
    expires,
    rules: (Array.isArray(c.rules) ? c.rules : []).map(readRule).filter(Boolean),
    eachItem: kept(c.each_item),
    kiffLines,
    total: readTotal(c.total, amountOf),
    calls: readTotal(c.calls, (v) => (isInt(v) ? v : undefined)),
    counted: (Array.isArray(c.counted) ? c.counted : []).map(readCounted).filter(Boolean),
  };
}

/** A taf's Cards as read; one that doesn't read is left out, never the others. */
export const readCards = (list) => (Array.isArray(list) ? list.map(readCard).filter(Boolean) : []);

/** What of a Card's totals' use is from calls the tool refused, in KIFF's words: only for a live and active Card. */
export const pending = (card) => (card.live && card.active ? [card.total?.pendingText, card.calls?.pendingText].filter(Boolean) : []);

/** Why a Card's money total has no currency, in KIFF's words; undefined when it has one. */
export const unitWords = (card) => card.total?.unitWords;

/**
 * A rule's limits in one line (the Mac's `TafCard.Rule.summary`), in the shared words: held above them ("up to €150 each;
 * more asks you first · €2,000 in total a day, then it asks you"), or refused above them ("≤ €150 each · €2,000 a day").
 * The Card's own total, with its extra room apart, never one sum.
 */
export function ruleSummary(rule, w) {
  const { each: window, now } = windowWords(rule.window, rule.windowSent, w);
  const money = (a) => written(a, w.lang);
  // The room apart only with the Card's own total beside it: `per_window` already holds the room, so with no
  // `base_limit` it is the one sum, said once.
  const own = rule.baseLimit && rule.extraRoom ? rule.baseLimit : rule.perWindow;
  const room = rule.baseLimit && rule.extraRoom ? w("card.extra_room", { extra: money(rule.extraRoom), window: now }) : undefined;
  const parts = [];
  if (rule.outside === "hold") {
    if (rule.perAction) parts.push(w("card.rule.up_to_each", { amount: money(rule.perAction) }));
    if (own) parts.push(w("card.rule.total_then_asks", { amount: money(own), window }));
    if (room) parts.push(room);
    if (rule.countPerWindow !== undefined) parts.push(rule.countPerWindow === 0 ? w("card.held.each_call_asks") : w.count("card.rule.calls_then_asks", rule.countPerWindow, { window }));
  } else {
    if (rule.perAction) parts.push(w("card.rule.at_most_each", { amount: money(rule.perAction) }));
    if (own) parts.push(`${money(own)} ${window}`);
    if (room) parts.push(room);
    if (rule.countPerWindow !== undefined) parts.push(w.count("card.calls_window", rule.countPerWindow, { window }));
  }
  return parts.join(" · ");
}

/** What happens outside a rule, in the shared words; nothing for a word this page doesn't know. */
export const outsideWords = (rule, w) => (rule.outside === "refuse" ? w("card.outside_refused") : rule.outside === "hold" ? w("card.outside_held") : undefined);

/** The first of a rule's facts on the Card's face: its limit for each call (the Mac's `eachFact`). */
export function eachFact(rule, w) {
  if (!rule.perAction) return undefined;
  const amount = written(rule.perAction, w.lang);
  return rule.outside === "hold" ? w("card.rule.up_to_each", { amount }) : w("card.rule.at_most_each", { amount });
}

/**
 * The Card's large figure (the Mac's `TafCard.figure`): what is left of its money when it has a total, else of its calls.
 * Undefined when KIFF couldn't say what was used: no figure, never a guess, and never calls in place of money.
 */
export function figure(card, w) {
  const t = card.total;
  if (t) {
    if (!t.used || t.limit.unit !== t.used.unit || t.limit.scale !== t.used.scale) return undefined;
    const left = { ...t.limit, minor: Math.max(0, t.limit.minor - t.used.minor) };
    return { big: written(left, w.lang), line: w("card.hero.left_of", { window: windowWords(t.window, t.windowSent, w).now, limit: written(t.limit, w.lang) }) };
  }
  const c = card.calls;
  if (c && c.used !== undefined) {
    const left = Math.max(0, c.limit - c.used);
    const n = new Intl.NumberFormat(w.lang);
    return { big: n.format(left), line: w.count("card.hero.calls_left_of", left, { window: windowWords(c.window, c.windowSent, w).now, limit: n.format(c.limit) }) };
  }
  return undefined;
}

/** The Card in front of the stack: the one chosen, else the first, the live one (the Mac's `CardStack.front`). */
export const frontCard = (cards, chosen) => cards.find((c) => c.id === chosen) ?? cards[0];

/** The stack's order, furthest back first: every other Card in reverse, then the front one (the Mac's `CardStack.ordered`). */
export function stacked(cards, chosen) {
  const shown = frontCard(cards, chosen);
  return [...cards.filter((c) => c !== shown).reverse(), ...(shown ? [shown] : [])];
}

/** How much darker a Card sits for its depth behind the front one, so Cards of one colour read apart (the Mac's `shade`). */
export const shade = (depth) => (depth <= 0 ? 0 : Math.min(0.12 + 0.08 * (depth - 1), 0.32));

/**
 * A taf's whole job from `GET /v1/tafs` (`{tafs: [{id, job}]}`), as the iPad's Setup reads `CloudTaf.job`; undefined when the
 * answer doesn't hold this taf or its job, so the tab says it couldn't load rather than show an empty job.
 */
export function jobOf(data, id) {
  const t = Array.isArray(data?.tafs) ? data.tafs.find((x) => x?.id === id) : undefined;
  return typeof t?.job === "string" && t.job.trim() ? t.job : undefined;
}

/**
 * What the Setup tab draws from `GET /v1/tafs/{id}/setup` (`TafsCloud.SetupView`), so far its notes' summary, in tafs cloud's
 * words: `{memory: {count, title, latest?}}`; undefined for an answer without it.
 */
export function readTafSetup(data) {
  const m = data?.memory;
  if (!m || typeof m.title !== "string" || !Number.isInteger(m.count)) return undefined;
  const steps = Array.isArray(data.workflow?.steps) ? data.workflow.steps.flatMap((s) => (typeof s?.label === "string"
    ? [{ number: Number.isInteger(s.number) ? s.number : undefined, label: s.label, words: typeof s.words === "string" ? s.words : "",
      running: s.running === true, ...(typeof s.app === "string" && s.app ? { app: s.app } : {}) }] : [])) : [];
  return {
    memory: { count: m.count, title: m.title, ...(typeof m.latest === "string" && m.latest ? { latest: m.latest } : {}) },
    connections: ringNodes(Array.isArray(data.connections) ? data.connections : []),
    ...(typeof data.connections_error === "string" && data.connections_error ? { connectionsError: data.connections_error } : {}),
    workflow: { title: typeof data.workflow?.title === "string" ? data.workflow.title : "", summary: typeof data.workflow?.summary === "string" ? data.workflow.summary : "", steps },
  };
}

/**
 * The ring's apps, as the iPad's `ConnectedToolsRing.nodes`: one per app name, in the order first seen, drawn as the sign-in
 * with actions, else one to sign in again, else the first; each its name, tafs cloud's action words, and whether it's running.
 */
export function ringNodes(connections) {
  const order = [], byName = new Map();
  for (const c of connections) {
    if (typeof c?.id !== "string" || typeof c.name !== "string") continue;
    if (!byName.has(c.name)) { order.push(c.name); byName.set(c.name, []); }
    byName.get(c.name).push(c);
  }
  return order.map((name) => {
    const all = byName.get(name);
    const main = all.find((c) => c.action_count > 0) ?? all.find((c) => c.reconnect) ?? all[0];
    return { id: main.id, name, actionWords: typeof main.action_words === "string" ? main.action_words : "", running: main.running === true };
  });
}

/** A note's name from its path, as the iPad's `Note.title`: "/customers/acme-co.md" reads "customers · acme co". */
export function noteTitle(path) {
  return String(path).split("/").filter(Boolean).map((p) => p.replace(/\.md/g, "").replace(/-/g, " ")).join(" · ");
}

/** Every note from `GET /v1/tafs/{id}/memory?all=true` (`{notes: [{id, path, content, updated_at}]}`), newest first as sent. */
export function readNotes(data) {
  if (!Array.isArray(data?.notes)) return undefined;
  return data.notes.flatMap((n) => (typeof n?.id === "string" && typeof n.content === "string" && typeof n.path === "string"
    && !Number.isNaN(Date.parse(n.updated_at)) ? [{ id: n.id, content: n.content, title: noteTitle(n.path), at: n.updated_at }] : []));
}

/** The taf's line in `GET /v1/tafs` for Starts when: its next run in tafs cloud's words, whether it works from its chat (`unscheduled`, the iPad's `worksFromChat`), paused. */
export function tafRowOf(data, id) {
  const t = Array.isArray(data?.tafs) ? data.tafs.find((x) => x?.id === id) : undefined;
  if (!t) return undefined;
  return { ...(typeof t.next_run_words === "string" && t.next_run_words ? { nextRunWords: t.next_run_words } : {}),
    ...(typeof t.time_zone === "string" && t.time_zone ? { timeZone: t.time_zone } : {}),
    ...(Array.isArray(t.results) ? { liveResults: t.results.flatMap((r) => (typeof r === "string" ? [r] : typeof r?.place === "string" ? [r.place] : [])) } : {}),
    worksFromChat: t.unscheduled === true, paused: t.paused === true || t.status === "paused" };
}

/**
 * What starts a taf, from `GET /v1/tafs/{id}/knob` as the iPad's `StartsWhenView` reads it: its schedules and its app events
 * (`wakes` by `kind`, each in tafs cloud's `words`, else its `label`), and what it does when it's still working at the next
 * start (`setting.busy`: `skip` or `latest`). Undefined without `wakes`.
 */
export function readKnob(data) {
  if (!Array.isArray(data?.wakes)) return undefined;
  // Each stop with its label and its words: a schedule draws its words, else its label; an app event its label, its words under.
  const items = (kind) => data.wakes.filter((x) => x?.kind === kind).flatMap((x) => {
    const label = typeof x.label === "string" ? x.label.trim() : "", said = typeof x.words === "string" ? x.words.trim() : "";
    return typeof x.id === "string" && (label || said) ? [{ id: x.id, label: label || said, words: said || label }] : [];
  });
  const busy = data.setting?.busy;
  // Where results go (`results`): each place with its label, its words and whether it's on.
  const results = (Array.isArray(data.results) ? data.results : []).flatMap((x) => (typeof x?.id === "string" && typeof x.label === "string"
    ? [{ id: x.id, place: typeof x.place === "string" ? x.place : "", label: x.label, words: typeof x.words === "string" ? x.words : "", on: x.on === true }] : []));
  // Follow-ups it set itself: each in its words, with when it's due (`expires`).
  const followUps = data.wakes.filter((x) => x?.kind === "follow_up").flatMap((x) => {
    const words = typeof x.words === "string" && x.words.trim() ? x.words : typeof x.label === "string" ? x.label : "";
    return typeof x.id === "string" && words ? [{ id: x.id, words, ...(typeof x.expires === "string" && !Number.isNaN(Date.parse(x.expires)) ? { at: x.expires } : {}) }] : [];
  });
  return { schedules: items("schedule"), events: items("app_event"), followUps, results, ...(busy === "skip" || busy === "latest" ? { busy } : {}),
    // A version waiting to go live (`pending`): its places aren't the live taf's.
    ...(data.pending ? { pending: true } : {}) };
}

/** tafs' own places, in the iPad's order (`ResultsGoToView.builtInOrder`). */
export const BUILT_IN_PLACES = Object.freeze(["door_reply", "app", "owner_email"]);

/**
 * tafs' own places on, as the live taf has them (the iPad's `liveBuiltIns`): its `results` from `GET /v1/tafs`; without them,
 * the knob's own places that are on. In the built-in order.
 */
export function liveBuiltIns(row, knob) {
  // Without the live taf's, the knob's own only when no version waits to go live: else none shows as on.
  const on = new Set(row?.liveResults ?? (knob?.pending ? [] : (knob?.results ?? []).filter((r) => r.on).map((r) => r.place)));
  return BUILT_IN_PLACES.filter((p) => on.has(p));
}

/**
 * Under attention, as the iPad's `Taf.underAttention`: a working or ready taf that needs looking at, its work line drawn in
 * place of its state. Its next run isn't drawn then (`showsNextRun`).
 */
export const underAttention = (taf) => Boolean(taf?.attention) && Boolean(str(taf.workLine)?.trim()) && ["working", "idle"].includes(taf.state);
