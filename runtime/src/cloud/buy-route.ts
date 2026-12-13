/**
 * The route a taf may take to buy at a shop, decided from facts, never the model's guess (the purchase companion's route
 * map, §7, and its shop terms table). Strongest allowed first: the shop's own MCP or API (R1), our hosted browser (R2),
 * the person's Chrome (R3), the shop's page (R4, always allowed). Every fact not known counts as the weaker answer, and
 * a purchase only steps down, never back up. The taf says the route it's given; planque and KIFF enforce it whatever
 * the taf says.
 */

import { createHash } from "node:crypto";

export type Route = "R1" | "R2" | "R3" | "R4";
const ORDER: readonly Route[] = ["R1", "R2", "R3", "R4"];

/** A shop terms verdict (the shop terms table, §2), weakest last. */
export type Verdict = "allows" | "silent" | "silent_reuse_limit" | "forbids_unless_approved" | "forbids" | "unknown";
const STRENGTH: Record<Verdict, number> = { allows: 5, silent: 4, silent_reuse_limit: 3, forbids_unless_approved: 2, forbids: 1, unknown: 0 };
/** The verdicts under which an agent may drive the shop's pages (R2, R3). */
const DRIVABLE: ReadonlySet<Verdict> = new Set(["allows", "silent", "silent_reuse_limit"]);

/** One row of the terms table: a host's verdict for one country, as its terms were read. */
export interface TermsRow { host: string; country: string; verdict: Verdict; read_on: string }

/** A row is fresh for this many days; an older one counts as unknown (the shop terms table, §1). */
export const TERMS_FRESH_DAYS = 90;

export interface RouteFacts {
  /** The registrable domain actually driven, from the browser's own address bar, never the model's words or the page. */
  host: string;
  /** The country the purchase is for; unset when uncertain, and then the host's weakest row applies. */
  country?: string;
  /** The terms rows tafs cloud loaded from its private store (any hosts: only this host's are read). */
  terms: readonly TermsRow[];
  now: Date;
  /** KIFF holds that this shop offers its own MCP or API for agents. One the taf found itself is never this. */
  shopApi?: boolean;
  /** robots.txt allows the paths the route needs. */
  robotsAllows?: boolean;
  /** A bot check was seen at this shop by our browser. */
  botCheckSeen?: boolean;
  /** The taf's Card has a purchase rule that covers this shop and its category. */
  cardCovers?: boolean;
  /** The checkout is a shape planque fills (no provider card frame). */
  checkoutFillable?: boolean;
  /** The shop is among the hosts our browser may pay at. */
  paySite?: boolean;
  /** Delivery goes to an address the Card holds. */
  deliveryMatches?: boolean;
  /** KIFF can show the order screen in the person's language. */
  languageShown?: boolean;
  /** The person's Chrome is paired and online. */
  chromeOnline?: boolean;
  /** The strongest route this purchase may still take, once it stepped down. Absent: none yet. wayFor keeps it too. */
  floor?: Route;
}

export interface RouteAnswer {
  route: Route;
  verdict: Verdict;
  /** For each route stronger than the one given, why it isn't: fixed codes, the first that applies. */
  refused: Partial<Record<Exclude<Route, "R4">, string>>;
}

/**
 * The host's verdict for the country: unknown with no row, the weakest row when the country is uncertain. A row older than
 * 90 days, dated in the future (more than a day ahead, for time zones) or with no date it can read counts as unknown, so
 * it weakens the answer like a missing row, never drops out of it.
 */
export function verdictFor(f: Pick<RouteFacts, "host" | "country" | "terms" | "now">): Verdict {
  const host = f.host.trim().toLowerCase();
  const freshFrom = f.now.getTime() - TERMS_FRESH_DAYS * 24 * 3600_000;
  const latest = f.now.getTime() + 24 * 3600_000;
  const rows = f.terms.filter((r) => r.host.trim().toLowerCase() === host);
  const mine = f.country ? rows.filter((r) => r.country.toUpperCase() === f.country!.toUpperCase()) : rows;
  if (!mine.length) return "unknown";
  const read = (r: TermsRow): Verdict => {
    const at = dayOf(r.read_on);
    return at === undefined || at < freshFrom || at > latest ? "unknown" : r.verdict;
  };
  return mine.map(read).reduce((a, b) => (STRENGTH[b] < STRENGTH[a] ? b : a));
}

/**
 * A calendar day written YYYY-MM-DD, as its time at midnight UTC: undefined for any other shape or a day that doesn't
 * exist (Date rolls 2026-02-30 over to 2 March, so the day is checked against the one it parsed to).
 */
