import type { Run, SessionEvent, VersionState } from "./agents.js";
import type { Knob } from "./knob.js";
import type { Rule } from "./home.js";
import { amountWords, type ActivityCall, activityMatches } from "./activity.js";
import { vendorName } from "./steps.js";
import { type Lang, plural, wordsIn } from "./words/index.js";
import { type Fetch } from "./kiff.js";
import { type Way, wayFields, wayOf } from "./browse.js";

export interface GrantView {
  id: string; vendor?: string; status: string; status_words?: string; signed_in?: boolean; entry?: string;
  /** The day the connection was asked for (YYYY-MM-DD), as planque says it. */
  since?: string;
  /** Who holds the sign-in, as planque says: the connection provider, or planque itself (kiff/planque#87). */
  custody?: "provider" | "planque" | "chrome";
  /** The app's sign-in was set up on the owner's pick, not by an operator. */
  on_demand?: boolean;
  /** planque's provider for the connection: `browser` for a browser grant (kiff/planque#86). */
  provider?: string;
  /** A managed connection's vendor account, as the provider names it, and its mode in planque's words ("Live", "Test", ...). */
  account_name?: string; mode_words?: string;
  request: { agent: string; server?: string; tools?: Array<{ tool: string; name?: string; title?: string; setup_reads?: boolean }>;
    /** A browser grant's limits, as the owner approved them (kiff/planque#86): its sites, and `driver: "extension"` for their own Chrome. */
    browser?: { sites?: string[]; driver?: string; chrome_name?: string; look?: boolean } };
  /**
   * A browser grant's sites that refused planque's hosted browser (a captcha, a bot check, an access-denied or empty page),
   * as planque reports them, until the site's own permission is recorded. Absent: none, or an older planque.
   */
  browser_refused?: Array<{ site?: unknown; at?: unknown; why?: unknown }>;
  /** The connection's tools as KIFF names them, once planque has connected them: the Card's actions. */
  tools?: string[];
  /**
   * How planque signs a signed-out connection in again: `same`, on the same vendor account, or `fresh`, a new sign-in
   * that can't be compared with the old one, which brings back every connection signed out on that account. Absent: same.
   */
  reconnect?: "same" | "fresh";
  /**
   * Why planque signed the connection out, as its code: `refresh_refused` (the vendor stopped taking the sign-in),
   * `reused_sign_in_gone` (a connection it shared a sign-in with was removed), `no_refresh_token` (it really ran out).
   * Absent: an older planque, or a connection signed out before planque kept it.
   */
  signed_out_cause?: string;
  /** The tafs on the connection, by their names, as planque reads them. */
  used_by?: string[];
  /**
   * The account's other live grants on this connection's sign-in, as planque's removal works them out (pending ones
   * included), each with its taf: `[]` when none, absent when planque couldn't read them, which counts as shared.
   */
  shares_sign_in?: Array<{ grant: string; agent?: string; taf?: string }>;
  /** The owner's approval of the connection, as planque keeps it: when it was approved (RFC 3339). */
  approval?: { approved_at?: string };
}

/** How long after its approval a connection is never offered as unused: the Card that uses it may still be on its way. */
export const JUST_APPROVED_MS = 3600_000;

/** One line on who holds a connection's sign-in, for the apps to draw as it comes; none when planque doesn't say. */
export function custodyWords(custody: GrantView["custody"], lang: Lang = "en"): string | undefined {
  const w = wordsIn(lang);
  switch (custody) {
    // In the owner's words: who keeps it (a third party, said plainly), never an internal service ("the connection service").
    case "provider": return w.setup_custody_provider;
    case "planque": return w.setup_custody_planque;
    // The owner's own Chrome keeps its sign-ins, held by neither planque nor a provider: said as that, never "kept by tafs".
    case "chrome": return w.setup_custody_chrome;
    default: return undefined;
  }
}

/** Which vendor account a connection works in, and in which mode, one line as planque words them; none when it says neither. */
export function accountWords(g: Pick<GrantView, "account_name" | "mode_words">): string | undefined {
  // The account's name is the vendor's: one line, at most 60 characters, so it can't crowd the sheet.
  const line = (s: unknown, max: number) => {
    const t = typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "";
    const chars = [...t];
    return chars.length > max ? chars.slice(0, max - 1).join("").trimEnd() + "…" : t;
  };
  const parts = [line(g.account_name, 60), line(g.mode_words, 120)].filter(Boolean);
  return parts.length ? parts.join(" · ") : undefined;
}

