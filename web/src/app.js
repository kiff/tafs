// tafs on the web (docs/web.md): the page's one script. It reads the words, keeps the device key and the session in this
// origin's IndexedDB (the key not extractable, the session never in localStorage), signs in with KIFF when there's no
// session, and draws Home once there is.

import { readTheme, applyTheme, chooseTheme } from "./ui/theme.js";
import { hostsFor, HOSTS, APP } from "./config.js";
import { pickLanguage, loadTable, makeWords } from "./words.js";
import { deviceKey } from "./device.js";
import { termsVersion, read, readBytes, signOutAt } from "./kiff.js";
const read_ = read;
import { cloudGet, cloudGetBytes, cloudGetText, cloudSend, escaped, refusalWords } from "./cloud.js";
import { logoDataURL, logoPath, readBrand } from "./brandkit.js";
import { haltPath, readHalt, haltAllShown, managesCards, notTakenWhy, FOLLOW } from "./halt.js";
import { readTrial } from "./trial.js";
import { TYPING_PAUSE, casePath, exportPath, exportRange, merged, pageIsEmpty, readCase, readExport, readRecordPage, recordPath, seesEveryTaf, shown } from "./record.js";
import { recordView } from "./ui/record.js";
import { calendarPath, rangeOf, readCalendarPage, step, addMonths, tafOf, todayIn } from "./calendar.js";
import { calendarView } from "./ui/calendar.js";
import { buysOnPhone, creditsPath, managesBilling, readBalance, readBilling, readCredits } from "./usage.js";
import { usageView } from "./ui/usage.js";
import { heldProposals, naming, readCalls, tafsToName, isOn } from "./recordlines.js";
import { KIFF_SIGNER, checkReceipt, mismatchKey, receiptSteps } from "./receipt.js";
import { sha256 } from "../../chrome/src/crypto.js";
import { sessionWatch } from "./session.js";
import { newTrip, authorizeURL, keepTrip, readReturn, tokenBody, exchange } from "./signin.js";
import { browserName } from "./names.js";
import { readHome } from "./home.js";
import { signInView, connectedView } from "./ui/signin.js";
import { onboardingCardsView, howTafsWorksView } from "./ui/onboarding.js";
import { steps as cardSteps, advance as cardAdvance, forward as cardForward, back as cardBack, skip as cardSkip, showsCards, cardsSeen } from "./onboarding.js";
import { homeView } from "./ui/home.js";
import { chatView, consentView, heldCallCard } from "./ui/chat.js";
import { readConsent, allow, readUpgrade, upgradeSeen, readConsentRow, withdraw } from "./consent.js";
import { settingsView, signOutConfirmView } from "./ui/settings.js";
import { kiffAccountView } from "./ui/account.js";
import { brandKitView } from "./ui/brandkit.js";
import { readMe, DATA_EXPORT_PATH, DATA_EXPORT_POLL_MS, readDataExport, fileSize, exportFileName, refusedKey, tapFailedKey, exportMinePath, readProof, startBody, planqueGet } from "./account.js";
import { appsView } from "./ui/apps.js";
import { needsParts, setAside, answerSignIn } from "./needsparts.js";
import { openView, decline } from "./hands.js";
import { readSetup, readStart, startAsk } from "./coachstart.js";
import { noSelection, pick as pickOption, toggleOwn, writeOwn, answersOf, answeredCount } from "./questions.js";
import { readCards as readCoachCards, draftIDs, draftPath, readDraft, grantsPath, readGrants as readPlanqueGrants } from "./coachcards.js";
import { answerStep } from "./yourstep.js";
import { FRESH, sendOptions, afterSend } from "../../chrome/src/coachchat.js";
import { readAppsPage, morePage } from "./apps.js";
import { chatClient, clientID, sendKind, pollDelay } from "./chat.js";
import { readHolds, refuse, timeLeft } from "./held.js";
import { needsYouView, refuseConfirmView, setAllAsideConfirmView } from "./ui/needsyou.js";
import { startPairing, keepPaired } from "./pair.js";
import { approveOnceAsk, sendAsk, checkAsk, cancelAsk, askState, askLine } from "./asks.js";
import { pairView } from "./ui/pair.js";
import { h } from "./ui/dom.js";
import { readBrief, briefDestination, briefPath } from "./brief.js";
import { briefView } from "./ui/brief.js";
import { shellLayout, sidebarView, sidebarLayer } from "./ui/shell.js";
import { readAccess, readGallery, readPlanLine, sidebarLists, accountLine, heldRows, outcomeLine, RETRY_WAITS } from "./sidebar.js";
import { readRecipes, homeWords, mayUseCoach, galleryRecipes, galleryTitle, galleryHand, gallerySample, galleryOwnWords } from "./recipes.js";
import { noTafView, recipeSheet, galleryView } from "./ui/recipes.js";
import { readRuns, readReport, latestRun, lastResultLine, readGroups, readMembers, readGrants, usedBy, sharedWith } from "./overview.js";
import { readCards, issuer, halts, jobOf, readTafSetup, readNotes, tafRowOf, readKnob, underAttention } from "./taf.js";
import { tafPage } from "./ui/taf.js";
import { readActivity, appendActivity, readWork, readRunsPage, readRunNow } from "./activity.js";
import { indexedStore } from "../../chrome/src/store.js";
import { direction } from "../../chrome/src/direction.js";

const root = document.getElementById("app");
const hosts = hostsFor(location);
// An ask's url is on the host of the service that owns the route, as the phone checks it: KIFF's own, whatever the page reads.
const KIFF_PUBLIC = HOSTS.kiff;
const store = indexedStore;
const STRINGS = new URL("../../app/strings", import.meta.url).href;
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
// How often Coach's chat reads planque's connections again while one its cards name is on its way.
const GRANTS_EVERY_MS = 15_000;

// The words come first: without them nothing can be said. If they can't be read, the page says so in the one line it can
// (the browser's own "offline" sense of it is the reason), with a way to try again, never a blank page.
// The language chosen on Account, kept on this browser (it isn't a secret): it comes before the browser's own.
const LANGUAGE_KEY = "tafs.language";
const chosenLanguage = (() => { try { return localStorage.getItem(LANGUAGE_KEY); } catch { return null; } })();
// This browser's own store for what isn't the person's data: the language chosen and that the cards were seen.
const local = (() => { try { return localStorage; } catch { return null; } })();
let lang, w, shippedLanguages = [];
try {
  const languages = await (await fetch(`${STRINGS}/languages.json`)).json();
  shippedLanguages = languages.shipped;
  lang = pickLanguage([...(chosenLanguage ? [chosenLanguage] : []), ...(navigator.languages ?? [navigator.language])], languages);
  w = makeWords(await loadTable(fetch, STRINGS, lang, languages.variants), lang);
} catch {
  root.replaceChildren(h("main", {}, h("p", { role: "alert" }, "tafs"), h("button", { id: "reload", onclick: () => location.reload() }, "↻")));
  throw new Error("words unreadable");
}
document.documentElement.lang = lang;
applyTheme(document.documentElement, readTheme(local));
document.documentElement.dir = direction(lang);

