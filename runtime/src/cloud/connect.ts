/**
 * Connect apps (docs/api.md, "Connect apps"): the apps list planque's catalog through tafs cloud and
 * start a connection for one taf. tafs cloud asks planque with the person's own KIFF session and
 * keeps nothing: the grant, its approval (KIFF's words, signed on the phone) and the sign-in after it
 * are planque's and the phone's, as for a connection Coach starts.
 */
import type { Fetch } from "./kiff.js";
import type { GrantView } from "./taf-setup.js";

/** One catalog entry as the apps show it. */
export interface CatalogApp {
  entry: string;
  /** planque's key for the app: a reviewed entry's vendor ("GitHub"), a managed app's slug ("gmail"). Not for people. */
  vendor: string;
  /** planque's title, as it gives it ("GitHub issues: reads, and drafts from notes"); kept for apps that draw it. */
  title: string;
  /** The app's name for people, what a row reads as: "GitHub", "Gmail". */
  name: string;
  /** What this entry of the app is, under its name ("Invoicing: reads, and invoice drafts from quotes"); absent when the title is the name. */
  subtitle?: string;
  icon?: string;
  how: "oauth" | "key";
  /** `needs_setup`: the app needs setting up by an operator before anyone can connect it; the apps say so and offer no Connect. */
  /**
   * `signed_in`: planque holds a sign-in that no taf's actions are in KIFF for yet (one Coach made, its actions still to
   * choose); the apps list it under the account's own, so it can always be disconnected.
   */
  state: "available" | "connected" | "needs_reconnect" | "signed_in" | "needs_setup";
  /** For `needs_setup`: the line the apps show in place of Connect. */
  words?: string;
  grant?: string;
  /**
   * The key goes with the owner's own login at the vendor, an email (planque's `login`, Zendesk's "{login}/token"):
   * the apps ask for it before Connect and send it as `login`. Only on a key entry.
   */
  login?: true;
  /**
   * When a check connected this app this way, how (`key` or `oauth`), and where it's recorded (planque's catalog, from
   * its reviewed list): only on the entry that is the way the app was proved; absent until a check has.
   */
  proved?: Proof;
}

/** A check that connected an app: when, how (`key` or `oauth`, in the entries' own words), and where it's recorded. */
export interface Proof {
  at: string;
  how: "key" | "oauth";
  link?: string;
}

/** What an app that needs setting up says in place of Connect. */
export const NEEDS_SETUP_WORDS = "Needs setting up first. Ask tafs to enable it.";

/**
 * Qonto is offered to no account: tafs offers no bank connection. It isn't listed to start,
 * isn't started, no recipe needs it, and Coach is told it isn't available. A Qonto connection an account already has
 * stays listed, so the owner can see and remove it. planque refuses it too: this is what tafs shows, not the only lock.
 */

/**
 * Whether a catalog entry or vendor is Qonto's: its vendor, or its entry's slug by its first segment, as planque's catalog
 * names them ("qonto-key@1", "qonto-key@2", "qonto-sandbox@1", "connector:x:qonto"). Another app whose name only starts
 * with the letters ("qontobank@1") isn't.
 */
export function isQonto(entry: string, vendor = ""): boolean {
  const slug = (entry.split(":").pop() ?? "").replace(/@\d+$/, "");
  const first = slug.split(/[-_.\s]/)[0] ?? "";
  return first.toLowerCase() === "qonto" || vendor.toLowerCase().replace(/[\s._-]+/g, "") === "qonto";
}

/** What an account hears when it asks to connect Qonto. */
export const QONTO_NOT_OFFERED = "Qonto isn't available on tafs";

export class ConnectError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/**
 * A catalog entry's id: a reviewed one ("notion@1") or a managed provider's ("connector:composio:_1password",
 * whose app slugs may start with "_"). No "/", "?" or "%": it goes into planque's path encoded, as a whole.
 */
