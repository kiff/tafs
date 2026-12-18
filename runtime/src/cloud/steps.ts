/**
 * What Coach is doing, in a few words for the phone, from the tool it calls and
 * what it asked of it: "Checking your Stripe connection…", "Drafting the Card…".
 * Only these words reach the phone, never the call's arguments. Each is in the person's language.
 */
import { LONG_LINK_RUNS } from "./linkruns.js";
import { type Lang, wordsIn } from "./words/index.js";

/** Vendors' names for the hosts of their MCP servers, where the host alone doesn't say it well. */
const VENDORS: Record<string, string> = { "stripe.com": "Stripe", "shopify.com": "Shopify", "paypal.com": "PayPal", "hubspot.com": "HubSpot" };

/** The vendor's name from its MCP server's URL, or "" when the host doesn't name one (a cloud function's URL). */
/** Whether host is a function's or a cloud's own (a worker's address under `on.aws`): it names the cloud, never an app. */
export function cloudHost(host: string): boolean {
  return /(^|\.)(amazonaws\.com|on\.aws|cloudfunctions\.net|run\.app|vercel\.app|herokuapp\.com|workers\.dev|fly\.dev)$/.test(host.trim().toLowerCase());
}

export function vendorName(server: unknown): string {
  if (typeof server !== "string") return "";
  let host: string;
  try { host = new URL(server).hostname.toLowerCase(); } catch { return ""; }
  const labels = host.split(".");
  if (labels.length < 2 || /^\d+$/.test(labels.at(-1) ?? "")) return "";
  const site = labels.slice(-2).join(".");
  if (VENDORS[site]) return VENDORS[site]!;
  // A function's or a cloud's own URL names the cloud, not the vendor.
  if (cloudHost(host)) return "";
  const name = labels.at(-2) ?? "";
  return /^[a-z][a-z0-9-]{1,30}$/.test(name) ? name.charAt(0).toUpperCase() + name.slice(1) : "";
}

/**
 * A taf's tools through KIFF, by action, with KIFF's title for each: the title the vendor
 * gave the tool, as the taf's Cards carry it (`grants[].title`). The words a step says for
 * the call, never its name.
 */
export type ToolTitles = ReadonlyMap<string, string>;

/**
 * A step's words where only its tool is known (a finished run's steps, from its usage
 * records): the same words as while it went, without the "…". Undefined for a tool
 * nothing names: the app says it worked, and shows no tool name.
 */
export function stepWords(tool: string, titles: ToolTitles = new Map(), lang: Lang = "en"): string | undefined {
  return new Steps(titles, lang).call(tool, undefined)?.replace(/…$/, "");
}

/** A run's steps: it remembers which vendor each grant is with, from the requests it saw. */
/** The planque actions that connect, sign in or read an app; any other is a lookup (Steps.isLookup). */
const CONNECTING = new Set(["request", "status", "catalog", "tools", "read"]);

export class Steps {
  private vendors = new Map<string, string>();
  private asked = new Map<string, string>(); // call id → vendor, for a request whose grant id comes in its result
  private connections = new Map<string, string>(); // call id → its vendor ("" unknown), for each connection call
  private reads = new Set<string>(); // connection calls that read an app as Coach, while it sets up (setup_reads)
  private requests = new Set<string>(); // call ids of connection requests, to tell a connected app from a read
  private targets = new Map<string, string>(); // call id → what it connects (the request's server or description, or the grant)
  private planqueCalls = new Set<string>(); // call ids of connection calls whose answer may name a grant's app
  private entryNames = new Map<string, string>(); // a search entry's slug → the app's published name, from this run's catalog answers
  private apps = new Map<string, string>(); // grant id → the app's name as planque answered it ("Google Sheets")
  private keyApps = new Set<string>(); // apps planque's answers this run listed with a key path (how: key), folded
  private keyRequests = new Set<string>(); // call ids of connection requests by a key (api)
  private newConnections = new Set<string>(); // call ids of `request` calls: each asks for a connection of its own
  private connectedKeys = new Set<string>(); // grant ids this run's answers showed signed in or connected
  private lookups = new Set<string>(); // call ids of planque lookups: none connects, signs in or reads an app

  constructor(private readonly titles: ToolTitles = new Map(), private readonly lang: Lang = "en") {}