/**
 * A browser connection's own sign-in (kiff/planque#86, step 4): the owner signs in to a site themselves, in planque's live
 * view, which the apps open as it comes. Offered on a connected browser grant only; the apps show these words and keep none.
 */
export function siteSignIn(lang: Lang = "en"): { title: string; words: string } {
  const w = wordsIn(lang);
  return { title: w.setup_site_sign_in_title, words: w.setup_site_sign_in_words };
}

/** The phone signs this read; tafs cloud forwards the proof unchanged and signs nothing. */
export async function setupGrants(base: string, tenant: string, proof: string, net: Fetch = fetch): Promise<GrantView[]> {
  if (!proof || proof.length > 4096) throw new Error("Connect this device to read its connected apps");
  // Never followed: a redirect would carry the phone's signature to wherever planque's answer pointed.
  const res = await net(`${base.replace(/\/$/, "")}/v1/accounts/${encodeURIComponent(tenant)}/grants`, {
    headers: { accept: "application/json", "Planque-Device-Signature": proof }, redirect: "manual",
  });
  if (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400)) throw new Error("Connected apps could not be read (planque redirected); try again");
  if (!res.ok) throw new Error("Connected apps could not be read; try again");
  const out = await res.json() as { grants?: GrantView[] };
  if (!Array.isArray(out.grants)) throw new Error("Connected apps returned an unreadable list");
  return out.grants;
}

/** App names are resolved here. Server ids never become labels on either phone. */
export function appDisplayName(grant: GrantView, lang: Lang = "en"): string {
  const vendor = grant.vendor ?? "";
  // A browser connection is its sites, as the owner granted them: a host, lowercase and letter for letter, never
  // title-cased as if it were an app's name ("Dx7….Lambda Url.Eu West 1.On.Aws", 30 Nov).
  if (grant.provider === "browser") {
    const sites = (grant.request.browser?.sites ?? []).filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim().toLowerCase());
    if (sites.length) return sites.join(", ");
    if (vendor.trim()) return vendor.trim().toLowerCase();
  }
  if (/[A-Z]/.test(vendor) && !/[-_]mcp(?:[-_]|$)/i.test(vendor)) return vendor;
  const fromHost = vendorName(grant.request.server);
  if (fromHost) return fromHost;
  const name = vendor.replace(/(?:[-_ ]mcp(?:[-_ ]server)?|[-_ ]server)$/i, "").replace(/[_-]+/g, " ").trim();
  return name ? name.replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : wordsIn(lang).setup_connected_app;
}

/** Counts cover the whole seven-day interval, or explicitly say it could not be read in full. */
export async function appCalls(token: string, agent: string, now: Date, net: Fetch, base: string): Promise<{ calls: ActivityCall[]; complete: boolean }> {
  const calls: ActivityCall[] = [];
  const cutoff = now.getTime() - 7 * 86400_000;
  try {
    for (let offset = 0; offset < 10000; offset += 100) {
      const q = new URLSearchParams({ actor: agent, limit: "100", offset: String(offset) });
      const res = await net(`${base}/v1/me/activity?${q}`, { headers: { authorization: `Bearer ${token}`, accept: "application/json" } });
      if (!res.ok) return { calls, complete: false };
      const page = await res.json() as { calls?: ActivityCall[]; shown?: number };
      if (!Array.isArray(page.calls)) return { calls, complete: false };
      calls.push(...page.calls.filter((c) => c.actor_id === agent && Date.parse(c.created_at) >= cutoff));
      if (page.calls.length < 100 || offset + page.calls.length >= (page.shown ?? Infinity) || page.calls.some((c) => Date.parse(c.created_at) < cutoff)) return { calls, complete: true };
    }
  } catch { return { calls, complete: false }; }
  return { calls, complete: false };
}

