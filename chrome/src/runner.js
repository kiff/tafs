// Runs checked steps in a run's own tabs (docs/chrome.md, "Runs"). Each run opens a background tab in the owner's window (a window of
// its own, unfocused, when there is none) in one tab group, "tafs · <taf>", that never comes to the front. A run the person started
// from the side panel works where they are instead ("A taf works where you are"): the tab in front of that panel's window joins the
// run, only on the run's sites, with the page consent, and only when the run opens the very page it shows (an open elsewhere goes to
// a tab of the run's own: the person's tab is never navigated away), and Chrome follows the run's tab while the panel is open there. The runner
// touches only tabs it opened and that one tab: it never lists the owner's tabs, and nothing outside the run's group is ever read or
// sent. A navigation off the run's sites is stopped in the tab itself, whatever started it. The owner's own input in a run's tab
// pauses the run.

import { RUN_STATES } from "./runstate.js";
import { refuseURL, bareURL, joinRefusal, joinedRefusal, fenceDomains, SENSITIVE, SENSITIVE_LABELS_URLS, NEVER_OPENED, LOCAL_SUFFIXES, sensitive, hostOf, FULL, NAMED_ONLY_LABELS_URLS, ADDRESS_URLS, siteOf } from "./sites.js";
import { keySends } from "./sends.js";
import { HAND_MAX_MS, checkoutCard, checkoutOnly, pageSays, takesPayment, validWords, withoutValues } from "./hand.js";
import { emptyRead, newLoads, noteLoad, pageLoads, refusedOfLoads } from "./refused.js";

/**
 * The run's own blank page: where its tab opens and where a refused move is sent. It loads nothing, so the guard lets
 * it be; refusing it sent the tab to about:blank again, and again, which also cancelled the page the step was opening.
 */
const isBlank = (url) => String(url || "").trim().toLowerCase() === "about:blank";

/** Whether two addresses are the same page, as Chrome writes them: a joined tab already there is read in place, not loaded again. */
function sameAddress(a, b) {
  try {
    return new URL(String(a)).href === new URL(String(b)).href;
  } catch {
    return false;
  }
}
import { refuse, mismatch, submitting, writeKind } from "./guard.js";
import { installDialogGuard } from "./dialogs.js";
import { installPrivacyControl, removePrivacyControl } from "./gpc.js";
import { randomId } from "./crypto.js";
import { Nonces, checkAllowances, checkSites, checkFullSites, fullScoped } from "./protocol.js";
import { checkReleaseV2, openAll } from "./seal.js";
import { addMarks, newMarks } from "./sealmarks.js";

const LOAD_TIMEOUT_MS = 30_000;
/**
 * A navigation Chrome says the person made (`webNavigation`'s transition): Back or Forward, an address typed, a reload, a bookmark,
 * a search from the address bar. Never a run's, even while one of its acts waits for its page.
 */
const PERSONS_TRANSITIONS = new Set(["typed", "reload", "auto_bookmark", "generated", "keyword", "keyword_generated"]);
function persons(d) {
  return (Array.isArray(d.transitionQualifiers) && d.transitionQualifiers.includes("forward_back")) || PERSONS_TRANSITIONS.has(d.transitionType);
}

/**
 * What a taf's finished run is kept under (its tabs, its "· done" group, the grace before it greys): its grant, which is that taf
 * alone, never its name, which another taf may share. A run with no grant (none is sent without one) falls back to the name, marked
 * so it can't meet a grant's key.
 */
function doneKey(run) {
  return run.grant ? "grant:" + run.grant : "name:" + (run.taf || "taf");
}

/** How many values a tab's fills typed are held to where each was typed (`typedOn`). Past it a fill of a new one is refused: a
 * value held is never let go while its run lives. A delivery form types eight alone. */
export const TYPED_MOST = 16;
/** The ways a typed value can stand in an address that a rule looks for: with + for its spaces, encoded once, encoded twice; a
 * short one as a whole query value and as a whole path segment, so two rules for each. */
const TYPED_FORMS = 6;
/** The length from which a typed value counts anywhere in an address; a shorter one only whole. */
const TYPED_ANYWHERE = 10;
/** The rules that hold what a tab's fills typed: one for each form of each value (`typedRules`). */
export const TYPED_SLOTS = TYPED_MOST * TYPED_FORMS;
/** The most characters of a typed value a rule looks for: a longer one is found by its start. */
const TYPED_PATTERN_MAX = 200;
/** The fewest characters a typed value is held with: one shorter stands in too many an address by chance. */
const TYPED_LEAST = 3;
/** How many fence rules a tab takes (`Runner.fence`), and their ids from a tab's first. */
// The last NAMED_ONLY_LABELS_URLS.length ids are a full-scope run's only (`fence`): the labels that name a health or government site.
export const FENCE_RULES = 17 + ADDRESS_URLS.length + SENSITIVE_LABELS_URLS.length + NAMED_ONLY_LABELS_URLS.length + TYPED_SLOTS;
/** The ids, from a tab's first, of the rules that block an address or a local name's pages and frames (`fence`, every scope). */
const ADDRESS_RULES = ADDRESS_URLS.map((_, i) => 17 + SENSITIVE_LABELS_URLS.length + i);
const NAMED_LABEL_RULES = NAMED_ONLY_LABELS_URLS.map((_, i) => 17 + ADDRESS_URLS.length + SENSITIVE_LABELS_URLS.length + i);
/** The ids, from a tab's first, of the rules that hold what the tab's fills typed to where each was typed (`typedOn`): the last. */
const TYPED_RULES = Array.from({ length: TYPED_SLOTS }, (_, i) => FENCE_RULES - TYPED_SLOTS + i);

/**
 * Every request type a tab makes, named, for a rule that must match them all. Named, never `excludedResourceTypes: []`:
 * Chrome reads an empty exclusion as no types given and applies its default, which leaves out `main_frame`, so a form a page's
 * script submits went out, and the page itself went without KIFF-User. Each is in Chrome 116, the extension's minimum.
 */
export const REQUEST_TYPES = ["main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object", "xmlhttprequest",
  "ping", "csp_report", "media", "websocket", "webtransport", "webbundle", "other"];

/**
 * What a run's tab says it is, after Chrome's own User-Agent: a taf never hides being an agent (work item 12, gap 2). Set
 * on every request of the run's tab only, so the owner's own tabs say nothing new.
 */
export const KIFF_USER = "KIFF-User/1 (+https://agent.kiff.dev)";
/** The ids, from a tab's first, of the rules a view act adds while it runs (`Runner.view`): the tab's sends, its site's service
 * worker's sends, and new WebSockets. A shared worker's sockets Chrome shows to no extension (docs/chrome.md). */
const VIEW_RULES = [7, 8, 9];
/** The ids, from a tab's first, of the rules a step that holds its tab to one address adds while it runs (`Runner.sendFence`,
 * `stay`): the tab's pages held to a GET form's own host (the first two), or to a view act's starting host and path (all three:
 * the third holds the frames of that host to its path too). */
const FORM_RULES = [11 + SENSITIVE_LABELS_URLS.length, 12 + SENSITIVE_LABELS_URLS.length, 16 + SENSITIVE_LABELS_URLS.length];
/** The ids, from a tab's first, of the three rules any step that says its form adds while its submit is held (`Runner.formHold`):
 * every page of the tab blocked, the mark's own request allowed, and that request's KIFF-User header. */
const HOLD_RULES = [13 + SENSITIVE_LABELS_URLS.length, 14 + SENSITIVE_LABELS_URLS.length, 15 + SENSITIVE_LABELS_URLS.length];
/** The longest exact address a form hold lets through: Chrome takes a rule's regexFilter of at most 2 KB. */
const HOLD_PATTERN_MAX = 2000;
/** Payment hosts: a blocked send to one fails a view act like a send to the shop (vectors/browser-read.json `payment_hosts`). */
export const PAYMENT_HOSTS = ["stripe.com", "stripe.network", "paypal.com", "adyen.com", "braintreegateway.com", "checkout.com", "klarna.com", "pay.google.com", "mollie.com", "squareup.com", "apple-pay-gateway.apple.com", "pay.amazon.com", "payments.amazon.com", "pay-api.amazon.com"];
/** Words in an address's path that mean a cart or checkout (vectors/browser-read.json `cart_paths`). */
export const CART_PATHS = ["cart", "basket", "checkout", "warenkorb", "kasse", "panier", "carrito", "cesta", "カート"];
/** A view act's kinds (docs/chrome.md, "View acts"). */
const VIEW_KINDS = new Set(["link", "select", "check", "page"]);
/** A structured read's ref: a path of element indices, or a text run's (page.js `pathRef`). */
const TREE_REF = /^e(\d+(\.\d+)*)?(t\d+)?$/;


/** An address with user info (`https://x@bank.example/`), which `refuseURL` refuses outright and the label patterns can't see past. */
const USER_INFO = "^https?://[^/?#]*@";

/** The sites a run's tabs went to, from their trails (`noteAddress`): a full run's sites, named or not, for the sign-in hold. */
function trailSites(run) {
  const out = new Set();
  for (const list of run.trail ? run.trail.values() : []) for (const u of list) {
    const host = hostOf(u);
    if (host) out.add(host);
  }
  return [...out];
}

/** Whether a blocked request [d] came from a service worker of one of [sites] (its initiator's host within one). */
function workerOf(d, sites) {
  const host = hostOf(String(d.initiator || ""));
  return !!host && sites.some((s) => host === s || host.endsWith("." + s));
}

/** Why the run's fence refuses [url], as `refuseURL` says it: `site_blocked` for a sensitive site or Chrome's own pages. */
const offWhy = (run, url) => (refuseURL(url, run.sites, run.allowed, run.full) || { code: "site_not_listed" }).code;

/** What the fence lets a tab reach, for page.js's check before an act (`offFence`): the same lists `Runner.fence` gives Chrome. */
function fenceOf(run) {
  const { granted, allowed } = fenceDomains(run.sites, run.allowed);
  const fence = { granted, allowed, sensitive: [...SENSITIVE.sites], labels: SENSITIVE.labels.source, never: [...NEVER_OPENED], local: [...LOCAL_SUFFIXES] };
  if (!run.full) return fence;
  // The full scope (`refuseURL` with `full`): any public site, but never `neverFull`'s, and the named-only ones only where named.
  return { ...fence, full: true, neverFull: [...FULL.ours, ...FULL.signIn], namedOnly: namedOnlyDomains(), namedLabels: FULL.labels.source };
}

/** The domains a full-scope run opens only where the Card names them (sites.js `namedOnly`), the sensitive sites among them. */
const namedOnlyDomains = () => [...FULL.personal, ...FULL.health, ...FULL.government, ...SENSITIVE.sites];
/** Chrome's own User-Agent, then `KIFF_USER`, once. */
export const agentUA = (ua) => {
  const own = String(ua || "").replace(/\s*KIFF-User\/\S+(?: \([^)]*\))?/g, "").trim();
  return own ? `${own} ${KIFF_USER}` : KIFF_USER;
};
const fenceRange = (base) => Array.from({ length: FENCE_RULES }, (_, i) => base + i);

/** How many addresses a tab's trail keeps for `back`. */
const TRAIL_MAX = 50;
const SETTLE_MS = 600;
/**
 * How long a run's new tab may take to show its blank page before the step's page goes into it (`blankReady`). Navigating a tab
 * whose about:blank hasn't committed yet races it: under load the blank page commits after the navigation began and aborts it
 * (net::ERR_ABORTED), and the tab is left "unloaded" on about:blank.
 */
const BLANK_WAIT_MS = 10_000;
// After an act, how long the tab gets to start the navigation the act began (a click's page change begins a moment after the click),
// as 100 ms looks. A click that navigates nothing costs this and no more.
const NAV_WAIT_MS = 1000;
const NAV_LOOK_MS = 100;
const STEP_TIMEOUT_MS = 20_000;
/**
 * What a step keeps of planque's wait for the read after its page wait, signing and the relay: a page still loading when only
 * this is left is read as far as it got (`loaded`), so the step answers while planque still waits for it. A heavy page used to
 * keep an open past planque's 20 s, and the taf heard "Chrome didn't answer" while the page was there.
 */
export const ANSWER_RESERVE_MS = 5_000;
const FAILURES_TO_PAUSE = 3;
// A run nobody has sent a step to for this long has ended (its turn is over, a lost close, a call that timed out): it ends as Stop
// does, its tabs kept. planque keeps a taf's run for the turn's next call only within 2 minutes of the last one (chromeRunIdle), so
// this is a little over that: the bar, the badge and the group stop saying the taf works soon after its turn. One the owner paused
// isn't idle, it's waiting for the owner.
export const RUN_IDLE_MS = 150_000;
/**
 * A paused run that gets no step for this long ends as Stop does: nothing will resume it (the taf's turn is over), so the bar
 * and the group stop saying it works or is paused. Above the 10 minutes a taf holds its step for the owner's Resume, so a held
 * run is never ended under it.
 */
export const PAUSED_IDLE_MS = 15 * 60_000;
/**
 * A run whose taf waits on the person's answer to its question (docs/chrome.md, "A taf's question") is kept, its tab with it,
 * this long past its last step: kiff/agents waits a day for the answer, then stops the run. Past it, the sweep ends it as Stop
 * does.
 */
export const WAITING_MAX_MS = 24 * 60 * 60_000 + 5 * 60_000;
/** How often the sweep asks tafs cloud whether a kept run's question still waits: the answer carries the run on by itself. */
export const WAITING_CHECK_MS = 10 * 60_000;
/**
 * How long after its last step the sweep first asks tafs cloud whether a run's taf waits on the person: well under planque's
 * own idle time for a run (chromeRunIdle, 2 minutes), so planque hears `waiting` before it would give the run up.
 */
export const WAITING_ASK_MS = 60_000;
// A finished run's group turns grey ("· done") this long after it ends, unless the taf's next run starts first (greyLater).
// A run someone ended (the person's Stop, the idle sweep, the taf's turn over) has no next call to wait for: it greys at once.
const DONE_GRACE_MS = 15_000;
/**
 * How long a run has had no step before the taf's turn being over, in tafs cloud's word, ends it here (endTurn): a step planque
 * sends while the taf's chat is being read can't land on a run that just ended under it.
 */
export const TURN_QUIET_MS = 10_000;
// Why Show me pointed to no field, as the panel says it: the page changed, the field isn't on screen, the page didn't answer.
const SHOW_WHY = new Set(["page_changed", "ref_unknown", "page_unresponsive"]);
const PAUSE_CODES = { failures: "paused_failures", no_progress: "paused_no_progress", owner: "paused_by_owner" };

/** A page as the repeat check compares it: everything the taf sees, without the read's own id. */
function pageKey(page) {
  if (!page) return null;
  const { read_id, sealed, ...rest } = page; // eslint-disable-line no-unused-vars
  return rest;
}

/** How long the element an act is about to touch stays outlined before the act: long enough to see, short enough not to slow a run. */
export const OUTLINE_MS = 500;

/** The step kinds the pointer has words for (`pointer_<kind>`); a read is `pointer_read`. */
const POINTER_KINDS = new Set(["click", "fill", "select", "check", "press", "scroll", "read"]);

/**
 * Whether a page is still the payment step a facts-only Done left: the same address without its fragment ("/pay#review" is
 * still "/pay"), or any page that takes a payment itself.
 */
function stillPaying(handed, page) {
  const bare = (u) => String(u || "").split("#")[0];
  return bare(page.url) === bare(handed.url) || takesPayment(page);
}

/**
 * Whether two addresses are the same page for the reads and looks after a hand-over (`handedFields`): the same origin and path.
 * A query or a fragment change (a same-page app's pushState) is still that page; a different origin or path isn't.
 */
function samePage(a, b) {
  try {
    const x = new URL(a);
    const y = new URL(b);
    return x.origin === y.origin && x.pathname === y.pathname;
  } catch {
    return String(a || "") === String(b || "");
  }
}

/** The most documents of a tab whose records are kept for a back/forward-cache restore. */
const KEPT_DOCUMENTS = 20;

/**
 * A run's tab's records of what its documents loaded (refused.js newLoads): `pending`, the one its next document's request began
 * (no load of the page still shown is noted in it); `current`, the record of the document it shows, or null when the run saw
 * no commit of it (a page from before the tab joined) or it isn't a site's (a blank page); `origin`, that document's; and
 * `docs`, the records of its last documents by Chrome's documentId, for a page Chrome restores from its back/forward cache.
 */
function tabLoads(run, tabId) {
  let t = run.loads.get(tabId);
  if (!t) run.loads.set(tabId, (t = { pending: null, current: null, origin: "", docs: new Map() }));
  return t;
}

/** A page's origin, as webRequest's `initiator` writes it, or "". */
function originOf(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" ? u.origin : "";
  } catch {
    return "";
  }
}

/**
 * A run's tab committed a document (webNavigation.onCommitted, frame 0): the one its last request began; or, with none, a page
 * Chrome restored from its back/forward cache, by the documentId it names, as it was recorded when it first loaded; or else a
 * document no request of the tab's brought (a site's service worker answered it), whose record begins empty. Its origin is
 * kept, for what that worker fetches.
 */
function committedLoads(run, d) {
  const t = tabLoads(run, d.tabId);
  const kept = d.documentId && t.docs.get(d.documentId);
  if (t.pending) {
    t.current = t.pending;
    t.pending = null;
  } else if (kept) {
    t.current = kept;
  } else {
    t.current = originOf(d.url) ? newLoads() : null;
  }
  t.origin = originOf(d.url);
  if (t.current && d.documentId && !kept) {
    t.docs.set(d.documentId, t.current);
    if (t.docs.size > KEPT_DOCUMENTS) t.docs.delete(t.docs.keys().next().value);
  }
}

/**
 * The refusal the page gave an act (`code`, "page_unresponsive" when it gave none). A consent wall's also carries the banner's
 * name (`wall`, as the page gives it, masked there, at most 80 characters), as data for planque, which hands the page to the person.
 */
export function refusalOf(code, done) {
  const out = { code: typeof code === "string" && code ? code : "page_unresponsive" };
  if (out.code === "consent_wall") out.wall = done && typeof done.wall === "string" ? done.wall.slice(0, 80) : "";
  return out;
}

/**
 * The address a held form's late redirect may load (`formHold` `late`), or null: an https address with no user info, and for a form
 * [to] an address (its own, or the site it says) one on exactly that host, as the send fence holds its tab (`sendFence` with `stay`). Anything else isn't loaded,
 * and the step fails form_mismatch.
 */
export function lateLoad(url, formTo) {
  let to = null;
  try {
    to = new URL(url);
  } catch {
    return null;
  }
  if (to.protocol !== "https:" || to.username || to.password) return null;
  if (formTo) {
    let form = null;
    try {
      form = new URL(formTo);
    } catch {
      return null;
    }
    if (to.hostname.toLowerCase() !== form.hostname.toLowerCase()) return null;
  }
  return to.href;
}

/**
 * A site's refusal's reason, as the step's record keeps it for the side panel (`step_refused_<code>`): one of refused.js's four,
 * so its line is `site_refused_captcha`, `site_refused_bot_check`, `site_refused_denied` or `site_refused_empty`. Any other
 * error, or a reason not among them, keeps none: the panel then shows the code as it is.
 */
const SITE_REFUSED_LINES = Object.freeze({ captcha: "site_refused_captcha", bot_check: "site_refused_bot_check", denied: "site_refused_denied", empty: "site_refused_empty" });
export function siteRefusedWhy(error) {
  return error && error.code === "site_refused" && Object.hasOwn(SITE_REFUSED_LINES, error.why) ? error.why : undefined;
}

/**
 * A content script's "owner_input" (page.js `ownerInput`): the person's own key, press or paste in a run's tab, told to the
 * runner with what was typed into, never what was typed. With `held`, it's the person's own submit that page.js held under
 * the run's fence: answered only once the fence is lifted (`lifted`), so page.js sends it then, never into the fence. Returns
 * true when [reply] comes later, as Chrome's onMessage wants.
 */
export function ownerInputMessage(runner, m, sender, reply) {
  // The person's pointer moving during an aim (page.js, `move`): it pauses the run and nothing else. Never a held submit, and
  // never anything about a field or a time.
  if (m.move === true) {
    if (sender.tab) runner.ownerInput(sender.tab.id, { move: true });
    return undefined;
  }
  const at = typeof m.at === "number" && Number.isFinite(m.at) ? m.at : null;
  if (sender.tab) runner.ownerInput(sender.tab.id, { secret: m.secret === true, personal: m.personal === true, field: typeof m.field === "string" ? m.field.slice(0, 16) : null, at });
  if (m.held === true && sender.tab) {
    runner.lifted(sender.tab.id).then(() => reply(true), () => reply(false));
    return true;
  }
  return undefined;
}

/**
 * Whether what a fill types into [act]'s field of [page] isn't a person's detail, by the read: not one by its type or autocomplete
 * token (`personal`), in a form or in none, nor a password, card or code, nor any field of a form whose mark says its site alone,
 * whether for the details it holds, for a site that can't be read, or with no kinds read. A search box, or a field of a form the
 * mark can say ahead, is free; a field the read doesn't have isn't. Planque's `browser.TypedFree` says the same.
 */
export function typedFree(page, act) {
  const field = page && Array.isArray(page.fields) ? page.fields.find((f) => f.ref === act.ref) : null;
  if (!field) return false;
  const form = field.form;
  const siteAlone = !!form && typeof form.host === "string";
  return !field.personal && !["password", "card", "code"].includes(field.kind) && !siteAlone;
}