function dayOf(s: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
  const at = Date.parse(`${s}T00:00:00Z`);
  return Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== s ? undefined : at;
}

/** The route, and why each stronger one isn't allowed. */
export function buyRoute(f: RouteFacts): RouteAnswer {
  const verdict = verdictFor(f);
  const drivable = DRIVABLE.has(verdict);
  const terms = verdict === "unknown" ? "shop_terms_unread" : "shop_forbids_agents";
  const why: Record<Exclude<Route, "R4">, string | undefined> = {
    // The shop's own MCP or API is its permission under every verdict; the Card still has to cover the purchase, or KIFF
    // refuses it, so the route given is one the person can finish.
    R1: f.shopApi !== true ? "no_shop_api" : f.cardCovers !== true ? "card_doesnt_cover" : undefined,
    R2: !drivable ? terms
      : f.robotsAllows !== true ? "robots_disallow"
      : f.botCheckSeen !== false ? "shop_checks_robots"
      : f.cardCovers !== true ? "card_doesnt_cover"
      : f.checkoutFillable !== true ? "payment_frame"
      : f.paySite !== true ? "not_a_pay_site"
      : f.deliveryMatches !== true ? "doesnt_deliver_there"
      : f.languageShown !== true ? "order_screen_language"
      : undefined,
    R3: !drivable ? terms
      : f.robotsAllows !== true ? "robots_disallow"
      : f.chromeOnline !== true ? "no_chrome"
      : undefined,
  };
  const floor = floorAt(f);
  const route = ORDER.find((r, i) => i >= floor && (r === "R4" || why[r] === undefined))!;
  const refused: RouteAnswer["refused"] = {};
  for (const r of ORDER.slice(0, ORDER.indexOf(route)) as Array<Exclude<Route, "R4">>) refused[r] = why[r] ?? "stepped_down";
  return { route, verdict, refused };
}

/** Where the checkout's floor stands in ORDER. A floor that isn't a route (misspelled, or from an older shape) counts as the link: never a step back up. */
function floorAt(f: Pick<RouteFacts, "floor">): number {
  const at = ORDER.indexOf(f.floor ?? "R1");
  return at < 0 ? ORDER.length - 1 : at;
}

const VERDICTS: ReadonlySet<string> = new Set(Object.keys(STRENGTH));
const HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const COUNTRY_RE = /^[A-Z]{2}$/;

/** Why a loaded terms table was not used. Then no rows apply, so every shop reads as unknown. */
export type TermsProblem = "sha_unpinned" | "sha_mismatch" | "not_json" | "not_rows" | "bad_row";

/**
 * Reads the terms table from the bytes of its private object, only when they hash to the sha256 the runtime was
 * deployed with. A table that doesn't match, or holds one row it can't read, is not used at all (no row picked from a
 * changed table): every shop then reads as unknown, which leaves the link (R4).
 */
