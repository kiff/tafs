import type { GrantView } from "./taf-setup.js";
import { type Lang, wordsIn } from "./words/index.js";

/**
 * Browser batch 2 (docs/api.md, "How a taf uses websites"): the two ways a taf browses, named by what the owner gets,
 * never by technology. `cloud` is planque's hosted browser; `chrome` the owner's own paired Chrome (the grant's
 * `browser.driver: "extension"`). The way is the grant's, as the owner approved it: nothing else sets it.
 */
export type Way = "cloud" | "chrome";

/** A grant's way: undefined for a connection that isn't a browser's. */
export function wayOf(g: Pick<GrantView, "provider" | "request">): Way | undefined {
  if (g.provider !== "browser") return undefined;
  return g.request.browser?.driver === "extension" ? "chrome" : "cloud";
}

/** The way's title and line, in the person's language. */
export function wayWords(way: Way, lang: Lang = "en"): { title: string; line: string } {
  const w = wordsIn(lang);
  return way === "cloud" ? { title: w.browse_cloud_title, line: w.browse_cloud_line } : { title: w.browse_chrome_title, line: w.browse_chrome_line };
}

/** A browser grant's own fields for a connection row: its way and words, its paired Chrome's name, and its sites. */
export function wayFields(g: Pick<GrantView, "provider" | "request">, lang: Lang = "en"): {
  way?: Way; way_words?: { title: string; line: string }; chrome_name?: string; sites?: Array<{ site: string }>;
} {
  const way = wayOf(g);
  if (!way) return {};
  const name = g.request.browser?.chrome_name?.trim();
  const sites = (g.request.browser?.sites ?? []).filter((x) => typeof x === "string" && x);
  return { way, way_words: wayWords(way, lang), ...(way === "chrome" && name ? { chrome_name: name } : {}), ...(sites.length ? { sites: sites.map((site) => ({ site })) } : {}) };
}

export interface WayView {
  way: Way;
  /**
   * `cloud`: whether the hosted browser is offered on this account (planque lists it), with `words.reason` when it isn't;
   * absent when that wasn't read. `chrome`: always absent, the extension is every account's.
   */
  available?: boolean;
  /** `chrome`: whether a Chrome is paired with the account; the apps link to Account › Chrome when it isn't. Absent when the grants weren't read. */
  paired?: boolean;
  words: { title: string; line: string; facts: string[]; status?: string; reason?: string };
}

/**
 * Connect apps' two ways, at the account level, with or without a browser connection: each with its title, its line,
 * two facts and, when there's one to say, its state on this account. `chrome` says the Chrome it's paired with, from the
 * account's chrome connections; `cloud`'s saved sign-ins come with their health. `cloudOffered` is whether planque
 * offers its hosted browser to the account, undefined when unread.
 */
export function waysView(grants: ReadonlyArray<Pick<GrantView, "provider" | "request" | "status">> | undefined, lang: Lang = "en", cloudOffered?: boolean): WayView[] {
  const w = wordsIn(lang);
  const paired = (grants ?? []).find((g) => wayOf(g) === "chrome" && g.status === "connected" && g.request.browser?.chrome_name?.trim());
  return [
    { way: "cloud", ...(cloudOffered !== undefined ? { available: cloudOffered } : {}),
      words: { ...wayWords("cloud", lang), facts: [w.browse_cloud_fact_fresh, w.browse_cloud_fact_sign_in], ...(cloudOffered === false ? { reason: w.browse_cloud_not_offered } : {}) } },
    // Unread grants say nothing of a pairing: the apps would send the person to pair a Chrome that may already be.
    { way: "chrome", ...(grants ? { paired: paired !== undefined } : {}), words: { ...wayWords("chrome", lang), facts: [w.browse_chrome_fact_sign_ins, w.browse_chrome_fact_blocked],
      ...(paired ? { status: w.browse_chrome_paired(paired.request.browser!.chrome_name!.trim()) } : {}) } },
  ];
}

/**
 * A taf's browsing, for its setup: its first connected browser connection's sites and way, Coach's reason when it's
 * for that way, and the other way's button, an `ask_coach` with tafs cloud's words for Coach. Undefined for a taf that
 * doesn't browse.
 */