/** Each rule's limits as whole lines in the person's language; its window words come with the rule (summary, by lang). */
function limitsOf(rules: Rule[], lang: Lang): string[] {
  const w = wordsIn(lang);
  return rules.flatMap((r) => {
    if (r.count_per_window === 0) return [r.outside === "hold" ? w.setup_every_call_asks : w.setup_not_allowed];
    const money = (m: NonNullable<Rule["per_action"]>) => amountWords({ value: String(m.minor / 10 ** m.scale), unit: m.unit }) ?? "";
    return [r.per_action ? w.setup_per_action(money(r.per_action)) : undefined,
      // An amount then its window ("€50.00 a day"), in every language: the window's words are the language's.
      r.per_window ? `${money(r.per_window)} ${r.window_words.each}` : undefined,
      r.count_per_window !== null ? w.setup_calls_window(r.count_per_window, plural(lang, r.count_per_window), r.window_words.each) : undefined].filter((s): s is string => Boolean(s));
  });
}

/** A live tool call with no matching result. Never infer a running step from a finished call. */
export function runningTool(events: SessionEvent[], run: Run | undefined): string | undefined {
  if (run?.status !== "RUNNING") return;
  const active = new Map<string, string>();
  for (const e of events) {
    if (e.run !== run.id) continue;
    const b = e.body as { call_id?: string; tool?: string } | undefined;
    if (e.kind === "tool_call" && b?.call_id && b.tool) active.set(b.call_id, b.tool);
    if (e.kind === "tool_result" && b?.call_id) active.delete(b.call_id);
  }
  return [...active.values()].at(-1);
}

export interface SetupView {
  connections: Array<{ id: string; name: string; status: string; status_words: string; reconnect: boolean; fresh?: boolean; signed_out_cause?: string; action_count: number; action_words: string;
    actions: Array<{ name: string; title: string; limits: string[]; steps: number[]; step_words: string }>;
    /** With no saved workflow, the line the app's sheet shows under its own Workflow heading, once. */
    workflow_words?: string;
    /** A connected browser connection's sign-in to a site (kiff/planque#86): the action's title and its line. */
    site_sign_in?: { title: string; words: string };
    /** A browser connection's way (browse.ts): `cloud` or `chrome`, with its words, its paired Chrome's name and its sites. */
    way?: Way; way_words?: { title: string; line: string }; chrome_name?: string;
    /** Its sites; on a connected hosted-browser connection, each with its saved sign-in's health (sign-in-health.ts). */
    sites?: Array<{ site: string; health?: import("./sign-in-health.js").Health }>;
    /** In use (removalStops): the line the plain Remove access confirmation shows, saying what stops. */
    removal?: { words: string };
    workflow_steps: Array<{ number: number; label: string; words: string; running: boolean }>;
    steps: number[]; running: boolean; stats: { calls: number; done: number; held: number; words: string; complete: boolean; activity_query: string } }>;
  workflow: { title: string; summary: string; steps: Array<{ number: number; label: string; words: string; app?: string; grant?: string; running: boolean }>; running_step?: number };
  memory: { count: number; title: string; latest?: string };
  versions: { title: string; summary: string; live?: number; earlier: number };
}

/** All grouping, names, action/step mappings and counts are made once, at their source. */
/** A step's words that only repeat its label say nothing more: they're sent empty, so no app shows the title twice. */
function repeats(words: string, label: string): boolean {
  const plain = (t: string) => t.toLowerCase().replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim();
  return plain(words) === plain(label);
}