const device = w("device.linux");
const name = browserName(navigator.userAgent);
let keyPair = await deviceKey(store);
const watch = sessionWatch({ store, onEnded: () => signIn(w("error.signed_out")) });
const time = (iso) => new Intl.DateTimeFormat(lang, { weekday: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
// A time as the iPad's `shortTime` writes it on Home and in the sidebar ("6:17 PM", or "18:17" where the language counts 24
// hours): a deadline, a next run, a last run. No weekday, as the iPad has none there.
const shortTime = (iso) => new Intl.DateTimeFormat(lang, { hour: "numeric", minute: "2-digit" }).format(new Date(iso));

// The signed-in page is the iPad's: the sidebar, which stays, and the screen chosen in it beside (ui/shell.js). Before
// sign-in, and on the words' failure, the page is the screen alone.
let layout = null;
const drawBare = (view) => { stopSide(); forgetSignedIn(); layout = null; root.replaceChildren(view); };
// Signed out (or not yet in): nothing read for the last person stays to be drawn for the next.
function forgetSignedIn() {
  Object.assign(side, { home: undefined, holds: [], heldRead: false, access: {}, lists: { own: [], shared: [] }, gallery: undefined, plan: undefined, account: undefined, me: undefined, unreachable: undefined, retrying: false, recipes: undefined, capabilities: undefined, noTafsLine: undefined });
  Object.assign(overview, { chosen: {}, lastResults: {}, grants: {}, groups: undefined, people: undefined, picked: undefined, sheet: undefined });
  Object.assign(jobs, { mode: undefined, open: undefined, picked: undefined, from: undefined });
  chosen = "overview";
  sideTries = 0;
  haltsRead.clear();
}
const draw = (...views) => {
  if (!layout || !layout.element.isConnected) {
    layout = shellLayout();
    layout.aside.setAttribute("aria-label", w("app.name"));
    root.replaceChildren(layout.element);
    drawSide();
    startSide();
  }
  layout.detail.replaceChildren(...views.flat().filter(Boolean));
};

// What the sidebar draws, as read (sidebar.js), and the screen chosen in it: `overview`, a screen's id, `account`, `coach`,
// or `{taf}` for a taf's page.
const side = { home: undefined, holds: [], access: {}, lists: { own: [], shared: [] }, gallery: undefined, plan: undefined, account: undefined, unreachable: undefined, retrying: false, recipes: undefined, capabilities: undefined, noTafsLine: undefined };
let chosen = "overview";
const choose = (what) => { chosen = what; drawSide(); };

// Halts as read (docs/web.md, "Halt"): the account's under "" and each taf's under its id, as `{halt, busy, notHalted, info,
// open}`. Halting is one click with no key; it reads Halted only once every part holds it.
const haltsRead = new Map();
const haltOf = (taf) => { const k = taf ?? ""; let m = haltsRead.get(k); if (!m) haltsRead.set(k, (m = {})); return m; };

/** Where a halt stands, read again; an answer that doesn't read keeps what was read. */
async function readHaltOf(taf) {
  const session = watch.get();
  if (!session) return;
  const r = await cloudGet({ fetch, base: hosts.cloud, session, path: haltPath(taf), lang, timeZone }).catch(() => ({ status: 0 }));
  if (await watch.read(r.status, session.token)) return;
  const read = r.status === 200 ? readHalt(r.data) : undefined;
  if (read) haltOf(taf).halt = read;
}

/**
 * Halt now, as the Mac's `HaltModel.halt`: once tafs cloud answers, the list is read again at once (still busy), then the
 * halt followed while it's halting. One that isn't taken says why, in the shared words.
 */
async function haltNow(taf, redraw) {
  const m = haltOf(taf), session = watch.get();
  if (m.busy || !session) return;
  m.busy = true;
  m.notHalted = undefined;
  redraw();
  const r = await cloudSend({ fetch, base: hosts.cloud, session, method: "POST", path: haltPath(taf), body: {}, lang, timeZone }).catch(() => ({ status: 0 }));
  if (await watch.read(r.status, session.token)) return;
  const read = r.status >= 200 && r.status < 300 ? readHalt(r.data) : undefined;
  if (!read) {
    m.notHalted = w(taf ? "taf.halt.not_halted" : "taf.halt.not_halted_all", { why: notTakenWhy(r, w) });
    m.busy = false;
    return redraw();
  }
  m.halt = read;
  await loadSide();
  m.busy = false;
  redraw();
  followHalt(taf, redraw);
}

/** While it's halting: read again every 2 seconds, at most 60 times. One follow at a time for each halt. */
async function followHalt(taf, redraw) {
  const m = haltOf(taf);
  if (m.following) return;
  m.following = true;
  for (let i = 0; i < FOLLOW.times && m.halt?.state === "halting" && watch.get(); i++) {
    await new Promise((done) => setTimeout(done, FOLLOW.every));
    await readHaltOf(taf);
    redraw();
  }
  m.following = false;
}

/** A halt's sheet opened: where it stands read when it shows, then followed while it's halting, as the Mac's `HaltView`. */
async function openHalt(taf, redraw, focus) {
  const m = haltOf(taf);
  m.open = true;
  m.info = false;
  redraw();
  document.getElementById(focus)?.focus();
  await readHaltOf(taf);
  if (!m.open) return;
  redraw();
  followHalt(taf, redraw);
}
/**
 * A halt's redraw that keeps focus where it was, by id; when its button went (Halt now once halting), on Halt again, else
 * Done, so the keyboard stays in the sheet and Escape still closes it.
 */
const haltRedraw = (redraw) => () => {
  const a = document.activeElement, id = a?.id, inSheet = a === document.body || Boolean(a?.closest?.(".sheet.halt"));
  redraw();
  const el = id ? document.getElementById(id) : null;
  if (el) el.focus();
  else if (inSheet && document.querySelector(".sheet.halt")) (document.getElementById("halt-again") ?? document.getElementById("halt-done"))?.focus();
};
const haltSheetActions = (taf, redraw, back) => ({
  halt: () => haltNow(taf, redraw),
  info: () => { const m = haltOf(taf); m.info = !m.info; redraw(); document.getElementById("halt-info")?.focus(); },
  close: () => { haltOf(taf).open = false; redraw(); document.getElementById(back)?.focus(); },
});
const sideActions = {
  overview: () => showHome(),
  screen: { needsYou: () => showBrief(), record: () => showRecord(), calendar: () => showCalendar(), usage: () => showUsage(), connectApps: () => showApps() },
  taf: (t) => showChat({ id: t.id, name: t.name }),
  // + New, as the iPad's `startNewTaf`: every ready-made job where tafs cloud sends the gallery; without it, Coach.
  newTaf: () => (side.gallery ? openJobs("create") : showChat(null, { fresh: true })),
  // Explore jobs and See all jobs: the same gallery to browse, with nothing created until a job is handed to Coach.
  explore: () => openJobs("browse"),
  // A job in the strip: its sheet, over the page open.
  recipe: (id) => {
    const r = galleryRecipes(side.gallery, side.recipes?.labels)?.recipes.find((x) => x.id === id);
    if (!r) return;
    Object.assign(jobs, { open: r, from: document.activeElement?.closest("[id], [data-side-recipe]") });
    drawSide();
    document.getElementById("recipe-close")?.focus();
  },
  coach: () => showChat(null),
  account: () => showSettings(),
  haltAll: () => openHalt(null, haltRedraw(drawSide), "halt-now"),
  haltAllSheet: haltSheetActions(null, haltRedraw(drawSide), "side-halt-all"),
};

/**
 * The jobs over the page open, as the iPad's sheets: + New's gallery or Explore's (`mode`), and a job's sheet (`open`),
 * from the gallery or the strip. `from` is the element focus goes back to once they close.
 */
const jobs = { mode: undefined, open: undefined, picked: undefined, from: undefined };

function openJobs(mode) {
  Object.assign(jobs, { mode, open: undefined, picked: undefined, from: document.activeElement });
  drawSide();
  document.getElementById("gallery-close")?.focus();
}

/** Everything closed: focus back where it opened from. */
function closeJobs() {
  const from = jobs.from;
  Object.assign(jobs, { mode: undefined, open: undefined, picked: undefined, from: undefined });
  drawSide();
  const id = from?.id, recipe = from?.getAttribute?.("data-side-recipe");
  (id ? document.getElementById(id) : recipe ? document.querySelector(`[data-side-recipe="${CSS.escape(recipe)}"]`) : null)?.focus();
}

function jobsLayer() {
  if (!side.gallery || (!jobs.mode && !jobs.open)) return [];
  const browse = jobs.mode === "browse";
  const recipes = galleryRecipes(side.gallery, side.recipes?.labels);
  const canHand = mayUseCoach(side.access, side.capabilities);
  // A job's words go in a new conversation's box in Coach, to edit and send: nothing is sent for the person.
  const hand = (say) => { closeJobs(); showChat(null, { fresh: true, draft: say }); };
  const out = [];
  if (jobs.mode) {
    out.push(galleryView({ w, title: galleryTitle(side.gallery, browse), all: side.gallery.words?.all?.trim() || undefined,
      ownWords: galleryOwnWords(side.gallery, jobs.mode === "create", canHand), recipes, picked: jobs.picked,
      onPick: (id) => { jobs.picked = id; drawSide(); document.querySelector(`.gallery-sheet [data-category="${CSS.escape(id ?? "")}"]`)?.focus(); },
      onOpen: (r) => { jobs.open = r; drawSide(); document.getElementById("recipe-close")?.focus(); },
      onOwnWords: () => hand(undefined), onClose: closeJobs }));
  }
  if (jobs.open) {
    const id = jobs.open.id;
    out.push(recipeSheet({ w, recipe: jobs.open, recipes, canHand, sampleLabel: gallerySample(side.gallery),
      buttonWords: jobs.mode ? galleryHand(side.gallery, browse, recipes.labels) : undefined,
      onClose: () => {
        if (!jobs.mode) return closeJobs();
        jobs.open = undefined;
        drawSide();
        document.querySelector(`.gallery-sheet [data-recipe="${CSS.escape(id)}"]`)?.focus();
      },
      onHand: () => hand(jobs.open.say) }));
  }
  return out;
}

/** The sidebar drawn again from what was read; focus stays on the row it was on. */
function drawSide() {
  if (!layout) return;
  side.lists = sidebarLists({ tafs: side.home?.tafs ?? [], held: side.holds, access: side.access, open: chosen?.taf });
  const all = haltOf(null);
  side.haltAll = haltAllShown({ capabilities: side.capabilities, tafs: side.home?.tafs, state: all.halt?.state }) || all.open ? all : undefined;
  const a = document.activeElement, inSide = a && layout.aside.contains(a);
  const key = inSide ? ["id", "data-side-taf", "data-side-hold", "data-side-recipe"].map((k) => [k, a.getAttribute(k)]).find(([, v]) => v) : undefined;
  layout.aside.replaceChildren(...sidebarView({ w, time: shortTime, side, chosen, on: sideActions }));
  // Focus inside the jobs' sheets stays where it was when the sidebar's reads draw them again.
  const inLayer = a && layout.layer.contains(a) ? (a.id ? `#${CSS.escape(a.id)}` : a.dataset.recipe ? `[data-recipe="${CSS.escape(a.dataset.recipe)}"]` : a.dataset.category ? `[data-category="${CSS.escape(a.dataset.category)}"]` : undefined) : undefined;
  layout.layer.replaceChildren(...sidebarLayer({ w, time, side, on: sideActions }), ...jobsLayer());
  if (inLayer) layout.layer.querySelector(inLayer)?.focus();
  if (key) [...layout.aside.querySelectorAll(`[${key[0]}]`)].find((el) => el.getAttribute(key[0]) === key[1])?.focus();
}

// The sidebar's reads: KIFF's account first (a refused read ends the session there), then Home, the held calls and KIFF's
// access, the gallery and the balance together. Read again every minute while signed in; after a Home read that failed,
// again after each of `RETRY_WAITS`, the line at the foot saying so meanwhile.
let sideTimer, sideTries = 0;
const startSide = () => { if (!sideTimer) sideTimer = setInterval(() => loadSide(), 60_000); };
function stopSide() { clearInterval(sideTimer); clearTimeout(sideRetry); sideTimer = undefined; sideRetry = undefined; }
let sideRetry;

/** Reads what the sidebar draws: Home as read (`readHome`'s answer, or `{unreadable}`), or null once the session ended. */
async function loadSide() {
  const session = watch.get();
  if (!session) return null;
  const me = await read({ fetch, base: hosts.kiff, session, keyPair, path: "/v1/me" }).catch(() => ({ status: 0 }));
  if (await watch.read(me.status, session.token)) return null;
  if (me.status === 200) {
    // Who is signed in, as the Mac reads KIFF's `/v1/me`: for a Card's issuer (the account's name) and the share line
    // (never naming the person).
    side.me = readMe(me.data);
    side.account = accountLine(side.me);
    side.capabilities = Array.isArray(me.data?.capabilities) ? me.data.capabilities : undefined;
  }
  const cloud = (path) => cloudGet({ fetch, base: hosts.cloud, session, path, lang, timeZone }).catch(() => ({ status: 0 }));
  const kiff = (path) => read_({ fetch, base: hosts.kiff, session, keyPair, path }).catch(() => ({ status: 0 }));
  const [r, held, access, gallery, balance] = await Promise.all([cloud("/v1/home"), kiff("/v1/me/card-exceptions?status=held"), kiff("/v1/me/access"), cloud("/v1/recipes/gallery"), cloud("/v1/usage/balance")]);
  for (const x of [r, held, access, gallery, balance]) if (await watch.read(x.status, session.token)) return null;
  const home = r.status === 200 ? readHome(r.data) : { unreadable: true };
  clearTimeout(sideRetry);
  if (!home.unreadable) {
    side.home = home;
    side.unreachable = undefined;
    sideTries = 0;
  } else {
    // As the Mac's `Unreachable`: the network's failure says KIFF can't be reached; an answer that was an error, that it
    // couldn't load. The page tries again on its own a few times, then waits for the next read.
    side.unreachable = r.status === 0 ? w("home.cant_reach_kiff") : w("home.couldnt_load_from_kiff");
    const wait = RETRY_WAITS[sideTries++];
    side.retrying = wait !== undefined;
    if (side.retrying) sideRetry = setTimeout(() => loadSide(), wait * 1000);
  }
  if (held.status === 200) {
    const holds = readHolds(held.data);
    if (!holds.unreadable) { side.holds = holds.holds; side.heldRead = true; }
  }
  if (access.status === 200) side.access = readAccess(access.data);
  if (gallery.status === 200) side.gallery = readGallery(gallery.data);
  if (balance.status === 200) side.plan = readPlanLine(balance.data);
  // The jobs tafs cloud lists with no taf: read with each list read that has none, never with tafs; a read that fails
  // keeps what was read. Its line is also the sidebar's, under Your tafs.
  if (side.home?.tafs.length === 0) {
    const rr = await cloud("/v1/recipes");
    if (await watch.read(rr.status, session.token)) return null;
    if (rr.status === 200) side.recipes = readRecipes(rr.data) ?? side.recipes;
  }
  side.noTafsLine = side.recipes?.home?.shown ? homeWords(side.recipes) : undefined;
  // The account's halt, for Halt all, read with the list for whoever manages the Cards; the sidebar draws again once read.
  if (managesCards(side.capabilities)) readHaltOf(null).then(() => drawSide());
  drawSide();
  afterSide?.();
  return home;
}

/** The welcome: tick, then Continue goes to KIFF's page with a fresh trip. */
function signIn(note) {
  let ticked = false;
  const redraw = (n = note) => drawBare(signInView({ w, ticked, note: n, onTick, onContinue }));
  const onTick = (on) => { ticked = on; redraw(); };
  const onContinue = async () => {
    try {
      const version = await termsVersion({ fetch, base: hosts.kiff });
      const trip = await newTrip();
      keepTrip(sessionStorage, trip, version);
      location.assign(authorizeURL(hosts.kiff, trip, hosts.back, lang));
    } catch {
      redraw(w("sign_in.didnt_work"));
    }
  };
  redraw();
}

/** The way back from KIFF's page: the code traded for a view-only session, or the welcome again with why. */
async function signInReturned(back) {
  // KIFF's page said no: a decline says nothing; app sign-in being off says so; anything else says it didn't work.
  if (back.declined === "access_denied") return signIn();
  if (back.declined === "unsupported_client") return signIn(w("sign_in.in_app_not_on"));
  if (back.declined) return signIn(w("sign_in.didnt_work"));
  const r = await exchange({ fetch, kiff: hosts.kiff, body: await tokenBody({ ...back, redirect: hosts.back, keyPair, name }) }).catch(() => ({ error: "offline" }));
  if (r.session) {
    await watch.keep(r.session);
    // The four cards follow, once on this browser, then the first Home (the iPad's celebration, then its cards).
    return drawBare(connectedView({ w, onGo: () => (showsCards(local) ? showCards({ bare: true, done: () => { cardsSeen(local); showHome(); } }) : showHome()) }));
  }
  if (r.error === "terms_outdated") return signIn(w("onboarding.terms_changed"));
  if (r.error === "unsupported_client") return signIn(r.words ?? w("sign_in.in_app_not_on"));
  if (r.error === "offline") return signIn(w("error.offline"));
  signIn(w("sign_in.didnt_work"));
}

// How tafs works (docs/web.md, "How tafs works"): the four cards, after the first sign-in on this browser (the page alone,
// before the first Home) or from How tafs works (beside the sidebar). Skip, or Get started on the last, ends them: `done`.
function showCards({ start = "tafs", bare = false, done }) {
  stopChat();
  let state = cardSteps(start);
  const go = (next) => {
    state = next;
    if (state.finished) return done();
    redraw();
    document.getElementById("onboarding-next")?.focus();
  };
  const redraw = () => {
    const view = onboardingCardsView({ w, state, onNext: () => go(cardAdvance(state)), onForward: () => go(cardForward(state)),
      onBack: () => go(cardBack(state)), onSkip: () => go(cardSkip(state)) });
    if (bare) drawBare(view); else draw(view);
  };
  redraw();
  document.getElementById("onboarding-next")?.focus();
}

/** How tafs works, from the first Home or Account: each card opens where it's chosen, and Back goes where it came from. */
function showHowItWorks(from = showHome) {
  stopChat();
  draw(howTafsWorksView({ w, language: lang, onBack: from,
    onOpen: (page) => showCards({ start: page, done: () => { showHowItWorks(from); document.getElementById(`how-${page}`)?.focus(); } }) }));
  document.getElementById("back")?.focus();
}

// What the Overview keeps (tafs-macos docs/overview.md): the chip chosen and whether every chip shows, each taf's Last
// result once read (once a taf, as the Mac's), and who uses each taf the person manages, read each time it opens.
const overview = { chosen: {}, lastResults: {}, grants: {}, groups: undefined, people: undefined, picked: undefined, sheet: undefined };
let afterSide;

async function showHome() {
  stopChat();
  let left = false;
  stopChat = () => { left = true; afterSide = undefined; };
  choose("overview");
  let home = null;
  const redraw = () => {
    if (left) return;
    refocus(() => draw(...[homeView({ w, home, time: shortTime, held: heldRows(side.holds, home?.tafs ?? []), chosen: overview.chosen,
      lastResult: (t) => overview.lastResults[t.id],
      usedBy: (t) => (side.access[t.agent]?.manage ? usedBy(overview.grants[t.agent], overview.groups, overview.people, w) : undefined),
      onRetry: showHome, onOpen: (t) => showChat({ id: t.id, name: t.name }), onNeedsYou: showNeedsYou,
      onLabel: (id) => { overview.chosen.label = id; redraw(); },
      onMoreLabels: () => { overview.chosen.expanded = true; redraw(); document.querySelector("[data-label]:last-of-type")?.focus(); },
      noTaf: home && !home.unreadable && home.tafs.length === 0 ? noTaf() : undefined }),
    // A job's sheet, over the Overview, while it's open.
    overview.sheet && recipeSheet({ w, recipe: overview.sheet, recipes: side.recipes, canHand: coachable(),
      onClose: closeSheet, onHand: () => { const say = overview.sheet.say; overview.sheet = undefined; showChat(null, { fresh: true, draft: say }); } })]));
  };
  const coachable = () => mayUseCoach(side.access, side.capabilities);
  // A job's words go in a new conversation's box in Coach, to edit and send: nothing is sent for the person.
  const noTaf = () => (side.recipes ? noTafView({ w, recipes: side.recipes, picked: overview.picked, mayUseCoach: coachable(),
    onPick: (id) => { overview.picked = id; redraw(); },
    onOpen: (r) => { overview.sheet = r; redraw(); document.getElementById("recipe-close")?.focus(); },
    onOwnWords: () => showChat(null, { fresh: true }),
    onHowItWorks: () => showHowItWorks(showHome),
    onHandSay: (say) => showChat(null, { fresh: true, draft: say }) }) : undefined);
  const closeSheet = () => {
    const id = overview.sheet?.id;
    overview.sheet = undefined;
    redraw();
    [...document.querySelectorAll("[data-recipe]")].find((el) => el.dataset.recipe === id)?.focus();
  };
  redraw();
  // The sidebar's reads are the Overview's: KIFF's account first, then Home (loadSide); each later read draws it again.
  const read = await loadSide();
  if (!read || left) return;
  home = read;
  lastTafs = home.tafs ?? lastTafs;
  afterSide = () => { if (side.home && side.home !== home) { home = side.home; lastTafs = home.tafs; redraw(); } };
  redraw();
  if (!upgradeAnswered) offerUpgrade(watch.get(), { get isConnected() { return !left; } });
  if (!home.unreadable) { readShares(home, () => left, redraw); readLastResults(home, () => left, redraw); }
}

/** Each listed taf's Last result not read yet, in the list's order: its runs, then its newest run's report. */
async function readLastResults(home, gone, redraw) {
  const session = watch.get();
  const clock = (iso) => time(iso);
  for (const t of home.tafs) {
    if (gone()) return;
    if (overview.lastResults[t.id] !== undefined) continue;
    const r = await cloudGet({ fetch, base: hosts.cloud, session, path: `/v1/tafs/${escaped(t.id)}/runs`, lang, timeZone }).catch(() => ({ status: 0 }));
    if (await watch.read(r.status, session.token)) return;
    const runs = r.status === 200 ? readRuns(r.data) : undefined;
    if (!runs) {
      overview.lastResults[t.id] = w("report.runs_not_loaded", { why: r.status ? w("error.cloud_answered", { status: r.status }) : w("error.offline") });
      redraw();
      continue;
    }
    const latest = latestRun(runs);
    let report;
    if (latest) {
      const rep = await cloudGet({ fetch, base: hosts.cloud, session, path: `/v1/tafs/${escaped(t.id)}/runs/${escaped(latest.session)}`, lang, timeZone }).catch(() => ({ status: 0 }));
      if (await watch.read(rep.status, session.token)) return;
      report = rep.status === 200 ? readReport(rep.data) : undefined;
    }
    overview.lastResults[t.id] = lastResultLine({ latest, newest: runs[0], report, lastRun: t.lastRun }, w, clock);
    redraw();
  }
}

/** Who uses each taf the person manages (KIFF's grants), named from the account's groups and people. One unread shows no line. */
async function readShares(home, gone, redraw, only) {
  const managed = only ?? home.tafs.filter((t) => t.agent && side.access[t.agent]?.manage).map((t) => t.agent);
  if (!managed.length) return;
  const session = watch.get();
  const kiff = (path) => read_({ fetch, base: hosts.kiff, session, keyPair, path }).catch(() => ({ status: 0 }));
  const [g, m] = await Promise.all([kiff("/v1/groups"), kiff("/v1/tenant/members")]);
  for (const x of [g, m]) if (await watch.read(x.status, session.token)) return;
  if (g.status === 200) overview.groups = readGroups(g.data) ?? overview.groups;
  if (m.status === 200) overview.people = readMembers(m.data) ?? overview.people;
  for (const agent of managed) {
    if (gone()) return;
    const r = await kiff(`/v1/agents/${escaped(agent)}/grants`);
    if (await watch.read(r.status, session.token)) return;
    const grants = r.status === 200 ? readGrants(r.data) : undefined;
    if (grants) { overview.grants[agent] = grants; redraw(); }
  }
}

/** Draws again with focus kept where it was in the screen beside the sidebar: by id, else by the row's data key. */
function refocus(render) {
  const a = document.activeElement, inDetail = layout && a && layout.detail.contains(a);
  const key = inDetail ? ["id", "data-taf", "data-label", "data-category", "data-recipe", "data-needs-hold", "data-hold"].map((k) => [k, a.getAttribute(k)]).find(([, v]) => v) : undefined;
  render();
  if (key) [...layout.detail.querySelectorAll(`[${key[0]}]`)].find((el) => el.getAttribute(key[0]) === key[1])?.focus();
}

// What's new on the AI-data consent, answered (Allow or Not now) on this page: not asked again until it's loaded again.
// tafs cloud keeps Not now for the person (`upgrade-seen`), so the next load, or another device, doesn't ask either.
let upgradeAnswered = false;

/**
 * A yes given to an earlier version of the consent's words: what's new, over Home, as the other apps show it at launch.
 * Allow answers the current version and waits for its answer. Not now closes at once, as the iPad's (`notNowAI`), and
 * keeps the yes as it is: tafs cloud keeping it, so no other device asks again, is best effort and never holds the sheet.
 */
async function offerUpgrade(session, home) {
  const ctx = { fetch, base: hosts.cloud, session, lang, timeZone };
  const first = await readUpgrade(ctx).catch(() => undefined);
  // Only over the Home it was read for: one opened since (a chat, Needs you, a sign-out) is left alone.
  if (!first || upgradeAnswered || !home.isConnected) return;
  const state = { screen: first, busy: false, keys: { tabbed: false, lastKey: "" }, note: undefined };
  let dialog = null;
  const close = () => { upgradeAnswered = true; dialog?.remove(); };
  const redraw = () => {
    if (!home.isConnected) return dialog?.remove();
    const focusedID = document.activeElement?.id;
    state.keys.redrawing = true;
    const next = consentView({ screen: state.screen, busy: state.busy, keys: state.keys, onAllow, onNotNow });
    if (state.note) next.append(h("p", { class: "note", role: "alert" }, state.note));
    if (dialog) dialog.replaceWith(next); else root.append(next);
    const target = !dialog ? "consent-not-now" : focusedID === "consent-allow" || focusedID === "consent-not-now" ? focusedID : null;
    dialog = next;
    if (target) document.getElementById(target)?.focus();
    state.keys.redrawing = false;
  };
  // An answer: done, the words again when they changed (409), or a note that it didn't go (and the screen stays).
  const answered = (r, again) => {
    state.busy = false;
    if (!home.isConnected) return dialog?.remove();
    if (r.done) return close();
    if (r.status === 409) {
      if (!again) return close();
      state.screen = again;
      state.note = undefined;
    } else state.note = r.status === 0 ? w("error.offline") : w("error.cloud_answered", { status: r.status });
    redraw();
  };
  async function onAllow() {
    if (state.busy) return;
    state.busy = true;
    redraw();
    const r = await allow(ctx, state.screen.version).catch(() => ({ status: 0 }));
    if (r.status === 401 && (await watch.read(401, session.token))) return;
    answered(r.given ? { done: true } : r, r.upgrade);
  }
  // Not now never traps the person: the sheet closes first, whatever tafs cloud answers or if it can't be reached, and
  // nothing is given. tafs cloud is told it was seen afterwards (`upgrade-seen`, not a consent), so a reload or another
  // device doesn't ask again; if that doesn't reach it, this page still doesn't ask, and the next launch may.
  function onNotNow() {
    if (state.busy) return;
    const version = state.screen.version;
    close();
    upgradeSeen(ctx, version)
      .then((r) => (r.status === 401 ? watch.read(401, session.token) : undefined))
      .catch(() => undefined);
  }
  redraw();
}

let lastTafs = [];

/**
 * Account: the macOS 12 app's page, with what a browser signed in with KIFF has (docs/web.md, "Account"). KIFF's account
 * read signed; AI use from tafs cloud, Withdraw waiting for its answer; Sign out asked first.
 */
async function showSettings() {
  stopChat();
  const session = watch.get();
  const ctx = { fetch, base: hosts.cloud, session, lang, timeZone };
  let me = null, consent, consentNote, consentBusy = false, confirming = false, left = false, brand;
  stopChat = () => { left = true; };
  choose("account");
  const redraw = () => draw(...[
    settingsView({ w, me, device, asksPhone: Boolean(session.asksPhone), language: lang, languages: shippedLanguages, consent, consentNote, consentBusy,
      version: APP.replace(/^web\//, ""), onBack: () => { stopChat(); showHome(); }, onAccount: showKiffAccount, brand, onBrand: () => showBrand(brand), onPair: hosts.pairing ? showPair : undefined, onApps: showApps, onHowItWorks: () => showHowItWorks(showSettings),
      theme: readTheme(local),
      onTheme: (t) => { chooseTheme(local, document.documentElement, t); redraw(); },
      onLanguage: (tag) => { try { localStorage.setItem(LANGUAGE_KEY, tag); } catch {} location.reload(); },
      onConsent: () => showConsentFromSettings(consent.screen, redraw, (row) => { consent = row ?? consent; }),
      onWithdraw: async () => {
        if (consentBusy) return;
        consentBusy = true;
        redraw();
        const r = await withdraw(ctx).catch(() => ({ status: 0 }));
        if (left) return;
        if (r.status === 401 && (await watch.read(401, session.token))) return;
        consentBusy = false;
        // Taken: the row tafs cloud reads after, or, when that read failed, the same row as not given.
        if (r.withdrawn) { consent = r.row ?? { ...consent, given: false }; consentNote = undefined; }
        else consentNote = r.status === 0 ? w("error.offline") : w("error.cloud_answered", { status: r.status });
        redraw();
      },
      onSignOut: () => { confirming = true; redraw(); document.getElementById("sign-out-cancel")?.focus(); } }),
    confirming && signOutConfirmView({ w, device, onCancel: () => { confirming = false; redraw(); document.getElementById("sign-out")?.focus(); }, onConfirm: signOut }),
  ].filter(Boolean));
  redraw();
  const [m, c, b] = await Promise.all([
    read({ fetch, base: hosts.kiff, session, keyPair, path: "/v1/me" }).catch(() => ({ status: 0 })),
    readConsentRow(ctx).catch(() => ({ status: 0 })),
    // Account › Brand's row, as the iPad's `BrandRow`: shown once the read gives its title; a read that fails shows none.
    cloudGetText({ ...ctx, path: "/v1/brand" }).catch(() => ({ status: 0 })),
  ]);
  if (left) return;
  if (await watch.read(m.status, session.token)) return;
  me = m.status === 200 ? readMe(m.data) : null;
  consent = c.row;
  brand = b.status === 200 ? await readBrand(b.text) : undefined;
  if (left) return;
  redraw();
}

/**
 * Account › Brand, read only, as the iPad's `BrandView`: the kit as Settings read it, drawn only as signed (brandkit.js),
 * and its logo once its bytes, read from the signed hash's own path on tafs cloud, hash to it. Changing and signing a kit
 * are a phone's, with Face ID: the page has no edit row.
 */
async function showBrand(brand) {
  stopChat();
  const session = watch.get();
  let left = false, logo;
  stopChat = () => { left = true; };
  choose("account");
  const redraw = () => { if (!left) draw(brandKitView({ w, brand, logo, onBack: () => { stopChat(); showSettings(); } })); };
  redraw();
  const sha = brand.kit?.logo?.sha256, path = logoPath(sha);
  if (!path) return;
  const r = await cloudGetBytes({ fetch, base: hosts.cloud, session, path, lang, timeZone }).catch(() => ({ status: 0 }));
  if (left || (await watch.read(r.status, session.token))) return;
  logo = r.status === 200 ? await logoDataURL(r.bytes, sha) : undefined;
  if (logo) redraw();
}

/**
 * Account › KIFF account, as the iPad's `AccountView` and the Mac's `KiffAccountPage` (docs/web.md, "Account"): KIFF's
 * `/v1/me` signed; Download my data from tafs cloud, a preparing one read again every 5 seconds while the page shows; Delete
 * account says where it's done and sends nothing.
 */
async function showKiffAccount() {
  stopChat();
  const session = watch.get();
  const ctx = { fetch, base: hosts.cloud, session, lang, timeZone };
  const x = { data: undefined, starting: false, fetching: false, why: undefined, deleteAsked: false };
  let me = null, left = false, follow;
  stopChat = () => { left = true; clearTimeout(follow); };
  choose("account");
  const redraw = () => { if (!left) draw(kiffAccountView({ w, me, x, size: (n) => fileSize(n, lang),
    onBack: () => { stopChat(); showSettings(); }, onStart: start, onSave: saveZip,
    onDelete: () => { x.deleteAsked = true; redraw(); document.getElementById("delete-elsewhere")?.focus(); } })); };
  // One read of the download's state: true while the page may read again. A refusal for the session ends it (as every
  // read); one for the right says why under the row and stops reading; a read that only failed keeps what was shown.
  const readState = async () => {
    const r = await cloudGet({ ...ctx, path: DATA_EXPORT_PATH }).catch(() => ({ status: 0 }));
    if (left || (await watch.read(r.status, session.token))) return false;
    if (r.status === 404) x.data = null;
    else if (r.status === 200) x.data = readDataExport(r.data);
    else if (r.status === 403) { x.why = typeof r.data?.words === "string" && r.data.words ? r.data.words : w(refusedKey(403)); return false; }
    return true;
  };
  const keepReading = () => {
    clearTimeout(follow);
    if (left || x.data?.status !== "preparing") return;
    follow = setTimeout(async () => { if (await readState()) { redraw(); keepReading(); } else redraw(); }, DATA_EXPORT_POLL_MS);
  };
  // Start, the person's own click: this browser's read proof for planque's `export/mine` and nothing else (an admin's
  // whole-account export is started in tafs on their phone or computer, so the page draws no Start for them).
  async function start() {
    if (x.starting || !me || me.exportsAccount) return;
    x.starting = true;
    x.why = undefined;
    redraw();
    const mine = await readProof({ base: hosts.planque, tenant: session.tenant, path: exportMinePath(session.tenant), keyPair, deviceId: me.deviceId }).catch(() => undefined);
    if (left) return;
    const r = await cloudSend({ ...ctx, method: "POST", path: DATA_EXPORT_PATH, body: startBody(mine) }).catch(() => ({ status: 0 }));
    if (left || (await watch.read(r.status, session.token))) return;
    x.starting = false;
    if (r.status === 200) x.data = readDataExport(r.data);
    else if (r.status === 404) x.data = null;
    else if (r.status === 0) {
      // It may have reached tafs cloud: its state says. Preparing shows as preparing; otherwise it didn't reach it.
      if (!(await readState())) return redraw();
      if (x.data?.status !== "preparing") x.why = w("error.offline");
    } else x.why = typeof r.data?.words === "string" && r.data.words ? r.data.words : w(refusedKey(r.status));
    redraw();
    keepReading();
  }
  // Save: a fresh read for a fresh one-minute link, and the zip from that link alone, never an earlier one.
  async function saveZip() {
    if (x.fetching) return;
    x.fetching = true;
    x.why = undefined;
    redraw();
    const r = await cloudGet({ ...ctx, path: DATA_EXPORT_PATH }).catch(() => ({ status: 0 }));
    if (left || (await watch.read(r.status, session.token))) return;
    x.fetching = false;
    if (r.status !== 200) {
      x.why = typeof r.data?.words === "string" && r.data.words ? r.data.words : w(tapFailedKey(r.status === 404 ? -1 : r.status));
      return redraw();
    }
    x.data = readDataExport(r.data);
    if (x.data.status === "ready") {
      const a = Object.assign(document.createElement("a"), { href: x.data.url, download: exportFileName(x.data.at, timeZone), rel: "noopener", hidden: true });
      document.body.append(a);
      a.click();
      a.remove();
    } else x.why = w(x.data.status === "none" ? "export.download_gone" : "export.download_failed");
    redraw();
    keepReading();
  }
  redraw();
  const m = await read({ fetch, base: hosts.kiff, session, keyPair, path: "/v1/me" }).catch(() => ({ status: 0 }));
  if (left || (await watch.read(m.status, session.token))) return;
  me = m.status === 200 ? readMe(m.data) : null;
  redraw();
  if (await readState()) keepReading();
  redraw();
}

/**
 * Connect apps: tafs cloud's catalog, Yours then Discover. Apps connect through Coach, so a row's button opens Coach's
 * chat with its first message written; Back goes to Account.
 */
async function showApps() {
  stopChat();
  const session = watch.get();
  const ctx = { fetch, base: hosts.cloud, session, lang, timeZone };
  let page = null, note, loading = true, query = "", left = false, asked = 0;
  stopChat = () => { left = true; };
  choose("connectApps");
  const redraw = () => draw(appsView({ w, page, note, loading, query, hasTafs: (side.home?.tafs ?? []).some((t) => t.id),
    onSearch: (q) => { query = q.trim(); page = null; load(); }, onMore: () => load(page?.next), onRetry: () => load(),
    onAsk: (app) => showChat(null, { fresh: true, draft: app ? w("connect.apps.ask_coach_first_message", { app: app.name }) : undefined }) }));
  // Each read answers only the search it was asked for: a newer one wins.
  const load = async (next) => {
    const mine = ++asked;
    loading = true;
    note = undefined;
    redraw();
    const r = await readAppsPage(ctx, { q: query, next }).catch(() => ({ status: 0 }));
    if (left || mine !== asked) return;
    if (r.status === 401 && (await watch.read(401, session.token))) return;
    loading = false;
    if (r.page) page = next && page ? morePage(page, r.page) : r.page;
    else note = r.status === 0 ? w("error.offline") : w("error.cloud_answered", { status: r.status });
    redraw();
  };
  load();
}

/**
 * The Record (docs/web.md, "The Record"), as the Mac's `RecordModel`: the list from its first page, the next page once its
 * end comes into view, and a search once the person pauses typing (or presses Enter), shown in the list's place. A slower,
 * older answer is dropped; a cursor tafs cloud refuses (409, a call made since) starts again from the top.
 */
/**
 * One file saved where the browser saves downloads, as the iPad's share sheet hands one over: its bytes as given, never
 * kept by the page (the link it's read from is let go once the save has started).
 */
function save({ name, type, text }) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * The Calendar (docs/web.md, "The Calendar"), as the Mac's `CalendarModel`: Week first, on today in the account's zone.
 * One read covers the six weeks of the month card around the day shown, so moving within them reads nothing; a slower
 * answer for days left behind is dropped. The first read names the account's zone: if its today is another day than the
 * browser's, the screen goes there.
 */
async function showCalendar() {
  stopChat();
  choose("calendar");
  const session = watch.get();
  const ctx = { fetch, base: hosts.cloud, session, lang, timeZone };
  const first = todayIn(undefined);
  const m = { mode: "week", selected: first, today: first, page: undefined, state: "loading", why: undefined };
  let left = false, range, zoneRead = false;
  stopChat = () => { left = true; };
  const key = (r) => (r ? `${r.from}|${r.to}` : "");
  const tafs = () => (side.home?.tafs ?? []).filter((t) => t.id);
  const redraw = () => {
    if (left) return;
    const focused = document.activeElement?.id;
    draw(calendarView({ w, m, on, lang, listed: (e) => Boolean(tafOf(e, tafs())) }));
    if (focused) document.getElementById(focused)?.focus();
  };
  const load = async () => {
    const want = rangeOf(m.selected);
    if (!want) return;
    range = want;
    m.state = "loading";
    redraw();
    const r = await cloudGet({ ...ctx, path: calendarPath(want.from, want.to) }).catch(() => ({ status: 0 }));
    if (left || key(range) !== key(want)) return;
    if (r.status === 401 && (await watch.read(401, session.token))) return;
    const page = r.status === 200 ? readCalendarPage(r.data) : undefined;
    if (!page) {
      m.page = undefined;
      m.state = "unread";
      m.why = r.status === 200 ? w("error.ours") : r.status ? refusalWords(r.status, r.data, w) : w("error.offline");
      return redraw();
    }
    m.page = page;
    m.state = "read";
    m.today = todayIn(page.timeZone);
    // The account's today, once: the screen goes there if the person hasn't moved yet.
    if (!zoneRead) {
      zoneRead = true;
      if (m.selected === first && m.today !== first) return show(m.today);
    }
    redraw();
  };
  // Another day: read again only when it's outside the six weeks read.
  const show = (day) => {
    if (!day) return;
    m.selected = day;
    if (key(rangeOf(day)) !== key(range) || m.state === "unread") return load();
    redraw();
  };
  const on = {
    go: show,
    step: (n) => show(step(m.mode, m.selected, n)),
    month: (n) => show(addMonths(n, m.selected)),
    today: () => show(m.today),
    mode: (x) => { m.mode = x; redraw(); },
    retry: () => load(),
    openTaf: (e) => { const t = tafOf(e, tafs()); if (t) sideActions.taf(t); },
  };
  load();
}

/**
 * Plan & usage (docs/web.md, "Plan & usage"), as the Mac's `UsageModel`, read-only: the balance and the period's credits
 * from tafs cloud, and who bills the plan from KIFF, each read on its own, so one that can't be read leaves the others.
 * Another period reads its credits; a slower answer for the period left is dropped.
 */
async function showUsage() {
  stopChat();
  choose("usage");
  const session = watch.get();
  const ctx = { fetch, base: hosts.cloud, session, lang, timeZone };
  let left = false;
  stopChat = () => { left = true; };
  const longDate = (d) => new Intl.DateTimeFormat(lang, { dateStyle: "long", timeZone }).format(new Date(d));
  const why = (r) => (r.status === 200 ? w("error.ours") : r.status ? refusalWords(r.status, r.data, w) : w("error.offline"));
  const x = { balance: undefined, why: undefined, period: "current", credits: undefined, creditsWhy: undefined, billing: undefined, billingWhy: undefined };
  const redraw = () => {
    if (left) return;
    const focused = document.activeElement?.id;
    draw(usageView({ w, x, phone: x.balance ? buysOnPhone(x.balance, managesBilling(side.capabilities)) : false, longDate }));
    if (focused) document.getElementById(focused)?.focus();
  };
  const gone = async (r) => r.status === 401 && (await watch.read(401, session.token));
  const balance = async () => {
    x.why = undefined; x.balance = undefined; redraw();
    const r = await cloudGet({ ...ctx, path: "/v1/usage/balance" }).catch(() => ({ status: 0 }));
    if (left || (await gone(r))) return;
    x.balance = r.status === 200 ? readBalance(r.data) : undefined;
    if (!x.balance) x.why = why(r);
    redraw();
  };
  const credits = async () => {
    const period = x.period;
    x.creditsWhy = undefined; x.credits = undefined; redraw();
    const r = await cloudGet({ ...ctx, path: creditsPath(period) }).catch(() => ({ status: 0 }));
    if (left || period !== x.period || (await gone(r))) return;
    x.credits = r.status === 200 ? readCredits(r.data) : undefined;
    if (!x.credits) x.creditsWhy = why(r);
    redraw();
  };
  // Who bills the plan: KIFF's usage, read with this browser's device key, as every read of KIFF's is.
  const billing = async () => {
    const r = await read_({ fetch, base: hosts.kiff, session, keyPair, path: "/v1/me/usage" }).catch(() => ({ status: 0 }));
    if (left || (await gone(r))) return;
    if (r.status === 200) x.billing = readBilling(r.data);
    else x.billingWhy = why(r);
    redraw();
  };
  x.on = { balance, credits, period: (p) => { if (p !== x.period) { x.period = p; credits(); } } };
  redraw();
  await Promise.all([balance(), credits(), billing()]);
}

async function showRecord() {
  stopChat();
  choose("record");
  const session = watch.get();
  const ctx = { fetch, base: hosts.cloud, session, lang, timeZone };
  const m = { state: "loading", groups: [], filter: "all", taf: undefined, openReads: new Set(), search: "", hint: "", found: undefined, held: undefined, receipt: undefined };
  const reported = new Set();
  const fmt = {
    time: (d) => new Intl.DateTimeFormat(lang, { timeStyle: "medium", timeZone }).format(d),
    dateTime: (d) => new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "medium", timeZone }).format(new Date(d)),
    longDate: (d) => new Intl.DateTimeFormat(lang, { dateStyle: "long", timeZone }).format(new Date(d)),
  };
  const kiffRead = (path) => read_({ fetch, base: hosts.kiff, session, keyPair, path }).catch(() => ({ status: 0 }));
  // KIFF's held calls, for a held line's "no longer waiting": unread, or unreadable, every held line still waits.
  const loadHeld = async (mine) => {
    const r = await kiffRead("/v1/me/card-exceptions?status=held");
    if (r.status === 401 && (await watch.read(401, session.token))) return false;
    if (mine === asked) m.held = r.status === 200 ? heldProposals(r.data) : undefined;
    return true;
  };
  // What the lines acted on, as the Mac's `name`: each listed taf with a hashed line not yet named has its calls read from
  // tafs cloud, and a line is named only by the value whose SHA-256 is KIFF's. Best effort; a newer read drops it.
  const nameLines = async (mine) => {
    const listed = new Set((side.home?.tafs ?? []).map((t) => t.id).filter(Boolean));
    const ids = tafsToName(m.groups.flatMap((g) => g.entries), listed);
    if (!ids.length) return;
    const refs = new Map();
    for (const id of ids) {
      const r = await cloudGet({ ...ctx, path: `/v1/tafs/${escaped(id)}/calls` }).catch(() => ({ status: 0 }));
      for (const [invocation, value] of (r.status === 200 && readCalls(r.data)) || []) refs.set(invocation, value);
    }
    if (mine !== asked || left || !refs.size) return;
    m.groups = await naming(m.groups, refs, sha256);
    if (mine === asked) redraw();
  };
  let left = false, asked = 0, typing, observer;
  stopChat = () => { left = true; clearTimeout(typing); observer?.disconnect(); };
  const why = (r) => (r.status === 200 ? w("error.ours") : r.status ? refusalWords(r.status, r.data, w) : w("error.offline"));
  const read = async (q, cursor) => {
    const r = await cloudGet({ ...ctx, path: recordPath(q, cursor) }).catch(() => ({ status: 0 }));
    if (r.status === 401 && (await watch.read(401, session.token))) return { gone: true };
    const page = r.status === 200 ? readRecordPage(r.data) : undefined;
    return page ? { page } : { status: r.status, why: why(r) };
  };
  const redraw = () => {
    if (left) return;
    // Typing goes on through a redraw: the box keeps its focus and its caret.
    const box = document.activeElement?.id === "record-search" && !m.case && !m.receipt ? document.activeElement : null;
    const caret = box ? [box.selectionStart, box.selectionEnd] : null;
    const tafs = (side.home?.tafs ?? []).filter((t) => t.id);
    // Export receipts for whoever sees every taf's Record (KIFF's access), as the iPad's `seesEveryTaf`.
    if (seesEveryTaf(tafs, side.access)) m.export ??= { open: false, preparing: false, missing: 0, why: undefined };
    else m.export = undefined;
    draw(recordView({ w, m, tafs, lang, timeZone, now: new Date(), on, device, fmt }));
    if (caret) { const again = document.getElementById("record-search"); again?.focus(); again?.setSelectionRange(...caret); }
    // An open sheet keeps the focus inside it, as a dialog does: the receipt's over the case's.
    if (m.receipt) { if (!document.querySelector(".record-receipt")?.contains(document.activeElement)) document.getElementById("receipt-done")?.focus(); }
    else if (m.case && !document.querySelector(".record-case")?.contains(document.activeElement)) document.getElementById("case-done")?.focus();
    observer?.disconnect();
    const end = document.getElementById("record-continue");
    if (end && !m.found) { observer = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting)) more(); }); observer.observe(end); }
  };
  const shownPage = (page) => {
    if (page.hint) m.hint = page.hint;
    m.noneWords = pageIsEmpty(page) && !m.groups.length ? page.noneWords : undefined;
    m.endWords = page.nextCursor ? undefined : page.endWords;
    m.cursor = page.nextCursor;
    m.state = "loaded";
  };
  const load = async () => {
    const mine = ++asked;
    const r = await read("");
    if (left || r.gone || mine !== asked) return;
    if (r.page) { m.groups = shown(r.page); shownPage(r.page); m.held = undefined; } else { m.state = "unread"; m.why = r.why; }
    redraw();
    if (!r.page || !(await loadHeld(mine)) || left || mine !== asked) return;
    redraw();
    nameLines(mine);
  };
  let continuing = false;
  const more = async () => {
    if (!m.cursor || continuing) return;
    continuing = true;
    const mine = asked;
    const r = await read("", m.cursor);
    continuing = false;
    if (left || r.gone || mine !== asked) return;
    if (r.status === 409) return load();
    if (r.page) { m.groups = merged(m.groups, r.page); shownPage(r.page); } else { m.state = "unread"; m.why = r.why; }
    redraw();
    if (r.page) nameLines(mine);
  };
  // A search, as the Mac's `find`: its words are the search's as soon as it starts; More reads its next page.
  const find = async (words, again = false) => {
    const q = words.trim();
    if (!q) { m.found = undefined; return redraw(); }
    const current = m.found?.q === q ? m.found : undefined;
    if (again && (!current || current.loading || !current.pages.at(-1)?.nextCursor)) return;
    const started = again ? current : { q, pages: [] };
    m.found = { ...started, loading: true, error: undefined };
    redraw();
    const r = await read(q, again ? current.pages.at(-1).nextCursor : undefined);
    if (left || r.gone || m.found?.q !== q) return;
    if (again && r.status === 409) return find(q);
    m.found = r.page ? { q, pages: [...(again ? m.found.pages : []), r.page], loading: false } : { ...m.found, loading: false, error: r.why };
    if (r.page?.hint.trim()) m.hint = r.page.hint;
    redraw();
  };
  // A line's sheet, from the list, a search or a case's step; focus goes back to the line it opened from.
  const receipts = receiptActions({
    get: () => m.receipt, set: (r) => { m.receipt = r; }, redraw, gone: () => left, session, ctx, why, reported,
    afterReport: () => loadSide(),
    refocus: (id) => {
      const sel = m.case ? ".record-case" : "main";
      [...document.querySelectorAll(`${sel} [data-entry] button.step-open, ${sel} button.record-row`)]
        .find((b) => (b.dataset.entry ?? b.closest("[data-entry]")?.dataset.entry) === id)?.focus();
    },
  });
  const on = {
    // The box as the person types, as the iPad's `recordQueryTyped`: searched once they pause; an emptied box shows the
    // list again at once.
    typed: (value) => {
      m.search = value;
      clearTimeout(typing);
      const q = value.trim();
      if (!q) { if (m.found) { m.found = undefined; redraw(); } return; }
      typing = setTimeout(() => { if (m.found?.q !== q) find(q); }, TYPING_PAUSE);
    },
    submitted: () => { clearTimeout(typing); find(m.search); },
    exportOpen: () => { if (m.export && !m.export.preparing) { m.export.open = !m.export.open; redraw(); } },
    // One range's export, as the iPad's `export`: its two files saved once read (tafs cloud's answer as sent, and its
    // CSV), with how many calls have no receipt yet; else why, in tafs cloud's words or the status's.
    exportDays: async (count) => {
      const x = m.export;
      if (!x || x.preparing) return;
      const { from, to } = exportRange(count, new Date(), timeZone);
      Object.assign(x, { preparing: true, why: undefined, missing: 0 });
      redraw();
      const r = await cloudGetText({ ...ctx, path: exportPath(from, to) }).catch(() => ({ status: 0 }));
      if (left || m.export !== x) return;
      if (r.status === 401 && (await watch.read(401, session.token))) return;
      const got = r.status === 200 ? readExport(r.text, from, to) : undefined;
      x.preparing = false;
      if (got) {
        Object.assign(x, { open: false, missing: got.missing });
        for (const f of got.files) save(f);
      } else x.why = why(r);
      redraw();
      document.getElementById("export-open")?.focus();
    },
    taf: (id) => { m.taf = id; redraw(); },
    filter: (id) => { m.filter = id; redraw(); },
    reads: (day) => { if (m.openReads.has(day)) m.openReads.delete(day); else m.openReads.add(day); redraw(); },
    retry: () => { m.state = "loading"; redraw(); load(); },
    more: () => find(m.found?.q ?? "", true),
    // One case from a search, as the Mac's `open(case:)`: its steps once read; a sheet closed or moved meanwhile takes
    // nothing. Closing it puts focus back on the link that opened it.
    openCase: async (about) => {
      if (!about.trim()) return;
      m.case = { about };
      redraw();
      document.getElementById("case-done")?.focus();
      const r = await cloudGet({ ...ctx, path: casePath(about, escaped) }).catch(() => ({ status: 0 }));
      if (left || m.case?.about !== about) return;
      if (r.status === 401 && (await watch.read(401, session.token))) return;
      const read = r.status === 200 ? readCase(r.data) : undefined;
      m.case = read ? { about, read } : { about, error: why(r) };
      redraw();
    },
    ...receipts,
    openTaf: (taf) => { m.receipt = undefined; m.case = undefined; sideActions.taf(taf); },
    closeCase: () => {
      const about = m.case?.about;
      m.case = undefined;
      redraw();
      [...document.querySelectorAll(".record-step .about")].find((b) => b.dataset.about === about)?.focus();
    },
  };
  redraw();
  load();
}

