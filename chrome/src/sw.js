// The service worker (docs/chrome.md): it keeps the pairing, connects to planque when paired, and runs what planque sends
// through the runner. It wakes on an alarm while it sleeps, connects, and lets the connection drop when no run is on.

import { steerRefusal } from "./steer.js";
import { asideTab, readForCoach, offTafSites } from "./asideread.js";
import { allowedHere, pageForSend, PAGE_CONSENT_VERSION } from "./pageconsent.js";
import { config } from "./config.js";
import { indexedStore, profileId, forgetSavedSignIns } from "./store.js";
import { actionBadge, actionTitle } from "./coachchat.js";
import { newKeyPair, sha256, b64u, sign, LABEL, manifestHashOf } from "./crypto.js";
import { parseCode, offer, checkConfirmation, postOffer } from "./pairing.js";
import { startQRPairing, readQRPairing, qrText, typedText } from "./qrpair.js";
import { Runner, ownerInputMessage } from "./runner.js";
import { Relay, MAX_RESULT_BYTES } from "./relay.js";
import { tafOfRun, tafsHere, waitsForQuestion } from "./coachchat.js";
import { Nonces, signedSitesOf } from "./protocol.js";
import { Coach, reusing } from "./coach.js";
import { withBegan } from "./chatrow.js";
import { HandAnswers, handMessage } from "./hand.js";
import { RunStates, runStateMessage } from "./runstate.js";
import { Shots } from "./shot.js";
import { Looks } from "./look.js";
import { kiffOffer, claimProof, claim, logout as kiffLogout, signOut as kiffSignOut } from "./kiff.js";
import { Panels, joinFront } from "./panels.js";
import { firstRunDue } from "./firstrun.js";
import { askNoSaleOf, goOnAfterUseOf } from "./choices.js";
import { keptSealKey } from "./seal.js";
import { keptSendsKey } from "./sends.js";
import { installTrace } from "./trace.js";

// Every request from here to our own services carries a fresh trace, and no other carries one (trace.js).
installTrace();

const WAKE = "tafs-wake";

let relay = null;

// The picture kept of each act: only in a build that has it on (config.js), never by default.
const shots = config().screenshots
  ? new Shots({ chrome, inTab: (tabId, func, args) => chrome.scripting.executeScript({ target: { tabId }, func, args, world: "ISOLATED" }).then((r) => r && r[0] && r[0].result), keys: () => kept.keys, pairing: () => kept.pairing, base: config().api })
  : null;
// The look (look.js): planque asks for one after a read; a build without it refuses the op.
const looks = config().look
  ? new Looks({ chrome, inTab: (tabId, func, args) => chrome.scripting.executeScript({ target: { tabId }, func, args: args || [], world: "ISOLATED" }).then((r) => r && r[0] && r[0].result), keys: () => kept.keys, pairing: () => kept.pairing, base: config().api })
  : null;
// The person's answers to a hand-over, kept (in memory Chrome keeps for the session) until planque says it has them, and sent again on
// each welcome: the relay may be down when the person clicks.
const handAnswers = new HandAnswers({
  get: async () => (await chrome.storage.session.get("hands")).hands,
  set: (hands) => chrome.storage.session.set({ hands }),
});

async function sendHands(only) {
  if (!relay || !relay.connected || !kept.keys) return;
  for (const a of await handAnswers.all()) {
    if (typeof only === "string" && a.hand !== only) continue; // one answer sent again at once, not every one that waits
    // A page over the relay's cap goes as Done with no page: the taf reads again.
    // Bytes, as the relay counts them (gap 4): a page's length in UTF-16 units undercounts Japanese three times over.
    const answer = a.page && new TextEncoder().encode(JSON.stringify(a.page)).length > MAX_RESULT_BYTES ? { ...a, page: null } : a;
    relay.send(await handMessage(kept.keys.privateKey, answer));
  }
}

// Each run's newest Pause, Resume or Stop, kept until planque says it has it, and sent again on each welcome: the taf waits on
// it (runstate.js).
const runStates = new RunStates({
  get: async () => (await chrome.storage.session.get("runStates")).runStates,
  set: (runStates) => chrome.storage.session.set({ runStates }),
});

async function sendRunStates(only) {
  if (!relay || !relay.connected || !kept.keys) return;
  for (const s of await runStates.all()) {
    if (typeof only === "string" && s.run !== only) continue;
    runStates.sending(s);
    relay.send(await runStateMessage(kept.keys.privateKey, s));
  }
}