export class Runner {
  /**
   * `chrome` is the extension API (a fake in tests); `onChange(state)` hears every change the side panel shows.
   * `sleep` waits, so tests can run without real time.
   */
  constructor({ chrome, onChange = () => {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), say = (key, sub) => (globalThis.chrome && globalThis.chrome.i18n ? globalThis.chrome.i18n.getMessage(key, sub) : ""), paired = () => null, now = () => Date.now(), shots = null, looks = null, onHandAnswer = () => {}, onRunState = () => {}, waitsOnPerson = async () => false, goOnAfterUse = async () => false, doneStore = null, panel = null, drawnStore = null, askNoSale = async () => false, userAgent = globalThis.navigator && globalThis.navigator.userAgent, sealedFill = false, sealKey = () => null, sendsKey = () => null, sealNonces = null }) {
    /** Chrome's own User-Agent, for the KIFF-User rule (`agentUA`). */
    this.userAgent = userAgent;
    this.chrome = chrome;
    // The side panels (panels.js), from the service worker: `front({agentRun})` the tab a run started from a panel may join
    // ({windowId, tabId, off} or null, the page consent checked first), `isOpen(windowId)`, and `off()` the hosts the person
    // switched off. None: every run opens its own tab.
    this.panel = panel;
    this.paired = paired; // {chromeId, phoneKey} of the pairing, to check the phone's own allowances
    // The sealed fill (fillSealed): this build's switch (config `sealedFill`), the pairing's seal key ({recipient, recipientPub,
    // signed}, seal.js keptSealKey) and the releases' nonces already taken (in `chrome.storage.session`, as step nonces are).
    this.sealedFill = sealedFill === true;
    this.sealKey = sealKey;
    this.sendsKey = sendsKey; // the pairing's key for what a press sends (sends.js), or null: a read then says none
    this.sealNonces = sealNonces || new Nonces(now);
    this.onChange = onChange;
    this.sleep = sleep;
    this.say = say; // the extension's own words (chrome.i18n), for the bar a run shows in its tab
    this.shots = shots; // the picture kept of each act (shot.js); null: none is taken
    this.looks = looks; // a look planque asks for (look.js); null: this build takes none
    // Whether a run the person paused by using its tab goes on by itself once they stop (the consent-once design, the owner's choice):
    // the person's yes, read from tafs cloud, and the `cookies` permission a sign-in is seen by. Off unless both say so.
    this.goOnAfterUse = goOnAfterUse;
    // Whether a run's own tabs ask each site not to sell or share the person's data (Global Privacy Control): the person's yes,
    // read from tafs cloud once at the run's start (`gpcOf`). Off unless it says so.
    this.askNoSale = askNoSale;
    this.gpcReads = new WeakMap(); // run → its one read of the yes, while it's out
    this.onRunState = onRunState; // a run's Pause, Resume or Stop ({run, state, at}), for planque (runstate.js); the service worker signs and keeps it
    // Whether a run's taf waits on the person's answer to its question, read from tafs cloud by the service worker: the sweep
    // keeps such a run, and its tab, until it's answered (docs/chrome.md, "A taf's question"). False when it can't be read.
    this.waitsOnPerson = waitsOnPerson;
    this.onHandAnswer = onHandAnswer; // the person's answer to a hand-over, to give planque ({hand, outcome, page}); the service worker signs and keeps it
    this.now = now;
    this.runs = new Map(); // run id → {id, taf, sites, allowed, windowId, ownWindow, groupId, tabs: Set, joined: Set, tab, agentRun, follow, token, pages: Map, paused, stopped, failures, steps}
    this.tabRun = new Map(); // tab id → run id
    // {get(), set(ids)}: every tab the bar or the signs were drawn in since the worker started, kept where a worker that starts
    // again finds them, so its sweep (sweepDrawn) reaches those tabs alone and never a page no run touched.
    this.drawnStore = drawnStore;
    this.drawn = new Set();
    this.doneStore = doneStore; // {get(), set(obj)}: the tabs each taf's last finished run left, kept where a stopped worker finds them again
    this.done = null; // doneKey → {name, tabs: [{id, url, joined?}], window: id | null, group: id | null}, loaded on first use
    this.fenceIds = new Map(); // tab id → the first of its FENCE_RULES fence rule ids
    this.nextFence = 1;
    this.tails = new Map(); // run id → the step now running, so a run's steps never overlap
    this.answerBy = new Map(); // run id → when planque stops waiting for the step now running (relay.js `startBy`)
    this.greying = new Map(); // doneKey → the mark of its finished run whose group turns grey after DONE_GRACE_MS (greyLater)
    this.listen();
    // A worker that stopped left its fences in Chrome, a joined tab's among them: every session rule goes now (only this runner adds
    // them), before any fence of this runner's is added (`ruleIds` waits for it), so the sweep never removes a fresh one.
    this.ready = this.unfenceAll().catch(() => {});
  }

  listen() {
    const c = this.chrome;
    // A site's refusal (refused.js) is read from what a run's tab loaded as Chrome's network layer saw it: every frame's loads,
    // however many, whatever the page does to its own timeline. Observing only: no extraInfoSpec (no body, no headers), a request
    // in a tab that isn't a run's is passed over at once, and nothing is kept but the first challenge by host and by path and the
    // document's status. A document's record is its own (tabLoads): begun with its request, its own once it commits, and its
    // own again when Chrome restores it from the back/forward cache with no request. What a site's service worker fetches has no
    // tab (-1): it's noted for the run's tab whose document is of the origin that asked for it (`initiator`), and the page's own
    // timeline is read beside the record (read).
    const wr = c.webRequest;
    if (wr && wr.onBeforeRequest && wr.onHeadersReceived) {
      const urls = ["https://*/*", "wss://*/*"];
      wr.onBeforeRequest.addListener((d) => {
        if (d.tabId === -1) {
          if (typeof d.initiator !== "string" || !d.initiator) return;
          for (const run of this.runs.values()) {
            for (const t of run.loads.values()) if (t.current && t.origin === d.initiator) noteLoad(t.current, d.url);
          }
          return;
        }
        const run = this.runOfTab(d.tabId);
        if (!run) return;
        const t = tabLoads(run, d.tabId);
        if (d.type === "main_frame") {
          t.pending = newLoads();
          noteLoad(t.pending, d.url);
        } else if (t.current) {
          noteLoad(t.current, d.url);
        }
      }, { urls });
      wr.onHeadersReceived.addListener((d) => {
        const run = d.type === "main_frame" ? this.runOfTab(d.tabId) : null;
        const t = run && run.loads.get(d.tabId);
        if (t && t.pending) t.pending.status = Number.isInteger(d.statusCode) ? d.statusCode : 0;
      }, { urls, types: ["main_frame"] });
    }
    // A navigation in a run's tab that leaves its sites is stopped before it loads.
    c.webNavigation.onBeforeNavigate.addListener((d) => {
      if (d.frameId !== 0) return this.frameMoved(d);
      const run = this.runOfTab(d.tabId);
      // A navigation starts: a record an earlier request began and no document took (a download, a 204) isn't the next one's.
      const loads = run && run.loads.get(d.tabId);
      if (loads) loads.pending = null;
      if (!run || isBlank(d.url)) return;
      if (refuseURL(d.url, run.sites, run.allowed, run.full)) {
        // A tab of the person's that joined the run is never sent anywhere: Chrome's fence blocks the request, and the page they
        // had stays (a block in the run's own act is recorded once, by onErrorOccurred). A tab of the run's own goes to its blank
        // page when the run's own work headed off its sites (an act, its back, a pop-up's first page), and that is recorded as the
        // run's refused move. The person's own address, in either, is left to the fence, whose stop gives them the tab
        // (onErrorOccurred): a move the person made is never one of the run's steps (0.2.17).
        const runs = run.stepping === d.tabId || run.backing === d.tabId || run.landing.has(d.tabId);
        if (!run.joined.has(d.tabId) && runs) {
          const why = offWhy(run, d.url);
          // Its own act: the act answers why, as refuseURL says it (`site_blocked` for a sensitive site, 0.2.19).
          if (run.stepping === d.tabId) run.stepError = why;
          c.tabs.update(d.tabId, { url: "about:blank" });
          this.record(run, { op: "navigate", url: bareURL(d.url), error: why });
        }
      }
    });
    // The dialog guard goes in as each document of a run's tab starts. A page Chrome restores from its back-forward cache
    // commits with no request, so neither the network fence nor onBeforeNavigate saw it: a committed page off the run's
    // sites is sent to a blank page, and recorded.
    c.webNavigation.onCommitted.addListener((d) => {
      if (d.frameId !== 0) return this.frameMoved(d);
      const run = this.runOfTab(d.tabId);
      if (!run) return;
      committedLoads(run, d);
      const off = !isBlank(d.url) && refuseURL(d.url, run.sites, run.allowed, run.full);
      if (run.joined.has(d.tabId)) {
        // A tab of the person's that joined the run is never moved by the extension. Only the run's own act, while it waits for its
        // page (`stepping`), may take it to another page, on the run's sites. Any other commit there is the person's (their Back or
        // Forward, an address typed, a reload, their own click, the page's own redirect): the tab is given back to them as it is,
        // unfenced and forgotten, and the run's next step answers `page_changed`. One off the run's sites in the act's own wait is
        // given back too, and the act is refused `site_not_listed`.
        const ours = run.stepping === d.tabId && !persons(d) && !off;
        if (!ours) {
          if (run.stepping === d.tabId && off) run.stepError = offWhy(run, d.url);
          this.giveBack(run, [d.tabId], run.stepping !== d.tabId || persons(d)).catch(() => {});
          // Recorded only as the run's own act's refused move; the person's own (a page Chrome restored on their Back) is theirs.
          if (off && run.stepping === d.tabId && !persons(d)) this.record(run, { op: "navigate", url: bareURL(d.url), error: offWhy(run, d.url) });
          return;
        }
        this.noteAddress(run, d.tabId, d.url);
        this.guardDialogs(d.tabId, run).catch(() => {});
        return;
      }
      if (isBlank(d.url)) {
        this.guardDialogs(d.tabId, run).catch(() => {});
        return;
      }
      // A tab of the run's own is the run's while the run's own work moves it: an open or an act waiting for its page (`stepping`),
      // a `back` (`backing`, whose commit Chrome marks forward_back), the first page of a tab a page of the run's opened
      // (`landing`), or the person's step while one is handed to them. Any other commit there is the person's (their Back or
      // Forward, an address they typed, a reload, their own click): the tab goes to them as it is, never moved or closed, and the
      // run's next step answers `given_back`; its next page opens in a tab of its own. The page it shows is never trusted for being
      // in the run's trail: how it got there decides.
      const backing = run.backing === d.tabId;
      const handed = run.tab === d.tabId && this.handOpen(run);
      const ours = backing || (!persons(d) && (run.stepping === d.tabId || run.landing.has(d.tabId) || handed));
      run.landing.delete(d.tabId);
      if (!ours) {
        // The person's move, wherever it went: theirs, never one of the run's steps.
        this.giveBack(run, [d.tabId], true).catch(() => {});
        return;
      }
      if (off) {
        // The run's own work took its own tab off its sites: to its blank page, as ever.
        if (run.stepping === d.tabId) run.stepError = offWhy(run, d.url);
        c.tabs.update(d.tabId, { url: "about:blank" });
        this.record(run, { op: "navigate", url: bareURL(d.url), error: offWhy(run, d.url) });
        return;
      }
      this.noteAddress(run, d.tabId, d.url);
      this.guardDialogs(d.tabId, run).catch(() => {});
    });
    // A navigation in a run's tab that the fence stops (net::ERR_BLOCKED_BY_CLIENT: Chrome shows its error page at the blocked
    // address and commits nothing), or any failed one in a joined tab, gives the tab back as it is, on that error page. Nothing here
    // tells the person's own navigation (their Back, an address they typed) from one the page started by itself after a step
    // returned (a delayed redirect, a refresh): neither carries a transition. So the extension never asks for a blocked address
    // again, in any tab: the tab is theirs now, unfenced, and their own next try loads (0.2.17). In a run's act, the act is
    // refused `site_not_listed`.
    if (c.webNavigation.onErrorOccurred) {
      c.webNavigation.onErrorOccurred.addListener((d) => {
        if (d.frameId !== 0) return;
        const run = this.runOfTab(d.tabId);
        if (!run) return;
        const inStep = run.stepping === d.tabId;
        // A tab of the run's own: only a navigation that isn't the run's (the person's, the fence stopping it) gives it to them.
        if (!run.joined.has(d.tabId) && (inStep || run.backing === d.tabId || run.landing.has(d.tabId) || !/ERR_BLOCKED_BY_CLIENT/.test(String(d.error || "")))) return;
        const blocked = /ERR_BLOCKED_BY_CLIENT/.test(String(d.error || ""));
        if (inStep) run.stepError = offWhy(run, d.url);
        // Only the run's own act's refused move is the run's step; a block outside a step is the person's (or the page's own), and
        // is none of the run's.
        if (blocked && inStep) this.record(run, { op: "navigate", url: bareURL(d.url), error: offWhy(run, d.url) });
        this.giveBack(run, [d.tabId], !inStep).catch(() => {});
      });
    }
    // A tab or window a run's page opens joins the run only on its sites; anything else is closed.
    c.webNavigation.onCreatedNavigationTarget.addListener((d) => {
      const run = this.runOfTab(d.sourceTabId);
      if (!run) return;
      if (refuseURL(d.url, run.sites, run.allowed, run.full)) {
        c.tabs.remove(d.tabId);
        this.record(run, { op: "open", url: bareURL(d.url), error: offWhy(run, d.url) });
        return;
      }
      run.tabs.add(d.tabId);
      run.landing.add(d.tabId);
      this.tabRun.set(d.tabId, run.id);
      // Fenced, or closed: a pop-up Chrome's rules can't hold never stays open unfenced.
      this.fence(run, d.tabId).catch(() => {
        run.tabs.delete(d.tabId);
        this.tabRun.delete(d.tabId);
        Promise.resolve(c.tabs.remove(d.tabId)).catch(() => {});
        this.record(run, { op: "open", url: bareURL(d.url), error: "browser_unavailable" });
      });
      // The owner may have ungrouped or closed the run's group: the pop-up stays the run's, in a group made again if Chrome ended it.
      this.groupTab(run, d.tabId, run.windowId).catch(() => {});
    });
    c.tabs.onRemoved.addListener((tabId) => {
      // Its fence goes with it, whoever's it was and whatever the run knows of it: a rule naming a closed tab is never left behind.
      if (this.fenceIds.has(tabId)) this.unfence(tabId).catch(() => {});
      // A tab the person took back from a run and has now closed: the run's next step is told so no more.
      for (const r of this.runs.values()) r.taken.delete(tabId);
      const run = this.runOfTab(tabId);
      if (!run) return;
      run.tabs.delete(tabId);
      run.joined.delete(tabId);
      run.trail.delete(tabId);
      run.loads.delete(tabId);
      this.tabRun.delete(tabId);
      if (run.tab === tabId) run.tab = [...run.tabs][0] ?? null;
      // The person closed the run's last tab: that's their Stop. The run ends now (a hand-over open answers not now), rather than
      // saying the taf works until the idle sweep. A run still setting its first tab up has none yet and isn't touched.
      if (!run.tabs.size && run.opened && !run.stopped) this.stop(run.id, false, "person").catch(() => {});
    });
  }

  /**
   * The ids of a tab's fence rules (FENCE_RULES of them). A rule id must be a small positive integer (an int32), and a tab id can
   * be large (`tabId * 4` overflowed it, and the whole run failed as browser_unavailable), so each fenced tab takes the next ones
   * from a counter of this runner's own. Nothing but this runner adds session rules, and no run outlives it, so the runner clears
   * whatever an earlier service worker left as it's made.
   */
  async ruleIds(tabId) {
    // The clear made with the runner (`ready`), which every fence awaits, so a run starting beside another never has its rules
    // removed by it.
    await this.ready;
    if (!this.fenceIds.has(tabId)) {
      this.fenceIds.set(tabId, this.nextFence);
      this.nextFence += FENCE_RULES;
    }
    return fenceRange(this.fenceIds.get(tabId));
  }

  /**
   * Chrome's own rules for a run's tab (declarativeNetRequest session rules): Chrome says what `refuseURL` says, for every page
   * or frame request of the tab, before it's sent, whatever started it (a link, a redirect, a form, the page's own script). In
   * priority order, the highest winning (0.2.19):
   *   1. block every page and frame;
   *   2. allow the grant's sites, as `refuseURL` takes them (`fenceDomains`: one site each, never a local name or an address);
   *   3. block the sensitive ones: `SENSITIVE.sites` by domain, and any host with a label that names a bank or adult content
   *      (`SENSITIVE_LABELS_URLS`, the same words `sensitive()` tests, over a few patterns Chrome can hold);
   *   4. allow the sensitive sites the phone allowed by name, only within the grant's;
   *   5. block Chrome's own pages and the Web Store, which no grant opens, plain http, any address with user info
   *      (`x@` before the host), which `refuseURL` refuses outright, and any IP address or local name (`ADDRESS_URLS`,
   *      `address_private`), frames included: under the full scope no block-all stands behind it.
   *   6. every request of the tab, of any type, says it's an agent: Chrome's own User-Agent with `KIFF_USER` after it. It's the
   *      highest, since Chrome drops a header rule below a matching allow; it blocks nothing and allows nothing. Only that
   *      header says it: the page's `navigator.userAgent` and Chrome's client hints stay Chrome's own, and a site's service
   *      worker, which sends with no tab, sends without it (marking those would mark the owner's own visits to that site).
   * Their ids, from the tab's first (`fenceRange`): 0 block all, 1 the grant, 2 the sensitive sites, 3 the allowance, 4 Chrome's
   * own pages, 5 http, 6 user info, 7 to 9 kept for a view act's send blocks (`view`), then one for each of the label patterns,
   * then the KIFF-User rule, then two kept for a GET form's host (`sendFence`, `form`), then three kept for a form's held submit
   * (`formHold`), then the address rules, then the full scope's named-only labels.
   * A domain matches a site and its subdomains, as `within` does, so a grant of example.com never lets bank.example.com through,
   * nor google.com accounts.google.com. A pattern Chrome can't hold fails the fence, so the tab is never left unfenced
   * (`fenceFailed`). onBeforeNavigate stays as the record of a refused move and a backstop, not the guard.
   */
  async fence(run, tabId) {
    const dnr = this.chrome.declarativeNetRequest;
    if (!dnr) return;
    const gpc = await this.gpcOf(run);
    if (dnr.isRegexSupported && this.labelsHeld === undefined) {
      const said = await Promise.all([USER_INFO, ...ADDRESS_URLS, ...SENSITIVE_LABELS_URLS, ...NAMED_ONLY_LABELS_URLS].map((regex) => Promise.resolve(dnr.isRegexSupported({ regex })).catch(() => null)));
      this.labelsHeld = said.every((x) => x && x.isSupported);
    }
    if (this.labelsHeld === false) throw Object.assign(new Error("Chrome can't hold the sensitive-site pattern"), { code: "browser_unavailable" });
    const ids = await this.ruleIds(tabId);
    const frames = ["main_frame", "sub_frame"];
    const on = { tabIds: [tabId], resourceTypes: frames };
    const { granted, allowed } = fenceDomains(run.sites, run.allowed);
    const rules = [];
    if (!run.full) {
      rules.push({ id: ids[0], priority: 1, action: { type: "block" }, condition: on });
      if (granted.length) rules.push({ id: ids[1], priority: 2, action: { type: "allow" }, condition: { ...on, requestDomains: granted } });
      rules.push({ id: ids[2], priority: 3, action: { type: "block" }, condition: { ...on, requestDomains: [...SENSITIVE.sites] } });
    } else {
      // The full scope (docs/chrome.md, "Full scope"): no block-all. The named-only sites and labels are blocked (3), the Card's
      // named sites lift them (4), and sign-in and console pages and our own sites are blocked above any allow (5).
      rules.push({ id: ids[2], priority: 3, action: { type: "block" }, condition: { ...on, requestDomains: namedOnlyDomains() } });
      NAMED_LABEL_RULES.forEach((at, i) => rules.push({ id: ids[at], priority: 3, action: { type: "block" }, condition: { ...on, regexFilter: NAMED_ONLY_LABELS_URLS[i] } }));
      if (granted.length) rules.push({ id: ids[1], priority: 4, action: { type: "allow" }, condition: { ...on, requestDomains: granted } });
    }
    // The phone's one-site allowance is a listed grant's: under the full scope a sensitive site opens only where it's named.
    if (allowed.length && !run.full) rules.push({ id: ids[3], priority: 4, action: { type: "allow" }, condition: { ...on, requestDomains: allowed } });
    rules.push({ id: ids[4], priority: 5, action: { type: "block" }, condition: { ...on, requestDomains: run.full ? [...NEVER_OPENED, ...FULL.ours, ...FULL.signIn] : [...NEVER_OPENED] } });
    rules.push({ id: ids[5], priority: 5, action: { type: "block" }, condition: { ...on, regexFilter: "^http://" } });
    rules.push({ id: ids[6], priority: 5, action: { type: "block" }, condition: { ...on, regexFilter: USER_INFO } });
    ADDRESS_URLS.forEach((regexFilter, i) => rules.push({ id: ids[ADDRESS_RULES[i]], priority: 5, action: { type: "block" }, condition: { ...on, regexFilter } }));

    SENSITIVE_LABELS_URLS.forEach((regexFilter, i) => rules.push({ id: ids[10 + i], priority: 3, action: { type: "block" }, condition: { ...on, regexFilter } }));
    rules.push({
      // Above every allow, a view act's held path (11) included, so every request the tab makes says it's an agent.
      id: ids[10 + SENSITIVE_LABELS_URLS.length], priority: 20,
      action: { type: "modifyHeaders", requestHeaders: this.tabHeaders(gpc) },
      condition: { tabIds: [tabId], resourceTypes: REQUEST_TYPES },
    });
    rules.push(...this.typedRules(run, tabId, ids));
    await dnr.updateSessionRules({ removeRuleIds: ids, addRules: rules });
  }

