/**
 * The ask a held act is served as: what every app draws for "Should it do this step?" and a step it can't take
 * (the protect-the-job design, frames J3, J4 and J5; vectors/protect-ask.json).
 *
 * Everything here is decided by structure: the act's category (KIFF's class of it, from the drivers' marks), the run
 * being watched or not, the request's method and action, and each field's mark from the driver. Nothing reads a page's
 * words or a site's name to decide: an act's `label` is carried by the drivers but never read here, so a renamed button
 * or a translated label can't move what's served. The apps draw what's served and decide nothing: which answers a step
 * has, which are signed, and which values are masked all come from here.
 *
 * Anything that can't be read lands in the strictest place it could be: an unknown category, site or field mark, a
 * secret field, or a request with no readable action, is handed to the person; an unknown outcome is an ask when
 * someone is watching and stops when nobody is.
 */
import { maskSecrets } from "./page-secrets.js";

/** What stands for a secret in a plain value as served. The apps never mask and never unmask. */
export const SECRET = "••••";

/** The seven categories (design §2), as KIFF numbers them: read, search, change, send, sign in, data leaving, money. */
export type Category = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** Each category's id as served, the same id the shared words draw its name by (`may_do.category.<id>`). */
export const CATEGORY_IDS = {
  1: "read", 2: "search", 3: "change", 4: "send", 5: "sign_in", 6: "data_leaving", 7: "money",
} as const satisfies Record<Category, string>;

export type CategoryId = (typeof CATEGORY_IDS)[Category];

/**
 * One field of the request, with the driver's structural mark: `plain`, or `secret` (a password, code or card). A
 * request carrying a secret field is the person's own step, so it's handed, whatever its category.
 */
export interface Field {
  name?: unknown;
  value?: unknown;
  mark?: unknown;
}

/** A held act as tafs cloud gets it: KIFF's category and outcome, the run, and the request the page would make. */
export interface Act {
  category?: unknown;
  /** The site as the Card names it. */
  site?: unknown;
  /** `uncertain` (it asks), `refused` (outside the job) or `past_the_job` (bound (b), KIFF's unseen guard total). */
  outcome?: unknown;
  /** Someone is there to answer: a run the person is watching, never a schedule or a stranger's knock alone. */
  watched?: unknown;
  /** The page's own words for the control. Carried by the drivers; never read here. */
  label?: unknown;
  request?: {
    method?: unknown;
    action?: { host?: unknown; path?: unknown };
    fields?: unknown;
  };
  /** The job's sites, as hosts, from the grant. */
  job_sites?: unknown;
}

export type AnswerId = "just_this" | "for_this_job" | "always" | "not_this" | "carry_on" | "stop";

/** One answer the app shows, and whether the device signs it (a widening, or going past KIFF's guard). */
export interface Answer {
  id: AnswerId;
  signed: boolean;
}

export type Kind = "ask" | "handed" | "refused_outside_job" | "nobody_there" | "past_the_job";

export interface Served {
  kind: Kind;
  category?: CategoryId;
  site?: string;
  fields?: { name: string; value: string }[];
  /** Bound (a): where the request goes, served only when it isn't one of the job's sites. */
  recipient?: { host: string; path: string };
  answers: Answer[];
}

/**
 * Read and search: a mistake there sends nothing, so "Always" is offered. Every answer that lets an act go ahead is
 * signed by the device, "Just this" included, so a held act never goes on the server's word for what the person tapped;
 * a refusal moves nothing and isn't.
 */
const READ: Answer[] = [
  { id: "just_this", signed: true },
  { id: "for_this_job", signed: true },
  { id: "always", signed: true },
  { id: "not_this", signed: false },
];

/** Change, send and data leaving: never "Always", which would outlive the job and stand behind no signed intent. */
const SENDS: Answer[] = [
  { id: "just_this", signed: true },
  { id: "for_this_job", signed: true },
  { id: "not_this", signed: false },
];

/** Past the job: carrying on goes past KIFF's guard total, so the device signs it. */
const PAST: Answer[] = [
  { id: "carry_on", signed: true },
  { id: "stop", signed: false },
];

/** The answers each category's ask has. Sign-in and money have none: they're the person's. */
export const ANSWERS: Record<Category, Answer[]> = { 1: READ, 2: READ, 3: SENDS, 4: SENDS, 5: [], 6: SENDS, 7: [] };

function categoryOf(v: unknown): Category | undefined {
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 7 ? (v as Category) : undefined;
}

function text(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
}

function hostOf(v: unknown): string | undefined {
  const h = text(v)?.toLowerCase();
  return h && /^[a-z0-9.-]+$/.test(h) ? h : undefined;
}

const copy = (a: Answer[]) => a.map((x) => ({ ...x }));

/** What a held act is served as. */
export function serveAsk(act: Act): Served {
  const { category, ...rest } = decide(act);
  return category === undefined ? rest : { ...rest, category: CATEGORY_IDS[category] };
}

/** What's served, with the category still KIFF's number. */
type Decided = Omit<Served, "category"> & { category?: Category };

function decide(act: Act): Decided {
  const known = categoryOf(act.category);
  const site = text(act.site);
  const base = { ...(known ? { category: known } : {}), ...(site ? { site } : {}) };

  if (act.outcome === "refused") return { kind: "refused_outside_job", ...base, answers: [] };
  if (act.watched !== true) return { kind: "nobody_there", ...base, answers: [] };

  const handed: Decided = { kind: "handed", ...base, answers: [] };
  if (!known || !site || known === 5 || known === 7) return handed;

  const req = act.request ?? {};
  const method = typeof req.method === "string" ? req.method.toUpperCase() : undefined;
  const raw = req.fields === undefined ? [] : req.fields;
  if (!Array.isArray(raw)) return handed;
  const fields: { name: string; value: string }[] = [];
  for (const f of raw as Field[]) {
    if (typeof f !== "object" || f === null) return handed;
    const name = typeof f.name === "string" ? f.name : "";
    if (f.mark !== "plain" || typeof f.value !== "string") return handed;
    fields.push({ name, value: maskSecrets(f.value, name, SECRET) });
  }

  // When signals disagree the stricter category wins: a read or search that isn't a GET is served as a send.
  let category: Category = known;
  if (category === 1 && method !== undefined && method !== "GET" && method !== "HEAD") category = 4;
  if (category === 2 && method !== "GET") category = 4;

  const host = hostOf(req.action?.host);
  if (!host) return { ...handed, category };

  if (act.outcome === "past_the_job") return { kind: "past_the_job", category, site, answers: copy(PAST) };

  const sites = Array.isArray(act.job_sites) ? act.job_sites.map(hostOf).filter((h): h is string => !!h) : [];
  const served: Decided = { kind: "ask", category, site, answers: copy(ANSWERS[category]) };
  if (fields.length) served.fields = fields;
  if (!sites.includes(host)) {
    const path = text(req.action?.path);
    served.recipient = { host, path: path && path.startsWith("/") ? path : "/" };
  }
  return served;
}