// The tabs the bar or the signs were drawn in since a worker started (Runner.noteDrawn): ids alone, kept for the session, so a
// worker that starts again sweeps those tabs and no other.
const drawnStore = {
  get: async () => (await chrome.storage.session.get("drawnTabs")).drawnTabs || [],
  set: (ids) => chrome.storage.session.set({ drawnTabs: ids }),
};
const doneStore = {
  get: async () => (await chrome.storage.session.get("doneTabs")).doneTabs || {},
  set: (done) => chrome.storage.session.set({ doneTabs: done }),
};
// The side panels open in this Chrome, by window, and the runs the person started from one (panels.js): a taf works in the tab in
// front of that panel's window only for such a run, and only with the page consent, checked here before the tab is looked at.
const panels = new Panels();
chrome.runtime.onConnect.addListener((port) => panels.connect(port, chrome.runtime.id));
const panel = {
  front: ({ agentRun }) => joinFront({ panels, agentRun, consent: pageConsentReady, off: asideOff }),
  isOpen: (windowId) => panels.isOpen(windowId),
  off: () => asideOff(),
};
/**
 * Whether a run the person paused by using its tab may go on by itself once they stop (choices.js): this Chrome's own yes at tafs
 * cloud, read afresh at each such pause with the pairing's view-only session, never on a timer and never kept. No session, no
 * pairing id, or any failure: it waits for Resume.
 */
const goOnHere = goOnAfterUseOf({ pairing: () => kept.pairing, choices: async () => (await coach()).chromeChoices() });
const askNoSaleHere = askNoSaleOf({ pairing: () => kept.pairing, choices: async () => (await coach()).chromeChoices() });

// The sealed fill, behind this build's switch (config `sealedFill`, off): the runner gets the pairing's seal key, and the releases'
// nonces kept in `chrome.storage.session` (never on disk), so a worker that starts again still refuses a replayed release.
const sealNonces = new Nonces(Date.now, { get: async () => (await chrome.storage.session.get("sealNonces")).sealNonces, set: (sealNonces) => chrome.storage.session.set({ sealNonces }) });
const runner = new Runner({ chrome, onChange: (runs) => publish({ runs }), paired: () => kept.pairing, doneStore, drawnStore, shots, looks, panel, onHandAnswer: (a) => handAnswers.add(a).then(() => sendHands(a.hand)).catch(() => {}), onRunState: (s) => runStates.add(s).then((added) => added && sendRunStates(s.run)).catch(() => {}), waitsOnPerson, askNoSale: askNoSaleHere, sealedFill: config().sealedFill, sealKey: () => kept.sealKey, sendsKey: () => kept.sendsKey, sealNonces, goOnAfterUse: goOnHere });
// A session cookie set on a run's sites while the person uses its tab: they may have signed in, so a pause their use caused
// waits for Resume (condition 4, docs/chrome.md "When you use its tab"). Only the cookie's name, site and flags are read, never its value.
if (chrome.cookies && chrome.cookies.onChanged) chrome.cookies.onChanged.addListener((change) => runner.cookieChanged(change));

function publish(extra = {}) {
  const state = { paired: !!kept.pairing, name: kept.pairing ? kept.pairing.name : null, connected: !!(relay && relay.connected), runs: runner.state(),
    connections: (relay && relay.connections) || [], ...extra };
  chrome.storage.session.set({ state }).catch(() => {});
  chrome.runtime.sendMessage({ type: "state", state }).catch(() => {});
  const live = runner.state().filter((r) => !r.stopped);
  chrome.action.setBadgeText({ text: actionBadge(live) }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ color: "#F29A2E" }).catch(() => {});
  // The toolbar says who is at work, in the extension's words ("Rae is working"); idle, its name, as the manifest has it.
  chrome.action.setTitle({ title: actionTitle(live, (key, sub) => chrome.i18n.getMessage(key, sub)) }).catch(() => {});
}

const kept = { keys: null, pairing: null, sealKey: null, sendsKey: null };

async function load() {
  // The extension keeps no sign-in (docs/chrome.md, "What's kept"): what an earlier version saved is deleted on every start.
  // A delete that fails (the database busy) is tried again on the next load(), which every entry into the worker goes
  // through; nothing reads those keys meanwhile.
  await forgetSavedSignIns(indexedStore).catch(() => {});
  kept.keys = (await indexedStore.get("keys")) || null;
  kept.pairing = (await indexedStore.get("pairing")) || null;
  // The encryption key a phone seals a fill to (docs/chrome.md, "Release v2 and the seal"): made once per pairing, kept with
  // it and wiped with it, and sent beside every hello under its own signature. Nothing opens with it while sealed fills are off.
  kept.sealKey = kept.keys && kept.pairing ? await keptSealKey(indexedStore, { signingKey: kept.keys.privateKey, chromeId: kept.pairing.chromeId }).catch(() => null) : null;
  kept.sendsKey = kept.pairing ? await keptSendsKey(indexedStore).catch(() => null) : null;
}