/**
 * A call's sheet, the Record's and a taf's Activity's (the Mac's `openReceipt`): the line at once; KIFF's receipt, read and
 * checked in this browser, for one that has one; Copy; and "Report this payment". `get` and `set` hold the open sheet,
 * `gone()` says the page has moved on, `reported` keeps the lines reported this visit, `afterReport` runs once one is, and
 * `refocus(id)` puts the focus back on the line the sheet opened from.
 */
function receiptActions({ get, set, redraw, gone, session, ctx, why, reported, afterReport, refocus }) {
  const on = {
    openReceipt: (e) => {
      set({ entry: e, opener: e.id, report: reported.has(e.id) ? "done" : undefined });
      redraw();
      document.getElementById("receipt-done")?.focus();
      if (e.receipt) on.loadReceipt();
    },
    // KIFF's receipt as it wrote it (`GET /v1/receipts/{trace_id}`, a signed read), checked in this browser over its bytes.
    // A sheet closed or moved meanwhile takes nothing.
    loadReceipt: async () => {
      const r0 = get();
      if (!r0?.entry.receipt) return;
      const e = r0.entry;
      set({ ...r0, text: undefined, steps: undefined, check: undefined, mismatch: undefined, error: undefined });
      redraw();
      const r = await readBytes({ fetch, base: hosts.kiff, session, keyPair, path: `/v1/receipts/${escaped(e.receipt.traceId)}` }).catch(() => ({ status: 0 }));
      if (gone() || get()?.entry.id !== e.id) return;
      if (r.status === 401 && (await watch.read(401, session.token))) return;
      if (r.status !== 200) {
        let data = null;
        try { data = JSON.parse(new TextDecoder().decode(r.bytes)); } catch { data = null; }
        set({ ...get(), error: why({ status: r.status, data }) });
        return redraw();
      }
      const steps = receiptSteps(r.bytes);
      const check = await checkReceipt(r.bytes, { sha256, expected: hosts.receiptSigner ?? KIFF_SIGNER });
      const mismatch = check.verified ? await mismatchKey(steps, e, (value, hash) => isOn(value, hash, sha256)) : undefined;
      if (gone() || get()?.entry.id !== e.id) return;
      let text;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(r.bytes); } catch { text = undefined; }
      set({ ...get(), text, steps, check, mismatch });
      redraw();
    },
    copyReceipt: () => { if (get()?.text !== undefined) navigator.clipboard?.writeText(get().text).catch(() => {}); },
    // "Report this payment", as the Mac's `report`: one click, no note, nothing signed (it only takes authority away). Once
    // tafs cloud answers, the button is gone and `afterReport` runs; a failure says nothing changed.
    report: async () => {
      const r0 = get();
      const e = r0?.entry;
      if (!e || r0.report === "sending" || r0.report === "done" || !e.report?.traceId) return;
      set({ ...r0, report: "sending" });
      redraw();
      const r = await cloudSend({ ...ctx, method: "POST", path: `/v1/record/${escaped(e.report.traceId)}/report` }).catch(() => ({ status: 0 }));
      if (r.status === 401 && (await watch.read(401, session.token))) return;
      const done = r.status >= 200 && r.status < 300;
      if (done) reported.add(e.id);
      if (gone() || get()?.entry.id !== e.id) return;
      set({ ...get(), report: done ? "done" : "failed" });
      redraw();
      if (done) afterReport?.();
    },
    closeReceipt: () => {
      const id = get()?.opener;
      set(undefined);
      redraw();
      refocus?.(id);
    },
  };
  return on;
}