  /**
   * What a run's fills typed in a tab leaves it only for where it was typed, or for the site a step's form names (docs/chrome.md,
   * "What a fill typed"). The send fence holds every request but a GET or HEAD; a GET can carry a value too, in an image's address,
   * a fetch, a beacon or a redirect. So each value a fill types is kept with the tab's host before it's typed, and a rule for each
   * way an address can carry it (with + for its spaces, encoded once, encoded twice; case aside) blocks any request of the tab
   * that does, to any other host. A subdomain of the host counts as the host, as a rule's domain does.
   *
   * Each is a plain filter, never a pattern: Chrome compiles a pattern within a small memory, which a sentence of fifty letters, or
   * sixteen accented ones, is past, and the fill would then be refused. A filter's own wildcard stands for its two other signs, which
   * only finds more. The limit: a value a script encodes otherwise, or sends a part of, isn't seen here.
   */
  typedRules(run, tabId, ids) {
    const kept = (run.typed && run.typed.get(tabId)) || [];
    const rules = [];
    kept.forEach((t, i) => {
      // Encoded as it was typed, then put in lower case: a letter outside ASCII and its other case encode differently.
      const v = [...t.typed].slice(0, TYPED_PATTERN_MAX).join("");
      const once = encodeURIComponent(v);
      // An address carries no space and nothing outside ASCII as it's sent, so a form with either can't be in one.
      const forms = [...new Set([v.replace(/ /g, "+"), once, encodeURIComponent(once)].map((x) => x.toLowerCase()))].filter((x) => /^[\x21-\x7e]+$/.test(x)).map((x) => x.replace(/[|^]/g, "*"));
      // A short value only whole: after = or /, and then a separator or the address's end (the filter's ^), so "Paris" typed as a
      // city leaves paris-skyline.jpg alone. A long one anywhere.
      const filters = [...t.typed].length < TYPED_ANYWHERE ? forms.flatMap((x) => ["=" + x + "^", "/" + x + "^"]) : forms;
      filters.forEach((filter, j) => rules.push({
        id: ids[TYPED_RULES[i * TYPED_FORMS + j]], priority: 40, action: { type: "block" },
        condition: { tabIds: [tabId], resourceTypes: REQUEST_TYPES, isUrlFilterCaseSensitive: false, urlFilter: filter, excludedRequestDomains: [...t.hosts] },
      }));
    });
    return rules;
  }

  /**
   * Keeps [value] as typed in [tabId] on [host], and holds it there (`typedRules`): false where Chrome won't take its rule, and
   * where the page's host can't be read, which leaves nowhere to hold it to.
   */
  async typedOn(run, tabId, value, host) {
    const typed = String(value || "").trim();
    const v = typed.toLowerCase();
    if ([...v].length < TYPED_LEAST) return true;
    if (!host) return false;
    if (!run.typed) run.typed = new Map();
    const kept = run.typed.get(tabId) || [];
    const was = kept.find((t) => t.value === v);
    if (was) was.hosts.add(host);
    else if (kept.length >= TYPED_MOST) return false; // never type a value unheld, nor let go of one held
    else kept.push({ value: v, typed, hosts: new Set([host]) });
    run.typed.set(tabId, kept);
    return this.typedHeld(run, tabId);
  }

  /**
   * Lets what [tabId]'s fills typed on [from], the page a step's form is on, go to [host] too: the step named a form that sends
   * there. What was typed on another site earlier in the tab stays where it was typed.
   */
  async typedSendsTo(run, tabId, host, from) {
    const kept = ((run.typed && run.typed.get(tabId)) || []).filter((t) => from && t.hosts.has(from));
    if (!host || !kept.length) return true;
    for (const t of kept) t.hosts.add(host);
    return this.typedHeld(run, tabId);
  }

