// The sidebar, as the iPad's whole-app sidebar (ios HomeSplitView.swift) and the Mac's port of it (tafs-macos
// ShellView.swift): the screens under the app's name, Halt all, the calls held for the person, their tafs relevant now
// (their own, then those shared with them), the jobs, and at the foot + New, the plan's line, Coach and Account.
// Everything here is read from what tafs cloud and KIFF serve; nothing is worked out but which list a taf is in.

/** The items under the app's name, in the iPad's order; the name itself opens the Overview. */
export const SCREENS = Object.freeze([
  { id: "needsYou", key: "needs_you.title", icon: "bell" },
  { id: "record", key: "record.title", icon: "list" },
  { id: "calendar", key: "calendar.heading", icon: "calendar" },
  { id: "usage", key: "usage.title", icon: "chart" },
  { id: "connectApps", key: "connect.apps.title", icon: "connect" },
]);

const DAY = 24 * 60 * 60 * 1000;
const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/**
 * Whether a taf is listed in the sidebar now (the owner's layout), as the iPad's `relevantNow` and the Mac's
 * `Home.Taf.relevant`: tafs cloud's `relevant_now` whenever Home sends it; else it waits on the person (a held call, or
 * tafs cloud's waiting), or it ran or changed in the last 24 hours. The rest are on the Overview.
 */
export function relevant(taf, { held = false, now = Date.now() } = {}) {
  if (typeof taf.relevantNow === "boolean") return taf.relevantNow;
  if (held || taf.waiting > 0 || taf.state === "waiting") return true;
  return [taf.lastRun, taf.lastChange].some((t) => {
    const at = t ? Date.parse(t) : NaN;
    return Number.isFinite(at) && now - at < DAY;
  });
}

/**
 * KIFF's answer on what this person may do with each agent (`GET /v1/me/access`), as the iPad's `KIFFClient.Access`:
 * each flag a JSON boolean, or that agent's answer doesn't read. `{}` when the answer doesn't read at all.
 */
export function readAccess(answer) {
  const agents = answer && typeof answer.agents === "object" && answer.agents ? answer.agents : {};
  const out = {};
  for (const [agent, a] of Object.entries(agents)) {
    if (a && typeof a.use === "boolean" && typeof a.oversee === "boolean" && typeof a.manage === "boolean") out[agent] = { use: a.use, oversee: a.oversee, manage: a.manage };
  }
  return out;
}

/** Shared with this person to use, not theirs to manage: KIFF's answer says use without manage; no answer is not shared. */
export const sharedWithMe = (access) => (access ? !access.manage : false);

/** Home's `setting_up`, each read on its own (one that doesn't read is left out), as the Mac's `SettingUp.listed`. */
export function readSettingUp(list) {
  if (!Array.isArray(list)) return [];
  return list.flatMap((s) => {
    if (!s || typeof s.name !== "string" || !s.name || typeof s.kiff_agent !== "string") return [];
    const d = s.discard && typeof s.discard === "object" ? s.discard : undefined;
    const dw = d?.words ?? {};
    const discard = d && str(dw.button) ? { cards: Array.isArray(d.cards) ? d.cards.filter((c) => typeof c === "string") : [], words: { button: str(dw.button), title: str(dw.title) ?? "", text: str(dw.text) ?? "", yes: str(dw.yes) ?? "", no: str(dw.no) ?? "" } } : undefined;
    return [{ name: s.name, agent: s.kiff_agent, color: Number.isInteger(s.color) ? s.color : 0, finishWords: str(s.finish?.words), discard }];
  });
}

/**
 * The gallery's parts the sidebar draws (`GET /v1/recipes/gallery`, the Mac's `Gallery`): "Explore jobs", and, where
 * tafs cloud shows the strip, its title, its jobs in its order (each with its category's colour) and "See all jobs".
 * Undefined when it doesn't read.
 */