export function browsingOf(taf: { name: string; browse?: Browse }, grants: ReadonlyArray<Pick<GrantView, "provider" | "request" | "status" | "browser_refused">>, lang: Lang = "en"): {
  sites: string[]; way: Way; way_words: { title: string; line: string }; reason?: Reason; why?: string; chosen_by?: "coach";
  switch?: { words: { button: string }; ask: string }; refused?: { words: string; sites: string[] };
} | undefined {
  const g = grants.find((x) => wayOf(x) && x.status === "connected") ?? grants.find((x) => wayOf(x));
  if (!g) return undefined;
  const way = wayOf(g)!;
  const w = wordsIn(lang);
  const sites = (g.request.browser?.sites ?? []).filter((x) => typeof x === "string" && x);
  const site = sites.join(", ");
  // Coach's reason, only when it's for the way the grant has: a pick the owner changed since says nothing.
  const pick = taf.browse && taf.browse.way === way ? taf.browse : undefined;
  // A site that refused the hosted browser stopped that route: moving it to the owner's Chrome would get past the site's
  // answer, so there's no switch, and the taf page says the site refused, in the switch's place. One rule, here.
  const refused = way === "cloud" ? refusedSites(g, sites) : [];
  // A taf that pays at checkouts runs in the hosted browser on purpose (reason pays): in the owner's Chrome it would buy
  // with their own card, outside its Card's purchase rule. So it's never offered the switch to their Chrome.
  const pays = way === "cloud" && taf.browse?.reason === "pays";
  return { sites, way, way_words: wayWords(way, lang),
    ...(pick ? { reason: pick.reason, why: reasonWords(pick, taf.name, lang), chosen_by: "coach" as const } : {}),
    ...(refused.length ? { refused: { words: w.browse_refused, sites: refused } }
      : pays ? {}
      : { switch: way === "cloud"
        ? { words: { button: w.browse_switch_to_chrome }, ask: w.browse_switch_ask_chrome(taf.name, site) }
        : { words: { button: w.browse_switch_to_cloud }, ask: w.browse_switch_ask_cloud(taf.name, site) } }) };
}

/**
 * The sites planque reports refused its hosted browser (GrantView.browser_refused), for the taf page to name: never
 * empty when there's a report. Any report means the route was refused, whatever its shape: a refused host the grant
 * lists by another name (www., a checkout host) or an entry with no readable site still stops the switch. The grant's
 * own sites it names come first, in its order; then any other host named; else, the grant's sites.
 */
function refusedSites(g: Pick<GrantView, "browser_refused">, sites: readonly string[]): string[] {
  const report = Array.isArray(g.browser_refused) ? g.browser_refused : g.browser_refused === undefined || g.browser_refused === null ? [] : [g.browser_refused];
  if (!report.length) return [];
  const named = [...new Set(report.flatMap((r) => (r && typeof r === "object" && typeof (r as { site?: unknown }).site === "string"
    ? [((r as { site: string }).site).trim().toLowerCase()].filter(Boolean) : [])))];
  const own = sites.filter((s) => named.includes(s.toLowerCase()));
  const others = named.filter((n) => !sites.some((s) => s.toLowerCase() === n));
  const out = [...own, ...others];
  return out.length ? out : [...sites];
}

/**
 * Why Coach picked a way, as a code from a closed list, never Coach's sentence (docs/api.md, "Coach's pick, and why"):
 * each reason goes with one way. `schedule` names the time of the taf's first scheduled run (`time`, "HH:MM"). `pays`
 * is a taf that pays at checkouts, asking the owner first each time: in their Chrome they'd pay themselves.
 */
export const REASON_WAY = { schedule: "cloud", door: "cloud", pays: "cloud", signed_in: "chrome", occasional: "chrome" } as const satisfies Record<string, Way>;
export type Reason = keyof typeof REASON_WAY;
export interface Browse { way: Way; reason: Reason; time?: string }

/**
 * A result's `browse`, checked: the way, a reason that goes with it, and the time for `schedule`. Throws, in words for
 * Coach, when one doesn't fit; undefined when there's none.
 */
export function browseOf(v: unknown): Browse | undefined {
  if (v === undefined || v === null) return undefined;
  const b = (typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const way = b.way;
  if (way !== "cloud" && way !== "chrome") throw new Error(`browse: way is "cloud" (the hosted browser) or "chrome" (the owner's Chrome)`);
  const reason = b.reason;
  if (typeof reason !== "string" || !(reason in REASON_WAY)) throw new Error(`browse: reason is one of ${Object.keys(REASON_WAY).join(", ")}, never your own words`);
  if (REASON_WAY[reason as Reason] !== way) throw new Error(`browse: the reason ${reason} goes with ${REASON_WAY[reason as Reason]}, not ${way}`);
  if (reason !== "schedule") return { way, reason: reason as Reason };
  const time = typeof b.time === "string" ? b.time.trim() : "";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error(`browse: a schedule reason names time, its first scheduled run as "HH:MM" in the account's zone`);
  return { way, reason: "schedule", time };
}

/** A reason's line for the taf's setup, in tafs cloud's words. */
export function reasonWords(b: Browse, taf: string, lang: Lang = "en"): string {
  const w = wordsIn(lang);
  switch (b.reason) {
    case "schedule": return w.browse_reason_schedule(taf, b.time ?? "");
    case "door": return w.browse_reason_door(taf);
    case "pays": return w.browse_reason_pays_within_card(taf);
    case "signed_in": return w.browse_reason_signed_in(taf);
    case "occasional": return w.browse_reason_occasional(taf);
  }
}
