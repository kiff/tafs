// tafs on the web (docs/web.md): the page's one script. It reads the words, keeps the device key and the session in this
// origin's IndexedDB (the key not extractable, the session never in localStorage), signs in with KIFF when there's no
// session, and draws Home once there is.

import { hostsFor } from "./config.js";
import { pickLanguage, loadTable, makeWords } from "./words.js";
import { deviceKey } from "./device.js";
import { termsVersion, read, signOutAt } from "./kiff.js";
import { cloudGet } from "./cloud.js";
import { sessionWatch } from "./session.js";
import { newTrip, authorizeURL, keepTrip, readReturn, tokenBody, exchange } from "./signin.js";
import { browserName } from "./names.js";
import { readHome } from "./home.js";
import { signInView, connectedView } from "./ui/signin.js";
import { homeView } from "./ui/home.js";
import { h } from "./ui/dom.js";
import { indexedStore } from "../../chrome/src/store.js";
import { direction } from "../../chrome/src/direction.js";

const root = document.getElementById("app");
const hosts = hostsFor(location);
const store = indexedStore;
const STRINGS = new URL("../../app/strings", import.meta.url).href;
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

// The words come first: without them nothing can be said. If they can't be read, the page says so in the one line it can
// (the browser's own "offline" sense of it is the reason), with a way to try again, never a blank page.
let lang, w;
try {
  const languages = await (await fetch(`${STRINGS}/languages.json`)).json();
  lang = pickLanguage(navigator.languages ?? [navigator.language], languages);
  w = makeWords(await loadTable(fetch, STRINGS, lang), lang);
} catch {
  root.replaceChildren(h("main", {}, h("p", { role: "alert" }, "tafs"), h("button", { id: "reload", onclick: () => location.reload() }, "↻")));
  throw new Error("words unreadable");
}
document.documentElement.lang = lang;
document.documentElement.dir = direction(lang);

const device = w("device.linux");
const name = browserName(navigator.userAgent);
const keyPair = await deviceKey(store);
const watch = sessionWatch({ store, onEnded: () => signIn(w("error.signed_out")) });
const time = (iso) => new Intl.DateTimeFormat(lang, { weekday: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

const draw = (view) => root.replaceChildren(view);

/** The welcome: tick, then Continue goes to KIFF's page with a fresh trip. */
function signIn(note) {
  let ticked = false;
  const redraw = (n = note) => draw(signInView({ w, device, ticked, note: n, onTick, onContinue }));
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
  if (back.declined) return signIn();
  const r = await exchange({ fetch, kiff: hosts.kiff, body: await tokenBody({ ...back, redirect: hosts.back, keyPair, name }) }).catch(() => ({ error: "offline" }));
  if (r.session) {
    await watch.keep(r.session);
    return draw(connectedView({ w, onGo: showHome }));
  }
  if (r.error === "terms_outdated") return signIn(w("onboarding.terms_changed"));
  if (r.error === "unsupported_client") return signIn(r.words ?? w("sign_in.in_app_not_on"));
  if (r.error === "offline") return signIn(w("error.offline"));
  signIn(w("sign_in.didnt_work"));
}

async function showHome() {
  draw(homeView({ w, home: null, time, onSignOut: signOut }));
  const session = watch.get();
  // KIFF's account first: a refused read ends the session here (the session's watch), before tafs cloud is asked.
  const me = await read({ fetch, base: hosts.kiff, session, keyPair, path: "/v1/me" }).catch(() => ({ status: 0 }));
  if (await watch.read(me.status, session.token)) return;
  const r = await cloudGet({ fetch, base: hosts.cloud, session, path: "/v1/home", lang, timeZone }).catch(() => ({ status: 0 }));
  if (await watch.read(r.status, session.token)) return;
  const home = r.status === 200 ? readHome(r.data) : { unreadable: true };
  draw(homeView({ w, home, time, onRetry: showHome, onSignOut: signOut }));
}

async function signOut() {
  const session = watch.get();
  const { ended, status } = await signOutAt({ fetch, base: hosts.kiff, session });
  // Not ended at KIFF: the session stays, so one KIFF still holds is never forgotten here while it goes on working.
  if (!ended) return root.prepend(h("p", { class: "no", role: "alert" }, w("sign_in.not_signed_out_device", { device, why: status || w("error.offline") })));
  await watch.forget();
  signIn();
}

const back = readReturn(location.href, sessionStorage, () => history.replaceState(null, "", hosts.back.replace(location.origin, "")));
if (back) await signInReturned(back);
else if (await watch.load()) showHome();
else signIn();