async function manifestHash() {
  const raw = await (await fetch(chrome.runtime.getURL("manifest.json"))).arrayBuffer();
  return manifestHashOf(new Uint8Array(raw));
}

/** Unpaired, from the phone (planque closes with 4410) or here: everything kept is wiped and every run closed. */
async function wipe() {
  const session = await indexedStore.get("kiff_session").catch(() => null);
  if (session && session.token) await kiffLogout({ fetch, token: session.token }).catch(() => {});
  if (relay) relay.close();
  relay = null;
  await runner.stopAll();
  await indexedStore.wipe();
  await chrome.storage.session.clear();
  kept.keys = null;
  kept.pairing = null;
  kept.sealKey = null;
  kept.sendsKey = null;
  publish();
}

// No Web Push (0.2.29): the extension asks no `notifications` and takes no push, so a subscription an earlier build gave planque is
// dropped here, and planque's push to it is answered gone. The alarm and the ping wake and keep the worker (docs/chrome.md).
Promise.resolve()
  .then(() => self.registration.pushManager && self.registration.pushManager.getSubscription())
  .then((s) => s && s.unsubscribe())
  .catch(() => {});

async function connect() {
  await load();
  const cfg = config();
  if (!kept.pairing || !cfg.planqueKey) return;
  if (!relay) {
    // The steps' nonces survive MV3 stopping this worker: kept in the session's memory store, never on disk.
    const nonceStore = {
      get: async () => (await chrome.storage.session.get("nonces")).nonces || [],
      set: (entries) => chrome.storage.session.set({ nonces: entries }),
    };
    relay = new Relay({ config: { ...cfg, manifestHash: await manifestHash() }, kept, runner, onUnpaired: wipe, onChange: () => publish(), onReady: async () => { await sendHands(); await sendRunStates(); }, onHandMessage: (m) => handAnswers.heard(m).then((again) => again && sendHands(again)), onRunStateMessage: (m) => runStates.heard(m), nonceStore });
  }
  relay.connect();
}

chrome.alarms.create(WAKE, { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name !== WAKE) return;
  // A sweep that throws (a window Chrome already closed) mustn't skip the idle close below.
  await runner.sweep().catch(() => {});
  // Never closed for being idle: planque can only reach a connected extension (docs/chrome.md, "Waking the extension").
  await connect();
});
chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

async function pairWith(text) {
  const code = parseCode(text);
  if (!code) return { error: "code" };
  const cfg = config();
  if (!cfg.planqueKey) return { error: "not_released" };
  const keys = await newKeyPair();
  // The KIFF device rides the same pairing: its own key, its view-only offer inside ours, covered by our proof.
  const kiffKeys = await newKeyPair();
  const kiff = await kiffOffer(kiffKeys, { name: "tafs for Chrome" });
  const body = await offer(code.secret, keys, await offerFields(kiff));
  const sent = await postOffer(fetch, cfg.api + "/v1/extension/pairings/" + code.lookup, body);
  // 404: no pairing has that code, or it expired; 409: another Chrome used it; 403: not a released build.
  if (!sent.ok) return { error: sent.status === 404 || sent.status === 409 ? "code" : sent.status === 403 ? "not_released" : "planque" };
  // The secret waits in memory only, while the owner confirms on the phone.
  await chrome.storage.session.set({ pending: { lookup: code.lookup, secret: code.secret, key: body.key } });
  await indexedStore.set("pending_keys", keys);
  await indexedStore.set("pending_kiff", { keys: kiffKeys, nonce: kiff.nonce, pub: kiff.pub, proof: await claimProof(kiffKeys.privateKey, kiff.claimMessage), until: Date.now() + CLAIM_FOR_MS });
  return { waiting: true };
}

/** What this Chrome says of itself in a pairing offer, typed or by QR. */
async function offerFields(kiff) {
  const cfg = config();
  const ua = navigator.userAgentData;
  return {
    kiffOffer: kiff.text,
    profileId: await profileId(chrome.storage.local),
    version: cfg.version,
    manifestHash: await manifestHash(),
    browser: "Chrome " + (ua && ua.brands ? (ua.brands.find((b) => b.brand === "Google Chrome") || {}).version || "" : ""),
    os: ua ? ua.platform : "",
  };
}