const ENTRY = /^[A-Za-z0-9._@:-]{1,300}$/;
/** A provider's id and its page cursor, as planque gives them back: passed on as they are. */
const PROVIDER = /^[A-Za-z0-9_-]{1,64}$/;
const CURSOR = /^[\x21-\x7e]{1,4096}$/;
/** planque's hosted browser's entry and kind (kiff/planque `BrowserEntry`, `KindBrowser`). */
const BROWSER_ENTRY = "browser";
/**
 * The owner's login at the vendor, as planque takes it (kiff/planque `loginAddress`): one email address of letters,
 * digits and `. _ % + -` before the `@`, a domain of two labels or more, at most 254 characters. Checked here too, so
 * a bad one is said before planque is asked.
 */
export const LOGIN = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(\.[A-Za-z0-9-]{1,63})+$/;
export const validLogin = (v: unknown): v is string => typeof v === "string" && v.length <= 254 && LOGIN.test(v);

async function call(fetchFn: Fetch, url: string, bearer: string, init: { method: string; body?: unknown }): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchFn(url, {
      method: init.method,
      headers: { authorization: `Bearer ${bearer}`, ...(init.body ? { "content-type": "application/json" } : {}) },
      ...(init.body ? { body: JSON.stringify(init.body) } : {}),
    });
  } catch {
    throw new ConnectError(502, "planque didn't answer; try again");
  }
  const text = await res.text();
  if (res.status === 404) throw new ConnectError(404, "no such app in the catalog");
  if (res.status === 401 || res.status === 403) throw new ConnectError(403, "you may not connect apps on this account");
  if (!res.ok) throw new ConnectError(502, "planque didn't answer; try again");
  try {
    return JSON.parse(text);
  } catch {
    throw new ConnectError(502, "planque didn't answer; try again");
  }
}

/** One page of the catalog, the account's connections marked, searched by q. */
export interface AppsPage {
  apps: CatalogApp[];
  by_key: boolean;
  /** The managed provider whose apps this page lists, and the cursor of its next page: absent on the last. */
  provider?: string;
  next_cursor?: string;
  /** Entries planque left out of this page as malformed or unsupported. */
  skipped?: number;
  /** The catalog read stopped with pages left: an app that isn't here isn't absent. */
  partial?: true;
  /**
   * Every app a check connected, by its folded name ("googlecalendar"), planque's whole reviewed list: an app proved by
   * its key with no key entry in the catalog (Stripe, GitHub…) is only here.
   */
  proved?: Record<string, Proof>;
  /**
   * planque lists its hosted browser ("Use websites") on this page: it's offered to this account. tafs cloud's, for
   * Connect apps' cloud way; never served as is.
   */
  browser?: true;
}

/** A language tag planque reads (`es`, `pt-BR`, `zh-Hant`): anything else isn't sent, and planque answers in English. */
const LANG_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/;

/**
 * One page of the catalog, the account's connections marked, searched by q; page.cursor asks for the next. page.lang is the
 * person's language: planque titles each reviewed app in it, else in English (planque's `lang`), and a search matches it.
 * Only what the person reads passes it; a read that only matches apps by their entry or vendor doesn't need to.
 */