  async typedHeld(run, tabId) {
    const dnr = this.chrome.declarativeNetRequest;
    if (!dnr) return false;
    const ids = await this.ruleIds(tabId);
    const rules = this.typedRules(run, tabId, ids);
    try {
      await dnr.updateSessionRules({ removeRuleIds: TYPED_RULES.map((i) => ids[i]), addRules: rules });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * The headers every request of a run's tab carries (the KIFF-User rule, and a held form's own request): the agent's User-Agent,
   * and with the person's yes (`gpc`), `Sec-GPC: 1`. They go with the tab's fence, when the run ends or the tab goes back to the
   * person (`unfence`).
   */
  tabHeaders(gpc) {
    const headers = [{ header: "user-agent", operation: "set", value: agentUA(this.userAgent) }];
    if (gpc) headers.push({ header: "sec-gpc", operation: "set", value: "1" });
    return headers;
  }

  /** Whether [run]'s tabs send Global Privacy Control: read once, at its first fence, and held to its end. */
  async gpcOf(run) {
    if (run.gpc == null) {
      // Two tabs fenced before the answer comes share the one read.
      if (!this.gpcReads.has(run)) this.gpcReads.set(run, Promise.resolve().then(() => this.askNoSale(run)).then((yes) => yes === true, () => false));
      run.gpc = await this.gpcReads.get(run);
    }
    return run.gpc;
  }

  async unfence(tabId) {
    const dnr = this.chrome.declarativeNetRequest;
    if (!dnr) return;
    const base = this.fenceIds.get(tabId);
    if (base == null) return;
    this.fenceIds.delete(tabId);
    await dnr.updateSessionRules({ removeRuleIds: fenceRange(base) }).catch(() => {});
  }

  /** Every fence rule goes (unpairing): those this runner knows, and any session rule left, as only this runner adds them. */
  async unfenceAll() {
    const dnr = this.chrome.declarativeNetRequest;
    if (!dnr) return;
    const ids = new Set();
    for (const base of this.fenceIds.values()) fenceRange(base).forEach((id) => ids.add(id));
    this.fenceIds.clear();
    if (dnr.getSessionRules) for (const r of (await dnr.getSessionRules().catch(() => [])) || []) ids.add(r.id);
    if (ids.size) await dnr.updateSessionRules({ removeRuleIds: [...ids] }).catch(() => {});
  }

  /**
   * The addresses the run's own work took tab [tabId] to, from its committed navigations, oldest first: `back` goes only to the one
   * before the last. A joined tab's starts at the address it joined at, so `back` there never reaches a page the person had before.
   */
  noteAddress(run, tabId, url) {
    if (run.backing === tabId || !run.tabs.has(tabId)) return;
    // In a joined tab, only the run's own act, while it waits for its page, adds a page (the commit listener gives any other back);
    // and never while the run is paused.
    if (run.joined.has(tabId) && (run.stepping !== tabId || run.paused)) return;
    const list = run.trail.get(tabId) || [];
    if (!list.length || !sameAddress(list[list.length - 1], url)) list.push(String(url));
    if (list.length > TRAIL_MAX) list.splice(0, list.length - TRAIL_MAX);
    run.trail.set(tabId, list);
  }

  /**
   * Puts [tabId] in [run]'s group, in [windowId]. A group Chrome ended (the person's tab given back emptied it) is made again, with
   * the run's working title; never an error for the step. `reuseDone`: the taf's done group in that window may work again (the
   * caller then names the group itself).
   */
  async groupTab(run, tabId, windowId, reuseDone = false) {
    const c = this.chrome;
    const into = (g) => (g == null ? Promise.resolve(null) : Promise.resolve(c.tabs.group({ groupId: g, tabIds: [tabId] })).then(() => g, () => null));
    let g = await into(run.groupId);
    if (g == null && reuseDone) g = await into(await this.tafGroup(doneKey(run), windowId));
    if (g != null) {
      run.groupId = g;
      return false;
    }
    run.groupId = await c.tabs.group({ tabIds: [tabId], createProperties: { windowId } });
    if (!reuseDone) await Promise.resolve(c.tabGroups.update(run.groupId, { title: this.workingTitle(run), color: "orange", collapsed: false })).catch(() => {});
    return true;
  }

  runOfTab(tabId) {
    const id = this.tabRun.get(tabId);
    return id ? this.runs.get(id) : null;
  }

  get active() {
    return [...this.runs.values()].some((r) => !r.stopped);
  }

  state() {
    return [...this.runs.values()].map((r) => ({
      id: r.id,
      taf: r.taf,
      // Whose run it is, by the grant its steps came under, and its tabs: the panel follows the tab (coachchat.js, tafOfTab).
      grant: r.grant,
      tab: r.tab,
      tabs: [...r.tabs],
      site: r.site,
      paused: r.paused,
      // Kept while its taf waits on the person's answer to its question, since then (waitFor).
      waiting: r.waiting || null,
      // The kiff/agents run its steps come under (planque's signed `agent_run`): the panel matches a question's run to it.
      agentRun: r.agentRun,
      // When a pause the person's use of the tab caused goes on by itself, while nothing holds it: the panel counts down too.
      going_on: this.goingOn(r) ? r.touch.at + TURN_QUIET_MS : null,
      stopped: r.stopped,
      // Started from a side panel here (its send's mark, `frontTab`): the panel words its page banner for it (coachchat.js).
      fromPanel: r.follow != null,
      hand: this.handOpen(r) ? { id: r.hand.id, words: r.hand.words, ref: r.hand.ref !== undefined, checkout: r.hand.checkout || null } : null,
      steps: r.steps.slice(-50),
      sent_data: { ...r.sentData },
    }));
  }

  record(run, entry) {
    run.steps.push({ at: Date.now(), ...entry });
    // What the send fence cost, by act kind: a step it failed with sent_data counts for its kind, the whole run long, so a
    // site where fencing a kind hurts shows. The step log keeps only its last 50.
    if (entry.error === "sent_data") {
      const kind = entry.kind || entry.op;
      run.sentData[kind] = (run.sentData[kind] || 0) + 1;
    }
    // The run's site is the run's own page's: a step that reached one. A refused move names where the page tried to go, not
    // where the run is, so it leaves the site as it was (0.2.17).
    if (entry.url && !entry.error) {
      try {
        run.site = new URL(entry.url).hostname;
      } catch {
        // a step without a readable URL keeps the last site
      }
    }
    this.onChange(this.state());
    this.queueBars();
    // Every Pause, Resume and Stop goes through here, whoever made it: planque hears the run's new state.
    if (RUN_STATES[entry.op]) {
      Promise.resolve(this.onRunState({ run: run.id, state: RUN_STATES[entry.op], at: new Date(this.now()).toISOString() })).catch(() => {});
    }
  }

  /**
   * The person pressed Stop on the bar in a run's tab: the run's browser work ends at once, as the panel's Stop does, and
   * planque's next step for it is answered `stopped` (the taf is told the person stopped it). Its tabs stay, as with Stop.
   */
  async stopByPerson(tabId) {
    const run = this.runOfTab(tabId);
    if (!run || run.stopped) return;
    await this.stop(run.id, false, "person");
  }

  /**
   * A press on the floating bar (bar.js), for run [runId]: Go to its tab, Pause, Resume or Stop, as the panel's own buttons do.
   * Only a run this Chrome holds and that still lives; anything else does nothing.
   */
  async barPress(runId, act, tabId = null) {
    const run = this.runs.get(runId);
    if (!run || run.stopped) return { error: "no_run" };
    // Resume gives power back: only from the run's own tab, never from a bar drawn on another page (bar.js shows it only there).
    if (act === "resume" && !run.tabs.has(tabId)) return { error: "not_here" };
    if (act === "go") return this.goTo(runId);
    if (act === "pause") return this.pause(runId);
    if (act === "resume") return this.resume(runId);
    if (act === "stop") return this.stop(runId, false, "person");
    return { error: "bad_act" };
  }

  /** What the bar says for [run]: in the extension's words, with its buttons' labels. */
  barState(run, here) {
    const taf = run.taf || "taf";
    const say = (key, sub, or) => this.say(key, sub) || or;
    return {
      run: run.id,
      here,
      paused: !!run.paused,
      // On the run's own tab, at the top, where it works ("Rae is working here"); elsewhere, at the foot, who works.
      words: run.paused ? say("bar_paused", [taf], taf) : run.waiting ? say("bar_waiting", [taf], taf) : here ? say("working_here", [taf], taf) : say("working", [taf], taf),
      // A pause the person's use of the tab caused, that will go on by itself: the time it goes on, and the words with "{n}" for
      // the seconds left, which the bar counts down. Pause stops it (condition 6).
      soon: this.goingOn(run) ? { until: run.touch.at + TURN_QUIET_MS, words: say("bar_going_on", ["{n}"], "Going on in {n} s · Pause stops it") } : null,
      labels: { go: say("bar_go", [], "Go to its tab"), pause: say("pause", [], "Pause"), resume: say("resume", [], "Resume"), stop: say("stop", [], "Stop") },
    };
  }

  /** Whether [run] is paused by the person's use of its tab and will go on by itself, with nothing holding it. */
  goingOn(run) {
    const t = run.touch;
    return !!(t && t.allowed && !t.hold && run.paused === "owner" && !run.stopped);
  }

  /** Brings the bars up to date, one sync at a time; a change while one runs is taken by the next. */
  queueBars() {
    if (this.barsQueued) return this.barsQueued;
    const before = this.barsRunning || Promise.resolve();
    this.barsQueued = before.then(() => {
      this.barsQueued = null;
      this.barsRunning = this.syncBars().catch(() => {});
      return this.barsRunning;
    });
    return this.barsQueued;
  }

  /**
   * The floating bar (D1 v2, docs/chrome.md, "While a taf works"): while a run lives, the tab in front of each normal window
   * shows it, for the run whose tab it is or else the first live run; with none, it goes from every tab it was on. Only https
   * tabs, which the extension may reach; Chrome's own pages and the like are left alone. Nothing is read from those tabs: the
   * bar is drawn in them, and that's all.
   */
  async syncBars() {
    const live = [...this.runs.values()].filter((r) => !r.stopped && r.tab != null);
    const want = new Map();
    if (live.length) {
      // A tab a finished run left (its "· done" group) shows no run's bar: under another run's Pause and Stop, it read as if the
      // run it showed were still working there.
      const left = new Set(Object.values(await this.doneTabs()).flatMap((d) => (d && d.tabs ? d.tabs : []).map((t) => (typeof t === "number" ? t : t.id))));
      const wins = await (async () => this.chrome.windows.getAll({ windowTypes: ["normal"] }))().catch(() => []);
      for (const w of wins || []) {
        const [tab] = await (async () => this.chrome.tabs.query({ active: true, windowId: w.id }))().catch(() => []);
        if (!tab || typeof tab.id !== "number" || !/^https:\/\//.test(tab.url || "")) continue;
        const own = this.runOfTab(tab.id);
        if (!own && left.has(tab.id)) continue;
        const run = own && !own.stopped ? own : live[0];
        want.set(tab.id, this.barState(run, run.tabs.has(tab.id)));
      }
    }
    for (const t of this.barTabs || []) {
      if (!want.has(t)) await this.inTab(t, () => globalThis.TafsBar && globalThis.TafsBar.hide()).catch(() => {});
    }
    await this.syncSigns(live);
    for (const [t, s] of want) {
      try {
        await this.noteDrawn(t);
        await this.chrome.scripting.executeScript({ target: { tabId: t }, files: ["src/bar.js"] });
        await this.inTab(t, (x) => globalThis.TafsBar.show(x), [s]);
      } catch {
        // A page that can't take it is no reason to fail: the panel and the group still show the run.
      }
    }
    this.barTabs = new Set(want.keys());
  }

  /**
   * The signs on the page (signs.js): the glow on the tab each run works in, while it works; not while it's paused, and gone
   * from a tab no run works in any more. The pointer and the outline go with the glow (a pause takes all three away); the next
   * read or act puts the pointer back.
   */
  async syncSigns(live) {
    const want = new Set(live.filter((r) => !r.paused && r.tab != null && r.tabs.has(r.tab)).map((r) => r.tab));
    for (const t of this.signTabs || []) {
      if (!want.has(t)) await this.signsOff(t);
    }
    for (const t of want) {
      try {
        await this.noteDrawn(t);
        await this.chrome.scripting.executeScript({ target: { tabId: t }, files: ["src/signs.js"] });
        await this.inTab(t, () => globalThis.TafsSigns.working());
      } catch {
        // A page that can't take it is no reason to fail: the bar, the panel and the group still show the run.
      }
    }
    this.signTabs = want;
  }

  /** Tab [t] is about to get the bar or the signs: kept, before they're drawn, for a later worker's sweep. */
  async noteDrawn(t) {
    if (this.drawn.has(t)) return;
    this.drawn.add(t);
    if (this.drawnStore) await this.drawnStore.set([...this.drawn]).catch(() => {});
  }

  /**
   * A worker that starts again holds no run (they're forgotten as it stops), so no page should still say a taf works there.
   * The bar and the signs go from the tabs an earlier worker drew them in (drawnStore), and from no other: a tab no run ever
   * touched (a bank, an account page) gets nothing run in it. The list is emptied after.
   */
  async sweepDrawn() {
    if (!this.drawnStore) return;
    const ids = ((await this.drawnStore.get().catch(() => [])) || []).filter((t) => typeof t === "number" && !this.drawn.has(t));
    await Promise.all(ids.map((t) => this.inTab(t, () => {
      if (globalThis.TafsSigns) globalThis.TafsSigns.off();
      if (globalThis.TafsBar) globalThis.TafsBar.hide();
    }).catch(() => {})));
    await this.drawnStore.set([...this.drawn]).catch(() => {});
  }

  /** Every sign leaves tab [t] at once: the glow, the outline and the pointer. */
  signsOff(t) {
    return this.inTab(t, () => globalThis.TafsSigns && globalThis.TafsSigns.off()).catch(() => {});
  }

  /** The words beside the pointer for a step of kind [kind] ("Clicking"), or none. */
  pointerWords(kind) {
    return POINTER_KINDS.has(kind) ? this.say("pointer_" + kind) || "" : "";
  }

  /**
   * The owner touched a run's tab: that run pauses. It waits for Resume, unless the person said yes to it going on by itself
   * (`goOnAfterUse`): then it goes on TURN_QUIET_MS after their last input, if nothing in the six conditions holds it
   * (`goOn`, docs/chrome.md "When you use its tab"). [info] says what they typed into, never what: a secret or personal field,
   * and the field's ref.
   */
  ownerInput(tabId, info = {}) {
    const run = this.runOfTab(tabId);
    if (!run || run.stopped) return;
    // The tab is the person's once they touch it: what they send is theirs, never the run's held fence's to stop. A send it
    // stopped from the moment of their touch (`at`, page.js) is theirs too, never counted as the act's. Their pointer moving
    // during an aim (`move`) only pauses: the fence stays held, so the send the taf's own act makes is still stopped.
    if (run.held && info.move !== true) this.dropHeld(run, true, typeof info.at === "number" ? info.at : null);
    // While a step is handed to the person, their typing in the page is what was asked: it pauses nothing, and a touch after
    // Done or Not now pauses as before.
    if (this.handOpen(run)) return;
    // A Pause, or a pause for failures, waits for Resume whatever happens in the tab.
    if (run.paused && !run.touch) return;
    if (!run.paused) {
      run.paused = "owner";
      run.at = this.now();
      run.touch = { tab: tabId, at: this.now(), url: null, hold: null, fields: new Set(), allowed: false };
      this.record(run, { op: "pause", by: "owner" });
      this.goOnLater(run);
    }
    const t = run.touch;
    t.at = this.now();
    if (info.secret || info.personal) t.hold = t.hold || "personal";
    if (typeof info.field === "string" && info.field) t.fields.add(info.field);
    if (t.allowed) this.onChange(this.state());
    this.queueBars();
  }

  /**
   * Waits for the person to stop using the run's tab, then lets it go on (`goOn`). Only for a run the touch paused and the
   * person said yes to; each new input starts the wait again, and a Pause or Stop ends it.
   */
  async goOnLater(run) {
    const t = run.touch;
    if (!t) return;
    const tab = await this.chrome.tabs.get(t.tab).catch(() => null);
    t.url = tab ? tab.url || "" : "";
    // Without Chrome's `cookies` permission a sign-in by a script can't be seen (condition 4), so nothing goes on by itself.
    t.allowed = !!(this.chrome.cookies && this.chrome.cookies.onChanged) && !!(await Promise.resolve(this.goOnAfterUse(run)).catch(() => false));
    if (!t.allowed || run.touch !== t) return;
    this.onChange(this.state());
    this.queueBars();
    for (;;) {
      if (run.touch !== t || run.stopped || run.paused !== "owner") return;
      const left = t.at + TURN_QUIET_MS - this.now();
      if (left <= 0) break;
      await this.sleep(left);
    }
    await this.goOn(run, t);
  }

  /**
   * Why a run the person paused by using its tab waits for Resume instead of going on by itself, or null (the six
   * conditions): something personal typed (1) or a sign-in seen (4), noted as it happened; a step handed to
   * the person (5); the tab moved, left the run's sites or is on a sensitive site (3); or it's a sign-in, payment or checkout
   * page now (3, 4). A Pause (6) never gets here. Field by field (2) is the act's own check (`heldField`).
   */
  async holdOf(run, t) {
    if (t.hold) return t.hold;
    if (this.handOpen(run)) return "hand";
    const tab = await this.chrome.tabs.get(t.tab).catch(() => null);
    const url = tab ? tab.url || "" : "";
    if (!tab || !t.url || !sameAddress(url, t.url)) return "moved";
    if (refuseURL(url, run.sites, run.allowed, run.full) || sensitive(hostOf(url))) return "site";
    const kind = await this.inTab(t.tab, () => globalThis.TafsPage.pageKind()).catch(() => null);
    if (!kind) return "unread";
    if (kind.filledPassword) return "signed_in";
    if (kind.signIn || kind.payment || kind.checkout) return "page";
    return null;
  }

  /** The person stopped using the run's tab TURN_QUIET_MS ago: it goes on, or says why it waits for Resume. */
  async goOn(run, t) {
    const why = await this.holdOf(run, t);
    if (run.touch !== t || run.stopped || run.paused !== "owner") return;
    if (why) {
      t.hold = why;
      this.onChange(this.state());
      this.queueBars();
      return;
    }
    run.touch = null;
    run.paused = null;
    run.failures = 0;
    run.last = null;
    run.at = this.now();
    // The fields they filled stay theirs for the rest of the run, and its next step mustn't submit (condition 2).
    run.wentOn = { fields: t.fields, next: true };
    this.record(run, { op: "resume", by: "itself" });
  }

  /**
   * Whether [act], the first act or any act on a field the person filled, is one a run that went on by itself mustn't take
   * (condition 2): a field they filled is never typed into, cleared or changed, and the next step submits nothing.
   * Such a run pauses again, for Resume.
   */
  heldField(run, page, act) {
    const went = run.wentOn;
    if (!went || !act) return false;
    const next = went.next;
    went.next = false;
    if (act.ref && went.fields.has(act.ref) && ["fill", "press", "check", "select"].includes(act.kind)) return true;
    return next && submitting(page, act);
  }

  /**
   * A cookie the run's sites set while the person used its tab, read by its name and flags only, never its value: a session
   * cookie means they may have signed in, so the run waits for Resume (condition 4). Under the full scope the run's sites are
   * every site its tabs went to (`trailSites`), named or not.
   */
  cookieChanged(change) {
    if (!change || change.removed || !change.cookie) return;
    const c = change.cookie;
    const host = String(c.domain || "").replace(/^\./, "").toLowerCase();
    const session = c.session === true || c.httpOnly === true || /sess|sid|auth|token|login|logged|user/i.test(String(c.name || ""));
    if (!host || !session) return;
    for (const run of this.runs.values()) {
      const t = run.touch;
      if (!t || run.stopped) continue;
      const sites = run.full ? [...(run.sites || []), ...trailSites(run)] : run.sites || [];
      if (sites.some((s) => host === s || host.endsWith("." + s) || s.endsWith("." + host))) t.hold = t.hold || "signed_in";
    }
  }

  /**
   * The panel's head (D2): brings a live run's tab to the front, in its window. Nothing else: no act, no read. A run this
   * Chrome doesn't hold, or one stopped or with no tab yet, is `no_run`.
   */
  async goTo(runId) {
    const run = this.runs.get(runId);
    if (!run || run.stopped || run.tab == null) return { error: "no_run" };
    await this.chrome.tabs.update(run.tab, { active: true });
    if (run.windowId != null && this.chrome.windows && this.chrome.windows.update) {
      await Promise.resolve(this.chrome.windows.update(run.windowId, { focused: true })).catch(() => {});
    }
    return {};
  }

  pause(runId) {
    const run = this.runs.get(runId);
    if (run && !run.stopped) {
      // Pause always waits for the person: a countdown under way stops, and a run the touch had already paused stays paused.
      const was = run.paused;
      run.touch = null;
      run.paused = "owner";
      run.at = this.now();
      if (run.held) this.dropHeld(run);
      if (!was) this.record(run, { op: "pause", by: "owner" });
      else this.queueBars();
    }
  }

  resume(runId) {
    const run = this.runs.get(runId);
    if (run && !run.stopped) {
      // The person's own Resume: what they filled is theirs to have the taf go on with.
      run.touch = null;
      run.wentOn = null;
      run.paused = null;
      run.failures = 0;
      run.last = null;
      run.at = this.now();
      this.record(run, { op: "resume" });
    }
  }

  /**
   * Ends a run. Its tabs stay open (the group renamed "· done"): the person sees the pages the taf worked on, and nothing opens and
   * closes under them. Only the latest finished run of each taf keeps its tabs: that taf's next run closes them when it opens.
   * `close` closes them at once instead: unpairing, and a run that failed to set up.
   */
  async stop(runId, close = false, by = null) {
    const run = this.runs.get(runId);
    if (!run || run.stopped) return;
    run.stopped = true;
    if (run.held) await this.dropHeld(run);
    this.tellLate(run);
    this.record(run, by ? { op: "stop", by } : { op: "stop" });
    // A run that never loaded a page has nothing of the person's to keep: its blank tab goes, as before. One the person stopped
    // says done at once: nothing of the taf's will follow it in the grace.
    // The person's Stop hands a tab of theirs that joined the run back to them: out of the group, still open; so does the end of
    // a paused run by the taf's newer one.
    await this.closeRun(run, close || !run.opened, by != null, by === "person" || by === "newer_run");
    // The panel hears the run without its tabs at once, not at the next change.
    this.onChange(this.state());
    this.queueBars();
  }

  /**
   * The taf's turn is over, in tafs cloud's word (its chat says it isn't working, read by the panel): its run here stops saying it
   * works (the bar, the panel's card, the group, now "· done") instead of waiting for the idle sweep. Only a run with nothing
   * under way: no step running, none for TURN_QUIET_MS, no step handed to the person. A run the person paused, or one kept
   * while the taf's question waited, ends with its turn too: nothing will resume it (docs/chrome.md, "A taf's question").
   *
   * It isn't a Stop: planque isn't told the run stopped, and the run is forgotten here, as after the worker restarts. planque
   * keeps a taf's run for its next call (chromeRunIdle), so the person's next message may come back to it: a call that opens a
   * page finds none in it and goes on in a new run (planque's `restart`), and a bare read is answered `no_page`; neither is
   * told "the owner stopped this run".
   */
  async endTurn(runId) {
    const run = this.runs.get(runId);
    if (!run || run.stopped || this.tails.has(run.id) || this.handOpen(run)) return { ended: false };
    // Too soon after its last step: the panel asks again once it's quiet that long, if tafs cloud still says so then.
    const quiet = this.now() - run.at;
    if (quiet < TURN_QUIET_MS) return { ended: false, retryIn: TURN_QUIET_MS - quiet };
    run.stopped = true; // a step racing in while its tabs are let go is refused, not run in them
    await this.closeRun(run, false, true);
    this.runs.delete(run.id);
    this.onChange(this.state());
    this.queueBars();
    return { ended: true };
  }

  async stopAll() {
    for (const id of [...this.runs.keys()]) await this.stop(id, true);
    await this.closeAllDone();
    await this.unfenceAll();
  }

  async doneTabs() {
    if (!this.done) {
      this.done = (this.doneStore && (await this.doneStore.get())) || {};
      // A worker that stopped during a finished run's grace never greyed its group: every kept one says done now.
      // An entry kept before 0.2.16 is keyed by the taf's name alone: it's still greyed and closed at unpairing, but no run's key
      // (always its grant's) ever matches it, so a taf of the same name under another grant never takes its tabs or group.
      for (const [key, left] of Object.entries(this.done)) if (left && left.group != null) await this.greyGroup(left.name || key, left.group);
    }
    return this.done;
  }

  /**
   * What a taf's last finished run left: its tabs close (and a window of its own), once, and the record goes. `gently` (a taf's next run):
   * a kept tab is the person's now, so it closes only while it is still at the address the run left it and isn't the tab in front
   * of the window they are using; one they moved or are using stays, leaving the run's group if it's still in it (never a group of
   * the person's own), and so does a window of its own that still holds one. Unpairing closes them all.
   */
  async closeDone(key, gently = false, keep = null, keepWindow = null) {
    const done = await this.doneTabs();
    const left = done[key];
    if (!left) return;
    delete done[key];
    if (this.doneStore) await this.doneStore.set(done);
    const c = this.chrome;
    const close = [];
    const spared = [];
    let kept = false;
    for (const t of left.tabs) {
      const id = typeof t === "number" ? t : t.id;
      // The taf's next run holds it again (the tab in front, joined once more), or another run does: it's that run's now.
      if ((keep && keep.has(id)) || this.tabRun.has(id)) {
        kept = true;
        continue;
      }
      // A tab of the person's that joined the run is theirs: never closed, whatever ends; at most it leaves the run's group.
      if (typeof t !== "number" && t.joined) {
        const tab = await c.tabs.get(id).catch(() => null);
        if (tab && left.group != null && tab.groupId === left.group) spared.push(id);
        continue;
      }
      if (!gently) {
        close.push(id);
        continue;
      }
      const tab = await c.tabs.get(id).catch(() => null);
      if (!tab) continue; // already gone
      const win = tab.active ? await c.windows.get(tab.windowId).catch(() => null) : null;
      const inUse = tab.active && win && win.focused;
      // Not moved while it's still loading the page it was saved with: that page hasn't come in yet.
      const moved = typeof t !== "number" && t.url != null && (tab.url || "") !== t.url && (tab.pendingUrl || "") !== t.url;
      if (inUse || moved) {
        kept = true;
        // Still in the run's own group: it leaves it. One the person put in a group of their own stays there.
        if (left.group != null && tab.groupId === left.group) spared.push(id);
      } else close.push(id);
    }
    if (close.length) await c.tabs.remove(close).catch(() => {});
    // A tab the person has taken stays where it is, but leaves the taf's "· done" group: that group named a run that is over,
    // and Chrome ends a group once it's empty. So a person who watches each run doesn't collect one done group per run.
    if (spared.length) await c.tabs.ungroup(spared).catch(() => {});
    if (left.window != null && !kept && left.window !== keepWindow) await c.windows.remove(left.window).catch(() => {});
  }

  /**
   * The taf's group in [windowId] to work in again (one group per taf per window): its last finished run's, while Chrome still
   * has it in that window. Null when there is none, or Chrome can't say.
   */
  async tafGroup(key, windowId) {
    const left = (await this.doneTabs())[key];
    if (!left || left.group == null || !this.chrome.tabGroups.get) return null;
    const g = await Promise.resolve(this.chrome.tabGroups.get(left.group)).catch(() => null);
    return g && g.windowId === windowId ? left.group : null;
  }

  async closeAllDone() {
    for (const key of Object.keys(await this.doneTabs())) await this.closeDone(key);
  }

  /** A run that ended leaves its tabs as the taf's last: an earlier run's of the same taf close now. */
  async leaveDone(run) {
    const key = doneKey(run);
    await this.closeDone(key, true);
    const done = await this.doneTabs();
    const tabs = [];
    const blank = [];
    for (const id of run.tabs) {
      const tab = (await this.chrome.tabs.get(id).catch(() => null)) || {};
      const url = tab.url || null;
      // A tab of the run's own that never got past its blank page shows the person nothing the taf did: it closes with the run,
      // rather than stay in the "· done" group, loading nothing. One whose first page is still loading (Chrome's `pendingUrl`)
      // stays: the person sees the page the taf opened.
      const loading = tab.pendingUrl && !isBlank(tab.pendingUrl);
      if (!run.joined.has(id) && (url == null || isBlank(url)) && !loading) blank.push(id);
      // A loading tab is saved with the page it's going to, not its blank one: once that page is in, closeDone would otherwise
      // read it as moved, the person's, and leave it open and out of the group.
      else {
        const saved = loading && (url == null || isBlank(url)) ? tab.pendingUrl : url;
        tabs.push(run.joined.has(id) ? { id, url: saved, joined: true } : { id, url: saved });
      }
    }
    if (blank.length) await Promise.resolve(this.chrome.tabs.remove(blank)).catch(() => {});
    done[key] = { name: run.taf || "taf", tabs, window: run.ownWindow && run.windowId != null ? run.windowId : null, group: run.groupId ?? null };
    if (this.doneStore) await this.doneStore.set(done);
  }

  /**
   * A finished run's group says done (grey) only after DONE_GRACE_MS: a taf works in a few calls, each its own run, and its next run
   * in that time cancels it, so the person sees the group stay amber while the taf works and waits, not blink grey between calls.
   */
  greyLater(key, name, groupId) {
    const mark = {};
    this.greying.set(key, mark);
    Promise.resolve(this.sleep(DONE_GRACE_MS)).then(() => {
      if (this.greying.get(key) !== mark) return; // the taf's next run started: its group is the one that counts
      this.greying.delete(key);
      return this.greyGroup(name, groupId);
    }).catch(() => {});
  }

  /**
   * The run's group says that its taf is working, in the extension's own words ("Rae is working"), for as long as the run
   * lives: one of the signals, with the bar and the action's badge, that a taf is at work in this Chrome. Its end turns it
   * grey, "· done".
   */
  workingTitle(run) {
    const taf = run.taf || "taf";
    return "tafs · " + (this.say("working", [taf]) || taf);
  }

  greyGroup(taf, groupId) {
    return Promise.resolve(this.chrome.tabGroups.update(groupId, { title: this.doneTitle(taf), color: "grey" })).catch(() => {});
  }

  /** A group whose run is over, in the extension's words ("Rae is done"), as `workingTitle` is while it works. */
  doneTitle(taf) {
    const name = taf || "taf";
    return "tafs · " + (this.say("group_done", [name]) || name + " · done");
  }

  async closeRun(run, close = true, doneNow = false, handBack = false) {
    // After the last step there's no next one: the held fence stays up until the run lets its tabs go, here, and a send it
    // stopped is in the run's record.
    if (run.held) await this.dropHeld(run);
    this.tellLate(run);
    // A step still handed to the person ends with the run: planque is told "not now", not left to its 30 minutes.
    if (run.hand) this.endHand(run, "declined");
    for (const t of run.tabs) {
      // The bar and the signs go with the run: the tab is the person's again (the next sync takes the bar from any other tab).
      await this.inTab(t, () => globalThis.TafsBar && globalThis.TafsBar.hide()).catch(() => {});
      await this.signsOff(t);
      this.tabRun.delete(t);
      await this.unfence(t);
      await this.privacyControlOff(run, t);
    }
    // A tab of the person's that joined the run is never closed by the extension. Their Stop, and an end that closes the run's
    // tabs (unpairing, a run that couldn't be set up), give it back out of the group; any other end leaves it in the "· done" group.
    const joined = [...run.tabs].filter((t) => run.joined.has(t));
    if (joined.length && (close || handBack)) {
      await Promise.resolve(this.chrome.tabs.ungroup(joined)).catch(() => {});
      for (const t of joined) {
        run.tabs.delete(t);
        run.joined.delete(t);
      }
    }
    if (!close) {
      // The run's tabs are the person's now: no longer the run's, in a group that says it is done. Nothing of the run's closes.
      if (run.groupId != null) {
        const taf = run.taf || "taf";
        if (doneNow) {
          this.greying.delete(doneKey(run));
          await this.greyGroup(taf, run.groupId);
        } else this.greyLater(doneKey(run), taf, run.groupId);
      }
      await this.leaveDone(run);
      run.tabs.clear();
      run.joined.clear();
      run.trail.clear();
      run.tab = null;
      return;
    }
    // A window of the run's own goes with it; in the owner's window, only the run's own tabs close, never theirs.
    // The run's tabs always close, wherever they are now (the owner may have dragged one out of the run's window); a window of
    // the run's own goes after them, and the owner's window never does.
    if (run.tabs.size) await this.chrome.tabs.remove([...run.tabs]).catch(() => {});
    if (run.ownWindow && run.windowId != null) await this.chrome.windows.remove(run.windowId).catch(() => {});
    run.tabs.clear();
    run.trail.clear();
    run.tab = null;
  }

  /**
   * Runs one checked step and answers `{page}` (the tab read back) or `{error: {code, detail?}}`. The step was already
   * verified as planque's (protocol.checkStep); this holds the site and the act rules again.
   */
  handle(step, { startBy = null } = {}) {
    // One step at a time in a run, as a person works one tab: two acts never overlap (a double click, or a read in the
    // middle of an act). The next waits for the one running; Stop and Pause don't wait.
    // A step whose turn comes after `startBy` (planque stopped waiting for it: relay.js) is never run: answered
    // `step_expired`, so pages a taf sent at once and gave up on don't keep opening in the person's Chrome one by one.
    const prior = this.tails.get(step.run) || Promise.resolve();
    const mine = prior.then(() =>
      startBy != null && this.now() > startBy
        ? { error: { code: "step_expired", detail: "its turn came after planque stopped waiting: another step of this run was running" } }
        : this.handleOne(step, startBy));
    const tail = mine.catch(() => {});
    this.tails.set(step.run, tail);
    tail.then(() => {
      if (this.tails.get(step.run) === tail) this.tails.delete(step.run);
    });
    return mine;
  }

  async handleOne(step, startBy = null) {
    if (startBy != null) this.answerBy.set(step.run, startBy);
    let out;
    try {
      out = await this.handleStep(step);
    } finally {
      this.answerBy.delete(step.run);
    }
    const run = this.runs.get(step.run);
    if (run) run.at = this.now();
    return out;
  }

  /**
   * Ends, as Stop does, the runs nobody sent a step to for RUN_IDLE_MS, or for PAUSED_IDLE_MS since a paused one's last step,
   * pause or Resume. Called by the service worker's alarm.
   */
  async sweep() {
    for (const run of [...this.runs.values()]) {
      if (run.stopped || this.tails.has(run.id) || this.handOpen(run)) continue; // a person takes longer than the idle limit
      const idle = this.now() - run.at;
      // Asked early, once since its last step, so planque keeps the run for the answer before its own idle time is up.
      if (!run.paused && !run.waiting && idle > WAITING_ASK_MS && idle <= RUN_IDLE_MS) {
        if ((run.waitChecked || 0) <= run.at) await this.stillWaiting(run);
        continue;
      }
      if (idle > (run.paused ? PAUSED_IDLE_MS : RUN_IDLE_MS)) {
        if (!run.paused && (await this.stillWaiting(run))) continue;
        if (run.stopped) continue; // stopped while tafs cloud was asked
        run.stopped = true;
        run.waiting = null;
        if (run.held) await this.dropHeld(run);
        this.tellLate(run);
        this.record(run, { op: "stop", by: "idle" });
        await this.closeRun(run, false, true);
      }
    }
  }

  /**
   * Whether an idle run is kept because its taf waits on the person's answer to its question: within WAITING_MAX_MS of its
   * last step, while tafs cloud says so (asked at most every WAITING_CHECK_MS for a run already kept, whether or not the
   * read worked; a run not kept is asked once early, WAITING_ASK_MS after its last step, and once at the idle limit). A run kept and then
   * not read as waiting (answered, the question lapsed) ends as any idle run; one tafs cloud can't be read for meanwhile
   * stays kept.
   */
  async stillWaiting(run) {
    if (this.now() - run.at > WAITING_MAX_MS) return false;
    if (run.waiting && this.now() - (run.waitChecked || 0) < WAITING_CHECK_MS) return true;
    let waits;
    try {
      waits = (await this.waitsOnPerson({ id: run.id, taf: run.taf, grant: run.grant, agentRun: run.agentRun })) === true;
    } catch {
      // Unread, a kept run stays kept and is asked again after WAITING_CHECK_MS, never on every sweep.
      run.waitChecked = this.now();
      return !!run.waiting;
    }
    run.waitChecked = this.now();
    if (waits) this.waitFor(run.id);
    return waits;
  }

  /**
   * Run [runId]'s taf waits on the person's answer to its question (the panel or the sweep read it in tafs cloud's chat): the
   * run and its tab are kept past the idle limit, the bar says the taf is waiting for the person, and planque hears `waiting`,
   * so the step after the answer goes on in the same tab. Only a run with no step running and none handed to the person.
   */
  waitFor(runId) {
    const run = this.runs.get(runId);
    if (!run || run.stopped || run.paused || this.tails.has(run.id) || this.handOpen(run)) return { waiting: false };
    if (!run.waiting) {
      run.waiting = this.now();
      this.record(run, { op: "wait" });
    }
    return { waiting: true };
  }

  async handleStep(step) {
    let run = this.runs.get(step.run);
    if (run && !(Array.isArray(step.sites) && step.sites.every((s) => run.sites.includes(s)))) {
      return { error: { code: "bad_step", detail: "a run's sites never grow" } };
    }
    if (!run) {
      // The grant's sites, as the paired phone signed them when the owner approved the grant: never planque's word alone.
      // The owner's full scope, as the phone signed it (v2): any public site, the named sites with their kinds of write. Its
      // signature is checked once, here; a listed grant's by checkSites.
      const named = fullScoped(step) ? await checkFullSites(step, this.paired()) : null;
      if (fullScoped(step) ? named === null : !(await checkSites(step, this.paired()))) return { error: { code: "bad_step", detail: "the sites aren't the phone's" } };
      run = {
        full: named !== null,
        named: named ? new Map(named.map((n) => [n.site, n.acts])) : null,
        id: step.run,
        taf: String(step.taf || "").slice(0, 60),
        grant: typeof step.grant === "string" ? step.grant : "",
        sites: step.sites,
        // A sensitive site opens only on the paired phone's own signed allowance for this grant, never planque's word.
        allowed: await checkAllowances(step.sensitive_allowed, { ...(this.paired() || {}), grant: step.grant }),
        windowId: null,
        ownWindow: false,
        groupId: null,
        tabs: new Set(),
        joined: new Set(), // tabs of the person's that joined the run: never closed by the extension
        // The run the person started from a side panel, as planque's signed step names it (`agent_run`): what lets the tab in
        // front of that panel's window join. None (a schedule, an event, the phone): the run opens its own tab.
        agentRun: typeof step.agent_run === "string" && step.agent_run ? step.agent_run : null,
        follow: null, // the panel's window, for a run started there: Chrome follows the run's tab while that panel is open
        tab: null,
        trail: new Map(), // tab id → the addresses the run's work took it to (noteAddress), for `back`
        loads: new Map(), // tab id → what its documents loaded, as far as a site's refusal goes (tabLoads)
        stepping: null, // the tab an open or act of the run's is working in, until its page has loaded: a commit there then is the run's
        stepError: null, // why that act failed in a joined tab, said by the navigation listeners (site_not_listed)
        taken: new Set(), // tabs the person moved while the run was on them (joined, or its own): its next read, act or hand-over is given_back
        landing: new Set(), // a tab a page of the run's opened (a pop-up): its first page is the run's, not the person's
        backing: null, // the tab a `back` is moving now: its commits aren't the run's new pages
        token: randomId(),
        pages: new Map(),
        paused: null,
        stopped: false,
        waiting: null, // since when its taf waits on the person's answer to its question (waitFor)
        waitChecked: 0, // when tafs cloud was last asked whether it still does (stillWaiting)
        failures: 0,
        last: null, // the last act, the read it was planned from and the page it answered with
        at: this.now(), // when its last step began or ended
        steps: [],
        sentData: {}, // act kind (or op, for a view) → how many steps the send fence failed with sent_data
        site: "",
        gpc: null, // whether its tabs send Global Privacy Control, read once before its first tab is fenced (`gpcOf`)
      };
      this.runs.set(run.id, run);
      // One run of a taf at a time on the person's screen: a newer run of the taf (same name, same grant: never another taf's),
      // whatever started it, ends an older one the person left paused, as their Stop would, before its own first step: a tab of
      // theirs the old run joined goes back to them, still open, and planque is told it stopped. The new run takes nothing of it.
      // One still working is left alone: it may be a call of its own.
      for (const old of [...this.runs.values()]) {
        if (old !== run && !old.stopped && old.paused && old.taf === run.taf && old.grant === run.grant) await this.stop(old.id, false, "newer_run");
      }
    }
    // planque keeps a taf's run for its next call, whatever agent run makes it: a step of another agent run (a schedule, the
    // phone, a later message) never works in a tab of the person's that their panel run joined. That tab goes back to them
    // first, as Stop gives it back, and the step goes on in a tab of the run's own; the run can't join one again.
    const stepRun = typeof step.agent_run === "string" && step.agent_run ? step.agent_run : null;
    if (run.joined.size && stepRun !== run.agentRun) await this.giveBackJoined(run, stepRun);
    if (run.stopped) return { error: { code: "stopped" } };
    if (run.paused) return { error: { code: PAUSE_CODES[run.paused] || "paused_by_owner" } };
    // The step after the person's answer: the run goes on where it waited, and planque hears it's working again.
    if (run.waiting) {
      run.waiting = null;
      this.record(run, { op: "carry_on" });
    }
    const out = await this.dispatch(run, step).catch((e) => ({ error: { code: "browser_unavailable", detail: String(e && e.message || e).slice(0, 200) } }));
    // A late send answers this step, but counts for the act that made it (`dropHeld`).
    const late = out.error && out.error.late;
    this.record(run, { op: step.op, kind: late || (step.act ? step.act.kind : step.view ? step.view.kind : undefined), ...(late ? { late: true } : {}), url: out.page ? out.page.url : step.url ? bareURL(step.url) : undefined, error: out.error && out.error.code, why: siteRefusedWhy(out.error) });
    // A late send fails the act that made it, whichever step tells it (`dropHeld`).
    if (out.error && (step.op === "act" || late)) {
      run.failures += 1;
      if (run.failures >= FAILURES_TO_PAUSE) {
        run.paused = "failures";
        this.record(run, { op: "pause", by: "failures" });
      }
    } else if (!out.error) {
      run.failures = 0;
    }
    if (step.op === "act" && !out.error && out.page) this.noProgress(run, step, out.page);
    // A run paused for failures, no progress or a field it holds waits on the person: the tab is theirs, unfenced.
    if (run.paused && run.held) await this.dropHeld(run);
    return out;
  }

  /**
   * The same act, on the same page, that answers with the same page twice in a row has done nothing, and a third would
   * too: the run pauses with what it read, and the owner decides. A different act, a different page or a different
   * answer starts the count again. The ids a read makes up and the sealed handles don't count as a change.
   */
  noProgress(run, step, after) {
    const before = run.pages.get(step.read_id);
    const key = JSON.stringify({ act: { kind: step.act.kind, ref: step.act.ref, value: step.act.value, sealed: step.act.sealed }, before: pageKey(before), after: pageKey(after) });
    if (run.last === key) {
      run.paused = "no_progress";
      this.record(run, { op: "pause", by: "no_progress" });
    }
    run.last = key;
  }

  /**
   * Runs a step, then holds what it returns to the facts-only rule after a Done that answered facts only: any page it carries
   * (a read's, or the read that ends an act) at that address goes back as the checkout's facts only, whatever op brought it.
   * A page at another address ends the rule.
   */
  async dispatch(run, step) {
    const out = await this.dispatchStep(run, step);
    if (run.handedPayment && out && out.page && typeof out.page === "object") {
      if (stillPaying(run.handedPayment, out.page)) return { ...out, page: checkoutOnly(out.page) };
      if (!out.error) run.handedPayment = null;
    }
    // After a hand-over, any page read at the address the person filled goes back without what is in its fields (`read` asks the
    // page for none already: this is for a page that moved to it while it was read). A page that worked at another address ends it.
    if (run.handedFields && out && out.page && typeof out.page === "object" && typeof out.page.url === "string" && Array.isArray(out.page.fields)) {
      if (samePage(run.handedFields.url, out.page.url)) {
        if (run.readBare) return { ...out, page: withoutValues(out.page) };
        // A read that began at another address and landed on the filled page wasn't asked to leave out the text of its editable
        // regions: it never goes. A read is answered `page_changed` (the taf reads again, and that read asks for neither); an
        // act that already ran gets its page read again, asked for neither.
        if (step.op === "read") return { error: { code: "page_changed" } };
        const again = await this.read(run, 0, { withoutEditable: true, withoutValues: true, ran: true }).catch(() => null);
        if (again && again.page && run.readBare && samePage(run.handedFields.url, again.page.url)) return { ...out, page: withoutValues(again.page) };
        return { error: { code: "page_changed" } };
      }
      if (!out.error) run.handedFields = null;
    }
    return out;
  }

  async dispatchStep(run, step) {
    // The last act's held fence comes down as this step starts: a send it stopped since is this step's answer (`sent_data`, with
    // the act's kind as `late`), and the step doesn't run on a page that tried to send. A close still closes, and answers it too.
    let late = run.held ? await this.dropHeld(run, false) : null;
    // One a pause, a touch or a tab given back found is told here, the step after it, before anything else is said of the tab.
    if (!late && run.late) {
      late = run.late.kind;
      run.late = null;
    }
    if (late && step.op !== "close") return { error: { code: "sent_data", late } };
    // The person moved the tab the run was working in (one of theirs it joined, or one of its own): nothing of that page is the
    // run's. Its next read, act or hand-over is refused, until it opens a page, in a tab of its own.
    if (run.taken.size && ["read", "act", "hand", "read_page", "find", "view", "look"].includes(step.op)) return { error: { code: "given_back" } };
    // A step handed to the person is theirs until Done, Not now or its 30 minutes: the run reads, looks at, opens and acts on
    // nothing meanwhile, so what they type (a card's expiry and code that a checkout mirrors as text included) is never read.
    // A new hand-over (it ends the open one) and close still go.
    if (this.handOpen(run) && ["open", "read", "act", "read_page", "find", "view", "look"].includes(step.op)) return { error: { code: "hand_open" } };
    // After the person's Done answered a page's facts only, the page may still show what they typed (a card preview's expiry
    // and code, as page text): while the tab is still at that address, a read answers the checkout's facts only, and a
    // structured read, a find or a look is refused (`payment_page`), whatever the page looks like now. Only an open, or a read
    // that worked of another address (the shop's confirmation), ends it; a read that fails keeps it.
    if (run.handedPayment) {
      if (step.op === "open") run.handedPayment = null;
      // A look while the page may show what the person typed for a payment: never.
      else if (step.op === "look") return { error: { code: "payment_page" } };
      else if (["read", "read_page", "find", "view"].includes(step.op)) {
        let out = null;
        try {
          out = await this.read(run, 0, { withoutEditable: true });
        } catch {
          out = null;
        }
        if (!out || !out.page) return out && out.error ? out : { error: { code: "page_changed" } };
        if (stillPaying(run.handedPayment, out.page)) {
          return step.op === "read" ? { ...out, page: checkoutOnly(out.page) } : { error: { code: "payment_page" } };
        }
        run.handedPayment = null;
      }
    }
    if (step.op === "open") {
      run.taken.clear();
      run.handedFields = null; // a page the run opens is a fresh one: what the person filled isn't on it
    }
    // A view act is planned from a structured read of the page as it is: an open, an act or a hand-over can move or change
    // it, so the latest one is forgotten and a view act needs a read of the page first (page_changed until then).
    if (["open", "act", "hand"].includes(step.op)) {
      run.treeRead = null;
      run.treeActs = null;
    }
    switch (step.op) {
      case "open":
        return this.open(run, step.url);
      case "hand":
        return this.hand(run, step);
      case "read":
        if (step.offset != null && !(Number.isSafeInteger(step.offset) && step.offset >= 0)) return { error: { code: "bad_step", detail: "offset" } };
        return this.read(run, step.offset);
      case "act":
        return this.act(run, step);
      case "read_page": {
        const bad = (["ref", "from"].find((k) => step[k] !== undefined && !(typeof step[k] === "string" && TREE_REF.test(step[k])))) ||
          (step.max_elements !== undefined && !(Number.isSafeInteger(step.max_elements) && step.max_elements > 0) ? "max_elements" : null);
        if (bad || (step.ref !== undefined && step.from !== undefined)) return { error: { code: "bad_step", detail: bad || "ref or from" } };
        // `from` goes with the print of the node the read named (its next_print), never alone.
        if ((step.from !== undefined) !== (typeof step.from_print === "string" && /^[0-9a-f]{8}$/.test(step.from_print))) {
          return { error: { code: "bad_step", detail: "from_print" } };
        }
        return this.readTree(run, { ref: step.ref, from: step.from, fromPrint: step.from_print, max: step.max_elements });
      }
      case "find":
        if (typeof step.query !== "string" || !step.query.trim() || step.query.length > 200) return { error: { code: "bad_step", detail: "query" } };
        return this.readTree(run, { find: step.query });
      case "view":
        return this.view(run, step);
      case "look":
        return this.look(run, step);
      case "close":
        run.stopped = true;
        await this.closeRun(run, false);
        return late ? { error: { code: "sent_data", late } } : { page: null };
      default:
        return { error: { code: "bad_step" } };
    }
  }

  /** Whether a step is handed to the person in this run and still open: not answered, not past its 30 minutes. */
  handOpen(run) {
    if (!run.hand) return false;
    if (this.now() >= run.hand.until) {
      run.hand = null; // planque's own 30 minutes end it too
      return false;
    }
    return true;
  }

  /** Closes the run's open hand-over with `outcome` and gives the answer to planque, with `page` when there is one. */
  endHand(run, outcome, page = null) {
    const hand = run.hand;
    run.hand = null;
    if (hand) this.onHandAnswer({ hand: hand.id, outcome, page });
  }

  /**
   * A step handed to the person ("fill in the card number, then tap Done"): the panel shows "Your turn" with the taf's words and the
   * person does it in the page. It is answered at once as handed; the person's Done or Not now comes later (`answerHand`). Checked
   * here as any step is, trusting nothing of planque's checks: the words, the field or button named, the read it was planned from, and
   * the page's site.
   */
  async hand(run, step) {
    if (run.tab == null) return { error: { code: "no_page" } };
    const h = step.hand;
    if (!h || typeof h !== "object" || !validWords(h.words) || (h.ref !== undefined && typeof h.ref !== "string")) {
      return { error: { code: "bad_step", detail: "the words of a hand-over are 1 to 280 characters of plain text" } };
    }
    const page = run.pages.get(step.read_id);
    if (!page) return { error: { code: "page_changed" } };
    if (h.ref !== undefined && ![...(page.fields || []), ...(page.controls || [])].some((x) => x.ref === h.ref)) {
      return { error: { code: "bad_step", detail: "the field or button isn't in the read" } };
    }
    const tab = await this.chrome.tabs.get(run.tab);
    const refused = refuseURL(tab.url || "", run.sites, run.allowed, run.full);
    if (refused) return { error: { code: refused.code } };
    const theirs = await this.joinedNow(run, run.tab);
    if (theirs) return { error: { code: theirs } };
    // One at a time: a new one ends the one still open as declined.
    if (run.hand) this.endHand(run, "declined");
    run.hand = { id: step.id, words: h.words, ref: h.ref, readId: step.read_id, until: this.now() + HAND_MAX_MS, checkout: checkoutCard(page) };
    // On a page that takes a payment, the person is the one who pays: the run's tab comes forward once, as Show me brings it.
    if (run.hand.checkout) {
      await this.chrome.tabs.update(run.tab, { active: true }).catch(() => {});
      if (run.windowId != null && this.chrome.windows && this.chrome.windows.update) {
        await this.chrome.windows.update(run.windowId, { focused: true }).catch(() => {});
      }
    }
    this.onChange(this.state());
    return { handed: true };
  }

  /**
   * The person's answer to the hand-over: Done reads the page back for the taf **without what is in its fields**, Not now says no.
   * `{error}` when none is open.
   */
  async answerHand(runId, outcome) {
    const run = this.runs.get(runId);
    if (!run || !this.handOpen(run) || (outcome !== "done" && outcome !== "declined")) return { error: { code: "no_hand" } };
    if (outcome === "declined") {
      // Not now may come after the person typed: the reads and looks after it treat the page as filled, as after Done.
      this.filled(run, await this.handedAddress(run));
      this.endHand(run, "declined");
      this.record(run, { op: "hand", kind: "declined" });
      this.onChange(this.state());
      return { ok: true };
    }
    let page = null;
    // The read the hand-over was planned from: a checkout then stays one for Done, whatever the page reads as now.
    const handedOn = run.pages.get(run.hand.readId) || null;
    try {
      // Without what is in the fields, and without the text of an editable region: what the person typed is not the taf's.
      run.handedOver = true; // every structured read from now on leaves editables out
      const read = await this.read(run, 0, { withoutEditable: true, ran: true });
      // On a page that takes a payment, only the checkout's facts go back: no text at all, since a card preview can redraw what
      // the person typed (the expiry, the security code) as the page's own text. That's a checkout read, a payment frame, a
      // card field on the page itself (a checkout with no single total still has one), or a hand-over that began on any of those.
      // A hand-over that began on a page taking a payment keeps Done to its facts while the tab is still at that address
      // (a card preview may stay after its field is gone); at another address that takes no payment (the shop's
      // confirmation), Done reads the page back without values and says what it says of the order.
      if (read.page && (takesPayment(read.page) || (takesPayment(handedOn) && stillPaying({ url: handedOn.url }, read.page)))) {
        page = { ...checkoutOnly(read.page), page_says: "not_seen" };
        // Whenever Done answered facts only, the reads after it stay so at this address (dispatch).
        run.handedPayment = { url: read.page.url };
      } else if (read.page) page = { ...withoutValues(read.page), page_says: pageSays(read.page) };
      else if (takesPayment(handedOn)) run.handedPayment = { url: handedOn.url };
      // What the person typed may still be in the page's fields: until the tab leaves this address, every read leaves the
      // fields' values out and every look covers every field (`read`, `look`).
      this.filled(run, read.page && read.page.url ? { url: read.page.url } : await this.handedAddress(run, handedOn));
    } catch {
      this.filled(run, await this.handedAddress(run, handedOn));
      // The page couldn't be read back: Done still goes to the taf, with no page, and it reads again. A hand-over that began
      // on a page taking a payment keeps the reads after it to that page's facts all the same.
      if (takesPayment(handedOn)) run.handedPayment = { url: handedOn.url };
    }
    this.endHand(run, "done", page);
    this.record(run, { op: "hand", kind: "done" });
    this.onChange(this.state());
    return { ok: true };
  }

  /**
   * The page the person filled (`at`, or null when its address isn't known): the reads and looks after it are as after Done
   * (`handedFields`), and the run remembers it, for a back to it later (`back`).
   */
  filled(run, at) {
    run.handedFields = at;
    if (at) (run.filledPages ||= new Set()).add(at.url);
  }

  /**
   * The address a hand-over was answered at, for the reads and looks after it (`handedFields`): the tab's, else the address of the
   * read the hand-over was planned from. Null when neither is known.
   */
  async handedAddress(run, handedOn = run.hand ? run.pages.get(run.hand.readId) : null) {
    let url = "";
    try {
      const tab = run.tab == null ? null : await this.chrome.tabs.get(run.tab);
      url = (tab && tab.url) || "";
    } catch {
      url = "";
    }
    if (!url && handedOn && handedOn.url) url = handedOn.url;
    return url ? { url } : null;
  }

  /**
   * "Show me": the run's tab to the front, and the field or button the taf named outlined (nothing else, nothing scrolled or clicked).
   * It says what it did, so the panel never leaves a press unanswered: `shown` is "field" when the outline is drawn, else "tab", with
   * `why` when a field was named and couldn't be pointed to (`page_changed`, `ref_unknown`, `page_unresponsive`) or "no_ref" when none was.
   */
  async showHand(runId) {
    const run = this.runs.get(runId);
    if (!run || !this.handOpen(run) || run.tab == null) return { error: { code: "no_hand" } };
    await this.chrome.tabs.update(run.tab, { active: true });
    if (run.windowId != null && this.chrome.windows.update) await this.chrome.windows.update(run.windowId, { focused: true }).catch(() => {});
    if (run.hand.ref === undefined) return { ok: true, shown: "tab", why: "no_ref" };
    let out = null;
    try {
      out = await this.inTab(run.tab, (ref, id) => (globalThis.TafsPage ? globalThis.TafsPage.outline(ref, id) : { ok: false, code: "page_changed" }), [run.hand.ref, run.hand.readId]);
    } catch (e) {
      out = { ok: false, code: (e && e.code) || "page_unresponsive" };
    }
    if (out && out.ok) return { ok: true, shown: "field" };
    const why = out && SHOW_WHY.has(out.code) ? out.code : "page_unresponsive";
    return { ok: true, shown: "tab", why };
  }

  async open(run, url) {
    const refused = refuseURL(url, run.sites, run.allowed, run.full);
    if (refused) return { error: { code: refused.code } };
    const c = this.chrome;
    // The run had a tab and the person took it (their own move in it): its next page goes in a fresh tab of its own, in its
    // window and group, never back into theirs.
    if (run.tab == null && run.opened && run.windowId != null) {
      // Its window gone too: the run's first-page path finds it one, as for a first open.
      await this.moreTab(run).catch(() => {});
    }
    if (run.tab == null) {
      // The tab in front of the side panel's window, for a run the person started there and only on what the run may reach;
      // otherwise a tab of its own in the window the owner is using, in the background: their active tab and their other tabs are
      // never touched, and the run's group sits beside them. With no such window, a window of its own, not focused.
      this.greying.delete(doneKey(run));
      const front = await this.frontTab(run, url);
      const made = front || (await this.runTab());
      // A tab of the run's own shows its blank page before anything goes into it (BLANK_WAIT_MS); the person's tab already shows theirs.
      if (!front) await this.blankReady(made.tabId);
      // Stop or close landed while the tab was being made: nothing of the run's is left open, least of all among the owner's tabs.
      if (run.stopped) {
        await this.discard(made);
        return { error: { code: "stopped" } };
      }
      const { windowId, tabId, own } = made;
      run.windowId = windowId;
      run.ownWindow = own;
      run.tab = tabId;
      run.tabs.add(tabId);
      if (made.joined) {
        // A tab the person took back from another run, joined again: that run's word about it goes.
        for (const r of this.runs.values()) r.taken.delete(tabId);
        run.joined.add(tabId);
        run.trail.set(tabId, [String(url)]);
      }
      this.tabRun.set(tabId, run.id);
      try {
        // Fenced before it loads anything of the run's: the person's tab as much as a tab of the run's own.
        await this.fence(run, tabId);
        // One group per taf per window: the taf's last group there says it works again, rather than a new one beside it. A run whose
        // group Chrome ended (its tabs given back) has one made again.
        await this.groupTab(run, tabId, windowId, true);
        await c.tabGroups.update(run.groupId, { title: this.workingTitle(run), color: "orange", collapsed: false });
        if (run.stopped) {
          // Stopped while it was fenced and grouped: its close ran before these tabs were the run's.
          await this.closeRun(run);
          return { error: { code: "stopped" } };
        }
      } catch (e) {
        // A window that could not be set up is not left open, blank and unfenced, on the owner's screen.
        await this.stop(run.id, true).catch(() => {});
        throw e;
      }
      // The taf's last finished run's tabs close now, so the calls of one taf never pile up; the person saw the page where it
      // stopped. Only once the new tab is in the group, so a group worked in again isn't emptied (and ended) first.
      await this.closeDone(doneKey(run), true, run.tabs, windowId);
    } else {
      // The person's tab is never navigated away (docs/chrome.md, "A taf works where you are"). A tab of theirs the run joined
      // that shows exactly this address, and may still be a run's, is read where it is (the run goes back to it from a tab of
      // its own). Any other address goes to a tab of the run's own, in the same window and group; their tab stays as it is.
      const here = await this.joinedShowing(run, url);
      if (here != null) run.tab = here;
      else if (run.joined.has(run.tab)) await this.moreTab(run);
    }
    run.opened = true;
    // Chrome follows the run: its tab comes to the front of the panel's window, while the panel is open there. Otherwise, in a
    // window of its own the run's tab is the one in front; in the owner's window it stays in the background.
    const follow = this.follows(run);
    if (run.joined.has(run.tab)) {
      // The person's tab, which shows that page (frontTab, joinedShowing): read as it is, never loaded again nor sent elsewhere.
      if (follow) await c.tabs.update(run.tab, { active: true });
      await this.loaded(run.tab);
    } else {
      // A tab of the run's own: its commits while it loads (a redirect included) are the run's, not the person's.
      const tabId = run.tab;
      run.stepping = tabId;
      try {
        await c.tabs.update(tabId, run.ownWindow || follow ? { url, active: true } : { url });
        await this.loaded(tabId);
      } finally {
        if (run.stepping === tabId) run.stepping = null;
      }
    }
    return this.read(run);
  }

  /** Whether Chrome follows [run]'s tab: a run started from the side panel, in that panel's window, while it's still open. */
  follows(run) {
    return run.follow != null && run.follow === run.windowId && !!this.panel && !!this.panel.isOpen && this.panel.isOpen(run.windowId) === true;
  }

  /**
   * The tab in front of the side panel's window, to join [run] as it opens [url] (docs/chrome.md, "A taf works where you are"), or
   * null: the run then opens its own tab. Only for a run the person started from that panel (the worker's `front`: planque's signed
   * `agent_run` matches their send's mark, and the page consent holds), and only a tab that is still the active one of that window,
   * not pinned, in no group but the taf's own, held by no other run, whose page and [url] both pass `joinedRefusal`.
   */
  async frontTab(run, url) {
    if (!this.panel || !run.agentRun) return null;
    const front = await Promise.resolve().then(() => this.panel.front({ agentRun: run.agentRun, grant: run.grant })).catch(() => null);
    if (!front || typeof front.windowId !== "number" || typeof front.tabId !== "number") return null;
    run.follow = front.windowId;
    if (this.tabRun.has(front.tabId)) return null;
    const tab = await this.chrome.tabs.get(front.tabId).catch(() => null);
    const off = Array.isArray(front.off) ? front.off : [];
    if (joinRefusal(tab, { windowId: front.windowId, sites: run.sites, allowed: run.allowed, full: run.full, off })) return null;
    // It joins only to be read where it is: a first open of any other address never navigates it away (a taf that didn't know
    // which page "this page" was sent the person's article to the site's home). The run opens its own tab instead.
    if (!sameAddress(tab.url, url)) return null;
    if (joinedRefusal({ ...tab, url }, { sites: run.sites, allowed: run.allowed, full: run.full, off })) return null;
    // A tab in a group of the person's own stays there: the run never takes it out of it.
    if (typeof tab.groupId === "number" && tab.groupId !== -1 && tab.groupId !== (await this.tafGroup(doneKey(run), front.windowId))) return null;
    return { windowId: front.windowId, tabId: tab.id, own: false, joined: true };
  }

  /**
   * Why a step may not work in [tabId] now, when it's a tab of the person's that joined [run] (with [url], the page it would open
   * there): a step's code, or null. Checked on every step, as the person may have moved the tab, or switched its site off, since.
   * A tab of the run's own isn't checked here (it has refuseURL alone, as before).
   */
  async joinedNow(run, tabId, url = null) {
    if (!run.joined.has(tabId)) return null;
    const tab = await this.chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return "no_page";
    const off = this.panel && this.panel.off ? await Promise.resolve().then(() => this.panel.off()).catch(() => []) : [];
    const rules = { sites: run.sites, allowed: run.allowed, full: run.full, off: Array.isArray(off) ? off : [] };
    const refused = joinedRefusal(tab, rules) || (url != null ? joinedRefusal({ ...tab, url }, rules) : null);
    if (refused) return refused;
    // Only a page the run's work reached in it, from the one it joined at: never one the person had before (a `back` Chrome took
    // past the joined page, say), even on the run's sites.
    const trail = run.trail.get(tabId);
    if (trail && trail.length && !trail.some((a) => sameAddress(a, tab.url))) return "page_changed";
    return null;
  }

  /**
   * The tab of the person's that [run] joined which shows exactly [url] and may still be a run's (`joinedNow`), the run's current
   * tab first, or null: an open of that address reads it where it is.
   */
  async joinedShowing(run, url) {
    const order = [...run.joined].sort((a, b) => (b === run.tab) - (a === run.tab));
    for (const t of order) {
      const tab = await this.chrome.tabs.get(t).catch(() => null);
      if (tab && sameAddress(tab.url, url) && !(await this.joinedNow(run, t, url))) return t;
    }
    return null;
  }

  /**
   * The tabs of the person's that [run] joined go back to them, as Stop gives them back (out of the group, unfenced, forgotten, the
   * bar gone, still open), while the run itself goes on, now as [agentRun]'s: a step of another agent run reached it.
   */
  async giveBackJoined(run, agentRun) {
    await this.giveBack(run, [...run.joined]);
    run.agentRun = agentRun;
    run.follow = null;
  }

  /**
   * [tabs] of [run]'s go back to the person: their bar hidden, forgotten, unfenced, out of the group, still open and never moved.
   * A tab of theirs the run joined, or one of the run's own the person took over (their Back, an address they typed): either way
   * it's theirs now, and the run's next page opens in a tab of its own. `byPerson`: they moved it themselves, so the run's next
   * step that would read or act there answers `given_back` (`taken`), until it opens a page of its own.
   */
  async giveBack(run, tabs, byPerson = false) {
    // Not waited for: what follows is as it was the moment the tab is given back. A send the held fence stopped is still told.
    if (run.held) this.dropHeld(run);
    const mine = tabs.filter((t) => run.tabs.has(t));
    if (byPerson && mine.includes(run.tab)) run.taken.add(run.tab);
    for (const t of mine) {
      this.tabRun.delete(t);
      run.tabs.delete(t);
      run.joined.delete(t);
      run.trail.delete(t);
      run.loads.delete(t);
      run.landing.delete(t);
      await this.inTab(t, () => globalThis.TafsBar && globalThis.TafsBar.hide()).catch(() => {});
      await this.signsOff(t);
      await this.unfence(t);
      await this.privacyControlOff(run, t);
    }
    if (mine.length) await Promise.resolve(this.chrome.tabs.ungroup(mine)).catch(() => {});
    if (run.tab != null && mine.includes(run.tab)) run.tab = [...run.tabs][0] ?? null;
    // The panel hears the run without that tab at once.
    if (mine.length) {
      this.onChange(this.state());
      this.queueBars();
    }
  }

  /** A further tab of the run's own, in its window and group, fenced before it loads, and the one the run works in from now on. */
  async moreTab(run) {
    const c = this.chrome;
    const tab = await c.tabs.create({ windowId: run.windowId, url: "about:blank", active: false });
    run.tabs.add(tab.id);
    this.tabRun.set(tab.id, run.id);
    try {
      await this.fence(run, tab.id);
    } catch (e) {
      // Unfenced, it loads nothing: the blank tab closes and the step says why.
      run.tabs.delete(tab.id);
      this.tabRun.delete(tab.id);
      await Promise.resolve(c.tabs.remove([tab.id])).catch(() => {});
      throw e;
    }
    run.tab = tab.id;
    await this.groupTab(run, tab.id, run.windowId).catch(() => {});
    // Its blank page committed before the step's page goes in, or Chrome aborts that navigation under load.
    await this.blankReady(tab.id);
  }

  /**
   * Where a run's first tab goes: a new background tab in the normal window the owner last used, or, when there is none (or
   * it's a private window), a window of the run's own, not focused. Only the tab made here is the run's.
   */
  async runTab() {
    const c = this.chrome;
    let win = null;
    try {
      win = await c.windows.getLastFocused({ windowTypes: ["normal"] });
    } catch {
      win = null;
    }
    if (win && win.id != null && !win.incognito && win.type !== "popup") {
      try {
        const tab = await c.tabs.create({ windowId: win.id, url: "about:blank", active: false });
        return { windowId: win.id, tabId: tab.id, own: false };
      } catch {
        // The window closed between the two calls: a window of its own, as when there was none.
      }
    }
    const own = await c.windows.create({ url: "about:blank", focused: false, type: "normal" });
    return { windowId: own.id, tabId: own.tabs[0].id, own: true };
  }

  /** Waits while a new tab is still loading its about:blank, BLANK_WAIT_MS at most, so the step's navigation never races it. */
  async blankReady(tabId) {
    for (let waited = 0; waited < BLANK_WAIT_MS; waited += 50) {
      const tab = await this.chrome.tabs.get(tabId).catch(() => null);
      if (!tab || tab.status !== "loading") return;
      await this.sleep(50);
    }
  }

  /** Closes what runTab made, for a run that was stopped before it took it: the tab, or the window of the run's own. */
  async discard({ windowId, tabId, own, joined }) {
    if (joined) return; // the person's tab: never closed, and nothing was done to it yet
    if (own) await this.chrome.windows.remove(windowId).catch(() => {});
    else await this.chrome.tabs.remove([tabId]).catch(() => {});
  }

  /**
   * Waits for the tab to finish loading, then SETTLE_MS. With `from` (the address the tab had before an act), it first waits up to
   * NAV_WAIT_MS for the tab to start a navigation: a status other than `complete`, or another address. Without it, the read after a click comes
   * before the page the click starts, because `complete` is still the old page's status.
   */
  async loaded(tabId, from) {
    const c = this.chrome;
    // The wait ends early for a run that's paused or stopped, and once only ANSWER_RESERVE_MS of planque's wait is left.
    const run = this.runOfTab(tabId);
    const by = run ? this.answerBy.get(run.id) : undefined;
    const over = () => !!(run && (run.paused || run.stopped)) || (by != null && this.now() > by - ANSWER_RESERVE_MS);
    if (from !== undefined) {
      for (let waited = 0; waited < NAV_WAIT_MS; waited += NAV_LOOK_MS) {
        if (over()) break;
        const now = await c.tabs.get(tabId).catch(() => null);
        if (!now || now.status !== "complete" || (now.url || "") !== from) break;
        await this.sleep(NAV_LOOK_MS);
      }
    }
    const started = Date.now();
    for (;;) {
      const tab = await c.tabs.get(tabId);
      if (tab.status === "complete") break;
      if (Date.now() - started > LOAD_TIMEOUT_MS || over()) break;
      await this.sleep(200);
    }
    await this.sleep(SETTLE_MS);
  }

  /**
   * A tab going back to the person, or the run ending: the page's `navigator.globalPrivacyControl` the run set is taken away from
   * its document (its header went with the fence). Pages it opens next are the person's own, with neither.
   */
  async privacyControlOff(run, tabId) {
    if (run.gpc !== true) return;
    await Promise.resolve(this.chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: removePrivacyControl })).catch(() => {});
  }

