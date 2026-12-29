import { type AppConnection, type ConnectionTaf } from "./connect.js";
import { wayOf } from "./browse.js";
import type { Health } from "./sign-in-health.js";
import type { GrantView } from "./taf-setup.js";
import { type Lang, plural, wordsIn } from "./words/index.js";

/**
 * Connect apps as it's drawn (docs/api.md): an app's row and a site's row say how many tafs need their person, and each
 * page lists those first. tafs cloud counts and groups; the apps draw it and work out nothing from planque's states.
 */

/** How many tafs need their person to sign in, and the line that says so: the one by its name, several by their number. */
export interface Needs { n: number; words: string }

/** The line for these tafs, each counted once however many of its connections ended; none when nobody is needed. */
export function needsOf(tafs: ReadonlyArray<ConnectionTaf>, lang: Lang = "en"): Needs | undefined {
  const by = new Map(tafs.map((t) => [t.id, t.name]));
  if (!by.size) return undefined;
  return { n: by.size, words: wordsIn(lang).connect_needs_you(by.size, plural(lang, by.size), [...by.values()][0]!) };
}

/** An app's connections: those signed out whose taf this person manages come first, marked `needs_you`; the rest in the order they came; and the row's line. */
export function needingFirst<C extends Pick<AppConnection, "taf" | "health">>(connections: ReadonlyArray<C>, manages: (taf: ConnectionTaf) => boolean, lang: Lang = "en"): { connections: Array<C & { needs_you?: true }>; needs?: Needs } {
  const out = connections.filter((c) => c.health.status === "needs_reconnect" && manages(c.taf));
  const needs = needsOf(out.map((c) => c.taf), lang);
  return { connections: [...out.map((c) => ({ ...c, needs_you: true as const })), ...connections.filter((c) => !out.includes(c))], ...(needs ? { needs } : {}) };
}

/** A request for a connection that nobody finished: asked and not approved, approved and not signed in, or with no tools chosen yet. */
export interface Unfinished { grant: string; taf: ConnectionTaf; words?: string }
const UNFINISHED = new Set(["pending", "listed", "approved", "signed_in"]);

/** One app's unfinished requests, each with its taf and planque's own words for where it stands; a taf this person can't see isn't named. */
export function unfinishedOf(
  row: { routes: ReadonlyArray<{ entry: string }> },
  grants: ReadonlyArray<Pick<GrantView, "id" | "entry" | "status" | "status_words" | "request">>,
  tafOf: (agent: string) => ConnectionTaf | undefined,
): Unfinished[] {
  const routes = new Set(row.routes.map((r) => r.entry));
  return grants.flatMap((g) => {
    if (!g.entry || !routes.has(g.entry) || !UNFINISHED.has(g.status) || typeof g.request?.agent !== "string") return [];
    const taf = tafOf(g.request.agent);
    return taf ? [{ grant: g.id, taf, ...(g.status_words ? { words: g.status_words } : {}) }] : [];
  }).sort(byTaf);
}

/**
 * A connection of the app whose agent is no taf of the account's, live, being set up or removed: a request Coach asked for a
 * taf that was never made, or what's left of an agent no taf keeps. Its person sees it, and can end it (Remove access), where
 * each app had drawn planque's own list beside tafs cloud's for it. `used_by` is planque's name for whoever asked for it.
 */
export interface OtherConnection { grant: string; used_by?: string; health: { status: string; words?: string }; since?: string }

/**
 * Who asked for a connection, as planque says it: a list of names (`["Office pens buyer"]`, `[]`), with one name at most
 * today, the taf whose request made it; a string from a planque that ever sends one. Its first name, trimmed to 80
 * characters, or "" for none. It was read as a string alone, so planque's list was dropped on every connection (29 Dec).
 */