  /**
   * The words for a call, in the person's language: Coach's and the agents' own tools by what they do, a
   * tool through KIFF by KIFF's title for it. Undefined for a tool nothing names.
   */
  call(tool: string, input: unknown, callID?: string): string | undefined {
    const i = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    const w = wordsIn(this.lang);
    switch (tool) {
      case "show": return w.doing_show;
      case "taf_results": return w.doing_results;
      case "memory": return w.doing_memory;
      case "workspace": return w.doing_workspace;
      case "planque": {
        if (callID) this.planqueCalls.add(callID);
        if (callID && i.action === "request" && i.api) this.keyRequests.add(callID);
        // A reuse names the grant whose sign-in it uses: that's what it connects, and its app is that grant's.
        const reuse = i.action === "request" && typeof i.reuse === "string" && i.reuse ? i.reuse : undefined;
        const ofGrant = (g: unknown): string => typeof g === "string" ? this.apps.get(g) ?? this.vendors.get(g) ?? "" : "";
        const grant = ofGrant(i.grant);
        const api = i.api && typeof i.api === "object" ? (i.api as { url?: unknown }).url : undefined;
        // An app from search (`entry`, such as connector:composio:gmail): named by its app and keyed by its entry, so a refused
        // connect of it is cleared once a connect of the same entry goes through.
        const entry = i.action === "request" && typeof i.entry === "string" && i.entry ? i.entry : undefined;
        const asked = reuse ? ofGrant(reuse) : entry ? this.entryNames.get(entrySlug(entry)) ?? "" : vendorName(i.server ?? api);
        if (callID) this.connections.set(callID, i.action === "request" ? asked : grant);
        if (callID && i.action === "read") this.reads.add(callID);
        if (callID && i.action === "request") this.newConnections.add(callID);
        if (callID && !CONNECTING.has(String(i.action))) this.lookups.add(callID);
        const target = i.action === "request" ? i.server ?? api ?? entry ?? reuse : i.grant;
        // Setting a grant's tools that went through is Coach's corrected ask for that grant, whatever planque answers
        // (pending: the owner's approval comes next): an earlier refused tools call on it is past (14 Nov, 13:13 UTC:
        // "Coach couldn't connect the app yet" in red over a grant the owner had just approved).
        if (callID && i.action === "tools" && typeof i.grant === "string") this.requests.add(callID);
        if (callID && typeof target === "string" && target) this.targets.set(callID, target);
        switch (i.action) {
          case "request": {
            const vendor = asked;
            if (callID) { this.asked.set(callID, vendor); this.requests.add(callID); }
            const tools = Array.isArray(i.tools) && i.tools.length > 0;
            return tools ? w.doing_tools_for(vendor) : w.doing_connect_to(vendor);
          }
          case "status": return w.doing_check_connection(grant);
          case "catalog": return w.doing_catalog(grant);
          case "tools": return w.doing_choose_tools;
          case "read": return w.doing_read_account(grant);
          case "grants": return w.doing_grants;
          default: return w.doing_connection;
        }
      }
      case "kiff_draft": return w.doing_draft;
      case "kiff_card": return w.doing_card;
      case "kiff_pending": return w.doing_pending;
      case "tafs_state": return w.doing_tafs;
      case "taf_run": return w.doing_run;
      case "taf_check": return w.doing_check;
      case "taf_estimate": return w.doing_estimate;
      case "taf_offering": return w.doing_offering;
      case "web_read": return w.doing_web_read;
      case "taf_labels": return w.doing_labels;
      case "business_context": return w.doing_business;
      case "mission": case "mission_create": return w.doing_mission;
      case "taf_task": return w.doing_task;
      case "run_stop": return w.doing_stop;
      case "taf_pause": return w.doing_pause;
      case "version_try": return w.doing_trying;
      case "version_install": return w.doing_install;
      default: {
        const title = this.titles.get(tool)?.trim();
        return title ? w.doing_titled(title) : undefined;
      }
    }
  }

  /**
   * Why a connection call failed, in tafs cloud's own words, never the connection server's: its refusal is
   * about Coach's request, not the person's app. A step tafs makes only as a draft (planque's `draft_only`) says that
   * instead: nothing failed to connect, and finalizing or sending it is the owner's, in the app. Undefined for a call
   * that isn't a connection call.
   */
  connectionWhy(callID: unknown, text?: unknown, code?: unknown): string | undefined {
    if (typeof callID !== "string" || !this.connections.has(callID)) return undefined;
    const w = wordsIn(this.lang), vendor = this.connections.get(callID) ?? "";
    if (refusalKind(text, code) === "draft") return w.step_connection_why_draft(vendor);
    return this.readsNotSetUp(callID, text) ? w.step_reads_not_set_up(vendor) : w.step_connection_not_yet(vendor);
  }

  /**
   * Whether a read Coach makes as itself while it sets up (planque read, a setup_reads tool) was refused because KIFF holds no
   * Card for those reads: planque issues that Card when the owner approves the connection, and a slow sign-in can leave it
   * unissued while the connection itself works, and the Card ends a week after it's issued (KIFF's SetupReadsLife:
   * mandate_expired). That's no sign-in to do again, so the person is never told to (15 Nov, Stripe: "Coach couldn't
   * connect Stripe" and "sign in again" over a connection that had worked).
   */
  private readsNotSetUp(callID: string, text: unknown): boolean {
    if (!this.reads.has(callID)) return false;
    const said = typeof text === "string" ? text : JSON.stringify(text ?? "");
    return /\b(?:no_mandate_issued|mandate_not_covered|mandate_expired)\b/.test(said);
  }

  /**
   * Whether a read Coach makes as itself while it sets up was refused because KIFF holds it closed on Coach's reader Card
   * until the owner approves it again (KIFF's mandate_category_closed). The connection works: Coach asks for the read again
   * and shows that approval, which is the person's way forward, so the read is never "Coach couldn't connect" or "sign in
   * again" under its own card (the Refunds desk, 14 Dec: a Stripe field read on a new sign-in).
   */
  closedRead(callID: unknown, text: unknown): boolean {
    if (typeof callID !== "string" || !this.reads.has(callID)) return false;
    const said = typeof text === "string" ? text : JSON.stringify(text ?? "");
    return /\bmandate_category_closed\b/.test(said);
  }

  /**
   * A refused connection call's two lines for the person, in tafs cloud's words: the server's reason, scrubbed
   * for the person (`shownWhy`), and what to do next. With what it connects (`key`: the request's server or
   * description, or the grant), so two apps whose names aren't known stay apart. Undefined for a call that isn't
   * a connection call.
   */
  connectionRefusal(callID: unknown, text: unknown, code?: unknown): { vendor: string; key?: string; reason?: string; next: string } | undefined {
    if (typeof callID !== "string" || !this.connections.has(callID)) return undefined;
    // A guard on the order of Coach's own steps ("read the app's tool catalog before selecting this action") is about how
    // Coach asked, never the person's app: Coach reads it and goes on, and the person is shown neither its words nor a
    // way forward that isn't theirs to take (go-to-market job 3, 13 Nov).
    if (coachGuard(code)) return undefined;
    const vendor = this.connections.get(callID) ?? "";
    const key = this.targets.get(callID);
    const w = wordsIn(this.lang);
    // Coach's own reads weren't set up in KIFF: the app is connected, and Coach goes on without reading it first.
    if (this.readsNotSetUp(callID, text)) return { vendor, ...(key ? { key } : {}), reason: w.step_reads_why(vendor), next: w.step_reads_next(vendor) };
    // KIFF held no credits for the app's browser session (planque's browser_credits): the way forward is the account's plan
    // or credits, never the app's sign-in. Read by planque's code and KIFF's own `why`; one it doesn't name is a wait.
    if (refusalCode(code) === "browser_credits") {
      const why = creditsWhy(text);
      const next = why === "no_plan" ? w.cr_w_no_plan : why === "credits_used_up" ? w.push_waiting_used
        : why === "limit_reached" ? w.push_waiting_limit : w.step_connection_next_later(vendor);
      return { vendor, ...(key ? { key } : {}), ...(why === undefined || why === "unavailable" ? { reason: w.step_connection_why_later(vendor) } : {}), next };
    }
    // The person's two lines are tafs cloud's, by the refusal's kind, never the server's words (go-to-market bar, 13 Nov:
    // no raw error from planque, KIFF or a vendor reaches the person). Those stay for Coach and the log (keepWhy).
    const kind = refusalKind(text, code);
    const reason = kind === "cant" ? w.step_connection_why_cant(vendor)
      // tafs doesn't serve the step: the app refused nothing, so the line never says the app doesn't allow it.
      : kind === "not_served" ? w.step_connection_why_not_served(vendor)
      // A draft's line is the step's own already (connectionWhy), so it isn't said twice.
      : kind === "later" ? w.step_connection_why_later(vendor)
      : kind === "sign_in" ? w.step_connection_why_sign_in(vendor)
      : undefined;
    // The way forward is one the app has (go-to-market job 3: a sign-in refused for LinkedIn offered "its key instead", and
    // LinkedIn has no key): what it can do instead when it lacks the access; again later when it didn't answer; a key's when
    // planque listed the app with one this run; the same again for a key request that was refused; else signing in again.
    const next = kind === "cant" || kind === "not_served" ? w.step_connection_next_cant(vendor)
      : kind === "draft" ? w.step_connection_next_draft(vendor)
      : kind === "later" ? w.step_connection_next_later(vendor)
      : this.keyRequests.has(callID) ? w.step_connection_next_again(vendor)
      : vendor && this.keyApps.has(foldApp(vendor)) ? w.step_connection_next(vendor)
      : w.step_connection_next_sign_in(vendor);
    return { vendor, ...(key ? { key } : {}), ...(reason ? { reason } : {}), next };
  }

