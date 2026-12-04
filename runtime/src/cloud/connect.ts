/**
 * Connect apps (docs/api.md, "Connect apps"): the apps list planque's catalog through tafs cloud and
 * start a connection for one taf. tafs cloud asks planque with the person's own KIFF session and
 * keeps nothing: the grant, its approval (KIFF's words, signed on the phone) and the sign-in after it
 * are planque's and the phone's, as for a connection Coach starts.
 */
import type { Fetch } from "./kiff.js";

/** One catalog entry as the apps show it. */
export interface CatalogApp {
  entry: string;
  /** planque's key for the app: a reviewed entry's vendor ("Qonto"), a managed app's slug ("gmail"). Not for people. */
  vendor: string;
  /** planque's title, as it gives it ("Qonto invoicing: reads, and invoice drafts from quotes"); kept for apps that draw it. */
  title: string;
  /** The app's name for people, what a row reads as: "Qonto", "Gmail". */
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
 * Whether the account may connect Qonto: `TAFS_QONTO_ACCOUNTS` lists the accounts it's offered to (the owner's, at
 * launch), separated by ";" (infra/aws.sh refuses a ",", which would split the Lambda's environment), or "off" for none; unset, it's offered as before. Elsewhere it isn't listed to start, isn't
 * started, its recipes aren't offered, and Coach is told it isn't available. planque refuses it too: this is what tafs
 * shows, not the only lock.
 */
export function qontoOffered(tenant?: string): boolean {
  const v = (process.env.TAFS_QONTO_ACCOUNTS ?? "").trim();
  if (!v) return true;
  if (v === "off" || !tenant) return false;
  return v.split(/[;,\s]+/).filter(Boolean).includes(tenant);
}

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

/** What an account Qonto isn't offered to hears when it asks to connect it. */
export const QONTO_NOT_OFFERED = "Qonto isn't available on this account yet";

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
    // Not offered to this account: never listed to start. One it already has stays, so the owner can see and remove it.
    if (state === "available" && !qontoOffered(tenant) && isQonto(e.entry, vendor)) continue;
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

/**
 * The app an entry is a route to, by name in lower-case letters and digits, as planque's `proved` keys them: a managed
 * entry's slug ("_1password" → "1password"), a reviewed entry's vendor ("Google Calendar" → "googlecalendar").
 */
export function appKey(a: Pick<CatalogApp, "entry" | "vendor">): string {
  const name = routeKind(a.entry) === "managed" ? (a.entry.split(":").pop() ?? "") : a.vendor;
  return name.toLowerCase().replace(/[^a-z0-9]/g, "") || a.entry;
}

/**
 * Which route an app's row is: a connection the account already has keeps its route (connected, then one to sign in
 * again, then a sign-in no taf uses yet, as planque ranks them; our own before the managed one between two the same).
 * With none, our own registered app when it's set up for this account, else the managed sign-in, else what needs
 * setting up. Between two otherwise the same, the one a check proved, then a sign-in before a key, then planque's order.
 */
function routeRank(a: CatalogApp): number[] {
  const own = routeKind(a.entry) === "own" ? 0 : 1;
  const held = a.state === "connected" ? 0 : a.state === "needs_reconnect" ? 1 : a.state === "signed_in" ? 2 : -1;
  const open = held >= 0 ? held * 2 + own : a.state !== "needs_setup" ? 6 + own : 8 + own;
  return [open, a.proved ? 0 : 1, a.how === "oauth" ? 0 : 1];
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
    }));
    return { ...chosen, ...(icon ? { icon } : {}), app: key, route: chosen.entry, routes };
  });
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
 * A row's name and subtitle. A reviewed entry's vendor is the app's name, as people write it ("Qonto"), and its
 * title says what the entry does after that name ("Qonto invoicing: reads, …"): the row reads as the vendor, the
 * rest of the title under it. A managed app's vendor is its slug ("gmail") and its title is its name ("Gmail"); a
 * title that doesn't start with the vendor as written ("Use websites") is the name itself. Neither has a subtitle.
 */
export function displayName(entry: string, vendor: string, title: string): { name: string; subtitle?: string } {
  const name = vendor.trim();
  if (entry.startsWith("connector:") || !name || !title.startsWith(name)) return { name: title };
  const after = title.slice(name.length);
  // "Qonto invoicing", "Qonto: invoicing", "Qonto, read only", "Qonto – invoicing": never "Qontoapp".
  if (!/^[\s:,;.\u2013\u2014-]/.test(after)) return { name: title };
  const rest = after.replace(/^[\s:,;.\u2013\u2014-]+/, "").trim();
  return rest ? { name, subtitle: rest.charAt(0).toLocaleUpperCase("en") + rest.slice(1) } : { name };
}

/**
 * The apps people connect first, in order: what Discover opens on. A copy of planque's `guidesFirst`
 * (kiff/planque cmd/planque/guides.go), the order deploy/guides/apps.md lists them in. A stopgap until planque's
 * catalog says this order itself: keep the two the same.
 */
const FIRST_APPS = ["gmail", "googlesheets", "stripe", "github", "linkedin", "qonto",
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
  if (!qontoOffered(tenant) && isQonto(entry)) throw new ConnectError(400, QONTO_NOT_OFFERED);
  if (login !== undefined && !validLogin(login)) throw new ConnectError(400, "login is one email address: no space, colon, slash or other character");
  const got = await call(fetchFn, `${base.replace(/\/$/, "")}/v1/accounts/${encodeURIComponent(tenant)}/catalog/${encodeURIComponent(entry)}/grants`, bearer,
    // The taf's name, one line, for the words the owner reads and signs ("Connect Gmail for Refunds").
    { method: "POST", body: { agent, ...(agentName ? { agent_name: agentName.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").trim().slice(0, 60).trim() } : {}), ...(login !== undefined ? { login } : {}) } }) as { grant?: unknown; needs_key?: unknown };
  if (!got.grant || typeof got.grant !== "object") throw new ConnectError(502, "planque didn't answer; try again");
  return { grant: got.grant, ...(got.needs_key === true ? { needs_key: true as const } : {}) };
}