/**
 * Pairing by QR (qrpair.js): a fresh lookup and secret on planque, with this Chrome's key (one key for every QR the panel
 * shows until it pairs) and a new KIFF offer. Answers the QR's text, or with `typed` the code to type on the phone. The
 * secret waits in memory only (session storage), as a typed code's does.
 */
async function qrStartHere(typed) {
  const cfg = config();
  if (!cfg.planqueKey) return { error: "not_released" };
  let keys = await indexedStore.get("qr_keys");
  if (!keys) {
    keys = await newKeyPair();
    await indexedStore.set("qr_keys", keys);
  }
  const kiffKeys = await newKeyPair();
  const kiff = await kiffOffer(kiffKeys, { name: "tafs for Chrome" });
  const started = await startQRPairing({ fetchFn: fetch, api: cfg.api, keyPair: keys, typed: !!typed, offerFields: await offerFields(kiff) });
  if (started.error) return started;
  await chrome.storage.session.set({ qr_pending: { lookup: started.code.lookup, secret: started.code.secret, key: started.key } });
  await indexedStore.set("qr_kiff", { keys: kiffKeys, nonce: kiff.nonce, pub: kiff.pub, proof: await claimProof(kiffKeys.privateKey, kiff.claimMessage), until: Date.now() + CLAIM_FOR_MS });
  return typed ? { typed: typedText(started.code) } : { qr: qrText(started.code) };
}

/**
 * Reads the QR pairing: waiting, a phone's claim (the match code to show, kept for the phone it was shown for), or the
 * confirmation, which pairs this Chrome exactly as a typed code does. A failed or expired pairing is forgotten.
 */
async function qrPollHere() {
  const { qr_pending: pending } = await chrome.storage.session.get("qr_pending");
  const keys = await indexedStore.get("qr_keys");
  if (!pending || !keys) return { error: "none" };
  const read = await readQRPairing({ fetchFn: fetch, api: config().api, pending, keyPair: keys });
  if (read.waiting) return { waiting: true };
  if (read.claimed) {
    // Merged into the pairing as it is now, never as this poll first read it: a Pair pressed while the read was out stays.
    const { qr_pending: now } = await chrome.storage.session.get("qr_pending");
    if (!now || now.lookup !== pending.lookup) return { error: "none" };
    if (!now.phoneKey) await chrome.storage.session.set({ qr_pending: { ...now, phoneKey: read.phoneKey } });
    return { match: read.match, account: read.account, accepted: !!now.accepted };
  }
  await chrome.storage.session.remove("qr_pending");
  if (read.error) {
    if (read.error === "proof") await indexedStore.set("qr_keys", null);
    return { error: read.error };
  }
  await indexedStore.set("qr_keys", null);
  await indexedStore.set("pending_kiff", await indexedStore.get("qr_kiff"));
  await indexedStore.set("qr_kiff", null);
  await indexedStore.set("keys", keys);
  await indexedStore.set("pairing", { ...read.confirmed, pairedAt: Date.now() });
  claimKiff().catch(() => {});
  await connect();
  publish();
  return { paired: true, name: read.confirmed.name };
}

/**
 * The person at this Chrome answers the claim: Pair lets the extension take the phone's confirmation; Cancel ends the
 * pairing on planque (as a refused proof does: logged, never confirmed) and forgets it here.
 */
async function qrAnswerHere(yes) {
  const { qr_pending: pending } = await chrome.storage.session.get("qr_pending");
  if (!pending || !pending.phoneKey) return { error: "none" };
  if (yes) {
    await chrome.storage.session.set({ qr_pending: { ...pending, accepted: true } });
    return { accepted: true };
  }
  await fetch(config().api + "/v1/extension/pairings/" + pending.lookup + "/refused?key=" + encodeURIComponent(pending.key), { method: "POST" }).catch(() => {});
  await chrome.storage.session.remove("qr_pending");
  await indexedStore.set("qr_keys", null);
  return { cancelled: true };
}