export function setupView(input: { agent: string; grants: GrantView[]; knob: Knob; rules: Rule[];
  notes: Array<{ content: string }>; versions: VersionState; calls: ActivityCall[]; now: Date; running?: string; statsComplete: boolean; lang?: Lang }): SetupView {
  const lang = input.lang ?? "en";
  const w = wordsIn(lang);
  const grants = input.grants.filter((g) => g.request.agent === input.agent && (["connected", "listed", "signed_in", "needs_reconnect"].includes(g.status) || (g.status === "pending" && g.signed_in === true)));
  const names = new Map(grants.map((g) => [g.id, appDisplayName(g, lang)]));
  // What Coach looked with while it set the taf up is the taf's own too where its Cards name it: a job of one read has no other tool.
  const carded = new Set(input.rules.map((r) => r.action));
  const own = (t: { name?: string; tool: string; setup_reads?: boolean }) => !t.setup_reads || carded.has(t.name || t.tool);
  const owners = new Map<string, string>();
  for (const g of grants) for (const t of ["connected", "needs_reconnect"].includes(g.status) ? g.request.tools ?? [] : []) if (own(t)) owners.set(t.name || t.tool, g.id);
  const steps = input.knob.what.filter((s) => s.id !== "what_ask").map((s) => {
    const grant = s.tool ? owners.get(s.tool) : undefined;
    return { number: s.step, label: s.label, words: repeats(s.words, s.label) ? "" : s.words, ...(grant ? { grant, app: names.get(grant) } : {}), running: Boolean(s.tool && s.tool === input.running) };
  });
  const cutoff = input.now.getTime() - 7 * 86400_000;
  const calls = input.calls.filter((c) => c.actor_id === input.agent && Date.parse(c.created_at) >= cutoff);
  const connections = grants.map((g) => {
    const actions = (["connected", "needs_reconnect"].includes(g.status) ? g.request.tools ?? [] : []).filter(own).map((t) => {
      const name = t.name || t.tool;
      const used = input.knob.what.filter((s) => s.tool === name);
      const limits = limitsOf(input.rules.filter((r) => r.action === name), lang);
      return { name, title: t.title || input.rules.find((r) => r.action === name)?.label || w.setup_app_action,
        limits: limits.length ? limits : [w.setup_see_card], steps: used.map((s) => s.step),
        // With no workflow, no action says anything: the app's own Workflow line does (kiff/tafs#469 item 2).
        step_words: !steps.length ? "" : used.length ? used.map((s) => w.setup_step(s.step)).join(" · ") : w.setup_not_used };
    });
    const tools = new Set(actions.map((a) => a.name));
    const ownCalls = calls.filter((c) => tools.has(c.action_name));
    const done = ownCalls.filter((c) => activityMatches(c, "done")).length;
    const held = ownCalls.filter((c) => activityMatches(c, "held")).length;
    return { id: g.id, name: names.get(g.id)!, status: g.status,
      status_words: g.status_words || ({ connected: w.setup_status_connected, listed: w.setup_status_listed, signed_in: w.setup_status_signed_in, needs_reconnect: w.setup_status_needs_reconnect, pending: w.setup_status_pending } as Record<string, string>)[g.status] || w.setup_status_unknown,
      reconnect: g.status === "needs_reconnect", ...(g.status === "needs_reconnect" && g.reconnect === "fresh" ? { fresh: true } : {}), ...(g.status === "needs_reconnect" && g.signed_out_cause ? { signed_out_cause: g.signed_out_cause } : {}), action_count: actions.length, ...(!steps.length && actions.length ? { workflow_words: w.setup_workflow_none } : {}),
      ...(custodyWords(g.custody, lang) ? { custody_words: custodyWords(g.custody, lang) } : {}), ...(g.on_demand === true ? { on_demand: true } : {}),
      ...(accountWords(g) ? { account_words: accountWords(g) } : {}),
      // A live view of the taf's browser is planque's hosted browser: the owner's own Chrome keeps its own sign-ins.
      ...(g.provider === "browser" && g.status === "connected" && wayOf(g) === "cloud" ? { site_sign_in: siteSignIn(lang) } : {}),
      ...wayFields(g, lang),
      // The one line that every app draws under the name: an app that waits says so there, and never reads as in.
      action_words: actions.length ? w.setup_actions(actions.length, plural(lang, actions.length)) : g.status === "pending" ? w.setup_status_pending : w.setup_choose_actions,
      actions, steps: steps.filter((s) => s.grant === g.id).map((s) => s.number), workflow_steps: steps.filter((s) => s.grant === g.id),
      running: Boolean(input.running && tools.has(input.running)),
      stats: { calls: ownCalls.length, done, held, complete: input.statsComplete,
        activity_query: new URLSearchParams({ tools: [...tools].join(","), from: new Date(cutoff).toISOString() }).toString(),
        words: input.statsComplete ? w.setup_stats(ownCalls.length, plural(lang, ownCalls.length), done, held) : w.setup_stats_incomplete } };
  });
  const live = input.versions.versions.find((v) => v.live)?.n;
  const earlier = input.versions.versions.filter((v) => live !== undefined && v.n < live).length;
  const apps = steps.map((s) => s.app).filter((s): s is string => Boolean(s));
  const order = apps.filter((app, i) => app !== apps[i - 1]);
  const running = steps.find((s) => s.running)?.number;
  // Every line in the app's language (docs/languages.md): the app shows them as they come.
  return { connections, workflow: { title: w.setup_workflow_title, summary: steps.length ? `${w.setup_workflow_steps(steps.length, plural(lang, steps.length))}${order.length ? ` · ${order.join(" → ")}` : ""}` : w.setup_workflow_none,
    steps, ...(running ? { running_step: running } : {}) },
    memory: { count: input.notes.length, title: w.setup_notes(input.notes.length, plural(lang, input.notes.length)), ...(input.notes[0] ? { latest: input.notes[0].content } : {}) },
    versions: { title: w.setup_versions_title, summary: live !== undefined ? w.setup_versions_live(live, earlier) : w.setup_versions_original, ...(live !== undefined ? { live } : {}), earlier } };
}