  /**
   * What any connection call went through for, once planque's answer shows its connection signed in or connected
   * (`signed_in`, `listed`, `connected`): earlier refusals for the same are past, so "Coach couldn't connect" never stands
   * under "signed in". A call whose answer shows any other state (failed, pending) clears nothing.
   */
  connectedBy(callID: unknown, text: unknown): { vendor: string; key?: string } | undefined {
    if (typeof callID !== "string" || !this.connections.has(callID)) return undefined;
    const said = typeof text === "string" ? text : JSON.stringify(text ?? "");
    if (!/"status"\s*:\s*"(signed_in|listed|connected)"/.test(said)) return undefined;
    const vendor = this.connections.get(callID) ?? "";
    const key = this.targets.get(callID);
    if (!vendor && !key) return undefined;
    return { vendor, ...(key ? { key } : {}) };
  }

  /**
   * Keeps the grants an answer shows signed in or connected, each by its own entry (`{"id": "grt_…", "status": "signed_in"}`,
   * `listed` or `connected`), so a later refusal of a call on one of them isn't said as a connection that failed
   * (connectedBefore). An answer that lists other grants beside it (an expired one) marks only those whose own status says
   * so, and an answer with no id marks the call's own grant (`c.key`) only when its own status does. By grant, never by the
   * app's name: a second grant of the same app hasn't signed in.
   */
  markConnected(c: { key?: string }, text: unknown): void {
    const ok = (v: unknown) => v === "signed_in" || v === "listed" || v === "connected";
    let doc: unknown;
    try {
      doc = typeof text === "string" ? JSON.parse(text) : text;
    } catch {
      return;
    }
    if (doc && typeof doc === "object" && !Array.isArray(doc) && c.key && /^grt_/.test(c.key)) {
      const top = doc as Record<string, unknown>;
      if (top.id === undefined && ok(top.status)) this.connectedKeys.add(c.key);
    }
    const walk = (v: unknown, depth: number): void => {
      if (depth > 6 || !v || typeof v !== "object") return;
      if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
      const o = v as Record<string, unknown>;
      if (typeof o.id === "string" && /^grt_[A-Za-z0-9_-]{1,64}$/.test(o.id) && ok(o.status)) this.connectedKeys.add(o.id);
      for (const x of Object.values(o)) walk(x, depth + 1);
    };
    walk(doc, 0);
  }

  /**
   * Whether a refused connection call on a grant (its status, tools, catalog or a read; never a request) is on an app this run's
   * answers already showed signed in or connected, and its refusal
   * isn't one whose own line is true after that (the app doesn't allow it, tafs doesn't serve the step, a draft, Coach's
   * reads not set up). Then "Coach couldn't connect" and "sign in again" would stand under a sign-in that worked (the OPPO
   * test, 5 Dec: "Coach couldn't connect" after a good sign-in): the call ends not made, and its reason is kept for Coach,
   * which tries again or says what happened.
   */
  connectedBefore(callID: unknown, text?: unknown, code?: unknown): boolean {
    // A request, a reuse of a connected grant's sign-in included, asks for a connection of its own: its refusal is the person's.
    if (typeof callID !== "string" || !this.connections.has(callID) || this.newConnections.has(callID)) return false;
    const key = this.targets.get(callID);
    if (key === undefined || !this.connectedKeys.has(key) || this.readsNotSetUp(callID, text)) return false;
    const kind = refusalKind(text, code);
    return kind !== "cant" && kind !== "not_served" && kind !== "draft";
  }

  /**
   * Whether a refused planque call is a lookup: an action other than a request, a grant's status, its catalog, its tools or
   * a read: search, events, guide, describe (a key API's operations), grants, and withdraw (taking back tools the owner
   * declined). None of them signs in or connects an app, and tafs cloud keeps no app or grant for them, so their refusal
   * is Coach's to handle, never the person's:
   * "Coach couldn't connect the app yet" and "sign in again" would stand over a connection nothing was wrong with (the
   * Refunds desk test, 13 Dec: three such steps in red after the owner's approval of a reused Stripe sign-in).
   */
  isLookup(callID: unknown): boolean {
    return typeof callID === "string" && this.lookups.has(callID);
  }

  /** Whether a call is a connection call (planque) of this run. */
  isConnection(callID: string): boolean {
    return this.connections.has(callID);
  }

  /** What a connection call connects: a request's server, description, entry or reused grant, or the grant it's on. */
  targetOf(callID: string): string | undefined {
    return this.targets.get(callID);
  }