export async function listApps(fetchFn: Fetch, base: string, tenant: string, bearer: string, q: string, page: { cursor?: string; provider?: string; lang?: string } = {}): Promise<AppsPage> {
  const params = new URLSearchParams();
  if (page.lang && LANG_TAG.test(page.lang)) params.set("lang", page.lang);
  if (q.trim()) params.set("q", q.trim().slice(0, 100));
  if (page.provider && PROVIDER.test(page.provider)) params.set("provider", page.provider);
  if (page.cursor && CURSOR.test(page.cursor)) params.set("cursor", page.cursor);
  const query = params.size ? `?${params.toString().replace(/\+/g, "%20")}` : "";
  const got = await call(fetchFn, `${base.replace(/\/$/, "")}/v1/accounts/${encodeURIComponent(tenant)}/catalog${query}`, bearer, { method: "GET" }) as
    { entries?: unknown; by_key?: unknown; provider?: unknown; next_cursor?: unknown; skipped?: unknown; partial?: unknown; proved?: unknown };
  const entries = Array.isArray(got.entries) ? got.entries : [];
  const apps: CatalogApp[] = [];
  let browser = false;
  for (const e of entries as Record<string, unknown>[]) {
    // planque's hosted browser is no app to connect: it's listed only where it's offered (PLANQUE_BROWSER_OFFER).
    if (e.entry === BROWSER_ENTRY && e.how === "browser") {
      browser = true;
      continue;
    }
    const how = e.how === "key" ? "key" : e.how === "oauth" ? "oauth" : undefined;
    const state = e.state === "connected" || e.state === "needs_reconnect" || e.state === "signed_in" || e.state === "needs_setup" ? e.state : "available";
    if (typeof e.entry !== "string" || !ENTRY.test(e.entry) || typeof e.title !== "string" || !how) continue;
    const vendor = typeof e.vendor === "string" ? e.vendor : e.title;
    // Qonto is offered to no account: never listed to start. One it already has stays, so the owner can see and remove it.
    if (state === "available" && isQonto(e.entry, vendor)) continue;
    apps.push({
      entry: e.entry, vendor, title: e.title, ...displayName(e.entry, vendor, e.title),
      ...(typeof e.icon === "string" && e.icon.startsWith("https://") ? { icon: e.icon } : {}),
      how, state, ...(state === "needs_setup" ? { words: NEEDS_SETUP_WORDS } : {}), ...(typeof e.grant === "string" ? { grant: e.grant } : {}),
      ...(how === "key" && e.login === true ? { login: true as const } : {}),
      ...provedOf(e.proved),
    });
  }
  return {
    apps: ordered(apps, q), by_key: got.by_key === true,
    ...(typeof got.provider === "string" && PROVIDER.test(got.provider) ? { provider: got.provider } : {}),
    ...(typeof got.next_cursor === "string" && CURSOR.test(got.next_cursor) ? { next_cursor: got.next_cursor } : {}),
    ...(Number.isInteger(got.skipped) && (got.skipped as number) > 0 ? { skipped: got.skipped as number } : {}),
    ...(got.partial === true ? { partial: true as const } : {}),
    ...provedMap(got.proved),
    ...(browser ? { browser: true as const } : {}),
  };
}

/** One way an app connects, a catalog entry, as an app's row lists it in `routes`. */
export interface AppRoute {
  entry: string;
  /** `own`: planque's reviewed entry, our own registered app or the app's key. `managed`: the managed sign-in (a provider's). */
  kind: "own" | "managed";
  how: "oauth" | "key";
  state: CatalogApp["state"];
  /** What this route connects, as its row would read: its name, and what it does under it. */
  name: string;
  subtitle?: string;
  words?: string;
  grant?: string;
  login?: true;
  /**
   * Who keeps this route's sign-in or key, by name: the connection provider on a managed route (KEEPERS), else tafs,
   * whose connection service keeps the token or key sealed. Never the app's maker. Absent for a provider KEEPERS
   * doesn't name, so nobody is named on a guess.
   */
  holder?: string;
}

/**
 * An app's one row: its chosen route's fields at the top, so `entry` is the one Connect starts, and every route it has.
 * `app` names the app (appKey): planque lists its own reviewed routes on every page, so a later page can bring the same
 * app again, and the apps keep one row per `app`, the later page's in its place.
 */
export type AppRow = CatalogApp & { app: string; route: string; routes: AppRoute[] };

/** A route's kind: a managed provider's entry ("connector:composio:notion"), else planque's own reviewed one ("notion@1"). */
export function routeKind(entry: string): AppRoute["kind"] {
  return entry.startsWith("connector:") ? "managed" : "own";
}