/** The consent's screen from Account's AI use row: Allow gives it to the version read; Not now closes it. */
function showConsentFromSettings(screen, redraw, keep) {
  const session = watch.get();
  const ctx = { fetch, base: hosts.cloud, session, lang, timeZone };
  const state = { screen, busy: false, keys: { tabbed: false, lastKey: "" } };
  let dialog = null;
  const close = () => { dialog?.remove(); document.getElementById("consent-open")?.focus(); };
  const draw1 = () => {
    state.keys.redrawing = true;
    const next = consentView({ screen: state.screen, busy: state.busy, keys: state.keys, onNotNow: () => { if (!state.busy) close(); }, onAllow });
    const focusedID = document.activeElement?.id;
    if (dialog) dialog.replaceWith(next); else root.append(next);
    const target = !dialog ? "consent-not-now" : focusedID === "consent-allow" || focusedID === "consent-not-now" ? focusedID : null;
    dialog = next;
    if (target) document.getElementById(target)?.focus();
    state.keys.redrawing = false;
  };
  async function onAllow() {
    if (state.busy) return;
    state.busy = true;
    draw1();
    const r = await allow(ctx, state.screen.version).catch(() => ({ status: 0 }));
    if (!dialog?.isConnected) return;
    if (r.status === 401 && (await watch.read(401, session.token))) return;
    state.busy = false;
    if (r.given) {
      const again = await readConsentRow(ctx).catch(() => ({}));
      keep(again.row ?? { given: true, screen: state.screen, words: { title: state.screen.title, given: "", withdraw: "" } });
      dialog.remove();
      return redraw();
    }
    if (r.status === 409 && r.screen) { state.screen = r.screen; dialog.remove(); dialog = null; state.keys = { tabbed: false, lastKey: "" }; return draw1(); }
    dialog.remove();
    dialog = null;
    redraw();
  }
  draw1();
}