export function readGallery(answer) {
  if (!answer || !Array.isArray(answer.recipes)) return undefined;
  const words = answer.words ?? {};
  // Each job with what leads it, as the Mac's `Recipes.Recipe.lead`: the problem it ends (`headline`) as sent, else its title.
  const recipes = answer.recipes
    .filter((r) => r && typeof r.id === "string" && typeof r.title === "string")
    .map((r) => ({ ...r, lead: str(r.headline) ?? r.title }));
  const categories = Array.isArray(answer.categories) ? answer.categories.filter((c) => c && typeof c.id === "string") : [];
  const strip = answer.strip ?? {};
  const byID = new Map(recipes.map((r) => [r.id, r]));
  const stripRecipes = strip.shown === true && Array.isArray(strip.ids) ? strip.ids.map((id) => byID.get(id)).filter(Boolean) : [];
  // The category's colour for the dark ground the web draws on: only where both of its shades are `#RRGGBB`, as the Mac
  // reads it (`Recipes.Category.color`); the app never guesses one.
  const hex = (v) => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);
  const colorOf = (r) => {
    const c = categories.find((k) => k.id === r.category);
    return hex(c?.color?.light) && hex(c?.color?.dark) ? c.color.dark : undefined;
  };
  return {
    // Browsing is offered only with a job to browse; "See all jobs" only when there's more than the strip shows.
    explore: recipes.length ? str(words.explore) : undefined,
    seeAll: recipes.length > stripRecipes.length ? str(words.see_all) ?? str(words.all) : undefined,
    stripTitle: str(strip.title) ?? "",
    strip: stripRecipes.map((r) => ({ id: r.id, lead: r.lead, color: colorOf(r) })),
    recipes,
    categories,
    words,
    labels: answer.labels,
  };
}

/** The plan's one line for the sidebar's foot (`GET /v1/usage/balance`'s `home_line`), only when the plan needs the person. */
export function readPlanLine(answer) {
  const line = str(answer?.home_line);
  return line ? { line, tone: answer.plan_tone === "waiting" ? "waiting" : "ok" } : undefined;
}

/**
 * The sidebar's lists from Home, the held calls and KIFF's access: the person's own tafs relevant now (the open one stays
 * listed), the tafs being set up, and the tafs shared with them, each in the list's order.
 */
export function sidebarLists({ tafs = [], held = [], access = {}, open, now = Date.now() }) {
  const heldAgents = new Set(held.map((c) => c.agent).filter(Boolean));
  const listed = tafs.filter((t) => relevant(t, { held: heldAgents.has(t.agent), now }) || t.id === open);
  return {
    own: listed.filter((t) => !sharedWithMe(access[t.agent])),
    shared: listed.filter((t) => sharedWithMe(access[t.agent])),
  };
}

/** KIFF's outcome for a held call's breach in the shared words, as the Mac's `HeldCall.outcomeLine`: a held call always says why. */
export function outcomeLine(outcome, w) {
  if (outcome === "per_action_exceeded") return w("card.outcome.over_one_action");
  if (outcome === "limit_reached") return w("card.outcome.over_total");
  if (outcome === "resource_not_on_card") return w("card.outcome.not_a_resource");
  return w("card.outcome.outside");
}

/**
 * The held calls as the sidebar lists them, as the Mac's `HeldRow`: "Taf: what it asks" when the list has the taf (the row
 * then opens its page), else what it asks alone (the row opens Needs you).
 */
export function heldRows(holds = [], tafs = []) {
  return holds.map((hold) => {
    const listed = tafs.find((t) => t.agent && t.agent === hold.agent);
    return { id: hold.id, title: listed ? `${listed.name}: ${hold.title}` : hold.title, asks: hold.title, taf: listed, reason: hold.reason, outcome: hold.outcome, expiresAt: hold.expiresAt };
  });
}

/** A held row's second line: "{why} · answer by {time}", the reason alone, the time alone, or nothing (the Mac's `HeldRow.line`). */
export function heldLine(row, w, time) {
  const why = row.reason ?? outcomeLine(row.outcome, w);
  const by = row.expiresAt && Number.isFinite(Date.parse(row.expiresAt)) ? time(row.expiresAt) : undefined;
  if (why && by) return w("home.reason_answer_by", { why, time: by });
  return why ?? (by ? w("needs_you.answer_by", { time: by }) : undefined);
}

/** The line under Account: KIFF's email for the person, else their account (the Mac's `accountLine`). */
export const accountLine = (me) => str(me?.email) ?? str(me?.account);

/** The waits between the page's own tries after a list read fails, in seconds, as the Mac's `Unreachable.retryWaits`. */
export const RETRY_WAITS = Object.freeze([2, 10, 30, 60, 120]);

/** KIFF's status page, beside the line that says it can't be reached. */
export const STATUS_PAGE = "https://status.kiff.dev";
