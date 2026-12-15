// The messages between the extension and planque (docs/chrome.md, "Connect" and "Steps"). A step runs only when planque
// signed it with its pinned key, for this Chrome, unexpired and never seen before; every answer is signed by this
// extension's key. Nothing here touches a tab.

import { LABEL, sign, verify } from "./crypto.js";

export const CLOSE = Object.freeze({ unknownChrome: 4401, buildNotAllowed: 4403, unpaired: 4410 });

/** How far ahead a step's expiry may be, and how long a nonce is remembered. */
export const MAX_AHEAD_MS = 30_000;

/**
 * The slack a step's expiry gets for a clock that is a little off. A computer's clock drifts (one that doesn't sync can be
 * minutes out), and a step whose expiry is checked against the wrong now is refused whole. With planque's own time from its
 * welcome (`clockOffset`), the slack is SKEW_KNOWN_MS; without it, SKEW_MS. A step is still one signed, once-only step with a
 * nonce: the slack widens only how long its expiry is read as valid, never what it may do.
 */
export const SKEW_MS = 60_000;
export const SKEW_KNOWN_MS = 5_000;
/** The most the welcome's time may move this clock's reading: more than that and it is ignored. */
export const MAX_OFFSET_MS = 120_000;

/**
 * How far this clock is behind planque's (positive) or ahead of it (negative), in milliseconds, from the time planque
 * put in its welcome (`now`, milliseconds since 1970), or null when the welcome has none or it is further out than
 * MAX_OFFSET_MS. The welcome's proof covers the connection's nonces, not this time, so it only ever shifts the reading a
 * little: a wrong one costs at most MAX_OFFSET_MS of expiry, like the slack.
 */
export function clockOffset(welcome, now = Date.now()) {
  const at = welcome && welcome.now;
  if (typeof at !== "number" || !Number.isFinite(at)) return null;
  const offset = at - now;
  return Math.abs(offset) <= MAX_OFFSET_MS ? offset : null;
}
export const NONCE_MEMORY_MS = 10 * 60_000;

// Every op the runner takes (runner.js dispatch); a test keeps the two the same. "hand" was missing until 0.2.2, so
// every hand-over came back bad_step before the runner could check it.
const OPS = new Set(["open", "read", "act", "hand", "close", "read_page", "find", "view", "look"]);

/** Nonces of steps already taken, each kept until well past its step's expiry. */
export class Nonces {
  /**
   * `kept` {get(), set(entries)} keeps the taken nonces where a stopped service worker finds them again
   * (`chrome.storage.session`, in memory for the browser's session), so a step replayed after MV3 stops the worker is
   * still refused. Without it, they're kept in this object only (tests).
   */
  constructor(now = () => Date.now(), kept = null) {
    this.now = now;
    this.kept = kept;
    this.seen = null;
    this.loading = null;
  }
  /**
   * Takes `nonce` once: false when it was taken before. The kept nonces are loaded once, through one shared promise, so
   * steps that arrive together on a cold worker all wait for the same load and none starts from an older copy; after it,
   * the check and the taking are one synchronous step, so of two takes of one nonce exactly one is true. A load that fails
   * refuses the step (it throws) and is tried again for the next one.
   */
  async take(nonce) {
    if (!this.seen) {
      this.loading ??= (async () => new Map(this.kept ? (await this.kept.get()) || [] : []))();
      let loaded;
      try {
        loaded = await this.loading;
      } catch (e) {
        this.loading = null;
        throw e;
      }
      this.seen ??= loaded;
    }
    const t = this.now();
    for (const [n, until] of this.seen) if (until < t) this.seen.delete(n);
    if (this.seen.has(nonce)) return false;
    this.seen.set(nonce, t + NONCE_MEMORY_MS);
    if (this.kept) await this.kept.set([...this.seen]);
    return true;
  }
}

/** A release reaches at most this far ahead: it's for one fill, now. */
export const RELEASE_MAX_AHEAD_MS = 120_000;

/**
 * Why the signed step `message` may not run: a reason, or null with `step` set when it may. `planqueKey` is the pinned
 * key (a CryptoKey or SPKI base64url); `chromeId` this Chrome's id.
 */
export async function checkStep(message, { planqueKey, chromeId, nonces, now = Date.now(), offset = null }) {
  const step = message && message.step;
  if (!step || typeof step !== "object" || typeof message.sig !== "string") return { why: "not a step" };
  if (!(await verify(planqueKey, LABEL.step, step, message.sig))) return { why: "not signed by planque" };
  if (step.chrome_id !== chromeId) return { why: "not for this Chrome" };
  if (typeof step.id !== "string" || typeof step.nonce !== "string" || !OPS.has(step.op)) return { why: "malformed" };
  const here = now + (offset || 0);
  const slack = offset == null ? SKEW_MS : SKEW_KNOWN_MS;
  if (typeof step.exp !== "number" || step.exp < here - slack) return { why: "expired" };
  if (step.exp > here + MAX_AHEAD_MS + slack) return { why: "expiry too far ahead" };
  // A grant with the full scope may name no site (it opens any public one); its phone's v2 signature is checked with the
  // run's first step (checkFullSites). Any other step names its sites.
  if (!Array.isArray(step.sites) || (step.sites.length === 0 && !fullScoped(step))) return { why: "no sites" };
  if (!(await nonces.take(step.nonce))) return { why: "seen before" };
  return { why: null, step };
}