/**
 * Needs you: KIFF's held calls, read again after every refusal (KIFF's list is the truth, not the screen's), with each
 * card's time left drawn every second. Refuse asks first, then the device key signs it.
 */
/**
 * Your brief, the sidebar's first screen as the iPad's (`HomeSplitView` › `BriefView`): `GET /v1/brief`, drawn when tafs
 * cloud serves one; without one (or one that doesn't read), Needs you, as the iPad's fallback. An answer opens where it
 * lives (`briefDestination`); Later puts a decision off to the next brief (`POST /v1/brief/decisions/{id}/later`); the next
 * move opens Coach with its words for someone who may use Coach. Nothing is signed or approved from here.
 */
async function showBrief() {
  stopChat();
  choose("needsYou");
  const session = watch.get();
  const ctx = { fetch, base: hosts.cloud, session, lang, timeZone };
  let left = false;
  stopChat = () => { left = true; };
  const shared = { title: w("brief.title"), decisions: w("brief.decisions"), done: w("brief.done"), nextMove: w("brief.next_move"),
    recommends: w("brief.recommends"), meanwhile: w("brief.meanwhile"), urgent: w("brief.urgent") };
  const x = { label: null, setAside: new Set(), busy: new Set(), moveDismissed: false, note: undefined };
  let b;
  const tafOf = (id) => (side.home?.tafs ?? []).find((t) => t.id === id);
  const redraw = () => {
    if (left || !b) return;
    const focused = document.activeElement?.id;
    x.mayCoach = mayUseCoach(side.access, side.capabilities);
    draw(briefView({ w, b, x, tafOf, on }));
    if (focused) document.getElementById(focused)?.focus();
  };
  const read = async () => {
    const r = await cloudGet({ ...ctx, path: briefPath(x.label) }).catch(() => ({ status: 0 }));
    if (left) return false;
    // The session ended at KIFF: the welcome is drawn, and nothing of this page is drawn behind it (null, not false).
    if (r.status === 401 && (await watch.read(401, session.token))) return null;
    const read = r.status === 200 ? readBrief(r.data, shared) : undefined;
    // The sidebar's row takes the brief's word (or loses it), drawn again only when it changes.
    const tab = read?.words.title;
    if (side.briefTab !== tab) { side.briefTab = tab; drawSide(); }
    if (!read) return false;
    b = read;
    redraw();
    return true;
  };
  const on = {
    label: async (id) => { x.label = id; x.setAside = new Set(); await read(); },
    answer: (d) => {
      const to = briefDestination(d);
      if (to.taf) { const t = tafOf(to.taf); if (t) return sideActions.taf(t); return showNeedsYou(); }
      return to.screen === "connectApps" ? showApps() : showNeedsYou();
    },
    later: async (d) => {
      if (d.urgent || !d.later) return;
      x.busy.add(d.id); x.note = undefined; redraw();
      const r = await cloudSend({ ...ctx, method: "POST", path: `/v1/brief/decisions/${escaped(d.id)}/later`, body: {} }).catch(() => ({ status: 0 }));
      if (left) return;
      if (r.status === 401 && (await watch.read(401, session.token))) return;
      x.busy.delete(d.id);
      // Set aside only once tafs cloud has moved it; else it stays, to answer or try again.
      if (r.status === 200) x.setAside.add(d.id);
      else x.note = r.status ? refusalWords(r.status, r.data, w) : w("error.offline");
      redraw();
    },
    startMove: (move) => { x.moveDismissed = true; showChat(null, { fresh: true, draft: move.words }); },
    dismissMove: () => { x.moveDismissed = true; redraw(); },
    needsYou: () => showNeedsYou(),
  };
  // No brief, or one that doesn't read: Needs you, as the iPad's fallback. A session that ended draws nothing more here.
  if ((await read()) === false && !left) showNeedsYou();
}