  async guardDialogs(tabId, run) {
    await this.chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", injectImmediately: true, func: installDialogGuard, args: [run.token] });
    // With the person's yes, the page's own `navigator.globalPrivacyControl` too, in the same world as early (gpc.js).
    if (run.gpc === true) await this.chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", injectImmediately: true, func: installPrivacyControl }).catch(() => {});
  }

  async inject(tabId, run) {
    const c = this.chrome;
    await this.guardDialogs(tabId, run).catch(() => {});
    await this.noteDrawn(tabId);
    await c.scripting.executeScript({ target: { tabId }, files: ["src/mask.js", "src/signs.js", "src/page.js"] });
    await c.scripting.executeScript({ target: { tabId }, func: (token) => globalThis.TafsPage.listen(token), args: [run.token] });
    // The run's marks of what its sealed fills typed (sealmarks.js), so this document masks a filled value too: the next page, a
    // page put back by Back. Digests and rolling hashes under the run's own key, never a value.
    if (run.sealMarks) await c.scripting.executeScript({ target: { tabId }, func: (m) => globalThis.TafsPage.keepMarks(m), args: [run.sealMarks] });
  }

  async inTab(tabId, func, args) {
    const c = this.chrome;
    const call = c.scripting.executeScript({ target: { tabId }, func, args });
    const timeout = this.sleep(STEP_TIMEOUT_MS).then(() => {
      throw Object.assign(new Error("the page didn't answer"), { code: "page_unresponsive" });
    });
    const [res] = await Promise.race([call, timeout]);
    return res && res.result;
  }