export function usedBy(v: unknown): string {
  const first = Array.isArray(v) ? v.find((n) => typeof n === "string" && n.trim() !== "") : v;
  return typeof first === "string" ? first.replace(/\s+/g, " ").trim().slice(0, 80) : "";
}
const ENDED = new Set(["failed", "disconnected", "ending"]);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * One app's connections that no taf on the account names: not one of `known`'s agents, which are every taf's of the account,
 * those this person can't see included, and the removed tafs' (they stand in `removed_tafs`). A taf somebody else can see and
 * this person can't is never named here: its agent is known. Ended ones aren't listed: there's nothing left to remove.
 */
export function otherConnections(
  row: { routes: ReadonlyArray<{ entry: string }> },
  grants: ReadonlyArray<Pick<GrantView, "id" | "entry" | "status" | "status_words" | "since" | "request"> & { used_by?: unknown }>,
  known: (agent: string) => boolean,
): OtherConnection[] {
  const routes = new Set(row.routes.map((r) => r.entry));
  return grants.flatMap((g) => {
    const agent = g.request?.agent;
    if (!g.entry || !routes.has(g.entry) || ENDED.has(g.status) || typeof agent !== "string" || known(agent)) return [];
    const by = usedBy(g.used_by);
    return [{ grant: g.id, ...(by ? { used_by: by } : {}), health: { status: g.status, ...(g.status_words ? { words: g.status_words } : {}) },
      ...(typeof g.since === "string" && DAY.test(g.since) ? { since: g.since } : {}) }];
  }).sort((a, b) => (a.used_by ?? "\uffff").localeCompare(b.used_by ?? "\uffff") || (a.since ?? "").localeCompare(b.since ?? "") || a.grant.localeCompare(b.grant));
}

export interface SiteTaf extends ConnectionTaf { grant: string; health?: Health }
export interface CloudSite { site: string; tafs: SiteTaf[]; tafs_words: string; needs?: Needs }

const NEEDS = new Set<Health["state"]>(["stopped", "needs_you_soon"]);
const byTaf = (a: { taf: ConnectionTaf }, b: { taf: ConnectionTaf }) => a.taf.name.localeCompare(b.taf.name) || a.taf.id.localeCompare(b.taf.id);

/**
 * The cloud browser's sites, each once, with the tafs that open it. A taf keeps a sign-in of its own at a site, so its
 * health is said for each taf, and only where planque saw something: a site where nobody signed in says nothing. Sites and
 * tafs that need this person come first, then by name: one that somebody else manages keeps its health and asks them nothing. A taf this person can't see isn't named, nor a site only it opens.
 */
export function cloudSites(
  grants: ReadonlyArray<Pick<GrantView, "id" | "provider" | "status" | "request">>,
  health: ReadonlyMap<string, ReadonlyMap<string, Health | null>>,
  tafOf: (agent: string) => ConnectionTaf | undefined,
  manages: (taf: ConnectionTaf) => boolean,
  lang: Lang = "en",
): CloudSite[] {
  const sites = new Map<string, SiteTaf[]>();
  for (const g of grants) {
    const taf = wayOf(g) === "cloud" && g.status === "connected" ? tafOf(g.request.agent) : undefined;
    if (!taf) continue;
    for (const site of new Set(g.request.browser?.sites ?? [])) {
      if (typeof site !== "string" || !site) continue;
      const h = health.get(g.id)?.get(site);
      sites.set(site, [...(sites.get(site) ?? []), { ...taf, grant: g.id, ...(h && h.state !== "unknown" ? { health: h } : {}) }]);
    }
  }
  const needy = (t: SiteTaf) => t.health !== undefined && NEEDS.has(t.health.state) && manages(t);
  const first = (a: boolean, b: boolean) => Number(b) - Number(a);
  return [...sites].map(([site, all]) => {
    const tafs = all.sort((a, b) => first(needy(a), needy(b)) || byTaf({ taf: a }, { taf: b }));
    const needs = needsOf(tafs.filter(needy), lang);
    const names = [...new Map(tafs.map((t) => [t.id, t.name])).values()];
    return { site, tafs, tafs_words: new Intl.ListFormat(lang, { type: "conjunction" }).format(names), ...(needs ? { needs } : {}) };
  }).sort((a, b) => first(!!a.needs, !!b.needs) || a.site.localeCompare(b.site));
}