async function showNeedsYou() {
  stopChat();
  choose("needsYou");
  const session = watch.get();
  let list = null, home, note, confirming = null, clearing = null, tick, deviceId;
  const stepNotes = {}, stepBusy = {}, coachBusy = {}, handNotes = {};
  // Your turn, a held send and Sign in again: planque's routes, signed by this browser's device key with KIFF's device id.
  const planqueArgs = (route) => ({ fetch, base: hosts.planque, session, keyPair, deviceId, route });
  const handWhy = (r) => r.error === "window_required" || r.status === 403 ? w("approval.device_can_not_approve_approve")
    : r.changed ? w("error.changed") : r.status ? w("error.connection_answered", { status: r.status }) : w("error.offline");
  // One at a time. The tab is made on the click (no blocker stops it), with no opener; it's given planque's view only when
  // that view is on planque's own origin, and closed when there's none.
  // `what`: the button's own words, for a tab the browser didn't open on a Your turn row.
  const openHand = async (key, route, what) => {
    if (Object.keys(coachBusy).some((k) => k.startsWith("turn|") || k.startsWith("sign|"))) return;
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    coachBusy[key] = true;
    delete handNotes[key];
    redraw();
    const r = await openView(planqueArgs(route)).catch(() => ({ status: 0 }));
    delete coachBusy[key];
    if (r.view && tab) tab.location.replace(r.view);
    else tab?.close();
    if (r.view && !tab) handNotes[key] = route.kind === "sign_in" ? w("connect.sign_in_view.not_opened", { why: "" }).trim() : w("common.didnt_go_through", { what, why: "" }).trim();
    // A sign-in's view off planque's own address says so, in the line Android uses for it.
    else if (r.changed && route.kind === "sign_in") handNotes[key] = w("connect.sign_in_view.wrong_address");
    else if (!r.view && !r.gone) handNotes[key] = handWhy(r);
    // Gone, or changed: Home is read again, so what's shown is how it is now.
    if (r.gone || r.changed) return read();
    redraw();
  };
  const declineHand = async (t) => {
    const key = "turn|" + t.hand;
    if (Object.keys(coachBusy).some((k) => k.startsWith("turn|") || k.startsWith("sign|"))) return;
    coachBusy[key] = true;
    delete handNotes[key];
    redraw();
    const r = await decline(planqueArgs({ kind: "decline", grant: t.grant, hand: t.hand })).catch(() => ({ status: 0 }));
    delete coachBusy[key];
    if (r.ok) { home.turns = home.turns.filter((x) => x.hand !== t.hand); return read(); }
    handNotes[key] = handWhy(r);
    redraw();
  };
  const cloudCtx = { fetch, base: hosts.cloud, session, lang, timeZone };
  // Set aside: one of Coach's waiting chats, or every one ("*"); Home is read again after it, and a refusal says why.
  const putAside = async (key, session_) => {
    if (coachBusy[key] || coachBusy["*"]) return;
    coachBusy[key] = true;
    redraw();
    const r = await setAside(cloudSend, cloudCtx, session_).catch(() => ({ status: 0 }));
    delete coachBusy[key];
    if (r.status === 401 && (await watch.read(401, session.token))) return;
    note = r.ok ? undefined : r.status ? w("error.cloud_answered", { status: r.status }) : w("error.offline");
    read();
  };
  const onBack = () => { stopChat(); showHome(); };
  const redraw = () => draw(...[
    needsYouView({ w, list, home, tafs: lastTafs, note,
      onOpenCoach: () => showChat(null), onOpenTaf: (r) => showChat({ id: r.taf.id, name: r.taf.name }), onApps: () => showApps(),
      coachBusy, onSetAside: (c) => putAside(c.session, c.session), handNotes,
      onTurnOpen: deviceId ? (t) => openHand("turn|" + t.hand, { kind: "view", grant: t.grant, hand: t.hand }, t.words.open) : undefined,
      onTurnDecline: deviceId ? declineHand : undefined,
      onSignInOpen: deviceId ? (s) => openHand(`sign|${s.grant}/${s.site}`, { kind: "sign_in", grant: s.grant }) : undefined,
      onWhy: (s) => { s.why = true; redraw(); },
      onSignInAnswer: async (s) => {
        const key = `${s.grant}/${s.site}`;
        if (coachBusy[key]) return;
        coachBusy[key] = true;
        redraw();
        const r = await answerSignIn(cloudSend, cloudCtx, s).catch(() => ({ status: 0 }));
        delete coachBusy[key];
        if (r.status === 401 && (await watch.read(401, session.token))) return;
        note = r.ok ? undefined : r.status ? w("error.cloud_answered", { status: r.status }) : w("error.offline");
        read();
      },
      onSetAllAside: (clear) => { clearing = clear; redraw(); document.getElementById("set-all-no")?.focus(); },
      stepNotes, stepBusy, onStep: async (step, answer) => {
        // One answer at a time per step; KIFF's list (Home) is read again after it.
        if (stepBusy[step.handoff]) return;
        stepBusy[step.handoff] = true;
        delete stepNotes[step.handoff];
        redraw();
        const r = await answerStep({ fetch, base: hosts.kiff, session, keyPair, read: read_, step, answer }).catch(() => ({ status: 0 }));
        delete stepBusy[step.handoff];
        if (r.status === 401 && (await watch.read(401, session.token))) return;
        if (!r.ok && !r.gone) stepNotes[step.handoff] = r.status ? w("error.kiff_answered", { status: r.status }) : w("error.offline");
        read();
      }, device, asksPhone: Boolean(session.asksPhone), asks, lineOf: (st) => askLine(st, w), onBack, onPair: hosts.pairing ? showPair : undefined,
      onRefuse: (hold) => { confirming = hold; redraw(); }, onAsk: ask, onCancelAsk: cancel }),
    clearing && setAllAsideConfirmView({ clear: clearing, onCancel: () => { clearing = null; redraw(); document.getElementById("set-all-aside")?.focus(); },
      onConfirm: () => { clearing = null; putAside("*", undefined); } }),
    confirming && refuseConfirmView({ w, hold: confirming, onCancel: () => { confirming = null; redraw(); }, onConfirm: async () => {
      const hold = confirming;
      confirming = null;
      const r = await refuse({ fetch, base: hosts.kiff, session, keyPair, hold }).catch(() => ({ status: 0 }));
      if (!r.ok && (await watch.read(r.status, session.token))) return;
      // A refusal KIFF doesn't take stays on the card with KIFF's reason, and the call stays listed.
      note = r.ok ? undefined : r.words ?? w("needs_you.answer_not_taken");
      read();
    } }),
  ].filter(Boolean));
  // The asks this browser made, by hold: each read again every 2 seconds while it waits (to its end and 30 s past it).
  const asks = {};
  const ask = async (hold) => {
    // One ask at a time: a second click while this one is on its way, or while any ask waits, sends nothing.
    if (Object.values(asks).some((s) => s?.kind === "sending" || s?.kind === "waiting")) return;
    asks[hold.id] = { kind: "sending" };
    redraw();
    const r = await sendAsk({ fetch, base: hosts.kiff, session, keyPair, body: approveOnceAsk(KIFF_PUBLIC, hold.id) }).catch(() => ({ refused: "offline" }));
    if (r.status === 401 && (await watch.read(401, session.token))) return;
    asks[hold.id] = askState(r);
    redraw();
    follow(hold);
  };
  const follow = async (hold) => {
    while (!left && asks[hold.id]?.kind === "waiting") {
      await new Promise((r) => setTimeout(r, 2000));
      const st = asks[hold.id];
      if (left || st?.kind !== "waiting") return;
      const c = await checkAsk({ fetch, base: hosts.kiff, session, ask: st.ask }).catch(() => ({ status: 0 }));
      if (c.ask) asks[hold.id] = askState({ ask: c.ask });
      else if (Date.parse(st.ask.expiresAt) + 30_000 < Date.now()) asks[hold.id] = { kind: "no_answer", phone: st.phone };
      if (asks[hold.id].kind === "done") return read();
      redraw();
    }
  };
  const cancel = async (hold) => {
    const st = asks[hold.id];
    if (st?.ask) await cancelAsk({ fetch, base: hosts.kiff, session, keyPair, ask: st.ask }).catch(() => false);
    asks[hold.id] = { kind: "cancelled" };
    redraw();
  };
  let left = false;
  // KIFF's held calls and Home's parts, read together; Home that doesn't read leaves its parts out, never the held calls.
  const read = async () => {
    const [r, hm, me] = await Promise.all([
      read_({ fetch, base: hosts.kiff, session, keyPair, path: "/v1/me/card-exceptions?status=held" }).catch(() => ({ status: 0 })),
      cloudGet({ fetch, base: hosts.cloud, session, path: "/v1/home?can=reconnect", lang, timeZone }).catch(() => ({ status: 0 })),
      // KIFF's id for this browser's device (planque's `d=`), once: no id, no Open.
      deviceId ? Promise.resolve(null) : read_({ fetch, base: hosts.kiff, session, keyPair, path: "/v1/me" }).catch(() => ({ status: 0 })),
    ]);
    if (await watch.read(r.status, session.token)) return;
    if (await watch.read(hm.status, session.token)) return;
    if (me?.status === 200 && typeof me.data?.device_id === "string" && me.data.device_id) deviceId = me.data.device_id;
    list = r.status === 200 ? readHolds(r.data) : { unreadable: true, why: r.status ? String(r.status) : w("error.offline") };
    home = hm.status === 200 ? needsParts(hm.data) : undefined;
    redraw();
  };
  stopChat = () => { left = true; clearInterval(tick); };
  tick = setInterval(() => {
    for (const el of document.querySelectorAll(".clock[data-expires]")) {
      const left = timeLeft(el.dataset.expires);
      el.textContent = left ? w("needs_you.left", { time: left }) : w("needs_you.expired");
    }
  }, 1000);
  redraw();
  read();
}

let stopChat = () => {};
// Run now, kept by taf for the whole app (the Mac's `RunNowModel`): a page opened again still knows a run is on its way, and
// what tafs cloud said.
const runsNow = new Map();

/**
 * A taf's chat (`taf`), or Coach's (null): read, drawn, and read again at the apps' pace (often while it works or just
 * after a send, every 30 s otherwise) until the person leaves it.
 */
/**
 * A taf's chat, or Coach's. `fresh` opens Coach on a new conversation, as the apps' Ask Coach from Connect apps does: no
 * old thread shown, and the first message starts a chat (`new_chat`), which the page then follows. `draft` is a first
 * message written in the box for the person to change or send; nothing is sent for them.
 */