  /** What a connection request was for, once it went through: earlier refusals for the same are past. */
  requestTarget(callID: unknown): { vendor: string; key?: string } | undefined {
    if (typeof callID !== "string" || !this.requests.has(callID)) return undefined;
    const key = this.targets.get(callID);
    return { vendor: this.connections.get(callID) ?? "", ...(key ? { key } : {}) };
  }

  /**
   * The app a grant connects, as the person knows it ("Google Sheets"): planque's name for it in its answer to
   * a connection call of this run. Undefined when no answer named it.
   */
  appOf(grant: unknown): string | undefined {
    return typeof grant === "string" ? this.apps.get(grant) : undefined;
  }

  /** A call's result: a request's grant id, so later steps on that grant name its vendor. */
  result(callID: unknown, text: unknown): void {
    if (typeof callID !== "string" || typeof text !== "string") return;
    if (this.planqueCalls.delete(callID)) {
      for (const [slug, name] of entryNamesIn(text)) this.entryNames.set(slug, name);
      const app = appNamed(text);
      if (app) {
        this.apps.set(app.grant, app.name);
        // A request named from its entry's slug ("Googlesheets") is the app's published name once planque answers.
        if (this.requests.has(callID)) this.connections.set(callID, app.name);
      }
      for (const v of keyAppsIn(text)) this.keyApps.add(v);
    }
    const vendor = this.asked.get(callID);
    if (vendor === undefined) return;
    this.asked.delete(callID);
    const grant = /\bgrt_[A-Za-z0-9_-]{6,64}\b/.exec(text)?.[0];
    if (grant && vendor) this.vendors.set(grant, vendor);
  }
}


/**
 * Why a step failed, in one line the owner can read, from what the tool answered
 * (kiff/tafs#476, gap 9): the words after a service's "answered NNN:", the first line only,
 * with anything that could be a secret or a person's own left out, at most 160 characters.
 * Undefined when nothing readable is left: the app then says only that the step failed.
 *
 * The line goes to everyone who reads the taf's thread and is kept for 30 days, so what's
 * scrubbed is wide: emails, URLs, Bearer and Basic credentials, UUIDs, long runs of digits (a
 * card number, an account number), tokens that mix letters and digits (keys, JWTs, ids of any
 * prefix), long hashes, snake_case codes, and the name of the service that relayed the call.
 */