/** The connection providers that keep a managed route's sign-in, by the id in its entry ("connector:composio:gmail"): data, one line a provider. */
export const KEEPERS: Readonly<Record<string, string>> = { composio: "Composio" };
/** Who keeps a sign-in or key that tafs's connection service holds itself, as the apps name it. */
export const TAFS_KEEPER = "tafs";

/** Who keeps a route's sign-in or key: tafs for our own route, the provider KEEPERS names for a managed one, else nobody named. */
export function routeHolder(entry: string): string | undefined {
  if (routeKind(entry) === "own") return TAFS_KEEPER;
  const provider = entry.split(":")[1] ?? "";
  return Object.hasOwn(KEEPERS, provider) ? KEEPERS[provider] : undefined;
}

/**
 * The app an entry is a route to, by name in lower-case letters and digits, as planque's `proved` keys them: a managed
 * entry's slug ("_1password" → "1password"), a reviewed entry's vendor ("Google Calendar" → "googlecalendar").
 */
export function appKey(a: Pick<CatalogApp, "entry" | "vendor">): string {
  const name = routeKind(a.entry) === "managed" ? (a.entry.split(":").pop() ?? "") : a.vendor;
  return name.toLowerCase().replace(/[^a-z0-9]/g, "") || a.entry;
}

/**
 * Which route an app's row is: a connection the account already has keeps its route (one to sign in again first, so a
 * row never reads as connected while one of its connections is signed out; then connected, then a sign-in no taf uses
 * yet; our own before the managed one between two the same;
 * then the one a check proved, then a sign-in before a key). With none, a sign-in first (the owner's Connect apps,
 * 5 Dec): a key only where the app has no sign-in to offer, and what needs setting up last. Between two sign-ins, our
 * own registered app before the managed one, then the one a check proved, then planque's order.
 */
function routeRank(a: CatalogApp): number[] {
  const own = routeKind(a.entry) === "own" ? 0 : 1;
  const proved = a.proved ? 0 : 1;
  const signIn = a.how === "oauth" ? 0 : 1;
  const held = a.state === "needs_reconnect" ? 0 : a.state === "connected" ? 1 : a.state === "signed_in" ? 2 : -1;
  if (held >= 0) return [held * 2 + own, proved, signIn];
  return [a.state !== "needs_setup" ? 6 : 8, signIn, own, proved];
}

/**
 * The catalog's entries, each one to sign in again when a live connection of a taf on it is (planque's grant
 * `needs_reconnect`), whatever the entry's own state says: two connections to one app, one signed out, read as signed
 * out, never as connected (the owner's findings, 18 Dec). `tafOf` names a taf from a grant's KIFF agent; a grant of no
 * taf (a removed one's) changes nothing. Without the grants read, the entries are as planque gives them.
 * An entry lifted so names the signed-out grant as its `grant` (Sign in again starts that one), never the entry's first,
 * which may be another taf's still connected (19 Dec, the Android 200 read-back: Sign in again for one taf opened another
 * taf's send-capable connection), nor a removed taf's. With several signed out it names one, and the next once that one is
 * back: the sheet says which taf it's for, and a row that named none did nothing at the tap (28 Dec). With no id read, it
 * names none, and the app opens Connect apps with no sheet.
 */