async function showChat(taf, { draft, fresh = false, improving: improvingTaf } = {}) {
  stopChat();
  choose(taf ? { taf: taf.id } : "coach");
  const session = watch.get();
  const coach = chatClient({ fetch, base: hosts.cloud, session, lang });
  const title = taf ? taf.name : w("coach.title");
  let thread = null, note, sending = false, sentAt = 0, timer, left = false, pendingDraft = draft;
  // Coach's start, asked of the phone on a browser that asks one (tafs-macos#496): the first start's batch, as tafs cloud
  // wrote it (undefined before it's read, false for none to ask), and this page's ask for it while it lasts.
  let startBody, startState, startBusy = false;
  const startWhat = w("coach.start");
  const startArea = () => (!taf && session.asksPhone && startBody ? {
    line: startState ? askLine(startState, w, startWhat) : undefined, busy: startBusy,
    onAsk: () => askToStart(), onCancel: () => cancelStart(),
  } : undefined);
  const readStartAsk = async () => {
    const r = await readSetup({ fetch, base: hosts.cloud, session, lang, app: APP }).catch(() => ({ status: 0 }));
    if (r.status === 401 && (await watch.read(401, session.token))) return null;
    return r.status === 200 ? startAsk(readStart(r.text)) : undefined;
  };
  // tafs cloud's start is read again first, so the phone is asked for the batch it holds now; with Coach started meanwhile,
  // or no pair to ask for, nothing is asked. One ask at a time.
  const askToStart = async () => {
    if (startBusy || startState?.kind === "waiting") return;
    startBusy = true;
    redraw();
    const body = await readStartAsk();
    if (left || body === null) return;
    startBody = body ?? false;
    if (!body) { startBusy = false; startState = undefined; return read(); }
    const r = await sendAsk({ fetch, base: hosts.kiff, session, keyPair, body }).catch(() => ({ refused: "offline" }));
    if (r.status === 401 && (await watch.read(401, session.token))) return;
    startBusy = false;
    startState = askState(r);
    redraw();
    followStart();
  };
  // Read every 2 seconds while it waits (to its end and 30 s past it); once the phone has signed, Coach's chat is read.
  const followStart = async () => {
    while (!left && startState?.kind === "waiting") {
      await new Promise((r) => setTimeout(r, 2000));
      const st = startState;
      if (left || st?.kind !== "waiting") return;
      const c = await checkAsk({ fetch, base: hosts.kiff, session, ask: st.ask }).catch(() => ({ status: 0 }));
      // Cancelled (or asked again) while this read was on its way: its answer is for an ask no longer shown.
      if (left || startState !== st) return;
      if (c.ask) startState = askState({ ask: c.ask });
      else if (Date.parse(st.ask.expiresAt) + 30_000 < Date.now()) startState = { kind: "no_answer", phone: st.phone };
      if (startState.kind === "done") { clearTimeout(timer); return read(); }
      redraw();
    }
  };
  const cancelStart = async () => {
    const st = startState;
    // Off the screen at once, so a read still on its way drops its answer.
    startState = { kind: "sending" };
    redraw();
    if (st?.ask) await cancelAsk({ fetch, base: hosts.kiff, session, keyPair, ask: st.ask }).catch(() => false);
    // Nothing was sent: Start asks again, as on the Mac.
    startState = undefined;
    redraw();
  };
  // Coach's plan shows every step once opened, as the Mac's, for as long as this chat is on show.
  let planOpen = false;
  // A questions card answered here (the Mac's `QuestionsCard` and `CoachModel.answer(_:questions:)`): each card's picks and
  // "Chat about this", kept by its key across every read while this chat is on show; the one card on its way (one answer at
  // a time); and a card's note when its answer didn't reach Coach.
  const asks = new Map(), cardNotes = new Map();
  let answering = null;
  const askOf = (key) => asks.get(key) ?? { sel: noSelection(), chatting: false };
  const questions = {
    state: askOf,
    busy: (key) => answering === key,
    note: (key) => cardNotes.get(key),
    pick: (card, q, value) => { asks.set(card.key, { ...askOf(card.key), sel: pickOption(askOf(card.key).sel, q, value) }); redraw(); },
    own: (card, q) => {
      const sel = toggleOwn(askOf(card.key).sel, q);
      asks.set(card.key, { ...askOf(card.key), sel });
      redraw();
      // Opened: the person writes there next.
      if (sel.ownOpen.includes(q.id)) document.getElementById(`q-${card.key}-${q.id}-words`)?.focus();
    },
    // Kept as it's typed, with no redraw: the field is the person's until they're done. Only the count and Send answers
    // follow it.
    write: (card, q, words) => {
      const sel = writeOwn(askOf(card.key).sel, q, words);
      asks.set(card.key, { ...askOf(card.key), sel });
      const list = card.asked ?? [];
      const count = document.querySelector(`[data-card="${CSS.escape(card.key)}"] .q-count`);
      if (count) count.textContent = w("coach.questions.answered_of", { answered: answeredCount(sel, list), total: list.length });
      const send = document.getElementById(`q-send-${card.key}`);
      if (send) send.disabled = answering === card.key || !answersOf(sel, list);
    },
    chat: (card, on) => {
      asks.set(card.key, { ...askOf(card.key), chatting: on });
      redraw();
      document.getElementById(on ? "message" : `q-chat-${card.key}`)?.focus();
    },
    // `frozen`: the answer a consent refused, sent again after Allow exactly as it was refused.
    send: async (card, frozen) => {
      const answers = frozen ?? answersOf(askOf(card.key).sel, card.asked ?? []);
      if (answering || !answers || card.state !== undefined) return;
      answering = card.key;
      cardNotes.delete(card.key);
      redraw();
      try {
        const answered = await coach.answerQuestion(await coach.coach(), card.id, answers, card.session);
        if (left) return;
        asks.delete(card.key);
        // The run that waited goes on in the chat tafs cloud names: a new conversation becomes it.
        if (view) view = afterSend(view, answered);
        sentAt = Date.now();
      } catch (e) {
        if (await watch.read(e.status, session.token)) return;
        if (left) return;
        if (e.code === "ai_consent_required") {
          // tafs cloud's consent screen says why; the card stays as chosen, and Allow sends it again.
          const screen = await readConsent(ctx).catch(() => undefined);
          if (screen) consent = { screen, retry: () => questions.send(card, answers), keys: { tabbed: false, lastKey: "" } };
          else cardNotes.set(card.key, w("coach.answer_did_not_reach_setup"));
        } else if (e.status !== 409) {
          // A card that no longer waits (409) is read again as it is; anything else, a refusal too, didn't reach Coach.
          cardNotes.set(card.key, w("coach.answer_did_not_reach_setup"));
        }
      }
      answering = null;
      clearTimeout(timer);
      read();
    },
  };
  // A hand-over's See it: the taf's page once the account lists it (the Mac's `listed`), else none.
  const listedTaf = (agent) => {
    const t = agent ? side.home?.tafs?.find((x) => x.agent === agent) : undefined;
    return t ? () => showChat({ id: t.id, name: t.name }) : null;
  };
  // A new version's taf by the name the account lists it under (tafs cloud's id), else none.
  const listedName = (id) => side.home?.tafs?.find((x) => x.id === id)?.name;
  // KIFF's drafts of Cards that Coach's approvals name (`GET /v1/me/agent-drafts/{id}`), read with the session and only
  // read: each once, and again when its approval's answer changes (approved, it reads as signed). One that can't be read
  // is none: the card and Taking shape draw without it.
  const drafts = {};
  const draftsRead = new Map();
  const readDrafts = async () => {
    const cards = readCoachCards(thread?.cards);
    for (const id of draftIDs(cards)) {
      const mark = cards.filter((c) => c.draft === id).map((c) => c.state ?? "").join(",");
      if (draftsRead.get(id) === mark) continue;
      draftsRead.set(id, mark);
      const r = await read_({ fetch, base: hosts.kiff, session, keyPair, path: draftPath(id) }).catch(() => ({ status: 0 }));
      if (left) return;
      if (await watch.read(r.status, session.token)) return;
      const d = r.status === 200 ? readDraft(r.data) : null;
      // Not reached, or tafs-side trouble: read again with the next read of the chat; a refusal or no such draft is final.
      if (d) { drafts[id] = d; redraw(); } else if (r.status === 0 || r.status >= 500) draftsRead.delete(id);
    }
  };
  // planque's list of the account's connections, for the connections Coach's cards name (the Mac's `grants`): read with
  // this browser's device key and KIFF's id for it, when a card names a connection, again when a card's answer changes,
  // and while one of them is on its way (not connected or failed), at most every GRANTS_EVERY_MS. No device id, no read.
  let grants = [], grantsMark, grantsAt = 0, grantsBusy = false, grantsRefused = false, grantDevice;
  const readGrantsNow = async () => {
    const cards = readCoachCards(thread?.cards).filter((c) => c.grant);
    if (!cards.length || grantsBusy || grantDevice === null) return;
    const mark = cards.map((c) => `${c.grant}:${c.state ?? ""}`).join(",");
    const moving = cards.some((c) => { const g = grants.find((x) => x.id === c.grant); return !g || (!g.connected && !g.failed); });
    if (mark === grantsMark && (grantsRefused || !moving || Date.now() - grantsAt < GRANTS_EVERY_MS)) return;
    grantsBusy = true;
    try {
      if (grantDevice === undefined) {
        const me = await read_({ fetch, base: hosts.kiff, session, keyPair, path: "/v1/me" }).catch(() => ({ status: 0 }));
        if (left || (await watch.read(me.status, session.token))) return;
        if (me.status === 200) grantDevice = typeof me.data?.device_id === "string" && me.data.device_id ? me.data.device_id : null;
        if (!grantDevice) return;
      }
      grantsAt = Date.now();
      const r = await planqueGet({ fetch, base: hosts.planque, tenant: session.tenant, path: grantsPath(session.tenant), keyPair, deviceId: grantDevice, timeZone })
        .catch(() => ({ status: 0 }));
      if (left) return;
      // Read, or refused (planque's 4xx: read again only once a card changes, the list standing as it was). Not reached: again.
      grantsRefused = r.status >= 400 && r.status < 500;
      if (r.status === 200) { grants = readPlanqueGrants(r.data); grantsMark = mark; redraw(); } else if (grantsRefused) grantsMark = mark;
    } finally { grantsBusy = false; }
  };
  // Which Coach chat is on show: a new conversation until its first message names one, else the live one.
  let view = !taf && fresh ? FRESH : null;
  // Improve in Coach (the iPad's `improveTaf`): a new Coach chat on this taf, its first message sent to tafs cloud's
  // `POST /v1/tafs/{id}/improve`, which puts the taf's job, Card and latest calls before the words; then it goes on as any.
  let improving = !taf && fresh ? improvingTaf : undefined;
  const improveIntro = () => h("section", { class: "improve-start", id: "improve-start" },
    h("h2", { class: "improve-title" }, w("coach.improve_taf", { taf: improving.name })),
    h("p", { class: "soft improve-line" }, w("coach.improve_line", { name: improving.name })),
    ["coach.improve.how_is_it_going", "coach.improve.why_refused", "coach.improve.cant_find_work"].map((k, i) =>
      h("button", { class: "improve-example", id: `improve-example-${i}`, disabled: sending, onclick: () => onSend(w(k)) }, w(k))));
  // What the person is typing survives every redraw (a read every few seconds): its words, where the caret is, and focus.
  const redraw = () => {
    const box = document.getElementById("message");
    // On a taf's page the box is gone while another tab is open: what was typed waits for the chat to come back.
    const kept = box ? { value: box.value, start: box.selectionStart, end: box.selectionEnd, focused: document.activeElement === box } : page?.kept ?? null;
    const focusedID = document.activeElement?.id;
    // A questions card's own field keeps where its caret was too.
    const caret = document.activeElement?.tagName === "INPUT" ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
    const focusedCard = document.activeElement?.getAttribute?.("data-card");
    if (consent) consent.keys.redrawing = true;
    const chatEl = chatView({ w, title, thread, note, sending, onBack, onSend, onAnswer, start: startArea(), intro: improving ? improveIntro() : undefined, embedded: Boolean(taf), held: taf ? heldHere : undefined,
      coachCards: taf ? undefined : { planOpen, onPlan: () => { planOpen = !planOpen; redraw(); }, openTaf: listedTaf, drafts, grants, tafName: listedName, questions } });
    draw(...[taf ? tafPageDrawn(chatEl) : chatEl, consentDrawn()].filter(Boolean));
    if (taf) watchMore();
    const again = document.getElementById("message");
    if (page) page.kept = !again && kept ? { ...kept, focused: false } : undefined;
    if (focusedID && focusedID !== "message" && !consent) {
      const el = document.getElementById(focusedID);
      el?.focus();
      if (caret && el?.tagName === "INPUT" && caret[0] !== null) el.setSelectionRange(caret[0], caret[1]);
    }
    if (focusedCard) document.querySelector(`[data-card="${CSS.escape(focusedCard)}"]`)?.focus();
    // A call's sheet keeps the focus inside it, as a dialog does, as the Record's.
    if (page?.receipt && !document.querySelector(".record-receipt")?.contains(document.activeElement)) document.getElementById("receipt-done")?.focus();
    if (kept && again && !cleared) {
      again.value = kept.value;
      // As tall as its text, as it was before the redraw.
      again.dispatchEvent(new Event("input"));
      if (kept.focused && !consent) {
        again.focus();
        again.setSelectionRange(kept.start, kept.end);
      }
    }
    cleared = false;
    // A first message written for the person (Connect apps' Ask Coach): in the box on the first draw that has one, theirs
    // to change or send.
    if (pendingDraft && again) {
      again.value = pendingDraft;
      again.dispatchEvent(new Event("input"));
      again.focus();
      again.setSelectionRange(pendingDraft.length, pendingDraft.length);
      pendingDraft = undefined;
    }
    if (consent) {
      // Not now takes focus only when the screen first opens; after that, focus stays where the person put it.
      const target = consent.opened && (focusedID === "consent-allow" || focusedID === "consent-not-now") ? focusedID : consent.opened ? null : "consent-not-now";
      if (target) document.getElementById(target)?.focus();
      consent.opened = true;
      consent.keys.redrawing = false;
    }
  };
  let cleared = false;
  // A held call where the taf made it (the Mac's `TafChatExtras.held`): drawn from Needs you's list, gone once Needs you no
  // longer lists it, and Needs you's line alone until that list is read. It's answered in Needs you.
  const heldHere = (exception) => {
    if (!side.heldRead) return undefined;
    const hold = side.holds.find((x) => x.id === exception);
    return hold ? heldCallCard(w, hold, hold.reasonLines ?? outcomeLine(hold.outcome, w)) : null;
  };
  const onBack = () => { stopChat(); showHome(); };
  // A taf's page around its chat (docs/web.md, "A taf's page"): the tab open, the Card in front, "How this is counted"
  // open, and whether Share was clicked.
  const page = taf ? { tab: "chat", front: undefined, counting: undefined, said: false, kept: undefined, receipt: undefined } : null;
  // A call's sheet from its Activity, the Record's own (`receiptActions`), made on the page's first draw; the calls
  // reported this visit keep their sheet's "Reported".
  let receipts;
  const reportedHere = new Set();
  // The taf's open trial once read (docs/web.md, "A taf's page"), null for none: its chat is then the trial's own.
  let trial;
  // Its Activity as read, when that tab opens (docs/web.md, "A taf's page"); Run now's state is the taf's, for the whole app.
  const act = taf ? { filter: "all", sending: new Set(), get runNow() { return runsNow.get(taf.id); } } : null;
  const tafPath = (rest) => `/v1/tafs/${escaped(taf.id)}${rest}`;
  const why = (r) => (r.status === 200 ? w("error.ours") : r.status ? refusalWords(r.status, r.data, w) : w("error.offline"));
  const signedOut = async (r) => r.status === 401 && (await watch.read(401, session.token));
  let asked = 0, moreBusy = false, observer;
  // Its Setup as read when that tab opens (docs/web.md, "A taf's page"): its whole job from the tafs list, and its setup's view.
  const setup = {};
  let setupAsked = 0;
  const loadSetup = async () => {
    const mine = ++setupAsked;
    // Improve in Coach shows only for someone who may use Coach (the iPad's `mayUseCoach`), as Home's Hand it off.
    setup.mayUseCoach = mayUseCoach(side.access, side.capabilities);
    // This browser's proof for planque's grants read, the one request tafs cloud forwards it to, so its connected apps read.
    const proof = await readProof({ base: hosts.planque, tenant: session.tenant, path: grantsPath(session.tenant), keyPair, deviceId: side.me?.deviceId })
      .catch(() => undefined);
    const [list, view] = await Promise.all([
      cloudGet({ ...ctx, path: "/v1/tafs" }).catch(() => ({ status: 0 })),
      cloudGet({ ...ctx, path: tafPath("/setup"), proof }).catch(() => ({ status: 0 })),
    ]);
    if (left || mine !== setupAsked || (await signedOut(list)) || (await signedOut(view))) return;
    const job = list.status === 200 ? jobOf(list.data, taf.id) : undefined;
    if (job !== undefined) { setup.job = job; setup.jobFailure = undefined; } else setup.jobFailure = why(list);
    if (list.status === 200) setup.row = tafRowOf(list.data, taf.id);
    const read = view.status === 200 ? readTafSetup(view.data) : undefined;
    if (read) { setup.view = read; setup.viewFailure = undefined; } else setup.viewFailure = why(view);
    redraw();
  };
  const loadActivity = async (filter = act.filter) => {
    act.filter = filter;
    const mine = ++asked;
    const r = await cloudGet({ ...ctx, path: tafPath(`/activity?filter=${encodeURIComponent(filter)}`) }).catch(() => ({ status: 0 }));
    if (left || mine !== asked || (await signedOut(r))) return;
    const a = r.status === 200 ? readActivity(r.data) : undefined;
    // A filter that didn't read keeps the calls shown, with why; with none shown, the tab says it couldn't load.
    if (a) { act.activity = a; act.activityFailure = undefined; } else act.activityFailure = why(r);
    redraw();
  };
  // What starts it, once Starts when opens (`GET …/knob`); a read that fails says why, with Try again.
  const loadKnob = async () => {
    const r = await cloudGet({ ...ctx, path: tafPath("/knob") }).catch(() => ({ status: 0 }));
    if (left || (await signedOut(r))) return;
    const k = r.status === 200 ? readKnob(r.data) : undefined;
    if (k) { setup.knob = k; setup.knobFailure = undefined; } else setup.knobFailure = why(r);
    redraw();
  };
  // Every note, once See all opens them (`?all=true`: the shared notes and this person's own).
  const loadNotes = async () => {
    const r = await cloudGet({ ...ctx, path: tafPath("/memory?all=true") }).catch(() => ({ status: 0 }));
    if (left || (await signedOut(r))) return;
    const notes = r.status === 200 ? readNotes(r.data) : undefined;
    if (notes) { setup.notes = notes; setup.notesFailure = undefined; } else setup.notesFailure = why(r);
    redraw();
  };
  // The next page once the list's end shows (`&cursor=`); one that fails says why, and nothing more is asked until Try again.
  const loadMore = async () => {
    const cursor = act.activity?.nextCursor;
    if (moreBusy || !cursor || act.activityFailure) return;
    moreBusy = true;
    const mine = asked;
    const r = await cloudGet({ ...ctx, path: tafPath(`/activity?filter=${encodeURIComponent(act.filter)}&cursor=${encodeURIComponent(cursor)}`) }).catch(() => ({ status: 0 }));
    moreBusy = false;
    if (left || mine !== asked || (await signedOut(r))) return;
    const next = r.status === 200 ? readActivity(r.data) : undefined;
    if (next) act.activity = appendActivity(act.activity, next); else act.activityFailure = why(r);
    redraw();
  };
  const watchMore = () => {
    observer?.disconnect();
    const end = page?.tab === "activity" ? document.getElementById("activity-more") : null;
    if (!end) return;
    observer = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting)) loadMore(); });
    observer.observe(end);
  };
  const loadWork = async () => {
    const r = await cloudGet({ ...ctx, path: tafPath("/work") }).catch(() => ({ status: 0 }));
    if (left || (await signedOut(r))) return;
    const work = r.status === 200 ? readWork(r.data) : undefined;
    if (work) { act.work = work; act.workFailure = undefined; } else act.workFailure = w("work.not_read", { why: why(r) });
    redraw();
  };
  const loadKept = async () => {
    const r = await cloudGet({ ...ctx, path: tafPath("/work/runs?limit=3") }).catch(() => ({ status: 0 }));
    if (left || (await signedOut(r))) return;
    const kept = r.status === 200 ? readRunsPage(r.data) : undefined;
    if (kept) { act.kept = kept; act.keptFailure = undefined; } else act.keptFailure = why(r);
    redraw();
  };
  // Run now (`POST …/run`): it acts within the taf's Card and signs nothing. One click sends one request.
  const runNow = async () => {
    if (runsNow.get(taf.id)?.busy) return;
    runsNow.set(taf.id, { busy: true });
    redraw();
    const r = await cloudSend({ ...ctx, method: "POST", path: tafPath("/run"), body: {} }).catch(() => ({ status: 0 }));
    if (r.status === 401) { runsNow.delete(taf.id); if (!left) await signedOut(r); return; }
    const said = r.status >= 200 && r.status < 300 ? readRunNow(r.data) : undefined;
    runsNow.set(taf.id, said?.session ? {} : said ? { words: said.words }
      // A refusal for want of credits is tafs cloud's words; any other, that the run didn't start, and why.
      : r.status === 402 ? { why: refusalWords(r.status, r.data, w) } : { why: w("taf.run_not_started", { why: why(r) }) });
    if (left) return;
    if (said?.session) loadKept();
    redraw();
  };
  // Answer within (`PUT …/promise`), then the work read again.
  const setPromise = async (hours) => {
    if (act.promiseBusy) return;
    act.promiseBusy = true;
    redraw();
    const r = await cloudSend({ ...ctx, method: "PUT", path: tafPath("/promise"), body: { hours } }).catch(() => ({ status: 0 }));
    act.promiseBusy = false;
    if (left || (await signedOut(r))) return;
    if (r.status >= 200 && r.status < 300) return loadWork();
    act.workFailure = w("work.answer_within_not_set", { why: why(r) });
    redraw();
  };
  // Send again (`POST …/requests/{run}/deliveries/{place}/send`): what the taf already wrote goes once more; nothing is signed.
  const sendAgain = async (run, place) => {
    if (act.sending.has(run)) return;
    act.sending.add(run);
    redraw();
    const r = await cloudSend({ ...ctx, method: "POST", path: tafPath(`/requests/${escaped(run)}/deliveries/${escaped(place)}/send`), body: {} }).catch(() => ({ status: 0 }));
    act.sending.delete(run);
    if (left || (await signedOut(r))) return;
    if (r.status >= 200 && r.status < 300) return loadWork();
    act.workFailure = w("work.not_sent_again", { why: why(r) });
    redraw();
  };
  const tafPageDrawn = (chatEl) => {
    const t = side.home?.tafs?.find((x) => x.id === taf.id) ?? { id: taf.id, name: taf.name, color: 0, state: "", cards: [] };
    const manages = Boolean(t.agent && side.access[t.agent]?.manage);
    const cards = readCards(t.cards);
    const again = (focus) => { redraw(); if (focus) document.getElementById(focus)?.focus(); };
    receipts ??= receiptActions({
      get: () => page.receipt, set: (r) => { page.receipt = r; }, redraw, gone: () => left, session, ctx, why, reported: reportedHere,
      // A report takes authority away: the tafs and the taf's Activity are read again.
      afterReport: () => { loadSide(); loadActivity(); },
      refocus: (id) => [...document.querySelectorAll("#taf-calls button.call-open")].find((b) => b.dataset.call === id)?.focus(),
    });
    const sheetOn = {
      ...receipts,
      // Open the taf's chat: the sheet closes on the Chat tab of the page it's on.
      openTaf: () => { page.receipt = undefined; page.tab = "chat"; again("tab-chat"); },
    };
    const fmt = {
      time: (d) => new Intl.DateTimeFormat(lang, { timeStyle: "medium", timeZone }).format(d),
      dateTime: (d) => new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "medium", timeZone }).format(new Date(d)),
      longDate: (d) => new Intl.DateTimeFormat(lang, { dateStyle: "long", timeZone }).format(new Date(d)),
    };
    return tafPage({
      w, taf: t, tabs: ["chat", "activity", "card", "setup"], tab: page.tab, chat: chatEl, cards, front: page.front, manages, act, setup,
      issuedBy: issuer(manages, side.me?.account, w),
      share: manages ? { line: sharedWith(overview.grants[t.agent], overview.groups, overview.people, side.me?.email, w), said: page.said } : undefined,
      counting: page.counting ? cards.find((c) => c.id === page.counting) : undefined,
      // An open trial: its bar over its chat, and its guide until its first message.
      trial: trial ? { open: trial, empty: !thread?.messages?.length } : undefined,
      // Its halt, for whoever manages a live taf (the Mac's `TafView.halts`): the Card tab's row, and its sheet once open.
      halt: halts(manages, t.state) ? { model: haltOf(t.id), open: haltOf(t.id).open } : undefined,
      receipt: page.receipt ? { r: page.receipt, ctx: { w, lang, device, tafs: [t], now: new Date(), fmt, on: sheetOn } } : undefined,
      day: (iso) => new Intl.DateTimeFormat(lang, { dateStyle: "medium" }).format(new Date(iso)),
      time: (iso) => new Intl.DateTimeFormat(lang, { timeStyle: "short", timeZone }).format(new Date(iso)),
      on: {
        tab: (next) => {
          page.tab = next;
          again(`tab-${next}`);
          // Its Activity is read each time the tab opens.
          if (next === "activity") { loadActivity(); loadWork(); loadKept(); }
          // Its Setup too, each time the tab opens.
          if (next === "setup") { setup.allNotes = false; setup.notes = undefined; setup.page = undefined; loadSetup(); }
          // Where its halt stands, read when its row shows.
          if (next === "card" && halts(manages, t.state)) readHaltOf(t.id).then(() => { if (!left && page.tab === "card") redraw(); });
        },
        openHalt: () => openHalt(t.id, haltRedraw(() => { if (!left) redraw(); }), "halt-now"),
        haltSheet: haltSheetActions(t.id, haltRedraw(() => { if (!left) redraw(); }), "taf-halt"),
        filter: (id) => loadActivity(id),
        activityAgain: () => { act.activityFailure = undefined; loadActivity(); },
        startsWhen: () => { setup.page = "starts"; setup.attention = underAttention(t); setup.knob = setup.knobFailure = undefined; again("setup-back"); loadKnob(); },
        improve: () => showChat(null, { fresh: true, improving: { id: t.id, name: t.name } }),
        resultsGoTo: () => { setup.page = "results"; setup.email = side.me?.email; setup.knob = setup.knobFailure = undefined; again("setup-back"); loadKnob(); },
        startsAgain: () => { setup.knobFailure = undefined; redraw(); loadKnob(); },
        setupBack: () => { const from = setup.page === "results" ? "setup-results" : "setup-starts"; setup.page = undefined; again(from); },
        // Forget, one note per tap, behind its question; the server checks the note is this taf's on this account.
        forgetAsk: (note) => { setup.forgetting = note; setup.forgetFailure = undefined; again("forget-no"); },
        forgetCancel: () => { const id = setup.forgetting?.id; setup.forgetting = undefined; redraw(); document.querySelector(`[data-forget="${CSS.escape(id ?? "")}"]`)?.focus(); },
        forgetConfirm: async () => {
          const note = setup.forgetting;
          if (!note) return;
          setup.forgetting = undefined;
          redraw();
          const r = await cloudSend({ ...ctx, method: "DELETE", path: tafPath(`/memory/${escaped(note.id)}`) }).catch(() => ({ status: 0 }));
          if (left || (await signedOut(r))) return;
          // A 404 is a note already gone: forgotten all the same.
          if (r.status === 200 || r.status === 404) setup.notes = (setup.notes ?? []).filter((n) => n.id !== note.id);
          else setup.forgetFailure = w("taf.memory.not_forgotten", { why: why(r) });
          redraw();
        },
        seeAllNotes: () => { setup.allNotes = true; setup.notes = setup.notesFailure = undefined; redraw(); loadNotes(); },
        setupAgain: () => { setup.jobFailure = setup.viewFailure = undefined; redraw(); loadSetup(); },
        keptAgain: () => loadKept(),
        // A call KIFF names the taf of opens its sheet, on this taf (the iPad's `SourceActivityRow`).
        openReceipt: (e) => receipts.openReceipt({ ...e.sheet, taf: { id: t.id, name: t.name } }),
        runNow: () => runNow(),
        promise: (hours) => setPromise(hours),
        sendAgain: (run, place) => sendAgain(run, place),
        connectApps: () => { stopChat(); showApps(); },
        front: (id) => { page.front = id; redraw(); },
        share: () => { page.said = true; again("taf-share"); },
        counted: (id) => { page.counting = id; again("counted-done"); },
        closeCounted: () => { page.counting = undefined; again("card-counted"); },
        reconnect: () => showChat(null, { fresh: true }),
      },
    });
  };
  if (taf) {
    const t = side.home?.tafs?.find((x) => x.id === taf.id);
    if (t?.agent && side.access[t.agent]?.manage) readShares(side.home, () => left, () => { if (!left) redraw(); }, [t.agent]);
  }
  stopChat = () => { left = true; clearTimeout(timer); observer?.disconnect(); };
  const read = async () => {
    try {
      thread = taf ? (trial ? await coach.trialThread(taf.id) : await coach.tafThread(taf.id))
        : view?.fresh ? (await coach.coach().then((id) => (id ? { messages: [], working: null } : null)))
        : await coach.thread(view?.session ?? null);
      if (!thread && !taf) {
        note = w("extension.coach_not_started");
        // A browser that asks its phone offers Start, once tafs cloud's first start is a pair it can ask for.
        if (session.asksPhone && startBody === undefined && !startBusy) {
          const body = await readStartAsk();
          if (body === null) return;
          startBody = body ?? false;
        }
      } else note = undefined;
    } catch (e) {
      if (await watch.read(e.status, session.token)) return;
      // The trial ended meanwhile (Install or Go back elsewhere, or unused): the taf's own chat again.
      if (trial && (e.status === 404 || e.status === 409)) { trial = null; return read(); }
      note = e.words ?? (e.status ? w("error.cloud_answered", { status: e.status }) : w("error.offline"));
    }
    if (left) return;
    redraw();
    if (!taf && thread?.cards) { readDrafts(); readGrantsNow(); }
    // A new conversation has no chat to read yet: nothing polls it until its first message names one.
    const next = pollDelay({ view: view ?? { fresh: false }, working: Boolean(thread?.working), sentAt });
    if (next !== null) timer = setTimeout(read, next);
  };
  const ctx = { fetch, base: hosts.cloud, session, lang, timeZone };
  // tafs cloud's consent screen, while it's up, and the message it waits to send: part of the chat, so a read drawing the
  // chat again keeps it.
  let consent = null;
  const consentDrawn = () => consent && consentView({
    screen: consent.screen,
    busy: Boolean(consent.busy),
    keys: consent.keys,
    onNotNow: () => { if (consent?.busy) return; consent = null; redraw(); },
    onAllow: async () => {
      // One answer at a time: a second click while the first is on its way does nothing.
      if (!consent || consent.busy) return;
      const asked = consent;
      asked.busy = true;
      redraw();
      const { screen, words, id } = asked;
      const r = await allow(ctx, screen.version).catch(() => ({ status: 0 }));
      // The person left the chat meanwhile (Back, or another screen): nothing more is drawn or sent from here.
      if (left || consent !== asked) return;
      // Not reached (offline): the screen stays, and Allow works again.
      if (!r.given && !r.screen && r.status === 0) {
        asked.busy = false;
        note = w("error.offline");
        return redraw();
      }
      consent = r.screen ? { screen: r.screen, words, id, keys: { tabbed: false, lastKey: "" } } : null;
      if (r.given) return asked.retry ? asked.retry() : onSend(words, id);
      if (!r.screen) note = w("error.cloud_answered", { status: r.status });
      redraw();
    },
  });
  // A message keeps the id it was given at Send through the consent and any retry, so tafs cloud keeps it once.
  const onSend = async (words, id = clientID()) => {
    if (sending) return;
    sending = true;
    redraw();
    try {
      if (taf && trial) await coach.sendToTrial(taf.id, words);
      else if (sendKind(thread, !taf) === "steer") await coach.steerTaf(taf.id, thread.run, words, id);
      else if (taf) await coach.sendToTaf(taf.id, words, id);
      else if (improving) {
        const r = await cloudSend({ fetch, base: hosts.cloud, session, method: "POST", path: `/v1/tafs/${escaped(improving.id)}/improve`, body: { text: words }, lang, timeZone })
          .catch(() => ({ status: 0 }));
        if (r.status !== 200) throw Object.assign(new Error("improve"), { status: r.status, code: r.data?.code ?? r.data?.error, words: r.data?.words });
        if (view) view = afterSend(view, r.data);
        if (view?.fresh) view = null;
        improving = undefined;
      } else {
        const answer = await coach.send(words, { clientID: id, ...(view ? sendOptions(view) : {}) });
        // The chat it went into; an answer that names none leaves the live chat on show, never an empty page.
        if (view) view = afterSend(view, answer);
        if (view?.fresh) view = null;
      }
      sentAt = Date.now();
      note = undefined;
      // Sent: the box empties once, at the next draw.
      cleared = true;
    } catch (e) {
      if (await watch.read(e.status, session.token)) return;
      sending = false;
      if (e.code === "ai_consent_required") {
        const screen = await readConsent(ctx).catch(() => undefined);
        // A consent without its words is no screen: the refusal is then shown as a failure.
        if (screen) { consent = { screen, words, id, keys: { tabbed: false, lastKey: "" } }; return redraw(); }
      }
      note = e.words ?? (e.status ? w("error.cloud_answered", { status: e.status }) : w("error.offline"));
    }
    sending = false;
    clearTimeout(timer);
    read();
  };
  const onAnswer = async (q, choice) => {
    try {
      await coach.answerQuestion(taf ? taf.id : await coach.coach(), q.id, choice.value, q.session);
    } catch (e) {
      note = e.words ?? w("error.cloud_answered", { status: e.status ?? 0 });
    }
    clearTimeout(timer);
    read();
  };
  // A taf's open trial, read when its page opens, before its chat: an answer that doesn't read is no trial.
  const loadTrial = async () => {
    const r = await cloudGet({ ...ctx, path: tafPath("/trial") }).catch(() => ({ status: 0 }));
    if (left || (await signedOut(r))) return;
    if (r.status === 200) trial = readTrial(r.data) ?? null;
  };
  redraw();
  if (taf) loadTrial().then(() => { if (!left) read(); });
  else read();
}