export function whyOf(text: unknown): string | undefined {
  if (typeof text !== "string") return undefined;
  let line = text.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  line = line.replace(/^(?:planque|kiff|tafs cloud|the (?:vendor|provider|tool)) answered \d{3}:\s*/i, "");
  // The connection's own "Refused by planque:": the step already reads as refused, and the relay's name never shows.
  line = line.replace(/^refused by planque:\s*/i, "");
  line = line
    // A run too long to read in time (linkruns.ts) is left out whole: no word is that long.
    .replace(LONG_LINK_RUNS, "it")
    // A person's email, a URL (with whatever it carries), a credential and what follows it.
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "it")
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "it")
    .replace(/\b(?:bearer|basic)\s+\S+/gi, "it")
    // A token: 16 or more characters that mix letters and digits (a key, a JWT, a UUID, an id
    // of any prefix), with _, - and . allowed inside; then a UUID of digits alone, a long run
    // of digits (spaces or dashes inside), a long hash, and a service's short id with its prefix.
    .replace(/\b(?=[A-Za-z0-9_.-]*[A-Za-z])(?=[A-Za-z0-9_.-]*\d)[A-Za-z0-9][A-Za-z0-9_.-]{15,}\b/g, "it")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "it")
    .replace(/\b\d(?:[ -]?\d){11,}\b/g, "it")
    .replace(/\b[0-9a-f]{16,}\b/gi, "it")
    .replace(/\b[a-z]{1,5}_(?=[A-Za-z0-9]*[A-Z0-9])[A-Za-z0-9]{4,}\b/g, "it")
    // An id in quotes is still an id; then a thing's name that says what a left-out id was ("No such
    // payment_intent: 'pi_…'"), kept in words, never taken for a code; and the id that only repeated it.
    .replace(/(["'‘“])it(["'’”])/g, "it")
    .replace(/\b(no such\s+)([a-z]+(?:_[a-z]+)+)\b/gi, (_, lead: string, name: string) => lead + name.replace(/_/g, " "))
    .replace(/\b([a-z]+(?:_[a-z]+)+)(?=:\s*it\b)/g, (name: string) => name.replace(/_/g, " "))
    .replace(/\b(no such(?:\s+[a-z]+)+?):\s*it\b/gi, "$1")
    // A code, with its label; and the service that relayed the call, which the owner never sees.
    .replace(/\b(?:code|error|status|reason)\s+[a-z]+(?:_[a-z]+)+\b/g, "")
    .replace(/\b[a-z]+(?:_[a-z]+)+\b/g, "")
    // "planque's" reads as KIFF's to the person (the owner's Chrome refusing a step "as not planque's"), never a bare "'s".
    .replace(/\bplanque['’]s\b/gi, "KIFF's")
    // "connected to planque", "refused by planque": the word before the name goes with it, never a bare "to" left behind.
    .replace(/\b(?:to|by|from|with|in|on|at)\s+planque\b/gi, "")
    .replace(/\bplanque\b/gi, "")
    // What's left of a bracket that held only ids and codes, KIFF's outcome label with its codes gone ("(blocked:)"
    // from "(blocked: mandate_limit_reached)"), and doubled "it"s.
    .replace(/\(\s*(?:(?:[a-z]+\s+)?it[\s,]*)*\)/g, "").replace(/\(\s*[a-z]+\s*:[\s,]*\)/g, "").replace(/,\s*(?=[).;])/g, "").replace(/\(\s*\)/g, "")
    .replace(/\bit(?:\s+it)+\b/g, "it")
    .replace(/\s{2,}/g, " ").replace(/\s+([,.;:)])/g, "$1").trim();
  // Past 160 characters, the reason ends where a sentence or clause of it does, whole, when one ends far enough in
  // (a refusal's first sentence says why, the next how to go on, sometimes after a colon: "…on the shop's page: ask the
  // owner…"); else at a word, with "…".
  if (line.length > 160) {
    const end = Math.max(line.lastIndexOf(". ", 159), line.lastIndexOf("; ", 159), line.lastIndexOf(": ", 159));
    line = end >= 60 ? line.slice(0, end + 1).replace(/[;:]$/, ".") : `${line.slice(0, 159).replace(/\s+\S*$/, "")}…`;
  }
  line = line.replace(/[\s,;:]+$/, "");
  return /[A-Za-z]{3,}/.test(line.replace(/\bit\b/g, "")) ? line : undefined;
}

/**
 * The connection server's reason as the person reads it ("Why: …"): `whyOf`, then any host name (with its path)
 * and any phone number left out too. The server can quote the description it read, which a third party writes,
 * and shown in tafs's voice a bare "evil.example" or a number to call would read as tafs's own advice. Coach
 * still reads the reason with `whyOf` alone, as data.
 */
export function shownWhy(text: unknown): string | undefined {
  const line = whyOf(text);
  if (!line) return undefined;
  const shown = line
    .replace(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b(?:\/\S*)?/gi, "it")
    .replace(/\+?\d[\d\s().-]{7,}\d/g, "it")
    .replace(/\bit(?:\s+it)+\b/g, "it").replace(/\s{2,}/g, " ").trim();
  return /[A-Za-z]{3,}/.test(shown.replace(/\bit\b/g, "")) ? shown : undefined;
}

/**
 * KIFF's own refusal of a trial's call that, outside the trial, would ask the owner first (kiff/cloud trial_cards.go): a
 * trial never waits on anyone, so KIFF refuses it unsent, with this reason alone. Read from structure only:
 * - the call's state, `refused`, which only KIFF's gateway gives (a tool's or a page's answer can't set it);
 * - and KIFF's fixed refusal form at the very start of its text, "Refused by KIFF (blocked: trial_would_ask).", the same
 *   in every language (gateway result.go refusalMessage).
 * The code anywhere else in a call's text, such as a tool's own error that mentions it, is never read.
 */
const TRIAL_WOULD_ASK = /^Refused by KIFF \(blocked: trial_would_ask\)\./;

/** Whether a call's error is KIFF's own trial_would_ask refusal: its state is KIFF's `refused`, its text starts in KIFF's form. */
export function trialWouldAsk(text: unknown, state: unknown): boolean {
  return state === "refused" && typeof text === "string" && TRIAL_WOULD_ASK.test(text);
}

/**
 * planque's code for a step refused because the person's paired Chrome isn't connected (planque chrome_call.go
 * chromeOfflineWhy), with nothing sent: the call's code, which KIFF's gateway passes on only for a planque connection's
 * own refusal (gateway result.go connectionRefusal). The step then says tafs cloud's line, never planque's.
 */
export const CHROME_OFFLINE = "chrome_offline";

/** A failed step as the apps draw it: `failed`, and `why` when the tool said something readable. */
export function failedStep(text: unknown): { failed: true; why?: string } {
  const why = whyOf(text);
  return { failed: true, ...(why ? { why } : {}) };
}

/** Where a run's failed steps' reasons are kept for its thread, by tenant and run (30 days, as the run is). */
export const stepWhyKey = (tenant: string, run: string) => `${tenant}#step-why#${run}`;
export const STEP_WHY_KEPT_MS = 30 * 24 * 3600_000;
/** The most reasons kept for one run: the last ones, which are the thread's most recent. */
export const STEP_WHYS_KEPT = 50;

/** The reasons a run's failed steps had, as the stream saw them, each with its call and tool, in order. */
/**
 * A connection step keeps the server's own reason too (`refusal`), for Coach and the log. A refused connection
 * also keeps the person's two lines (`refused`: the reason and what to do next, in tafs cloud's words) with its
 * vendor, until a request for that vendor goes through in the same run (`resolved`).
 */
export type StepWhys = Array<{ call: string; tool: string; why: string; refusal?: string;
  refused?: { vendor: string; key?: string; reason?: string; next: string }; resolved?: true;
  /** Refused for how Coach wrote the call (coachGuard): not made, never a failure, on every read as in the stream. */
  not_made?: true;
  /** Kept since coachGuard went by codes alone: its `refusal` is never read by its words (keptCoachGuard). */
  v?: 2;
  /** A trial's step that would ask the owner first (trialWouldAsk): not made, with its `why` shown, never red. */
  would_ask?: true }>;

/**
 * Whether a request that went through connects what a kept refusal was for: the same server, description or
 * grant (`key`), or, where either has none, the same vendor by a name that's known (two unknown ones never match).
 */
export function connectsRefused(refused: { vendor: string; key?: string }, through: { vendor: string; key?: string }): boolean {
  if (refused.key && through.key) return refused.key === through.key || (refused.vendor !== "" && refused.vendor === through.vendor);
  return refused.vendor !== "" && refused.vendor === through.vendor;
}

/** What a message says of a connection its work had refused and that wasn't connected since: tafs cloud's words, shown as they are. */
export type Refused = { words: string; why?: string; next: string };

/**
 * Gives failed steps their reasons, each to the first failed step of its tool in order: the
 * stored thread has only each call's tool and that it failed, and the reasons were kept as
 * the run streamed. `whys` is consumed, so a run's parts share one list. A failed step says
 * `failed` as the stream's `step` does, with `why` when the tool said something readable.
 */
/**
 * A step Coach retried and that later went through isn't shown to the owner as failed
 * (recipe 3): a failed call followed by a real retry, the same tool with
 * the same input (kiff/agents' `input_hash` on the usage record), is dropped, and the
 * retry's outcome stands, done or failed again. A later call of the same tool with other
 * input is other work, and keeps its own step: a reminder to B says nothing about A's. A
 * record with no digest (from before kiff/agents wrote one) folds nothing.
 */
export function foldRetried<T extends { tool: string; error?: true; inputHash?: string }>(steps: T[]): T[] {
  return steps.filter((s, i) => !s.error || !steps.slice(i + 1).some((later) =>
    later.tool === s.tool && ((s.inputHash && later.inputHash === s.inputHash) || (s.tool === CONNECTION_TOOL && !later.error))));
}

/**
 * Coach's connection tool. A failed connection call that a later one went past is Coach correcting its own
 * request (the connection server refused its shape, say), never the person's app failing: it isn't shown.
 */
export const CONNECTION_TOOL = "planque";

/**
 * Coach's own card tool. Its error is kiff/agents refusing the card as Coach wrote it (a field the card doesn't take, an
 * answer it can't carry): nothing was shown or made, and Coach writes it again. Not made, never a failed step in red
 * (customer zero, 2 Dec: "1 step, 1 failed" on the result card sent with `taf.job`, sent again right after).
 */
export const OWN_CARD_TOOL = "show";
/** KIFF's read of a taf's live Cards: a read for Coach, which makes and sends nothing. */
export const CARD_READ_TOOL = "kiff_card";

export function attachWhys<T extends { tool: string; error?: true }>(steps: T[], whys: StepWhys): Array<T & { failed?: true; why?: string; refused?: Refused; not_made?: true }> {
  return steps.map((s) => {
    if (!s.error) return s;
    const i = whys.findIndex((w) => w.tool === s.tool);
    const kept = i >= 0 ? whys.splice(i, 1)[0]! : undefined;
    // A trial's step that would ask the owner first: not done, as the stream said, and its line says why, never red.
    if (kept?.would_ask) { const { error: _e, ...rest } = s; return { ...(rest as T), not_made: true as const, why: kept.why }; }
    // Refused for how Coach wrote it: not made, as the stream said, never red. A run kept before coachGuard went by codes (no
    // `v`) may have no `not_made` while it kept the server's reason (`refusal`): read by its words, as then (19 Nov, the
    // Pipedrive and Moneybird turns that still showed red in the history after the stream stopped showing it). A step kept
    // since says `not_made` itself, so its words are never read for it.
    // Coach's own card refused as written reads the same, a run from before this included.
    if (kept?.not_made || s.tool === OWN_CARD_TOOL || (kept !== undefined && kept.v === undefined && kept.refusal !== undefined && keptCoachGuard(kept.refusal))) { const { error: _e, ...rest } = s; return { ...(rest as T), not_made: true as const }; }
    const why = kept?.why;
    const refused = kept?.refused && !kept.resolved
      ? { words: kept.why, ...(kept.refused.reason ? { why: kept.refused.reason } : {}), next: kept.refused.next } : undefined;
    return { ...s, failed: true as const, ...(why ? { why } : {}), ...(refused ? { refused } : {}) };
  });
}

/**
 * A message's refused connection (`refused` on the thread's message): the last one its work refused that wasn't
 * connected since. It's taken before a retry folds the step away, since a later read that went through connects
 * nothing. The steps come back without it.
 */
export function takeRefused<T extends { refused?: Refused }>(steps: T[]): { steps: Array<Omit<T, "refused">>; refused?: Refused } {
  const refused = steps.map((s) => s.refused).filter((r): r is Refused => r !== undefined).at(-1);
  return { steps: steps.map(({ refused: _r, ...s }) => s), ...(refused ? { refused } : {}) };
}

/**
 * The grant and the app's name planque's answer gives (its grant view: `{id: "grt_…", vendor: "Google Sheets"}`,
 * or `{grant: {…}}`), from the answer's text. Undefined when it names no single grant with a vendor (a list, or
 * none), or when its vendor is a host rather than a name.
 */
export function appNamed(text: string): { grant: string; name: string } | undefined {
  let v: unknown;
  try { v = JSON.parse(text); } catch { return undefined; }
  const g = (v && typeof v === "object" && "grant" in v && typeof (v as { grant: unknown }).grant === "object" ? (v as { grant: unknown }).grant : v) as { id?: unknown; vendor?: unknown } | null;
  if (!g || typeof g.id !== "string" || !/^grt_[A-Za-z0-9_-]{6,64}$/.test(g.id) || typeof g.vendor !== "string") return undefined;
  const name = g.vendor.replace(/\s+/g, " ").trim().slice(0, 60);
  return plainName(name) ? { grant: g.id, name } : undefined;
}

/** A name a person reads ("Google Sheets", "Stripe"), never a host or a link: no "." and no "/". */
function plainName(s: string): boolean {
  return s !== "" && !s.includes(".") && !s.includes("/");
}

/**
 * What a sign-in card names, for "Sign in to {app}": the app as planque named it in this run, else Coach's
 * `service` when it's a plain name. Never a host, whichever service a sign-in goes through: a link's host can be
 * the service in between rather than the app. Undefined then, and the apps say "the vendor".
 */
export function signInApp(service: unknown, app?: string): string | undefined {
  if (app && plainName(app)) return app;
  const s = typeof service === "string" ? service.trim() : "";
  return plainName(s) ? s : undefined;
}

function foldApp(name: string): string {
  return name.toLowerCase().replace(/^_+/, "").replace(/[\s._-]+/g, "");
}

/** The apps a planque answer lists with a key path (`how: "key"`), by vendor, title or entry slug, folded. */
export function keyAppsIn(text: string): string[] {
  let v: unknown;
  try { v = JSON.parse(text); } catch { return []; }
  const out = new Set<string>();
  const walk = (x: unknown, depth: number): void => {
    if (depth > 6 || !x || typeof x !== "object") return;
    if (Array.isArray(x)) { for (const e of x.slice(0, 500)) walk(e, depth + 1); return; }
    const o = x as Record<string, unknown>;
    if (o.how === "key") {
      for (const name of [o.vendor, o.title, typeof o.entry === "string" ? o.entry.replace(/^connector:[^:]+:/, "").replace(/@\d+$/, "") : undefined]) {
        if (typeof name === "string" && name.trim()) out.add(foldApp(name));
      }
    }
    for (const val of Object.values(o)) walk(val, depth + 1);
  };
  walk(v, 0);
  return [...out];
}

/**
 * A refusal's code as planque set it (kiff/agents passes it on the tool result as `code`), in a code's shape; else undefined.
 * Codes are planque's own, never a vendor's: a vendor's answer reaches here only by its status.
 */
/**
 * KIFF's reason in a browser_credits refusal (`why`: no_plan, credits_used_up, limit_reached or unavailable), from
 * planque's answer as Coach got it; undefined when it names none of those.
 */
export function creditsWhy(text: unknown): "no_plan" | "credits_used_up" | "limit_reached" | "unavailable" | undefined {
  let v: unknown = text;
  if (typeof text === "string") { try { v = JSON.parse(text); } catch { return undefined; } }
  const why = (v as { why?: unknown } | null)?.why;
  return why === "no_plan" || why === "credits_used_up" || why === "limit_reached" || why === "unavailable" ? why : undefined;
}

export function refusalCode(code: unknown): string | undefined {
  return typeof code === "string" && /^[a-z][a-z0-9_]{0,39}$/.test(code) ? code : undefined;
}

/**
 * planque's codes for a refusal that is Coach's to correct (how or when it asked), never the person's to read: its own
 * (`coach_request`), a grant or a tool the owner is already being asked about, and every code planque gives a refusal of
 * the tools a request sets (planque's refusal.go; its codes are stable, never renamed or reused). Each of those names the
 * field Coach wrote wrong and what it takes instead, so Coach asks again; nothing was made.
 */
const COACH_CODES: ReadonlySet<string> = new Set([
  "coach_request", "grant_pending", "waits_owner", "waits_for_approval",
  // The tools a request sets: their names, titles and count.
  "agent_required", "too_many_tools", "tool_name", "tool_twice", "tool_title", "title_twice", "read_only_moves_amount",
  "idempotency_reserved", "setup_reads_not_read", "setup_reads_alone",
  // How a tool is narrowed: its pins, arguments and lookups.
  "pin_shape", "argument_name", "argument_type", "argument_schema", "argument_one_of", "argument_path", "argument_overlap",
  "amount_argument", "resource_argument", "lookup", "one_of",
  // The tools against the API's operations, or a reused server's list now.
  "no_operation", "not_a_read", "pin_unknown", "argument_unknown", "required_argument", "text_unclear", "not_listed",
  // A call's arguments, as the relay refuses them before anything is sent (a read Coach makes while it sets a taf up).
  "arguments_refused", "bad_arguments",
]);

/**
 * What the person is told for each of planque's codes that names a kind; any other code is "other". `no_key_scheme`: the
 * API takes no key planque sends (OAuth alone), so no key the owner gives would connect it. `tool_not_served`: a tool
 * planque never serves there (a payment, a bill closed for good, a money tool without its reviewed row or K4), so the
 * person hears that step won't happen through tafs, never a taf built quietly without it.
 */
const KIND_OF_CODE: ReadonlyMap<string, RefusalKind> = new Map([
  ["no_access", "cant"], ["unavailable", "later"], ["sign_in", "sign_in"], ["no_key_scheme", "cant"],
  // A tool planque doesn't serve there: the app was never called, so it's tafs's own "not served", never the app's "can't".
  ["tool_not_served", "not_served"],
  // An argument's allowed values couldn't be read from the account (the app down, say): the value may be right, so later.
  ["values_unchecked", "later"],
  // A step only the owner takes in the app (a client invoice is made as a draft, and the owner finalizes or sends it): the
  // app allows it, so it isn't "can't"; the person is told it's theirs to finish in the app.
  ["draft_only", "draft"],
  // The call acts in one account and the connection doesn't cover exactly one: the owner signs in again to that one.
  ["account_unclear", "sign_in"],
  // The vendor ended the sign-in planque held, or none is held: the owner signs in again.
  ["signed_out", "sign_in"],
  // The permit expired before the call could leave: nothing was sent, and the same step goes again later. Its words
  // ("expired") would read as a sign-in, which it isn't.
  ["permit_expired", "later"],
  // The connection's own description couldn't be read, or names no such operation: neither a sign-in nor a wait fixes it.
  ["definition_unread", "other"], ["definition_invalid", "other"],
  // The app couldn't be reached before anything was sent: the same call can go again later.
  ["vendor_unreachable", "later"],
]);

/**
 * Whether a connection server's refusal is Coach's to correct (how or when it asked: the catalog or the tools read
 * first, a field written wrong, a grant already waiting for the owner), never the person's to read.
 */
export function coachGuard(code: unknown): boolean {
  // The connection server's code alone says it. Its words never do: a vendor's refusal can read like one of Coach's, and a
  // refusal read as Coach's is hidden from the person. A refusal with no code, or a code not named below, is the app's.
  const c = refusalCode(code);
  return c !== undefined && COACH_CODES.has(c);
}

/**
 * How a step kept before coachGuard went by codes alone (a kept why with no `v`) was read: by the server's words. Only
 * attachWhys reads it, for those runs, so a thread kept then reads as it did; a step kept since carries `v` and is
 * never read this way.
 */
export function keptCoachGuard(text: unknown): boolean {
  const line = whyOf(text) ?? "";
  return /\b(read|check|list)\b[^.]*\b(catalog|tools?)\b[^.]*\bbefore\b/i.test(line) || /\bbefore (selecting|choosing|adding|asking for) (this|an|the) (action|tool)\b/i.test(line)
    // The request's own shape, as planque checks it ("fixed argument … must be a dotted path with a JSON value"): Coach wrote it.
    || /\bargument\b[^.]*\b(?:is not a valid|must be|needs)\b|\bdotted path\b/i.test(line)
    // A field the request left out that the entry needs ("base is required: the region, one of …"): Coach asked wrong, and
    // asks again (the owner's lead-triage job, 16 Dec: Typeform's key entry with no region, then its sign-in 5 s later, under
    // a red "Coach couldn't connect the app yet").
    || /^(?:planque answered 400: )?[a-z_]+ is required\b/i.test(line)
    // What a request takes, as planque says it ("reusing a managed app's sign-in takes agent, agent_name and tools: [] alone",
    // "grant is planque's grant id"): Coach asked wrong and asks again, never the person's app (Android 85, 14 Nov).
    || /\btakes\b[^.]*\balone\b/i.test(line) || /\bgrant is\b[^.]*\bgrant id\b/i.test(line)
    // A request that names none of server, api, entry or reuse, or two ("request needs one of server (an MCP server), …"):
    // the connection tool refused it before asking anything, so nothing was made and Coach asks again. Its words name a
    // sign-in only as one way to ask, never one that didn't finish (2 Dec: a taf with no app, a request with a name alone,
    // read as "The sign-in didn't finish" and "2 steps, 1 failed"). The connection tool now refuses that request by name
    // ("Nothing was sent: a taf with no app needs no connection, …"), which is not made in the same way.
    || /\brequest needs one of server\b/i.test(line) || /\ba taf with no app needs no connection\b/i.test(line)
    // A tool Coach named that the catalog doesn't hold by that name ("the catalog has no tool named GMAIL_FETCH_EMAILS",
    // "mcp.example.com lists no tool named …"): Coach looked it up wrong and looks again, never the person's app (14 Nov,
    // Gmail: a red "Coach couldn't connect the app yet" over a sign-in that had worked).
    || /\b(?:has|lists) no tool named\b/i.test(line)
    // What else planque tells Coach about how it asked, read from the live refusals of 19 Nov (Pipedrive and Moneybird in Coach's
    // chats): a tool Coach named that the entry doesn't hold ("tools names the entry's own tools, each once: X isn't one"), a key
    // placed as the API doesn't take it ("none of its security schemes is a key sent as asked"), a tool named before the search
    // was complete ("the search is incomplete, so a tool is not known to be absent"). Coach asks again; the app didn't fail.
    || /\btools names the entry's own tools\b|\bisn't one;/i.test(line)
    || /\bsecurity schemes?\b[^.;]*\bkey sent as asked\b/i.test(line)
    || /\bsearch is incomplete\b|\bnot known to be absent\b/i.test(line)
    // Reads asked outside the request that sets the taf's tools ("go with the taf's tools: add these reads in the request that
    // sets the taf's tools"): Coach asks again in that request (the Moneybird turn of 19 Nov kept this one red).
    || /\bin the request that sets the taf's tools\b/i.test(line)
    // A call on something that waits for the person (rules to agree, a key to give): the person is already being asked, so the
    // step is not made, never "Coach couldn't connect" in red over a card that is waiting for them (Android 120, 19 Nov, Pipedrive).
    || /\bwaits[_ ]for[_ ]the[_ ]owner'?s?[_ ]approval\b|\bwaits_for_approval\b/i.test(line)
    // Tools set on a grant that is still pending ("only a listed or connected grant takes tools; this one is pending"): a
    // browser grant whose card waits for the owner, or an app grant still waiting for its sign-in. Either way the request
    // already named its tools and the person is already being asked, so Coach's extra tools call is its own to drop, never
    // "Coach couldn't connect" in red over that card (23 Nov, a browser taf in the owner's Chrome).
    // Any other state (failed, revoked, ended) stays a real refusal.
    || /\bonly a listed or connected grant takes tools; this one is pending\b/i.test(line)
    // More tools on a grant asked for with its tools at once (a browser in the owner's Chrome): Coach asks one new request
    // with every tool and the taf's Card, as the refusal says, never "Coach couldn't connect" in red (23 Nov, the hand-over).
    || /\bwas asked for with its tools at once, so it takes no more\b/i.test(line);
}

/**
 * Whether a refusal says the app can't do it with this connection: a 403, or a scope or permission it lacks. Signing in
 * again gives the same access (go-to-market job 3: LinkedIn's page posting, "Ensure you have the scope"), so the way
 * forward is what the app can do instead.
 */
export type RefusalKind = "cant" | "not_served" | "draft" | "later" | "sign_in" | "other";

/**
 * What kind of refusal a connection call's answer is, for the person's words: the app lacks the access (`cant`), tafs
 * doesn't serve the step there and the app was never called (`not_served`), the step
 * is the owner's own to finish in the app, tafs making it only as a draft (`draft`), it didn't answer or is down (`later`),
 * the sign-in didn't finish (`sign_in`), or anything else (`other`, no reason line).
 */
export function refusalKind(text: unknown, code?: unknown): RefusalKind {
  // planque's own code says it when this file names it; else its words, as before. planque's status isn't used:
  // its 401 or 403 is about Coach's key, and a vendor's answer comes as its 502, so neither names the app's kind.
  const c = refusalCode(code);
  if (c && KIND_OF_CODE.has(c)) return KIND_OF_CODE.get(c)!;
  if (c && COACH_CODES.has(c)) return "other";
  if (lacksAccess(text)) return "cant";
  const raw = typeof text === "string" ? text.split("\n").find((l) => l.trim()) ?? "" : "";
  if (/\b(?:5\d\d|timed? ?out|unavailable|try again later|rate.?limit|too many requests)\b/i.test(raw)) return "later";
  if (/\b(?:sign(?:ed)?[- ]?in|log(?:ged)?[- ]?in|sign-in|expired|revoked|declined|cancell?ed)\b/i.test(raw)) return "sign_in";
  return "other";
}

export function lacksAccess(text: unknown): boolean {
  const line = whyOf(text) ?? "";
  return /\bscopes?\b|\bpermission\b|\bforbidden\b|\bnot (?:allowed|authori[sz]ed)\b/i.test(line);
}

/** An entry's app slug: "connector:composio:googlesheets@1" → "googlesheets". */
function entrySlug(entry: string): string {
  return entry.replace(/^connector:[^:]+:/, "").replace(/@\d+$/, "");
}

/**
 * The published names a planque answer gives its entries (a catalog or a search: `{entry, title}`), by the entry's slug.
 * A person reads "Google Sheets", never the slug made into a name: an entry no answer named has no name here, and the
 * words say "the app".
 */
export function entryNamesIn(text: string): Array<[string, string]> {
  let v: unknown;
  try { v = JSON.parse(text); } catch { return []; }
  const out: Array<[string, string]> = [];
  const walk = (x: unknown, depth: number): void => {
    if (depth > 6 || !x || typeof x !== "object") return;
    if (Array.isArray(x)) { for (const e of x.slice(0, 500)) walk(e, depth + 1); return; }
    const o = x as Record<string, unknown>;
    if (typeof o.entry === "string" && typeof o.title === "string") {
      const name = o.title.replace(/\s+/g, " ").trim().slice(0, 60);
      if (plainName(name)) out.push([entrySlug(o.entry), name]);
    }
    for (const val of Object.values(o)) walk(val, depth + 1);
  };
  walk(v, 0);
  return out;
}