export function signedOutEntries(
  apps: CatalogApp[],
  grants: ReadonlyArray<Pick<GrantView, "entry" | "status" | "request"> & { id?: string }> | undefined,
  tafOf: ((agent: string) => unknown) | undefined,
  manages: (agent: string) => boolean = () => true,
): CatalogApp[] {
  if (!grants || !tafOf) return apps;
  // Each entry to sign in again, and the signed-out grants of live tafs on it, by id; and those of tafs this person manages.
  const out = new Map<string, string[]>(), theirs = new Set<string>();
  for (const g of grants) {
    const agent = g.request?.agent;
    if (g.status !== "needs_reconnect" || !g.entry || typeof agent !== "string" || tafOf(agent) === undefined) continue;
    if (g.id && manages(agent)) theirs.add(g.id);
    out.set(g.entry, [...(out.get(g.entry) ?? []), ...(typeof g.id === "string" && g.id ? [g.id] : [])]);
  }
  return apps.map((a) => {
    const all = out.get(a.entry);
    if (!all || a.state === "needs_setup") return a;
    // Those they may sign in for come first: on an account of several, one that only somebody else may would hide their own.
    const own = all.filter((id) => theirs.has(id)), ids = own.length ? own : all;
    const { grant: named, ...rest } = a;
    // The one planque's own entry names, when it's one of them: else the first by id, the same at every read, as planque picks.
    const id = named && ids.includes(named) ? named : [...ids].sort()[0];
    if (!id && a.state === "needs_reconnect") return a;
    return { ...rest, state: "needs_reconnect", ...(id ? { grant: id } : {}) };
  });
}

/**
 * One row per app (Connect apps): the entries that are routes to the same app (appKey) become one, the chosen route's
 * fields at the top, `route` its entry, and `routes` every one, the chosen first. A row stands where its app's first
 * entry stood, so the page keeps its order. The person sees one app, never two ways to the same one.
 */
export function oneRowPerApp(apps: CatalogApp[]): AppRow[] {
  const groups = new Map<string, CatalogApp[]>();
  for (const a of apps) {
    const key = appKey(a);
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }
  return [...groups.entries()].map(([key, group]) => {
    const sorted = group.map((a, i) => ({ a, i, r: routeRank(a) }))
      .sort((x, y) => x.r.map((v, k) => v - y.r[k]!).find((d) => d !== 0) ?? x.i - y.i).map((x) => x.a);
    const chosen = sorted[0]!;
    const icon = chosen.icon ?? group.find((a) => a.icon)?.icon;
    const routes = sorted.map((a): AppRoute => ({
      entry: a.entry, kind: routeKind(a.entry), how: a.how, state: a.state, name: a.name,
      ...(a.subtitle ? { subtitle: a.subtitle } : {}), ...(a.words ? { words: a.words } : {}),
      ...(a.grant ? { grant: a.grant } : {}), ...(a.login ? { login: a.login } : {}),
      ...holderOf(a.entry),
    }));
    return { ...chosen, ...(icon ? { icon } : {}), app: key, route: chosen.entry, routes };
  });
}

function holderOf(entry: string): { holder?: string } {
  const holder = routeHolder(entry);
  return holder ? { holder } : {};
}

/** A taf an app's connection is for, as Connect apps names it: its id and its name. */
export interface ConnectionTaf { id: string; name: string }

/**
 * One of an app's connections, as Connect apps draws it under the taf it's for (the owner's Connect apps, 5 Dec): the
 * grant (what Remove access removes), the taf, the vendor account it works in as the provider names it, the route it was
 * made on with who keeps its sign-in or key, its health as planque words it, and the day it was asked for.
 */
export interface AppConnection {
  grant: string;
  taf: ConnectionTaf;
  account?: string;
  route: { entry: string; how: "oauth" | "key"; holder?: string };
  health: { status: string; words?: string };
  since?: string;
}

/** A grant that is no live connection: still waiting for the owner's signature, only listed, failed, or removed. */
const NOT_LIVE = new Set(["pending", "listed", "failed", "disconnected", "ending"]);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * An app's connections (one row, `routes`), from planque's grants read with the phone's proof: each live grant on one
 * of the row's routes, for a taf this person may see (`tafOf` names it from the grant's KIFF agent; a grant for any
 * other taf is left out, never named). Grouped by taf, the tafs by name, each taf's oldest connection first. The
 * holder is the grant's own custody where planque says it (the provider, or planque itself), else the route's.
 */