async function pollPairing() {
  const { pending } = await chrome.storage.session.get("pending");
  const pendingKeys = await indexedStore.get("pending_keys");
  if (!pending || !pendingKeys) return { error: "none" };
  const cfg = config();
  const res = await fetch(cfg.api + "/v1/extension/pairings/" + pending.lookup + "?key=" + encodeURIComponent(pending.key));
  if (res.status === 202) return { waiting: true };
  if (!res.ok) return { error: res.status === 404 || res.status === 410 ? "expired" : "planque" };
  const checked = await checkConfirmation(pending.secret, pendingKeys, await res.json());
  await chrome.storage.session.remove("pending");
  await indexedStore.set("pending_keys", null);
  if (!checked) return { error: "proof" };
  await indexedStore.set("keys", pendingKeys);
  await indexedStore.set("pairing", { ...checked, pairedAt: Date.now() });
  claimKiff().catch(() => {});
  await connect();
  publish();
  return { paired: true, name: checked.name };
}

/** How long the KIFF offer is claimed for: 90 tries, 3 s apart, as an iPad polls. */
const CLAIM_FOR_MS = 270_000;
let claiming = null;

/**
 * Collects the KIFF device's session once the phone approved it, polling as an iPad does: every 3 s while the offer
 * lives. Only a view-only session is kept (kiff.claim ends any other); it's wiped with the pairing. MV3 can stop the
 * worker mid-wait, so the claim picks up again when the worker starts and when the panel reads Coach, until its time
 * is up; one claim runs at a time.
 */
function claimKiff() {
  if (!claiming) claiming = claimKiffNow().finally(() => (claiming = null));
  return claiming;
}

async function claimKiffNow() {
  const pending = await indexedStore.get("pending_kiff");
  if (!pending) return;
  const until = pending.until || Date.now() + CLAIM_FOR_MS;
  while (Date.now() < until) {
    const r = await claim({ fetch, nonce: pending.nonce, pub: pending.pub, proof: pending.proof });
    if (r.token) {
      await indexedStore.set("kiff_session", { token: r.token, tenant: r.tenant, subject: r.subject, keys: pending.keys });
      await indexedStore.set("pending_kiff", null);
      publish();
      return;
    }
    if (r.error) break;
    await new Promise((res) => setTimeout(res, 3000));
  }
  await indexedStore.set("pending_kiff", null);
}

async function unpairHere() {
  await load();
  // The KIFF session ends with its own bearer, and the planque key below: one action ends both. KIFF's answer decides first, as
  // the shared flow says (contracts/flows/sign-out.json): unless KIFF ended the session (a 2xx, or a 401), this Chrome stays
  // paired, with its session, and the panel says why, so a session KIFF still holds is never forgotten here while it works.
  const session = await indexedStore.get("kiff_session");
  if (session && session.token) {
    const out = await kiffSignOut({ fetch, token: session.token });
    if (!out.ended) return { error: "not_signed_out", status: out.status };
  }
  if (kept.pairing && kept.keys) {
    const body = { chrome_id: kept.pairing.chromeId, at: Date.now() };
    const sig = await sign(kept.keys.privateKey, LABEL.unpair, body);
    await fetch(config().api + "/v1/extension/unpair", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, sig }) }).catch(() => {});
  }
  await wipe();
  return {};
}

// Coach in the side panel (docs/chrome.md). The session is the view-only KIFF device's, kept with the pairing and wiped
// with it; without one, the panel says Coach is on the phone.
// One Coach for the session, so the account's Coach id is read once, not on every read of the chat.
const coachFor = reusing((token) => new Coach({ token, lang: chrome.i18n.getUILanguage() }));
async function coach() {
  const session = await indexedStore.get("kiff_session");
  if (!session || !session.token) throw Object.assign(new Error("no session"), { code: "no_session" });
  return coachFor(session.token);
}

/** This Chrome's connections that are the person's tafs (`tafsHere`), the tafs read once per change of the connections. */
async function tafsOfThisChrome(fresh = false, working = null) {
  const connections = (relay && relay.connections) || [];
  const tafs = await (await coach()).keptTafs(JSON.stringify(connections), fresh);
  return tafsHere(connections, tafs, working);
}

/**
 * Whether [run]'s taf waits on the person's answer to its question (docs/chrome.md, "A taf's question"): the taf, by the grant
 * its steps came under, has its unanswered question in its chat, asked by the kiff/agents run the steps came under. The
 * runner's sweep keeps such a run and its tab. A run of no taf of this Chrome's, or of no agents run, never waits.
 */
async function waitsOnPerson(run) {
  if (!run || !run.agentRun) return false;
  const taf = tafOfRun(run, await tafsOfThisChrome());
  if (!taf) return false;
  return waitsForQuestion(run, await (await coach()).tafThread(taf.id));
}

/** The sites the paired phone signed for taf [taf]'s connections in this Chrome (protocol.signedSitesOf): never planque's list. */
async function tafSites(taf) {
  const one = (await tafsOfThisChrome()).find((t) => t.id === taf);
  return one ? signedSitesOf(one.grants, (relay && relay.connections) || [], kept.pairing) : [];
}