  /**
   * A Stop, or a Pause (the person's own click or key in the tab, or their Pause), that came while a step loaded its page: the
   * step says so at once, in the run's own words, and the taf waits for Resume. Read on, it would answer a page the person had
   * taken over. That's for the steps that change nothing (open, read, read_page, find): tried again on Resume, they do the same.
   * Not after an act, a back or a view act (or the person's own Done on a hand-over): its effect happened, and a pause answer
   * would tell planque it didn't (chromeNotRun), so a taf could click, go back or sort again; it answers the page as it is.
   */
  heldNow(run, ran) {
    if (ran) return null;
    if (run.stopped) return { error: { code: "stopped" } };
    if (run.paused) return { error: { code: PAUSE_CODES[run.paused] || "paused_by_owner" } };
    return null;
  }

  async read(run, offset = 0, opts = {}) {
    const held = this.heldNow(run, opts.ran);
    if (held) return held;
    if (run.tab == null) return { error: { code: "no_page" } };
    const tab = await this.chrome.tabs.get(run.tab);
    const refused = refuseURL(tab.url || "", run.sites, run.allowed, run.full);
    if (refused) return { error: { code: refused.code } };
    const theirs = await this.joinedNow(run, run.tab);
    if (theirs) return { error: { code: theirs } };
    // After a hand-over, at the address the person filled (or one the tab doesn't say), the page is read without the fields'
    // values and without the text of an editable region, as Done's own read. Whether it ends is the read's own address (dispatch).
    if (run.handedFields && (!tab.url || samePage(run.handedFields.url, tab.url))) opts = { ...opts, withoutEditable: true, withoutValues: true };
    run.readBare = !!opts.withoutValues; // what this read asked of the page (dispatch)
    await this.inject(run.tab, run);
    // While it works, the page shows it: the glow, and the pointer saying it reads (a page it just loaded has neither yet).
    if (!run.paused && !run.stopped) {
      await this.inTab(run.tab, (w) => {
        globalThis.TafsSigns.working();
        globalThis.TafsSigns.point(null, w);
      }, [this.pointerWords("read")]).catch(() => {});
    }
    const page = await this.inTab(run.tab, (o, p) => globalThis.TafsPage.read(o, p), [offset, opts]);
    if (!page) return { error: { code: "page_unresponsive" } };
    await keySends(page, this.sendsKey());
    // A read of the page from its start says whether the site refused the run (refused.js, vectors/page-refused.json): a captcha
    // or a bot check it loaded, in any frame, a 401, 403 or 429 to the page itself, or a 2xx page with nothing on it. Then only
    // the reason leaves: never the page, nor what it loaded. Without Chrome's network events it can't be told, so nothing is
    // read. A tab whose document the run never saw asked for (the person's page, loaded before the tab joined) isn't the run's
    // page to be refused.
    if (!offset) {
      const wr = this.chrome.webRequest;
      if (!wr || !wr.onBeforeRequest || !wr.onHeadersReceived) return { error: { code: "browser_unavailable" } };
      const t = run.loads.get(run.tab);
      if (t && t.current) {
        // The page's own timeline beside the record: what a service worker fetched for it. A timeline that can't be read is no
        // answer, never a page that wasn't refused. Without headers, the status is the timeline's.
        const seen = await this.inTab(run.tab, pageLoads, []).catch(() => null);
        if (!seen || !Array.isArray(seen.loads) || !Number.isInteger(seen.status)) return { error: { code: "browser_unavailable" } };
        const rec = { ...t.current };
        for (const l of seen.loads) noteLoad(rec, l);
        if (!rec.status) rec.status = seen.status;
        const why = refusedOfLoads(rec, emptyRead(page));
        if (why) return { error: { code: "site_refused", why } };
      }
    }
    run.pages.set(page.read_id, page);
    if (run.pages.size > 20) run.pages.delete(run.pages.keys().next().value);
    return { page };
  }

  /**
   * A look (look.js): the run's page as a picture, once, for the step planque sent after the call's read. A build without looks
   * refuses the op as one it doesn't take. A run with no page has nothing to look at.
   */
  async look(run, step) {
    if (!this.looks) return { error: { code: "bad_step", detail: "look" } };
    if (run.tab == null) return { error: { code: "no_page" } };
    // `ref`, when sent, is a field, control or link of the latest read (planque's look takes the same refs).
    if (step.ref !== undefined && (typeof step.ref !== "string" || !/^[fcl][0-9]{1,6}$/.test(step.ref))) return { error: { code: "bad_step", detail: "ref" } };
    // After a hand-over, at the address the person filled (or one the tab doesn't say), every field is covered; the tab at
    // another address ends it.
    const coverFields = await this.coverFields(run, true);
    const got = await this.looks.take({ tabId: run.tab, windowId: run.windowId, stepId: step.id, ref: step.ref, lookKey: step.look_key, coverFields });
    if (got.error) return { error: got.error };
    // The answer goes in the signed `page`, where planque reads it: {look: why} or {look: "", sha256, url}.
    return { page: got };
  }

  /**
   * Whether a picture of the run's tab covers every field: after a hand-over, while the tab is at the address the person filled
   * (or one it doesn't say). `end`: the tab at another address ends the rule (a look; an act's picture leaves that to its read).
   */
  async coverFields(run, end = false) {
    if (!run.handedFields) return false;
    const tab = await this.chrome.tabs.get(run.tab).catch(() => null);
    if (!tab || !tab.url || samePage(run.handedFields.url, tab.url)) return true;
    if (end) run.handedFields = null;
    return false;
  }

  /**
   * The picture kept of an act, taken just before it, with the page's secret fields covered (shot.js), only when planque's signed
   * step says this act may be pictured (`shots: true`). A step without it takes none and sends nothing, so a planque that doesn't
   * send it gets no picture. The act waits only for the picture to be taken; the encoding and the upload go on after it.
   * Nothing here can stop the act.
   */
  async pictureOf(run, step, page) {
    if (!this.shots || step.shots !== true) return;
    try {
      const got = await this.shots.capture({ tabId: run.tab, windowId: run.windowId, page, coverFields: await this.coverFields(run) });
      if (got && got.png) this.shots.send(got.png, step.id, got).catch(() => {});
    } catch {
      // A picture that couldn't be taken is no reason to hold an act.
    }
  }

  /**
   * Back: to the page before the last one the run's work took this tab to (its trail), and only there. Chrome skips a history entry
   * no person's gesture made (a taf's own click), so its back can land further: in a tab of the run's own, that page is loaded
   * instead; in a joined tab, which the run never sends anywhere, it's put back (forward) and refused `no_back`. With no page before
   * in the trail (a joined tab still at the page it joined at), `no_back`, and nothing moves.
   */
  async back(run) {
    const c = this.chrome;
    const tabId = run.tab;
    // A joined tab: never. The run only reads it where it joined and acts there; Chrome skips the entries its acts leave, so a back
    // would land on a page the person had before (and load it again). Nothing moves.
    if (run.joined.has(tabId)) return { error: { code: "no_back" } };
    const trail = [...(run.trail.get(tabId) || [])];
    if (trail.length < 2) return { error: { code: "no_back" } };
    const want = trail[trail.length - 2];
    if (refuseURL(want, run.sites, run.allowed, run.full)) return { error: { code: "no_back" } };
    const from = await c.tabs.get(tabId).catch(() => null);
    run.backing = tabId;
    try {
      await Promise.resolve(c.tabs.goBack(tabId)).catch(() => {});
      await this.loaded(tabId, from ? from.url || "" : undefined);
      const now = await c.tabs.get(tabId).catch(() => null);
      if (!(now && sameAddress(now.url, want))) {
        await c.tabs.update(tabId, { url: want });
        await this.loaded(tabId, now ? now.url || "" : undefined);
      }
      run.trail.set(tabId, trail.slice(0, -1));
    } finally {
      run.backing = null;
    }
    // Back to a page the person filled in this run: Chrome may show it as they left it (its back/forward cache, or the form
    // restored), so the reads and looks after it are as after Done, until the tab leaves it again.
    if (run.filledPages && [...run.filledPages].some((u) => samePage(u, want))) run.handedFields = { url: want };
    return this.read(run, 0, { ran: true });
  }

