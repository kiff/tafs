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
  /** The strongest route this purchase may still take, once it stepped down. Absent: none yet. */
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
  // A floor that isn't a route (misspelled, or from an older shape) counts as the link: never a step back up.
  const at = ORDER.indexOf(f.floor ?? "R1");
  const floor = at < 0 ? ORDER.length - 1 : at;
  const route = ORDER.find((r, i) => i >= floor && (r === "R4" || why[r] === undefined))!;
  const refused: RouteAnswer["refused"] = {};
  for (const r of ORDER.slice(0, ORDER.indexOf(route)) as Array<Exclude<Route, "R4">>) refused[r] = why[r] ?? "stepped_down";
  return { route, verdict, refused };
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