async function onlyHere(taf) {
  if (!(await tafsOfThisChrome()).some((t) => t.id === taf)) throw Object.assign(new Error("not a taf of this Chrome"), { code: "not_here" });
}

// The floating bar follows the tab in front of each window, and a page that loads again draws it again; so does a run's own
// tab, for its glow (signs.js), in front or not.
chrome.tabs.onActivated.addListener(() => runner.queueBars());
chrome.windows.onFocusChanged.addListener(() => runner.queueBars());
chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if (change.status === "complete" && tab && (tab.active || runner.runOfTab(id))) runner.queueBars();
});

// A worker that starts again holds no run (they're forgotten as it stops), so no page should still say a taf works there:
// the bar and the signs go from the tabs an earlier worker drew them in, and only those (Runner.sweepDrawn).
runner.sweepDrawn().catch(() => {});

// Coach reads the page in front (docs/chrome.md, "Coach reads the page you're on"): on the person's send, the tab in front
// of the panel's own window, once, through aside.js; never on a timer, never another tab, never a site the gate refuses.
const ASIDE_OFF = "aside_off";

async function asideOff() {
  return ((await chrome.storage.local.get(ASIDE_OFF))[ASIDE_OFF] || []).filter((h) => typeof h === "string");
}

/** The page in front, for the panel's line and its consent screen; for a taf ([taf]), also whether it's on the taf's own sites. */
async function asideStatus(tabId, windowId, taf = null) {
  const { tab, host, why } = await asideTab(chrome, tabId, windowId, await asideOff());
  if (why || !taf || !(await tafsOfThisChrome()).some((t) => t.id === taf)) return { host, why };
  return { host, why: offTafSites(tab && tab.url, await tafSites(taf)) };
}

async function asideRead(tabId, windowId, within = null) {
  return readForCoach(chrome, tabId, windowId, await asideOff(), within);
}

/**
 * Why the page didn't go, as the panel says it under the message: with no consent, the tab wasn't read, so what's in front is
 * looked at by its address alone (asideStatus, nothing injected): a page that couldn't have gone anyway (Chrome's own, a
 * sensitive site, one switched off, off the taf's sites) says that instead, and only a page that could have gone says the
 * consent is missing.
 */
async function whyNotSent(page, tabId, windowId, taf = null) {
  if (page.why !== "consent") return page;
  const s = await asideStatus(tabId, windowId, taf).catch(() => null);
  if (!s) return page;
  return s.why ? { ...page, why: s.why, host: s.host } : { ...page, host: s.host };
}

// Coach reads the page in front only with the person's page consent (pageconsent.js), checked before the tab is touched.
const PAGE_CONSENT = "page_consent";

async function pageConsentReady() {
  const session = await indexedStore.get("kiff_session").catch(() => null);
  if (!allowedHere(session, await indexedStore.get(PAGE_CONSENT).catch(() => null))) return false;
  try {
    const c = await (await coach()).pageConsent();
    return c.given === true && c.version === PAGE_CONSENT_VERSION;
  } catch {
    return false;
  }
}

async function pageAllow() {
  const session = await indexedStore.get("kiff_session");
  if (!session || !session.token) throw Object.assign(new Error("no session"), { code: "no_session" });
  const c = await (await coach()).allowPage(PAGE_CONSENT_VERSION);
  if (c.given !== true) return { allowed: false };
  await indexedStore.set(PAGE_CONSENT, { tenant: session.tenant, subject: session.subject, version: PAGE_CONSENT_VERSION, at: Date.now() });
  return { allowed: true };
}

/** Withdrawn: off here at once, whatever tafs cloud answers, then at tafs cloud. */
async function pageWithdraw() {
  await indexedStore.set(PAGE_CONSENT, null);
  await (await coach()).withdrawPage().catch(() => {});
  return { allowed: false };
}

/**
 * The Coach chats begun in this Chrome (`chatrow.js` `withBegan`), kept with the pairing in its own store, so unpairing wipes
 * them. tafs cloud lists a run's chat here too when the run worked in this Chrome, read-only; this list tells them apart, so
 * the panel offers Send again and Edit and send only where a message from here goes. A chat begun here before this list was
 * kept joins it at its next message from here.
 */
const COACH_BEGAN = "coach_began";

/**
 * The panel's first run (firstrun.js): done once Skip or Done is pressed, kept with the pairing in its own store, so an unpair
 * wipes it and a new pairing shows the walkthrough again. Only whether it's done is kept, and when.
 */
