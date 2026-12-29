import { type Lang, wordsIn } from "./words/index.js";
import type { Fetch } from "./kiff.js";

/**
 * Sign-in health (docs/api.md, "Sign-in health"): what planque saw of a hosted-browser connection's saved sign-in on a
 * site, as tafs cloud words it. The apps draw it; they work out nothing themselves.
 */
export type Verdict = "signed_in" | "signed_out" | "unknown";
export type HealthState = "signed_in" | "needs_you_soon" | "stopped" | "unknown";

/**
 * One site's answer from planque's `GET …/grants/{id}/health`. `checked_at` is when the verdict was seen, which can be
 * weeks ago: when the person signed in. `kept: false` says that nobody signed in there.
 */
export interface SiteVerdict { site: string; verdict: Verdict; kept?: boolean; checked_at?: string; expires_at?: string }

export interface Health { state: HealthState; checked_at?: string; needs_you_by?: string; words: { line: string; why?: string } }

/** How close a site's own end of the saved sign-in must be for the owner to hear of it: 3 days. */
export const SOON_MS = 3 * 86400_000;

/** A site's health from planque's verdict: the state, its dates, and the line and Why? in the account's zone. */
export function healthOf(v: SiteVerdict, now: Date, timeZone: string, lang: Lang = "en"): Health {
  const w = wordsIn(lang);
  const checked = parsed(v.checked_at);
  const expires = parsed(v.expires_at);
  // English dates as the apps' other English lines write them ("2 Dec"), never the US order.
  const locale = lang === "en" ? "en-GB" : lang;
  const time = (d: Date) => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(d);
  const day = (d: Date) => new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone }).format(d);
  const weekday = (d: Date) => new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone }).format(d);
  // The whole date in the account's zone, so a sign-in near midnight on 31 Dec isn't "today" a year on.
  const ymd = (d: Date) => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(d);
  const sameDay = (a: Date, b: Date) => ymd(a) === ymd(b);
  if (v.verdict === "signed_out" && checked) {
    return { state: "stopped", checked_at: checked.toISOString(), needs_you_by: checked.toISOString(),
      words: { line: sameDay(checked, now) ? w.browse_health_stopped(time(checked)) : w.browse_health_stopped_on(day(checked)) } };
  }
  if (v.verdict === "signed_in" && checked) {
    // An end that has passed says nothing of when: what the browser keeps with no end of its own may still hold there.
    if (expires && expires > now && expires.getTime() - now.getTime() <= SOON_MS) {
      return { state: "needs_you_soon", checked_at: checked.toISOString(), needs_you_by: expires.toISOString(),
        words: { line: w.browse_health_soon(weekday(expires)), why: w.browse_health_why_soon(day(expires)) } };
    }
    return { state: "signed_in", checked_at: checked.toISOString(),
      words: { line: w.browse_health_signed_in(sameDay(checked, now) ? time(checked) : day(checked)) } };
  }
  return { state: "unknown", ...(checked ? { checked_at: checked.toISOString() } : {}), words: { line: w.browse_health_unknown } };
}

function parsed(s: string | undefined): Date | undefined {
  if (typeof s !== "string") return undefined;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/** At most this many sites are read from planque's health answer: planque's own bound on a browser grant's sites. */
const MAX_HEALTH_SITES = 20;

/** planque's refusal of a sign-in's health. */
export class HealthError extends Error {
  constructor(readonly status: number) { super(`planque answered ${status} for a sign-in's health`); }
  /** What planque says of the connection itself: it isn't there (404), it isn't a hosted browser's (400), or the account has none (403). */
  get answered(): boolean { return this.status === 404 || this.status === 400 || this.status === 403; }
}

/**
 * What planque saw of a hosted-browser connection's sign-ins (`GET …/grants/{id}/health`), read with the person's own
 * KIFF session. Each site's verdict, dates and whether anybody signed in; anything else planque sends is dropped. Throws
 * when planque can't answer, so a caller shows no health rather than a guess.
 */
export async function readHealth(fetchFn: Fetch, base: string, tenant: string, bearer: string, grant: string): Promise<SiteVerdict[]> {
  const res = await fetchFn(`${base.replace(/\/$/, "")}/v1/accounts/${encodeURIComponent(tenant)}/grants/${encodeURIComponent(grant)}/health`, {
    headers: { accept: "application/json", authorization: `Bearer ${bearer}` },
  });
  if (!res.ok) throw new HealthError(res.status);
  const out = (await res.json().catch(() => ({}))) as { sites?: unknown };
  if (!Array.isArray(out.sites)) throw new Error("planque's health answer has no sites");
  const verdicts = new Set<Verdict>(["signed_in", "signed_out", "unknown"]);
  const str = (x: unknown) => (typeof x === "string" && x.length <= 64 ? x : undefined);
  return (out.sites as Array<Record<string, unknown>>).slice(0, MAX_HEALTH_SITES).flatMap((s) => {
    const site = typeof s?.site === "string" ? s.site.trim().toLowerCase() : "";
    if (!site || site.length > 253 || !verdicts.has(s.verdict as Verdict)) return [];
    const checked = str(s.checked_at), expires = str(s.expires_at);
    return [{ site, verdict: s.verdict as Verdict, ...(typeof s.kept === "boolean" ? { kept: s.kept } : {}), ...(checked ? { checked_at: checked } : {}), ...(expires ? { expires_at: expires } : {}) }];
  });
}