/**
 * The signed answer to one step: `step` is `{id, nonce}` as planque sent it, `chromeId` this extension's. The step's nonce
 * and the Chrome are inside what's signed, so planque files a result only against the pending step it sent to this Chrome,
 * and a result can't be replayed for another step with the same id. `page` is the page as read back, `error`
 * `{code, detail?}`; never both.
 */
export async function result(privateKey, step, chromeId, { page = null, error = null, handed = false, pageDropped = null } = {}) {
  // A hand-over is answered at once as "handed"; the person's own answer comes later, as its own message (hand.js). A step that
  // ran but whose page fits the relay no way says so (`page_dropped`): it's done, and the taf reads again (relay.js). A look
  // (look.js) answers in `page`, signed with the rest: {look: a stop's code} or {look: "", sha256, url} (runner.js look).
  const body = {
    id: step.id, nonce: typeof step.nonce === "string" ? step.nonce : null, chrome_id: chromeId, ok: !error, page, error,
    ...(handed ? { handed: true } : {}), ...(pageDropped ? { page_dropped: pageDropped } : {}),
  };
  return { type: "result", ...body, sig: await sign(privateKey, LABEL.result, body) };
}

/** The hello that proves this extension on connect. */
export async function hello(privateKey, { chromeId, nonceP, nonceE, version, manifestHash }) {
  const body = { chrome_id: chromeId, nonce_p: nonceP, nonce_e: nonceE, version, manifest_hash: manifestHash };
  return { type: "hello", ...body, sig: await sign(privateKey, LABEL.hello, body) };
}

/** Whether planque's welcome proves it holds the pinned key, for this connect's nonces. */
export async function checkWelcome(message, { planqueKey, chromeId, nonceP, nonceE }) {
  if (!message || message.type !== "welcome") return false;
  return verify(planqueKey, LABEL.welcome, { chrome_id: chromeId, nonce_p: nonceP, nonce_e: nonceE }, message.sig);
}

/**
 * A sealed value's handle, `sec_<id>:password` or `sec_<id>:username`, and nothing else: exactly two segments. The phone's card
 * names the part from the handle's suffix, so a handle with a third segment would show one part and name another. A handle that
 * isn't one is null. Kept for the release's shared contract (vectors/chrome-release.json); this extension keeps no sealed value.
 */
const HANDLE = /^(sec_[A-Za-z0-9_-]+):(password|username)$/;
export function parseHandle(handle) {
  const m = typeof handle === "string" ? HANDLE.exec(handle) : null;
  return m ? { id: m[1], part: m[2] } : null;
}

/**
 * Whether `release` is the paired phone's signature releasing sealed value `sealed` for one fill of step `step` on
 * `origin`, into field `field_ref` of read `read_id` (refs are renumbered on every read, so the read names the exact
 * field the owner saw), unexpired. planque relays it and can't make one.
 */
export async function checkRelease(release, { phoneKey, chromeId, step, origin, now = Date.now() }) {
  if (!release || typeof release !== "object") return false;
  const body = {
    chrome_id: chromeId,
    op: step.id,
    sealed: step.act && step.act.sealed,
    origin,
    field_ref: step.act && step.act.ref,
    read_id: step.read_id,
    nonce: release.nonce,
    exp: release.exp,
  };
  if (typeof body.read_id !== "string" || !body.read_id) return false;
  if (typeof body.exp !== "number" || body.exp < now || body.exp > now + RELEASE_MAX_AHEAD_MS || typeof body.nonce !== "string") return false;
  if (release.chrome_id !== chromeId || release.op !== step.id || release.origin !== origin) return false;
  return verify(phoneKey, LABEL.release, body, release.sig);
}

/**
 * The sensitive sites the paired phone itself allowed for this grant: each `{site, sig}` whose `sig` is the phone's
 * `tafs-chrome/sensitive/v1` signature over `{chrome_id, grant, site}`. An entry without a valid one is dropped, and its
 * site stays blocked: planque relays the owner's yes and can't make one.
 */
export async function checkAllowances(entries, { phoneKey, chromeId, grant }) {
  if (!Array.isArray(entries) || !phoneKey) return [];
  const out = [];
  for (const e of entries) {
    if (!e || typeof e.site !== "string" || typeof e.sig !== "string") continue;
    if (await verify(phoneKey, LABEL.sensitive, { chrome_id: chromeId, grant, site: e.site }, e.sig)) out.push(e.site);
  }
  return out;
}