const FIRST_RUN = "first_run";

async function coachBegan() {
  const list = await indexedStore.get(COACH_BEGAN).catch(() => null);
  return Array.isArray(list) ? list : [];
}

async function rememberBegan(session) {
  await indexedStore.set(COACH_BEGAN, withBegan(await coachBegan(), session));
}

/** "Not on this site": the person's own list of hosts Coach never reads, kept in this Chrome only. */
async function asideSwitch(host, off) {
  if (!host) return { error: "no_host" };
  const now = await asideOff();
  const next = off ? [...new Set([...now, host])] : now.filter((h) => h !== host);
  await chrome.storage.local.set({ [ASIDE_OFF]: next });
  return { off };
}

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!m || typeof m.type !== "string") return;
  // Only the extension's own pages speak to it, apart from a content script's "owner_input".
  if (m.type === "owner_input") return ownerInputMessage(runner, m, sender, reply);
  // A press on the floating bar (bar.js): only from the extension's own content script in a tab, and only for a run it holds.
  if (m.type === "bar") {
    if (sender.tab && sender.id === chrome.runtime.id && typeof m.run === "string") runner.barPress(m.run, String(m.act || ""), sender.tab.id).catch(() => {});
    return;
  }
  if (sender.id !== chrome.runtime.id || sender.tab) return;
  const handle = {
    pair: () => pairWith(m.code),
    poll: () => pollPairing(),
    qr_start: () => qrStartHere(m.typed),
    qr_poll: () => qrPollHere(),
    qr_accept: () => qrAnswerHere(true),
    qr_cancel: () => qrAnswerHere(false),
    unpair: () => unpairHere(),
    pause: async () => runner.pause(m.run),
    resume: async () => runner.resume(m.run),
    // The panel's Stop is the person's, as the bar's is: the run's group says done at once.
    stop: async () => runner.stop(m.run, false, "person"),
    // tafs cloud says the taf's turn is over (the panel read its chat): its run here stops saying it works (runner.endTurn).
    turn_over: async () => runner.endTurn(String(m.run)),
    go_to_run: async () => runner.goTo(String(m.run)),
    coach_thread: async () => {
      claimKiff().catch(() => {});
      const session = typeof m.session === "string" ? m.session : null;
      const thread = await (await coach()).thread(session);
      // Whether this Chrome began the chat (it sent into it, `coachBegan`): only there do Send again and Edit and send go.
      return { thread: thread && { ...thread, began: session ? (await coachBegan()).includes(session) : true } };
    },
    coach_chats: async () => ({ chats: await (await coach()).chats() }),
    coach_archived: async () => ({ chats: await (await coach()).archivedChats() }),
    // Archive one of the person's chats with Coach, or put it back: kept either way, never deleted, and unsigned, as on the phone.
    coach_archive: async () => ({ done: await (await coach()).archive(String(m.session || ""), m.archived !== false) }),
    // The person's answer to a step handed to them, from the panel's card (the extension never acts for them).
    hand_answer: async () => runner.answerHand(String(m.run), m.outcome),
    hand_show: async () => runner.showHand(String(m.run)),
    // The tafs that work in this Chrome (planque's list, display only), as the person's own tafs. The panel asks when it's
    // shown and when the connections change, and that's when the person's tafs are read; a chat's reads and sends reuse them.
    taf_list: async () => {
      const working = runner.state().find((r) => !r.stopped);
      return { tafs: await tafsOfThisChrome(true, working ? working.taf : null) };
    },
    // A taf's own chat: only one this Chrome offers, so the panel reads nothing else.
    taf_thread: async () => {
      await onlyHere(m.taf);
      return { thread: await (await coach()).tafThread(m.taf) };
    },
    // The panel read the taf's chat and its question waits on the person for this run: the run is kept until it's answered.
    taf_waiting: async () => runner.waitFor(String(m.run)),
    // The person's choice for a taf's question, from the panel's card, sent from the chat the question waits in.
    taf_answer: async () => {
      await onlyHere(m.taf);
      if (typeof m.card !== "string" || !m.card || typeof m.answer !== "string" || !m.answer || typeof m.session !== "string" || !m.session) {
        throw Object.assign(new Error("not an answer"), { code: "bad_answer" });
      }
      return { answered: !!(await (await coach()).answerQuestion(m.taf, m.card, m.answer, m.session)) };
    },
    // A send from the panel marks the run tafs cloud starts for it (its answer's `run`), with the panel's window and the tab in
    // front: that run, and no other, may work in that tab (panels.js).
    // The page in front goes with it as with Coach's (docs/chrome.md, "A taf works where you are"): the same consent, the same
    // gate and masked read, only with words, and only on the taf's own sites as the paired phone signed them for its
    // connections here; off them, nothing of the page is read, and the answer says why.
    // A message typed in the panel while its taf works, written to the run at work with `hold: true` (docs/chrome.md, "Writing
    // while the taf works"). No page goes with it: the run reads the page itself at its next step, in the tab it already has.
    taf_steer: async () => {
      await onlyHere(m.taf);
      // A refusal comes back whole (its status, code and words), for the panel to tell a full hold from an older tafs cloud.
      return await (await coach()).steerTaf(m.taf, m.run, m.words, m.clientID).catch(steerRefusal);
    },
    taf_send: async () => {
      await onlyHere(m.taf);
      const alone = m.alone === true || !String(m.words || "").trim();
      const page = await whyNotSent(await pageForSend({ alone, consent: pageConsentReady, read: async () => asideRead(m.tabId, m.windowId, await tafSites(m.taf)) }), m.tabId, m.windowId, m.taf);
      return {
        sent: await panels.sent(m.windowId, m.tabId, (await coach()).sendToTaf(m.taf, m.words, m.clientID, m.attachments, page.page)),
        reading: page.page ? page.host : null,
        notReading: page.why || null,
        host: page.host || null,
      };
    },
    // A file the person picked in the panel, declared as the session (Coach's when no taf is named): the answer says where the
    // panel uploads its bytes itself (attach.js). Only a taf of this Chrome, as for its chat.
    attach: async () => {
      if (m.taf) await onlyHere(m.taf);
      return await (await coach()).attach(m.taf || null, m.file || {});
    },
    coach_send: async () => {
      // The page goes only with the person's page consent, here and at tafs cloud, checked before the tab is touched; and
      // never when they chose to send the words alone.
      // Files alone go without the page: a page goes only with words.
      const alone = m.alone === true || !String(m.words || "").trim();
      const page = await whyNotSent(await pageForSend({ alone, consent: pageConsentReady, read: () => asideRead(m.tabId, m.windowId) }), m.tabId, m.windowId);
      const sent = await panels.sent(m.windowId, m.tabId, (await coach()).send(m.words, { clientID: m.clientID, session: typeof m.session === "string" ? m.session : null, newChat: m.newChat === true, page: page.page, attachments: m.attachments }));
      // tafs cloud takes the panel's message only into a chat this Chrome began, or a new one: the chat it went into is one.
      if (sent && typeof sent.session === "string") await rememberBegan(sent.session).catch(() => {});
      return {
        sent,
        reading: page.page ? page.host : null,
        notReading: page.why || null,
        host: page.host || null,
      };
    },
    // Report this answer (docs/chat.md, "Reporting an answer"): Coach's, or a taf's of this Chrome, with the chat's session.
    // How it went comes back as the answer, never as an error: tafs cloud's words for a refusal, and its status.
    report: async () => {
      if (m.taf) await onlyHere(m.taf);
      try {
        return { report: await (await coach()).report(m.taf || null, String(m.message || ""), { reason: m.reason, note: m.note, session: m.session }) };
      } catch (e) {
        return { failed: { status: (e && e.status) || 0, ...(e && e.words ? { words: e.words } : {}) } };
      }
    },
    aside_status: async () => ({ ...(await asideStatus(m.tabId, m.windowId, typeof m.taf === "string" ? m.taf : null)), consent: await pageConsentReady() }),
    page_allow: async () => pageAllow(),
    page_withdraw: async () => pageWithdraw(),
    // The pairing is read first: a worker Chrome stopped and started again holds none until it loads.
    first_run: async () => {
      await load();
      return { due: firstRunDue(!!kept.pairing, await indexedStore.get(FIRST_RUN).catch(() => null)) };
    },
    first_run_done: async () => {
      await load();
      if (kept.pairing) await indexedStore.set(FIRST_RUN, { at: Date.now() });
      return {};
    },
    aside_site: async () => asideSwitch(String(m.host || ""), m.off === true),
    state: async () => {
      await load();
      publish();
    },
  }[m.type];
  if (!handle) return;
  handle().then((r) => reply(r || {}), (e) => reply({ error: (e && e.code) || "failed", detail: String(e && e.message || e) }));
  return true;
});

connect().catch(() => {});
// A KIFF claim the worker was stopped in the middle of picks up again.
claimKiff().catch(() => {});