export function appConnections(
  row: Pick<AppRow, "how" | "routes">,
  grants: ReadonlyArray<Pick<GrantView, "id" | "entry" | "status" | "status_words" | "custody" | "provider" | "account_name" | "since" | "request">>,
  tafOf: (agent: string) => ConnectionTaf | undefined,
): AppConnection[] {
  const routes = new Map(row.routes.map((r) => [r.entry, r]));
  const out: AppConnection[] = [];
  for (const g of grants) {
    const route = g.entry ? routes.get(g.entry) : undefined;
    const agent = g.request?.agent;
    const taf = route && typeof g.status === "string" && !NOT_LIVE.has(g.status) && typeof agent === "string" ? tafOf(agent) : undefined;
    if (!route || !taf) continue;
    // A sign-in in the owner's own Chrome is kept by no one but that Chrome: no holder, never the route's, which for a browser
    // route is the hosted one's.
    const holder = g.custody === "planque" ? TAFS_KEEPER
      : g.custody === "provider" ? (g.provider && Object.hasOwn(KEEPERS, g.provider) ? KEEPERS[g.provider] : undefined)
        : g.custody === "chrome" ? undefined
          : route.holder;
    const account = typeof g.account_name === "string" ? g.account_name.replace(/\s+/g, " ").trim().slice(0, 60) : "";
    out.push({
      grant: g.id, taf, ...(account ? { account } : {}),
      route: { entry: route.entry, how: route.how, ...(holder ? { holder } : {}) },
      health: { status: g.status, ...(typeof g.status_words === "string" && g.status_words ? { words: g.status_words } : {}) },
      ...(typeof g.since === "string" && DAY.test(g.since) ? { since: g.since } : {}),
    });
  }
  return out.sort((a, b) => a.taf.name.localeCompare(b.taf.name) || a.taf.id.localeCompare(b.taf.id) || (a.since ?? "").localeCompare(b.since ?? ""));
}

/** planque's top-level `proved`, kept by app name (lower-case letters and digits) with each proof as an entry's. */
function provedMap(v: unknown): { proved?: Record<string, Proof> } {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, Proof> = {};
  for (const [app, p] of Object.entries(v as Record<string, unknown>)) {
    const proof = provedOf(p).proved;
    if (/^[a-z0-9]{1,60}$/.test(app) && proof) out[app] = proof;
  }
  return Object.keys(out).length ? { proved: out } : {};
}

/** planque's `proved`, kept only with a date and a `how` that is `key` or `oauth`, and a link only when it's https. */
function provedOf(v: unknown): { proved?: Proof } {
  if (!v || typeof v !== "object") return {};
  const p = v as { at?: unknown; how?: unknown; link?: unknown };
  if (typeof p.at !== "string" || Number.isNaN(Date.parse(p.at)) || (p.how !== "key" && p.how !== "oauth")) return {};
  return { proved: { at: p.at, how: p.how, ...(typeof p.link === "string" && p.link.startsWith("https://") ? { link: p.link } : {}) } };
}

/**
 * A row's name and subtitle. A reviewed entry's vendor is the app's name, as people write it ("GitHub"), and its
 * title says what the entry does after that name ("GitHub issues: reads, …"): the row reads as the vendor, the
 * rest of the title under it. A managed app's vendor is its slug ("gmail") and its title is its name ("Gmail"); a
 * title that doesn't start with the vendor as written ("Use websites") is the name itself. Neither has a subtitle.
 */
export function displayName(entry: string, vendor: string, title: string): { name: string; subtitle?: string } {
  const name = vendor.trim();
  if (entry.startsWith("connector:") || !name || !title.startsWith(name)) return { name: title };
  const after = title.slice(name.length);
  // "GitHub issues", "GitHub: issues", "GitHub, read only", "GitHub – issues": never "GitHubapp".
  if (!/^[\s:,;.\u2013\u2014-]/.test(after)) return { name: title };
  const rest = after.replace(/^[\s:,;.\u2013\u2014-]+/, "").trim();
  return rest ? { name, subtitle: rest.charAt(0).toLocaleUpperCase("en") + rest.slice(1) } : { name };
}