  async act(run, step) {
    if (run.tab == null) return { error: { code: "no_page" } };
    const page = run.pages.get(step.read_id);
    if (!page) return { error: { code: "page_changed" } };
    // A fill the phone sealed names its fields, not one ref: its own path, or secret_field as guard.js says when it's off.
    if (step.act && step.act.fields !== undefined) return this.fillSealed(run, step, page);
    const refused = refuse(page, step.act);
    if (refused) return { error: { code: refused.code } };
    // The extension keeps no saved sign-in: a step naming one the v1 way (`sealed`) is refused, as a secret field is.
    if (step.act.sealed) return { error: { code: "secret_field" } };
    // A step's own words (its label, whether it submits, where its link goes) are the page's, or nothing runs: what the owner
    // was shown is what acts.
    const off = mismatch(page, step.act);
    if (off) return { error: { code: off.code } };
    // The owner's full scope: a write runs only on a site the Card names for that kind (`notNamed`), as planque holds it.
    const unnamed = this.notNamed(run, page, writeKind(page, step.act));
    if (unnamed) return { error: unnamed };
    // A run that went on by itself never touches what the person filled, and its next step submits nothing: it pauses again.
    if (this.heldField(run, page, step.act)) {
      run.paused = "owner";
      run.at = this.now();
      this.record(run, { op: "pause", by: "owner" });
      return { error: { code: "paused_by_owner" } };
    }
    // The person's own tab is checked again as it is now: they may have moved it since the read, or switched its site off.
    const theirs = await this.joinedNow(run, run.tab);
    if (theirs) return { error: { code: theirs } };
    // A form step whose form sends off the run's sites is refused before its hold goes up: the hold lets exactly the form's
    // address through, and that address is never one the run may reach.
    const formTo = step.act.form && (step.act.form.host ? step.act.form.host + "/" : step.act.form.action);
    if (typeof formTo === "string") {
      const off = refuseURL(formTo, run.sites, run.allowed, run.full);
      if (off) return { error: { code: off.code } };
    }
    // Back (gap 7): where the tab was before, read and fenced as any page is; nothing is clicked or typed. It submits nothing, so
    // it goes under the send fence too: a page that would send on the way back fails it (`sent_data`).
    if (step.act.kind === "back") {
      const fence = await this.sendFence(run, run.tab);
      try {
        const out = await this.back(run);
        await fence.settled();
        return fence.sent ? { error: { code: "sent_data" } } : out;
      } finally {
        await this.keepOrLift(run, fence, "back");
      }
    }
    await this.pictureOf(run, step, page);
    // Where the taf is about to act, shown for a moment first: the pointer goes to it with what it'll do ("Clicking"), and it's
    // outlined; after the picture, so neither is in it. Only for an act on a ref: back and a scroll of the page name none. The
    // act takes the outline away, and lands only on the element the pointer went to (page.js `aim`).
    if (step.act.ref) {
      const shown = await this.inTab(run.tab, (r, id, w) => globalThis.TafsPage.aim(r, id, w), [step.act.ref, step.read_id, this.pointerWords(step.act.kind)]).catch(() => null);
      // No aim, no act: without the pointer there's no check that the act lands where it points (`sameSpot`), so the step is
      // refused in the aim's own words, or as an unresponsive page. It fails closed, never acts unchecked.
      if (!shown || !shown.ok) {
        if (run.tab != null) await this.signsOff(run.tab);
        return { error: { code: (shown && shown.code) || "page_unresponsive" } };
      }
      await this.sleep(OUTLINE_MS);
      // The outline is what makes a person react ("it's about to click that"): a Pause, their own click or key in the page
      // (which pauses the run), or a Stop in those moments holds the act. Nothing reaches the page, and the signs go.
      if (run.stopped || run.paused) {
        if (run.tab != null) {
          await this.inTab(run.tab, () => globalThis.TafsPage.unoutline()).catch(() => {});
          await this.signsOff(run.tab);
        }
        return { error: { code: run.stopped ? "stopped" : PAUSE_CODES[run.paused] || "paused_by_owner" } };
      }
    }
    const before = await this.chrome.tabs.get(run.tab).catch(() => null);
    const tabId = run.tab;
    run.stepping = tabId;
    run.stepError = null;
    // An act that doesn't submit (no submitting control, no Enter, no fill of a personal field: guard.js `submitting`, as the
    // page says) runs under the send fence, so a page's own script can't send on its input or change: a send it stops fails
    // the step (`sent_data`), and the step is never run again as one that submits.
    let fence = null;
    // A step that says its form sends a GET (`form`, row 5; guard.js `mismatch` held it to the read, and page.js holds it to the
    // submit) runs under the send fence too, with the tab's pages held to that form's own host: a script that sends anything
    // else instead, or takes the tab elsewhere, is stopped, and the step fails form_mismatch. A form that says its site alone
    // (`{host}`) runs so too, whatever its method: only its own page request to that site goes out.
    const heldForm = step.act.form && (step.act.form.method === "get" || step.act.form.host !== undefined) ? step.act.form : null;
    // And a step that says its form has its submit held at the request (`formHold`): a GET's first page request in the act must be
    // the exact address the read's form sends, a site's the first to that site, and a dialog's makes none. A page's
    // own `form.submit()` fires no submit event, a page's listener can stop ours, and a page's `formdata` listener adds entries
    // after ours has looked, so the event alone isn't proof of what was sent.
    let hold = null;
    try {
      if (step.act.form) {
        // A GET's whole request is its address: the page gives the exact one the read's form sends (page.js `formRequest`, the
        // step's typed value put in), kept in this extension only, and the hold lets that address through and nothing else.
        let exact = null;
        if (step.act.form.method === "get") {
          const req = await this.inTab(tabId, (a, id) => globalThis.TafsPage.formRequest(a, id), [step.act, step.read_id]);
          if (!req || !req.ok || typeof req.url !== "string") return { error: refusalOf((req && req.code) || "form_mismatch", req) };
          exact = req.url;
        }
        hold = await this.formHold(run, tabId, step.act.form, exact);
      }
      if (hold && hold.refused) return { error: hold.refused };
      if (!submitting(page, step.act) || heldForm) fence = await this.sendFence(run, tabId, heldForm && { url: formTo }, hold && hold.claims);
      // In the person's tab, the run's sites go with the act: a link or a form's submit that would leave them is refused in the page
      // before it fires, so Chrome never puts its "blocked" page in place of theirs. A tab of the run's own is left to the fence,
      // which sends it to its blank page.
      const opts = run.joined.has(tabId) ? { fence: fenceOf(run) } : null;
      // What a fill types of a person's details is held to the tab's site before it's typed: a page can send it as each key goes in
      // (`typedRules`). A rule Chrome won't take refuses the step, which never types unheld.
      if (step.act.kind === "fill" && !typedFree(page, step.act) && !(await this.typedOn(run, tabId, step.act.value, hostOf(before && before.url)))) return { error: { code: "browser_unavailable" } };
      if (step.act.form && typeof step.act.form.host === "string" && !(await this.typedSendsTo(run, tabId, hostOf(step.act.form.host), hostOf(before && before.url)))) return { error: { code: "browser_unavailable" } };
      const done = await this.inTab(tabId, (a, id, o) => globalThis.TafsPage.act(a, id, o), [step.act, step.read_id, opts]);
      if (done && (done.code === "site_not_listed" || done.code === "site_blocked") && done.url) this.record(run, { op: "navigate", url: done.url, error: done.code });
      if (!done || !done.ok) return { error: refusalOf(done && done.code, done) };
      // A click is never proof of its effect: the page is read back, after the navigation it started has begun and ended.
      await this.loaded(tabId, before ? before.url || "" : undefined);
      // The mark's own request was redirected while its hold came down, and Chrome stopped the redirect at the rule not yet out:
      // the hold comes down, and the redirect's address loads, under the send fence still up. It's checked first, so nothing is
      // asked of an address the step couldn't land on: https only, and for a GET form only the form's own host (the fence's rule
      // for its tab, which would stop it too).
      if (hold && hold.held && hold.late) {
        const to = lateLoad(hold.late, heldForm && formTo);
        if (!to) return { error: { code: "form_mismatch" } };
        await hold.lift();
        await this.chrome.tabs.update(tabId, { url: to });
        await this.loaded(tabId, to);
      }
      if (hold && !hold.held) return { error: { code: "form_mismatch" } };
      if (fence) await fence.settled();
      if (heldForm && fence && (fence.off || fence.sent)) return { error: { code: "form_mismatch" } };
      if (fence && fence.sent) return { error: { code: "sent_data" } };
      // The page after a submit was stopped (a redirect carrying what was typed, to another site), where the form's own request
      // went (`hold.held`): the step isn't one that ran nothing. With no mark, the stopped page may be the form's own post, which
      // never went, so it's refused as before.
      if (run.stepError) return { error: { code: hold && hold.held ? "sent_page_stopped" : run.stepError } };
      // The person moved their tab in the act's wait (their Back, say): it's theirs again, and nothing of it is read.
      if (run.taken.size) return { error: { code: "given_back" } };
    } finally {
      run.stepping = null;
      run.stepError = null;
      if (fence) await this.keepOrLift(run, fence, step.act.kind);
      if (hold) await hold.lift();
    }
    return this.read(run, 0, { ran: true });
  }

  /**
   * A sealed fill (docs/chrome.md, "What the extension does with one"): a saved sign-in the phone sealed to this Chrome, released for this step,
   * this read and this tab's origin. In order, each refusal filling nothing: the switch, the pairing and its seal key
   * (`secret_field` without them, as before); the person's tab as it is now; the tab's live top-level origin, https, and the
   * release's (`seal_origin`); the phone's release v2 signature over this step (seal.js checkReleaseV2) and its nonce, taken once
   * (`seal_invalid`); each field in the read, of its part's kind (`secret_field` otherwise, as the docs' table says); the seals opened here, in the service worker, where the key is
   * (`seal_invalid`). The values go to the page as one `executeScript` argument (page.js fillSealed, which checks the frame,
   * origin, read and fields again before typing any), under the send fence: a page that sends on their input fails the step
   * (`sent_data`). No answer, error, log or record carries a value; what this worker held of them is dropped at once.
   */
  /**
   * Why a write of [kind] (guard.js `writeKind`) can't run on [page] under the owner's full scope, or null: `site_not_named`,
   * its detail the host and kind, when no site the phone signed (v2) names that host for that kind. planque holds the same step
   * first and offers the owner's one tap; this is the extension's own gate behind it.
   * A run that isn't full-scope, and an act that writes nothing, are never refused here.
   */
  notNamed(run, page, kind) {
    if (!run.full || !kind) return null;
    const host = hostOf(page.url || "");
    for (const [site, acts] of run.named || []) {
      if (host && (host === site || host.endsWith("." + site)) && acts.includes(kind)) return null;
    }
    return { code: "site_not_named", detail: (host || "this page") + " isn't named for " + kind };
  }

  async fillSealed(run, step, page) {
    const pairing = this.paired();
    const key = this.sealedFill ? this.sealKey() : null;
    if (!pairing || !key || !step.act || step.act.kind !== "fill" || step.release === undefined) return { error: { code: "secret_field" } };
    if (!Array.isArray(step.act.fields) || step.act.fields.some((f) => !f || typeof f.ref !== "string")) return { error: { code: "seal_invalid" } };
    // A run that went on by itself never touches what the person filled: it pauses, as for any act on their field.
    if (run.wentOn && step.act.fields.some((f) => run.wentOn.fields.has(f.ref))) {
      run.paused = "owner";
      run.at = this.now();
      this.record(run, { op: "pause", by: "owner" });
      return { error: { code: "paused_by_owner" } };
    }
    const theirs = await this.joinedNow(run, run.tab);
    if (theirs) return { error: { code: theirs } };
    // The tab's address, read once: the site a sealed fill signs in on is the seal's origin too.
    const tab = await this.chrome.tabs.get(run.tab).catch(() => null);
    const origin = originOf(tab && tab.url);
    // The phone's sealed fill signs in: under the full scope only on a site the Card names for signing in.
    const unnamed = this.notNamed(run, { url: (tab && tab.url) || "" }, "sign_in");
    if (unnamed) return { error: unnamed };
    if (!origin || !step.release || step.release.origin !== origin) return { error: { code: "seal_origin" } };
    let checked;
    try {
      checked = await checkReleaseV2(step.release, { phoneKey: pairing.phoneKey, chromeId: pairing.chromeId, step, origin, now: this.now() });
    } catch {
      return { error: { code: "seal_invalid" } };
    }
    // Each field is in the read the release names, of the kind its part goes into; the page checks them again as they are then.
    for (const f of checked.body.fields) {
      const field = (page.fields || []).find((x) => x.ref === f.field_ref);
      const kinds = f.part === "password" ? ["password"] : ["text", "email", "username"];
      if (!field) return { error: { code: "ref_unknown" } };
      if (!kinds.includes(field.kind)) return { error: { code: "secret_field" } };
      if (field.disabled) return { error: { code: "disabled" } };
    }
    // The nonce is taken last before opening, so a release refused above can still be used once the page is right.
    if (!(await this.sealNonces.take(checked.body.nonce).catch(() => false))) return { error: { code: "seal_invalid" } };
    await this.pictureOf(run, step, page);
    let values;
    try {
      values = await openAll(checked, { recipient: key.recipient, recipientPub: key.recipientPub, origin });
    } catch {
      return { error: { code: "seal_invalid" } };
    }
    const entries = checked.body.fields.map((f, i) => ({ ref: f.field_ref, part: f.part, value: values[i] }));
    values.length = 0;
    // The run's marks with these values in, made here before the values go: kept for the run once the page has typed them.
    const prior = run.sealMarks || newMarks();
    const marks = { key: prior.key, base: prior.base, digests: [...prior.digests], rolls: prior.rolls.map((r) => [...r]) };
    for (const e of entries) await addMarks(marks, e.value);
    const tabId = run.tab;
    run.stepping = tabId;
    run.stepError = null;
    let fence = null;
    try {
      fence = await this.sendFence(run, tabId);
      const done = await this.inTab(tabId, (e, id, o, m) => globalThis.TafsPage.fillSealed(e, id, o, m), [entries, step.read_id, origin, marks]).catch(() => null);
      if (!done || !done.ok) return { error: refusalOf(done && done.code, null) };
      run.sealMarks = marks;
      // Chrome can put a text field's value back on a history navigation, in a new document the marks don't reach: a back to this
      // page reads and looks as after a hand-over (`back`, `handedFields`), with no field's value.
      (run.filledPages ||= new Set()).add(tab.url);
      await fence.settled();
      if (fence.sent) return { error: { code: "sent_data" } };
      if (run.stepError) return { error: { code: run.stepError } };
      if (run.taken.size) return { error: { code: "given_back" } };
    } finally {
      for (const e of entries) e.value = "";
      run.stepping = null;
      run.stepError = null;
      if (fence) await this.keepOrLift(run, fence, (step.act && step.act.kind) || "fill");
    }
    return this.read(run, 0, { ran: true });
  }

  /**
   * The structured read (docs/chrome.md, "The structured read"): `read_page` with `{ref?, from?, max}`, or `find` with
   * `{find}`. Checked as a read is: a tab, on the run's sites, still the run's. The latest is kept for a view act.
   */
  async readTree(run, o) {
    const held = this.heldNow(run, o.ran);
    if (held) return held;
    if (run.tab == null) return { error: { code: "no_page" } };
    const tab = await this.chrome.tabs.get(run.tab);
    const refused = refuseURL(tab.url || "", run.sites, run.allowed, run.full);
    if (refused) return { error: { code: refused.code } };
    const theirs = await this.joinedNow(run, run.tab);
    if (theirs) return { error: { code: theirs } };
    await this.inject(run.tab, run);
    if (!run.paused && !run.stopped) {
      await this.inTab(run.tab, (w) => {
        globalThis.TafsSigns.working();
        globalThis.TafsSigns.point(null, w);
      }, [this.pointerWords("read")]).catch(() => {});
    }
    const opts = { sites: run.sites, withoutEditable: !!run.handedOver };
    const page = o.find !== undefined
      ? await this.inTab(run.tab, (q, p) => globalThis.TafsPage.find(q, p), [o.find, opts])
      : await this.inTab(run.tab, (p) => globalThis.TafsPage.readPage(p), [{ ...opts, ref: o.ref, from: o.from, fromPrint: o.fromPrint, max: o.max }]);
    if (!page) return { error: { code: "page_unresponsive" } };
    if (page.error) return { error: { code: page.error } };
    run.treeRead = page.read_id;
    if (page.tree) run.treeActs = new Map(flattenTree(page.tree).filter((n) => n.act).map((n) => [n.ref, n.act]));
    else run.treeActs = new Map(); // a find names nodes, but a view act is planned from a read
    return { page };
  }

  /**
   * A view act (docs/chrome.md, "View acts"): `{read_id, view: {ref, kind, choose?}}`, on a node of the latest structured
   * read that carries `act` of that kind, checked again by the page itself. While it runs, the tab is fenced against sending:
   * a session rule blocks every request but GET and HEAD, and the run's fence already stops any page off its sites. Every view
   * act but a link is also held to the host and path it starts on (only the query can change). A blocked send to the run's
   * sites answers `sent_data`, a move off them or off that host `off_site`, to another path `not_a_view`. It answers with the read after it,
   * `in_address` saying whether the address changed. The send block is lifted once that read is taken.
   */
  async view(run, step) {
    const v = step.view;
    if (!v || typeof v !== "object" || typeof v.ref !== "string" || !TREE_REF.test(v.ref) || !VIEW_KINDS.has(v.kind) ||
      (v.choose !== undefined && (typeof v.choose !== "string" || v.choose.length > 300))) {
      return { error: { code: "bad_step", detail: "view" } };
    }
    if (run.tab == null) return { error: { code: "no_page" } };
    // Without a way to know the fence stopped a send, a view act never runs: it would answer as done when it wasn't.
    const watch = this.chrome.webRequest && this.chrome.webRequest.onErrorOccurred;
    if (!watch || !this.chrome.declarativeNetRequest) return { error: { code: "browser_unavailable" } };
    if (step.read_id !== run.treeRead || !run.treeActs) return { error: { code: "page_changed" } };
    if (run.treeActs.get(v.ref) !== v.kind) return { error: { code: "not_a_view" } };
    const theirs = await this.joinedNow(run, run.tab);
    if (theirs) return { error: { code: theirs } };
    const tabId = run.tab;
    const before = await this.chrome.tabs.get(tabId).catch(() => null);
    if (!before || refuseURL(before.url || "", run.sites, run.allowed, run.full)) return { error: { code: "off_site" } };
    run.stepping = tabId;
    run.stepError = null;
    let fence = null;
    try {
      // Every view act but a link (which goes where it says, on the grant's sites) is held to the page's own host and path: what
      // makes a menu item, an option or a check a view is that it sends nothing and only the query (or the fragment) changes.
      fence = await this.sendFence(run, tabId, v.kind === "link" ? null : { url: before.url, path: true });
      const done = await this.inTab(tabId, (r, id, o) => globalThis.TafsPage.viewAct(r, id, o), [v.ref, step.read_id, { sites: run.sites, kind: v.kind, choose: v.choose }]);
      if (!done || done.error) return { error: refusalOf(done && done.error, done) };
      run.treeRead = null; // one act per read
      await this.loaded(tabId, before.url || "");
      await fence.settled();
      if (fence.sent) return { error: { code: "sent_data" } };
      if (run.stepError) return { error: { code: "off_site" } };
      if (fence.off) return { error: { code: fence.off } };
      if (run.taken.size) return { error: { code: "given_back" } };
      const after = await this.chrome.tabs.get(tabId).catch(() => null);
      const moved = !!after && !sameAddress(after.url || "", before.url || "");
      // The page's own history (pushState, replaceState) moves the address with no request the fence sees: a view act but a
      // link that ends at another host or path than its page's isn't a view either.
      if (moved && v.kind !== "link" && !samePlace(after.url || "", before.url || "")) return { error: { code: "not_a_view" } };
      if (moved && v.kind !== "link" && cartPath(after.url || "")) return { error: { code: "refused_word" } };
      const read = await this.readTree(run, { ran: true });
      await fence.settled();
      if (fence.sent) return { error: { code: "sent_data" } };
      if (fence.off) return { error: { code: fence.off } };
      if (read.error) return read;
      return { page: { ...read.page, in_address: moved } };
    } finally {
      run.stepping = null;
      run.stepError = null;
      if (fence) await this.keepOrLift(run, fence, v.kind, "view");
    }
  }

  /**
   * The send fence on a run's tab (docs/chrome.md, "The send fence"): while it's up, a session rule blocks every request but
   * GET and HEAD from the tab and from its site's service worker, and any new WebSocket in the tab. `sent` says a send it
   * stopped went to the run's sites or a payment host (a new WebSocket, wherever it went). A view act runs under it, and so
   * does every act that doesn't submit (guard.js `submitting`). `lift` takes it down; it's taken down when putting it up fails.
   * With [stay], `{url, path}`, the tab's pages are also held to exactly the address's host (no other host, and none of its
   * subdomains): a GET form's action. With `path`, to its host and its path too, only the query free to change: the page a view
   * act starts on. `off` then says a page elsewhere was stopped, `off_site` (another host) or `not_a_view` (another path).
   */
  async formHold(run, tabId, form, exact = null) {
    const dnr = this.chrome.declarativeNetRequest;
    const wr = this.chrome.webRequest;
    // A mark that can't be held is refused as the step's answer, never thrown (a throw would read as Chrome being unavailable).
    const refusal = (code) => ({ refused: { code }, held: false, lift: async () => {} });
    if (!dnr || !wr || !wr.onBeforeRequest || !wr.onBeforeRequest.removeListener || !wr.onErrorOccurred) return refusal("browser_unavailable");
    // A form that says its site alone is let through to that site, by whatever method and to whatever address there.
    const siteOnly = form.host !== undefined;
    const method = siteOnly ? "" : String(form.method || "");
    let u = null;
    try {
      u = new URL(siteOnly ? form.host : form.action);
    } catch {
      u = null;
    }
    if (!u || u.protocol !== "https:" || u.username || u.password || (siteOnly ? u.origin !== form.host : !/^(get|dialog)$/.test(method))) return refusal("form_mismatch");
    // A GET is let through only at the exact address the read's form sends, on the mark's own origin and path.
    let want = null;
    if (method === "get") {
      try {
        want = new URL(exact);
      } catch {
        want = null;
      }
      if (!want || want.origin !== u.origin || want.pathname !== u.pathname || want.hash || want.href !== exact) return refusal("form_mismatch");
    }
    // The mark's own request is let through the hold at a priority above the tab's fence, so it must be one the fence lets through
    // itself: refused as `refuseURL` refuses it, it's refused here, before anything runs.
    const refused = refuseURL(u.href, run.sites, run.allowed, run.full);
    if (refused) return refusal(refused.code);
    const host = u.hostname.toLowerCase();
    const port = u.port; // "" for https' own 443, as URL gives it
    const path = u.pathname;
    const ids = (await this.ruleIds(tabId)).filter((_, i) => HOLD_RULES.includes(i));
    const pages = { tabIds: [tabId], resourceTypes: ["main_frame"] };
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Exact, byte for byte and case for case: one more field, a value the page changed, an alias of a name (`%71` for `q`) or a
    // `;` inside a value is another address, and it's blocked. A request carries no fragment.
    const own = siteOnly
      ? { ...pages, requestDomains: [host], regexFilter: "^" + esc(u.origin) + "/" }
      : { ...pages, requestDomains: [host], requestMethods: [method], isUrlFilterCaseSensitive: true, regexFilter: "^" + esc(want ? want.href : u.origin + path) + "$" };
    if (own.regexFilter.length > HOLD_PATTERN_MAX) return refusal("form_mismatch");
    if (want && dnr.isRegexSupported) {
      const ok = await dnr.isRegexSupported({ regex: own.regexFilter, isCaseSensitive: true }).catch(() => null);
      if (!ok || !ok.isSupported) return refusal("form_mismatch");
    }
    // The tab's frames' pages are held too, and none is let through: a form a page's script sends into a frame (its target, or
    // its submitter's formtarget, set after the click reset them) sends nothing. A frame stopped isn't the act's page request, so
    // it doesn't fail the step by itself; with no page request in the tab, the step isn't held (`held`), and sent nothing.
    const rules = [{ id: ids[0], priority: 10, action: { type: "block" }, condition: { ...pages, resourceTypes: ["main_frame", "sub_frame"] } }];
    // A dialog's submit sends nothing: every page is held, and none is let through.
    if (method !== "dialog") {
      rules.push({ id: ids[1], priority: 10, action: { type: "allow" }, condition: own });
      // Chrome drops a header rule below a matching allow (`fence`), so the request let through says it's an agent at its own.
      rules.push({ id: ids[2], priority: 11, action: { type: "modifyHeaders", requestHeaders: this.tabHeaders(run.gpc === true) }, condition: own });
    }
    const isOwn = (d) => {
      let r = null;
      try {
        r = new URL(d.url);
      } catch {
        return false;
      }
      r.hash = "";
      if (siteOnly) return r.origin === u.origin && !r.username && !r.password;
      if (want) return String(d.method || "").toLowerCase() === method && r.href === want.href;
      return String(d.method || "").toLowerCase() === method && r.protocol === "https:" && !r.username && !r.password && r.hostname.toLowerCase() === host && r.port === port && r.pathname === path;
    };
    // Observing only, and only while this act runs: the first page request's method and address, read before any redirect
    // (a redirect is the same request, its id kept), and nothing kept but whether it was the mark's own.
    const state = { first: null, own: false, off: false, up: true, late: null };
    const takeDown = () => {
      if (!state.up) return Promise.resolve();
      state.up = false;
      return dnr.updateSessionRules({ removeRuleIds: ids }).catch(() => {});
    };
    let down = Promise.resolve();
    const onRequest = (d) => {
      if (d.tabId !== tabId || d.type !== "main_frame") return;
      if (state.first === null) {
        state.first = d.requestId;
        state.own = isOwn(d);
        if (!state.own) state.off = true;
        // The mark's own request is out: the hold comes down, so its redirects and the page it lands on load as any page does.
        else down = takeDown();
      } else if (d.requestId !== state.first && state.up) {
        state.off = true;
      }
    };
    // A page the hold stopped: any page request but the mark's own fails the step. The own request's redirect, stopped by the rule
    // while it was being taken out (`takeDown` is a promise, and a fast redirect can meet the rule before it's gone), isn't the
    // page's doing: its address is kept (`late`), and the step loads it once the hold is down, as the server answered.
    const lateRedirect = (d) => d.type === "main_frame" && state.own && !state.up && d.requestId === state.first;
    const onBlocked = (d) => {
      if (d.tabId !== tabId || d.type !== "main_frame" || !/ERR_BLOCKED_BY_CLIENT/.test(String(d.error || ""))) return;
      if (state.up) state.off = true;
      else if (lateRedirect(d) && state.late === null) state.late = d.url;
    };
    const lift = async () => {
      wr.onBeforeRequest.removeListener(onRequest);
      wr.onErrorOccurred.removeListener(onBlocked);
      await down;
      await takeDown();
    };
    wr.onBeforeRequest.addListener(onRequest, { urls: ["https://*/*", "http://*/*"], tabId, types: ["main_frame"] });
    wr.onErrorOccurred.addListener(onBlocked, { urls: ["<all_urls>"], tabId, types: ["main_frame"] });
    try {
      await dnr.updateSessionRules({ removeRuleIds: ids, addRules: rules });
    } catch (e) {
      await lift();
      throw e;
    }
    return {
      /** The act's first page request was the mark's own, and nothing else was let go or stopped while the hold was up. A dialog's
       * submit sends nothing, so for a dialog mark it's held when no page request was made at all. */
      get held() {
        if (state.off) return false;
        return method === "dialog" ? state.first === null : state.own;
      },
      /** The address of the own request's redirect that Chrome stopped while the hold came down, or null. */
      get late() {
        return state.late;
      },
      /** Whether a page Chrome stopped is that redirect: the send fence then doesn't count it as the tab leaving the form's host. */
      claims: lateRedirect,
      lift,
    };
  }