export function loadTerms(bytes: Uint8Array, pinnedSha256: string | undefined): { rows: TermsRow[]; problem?: TermsProblem } {
  const pin = (pinnedSha256 ?? "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(pin)) return { rows: [], problem: "sha_unpinned" };
  if (createHash("sha256").update(bytes).digest("hex") !== pin) return { rows: [], problem: "sha_mismatch" };
  let data: unknown;
  try { data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { return { rows: [], problem: "not_json" }; }
  const list = Array.isArray(data) ? data : (data as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(list)) return { rows: [], problem: "not_rows" };
  const rows: TermsRow[] = [];
  for (const r of list) {
    const x = r as Partial<Record<keyof TermsRow, unknown>> | null;
    if (!x || typeof x.host !== "string" || !HOST_RE.test(x.host) || typeof x.country !== "string" || !COUNTRY_RE.test(x.country)
      || typeof x.verdict !== "string" || !VERDICTS.has(x.verdict) || typeof x.read_on !== "string" || dayOf(x.read_on) === undefined) {
      return { rows: [], problem: "bad_row" };
    }
    rows.push({ host: x.host, country: x.country, verdict: x.verdict as Verdict, read_on: x.read_on });
  }
  return { rows };
}

/**
 * The ways a person may allow for a purchase, on the Card, in their order (design/payment-way-chosen.md, the owner's rule of
 * 10 Dec: a way the person didn't choose is never taken on their behalf). Each is who receives the card and who pays:
 * - `shop_system`: a card made just for this order, through the shop's own MCP or API (R1);
 * - `card_on_page`: a card made just for this order, on the shop's page, by our browser (R2);
 * - `chrome_ready`: ready in the person's Chrome, and they pay with their own card (R3);
 * - `shop_page`: the shop's page, opened for the person to pay themselves (R4).
 * Asking is never a way: when none of the Card's ways fits, the taf always asks.
 */
export type Way = "shop_system" | "card_on_page" | "chrome_ready" | "shop_page";
export const WAYS: readonly Way[] = ["shop_system", "card_on_page", "chrome_ready", "shop_page"];
const ROUTE_OF: Record<Way, Route> = { shop_system: "R1", card_on_page: "R2", chrome_ready: "R3", shop_page: "R4" };

/** The ways Coach offers ticked when it drafts a paying job: the shop's own way where it has one, else a card on its page. */
export const DEFAULT_WAYS: readonly Way[] = ["shop_system", "card_on_page"];

/**
 * A Card's ways as it holds them: known ways only, each once, in the person's order. Anything else (an unknown word, a
 * repeat, not a list) is dropped, never guessed: a list read wrong allows less, never more. Empty: no way is allowed, so
 * every purchase asks.
 */
export function waysOf(v: unknown): Way[] {
  if (!Array.isArray(v)) return [];
  const out: Way[] = [];
  for (const w of v) if (typeof w === "string" && (WAYS as readonly string[]).includes(w) && !out.includes(w as Way)) out.push(w as Way);
  return out;
}

/** Which way this purchase takes: the first of the Card's ways the facts allow, or the person's choice among those that fit. */
export type WayAnswer =
  | { way: Way; route: Route; verdict: Verdict }
  /**
   * None of the Card's ways fits: held for the person, never a step to a way they didn't allow. `fits` are the ways the
   * facts allow now from the checkout's floor down, strongest first (the shop's page always fits), for the question;
   * `refused` says why each Card way doesn't. No single-use card is made while it waits.
   */
  | { needs_way: true; fits: Way[]; refused: Partial<Record<Way, string>>; verdict: Verdict };

/**
 * The Card's ways, in its order, against the facts, from the checkout's floor down: a person's order is never stepped
 * down, and a way whose route ranks before the floor was already tried at this checkout, so it is never taken again
 * (`stepped_down`) and never offered. No step to a way the Card doesn't name.
 */
export function wayFor(f: RouteFacts, cardWays: readonly Way[]): WayAnswer {
  const floor = floorAt(f);
  const fitsWay = (w: Way) => ORDER.indexOf(ROUTE_OF[w]) >= floor && buyRoute({ ...f, floor: ROUTE_OF[w] }).route === ROUTE_OF[w];
  const verdict = verdictFor(f);
  for (const w of waysOf(cardWays)) if (fitsWay(w)) return { way: w, route: ROUTE_OF[w], verdict };
  const refused: Partial<Record<Way, string>> = {};
  for (const w of waysOf(cardWays)) {
    const r = ROUTE_OF[w];
    refused[w] = ORDER.indexOf(r) < floor ? "stepped_down"
      : r === "R4" ? "unknown" : buyRoute({ ...f, floor: r }).refused[r as Exclude<Route, "R4">] ?? "unknown";
  }
  return { needs_way: true, fits: WAYS.filter(fitsWay), refused, verdict };
}

/**
 * "Allow this way from now on…": the Card's ways with the one the person chose in the run added, after the ways it had,
 * for the Card's signing step (one changed line). Never applied by itself: it's what the person signs.
 */
export function waysWithChoice(cardWays: readonly Way[], chosen: Way): Way[] {
  const ways = waysOf(cardWays);
  return ways.includes(chosen) ? ways : [...ways, chosen];
}

/**
 * Whether the run's question offers "Allow this way from now on…" beside a chosen way. Off until the owner says yes: the
 * design left it to them, so the question offers the ways that fit and "Don't buy it" only, and a way the person picks is
 * for this purchase alone. Owner to confirm (design/payment-way-chosen.md, "What's not decided here").
 */
export const ALLOW_FROM_NOW_OFFERED = false;

/**
 * How long a purchase held for the person's way waits for their answer: as long as KIFF's other hand-offs to the owner
 * (yourstep.ts HANDOFF_WAIT_MS, a week; its test holds them equal), with no clock of its own. No single-use card is made
 * while it waits, and once it lapses nothing is bought. Owner to confirm (design/payment-way-chosen.md, "What's not
 * decided here").
 */
export const HELD_WAY_WAIT_MS = 7 * 24 * 3600_000;