/**
 * What the plain Remove access stops, by connection: a connected one of the taf's whose tools its Cards
 * in force name (`inForce`: what the live version, or the taf before any version, runs under), and one a Card draft still
 * waiting for the owner names (`waiting`, undefined when it couldn't be read: no line for it then). A connection whose
 * tools aren't known has none. It only words the confirmation; nothing is removed or refused here.
 */
export function removalStops(grants: ReadonlyArray<GrantView>, agent: string, inForce: ReadonlySet<string>, waiting: ReadonlySet<string> | undefined): Map<string, { live: boolean; waiting: boolean }> {
  const out = new Map<string, { live: boolean; waiting: boolean }>();
  for (const g of grants) {
    if (g.request.agent !== agent || g.status !== "connected") continue;
    const names = (g.request.tools ?? []).filter((t) => t.name?.trim()).map((t) => t.name!.trim().toLowerCase());
    const live = names.some((n) => inForce.has(n));
    const wait = waiting !== undefined && names.some((n) => waiting.has(n));
    if (live || wait) out.set(g.id, { live, waiting: wait });
  }
  return out;
}

/**
 * The taf's connected connections that no version uses: none of their tools (setup reads aside) is named on a Card in
 * force for the taf's agent, on a version's draft, or on the open trial's draft (`used`, every one folded). A connection
 * whose tools aren't known is never called unused, nor one whose sign-in another live grant shares (planque's
 * `shares_sign_in`; absent counts as shared), nor one something waits
 * on (`waiting`: a run its sign-in holds; a held call is in `used` by its action). With `used` undefined (a read failed),
 * none is: it fails closed.
 * It only decides what the owner is offered to remove; nothing is removed here.
 */
export function unusedGrants(grants: ReadonlyArray<GrantView>, agent: string, used: ReadonlySet<string> | undefined, waiting: ReadonlySet<string> = new Set(), now?: Date): Set<string> {
  const out = new Set<string>();
  if (!used) return out;
  for (const g of grants) {
    if (g.request.agent !== agent || g.status !== "connected" || waiting.has(g.id)) continue;
    // Approved within the hour (a re-point's new connection, its Card not drafted or confirmed yet): never offered. An
    // approval time that doesn't read counts as just now.
    if (now && g.approval) {
      const at = Date.parse(g.approval.approved_at ?? "");
      if (Number.isNaN(at) || now.getTime() - at < JUST_APPROVED_MS) continue;
    }
    // A sign-in another live grant shares, any taf's, counts as used: planque keeps the sign-in for that grant, so
    // disconnecting this one wouldn't free it. Unknown (planque couldn't say) counts as shared.
    if (!Array.isArray(g.shares_sign_in) || g.shares_sign_in.length > 0) continue;
    // Its tools by their names in KIFF, as planque requested them; a connection holding setup reads only is never offered.
    const requested = g.request.tools ?? [];
    if (!requested.length || requested.some((t) => !t.name?.trim() && !t.setup_reads)) continue;
    const names = requested.filter((t) => !t.setup_reads).map((t) => t.name!.trim().toLowerCase());
    if (names.length && !names.some((n) => used.has(n))) out.add(g.id);
  }
  return out;
}