  /**
   * The sites whose service workers a full run's fenced act stops: the grant's, and the site of the page the tab is on (its
   * address as Chrome has it, and the run's last page there), as `siteOf` reads it. null when no page can be read: then every
   * worker's sends are stopped while the act runs.
   */
  async actedSites(run, tabId, granted) {
    const tab = this.chrome.tabs && this.chrome.tabs.get ? await Promise.resolve(this.chrome.tabs.get(tabId)).catch(() => null) : null;
    const trail = run.trail.get(tabId) || [];
    // The tab's frames too: a frame's own service worker sends as its site, not the tab's.
    const nav = this.chrome.webNavigation;
    const frames = nav && nav.getAllFrames ? (await Promise.resolve(nav.getAllFrames({ tabId })).catch(() => null)) || [] : [];
    const sites = [tab && tab.url, trail[trail.length - 1], ...frames.map((f) => f && f.url)]
      .map((u) => (u ? siteOf(hostOf(u)) : ""))
      .filter((s) => s && s.includes("."));
    if (!sites.length) return null;
    return [...new Set([...granted, ...sites])];
  }

  /**
   * A frame of a tab starts or commits a document. While a full-scope act's fence is up in that tab, its site joins the stopped
   * workers (`sendFence`): a frame the page adds during the act is fenced as the frames that were there when it began.
   */
  frameMoved(d) {
    const add = this.frameWatch && this.frameWatch.get(d.tabId);
    if (add) add(d.url);
  }

  /**
   * An act's send fence when the act is over (docs/chrome.md, "The send fence"): one that stopped nothing stays up as the run's held
   * fence, its sends only, until the run's next step starts, the run closes, or the tab is the person's again (their touch, Pause,
   * a tab given back). A send the page makes after the act, a moment or a minute later, is still the act's: stopped, and told
   * (`dropHeld`). A fence that already stopped a send, or one in a run that's stopping, paused or given back, comes down now.
   */
  async keepOrLift(run, fence, kind, op = "act") {
    const lift = () => fence.sent || fence.off || run.stopped || run.paused || run.taken.size || run.held;
    if (lift()) return fence.lift();
    await fence.narrow();
    // A Stop, a Pause or a touch while it narrowed found nothing held to drop: it comes down now.
    if (lift()) return fence.lift();
    run.held = { fence, kind, op };
    // The page holds the person's own submit until the fence is lifted (page.js `setHeld`).
    await this.inTab(fence.tab, (on) => !!(globalThis.TafsPage && globalThis.TafsPage.setHeld(on)), [true]).catch(() => {});
  }

  /** Once a held fence on [tabId]'s run is lifted (page.js waits on it to send the person's own submit). */
  lifted(tabId) {
    const run = this.runOfTab(tabId);
    return (run && run.lifting) || Promise.resolve();
  }

  /**
   * The held fence comes down. A send it stopped after its act had answered is told, never lost: the act's kind counts it as
   * `sent_data` in the run's record and tally (`late`), and the kind is returned, so the next step answers `sent_data` with it.
   * A step it answers is recorded as that step (`tell` false), with the act's kind, so the send is counted once.
   */
  /** A late send no step will tell (the run is ending): in the run's record and tally, as the act's. */
  tellLate(run) {
    const l = run.late;
    if (!l) return;
    run.late = null;
    this.record(run, { op: l.op, kind: l.kind, error: "sent_data", late: true });
  }

  dropHeld(run, tell = true, before = null) {
    const h = run && run.held;
    if (!h) return Promise.resolve(null);
    run.held = null;
    // What it stopped up to now, never after: a send once the tab is the person's again is none of the act's, nor one from the
    // moment of their touch ([before], Chrome's time) that the drop came after.
    const sent = h.fence.sent && !(before !== null && h.fence.sentAt !== null && h.fence.sentAt >= before);
    this.inTab(h.fence.tab, (on) => !!(globalThis.TafsPage && globalThis.TafsPage.setHeld(on)), [false]).catch(() => {});
    // Dropped for a pause, a touch or a tab given back, the run's next step tells it (`run.late`); one that's ending records it.
    if (sent && tell) {
      run.late = { op: h.op, kind: h.kind };
      if (run.stopped) this.tellLate(run);
    }
    // The tab's next fence uses the same rule ids: it waits for this lift (`sendFence`), so this never takes the new one down.
    const lifting = h.fence.lift().catch(() => {});
    run.lifting = lifting;
    return lifting.then(() => {
      if (run.lifting === lifting) run.lifting = null;
      return sent ? h.kind : null;
    });
  }

  /** Whether [url] is on [sites] (a site or its subdomain), or, with [sites] null (every worker), any web page. */
  onSites(url, sites) {
    const host = hostOf(String(url || ""));
    if (!host || !/^https?:/i.test(String(url))) return false;
    return sites === null || sites.some((s) => host === s || host.endsWith("." + s));
  }

  /** Whether the person has a tab, none of [run]'s, on [sites] (`onSites`): a held fence's workers' rule would stop its sends. */
  async personOn(run, sites) {
    const all = await this.chrome.tabs.query({}).catch(() => null);
    // Not known: as if they had, so nothing of theirs is stopped.
    if (!Array.isArray(all)) return true;
    return all.some((t) => !run.tabs.has(t.id) && this.onSites(t.url, sites));
  }

  async sendFence(run, tabId, stay = null, claimed = null) {
    if (run.lifting) await run.lifting;
    const watch = this.chrome.webRequest.onErrorOccurred;
    const dnr = this.chrome.declarativeNetRequest;
    const ids = await this.ruleIds(tabId);
    const sendIds = VIEW_RULES.map((i) => ids[i]);
    const { granted } = fenceDomains(run.sites, run.allowed);
    const sends = { excludedRequestMethods: ["get", "head"], resourceTypes: REQUEST_TYPES };
    // Whose service workers' sends are stopped: the grant's sites, and under the full scope the sites the tab and its frames are on
    // too, named or not (`actedSites`). A full run whose page can't be read stops every worker's while the act runs.
    const workers = run.full ? await this.actedSites(run, tabId, granted) : granted;
    // The tab's sends, every type named (a form posted by script too, which is the page's own main_frame); its site's service
    // worker's (no tab, -1); and any new WebSocket in the tab.
    const rules = [
      { id: sendIds[0], priority: 10, action: { type: "block" }, condition: { tabIds: [tabId], ...sends } },
      ...(workers === null ? [{ id: sendIds[1], priority: 10, action: { type: "block" }, condition: { tabIds: [-1], ...sends } }]
        : workers.length ? [{ id: sendIds[1], priority: 10, action: { type: "block" }, condition: { tabIds: [-1], initiatorDomains: workers, ...sends } }] : []),
      { id: sendIds[2], priority: 10, action: { type: "block" }, condition: { tabIds: [tabId], resourceTypes: ["websocket"] } },
    ];
    // A GET form takes the first two (its host), a view act all three (its host and path, and its host's frames).
    const formIds = stay ? FORM_RULES.slice(0, stay.path ? 3 : 2).map((i) => ids[i]) : [];
    let held = null;
    if (stay) {
      try {
        const u = new URL(stay.url);
        held = { host: u.hostname.toLowerCase(), path: u.pathname };
      } catch {
        held = null;
      }
      if (!held || !held.host) throw Object.assign(new Error("an address with no host to hold the tab to"), { code: "form_mismatch" });
      const re = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const h = re(held.host);
      const pages = { tabIds: [tabId], resourceTypes: ["main_frame"] };
      if (stay.path) {
        // Exactly this host and this path: every page of the tab is stopped, but a GET of the same https host and path with any
        // query (a fragment is never requested). The allow is above the tab's own fence (its blocks are by host, scheme and
        // user info, none of which this address can differ in), and the tab's user agent header is above it in turn.
        // A frame of the page's own host is held to the same path: a frame at another of its paths is a page load as much as
        // the tab's own (a frame on another host of the run's sites loads, as in the hosted browser; the tab's fence holds the rest).
        rules.push({ id: formIds[0], priority: 10, action: { type: "block" }, condition: pages });
        rules.push({
          id: formIds[1], priority: 11, action: { type: "allow" },
          condition: { ...pages, resourceTypes: ["main_frame", "sub_frame"], requestMethods: ["get"], isUrlFilterCaseSensitive: true, regexFilter: "^https://" + h + "(:[0-9]+)?" + re(held.path) + "([?].*)?$" },
        });
        // The host with or without its trailing dot, as the hosted browser compares it.
        const bare = re(held.host.replace(/\.$/, ""));
        rules.push({ id: formIds[2], priority: 10, action: { type: "block" }, condition: { tabIds: [tabId], resourceTypes: ["sub_frame"], regexFilter: "^[a-z]+://([^/?#]*@)?" + bare + "\\.?([:/?#]|$)" } });
      } else {
        rules.push({ id: formIds[0], priority: 10, action: { type: "block" }, condition: { ...pages, excludedRequestDomains: [held.host] } });
        rules.push({ id: formIds[1], priority: 10, action: { type: "block" }, condition: { ...pages, requestDomains: [held.host], regexFilter: "^https?://[^/?#]+\\." + h + "([:/?#]|$)" } });
      }
    }
    // Observing only, and only while this act runs: no extraInfoSpec (no body, no headers), and nothing kept but whether a
    // send the fence stopped went to the run's sites or a payment host.
    const state = { sent: false, off: false, narrowed: false, sentAt: null, workersKept: false };
    // The first send it stopped, and when (Chrome's time): a held fence's drop on the person's touch counts only one before it.
    const sentBy = (d) => {
      if (!state.sent) state.sentAt = typeof d.timeStamp === "number" ? d.timeStamp : Date.now();
      state.sent = true;
    };
    const onBlocked = (d) => {
      if (!/ERR_BLOCKED_BY_CLIENT/.test(String(d.error || ""))) return;
      // Held between steps, the fence has no worker rule: a worker's send something else stopped is none of the act's.
      if (state.narrowed && !state.workersKept && d.tabId === -1) return;
      // A page the step would go to elsewhere is the step's own failure: another host is `off_site`, the same host at another
      // path `not_a_view` (only a held path tells them apart). A send counts as it does for any fenced act, below.
      // The form hold's own redirect, stopped while the hold came down, is the hold's to load (`formHold` `late`), never the tab
      // leaving.
      if (held && d.type === "main_frame" && !(claimed && claimed(d))) {
        let to = null;
        try {
          to = new URL(d.url);
        } catch {
          to = null;
        }
        if (!to || to.hostname.toLowerCase() !== held.host) state.off = "off_site";
        else if (!stay.path || to.pathname !== held.path) state.off = stay.path ? "not_a_view" : "off_site";
      }
      // A frame of the page's own host stopped at another path (the third rule above): the act isn't a view either. A frame the
      // tab's own fence stopped (off the run's sites) leaves the act as it is, as it always has.
      if (held && stay.path && d.type === "sub_frame") {
        let to = null;
        try {
          to = new URL(d.url);
        } catch {
          to = null;
        }
        const host = (x) => x.toLowerCase().replace(/\.$/, "");
        if (to && host(to.hostname) === host(held.host) && to.pathname !== held.path) state.off = "not_a_view";
      }
      // A new WebSocket the fence stopped is a send, wherever it went: what it would carry isn't seen (as the hosted
      // browser answers, 0.2.28).
      if (d.type === "websocket") {
        sentBy(d);
        return;
      }
      if (/^(GET|HEAD)$/i.test(d.method || "")) return;
      let host = "";
      try {
        host = new URL(d.url).hostname;
      } catch {
        return;
      }
      const on = (list) => list.some((s) => host === s || host.endsWith("." + s));
      if (on(run.sites) || on(PAYMENT_HOSTS)) sentBy(d);
      // Under the full scope the run acts on sites it doesn't name: a send this fence stopped, to any host, is a send. A worker's
      // counts when it's one of the workers stopped here, never another site's that something else blocked.
      if (run.full && (d.tabId !== -1 || workers === null || workerOf(d, workers))) sentBy(d);
    };
    // Two listeners, one per filter, so each is removed for sure.
    const inTab = (d) => onBlocked(d);
    const inWorker = (d) => onBlocked(d);
    watch.addListener(inTab, { urls: ["<all_urls>"], tabId });
    watch.addListener(inWorker, { urls: ["<all_urls>"], tabId: -1 });
    // Under the full scope a frame the page adds while the act runs (a cross-origin one it could hand what was typed) joins the
    // stopped workers as it starts: the worker rule is replaced, same id, with its site added, and a send it stopped from that
    // site's worker counts as the act's (`workerOf`). Other sites' workers are left alone, as before. The act waits for its
    // changes before it reads whether it sent (`settled`), so a refused change is in its answer.
    let lifted = false;
    let changing = Promise.resolve();
    if (run.full && Array.isArray(workers)) {
      (this.frameWatch ||= new Map()).set(tabId, (url) => {
        const site = url ? siteOf(hostOf(url)) : "";
        if (lifted || !site || !site.includes(".") || workers.includes(site)) return;
        workers.push(site);
        const rule = { id: sendIds[1], priority: 10, action: { type: "block" }, condition: { tabIds: [-1], initiatorDomains: [...workers], ...sends } };
        // Chrome refusing the wider rule leaves that worker unstopped: the act fails closed, sent_data, as if it had sent.
        changing = changing.then(() => (lifted ? null : dnr.updateSessionRules({ removeRuleIds: [sendIds[1]], addRules: [rule] }))).catch(() => {
          state.sent = true;
        });
      });
    }
    // Held with the person on the workers' sites in another tab: a worker's send isn't stopped (theirs would be too), but one in
    // the held window, from those sites to the run's sites or a payment host (any host under the full scope), is the act's.
    let onTab = null;
    let seen = null;
    const watchWorkers = () => {
      const wr = this.chrome.webRequest.onBeforeRequest;
      if (seen || !wr || !wr.addListener) return;
      seen = (d) => {
        if (lifted || d.tabId !== -1 || /^(GET|HEAD)$/i.test(d.method || "")) return;
        if (workers !== null && !workerOf(d, workers)) return;
        const host = hostOf(String(d.url || ""));
        const on = (list) => list.some((x) => host === x || host.endsWith("." + x));
        if (run.full || on(run.sites) || on(PAYMENT_HOSTS)) sentBy(d);
      };
      wr.addListener(seen, { urls: ["<all_urls>"], tabId: -1 });
    };
    const unkeep = () => {
      state.workersKept = false;
      if (this.frameWatch && run.full) this.frameWatch.delete(tabId);
      watchWorkers();
      changing = changing.then(() => dnr.updateSessionRules({ removeRuleIds: [sendIds[1]] })).catch(() => {});
    };
    const lift = async () => {
      lifted = true;
      if (this.frameWatch && run.full) this.frameWatch.delete(tabId);
      if (onTab) this.chrome.tabs.onUpdated.removeListener(onTab);
      if (seen) this.chrome.webRequest.onBeforeRequest.removeListener(seen);
      watch.removeListener(inTab);
      watch.removeListener(inWorker);
      await changing;
      await dnr.updateSessionRules({ removeRuleIds: [...sendIds, ...formIds] }).catch(() => {});
    };
    try {
      await dnr.updateSessionRules({ removeRuleIds: [...sendIds, ...formIds], addRules: rules });
    } catch (e) {
      await lift();
      throw e;
    }
    return {
      get sent() {
        return state.sent;
      },
      get off() {
        return state.off;
      },
      // When the first send it stopped was, Chrome's time (`sentBy`), and the tab it fences.
      get sentAt() {
        return state.sentAt;
      },
      tab: tabId,
      // Once the frame watch's rule changes so far are done: one Chrome refused has made the act sent_data.
      settled: () => changing,
      // The act is over: what held its tab to a form's host or a view's path comes down, and the sends stay stopped, as the
      // run's held fence until its next step starts (`keepOrLift`).
      // The service workers' rule comes down too, and the frame watch that widens it: a worker serves the site in every tab, so
      // held for as long as the taf takes it would stop the person's own sends in their other tabs.
      narrow: async () => {
        state.narrowed = true;
        await changing;
        const ids = formIds.splice(0);
        held = null;
        const workerRule = rules.some((x) => x.id === sendIds[1]);
        // The workers' rule stays while the person has no other tab on those sites: nothing of theirs can meet it. Once they
        // do, now or while it holds, it comes down, and the workers' sends are watched instead (`watchWorkers`).
        if (workerRule && !(await this.personOn(run, workers))) {
          state.workersKept = true;
          const tabsOn = this.chrome.tabs.onUpdated;
          if (tabsOn && tabsOn.addListener) {
            onTab = (id, change, tab) => {
              const url = (change && change.url) || (tab && tab.url) || "";
              if (!lifted && state.workersKept && !run.tabs.has(id) && this.onSites(url, workers)) unkeep();
            };
            tabsOn.addListener(onTab);
          }
        } else {
          if (this.frameWatch && run.full) this.frameWatch.delete(tabId);
          if (workerRule) {
            ids.push(sendIds[1]);
            watchWorkers();
          }
        }
        if (ids.length) await dnr.updateSessionRules({ removeRuleIds: ids }).catch(() => {});
      },
      lift,
    };
  }
}

/** Whether two addresses have the same host and path (their queries and fragments aside), as a view act holds its page to. */
function samePlace(a, b) {
  try {
    const x = new URL(a);
    const y = new URL(b);
    const host = (u) => u.hostname.toLowerCase().replace(/\.$/, "");
    return host(x) === host(y) && x.pathname === y.pathname;
  } catch {
    return false;
  }
}

/** Whether an address's path holds a cart or checkout word (`CART_PATHS`). */
function cartPath(url) {
  let path = "";
  try {
    path = decodeURIComponent(new URL(url).pathname).toLowerCase();
  } catch {
    return false;
  }
  return CART_PATHS.some((w) => (/^[a-z]+$/.test(w) ? new RegExp("(^|[^a-z])" + w + "($|[^a-z])").test(path) : path.includes(w)));
}

/** Every node of a structured read, depth first. */
function flattenTree(nodes, out = []) {
  for (const n of nodes || []) {
    out.push(n);
    if (n.children) flattenTree(n.children, out);
  }
  return out;
}