/**
 * The apps people connect first, in order: what Discover opens on. A copy of planque's `guidesFirst`
 * (kiff/planque cmd/planque/guides.go), the order deploy/guides/apps.md lists them in. A stopgap until planque's
 * catalog says this order itself: keep the two the same.
 */
const FIRST_APPS = ["gmail", "googlesheets", "stripe", "github", "linkedin",
  "googlecalendar", "googledrive", "googledocs", "outlook", "slack", "notion", "hubspot", "shopify", "calendly", "trello", "asana", "airtable"];

/** Where an app comes among the first apps, by its slug (a managed provider's entry's last part) or its vendor; else past them all. */
function firstRank(a: CatalogApp): number {
  const slug = (a.entry.split(":").pop() ?? "").replace(/@\d+$/, "").toLowerCase();
  const at = [slug, a.vendor.toLowerCase()].map((k) => FIRST_APPS.indexOf(k)).filter((i) => i >= 0);
  return at.length ? Math.min(...at) : FIRST_APPS.length;
}

/**
 * A page in the order a person looks for an app: the account's own connections first (one to sign in again
 * before one connected, then a sign-in no taf uses yet), then, for a search, apps whose name starts with it, then whose name has it, then the
 * rest, each in planque's order; with no search, the first apps people connect (FIRST_APPS), then the rest
 * by name. Only within the page: planque pages its catalog.
 */
function ordered(apps: CatalogApp[], q: string): CatalogApp[] {
  const want = q.trim().toLowerCase();
  const rank = (a: CatalogApp): number => {
    if (a.state === "needs_reconnect") return 0;
    if (a.state === "connected") return 1;
    if (a.state === "signed_in") return 2;
    if (!want) return 3;
    const name = `${a.title} ${a.vendor}`.toLowerCase();
    return a.title.toLowerCase().startsWith(want) || a.vendor.toLowerCase().startsWith(want) ? 3 : name.includes(want) ? 4 : 5;
  };
  const discover = (x: CatalogApp, y: CatalogApp): number =>
    want ? 0 : firstRank(x) - firstRank(y) || x.title.localeCompare(y.title, "en", { sensitivity: "base" });
  return apps.map((a, i) => ({ a, i, r: rank(a) })).sort((x, y) => x.r - y.r || (x.r === 3 ? discover(x.a, y.a) : 0) || x.i - y.i).map((x) => x.a);
}

/**
 * Starts a connection of entry for agent, the taf's KIFF agent: the grant to approve, nothing signed. `login` is the
 * owner's login at the vendor, for an entry the catalog lists with `login: true`; planque refuses one it doesn't take.
 */
export async function startApp(fetchFn: Fetch, base: string, tenant: string, bearer: string, entry: string, agent: string, agentName?: string, login?: string): Promise<{ grant: unknown; needs_key?: true }> {
  if (!ENTRY.test(entry)) throw new ConnectError(404, "no such app in the catalog");
  if (isQonto(entry)) throw new ConnectError(400, QONTO_NOT_OFFERED);
  if (login !== undefined && !validLogin(login)) throw new ConnectError(400, "login is one email address: no space, colon, slash or other character");
  const got = await call(fetchFn, `${base.replace(/\/$/, "")}/v1/accounts/${encodeURIComponent(tenant)}/catalog/${encodeURIComponent(entry)}/grants`, bearer,
    // The taf's name, one line, for the words the owner reads and signs ("Connect Gmail for Refunds").
    { method: "POST", body: { agent, ...(agentName ? { agent_name: agentName.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").trim().slice(0, 60).trim() } : {}), ...(login !== undefined ? { login } : {}) } }) as { grant?: unknown; needs_key?: unknown };
  if (!got.grant || typeof got.grant !== "object") throw new ConnectError(502, "planque didn't answer; try again");
  return { grant: got.grant, ...(got.needs_key === true ? { needs_key: true as const } : {}) };
}