/**
 * Adds this browser with the phone: a new key's QR, renewed silently, claimed until the phone signs it. Once the new session
 * is handed over, it and its key are kept first, then the old view-only session is signed out. Cancel, or a pairing that
 * doesn't happen, changes nothing: the old key and session stay.
 */
function showPair() {
  stopChat();
  const old = watch.get();
  let stop = () => {};
  const back = () => { stop(); showNeedsYou(); };
  const begin = () => {
    stop();
    draw(pairView({ w, device, name, onCancel: back }));
    stop = startPairing({
      fetch, base: hosts.kiff, name, expect: { tenant: old.tenant, subject: old.subject },
      show: (p) => draw(pairView({ w, device, name, p, onCancel: back })),
      failed: (why) => draw(pairView({ w, device, name, failure: why, onCancel: back, onTryAgain: begin })),
      done: async (p, session) => {
        // The new key and session are kept together, or neither, and only then is the old session signed out.
        const r = await keepPaired({ fetch, base: hosts.kiff, store, watch, keyPair: p.keyPair, old, oldKey: keyPair, session });
        if (!r.kept) return draw(pairView({ w, device, name, failure: { kind: "offline" }, onCancel: back, onTryAgain: begin }));
        keyPair = p.keyPair;
        showNeedsYou();
      },
    });
  };
  stopChat = () => stop();
  begin();
}

async function signOut() {
  stopChat();
  const session = watch.get();
  const { ended, status } = await signOutAt({ fetch, base: hosts.kiff, session });
  // Not ended at KIFF: the session stays, so one KIFF still holds is never forgotten here while it goes on working.
  if (!ended) return (layout?.detail ?? root).prepend(h("p", { class: "no", role: "alert" }, w("sign_in.not_signed_out_device", { device, why: status || w("error.offline") })));
  stopSide();
  await watch.forget();
  // A computer may be shared: the next sign-in here is a new device, with a new key.
  await store.forget("device_key");
  keyPair = await deviceKey(store);
  signIn();
}

const back = readReturn(location.href, sessionStorage, () => history.replaceState(null, "", hosts.back.replace(location.origin, "")));
if (back) await signInReturned(back);
else if (await watch.load()) showHome();
else signIn();