/**
 * Whether a run's sites are the grant's, as the paired phone signed them when the owner approved it: `step.sites_sig`,
 * the phone's `tafs-chrome/sites/v1` signature over `{chrome_id, grant, sites}`, and `step.sites` within those. planque
 * relays it and can't widen it. Chrome's per-site permission stays the second gate.
 */
export async function checkSites(step, pairing) {
  if (!pairing || !pairing.phoneKey || !step || !Array.isArray(step.sites)) return false;
  // A full-scope grant's proof is the phone's v2 signature alone: a pairing's carried list never stands for it.
  if (fullScoped(step)) return (await checkFullSites(step, pairing)) !== null;
  // A connection a re-pairing carried: its sites are in the pairing the phone signed (docs/chrome.md "Your Chrome" 1), and
  // a step is within them. No signature of its own is needed.
  const carried = Array.isArray(pairing.carried) ? pairing.carried.find((e) => e.grant === step.grant) : null;
  if (carried && step.sites.every((s) => carried.sites.includes(s))) return true;
  if (!step.sites_signed) return false;
  const signed = step.sites_signed;
  if (!Array.isArray(signed.sites) || typeof signed.sig !== "string") return false;
  if (!step.sites.every((s) => signed.sites.includes(s))) return false;
  return verify(pairing.phoneKey, LABEL.sites, { chrome_id: pairing.chromeId, grant: step.grant, sites: signed.sites }, signed.sig);
}

/** Whether [step] carries a full-scope grant's proof (`sites_signed.v` 2), which checkFullSites then checks. */
export const fullScoped = (step) => !!(step && step.sites_signed && step.sites_signed.v === 2);

/** Whether [n] is a named site as the phone signs it under v2: `{site, acts}`, `acts` the kinds of write it may take. */
const namedSite = (n) =>
  !!n && typeof n === "object" && typeof n.site === "string" && n.site !== "" &&
  Array.isArray(n.acts) && n.acts.every((a) => typeof a === "string") && Object.keys(n).length === 2;

/**
 * A full-scope grant's named sites, as the paired phone signed them when the owner approved it, or null: `step.sites_signed`
 * is `{v: 2, scope: "full", sites: [{site, acts}], sig}`, the phone's `tafs-chrome/sites/v2` over `{chrome_id, grant, scope,
 * sites}`, and every site in `step.sites` is one of them. Each named site's `acts` are the kinds of write it may take
 * (`sign_in`, `submit`, `upload`); an empty list names it to read only. planque relays it and can't widen it.
 */
export async function checkFullSites(step, pairing) {
  if (!pairing || !pairing.phoneKey || !step || !Array.isArray(step.sites) || !fullScoped(step)) return null;
  const signed = step.sites_signed;
  if (signed.scope !== "full" || !Array.isArray(signed.sites) || typeof signed.sig !== "string") return null;
  if (!signed.sites.every(namedSite)) return null;
  const names = signed.sites.map((n) => n.site);
  if (new Set(names).size !== names.length || !step.sites.every((s) => names.includes(s))) return null;
  const body = { chrome_id: pairing.chromeId, grant: step.grant, scope: "full", sites: signed.sites };
  if (!(await verify(pairing.phoneKey, LABEL.sitesV2, body, signed.sig))) return null;
  return signed.sites.map((n) => ({ site: n.site, acts: [...n.acts] }));
}

/**
 * The sites the paired phone signed for [grants] on this Chrome, from what this extension can check itself: a connection a
 * re-pairing carried (`pairing.carried`, inside what the phone signed at pairing), and a connection planque lists with its
 * grant's `sites_signed` (the phone's `tafs-chrome/sites/v1` over `{chrome_id, grant, sites}`, the same a run's first step
 * carries), verified here. planque's own `sites` for a connection are never taken: a list without a valid signature adds nothing.
 */
export async function signedSitesOf(grants, connections, pairing) {
  if (!pairing || !pairing.phoneKey || !Array.isArray(grants)) return [];
  const out = new Set();
  for (const grant of grants) {
    if (typeof grant !== "string" || !grant) continue;
    const carried = Array.isArray(pairing.carried) ? pairing.carried.find((e) => e && e.grant === grant) : null;
    if (carried && Array.isArray(carried.sites)) for (const s of carried.sites) out.add(s);
    for (const c of connections || []) {
      const signed = c && c.grant === grant ? c.sites_signed : null;
      if (!signed || !Array.isArray(signed.sites) || typeof signed.sig !== "string") continue;
      if (signed.v === 2) {
        // A full-scope grant's named sites, under the phone's v2 signature.
        const named = await checkFullSites({ grant, sites: [], sites_signed: signed }, pairing);
        for (const n of named || []) out.add(n.site);
        continue;
      }
      if (await verify(pairing.phoneKey, LABEL.sites, { chrome_id: pairing.chromeId, grant, sites: signed.sites }, signed.sig)) {
        for (const s of signed.sites) out.add(s);
      }
    }
  }
  return [...out].filter((s) => typeof s === "string");
}
