import { test } from "node:test";
import { keptSendsKey } from "../src/sends.js";
import { installPrivacyControl, removePrivacyControl } from "../src/gpc.js";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { NAMED_ONLY_LABELS_URLS } from "../src/sites.js";
import { Runner, typedFree, ownerInputMessage, lateLoad, RUN_IDLE_MS, PAUSED_IDLE_MS, WAITING_MAX_MS, WAITING_CHECK_MS, WAITING_ASK_MS, OUTLINE_MS, TURN_QUIET_MS, FENCE_RULES, TYPED_SLOTS, TYPED_MOST, PAYMENT_HOSTS, CART_PATHS, KIFF_USER, agentUA, REQUEST_TYPES } from "../src/runner.js";
import { SENSITIVE, SENSITIVE_LABELS_URLS, NEVER_OPENED, LOCAL_SUFFIXES, refuseURL, fenceDomains, ADDRESS_URLS } from "../src/sites.js";
import { LABEL, sign, newKeyPair, publicSPKI, b64u, fromB64u, signingBytes } from "../src/crypto.js";
import { SEAL, aadFor, keptSealKey } from "../src/seal.js";
import { digestOf } from "../src/sealmarks.js";
import { memoryStore } from "../src/store.js";
import { Nonces } from "../src/protocol.js";
import { Panels, joinFront, MARK_MS } from "../src/panels.js";

// The paired phone: it signs each grant's sites (tafs-chrome/sites/v1) and sensitive allowances.
const phone = await newKeyPair();
const paired = { chromeId: "chr_1", phoneKey: b64u(await publicSPKI(phone.publicKey)) };
const signedSites = async (sites, grant = "g_1") => ({ sites, sig: await sign(phone.privateKey, LABEL.sites, { chrome_id: "chr_1", grant, sites }) });
const SHOP = await signedSites(["shop.example"]);
const PAYPAL = await signedSites(["paypal.com"]);

/** A fake of the parts of Chrome's extension API the runner uses, recording every call. */
function fakeChrome({ page = null, ownerWindow = null, groupFails = false, createFails = false } = {}) {
  const calls = [];
  const listeners = {};
  const on = (name) => ({ addListener: (f) => (listeners[name] = f) });
  const tabs = new Map();
  const groups = new Map(); // tab id → its group, as Chrome's tabs.get says it
  let nextTab = 100;
  let shown = page; // the page the tab shows; a test moves it on with setPage
  const pageFor = (url) => shown || { read_id: "rd_" + calls.length, url, title: "t", text: "", fields: [{ ref: "f1", label: "Email", kind: "email" }], controls: [{ ref: "c1", label: "Save" }, { ref: "c2", label: "Pay now" }], links: [] };
  let actAnswer = { ok: true };
  const c = {
    calls,
    listeners,
    tabsMap: tabs,
    groupsMap: groups,
    setAct: (a) => (actAnswer = a),
    setPage: (p) => (shown = p),
    setNextTab: (n) => (nextTab = n),
    webNavigation: { onBeforeNavigate: on("before"), onCommitted: on("committed"), onCreatedNavigationTarget: on("created"), onErrorOccurred: on("error") },
    tabs: {
      onRemoved: on("removed"),
      query: async () => {
        calls.push(["tabs.query"]);
        return [];
      },
      get: async (id) => ({ id, status: "complete", url: tabs.get(id), groupId: groups.get(id) ?? -1 }),
      update: async (id, props) => {
        calls.push(["tabs.update", id, props]);
        if (props.url) tabs.set(id, props.url);
        if (props.url) c.fireNet(id, props.url);
      },
      group: async (o) => {
        calls.push(["tabs.group", o]);
        if (groupFails) throw new Error("No group");
        for (const t of o.tabIds || []) groups.set(t, o.groupId ?? 7);
        return o.groupId ?? 7;
      },
      remove: async (id) => calls.push(["tabs.remove", id]),
      goBack: async (id) => calls.push(["tabs.goBack", id]),
      goForward: async (id) => calls.push(["tabs.goForward", id]),
      reload: async (id) => calls.push(["tabs.reload", id]),
      ungroup: async (ids) => {
        calls.push(["tabs.ungroup", ids]);
        for (const t of [].concat(ids)) groups.delete(t);
      },
      create: async (o) => {
        calls.push(["tabs.create", o]);
        if (createFails) throw new Error("No window with id");
        const id = nextTab++;
        tabs.set(id, o.url);
        if (o.url) c.fireNet(id, o.url);
        return { id };
      },
    },
    tabGroups: { update: async (id, p) => calls.push(["tabGroups.update", id, p]) },
    windows: {
      create: async (o) => {
        calls.push(["windows.create", o]);
        const id = nextTab++;
        tabs.set(id, o.url);
        return { id: 9, tabs: [{ id }] };
      },
      remove: async (id) => calls.push(["windows.remove", id]),
      update: async (id, o) => calls.push(["windows.update", id, o]),
      // The window the owner last used, when a test gives one; none, as Chrome with no normal window open, throws.
      getLastFocused: async (o) => {
        calls.push(["windows.getLastFocused", o]);
        if (!ownerWindow) throw new Error("No last-focused window");
        return ownerWindow;
      },
    },
    declarativeNetRequest: { updateSessionRules: async (o) => calls.push(["dnr", o]) },
    // What Chrome's network layer sees as a tab loads a page, when a test sets `net` (url → { status, loads: [{ url, type, frameId }] }):
    // the document's request and its headers, then each load, told to the standing listeners (a site's refusal, refused.js).
    net: null,
    docs: 0,
    fireNet(tabId, url) {
      const p = c.net && c.net(url);
      if (!p) return;
      const before = (d) => c.webRequest.onBeforeRequest.added.forEach((x) => x.f({ tabId, ...d }));
      // A site's service worker answers the page (p.worker): Chrome gives its fetches no tab (-1), only the page's origin.
      if (!p.worker) {
        before({ type: "main_frame", frameId: 0, url });
        c.webRequest.onHeadersReceived.added.forEach((x) => x.f({ tabId, type: "main_frame", frameId: 0, url, statusCode: p.status }));
      }
      // The document commits (with its id, as Chrome names it), then loads what it loads.
      const documentId = "doc" + ++c.docs;
      c.netDocs.set(url, documentId);
      if (listeners.committed) listeners.committed({ tabId, frameId: 0, url, documentId });
      for (const l of p.loads || []) before(p.worker ? { type: "xmlhttprequest", frameId: -1, tabId: -1, initiator: new URL(url).origin, ...l } : { type: "script", frameId: 0, ...l });
    },
    netDocs: new Map(), // url → the documentId its last load committed with, for a back/forward-cache restore
    // Observing only: the listeners a view act adds, each with the arguments it was given, until it's removed.
    webRequest: {
      onBeforeRequest: {
        added: [],
        addListener(f, ...rest) {
          this.added.push({ f, args: [f, ...rest] });
        },
        removeListener(f) {
          this.added = this.added.filter((x) => x.f !== f);
        },
      },
      onHeadersReceived: {
        added: [],
        addListener(f, ...rest) {
          this.added.push({ f, args: [f, ...rest] });
        },
      },
      onErrorOccurred: {
        added: [],
        addListener(f, ...rest) {
          this.added.push({ f, args: [f, ...rest] });
          calls.push(["webRequest.add", rest.length]);
        },
        removeListener(f) {
          this.added = this.added.filter((x) => x.f !== f);
          calls.push(["webRequest.remove"]);
        },
      },
    },
    scripting: {
      executeScript: async (o) => {
        const src = String(o.func);
        // The signs (signs.js) are drawn on their own: "signs", so a test that counts what ran in the page can leave them out.
        const signs = (o.files && o.files.join(",") === "src/signs.js") || (!o.files && src.includes("TafsSigns") && !src.includes("TafsPage"));
        calls.push(["executeScript", signs ? "signs" : o.files ? o.files.join(",") : o.world || "isolated", o.target.tabId]);
        if (o.files || o.world === "MAIN") return [{}];
        // The page's own timeline (refused.js pageLoads): what a test sets, or a page that loaded nothing it says.
        if (src.includes("getEntriesByType")) {
          if (c.timeline === "unreadable") throw new Error("Frame with ID 0 was removed.");
          return [{ result: c.timeline || { status: 0, loads: [] } }];
        }
        // The structured read and view acts (page.js readPage, find, viewAct): what a test sets, or a small list.
        if (src.includes("TafsPage.readPage")) {
          calls.push(["page", "readPage"]);
          // A send the page tries while it's read back: the listeners hear it only if the fence is still up.
          for (const d of c.blockedOnRead || []) for (const x of c.webRequest.onErrorOccurred.added) x.f(d);
          return [{ result: c.tree || { read_id: "rt_" + calls.length, url: tabs.get(o.target.tabId), title: "t", tree: [{ ref: "e0", role: "combobox", name: "Sort", act: "select" }, { ref: "e1", role: "link", name: "Next", url: "https://shop.example/2", act: "link" }, { ref: "e2", role: "button", name: "Buy", }] } }];
        }
        if (src.includes("TafsPage.find")) return [{ result: { read_id: "rt_f" + calls.length, matches: [] } }];
        if (src.includes("TafsPage.viewAct")) {
          calls.push(["page", "viewAct", o.args]);
          // While the act runs, the page may try to send: the fence blocks it, and Chrome tells the listeners.
          for (const d of c.blocked || []) for (const x of c.webRequest.onErrorOccurred.added) x.f(d);
          if (c.moveTo) tabs.set(o.target.tabId, c.moveTo);
          return [{ result: c.viewAnswer || { ok: true } }];
        }
        if (src.includes("TafsPage.read")) {
          calls.push(["page", "read"]);
          c.readArgs = o.args; // what the page was asked to leave out (`withoutValues`, `withoutEditable`)
          for (const d of c.blockedOnRead || []) for (const x of c.webRequest.onErrorOccurred.added) x.f(d);
          if (shown === "unreadable") throw new Error("Frame with ID 0 was removed.");
          return [{ result: pageFor(tabs.get(o.target.tabId)) }];
        }
        // What kind of page the tab shows now (page.js pageKind): what a test sets, or a plain page.
        if (src.includes("TafsPage.pageKind")) return [{ result: c.kind || { signIn: false, filledPassword: false, payment: false, checkout: false } }];
        // A page with the signs loaded points where it's asked (page.js `aim`); a test that wants an aim to fail says so itself.
        if (src.includes("TafsPage.aim")) return [{ result: { ok: true } }];
        // The exact address a GET form step sends (page.js formRequest): what a test sets, or the mark's action with the read's
        // one field.
        if (src.includes("TafsPage.formRequest")) {
          calls.push(["page", "formRequest"]);
          return [{ result: "formRequest" in c ? c.formRequest : { ok: true, url: o.args[0].form.action + "?q=boots" } }];
        }
        // A sealed fill (page.js fillSealed): what the page was given, copied as Chrome's structured clone would, and its answer.
        // The run's marks handed to a document (page.js keepMarks): what it was given, as cloned.
        if (src.includes("TafsPage.keepMarks")) {
          calls.push(["page", "keepMarks"]);
          (c.marksKept ||= []).push(structuredClone(o.args[0]));
          return [{ result: true }];
        }
        if (src.includes("TafsPage.fillSealed")) {
          calls.push(["page", "fillSealed"]);
          c.sealGiven = structuredClone(o.args);
          c.sealArgs = o.args;
          for (const d of c.blocked || []) for (const x of c.webRequest.onErrorOccurred.added) x.f(d);
          return [{ result: c.sealAnswer || { ok: true } }];
        }
        if (src.includes("TafsPage.act")) {
          calls.push(["page", "act start"]);
          // While the act runs, the tab's page requests start (`requests`, before any block), and under the fence, Chrome tells the
          // listeners what it blocked.
          for (const d of c.requests || []) for (const x of [...c.webRequest.onBeforeRequest.added]) x.f({ tabId: o.target.tabId, type: "main_frame", frameId: 0, ...d });
          // A frame the page adds while the act runs starts its document (`framesDuringAct`), before anything is blocked.
          for (const url of c.framesDuringAct || []) if (listeners.before) listeners.before({ tabId: o.target.tabId, frameId: 7, url });
          for (const d of c.blocked || []) for (const x of c.webRequest.onErrorOccurred.added) x.f(d);
          if (c.gate) await c.gate;
          calls.push(["page", "act end"]);
          return [{ result: actAnswer }];
        }
        return [{}];
      },
    },
  };
  return c;
}

const sleep = async () => {};
// What ran in a page, the signs (signs.js) left out: they're drawn, never read or acted.
const ranInPage = (x) => x[0] === "executeScript" && x[1] !== "signs";

function step(extra) {
  return { id: "op", run: "run_1", taf: "Rae", grant: "g_1", sites: ["shop.example"], sites_signed: SHOP, op: "open", url: "https://shop.example/", ...extra };
}

const runner = (c, more = {}) => new Runner({ chrome: c, sleep, paired: () => paired, ...more });

/** A tab's fence rule ids, from the first one Chrome was given: FENCE_RULES of them, one per place in `Runner.fence`. */
const fenceIdsFrom = (ids) => Array.from({ length: FENCE_RULES }, (_, i) => Math.min(...ids) + i);
/** The fence rules Chrome was told to remove, nothing added in the same call: each lift. */
const liftCalls = (c) => c.calls.filter((x) => x[0] === "dnr" && x[1].removeRuleIds && !x[1].addRules);
/** Every rule id the lifts since the last fence went up removed, once each, sorted. */
const liftedSince = (c) => {
  const up = c.calls.findLastIndex((x) => x[0] === "dnr" && x[1].addRules && x[1].addRules.some((r) => r.priority === 10));
  return [...new Set(liftCalls(c).filter((x) => c.calls.indexOf(x) > up).flatMap((x) => x[1].removeRuleIds))].sort((a, b) => a - b);
};
/** The rules a listed run's tab is given (FENCE_RULES less the full scope's own, the named-only labels, and the typed values' rules,
 * which come once a fill types). */
const LISTED_RULES = FENCE_RULES - NAMED_ONLY_LABELS_URLS.length - TYPED_SLOTS;

/** The fence Chrome is given for a tab, as [action, requestDomains or regexFilter or null], by priority then id. */
const fenceShape = (rules) => rules.slice().sort((a, b) => a.priority - b.priority || a.id - b.id).map((x) => [x.priority, x.action.type, x.condition.requestDomains || x.condition.regexFilter || null]);
const FENCE = (granted, allowed = []) => [
  [1, "block", null],
  ...(granted.length ? [[2, "allow", granted]] : []),
  [3, "block", [...SENSITIVE.sites]],
  ...SENSITIVE_LABELS_URLS.map((p) => [3, "block", p]),
  ...(allowed.length ? [[4, "allow", allowed]] : []),
  [5, "block", [...NEVER_OPENED]],
  [5, "block", "^http://"],
  [5, "block", "^https?://[^/?#]*@"],
  ...ADDRESS_URLS.map((p) => [5, "block", p]),
  [20, "modifyHeaders", null],
];

test("a run opens in a background window of its own, grouped and named, and reads the page", async () => {
  const c = fakeChrome();
  const r = runner(c);
  const out = await r.handle(step());
  assert.equal(out.page.url, "https://shop.example/");
  const win = c.calls.find((x) => x[0] === "windows.create");
  assert.equal(win[1].focused, false, "never in front of the owner's window");
  assert.ok(c.calls.some((x) => x[0] === "tabGroups.update" && x[2].title === "tafs · Rae"));
  assert.ok(c.calls.some((x) => ranInPage(x) && x[1] === "MAIN"), "the dialog guard goes in");
  assert.ok(c.calls.some((x) => ranInPage(x) && x[1] === "src/mask.js,src/signs.js,src/page.js"));
});

test("a page whose site refused the run answers site_refused with the reason only, and nothing of the page", async () => {
  const c = fakeChrome();
  const r = runner(c);
  let seen = { status: 200, loads: [{ url: "https://newassets.hcaptcha.com/captcha/v1/x.html", type: "sub_frame", frameId: 3 }] };
  c.net = () => seen;
  assert.deepEqual(await r.handle(step()), { error: { code: "site_refused", why: "captcha" } });
  seen = { status: 429, loads: [] };
  assert.deepEqual(await r.handle(step({ url: "https://shop.example/busy" })), { error: { code: "site_refused", why: "denied" } });
  // A page it didn't refuse reads as before.
  seen = { status: 200, loads: [{ url: "https://www.google.com/maps/embed", type: "sub_frame", frameId: 4 }] };
  assert.equal((await r.handle(step({ url: "https://shop.example/ok" }))).page.url, "https://shop.example/ok");
  // A read further into the page isn't the page's answer: no refusal is read from it.
  seen = { status: 403, loads: [] };
  await r.handle(step({ url: "https://shop.example/no" })).catch(() => {});
  assert.ok(!(await r.handle(step({ op: "read", offset: 10 }))).error);
});

test("a site's refusal is read from every load Chrome saw, past the page's 250-entry timeline, in any frame, whatever the page clears", async () => {
  const c = fakeChrome();
  const r = runner(c);
  const imgs = Array.from({ length: 300 }, (_, i) => ({ url: `https://shop.example/img/${i}.webp`, type: "image" }));
  c.net = (url) =>
    url.endsWith("/many")
      ? { status: 200, loads: [...imgs, { url: "https://shop.example/cdn-cgi/challenge-platform/h/b/orchestrate/jsch/v1", type: "script" }] }
      : url.endsWith("/framed")
        ? { status: 200, loads: [{ url: "https://shop.example/verify", type: "sub_frame", frameId: 7 }, { url: "https://js.hcaptcha.com/1/api.js", type: "script", frameId: 7 }] }
        : { status: 200, loads: [] };
  assert.deepEqual(await r.handle(step({ url: "https://shop.example/many" })), { error: { code: "site_refused", why: "bot_check" } });
  assert.deepEqual(await r.handle(step({ url: "https://shop.example/framed" })), { error: { code: "site_refused", why: "captcha" } });
  // The next document starts its record again: the shop's next page isn't refused for the last one's challenge.
  assert.equal((await r.handle(step({ url: "https://shop.example/fine" }))).page.url, "https://shop.example/fine");
});

test("the refusal's listeners observe only: no extraInfoSpec, a tab outside a run kept nothing, and nothing but the rule's answer", async () => {
  const c = fakeChrome();
  const r = runner(c);
  const before = c.webRequest.onBeforeRequest.added;
  const headers = c.webRequest.onHeadersReceived.added;
  assert.equal(before.length, 1);
  assert.equal(headers.length, 1);
  assert.deepEqual(before[0].args.slice(1), [{ urls: ["https://*/*", "wss://*/*"] }], "a filter, and never an extraInfoSpec (no body, no headers)");
  assert.deepEqual(headers[0].args.slice(1), [{ urls: ["https://*/*", "wss://*/*"], types: ["main_frame"] }]);
  // The person's own tab, not a run's: passed over.
  before[0].f({ tabId: 555, type: "main_frame", frameId: 0, url: "https://bank.example/" });
  before[0].f({ tabId: 555, type: "script", frameId: 0, url: "https://js.hcaptcha.com/1/api.js" });
  headers[0].f({ tabId: 555, type: "main_frame", frameId: 0, statusCode: 403 });
  c.net = () => ({ status: 200, loads: [{ url: "https://shop.example/app.js?session=abc", type: "script" }] });
  await r.handle(step());
  const run = [...r.runs.values()][0];
  assert.ok(!run.loads.has(555));
  const [t] = [...run.loads.values()];
  assert.deepEqual(t.current, { status: 200, host: "", path: "" }, "no address is kept");
  assert.deepEqual([...t.docs.values()], [t.current]);
});

test("a page Chrome restores from its back/forward cache is read as it was when it loaded, never as the page the run left", async () => {
  const c = fakeChrome();
  const r = runner(c);
  const A = "https://shop.example/a";
  const B = "https://shop.example/b";
  c.net = (url) => (url === B ? { status: 200, loads: [{ url: "https://js.hcaptcha.com/1/api.js", type: "script" }] } : { status: 200, loads: [] });
  const a = await r.handle(step({ url: A }));
  assert.equal(a.page.url, A);
  assert.deepEqual(await r.handle(step({ id: "op2", url: B })), { error: { code: "site_refused", why: "captcha" } });
  // The run's back to A: Chrome restores it from its cache, with no request, and names its document.
  c.tabs.goBack = async (id) => {
    c.tabsMap.set(id, A);
    c.listeners.committed({ tabId: id, frameId: 0, url: A, documentId: c.netDocs.get(A), transitionQualifiers: ["forward_back"] });
  };
  const back = await r.handle(step({ id: "op3", op: "act", read_id: a.page.read_id, act: { kind: "back" } }));
  assert.ok(back.page, JSON.stringify(back));
  assert.equal(back.page.url, A);
  // A document the run never saw asked for has no record: nothing is read from it, B's captcha least of all.
  const run = r.runs.get("run_1");
  run.stepping = run.tab;
  c.tabsMap.set(run.tab, B);
  c.listeners.committed({ tabId: run.tab, frameId: 0, url: B, documentId: "unseen" });
  run.stepping = null;
  assert.ok((await r.handle(step({ id: "op4", op: "read" }))).page);
  // And B restored by its own document is B's captcha again.
  run.stepping = run.tab;
  c.listeners.committed({ tabId: run.tab, frameId: 0, url: B, documentId: c.netDocs.get(B) });
  run.stepping = null;
  assert.deepEqual(await r.handle(step({ id: "op5", op: "read" })), { error: { code: "site_refused", why: "captcha" } });
});

test("a load of the page still shown, while the next one is asked for, is that page's, never the next one's", async () => {
  const c = fakeChrome();
  const r = runner(c);
  c.net = () => ({ status: 200, loads: [] });
  await r.handle(step({ url: "https://shop.example/a" }));
  const run = r.runs.get("run_1");
  const [before] = c.webRequest.onBeforeRequest.added;
  before.f({ tabId: run.tab, type: "main_frame", frameId: 0, url: "https://shop.example/next" });
  before.f({ tabId: run.tab, type: "script", frameId: 0, url: "https://js.hcaptcha.com/1/api.js" });
  run.stepping = run.tab;
  c.tabsMap.set(run.tab, "https://shop.example/next");
  c.listeners.committed({ tabId: run.tab, frameId: 0, url: "https://shop.example/next", documentId: "next" });
  const t = run.loads.get(run.tab);
  assert.deepEqual(t.current, { status: 0, host: "", path: "" });
  assert.equal(t.docs.get(c.netDocs.get("https://shop.example/a")).host, "captcha", "the page that was shown keeps it");
});
test("a page a site's service worker answers: its worker's fetches count for the run's tab of that origin, and its own timeline is read too", async () => {
  const c = fakeChrome();
  const r = runner(c);
  c.net = (url) =>
    url.endsWith("/sw-challenge")
      ? { worker: true, loads: [{ url: "https://shop.example/sw-challenge" }, { url: "https://shop.example/cdn-cgi/challenge-platform/h/b/orchestrate/jsch/v1" }] }
      : url.endsWith("/sw-elsewhere")
        ? { worker: true, loads: [{ url: "https://js.hcaptcha.com/1/api.js", initiator: "https://other.example" }] }
        : { worker: true, loads: [] };
  // The worker's own fetch of a challenge, given no tab: the run's tab on that origin notes it.
  assert.deepEqual(await r.handle(step({ url: "https://shop.example/sw-challenge" })), { error: { code: "site_refused", why: "bot_check" } });
  // A worker fetch another origin asked for isn't this tab's.
  assert.ok((await r.handle(step({ url: "https://shop.example/sw-elsewhere" }))).page);
  // No headers came: the timeline's status is the page's, and its loads count, a challenge inside a frame included.
  c.timeline = { status: 403, loads: ["https://shop.example/sw-denied"] };
  assert.deepEqual(await r.handle(step({ url: "https://shop.example/sw-denied" })), { error: { code: "site_refused", why: "denied" } });
  c.timeline = { status: 200, loads: ["https://shop.example/sw-framed", "https://newassets.hcaptcha.com/captcha/v1/x/static/hcaptcha.html"] };
  assert.deepEqual(await r.handle(step({ url: "https://shop.example/sw-framed" })), { error: { code: "site_refused", why: "captcha" } });
  // A timeline that can't be read is no answer: never a page that wasn't refused.
  c.timeline = "unreadable";
  assert.deepEqual(await r.handle(step({ url: "https://shop.example/sw-plain" })), { error: { code: "browser_unavailable" } });
});

test("a navigation's start drops a record no document took, so the next page isn't read by it", async () => {
  const c = fakeChrome();
  const r = runner(c);
  c.net = () => ({ status: 200, loads: [] });
  await r.handle(step({ url: "https://shop.example/a" }));
  const run = r.runs.get("run_1");
  const [before] = c.webRequest.onBeforeRequest.added;
  const [headers] = c.webRequest.onHeadersReceived.added;
  // A request that no document took (a 204), with a challenge in its own address.
  before.f({ tabId: run.tab, type: "main_frame", frameId: 0, url: "https://shop.example/cdn-cgi/challenge-platform/x" });
  headers.f({ tabId: run.tab, type: "main_frame", frameId: 0, statusCode: 204 });
  // The next navigation, which a worker answers: no request of the tab's, a record of its own.
  run.stepping = run.tab;
  c.listeners.before({ tabId: run.tab, frameId: 0, url: "https://shop.example/b" });
  c.tabsMap.set(run.tab, "https://shop.example/b");
  c.listeners.committed({ tabId: run.tab, frameId: 0, url: "https://shop.example/b", documentId: "b" });
  run.stepping = null;
  assert.ok((await r.handle(step({ id: "op2", op: "read" }))).page);
});

test("without Chrome's network events, a read from the page's start answers browser_unavailable rather than guess", async () => {
  const c = fakeChrome();
  delete c.webRequest.onBeforeRequest;
  const r = runner(c);
  assert.deepEqual(await r.handle(step()), { error: { code: "browser_unavailable" } });
});

test("the runner never lists the owner's tabs", async () => {
  const c = fakeChrome();
  const r = runner(c);
  const opened = await r.handle(step());
  await r.handle(step({ op: "read" }));
  await r.handle(step({ op: "act", read_id: opened.page.read_id, act: { kind: "click", ref: "c1" } }));
  assert.ok(!c.calls.some((x) => x[0] === "tabs.query"));
  // A navigation in a tab that isn't the run's is ignored.
  c.listeners.before({ tabId: 5, frameId: 0, url: "https://elsewhere.example/" });
  assert.ok(!c.calls.some((x) => x[0] === "tabs.update" && x[1] === 5));
});

test("an open off the run's sites is refused before any window opens", async () => {
  const c = fakeChrome();
  const r = runner(c);
  assert.equal((await r.handle(step({ url: "https://evil.example/" }))).error.code, "site_not_listed");
  assert.equal((await r.handle(step({ url: "https://www.paypal.com/", sites: ["paypal.com"], sites_signed: PAYPAL, run: "run_2" }))).error.code, "site_blocked");
  // planque saying the owner allowed it isn't enough: the allowance must be the paired phone's signature.
  assert.equal((await r.handle(step({ url: "https://www.paypal.com/", sites: ["paypal.com"], sites_signed: PAYPAL, run: "run_3", sensitive_allowed: ["paypal.com", { site: "paypal.com", sig: "AAAA" }] }))).error.code, "site_blocked");
  assert.ok(!c.calls.some((x) => x[0] === "windows.create"));
});

test("a navigation in a run's tab that leaves its sites is stopped, and a pop-up off them is closed", async () => {
  const c = fakeChrome();
  const r = runner(c);
  await r.handle(step());
  const tab = [...c.tabsMap.keys()][0];
  // The run's own act heads off its sites (the person's own address is theirs: the fence's stop gives them the tab, below).
  r.runs.get("run_1").stepping = tab;
  c.listeners.before({ tabId: tab, frameId: 0, url: "https://evil.example/steal" });
  assert.ok(c.calls.some((x) => x[0] === "tabs.update" && x[1] === tab && x[2].url === "about:blank"));
  c.listeners.created({ sourceTabId: tab, tabId: 555, url: "https://evil.example/" });
  assert.ok(c.calls.some((x) => x[0] === "tabs.remove" && x[1] === 555));
  c.listeners.created({ sourceTabId: tab, tabId: 556, url: "https://shop.example/help" });
  assert.ok(!c.calls.some((x) => x[0] === "tabs.remove" && x[1] === 556));
});

test("an act needs the read it was planned from, and the guard holds before the page is touched", async () => {
  const c = fakeChrome();
  const r = runner(c);
  const opened = await r.handle(step());
  assert.equal((await r.handle(step({ op: "act", read_id: "rd_unknown", act: { kind: "click", ref: "c1" } }))).error.code, "page_changed");
  const before = c.calls.filter((x) => ranInPage(x)).length;
  assert.equal((await r.handle(step({ op: "act", read_id: opened.page.read_id, act: { kind: "click", ref: "c2" } }))).error.code, "payment_step");
  assert.equal(c.calls.filter((x) => ranInPage(x)).length, before, "nothing ran in the page");
  assert.equal((await r.handle(step({ op: "act", read_id: opened.page.read_id, act: { kind: "fill", ref: "f1", sealed: "sec_1" } }))).error.code, "secret_field", "the extension keeps no saved sign-in to fill");
});

/** The page [url] committed in tab [tab], as Chrome says it once a navigation lands. */
const commit = (c, tab, url) => {
  c.tabsMap.set(tab, url);
  c.listeners.committed({ tabId: tab, frameId: 0, url });
};

/** A page the run's own act took tab [tab] to: committed while the act waits for it (`stepping`), as Chrome says it then. */
const runCommit = (r, c, tab, url, run = "run_1") => {
  const held = r.runs.get(run);
  held.stepping = tab;
  commit(c, tab, url);
  held.stepping = null;
};

test("back goes to the page before the run's last in its own tab and reads it there; nothing runs in the page before it", async () => {
  const c = fakeChrome();
  const r = runner(c);
  await r.handle(step());
  const tab = [...c.tabsMap.keys()][0];
  runCommit(r, c, tab, "https://shop.example/");
  // The taf's own click took the tab to a second page.
  runCommit(r, c, tab, "https://shop.example/p2");
  const opened = await r.handle(step({ id: "op2", op: "read" }));
  // Chrome's back lands where it should.
  c.tabs.goBack = async (id) => {
    c.calls.push(["tabs.goBack", id]);
    c.tabsMap.set(id, "https://shop.example/");
  };
  const scripts = c.calls.filter((x) => ranInPage(x)).length;
  const out = await r.handle(step({ id: "op3", op: "act", read_id: opened.page.read_id, act: { kind: "back" } }));
  assert.ok(out.page, JSON.stringify(out));
  assert.equal(out.page.url, "https://shop.example/");
  assert.deepEqual(c.calls.filter((x) => x[0] === "tabs.goBack"), [["tabs.goBack", tab]]);
  assert.ok(!c.calls.some((x) => x[0] === "tabs.update" && x[2].url === "https://shop.example/" && c.calls.indexOf(x) > c.calls.findIndex((y) => y[0] === "tabs.goBack")), "nothing loaded: Chrome's back was right");
  const ran = c.calls.slice(c.calls.findIndex((x) => x[0] === "tabs.goBack")).filter((x) => ranInPage(x)).length;
  assert.equal(c.calls.filter((x) => ranInPage(x)).length - scripts, ran, "only the read after, no act in the page");
  assert.equal((await r.handle(step({ id: "op4", op: "act", read_id: out.page.read_id, act: { kind: "back", ref: "c1" } }))).error.code, "bad_step");
  // Back at the run's first page there: nothing before it is the run's.
  assert.equal((await r.handle(step({ id: "op5", op: "act", read_id: out.page.read_id, act: { kind: "back" } }))).error.code, "no_back");
});

// The harness's finding: after the taf's own click, Chrome's back does nothing (no person's gesture made that entry) and the step
// still answered ok.
test("in a run's own tab, a back Chrome skips loads the page before the taf's click instead; with none before, no_back", async () => {
  const c = fakeChrome();
  const r = runner(c);
  const first = await r.handle(step());
  const tab = [...c.tabsMap.keys()][0];
  assert.equal((await r.handle(step({ id: "op1", op: "act", read_id: first.page.read_id, act: { kind: "back" } }))).error.code, "no_back", "nothing before the run's first page");
  assert.ok(!c.calls.some((x) => x[0] === "tabs.goBack"), "nothing moved");
  runCommit(r, c, tab, "https://shop.example/");
  runCommit(r, c, tab, "https://shop.example/p2");
  const read = await r.handle(step({ id: "op2", op: "read" }));
  // Chrome's back goes nowhere: the tab still shows p2.
  const before = c.calls.length;
  const out = await r.handle(step({ id: "op3", op: "act", read_id: read.page.read_id, act: { kind: "back" } }));
  assert.ok(out.page, JSON.stringify(out));
  assert.equal(out.page.url, "https://shop.example/", "the page before the click");
  const now = c.calls.slice(before);
  const back = now.findIndex((x) => x[0] === "tabs.goBack");
  const load = now.findIndex((x) => x[0] === "tabs.update" && x[1] === tab && x[2].url === "https://shop.example/");
  assert.ok(back >= 0 && load > back, "Chrome's back first, then the page loaded");
  // Its own commit of the page it went back to isn't a new page of the run's: one more back has nothing before it.
  runCommit(r, c, tab, "https://shop.example/");
  assert.equal((await r.handle(step({ id: "op4", op: "act", read_id: out.page.read_id, act: { kind: "back" } }))).error.code, "no_back");
});


test("the panel's head goes to a live run's tab and focuses its window; nothing else, and no run it doesn't hold", async () => {
  const c = fakeChrome();
  const r = runner(c);
  await r.handle(step());
  const tab = [...c.tabsMap.keys()][0];
  const before = c.calls.length;
  assert.deepEqual(await r.goTo("run_1"), {});
  // The signs a run's own sync draws (signs.js) aren't the head's doing.
  const made = c.calls.slice(before).filter((x) => !(x[0] === "executeScript" && x[1] === "signs"));
  assert.deepEqual(made.find((x) => x[0] === "tabs.update"), ["tabs.update", tab, { active: true }]);
  assert.ok(made.every((x) => x[0] === "tabs.update" || x[0] === "windows.update"), "no read, no act");
  assert.deepEqual(await r.goTo("run_9"), { error: "no_run" });
  await r.stop("run_1");
  assert.deepEqual(await r.goTo("run_1"), { error: "no_run" }, "a stopped run");
});

test("three failed acts in a row pause the run; Resume goes on", async () => {
  const c = fakeChrome({ page: { read_id: "rd_x", url: "https://shop.example/", fields: [], controls: [{ ref: "c1", label: "Save" }], links: [] } });
  const r = runner(c);
  await r.handle(step());
  c.setAct({ ok: false, code: "not_visible" });
  for (let i = 0; i < 3; i++) await r.handle(step({ op: "act", read_id: "rd_x", act: { kind: "click", ref: "c1" } }));
  assert.equal(r.runs.get("run_1").paused, "failures");
  assert.equal((await r.handle(step({ op: "read" }))).error.code, "paused_failures");
  r.resume("run_1");
  assert.ok((await r.handle(step({ op: "read" }))).page);
});

test("the owner's input in a run's tab pauses it, and Stop leaves its tabs and window open", async () => {
  const c = fakeChrome();
  const r = runner(c);
  await r.handle(step());
  const tab = [...c.tabsMap.keys()][0];
  r.ownerInput(tab);
  assert.equal((await r.handle(step({ op: "read" }))).error.code, "paused_by_owner");
  await r.stop("run_1");
  assert.ok(!c.calls.some((x) => x[0] === "windows.remove" || x[0] === "tabs.remove"), "what the taf worked on stays for the person");
  assert.equal((await r.handle(step({ op: "read" }))).error.code, "stopped");
  assert.equal(r.active, false);
});

const OWNER_WINDOW = { id: 3, type: "normal", incognito: false };

test("a run opens a background tab in the owner's window, and Stop leaves it open, in a group that says done", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const r = runner(c);
  await r.handle(step());
  assert.ok(!c.calls.some((x) => x[0] === "windows.create"), "no window of its own");
  assert.deepEqual(c.calls.find((x) => x[0] === "windows.getLastFocused")[1], { windowTypes: ["normal"] });
  const made = c.calls.find((x) => x[0] === "tabs.create");
  assert.deepEqual(made[1], { windowId: 3, url: "about:blank", active: false }, "in the owner's window, in the background");
  const tab = [...c.tabsMap.keys()][0];
  assert.deepEqual(c.calls.find((x) => x[0] === "tabs.group")[1], { tabIds: [tab], createProperties: { windowId: 3 } }, "the group is the run's tab alone");
  const nav = c.calls.find((x) => x[0] === "tabs.update" && x[2].url === "https://shop.example/");
  assert.equal(nav[2].active, undefined, "the owner's active tab stays in front");
  await r.stop("run_1");
  assert.ok(!c.calls.some((x) => x[0] === "tabs.remove" || x[0] === "windows.remove"), "nothing closes");
  const done = c.calls.filter((x) => x[0] === "tabGroups.update").pop();
  assert.equal(done[2].title, "tafs · Rae · done", "the group says the run is done");
  assert.equal(r.active, false);
  // Unpairing is what closes it.
  const u = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const q = runner(u);
  await q.handle(step());
  await q.stopAll();
  assert.deepEqual(u.calls.filter((x) => x[0] === "tabs.remove").map((x) => x[1]), [[[...u.tabsMap.keys()][0]]], "the run's tab, nothing else");
  assert.ok(!u.calls.some((x) => x[0] === "windows.remove"), "the owner's window stays");
});

test("a run in the owner's window touches only tab ids it created (unpairing closes them)", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const r = runner(c);
  await r.handle(step());
  const tab = [...c.tabsMap.keys()][0];
  // The owner's own tabs have ids the run never made (1, 2): a navigation or a close of theirs is not the run's.
  c.listeners.before({ tabId: 1, frameId: 0, url: "https://elsewhere.example/" });
  c.listeners.created({ sourceTabId: 2, tabId: 3000, url: "https://elsewhere.example/" });
  c.listeners.removed?.(1);
  // A tab the run's page opens on its sites joins the run, and goes with it.
  c.listeners.created({ sourceTabId: tab, tabId: 556, url: "https://shop.example/help" });
  await r.handle(step({ op: "read" }));
  await r.stopAll();
  const ours = new Set([tab, 556]);
  for (const x of c.calls.filter((y) => y[0] === "executeScript")) assert.ok(ours.has(x[2]), `a script ran in tab ${x[2]}, which the run didn't open`);
  const fenced = c.calls.filter((x) => x[0] === "dnr").flatMap((x) => (x[1].addRules || []).flatMap((rule) => rule.condition.tabIds || []));
  assert.ok(fenced.length && fenced.every((id) => ours.has(id)), "the fence rules name only the run's tabs");
  const touched = c.calls.filter((x) => ["tabs.update", "tabs.remove", "tabs.group"].includes(x[0]));
  for (const [kind, ...args] of touched) {
    const ids = kind === "tabs.group" ? args[0].tabIds : [].concat(args[0]);
    for (const id of ids) assert.ok(ours.has(id), `${kind} reached tab ${id}, which the run didn't open`);
  }
  assert.ok(!c.calls.some((x) => x[0] === "tabs.query"), "the owner's tabs are never listed");
  assert.deepEqual([...c.calls.filter((x) => x[0] === "tabs.remove").flatMap((x) => x[1])].sort(), [tab, 556].sort(), "only those two close");
});

test("with no window to join, or a private one, a run has a window of its own, which Stop leaves and unpairing closes", async () => {
  for (const ownerWindow of [null, { id: 4, type: "normal", incognito: true }, { id: 5, type: "popup", incognito: false }]) {
    const c = fakeChrome({ ownerWindow });
    const r = runner(c);
    await r.handle(step());
    assert.ok(c.calls.some((x) => x[0] === "windows.create" && x[1].focused === false), JSON.stringify(ownerWindow));
    assert.ok(!c.calls.some((x) => x[0] === "tabs.create"), "nothing opened in a private or popup window");
    const nav = c.calls.find((x) => x[0] === "tabs.update" && x[2].url === "https://shop.example/");
    assert.equal(nav[2].active, true, "in its own window the run's tab is the one in front");
    await r.stop("run_1");
    assert.ok(!c.calls.some((x) => x[0] === "windows.remove" || x[0] === "tabs.remove"), "Stop leaves it");
    const u = fakeChrome({ ownerWindow });
    const q = runner(u);
    await q.handle(step());
    await q.stopAll();
    c.calls.length = 0;
    c.calls.push(...u.calls);
    assert.ok(c.calls.some((x) => x[0] === "windows.remove" && x[1] === 9));
    // The window goes with its tab: the tab is closed first, then the window.
    assert.deepEqual(c.calls.filter((x) => x[0] === "tabs.remove").map((x) => x[1].length), [1]);
  }
});

test("a run's own window the owner has emptied (its tab dragged out) still has its tab closed at unpairing", async () => {
  const c = fakeChrome();
  const r = runner(c);
  await r.handle(step());
  const tab = [...c.tabsMap.keys()][0];
  await r.stopAll();
  assert.deepEqual(c.calls.filter((x) => x[0] === "tabs.remove").map((x) => x[1]), [[tab]]);
  assert.ok(c.calls.some((x) => x[0] === "windows.remove"));
});

test("a Stop that lands while the tab is being made leaves nothing open, in the owner's window or its own", async () => {
  for (const ownerWindow of [OWNER_WINDOW, null]) {
    const c = fakeChrome({ ownerWindow });
    const r = runner(c);
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const made = ownerWindow ? c.tabs.create : c.windows.create;
    let reached = false; // the open is at the tab being made, not before it: a timer would only guess
    (ownerWindow ? c.tabs : c.windows)[ownerWindow ? "create" : "create"] = async (o) => ((reached = true), await gate, made(o));
    const opening = r.handle(step());
    while (!reached) await new Promise((resolve) => setTimeout(resolve, 1));
    await r.stop("run_1"); // nothing of the run's exists yet to close
    release();
    const out = await opening;
    assert.equal(out.error.code, "stopped", JSON.stringify(ownerWindow));
    const tab = [...c.tabsMap.keys()][0];
    if (ownerWindow) assert.deepEqual(c.calls.filter((x) => x[0] === "tabs.remove").map((x) => x[1]), [[tab]], "the tab made is closed");
    else assert.ok(c.calls.some((x) => x[0] === "windows.remove" && x[1] === 9), "the window made is closed");
    assert.ok(!c.calls.some((x) => x[0] === "tabs.group" || (x[0] === "tabs.update" && x[2].url)), "nothing was grouped or navigated");
    assert.equal(r.active, false);
  }
});

test("a Stop that lands while the tab is being fenced and grouped closes it, and nothing is navigated", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const r = runner(c);
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const update = c.tabGroups.update;
  let reached = false;
  c.tabGroups.update = async (...args) => ((reached = true), await gate, update(...args));
  const opening = r.handle(step());
  while (!reached) await new Promise((resolve) => setTimeout(resolve, 1));
  await r.stop("run_1"); // the tab is the run's by now: this closes it
  release();
  assert.equal((await opening).error.code, "stopped");
  const tab = [...c.tabsMap.keys()][0];
  assert.ok(c.calls.filter((x) => x[0] === "tabs.remove").every((x) => x[1].length === 1 && x[1][0] === tab));
  assert.ok(!c.calls.some((x) => x[0] === "tabs.update" && x[2].url), "no page loaded in a stopped run's tab");
  assert.equal(r.active, false);
});

test("a tab group the owner has broken up doesn't lose the run its pop-up, and a window that closed makes a window of its own", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW, groupFails: false });
  const r = runner(c);
  await r.handle(step());
  const tab = [...c.tabsMap.keys()][0];
  c.tabs.group = async () => {
    throw new Error("No group with id 7");
  };
  c.listeners.created({ sourceTabId: tab, tabId: 556, url: "https://shop.example/help" });
  await new Promise((resolve) => setTimeout(resolve, 5));
  await r.stopAll();
  assert.deepEqual(c.calls.filter((x) => x[0] === "tabs.remove").flatMap((x) => x[1]).sort(), [tab, 556].sort(), "the pop-up is still the run's");
  // The owner's window closed between getLastFocused and tabs.create.
  const d = fakeChrome({ ownerWindow: OWNER_WINDOW, createFails: true });
  const s = runner(d);
  assert.ok((await s.handle(step())).page);
  assert.ok(d.calls.some((x) => x[0] === "windows.create"), "a window of its own");
});

test("when the tab can't be grouped in the owner's window, only the run's tab closes", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW, groupFails: true });
  const r = runner(c);
  assert.equal((await r.handle(step())).error.code, "browser_unavailable");
  const tab = [...c.tabsMap.keys()][0];
  assert.deepEqual(c.calls.filter((x) => x[0] === "tabs.remove").map((x) => x[1]), [[tab]]);
  assert.ok(!c.calls.some((x) => x[0] === "windows.remove"), "the owner's window stays");
});

test("a run's tab is fenced by Chrome's own rules before it loads: only its sites, never plain http", async () => {
  const c = fakeChrome();
  const r = runner(c);
  await r.handle(step());
  const tab = [...c.tabsMap.keys()][0];
  const [, rules] = c.calls.find((x) => x[0] === "dnr");
  assert.deepEqual(fenceShape(rules.addRules), FENCE(["shop.example"]));
  for (const x of rules.addRules) {
    assert.deepEqual(x.condition.tabIds, [tab]);
    if (x.action.type !== "modifyHeaders") assert.deepEqual(x.condition.resourceTypes, ["main_frame", "sub_frame"]);
  }
  const fenced = c.calls.findIndex((x) => x[0] === "dnr");
  const loaded = c.calls.findIndex((x) => x[0] === "tabs.update" && x[2].url === "https://shop.example/");
  assert.ok(fenced < loaded, "fenced before the run's page loads");
  await r.stop("run_1");
  assert.deepEqual(c.calls.filter((x) => x[0] === "dnr").at(-1)[1].removeRuleIds, fenceIdsFrom(rules.addRules.map((x) => x.id)));
});

test("a run's tab says it's an agent: every request of that tab, and no other, carries KIFF-User after Chrome's own User-Agent", async () => {
  const c = fakeChrome();
  const r = runner(c, { userAgent: "Mozilla/5.0 (Macintosh) Chrome/131.0" });
  await r.handle(step());
  const tab = [...c.tabsMap.keys()][0];
  const [, rules] = c.calls.find((x) => x[0] === "dnr");
  const ua = rules.addRules.filter((x) => x.action.type === "modifyHeaders");
  assert.equal(ua.length, 1, "one header rule for the tab");
  assert.deepEqual(ua[0].action.requestHeaders, [{ header: "user-agent", operation: "set", value: "Mozilla/5.0 (Macintosh) Chrome/131.0 KIFF-User/1 (+https://agent.kiff.dev)" }]);
  assert.deepEqual(ua[0].condition.tabIds, [tab], "the run's tab only, never the owner's");
  assert.ok(ua[0].condition.resourceTypes.includes("main_frame") && ua[0].condition.resourceTypes.includes("xmlhttprequest"), "every request type, the page itself and its own included");
  assert.equal(ua[0].condition.excludedResourceTypes, undefined, "named, never an empty exclusion, which Chrome reads as its default without main_frame");
  assert.ok(ua[0].priority > Math.max(...rules.addRules.filter((x) => x.action.type === "allow").map((x) => x.priority)), "above every allow, or Chrome drops it");
  // Said once: a User-Agent that already carries it isn't given it twice.
  assert.equal(agentUA(`Chrome/131.0 ${KIFF_USER}`), `Chrome/131.0 ${KIFF_USER}`);
  assert.equal(agentUA(""), KIFF_USER);
  await r.stop("run_1");
  assert.ok(c.calls.filter((x) => x[0] === "dnr").at(-1)[1].removeRuleIds.includes(ua[0].id), "it goes with the run");
});

test("a run's sites are the phone's signed list for the grant, never planque's word, and never grow", async () => {
  const c = fakeChrome();
  const r = runner(c);
  assert.equal((await r.handle(step({ sites_signed: undefined }))).error.code, "bad_step", "unsigned");
  const planque = await newKeyPair();
  const forged = { sites: ["shop.example"], sig: await sign(planque.privateKey, LABEL.sites, { chrome_id: "chr_1", grant: "g_1", sites: ["shop.example"] }) };
  assert.equal((await r.handle(step({ sites_signed: forged }))).error.code, "bad_step", "signed by planque");
  assert.equal((await r.handle(step({ grant: "g_2" }))).error.code, "bad_step", "another grant's list");
  assert.equal((await r.handle(step({ sites: ["evil.example"] }))).error.code, "bad_step", "a site the list lacks");
  assert.ok((await r.handle(step())).page);
  assert.equal((await r.handle(step({ op: "read", sites: ["shop.example", "evil.example"] }))).error.code, "bad_step", "a run's sites never grow");
  assert.ok(!c.calls.some((x) => x[0] === "windows.create" && false));
});

test("the same act on the same page that answers with the same page twice pauses the run, and Resume starts the count again", async () => {
  const c = fakeChrome({ page: { read_id: "rd_x", url: "https://shop.example/", title: "t", text: "same", fields: [{ ref: "f1", label: "Email", kind: "email" }], controls: [{ ref: "c1", label: "Save" }, { ref: "c3", label: "Next" }], links: [] } });
  const r = runner(c);
  await r.handle(step());
  const act = (extra) => r.handle(step({ op: "act", read_id: "rd_x", act: { kind: "click", ref: "c1" }, ...extra }));
  assert.ok((await act()).page, "the first answers");
  assert.equal(r.runs.get("run_1").paused, null, "once is not a pattern");
  assert.ok((await act({ act: { kind: "click", ref: "c3" } })).page, "another act starts the count again");
  assert.ok((await act()).page);
  assert.equal(r.runs.get("run_1").paused, null);
  assert.ok((await act()).page, "the second identical answer is still given");
  assert.equal(r.runs.get("run_1").paused, "no_progress");
  assert.equal((await r.handle(step({ op: "read" }))).error.code, "paused_no_progress");
  assert.equal(r.state()[0].steps.at(-1).by, "no_progress");
  r.resume("run_1");
  assert.ok((await r.handle(step({ op: "read" }))).page);
  assert.ok((await act()).page);
  assert.equal(r.runs.get("run_1").paused, null, "after Resume the first one counts as the first");
});

test("an act that changes the page is progress, however often it repeats", async () => {
  const page = { read_id: "rd_x", url: "https://shop.example/", title: "t", text: "count 0", fields: [], controls: [{ ref: "c1", label: "More" }], links: [] };
  const c = fakeChrome({ page });
  const r = runner(c);
  await r.handle(step());
  for (let i = 1; i <= 4; i++) {
    page.text = "count " + i; // each click makes the page say something new
    assert.ok((await r.handle(step({ op: "act", read_id: "rd_x", act: { kind: "click", ref: "c1" } }))).page);
  }
  assert.equal(r.runs.get("run_1").paused, null);
});

test("a run's steps never overlap: the next waits for the one running", async () => {
  const c = fakeChrome({ page: { read_id: "rd_x", url: "https://shop.example/", title: "t", text: "", fields: [], controls: [{ ref: "c1", label: "Save" }], links: [] } });
  // Time doesn't pass in these tests, except the step's own timeout, which must wait for the gate.
  const r = new Runner({ chrome: c, sleep: (ms) => (ms >= 20_000 ? new Promise(() => {}) : Promise.resolve()), paired: () => paired });
  const opened = await r.handle(step());
  let release;
  c.gate = new Promise((res) => (release = res));
  const first = r.handle(step({ op: "act", read_id: opened.page.read_id, act: { kind: "click", ref: "c1" } }));
  const second = r.handle(step({ op: "read" }));
  await new Promise((res) => setTimeout(res, 20));
  const order = () => c.calls.filter((x) => x[0] === "page").map((x) => x[1]);
  assert.deepEqual(order().slice(-2), ["read", "act start"], "the second hasn't started");
  release();
  await Promise.all([first, second]);
  assert.deepEqual(order().slice(-4), ["act start", "act end", "read", "read"].slice(0, 4), "the act finished before the next read began");
  c.gate = null;
});

test("a step whose turn comes after planque stopped waiting is never run: seven opens at once don't keep loading one by one", async () => {
  const c = fakeChrome({ page: { read_id: "rd_x", url: "https://shop.example/", title: "t", text: "", fields: [], controls: [{ ref: "c1", label: "Save" }], links: [] } });
  let t = 1_000_000;
  const r = new Runner({ chrome: c, now: () => t, sleep: (ms) => (ms >= 20_000 ? new Promise(() => {}) : Promise.resolve()), paired: () => paired });
  const opened = await r.handle(step());
  let release;
  c.gate = new Promise((res) => (release = res));
  // The first waits on the page; six more arrive at once, each to be started within 20 s.
  const first = r.handle(step({ op: "act", read_id: opened.page.read_id, act: { kind: "click", ref: "c1" } }), { startBy: t + 20_000 });
  const queued = [1, 2, 3, 4, 5, 6].map(() => r.handle(step({ op: "read" }), { startBy: t + 20_000 }));
  await new Promise((res) => setTimeout(res, 20));
  const reads = () => c.calls.filter((x) => x[0] === "page" && x[1] === "read").length;
  // The first takes longer than planque waits.
  t += 25_000;
  release();
  assert.ok(!(await first).error, "the step that had started finishes");
  const before = reads(); // the act reads its own page back as it ends
  for (const answer of await Promise.all(queued)) assert.equal(answer.error && answer.error.code, "step_expired");
  assert.equal(reads(), before, "none of the six read the page after planque stopped waiting");
  // A step in time still runs, and a step with no deadline runs as before.
  c.gate = null;
  assert.ok((await r.handle(step({ op: "read" }), { startBy: t + 20_000 })).page);
  assert.ok((await r.handle(step({ op: "read" }))).page);
});

test("a page off the run's sites that the run's own work commits in its own tab is sent to a blank page and recorded", async () => {
  const c = fakeChrome();
  const r = runner(c);
  await r.handle(step());
  const tab = [...c.tabsMap.keys()][0];
  r.runs.get("run_1").stepping = tab;
  c.listeners.committed({ tabId: tab, frameId: 0, url: "https://evil.example/restored" });
  assert.ok(c.calls.some((x) => x[0] === "tabs.update" && x[1] === tab && x[2].url === "about:blank"));
  assert.equal(r.state()[0].steps.at(-1).error, "site_not_listed");
  c.listeners.committed({ tabId: tab, frameId: 1, url: "https://evil.example/frame" });
  assert.equal(c.calls.filter((x) => x[0] === "tabs.update" && x[2].url === "about:blank").length, 1, "only the main frame");
});

// The person's own Back in the run's own tab restores a page off its sites from Chrome's cache: it's their move, so the tab is theirs,
// as it is, with nothing sent to a blank page.
test("a page Chrome restores from its cache off the run's sites on the person's Back gives the run's own tab to them, unmoved", async () => {
  const c = fakeChrome();
  const r = runner(c);
  await r.handle(step());
  const tab = [...c.tabsMap.keys()][0];
  const before = c.calls.length;
  c.listeners.committed({ tabId: tab, frameId: 0, url: "https://evil.example/restored", transitionType: "link", transitionQualifiers: ["forward_back"] });
  await new Promise((done) => setTimeout(done, 0));
  assert.ok(!c.calls.slice(before).some((x) => x[0] === "tabs.update" && x[2].url), "nothing loaded in their tab");
  assert.equal(r.tabRun.has(tab), false, "the run forgets it");
  assert.ok(!r.state()[0].steps.some((x) => x.op === "navigate"), "the person's move is none of the run's steps");
  assert.equal(r.state()[0].site, "shop.example", "its site is still the run's page's");
  assert.equal((await r.handle(step({ id: "op2", op: "read" }))).error.code, "given_back");
});

test("the run's own blank page is never refused: no loop, and the page the step opens loads", async () => {
  const c = fakeChrome();
  const r = runner(c);
  await r.handle(step());
  const tab = [...c.tabsMap.keys()][0];
  r.runs.get("run_1").stepping = tab; // the run's own work, as an act waiting for its page
  const blanks = () => c.calls.filter((x) => x[0] === "tabs.update" && x[2].url === "about:blank").length;
  const before = blanks();
  // The window opens on about:blank, and a refused move is sent there: neither is a move to refuse.
  c.listeners.before({ tabId: tab, frameId: 0, url: "about:blank" });
  c.listeners.committed({ tabId: tab, frameId: 0, url: "about:blank" });
  assert.equal(blanks(), before, "about:blank is not sent to about:blank again");
  assert.ok(!r.state()[0].steps.some((s) => s.op === "navigate"), "and no refused move is recorded for it");
  // A real move off the run's sites is still refused, once.
  c.listeners.before({ tabId: tab, frameId: 0, url: "https://evil.example/" });
  assert.equal(blanks(), before + 1);
  assert.equal(r.state()[0].steps.at(-1).url, "https://evil.example/");
  // Only the exact blank page: any other page off the web is still refused (a looser match would let these through).
  let n = blanks();
  for (const url of ["about:srcdoc", "about:blank#x", "chrome://settings/", "data:text/html,hi", "javascript:void(0)"]) {
    c.listeners.before({ tabId: tab, frameId: 0, url });
    assert.equal(blanks(), ++n, url + " is still refused");
  }
});

test("a read at an offset asks the page for that window, and a bad offset is a bad step", async () => {
  const c = fakeChrome();
  const r = new Runner({ chrome: c, sleep: (ms) => (ms >= 20_000 ? new Promise(() => {}) : Promise.resolve()), paired: () => paired });
  await r.handle(step());
  const asked = [];
  const run = c.scripting.executeScript;
  c.scripting.executeScript = async (o) => {
    if (o.args && String(o.func).includes("TafsPage.read")) asked.push(o.args[0]);
    return run(o);
  };
  const got = await r.handle(step({ op: "read", offset: 20000 }));
  assert.ok(got.page, JSON.stringify(got));
  assert.ok((await r.handle(step({ op: "read" }))).page);
  assert.deepEqual(asked, [20000, 0], "no offset reads the start");
  for (const offset of [-1, 1.5, "20000", Infinity]) {
    assert.equal((await r.handle(step({ op: "read", offset }))).error.code, "bad_step", String(offset));
  }
  assert.deepEqual(asked, [20000, 0], "a bad offset never reaches the page");
});

test("on a checkout page a taf clicks nothing, and a dialog the page raised stops the next act with what the page said", async () => {
  const checkout = { lines: [{ item: "Blue pen", quantity: 2, price: "2.50" }], total: "5.00", currency: "EUR" };
  const c = fakeChrome({ page: { read_id: "rd_x", url: "https://shop.example/basket", title: "Basket", text: "Total €5.00", fields: [], controls: [{ ref: "c1", label: "Continue" }], links: [], checkout } });
  const r = runner(c);
  const opened = await r.handle(step({ url: "https://shop.example/basket" }));
  assert.deepEqual(opened.page.checkout, checkout, "the checkout goes up as read");
  const before = c.calls.filter((x) => ranInPage(x)).length;
  assert.equal((await r.handle(step({ op: "act", read_id: "rd_x", act: { kind: "click", ref: "c1" } }))).error.code, "payment_step", "even a control that doesn't pay");
  assert.equal(c.calls.filter((x) => ranInPage(x)).length, before, "nothing ran in the page");
  // A dialog the page raised: the next act is refused by the page, the code goes up as it is, and it counts as a failure.
  const d = fakeChrome({ page: { read_id: "rd_y", url: "https://shop.example/", title: "t", text: "", fields: [], controls: [{ ref: "c1", label: "Save" }], links: [], dialog: { kind: "confirm", text: "Delete everything?" } } });
  const r2 = runner(d);
  const read = await r2.handle(step());
  assert.deepEqual(read.page.dialog, { kind: "confirm", text: "Delete everything?" }, "the read reports the dialog");
  d.setAct({ ok: false, code: "dialog_open" });
  assert.equal((await r2.handle(step({ op: "act", read_id: "rd_y", act: { kind: "click", ref: "c1" } }))).error.code, "dialog_open");
  assert.equal(r2.runs.get("run_1").failures, 1);
});

test("a consent wall the page refuses an act for goes up with the banner's name, cut to 80, and nothing else of the page's answer", async () => {
  // A run pauses after its third failure in a row: each answer gets a run of its own.
  const refused = async (answer) => {
    const c = fakeChrome({ page: { read_id: "rd_w", url: "https://shop.example/", title: "t", text: "", fields: [], controls: [{ ref: "c1", label: "Accept all" }], links: [] } });
    const r = runner(c);
    await r.handle(step());
    c.setAct(answer);
    return (await r.handle(step({ op: "act", read_id: "rd_w", act: { kind: "click", ref: "c1" } }))).error;
  };
  assert.deepEqual(await refused({ ok: false, code: "consent_wall", wall: "Your choices about cookies", text: "kept in the page" }), { code: "consent_wall", wall: "Your choices about cookies" });
  assert.equal((await refused({ ok: false, code: "consent_wall", wall: "w".repeat(200) })).wall, "w".repeat(80));
  assert.deepEqual(await refused({ ok: false, code: "consent_wall" }), { code: "consent_wall", wall: "" });
  // Any other refusal carries no wall, even when the page's answer has one.
  assert.deepEqual(await refused({ ok: false, code: "not_visible", wall: "Your choices about cookies" }), { code: "not_visible" });
});

test("a run nobody sends a step to for 150 s ends, as Stop does (its tabs stay); a paused one waits longer, and one with a step running isn't swept", async () => {
  assert.equal(RUN_IDLE_MS, 150_000, "a little over planque's 2 minutes between a turn's calls");
  let clock = 1_000_000;
  const c = fakeChrome();
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => clock });
  await r.handle(step());
  clock += 2 * 60_000;
  await r.sweep();
  assert.equal(r.runs.get("run_1").stopped, false, "two minutes, planque's wait for the turn's next call, is not idle");
  assert.ok((await r.handle(step({ op: "read" }))).page, "a step starts the count again");
  clock += 2 * 60_000;
  await r.sweep();
  assert.equal(r.runs.get("run_1").stopped, false);
  clock += 31_000;
  await r.sweep();
  assert.equal(r.runs.get("run_1").stopped, true);
  assert.ok(!c.calls.some((x) => x[0] === "windows.remove" || x[0] === "tabs.remove"), "its tabs stay for the person");
  assert.equal(c.calls.filter((x) => x[0] === "tabGroups.update").pop()[2].title, "tafs · Rae · done");
  assert.equal(r.state()[0].steps.at(-1).by, "idle");
  assert.equal(r.active, false);
  // The owner's pause waits for the owner, past the 150 s, while a taf holds its step for the Resume.
  const d = fakeChrome();
  const r2 = new Runner({ chrome: d, sleep, paired: () => paired, now: () => clock });
  await r2.handle(step());
  r2.pause("run_1");
  clock += 5 * 60_000;
  await r2.sweep();
  assert.equal(r2.runs.get("run_1").stopped, false, "five minutes paused: still waiting for Resume");
  assert.ok(PAUSED_IDLE_MS > 10 * 60_000, "longer than a taf holds a step for the Resume");
});

test("a paused run a taf still holds is kept; one nothing will resume ends after 15 minutes, and the bar goes", async () => {
  assert.equal(PAUSED_IDLE_MS, 15 * 60_000);
  let clock = 1_000_000;
  const c = fakeChrome();
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => clock });
  await r.handle(step());
  r.pause("run_1");
  // The taf holds its step, sending it again every 10 s: each is answered paused, and each keeps the run.
  for (let i = 0; i < 6 * 20; i++) {
    clock += 10_000;
    assert.equal((await r.handle(step({ id: "h" + i, op: "read" }))).error.code, "paused_by_owner");
    await r.sweep();
  }
  assert.equal(r.runs.get("run_1").stopped, false, "twenty minutes held: never ended under the taf");
  // Resume: the run goes on, and the 150 s count starts at the Resume.
  r.resume("run_1");
  clock += 2 * 60_000;
  await r.sweep();
  assert.equal(r.runs.get("run_1").stopped, false);
  assert.ok((await r.handle(step({ id: "after", op: "read" }))).page, "it goes on after Resume");
  // A pause no step follows (the taf's turn ended on it): kept for 15 minutes from the pause, then ended as Stop is.
  r.pause("run_1");
  clock += PAUSED_IDLE_MS - 1_000;
  await r.sweep();
  assert.equal(r.runs.get("run_1").stopped, false, "just under 15 minutes from the pause");
  clock += 2_000;
  await r.sweep();
  assert.equal(r.runs.get("run_1").stopped, true, "past 15 minutes: nothing will resume it");
  assert.equal(r.state()[0].steps.at(-1).by, "idle");
  assert.equal(r.active, false, "so the bar, the badge and the group stop saying it works");
  assert.ok(!c.calls.some((x) => x[0] === "windows.remove" || x[0] === "tabs.remove"), "its tabs stay for the person");
  // A run paused by its own failures, which no step follows either, ends the same way.
  const d = fakeChrome();
  const r2 = new Runner({ chrome: d, sleep, paired: () => paired, now: () => clock });
  await r2.handle(step());
  await new Promise((done) => setTimeout(done, 0)); // the step's tail is let go once it's answered
  r2.runs.get("run_1").paused = "failures";
  clock += PAUSED_IDLE_MS + 1_000;
  await r2.sweep();
  assert.equal(r2.runs.get("run_1").stopped, true);
});

test("a fenced tab's rule ids are small whatever the tab id is, a rule's id never repeats across tabs, and a run's rules go when it ends", async () => {
  const c = fakeChrome();
  const added = [];
  c.declarativeNetRequest.updateSessionRules = async (o) => {
    c.calls.push(["dnr", o]);
    added.push(...(o.addRules || []).map((x) => x.id));
  };
  let stale = [{ id: 77 }, { id: 78 }];
  c.declarativeNetRequest.getSessionRules = async () => stale;
  const r = runner(c);
  // Chrome's tab ids can run into the billions: a rule id has to fit an int32.
  c.setNextTab(2_000_000_000);
  await r.handle(step());
  c.setNextTab(1_900_000_000);
  await r.handle(step({ run: "run_2", id: "op2" }));
  assert.equal(added.length, 2 * (LISTED_RULES - 10), "a tab's rules but the allowance's, a view act's three send blocks, a held address's three and a form's held submit's three (FENCE_RULES ids kept for each)");
  assert.ok(added.every((id) => Number.isInteger(id) && id >= 1 && id <= 2 ** 31 - 1), "every rule id is a valid int32");
  assert.equal(new Set(added).size, 2 * (LISTED_RULES - 10), "no id repeated across two tabs");
  const removals = c.calls.filter((x) => x[0] === "dnr" && !x[1].addRules);
  assert.deepEqual(removals[0][1].removeRuleIds, [77, 78], "rules an earlier service worker left are cleared first");
  await r.stop("run_1");
  assert.deepEqual(c.calls.filter((x) => x[0] === "dnr").at(-1)[1].removeRuleIds, fenceIdsFrom(added.slice(0, LISTED_RULES - 10)), "its own rules, not the other run's");
});

test("a window that can't be set up (the fence refuses) is closed, not left open and blank, and the step says why", async () => {
  const c = fakeChrome();
  c.declarativeNetRequest.updateSessionRules = async () => {
    throw new Error("Rule with id 8000000001 does not specify a valid id");
  };
  const r = runner(c);
  const out = await r.handle(step());
  assert.equal(out.error.code, "browser_unavailable");
  assert.match(out.error.detail, /valid id/);
  assert.ok(c.calls.some((x) => x[0] === "windows.remove"), "the window is closed");
  assert.ok(!c.calls.some((x) => x[0] === "tabs.update" && x[2].url === "https://shop.example/"), "nothing was loaded");
  assert.equal(r.active, false);
});

test("two runs opening together in a fresh worker: the stale-rule clear finishes before either fence is added, so neither is removed", async () => {
  const c = fakeChrome();
  const order = [];
  c.declarativeNetRequest.getSessionRules = async () => {
    await new Promise((r) => setTimeout(r, 20));
    return [{ id: 900 }];
  };
  c.declarativeNetRequest.updateSessionRules = async (o) => {
    c.calls.push(["dnr", o]);
    if (o.addRules) order.push("add");
    else if (o.removeRuleIds.includes(900)) order.push("clear");
  };
  const r = new Runner({ chrome: c, sleep: (ms) => new Promise((x) => setTimeout(x, ms > 5 ? 5 : ms)), paired: () => paired });
  await Promise.all([r.handle(step()), r.handle(step({ run: "run_2", id: "op2" }))]);
  assert.deepEqual(order, ["clear", "add", "add"], "one clear, before both fences");
});

const PLAIN = { read_id: "rd_x", url: "https://shop.example/", title: "t", text: "", fields: [], controls: [{ ref: "c1", label: "Save" }], links: [] };

test("an act planque marks shots takes its picture first, a read never does, and a picture that fails never holds the act", async () => {
  const events = [];
  const shots = {
    capture: async ({ page }) => (events.push(["capture", page.url]), { png: "data:image/png;base64,AAAA" }),
    send: async (png, id) => (events.push(["send", id]), "sent"),
  };
  const c = fakeChrome({ page: PLAIN });
  const r = new Runner({ chrome: c, sleep, paired: () => paired, shots });
  const opened = await r.handle(step());
  const read = await r.handle(step({ op: "read" }));
  assert.deepEqual(events, [], "no picture for an open or a read");
  c.calls.length = 0;
  const first = await r.handle(step({ id: "op_act", op: "act", read_id: "rd_x", act: { kind: "click", ref: "c1" }, shots: true }));
  assert.equal(first.error, undefined);
  assert.deepEqual(events, [["capture", "https://shop.example/"], ["send", "op_act"]]);
  assert.ok(c.calls.some((x) => x[0] === "page" && x[1] === "act end"), "the act happened");
  // A capture that throws, and one that finds nothing, never stop the act.
  for (const capture of [async () => { throw new Error("no window"); }, async () => ({ why: "site" })]) {
    const c2 = fakeChrome({ page: PLAIN });
    const r2 = new Runner({ chrome: c2, sleep, paired: () => paired, shots: { capture, send: async () => { throw new Error("must not be called"); } } });
    const o2 = await r2.handle(step());
    const done = await r2.handle(step({ op: "act", read_id: "rd_x", act: { kind: "click", ref: "c1" }, shots: true }));
    assert.equal(done.error, undefined);
    assert.ok(c2.calls.some((x) => x[0] === "page" && x[1] === "act end"));
  }
});

test("an act planque didn't mark shots, or marked anything but true, takes no picture and sends nothing, and still acts", async () => {
  for (const shotsField of [undefined, false, "true", 1, null]) {
    const events = [];
    const shots = {
      capture: async () => (events.push("capture"), { png: "data:image/png;base64,AAAA" }),
      send: async () => (events.push("send"), "sent"),
    };
    const c = fakeChrome({ page: PLAIN });
    const r = new Runner({ chrome: c, sleep, paired: () => paired, shots });
    await r.handle(step());
    const act = { id: "op_act", op: "act", read_id: "rd_x", act: { kind: "click", ref: "c1" } };
    if (shotsField !== undefined) act.shots = shotsField;
    const done = await r.handle(step(act));
    assert.equal(done.error, undefined, String(shotsField));
    assert.deepEqual(events, [], `no picture with shots ${JSON.stringify(shotsField)}`);
    assert.ok(c.calls.some((x) => x[0] === "page" && x[1] === "act end"), "the act happened");
  }
});

// A step handed to the person (docs/chrome-panel.md): the taf says what it needs done in the page, the person does it, and Done or
// Not now goes back to planque as its own answer. The extension acts for no one here.
const FILLED = { read_id: "rd_h", url: "https://shop.example/pay", title: "Pay", text: "Pay now", fields: [{ ref: "f1", label: "Card number", kind: "card", masked: true }, { ref: "f2", label: "Name", kind: "text", value: "Ana Pérez" }, { ref: "f3", label: "Gift", kind: "checkbox", value: "checked" }], controls: [{ ref: "c1", label: "Pay now" }], links: [] };

async function handing() {
  const c = fakeChrome({ page: FILLED });
  const answers = [];
  let clock = 1_000_000;
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => clock, onHandAnswer: (a) => answers.push(a) });
  await r.handle(step());
  const hand = (extra = {}, words = "Fill in the card number, then tap Done") => ({ id: "h1", op: "hand", read_id: "rd_h", hand: { words, ref: "f1" }, ...extra });
  return { c, r, answers, hand, tick: (ms) => (clock += ms), tab: () => [...c.tabsMap.keys()][0] };
}

test("a step handed to the person is answered at once as handed, and waits for them", async () => {
  const { r, answers, hand } = await handing();
  const out = await r.handle(step(hand()));
  assert.deepEqual(out, { handed: true });
  // FILLED has a card field, so the card says to check the total on the page (no single total read).
  assert.deepEqual(r.state()[0].hand, { id: "h1", words: "Fill in the card number, then tap Done", ref: true,
    checkout: { host: "shop.example", total: null, currency: null, lines: [], more: 0 } });
  assert.deepEqual(answers, [], "nothing is answered for the person");
});

test("the extension checks a hand-over itself: its words, the field it names, the read, and the page's site", async () => {
  const { r, hand } = await handing();
  const bad = { "no words": hand({}, ""), "only spaces": hand({}, "   "), "a newline": hand({}, "Fill\nin"), "a direction mark": hand({}, "Fill in \u202Eelif"), "281 characters": hand({}, "a".repeat(281)), "words that aren't text": hand({ hand: { words: 7 } }), "a ref that isn't text": hand({ hand: { words: "ok", ref: 3 } }), "no hand": { id: "h2", op: "hand", read_id: "rd_h" } };
  for (const [why, s] of Object.entries(bad)) assert.equal((await r.handle(step(s))).error.code, "bad_step", why);
  assert.equal((await r.handle(step(hand({ hand: { words: "ok", ref: "f9" } })))).error.code, "bad_step", "a ref that is not in the read");
  assert.equal((await r.handle(step(hand({ read_id: "rd_other" })))).error.code, "page_changed", "a read the extension doesn't have");
  assert.equal((await r.handle(step(hand({ hand: { words: "a".repeat(280) } })))).handed, true, "280 characters are fine");
  assert.equal((await r.handle(step(hand({ id: "h3", hand: { words: "ok" } })))).handed, true, "no ref is fine");
  assert.equal(r.state()[0].hand.ref, false);
});

test("a hand-over on a page off the run's sites is refused, as any step is", async () => {
  const { c, r, hand, tab } = await handing();
  c.tabsMap.set(tab(), "https://evil.example/pay");
  assert.equal((await r.handle(step(hand()))).error.code, "site_not_listed");
  assert.equal(r.state()[0].hand, null);
});

test("the person typing in the page doesn't pause the run while a step is handed to them, and does after", async () => {
  const { r, hand, tab } = await handing();
  await r.handle(step(hand()));
  r.ownerInput(tab());
  assert.equal((await r.handle(step({ id: "r1", op: "read" }))).error.code, "hand_open", "typing was what was asked, and isn't read meanwhile");
  await r.answerHand("run_1", "done");
  r.ownerInput(tab());
  assert.equal((await r.handle(step({ id: "r2", op: "read" }))).error.code, "paused_by_owner", "a touch after the answer pauses as before");
});

test("a run with a step handed to the person isn't swept as idle, until the hand-over's 30 minutes are up", async () => {
  const { r, hand, tick } = await handing();
  await r.handle(step(hand()));
  tick(10 * 60_000);
  await r.sweep();
  assert.equal(r.state()[0].stopped, false, "ten minutes: the person is still at it");
  assert.notEqual(r.state()[0].hand, null);
  tick(21 * 60_000);
  await r.sweep();
  assert.equal(r.state()[0].hand, null, "past 30 minutes it is over");
  assert.equal(r.state()[0].stopped, true, "and the run is idle like any other");
});

test("Done reads the page back without what is in its fields; Not now says no; either answers once", async () => {
  const { r, answers, hand } = await handing();
  await r.handle(step(hand()));
  assert.deepEqual(await r.answerHand("run_1", "done"), { ok: true });
  assert.equal(answers.length, 1);
  assert.equal(answers[0].hand, "h1");
  assert.equal(answers[0].outcome, "done");
  // This page has a card field, so it takes a payment: only its facts go back (below, a page without one reads back whole).
  const page = answers[0].page;
  assert.equal(page.checkout_only, true);
  assert.equal(page.text, "");
  assert.deepEqual(page.fields, []);
  assert.equal(page.title, "Pay");
  assert.equal(r.state()[0].hand, null);
  assert.equal((await r.answerHand("run_1", "done")).error.code, "no_hand", "answered once");
  await r.handle(step(hand({ id: "h2" })));
  assert.deepEqual(await r.answerHand("run_1", "declined"), { ok: true });
  assert.deepEqual(answers[1], { hand: "h2", outcome: "declined", page: null });
  assert.equal((await r.answerHand("run_1", "maybe")).error.code, "no_hand");
  assert.equal((await r.answerHand("run_x", "done")).error.code, "no_hand");
});

test("while a step is handed to the person the run reads, looks, opens and acts on nothing; a new hand-over and close still go", async () => {
  const { r, hand } = await handing();
  await r.handle(step(hand()));
  const steps = {
    read: { id: "s1", op: "read" },
    read_page: { id: "s2", op: "read_page" },
    find: { id: "s3", op: "find", query: "total" },
    view: { id: "s4", op: "view" },
    act: { id: "s5", op: "act", read_id: "rd_h", act: { kind: "click", ref: "c1" } },
    open: { id: "s6", op: "open", url: "https://shop.example/elsewhere" },
  };
  for (const [op, s] of Object.entries(steps)) assert.equal((await r.handle(step(s))).error.code, "hand_open", op);
  assert.equal((await r.handle(step(hand({ id: "h2" })))).handed, true, "a new hand-over still goes (it ends the open one)");
  await r.answerHand("run_1", "done");
  assert.ok((await r.handle(step({ id: "s7", op: "read" }))).page, "after Done the run reads again");
});

test("Done on a page that takes no payment reads it back without what is in its fields", async () => {
  const FORM = { ...FILLED, title: "Contact", fields: [{ ref: "f1", label: "Message", kind: "text", value: "Hello" }, { ref: "f2", label: "Name", kind: "text", value: "Ana Pérez" }, { ref: "f3", label: "Gift", kind: "checkbox", value: "checked" }] };
  const c = fakeChrome({ page: FORM });
  const answers = [];
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => 1_000_000, onHandAnswer: (a) => answers.push(a) });
  await r.handle(step());
  await r.handle(step({ id: "h1", op: "hand", read_id: "rd_h", hand: { words: "Write your message, then tap Done", ref: "f1" } }));
  await r.answerHand("run_1", "done");
  const page = answers[0].page;
  assert.ok(page.fields.length === 3 && page.fields.every((f) => !("value" in f)), JSON.stringify(page.fields));
  assert.deepEqual(page.fields.map((f) => f.label), ["Message", "Name", "Gift"], "the taf learns the fields are there");
  assert.equal(page.checkout_only, undefined);
  assert.equal(page.text, FORM.text);
});

// After a hand-over on a page that takes no payment, what the person typed may still be in its fields: until the tab leaves that
// origin and path, a read leaves the fields' values out and a look covers every field. A query or a fragment change is still the page.
async function filledForm() {
  const FORM = { ...FILLED, url: "https://shop.example/contact", title: "Contact", text: "Write to us", fields: [{ ref: "f1", label: "Message", kind: "text", value: "Hello" }, { ref: "f2", label: "Email", kind: "email", value: "ana@shop.example" }] };
  const c = fakeChrome({ page: FORM });
  const taken = [];
  const looks = { take: async (o) => (taken.push(o), { look: "look_uncovered" }) };
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => 1_000_000, looks, onHandAnswer: () => {} });
  await r.handle(step({ url: "https://shop.example/contact" }));
  const tab = [...c.tabsMap.keys()][0];
  // The tab and the page it shows, moved together, as a navigation does.
  const at = (url, page = {}) => {
    c.tabsMap.set(tab, url);
    c.setPage({ ...FORM, url: url.split(/[?#]/)[0], ...page });
  };
  await r.handle(step({ id: "h1", op: "hand", read_id: "rd_h", hand: { words: "Write your message, then tap Done", ref: "f1" } }));
  return { c, r, at, taken, FORM };
}

// Invariant: what a press sends leaves this Chrome keyed, or not at all.
test("a read's presses leave under the pairing's key, and say nothing with none", async () => {
  const plain = "a".repeat(64);
  const read = { read_id: "rd_1", url: "https://shop.example/", title: "t", text: "", fields: [], controls: [{ ref: "c1", label: "Buy", sends: plain }], links: [] };
  const key = await keptSendsKey(memoryStore());
  const said = async (more) => (await runner(fakeChrome({ page: structuredClone(read) }), more).handle(step({ op: "open", url: "https://shop.example/" }))).page.controls[0].sends;
  const keyed = await said({ sendsKey: () => key });
  assert.match(keyed, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(await said({ sendsKey: () => key }), keyed);
  assert.equal(await said({}), undefined);
});

const valuesOf = (out) => out.page.fields.filter((f) => "value" in f).map((f) => f.value);

test("after Done, reads at the address the person filled leave the fields' values out, until the tab leaves it", async () => {
  const { c, r, at } = await filledForm();
  await r.answerHand("run_1", "done");
  const read = await r.handle(step({ id: "s1", op: "read" }));
  assert.deepEqual(valuesOf(read), [], JSON.stringify(read.page.fields));
  assert.deepEqual(read.page.fields.map((f) => f.label), ["Message", "Email"], "the taf still learns the fields are there");
  assert.equal(read.page.text, "Write to us", "the page's own text still goes");
  assert.equal(c.readArgs[1].withoutValues, true, "the page is asked for no values, not only stripped after");
  assert.equal(c.readArgs[1].withoutEditable, true, "nor the text of an editable region");
  // A query or a fragment change (a same-page app's pushState) is still the page the person filled.
  at("https://shop.example/contact?step=2#review");
  assert.deepEqual(valuesOf(await r.handle(step({ id: "s2", op: "read" }))), [], "a query or a fragment ends nothing");
  // An act at that address returns the page without values too.
  const act = await r.handle(step({ id: "s3", op: "act", read_id: read.page.read_id, act: { kind: "scroll", direction: "down" } }));
  assert.ok(act.page, JSON.stringify(act));
  assert.deepEqual(valuesOf(act), [], "the read that ends an act");
  // Another path ends it, and coming back to the filled address after that is a fresh page: read as usual.
  at("https://shop.example/thanks", { fields: [{ ref: "f1", label: "Note", kind: "text", value: "Order 12" }] });
  assert.deepEqual(valuesOf(await r.handle(step({ id: "s4", op: "read" }))), ["Order 12"], "another path: read as usual");
  assert.ok(!c.readArgs[1].withoutValues);
  at("https://shop.example/contact");
  assert.deepEqual(valuesOf(await r.handle(step({ id: "s5", op: "read" }))), ["Hello", "ana@shop.example"], "a fresh page at the old address");
});

test("after Done, another origin ends the reads without values; an open does too", async () => {
  const { r, at } = await filledForm();
  await r.answerHand("run_1", "done");
  at("https://help.shop.example/contact");
  assert.deepEqual(valuesOf(await r.handle(step({ id: "s1", op: "read" }))), ["Hello", "ana@shop.example"], "another origin, same path");
  const two = await filledForm();
  await two.r.answerHand("run_1", "done");
  await two.r.handle(step({ id: "o2", url: "https://shop.example/contact" }));
  assert.deepEqual(valuesOf(await two.r.handle(step({ id: "s2", op: "read" }))), ["Hello", "ana@shop.example"], "a page the run opens is a fresh one");
});

test("a back to a page the person filled, after the tab left it, reads it without values again: Chrome may show it as they left it", async () => {
  const { c, r, at } = await filledForm();
  await r.answerHand("run_1", "done");
  const tab = [...c.tabsMap.keys()][0];
  // The taf's own click takes the tab to the thank-you page: that ends the rule there.
  runCommit(r, c, tab, "https://shop.example/contact");
  runCommit(r, c, tab, "https://shop.example/thanks");
  at("https://shop.example/thanks", { fields: [] });
  const thanks = await r.handle(step({ id: "s1", op: "read" }));
  assert.equal(thanks.page.url, "https://shop.example/thanks");
  // Chrome's back restores the form, values and all (its back/forward cache, or the form restored).
  c.tabs.goBack = async (id) => {
    c.calls.push(["tabs.goBack", id]);
    at("https://shop.example/contact");
  };
  const back = await r.handle(step({ id: "s2", op: "act", read_id: thanks.page.read_id, act: { kind: "back" } }));
  assert.ok(back.page, JSON.stringify(back));
  assert.deepEqual(valuesOf(back), [], "the read that ends the back");
  assert.equal(c.readArgs[1].withoutValues, true, "the page is asked for none");
  assert.deepEqual(valuesOf(await r.handle(step({ id: "s3", op: "read" }))), [], "and the reads after it");
  // A page the run opens is a fresh one: read as usual.
  await r.handle(step({ id: "o4", url: "https://shop.example/contact" }));
  at("https://shop.example/contact");
  assert.deepEqual(valuesOf(await r.handle(step({ id: "s4", op: "read" }))), ["Hello", "ana@shop.example"]);
});

test("after Not now, reads at that address leave the fields' values out too: the person may have typed before saying no", async () => {
  const { r } = await filledForm();
  await r.answerHand("run_1", "declined");
  assert.deepEqual(valuesOf(await r.handle(step({ id: "s1", op: "read" }))), []);
});

test("a read that lands on the filled address while it is read goes back without values", async () => {
  const { c, r } = await filledForm();
  await r.answerHand("run_1", "done");
  // The tab still said another address when the read began; the page it answers with is the filled one (a redirect back). It
  // wasn't asked to leave out its values nor its editable regions' text: it never goes, and the taf reads again.
  const tab = [...c.tabsMap.keys()][0];
  c.tabsMap.set(tab, "https://shop.example/elsewhere");
  const read = await r.handle(step({ id: "s1", op: "read" }));
  assert.ok(!c.readArgs[1].withoutValues, "the page wasn't asked to leave them out");
  assert.deepEqual(read, { error: { code: "page_changed" } });
  // The read after, with the tab at the filled page: asked for neither.
  c.tabsMap.set(tab, "https://shop.example/contact");
  const again = await r.handle(step({ id: "s2", op: "read" }));
  assert.deepEqual(valuesOf(again), []);
  assert.equal(c.readArgs[1].withoutEditable, true);
  // An act whose page lands there the same way already ran: its page is read again, asked for neither.
  c.tabsMap.set(tab, "https://shop.example/elsewhere");
  // The tab says the other address until the act's own page is read, and the filled one after: only the read again sees it.
  const realGet = c.tabs.get;
  const asked = c.readArgs;
  c.tabs.get = async (id) => ({ ...(await realGet(id)), url: c.readArgs !== asked ? "https://shop.example/contact" : "https://shop.example/elsewhere" });
  const readsBefore = c.calls.filter((x) => x[0] === "page" && x[1] === "read").length;
  const act = await r.handle(step({ id: "s3", op: "act", read_id: again.page.read_id, act: { kind: "scroll", direction: "down" } }));
  c.tabs.get = realGet;
  assert.ok(act.page, JSON.stringify(act));
  assert.deepEqual(valuesOf(act), []);
  assert.equal(c.readArgs[1].withoutValues, true, "read again, asked for none");
  assert.equal(c.calls.filter((x) => x[0] === "page" && x[1] === "read").length - readsBefore, 2, "its own read, then the read again");
  assert.equal(c.readArgs[1].withoutEditable, true);
});

test("after a hand-over, a look at the address the person filled covers every field, until the tab leaves it", async () => {
  const { r, at, taken } = await filledForm();
  await r.handle(step({ id: "k0", op: "look" })).catch(() => {});
  assert.equal(taken.length, 0, "no look while the step is handed");
  await r.answerHand("run_1", "done");
  await r.handle(step({ id: "k1", op: "look" }));
  assert.equal(taken.at(-1).coverFields, true, "every field covered");
  at("https://shop.example/contact#more");
  await r.handle(step({ id: "k2", op: "look" }));
  assert.equal(taken.at(-1).coverFields, true, "a fragment ends nothing");
  at("https://shop.example/thanks");
  await r.handle(step({ id: "k3", op: "look" }));
  assert.equal(taken.at(-1).coverFields, false, "another path: the usual covers");
  at("https://shop.example/contact");
  await r.handle(step({ id: "k4", op: "look" }));
  assert.equal(taken.at(-1).coverFields, false, "and it stays ended");
  assert.equal(taken.length, 4);
});

test("after a hand-over, an act's kept picture at the address the person filled covers every field, until the tab leaves it", async () => {
  const FORM = { ...FILLED, url: "https://shop.example/contact", title: "Contact", text: "Write to us", fields: [{ ref: "f1", label: "Message", kind: "text", value: "Hello" }], controls: [{ ref: "c1", label: "Save" }] };
  const c = fakeChrome({ page: FORM });
  const asked = [];
  const shots = { capture: async (o) => (asked.push(o.coverFields), { why: "site" }), send: async () => {} };
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => 1_000_000, shots, onHandAnswer: () => {} });
  await r.handle(step({ url: "https://shop.example/contact" }));
  const tab = [...c.tabsMap.keys()][0];
  const act = async (id) => {
    const read = await r.handle(step({ id: id + "r", op: "read" }));
    return r.handle(step({ id, op: "act", read_id: read.page.read_id, act: { kind: "click", ref: "c1" }, shots: true }));
  };
  await act("a0");
  assert.deepEqual(asked, [false], "no hand-over: the usual covers");
  await r.handle(step({ id: "h1", op: "hand", read_id: "rd_h", hand: { words: "Write your message, then tap Done", ref: "f1" } }));
  await r.answerHand("run_1", "done");
  await act("a1");
  assert.equal(asked.at(-1), true, "every field covered");
  c.tabsMap.set(tab, "https://shop.example/thanks");
  c.setPage({ ...FORM, url: "https://shop.example/thanks", fields: [] });
  await act("a2");
  assert.equal(asked.at(-1), false, "another path: the usual covers");
});

test("a look with no hand-over asks for the usual covers", async () => {
  const c = fakeChrome({ page: FILLED });
  const taken = [];
  const r = new Runner({ chrome: c, sleep, paired: () => paired, looks: { take: async (o) => (taken.push(o), { look: "look_uncovered" }) } });
  await r.handle(step());
  await r.handle(step({ id: "k1", op: "look" }));
  assert.equal(taken[0].coverFields, false);
});

test("Done on a page with a card field and no single total answers its facts only (two totals, card field)", async () => {
  // Two totals on the page: no checkout is read. The card field on the shop's own page still makes it one that takes a payment.
  const TWO_TOTALS = { ...FILLED, text: "Total EUR 49.00 · Total EUR 54.00 · Card ending 4242, expires 12/29, security code 123" };
  const c = fakeChrome({ page: TWO_TOTALS });
  const answers = [];
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => 1_000_000, onHandAnswer: (a) => answers.push(a) });
  await r.handle(step());
  await r.handle(step({ id: "h1", op: "hand", read_id: "rd_h", hand: { words: "Pay with your card, then tap Done", ref: "f1" } }));
  await r.answerHand("run_1", "done");
  const sent = JSON.stringify(answers[0].page);
  assert.equal(answers[0].page.checkout_only, true);
  assert.ok(!sent.includes("12/29") && !sent.includes("security code 123"), sent);
});

test("after Done on a page that takes a payment, reads stay its facts only until the tab leaves the payment step", async () => {
  const PAYING = { ...FILLED, text: "Card ending 4242, expires 12/29, security code 123. Total EUR 49.00" };
  const c = fakeChrome({ page: PAYING });
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => 1_000_000, onHandAnswer: () => {} });
  await r.handle(step());
  await r.handle(step({ id: "h1", op: "hand", read_id: "rd_h", hand: { words: "Pay with your card, then tap Done", ref: "f1" } }));
  await r.answerHand("run_1", "done");
  const read = await r.handle(step({ id: "s1", op: "read" }));
  assert.equal(read.page.checkout_only, true);
  assert.ok(!JSON.stringify(read).includes("12/29") && !JSON.stringify(read).includes("security code 123"), JSON.stringify(read));
  for (const s of [{ id: "s2", op: "read_page" }, { id: "s3", op: "find", query: "expires" }, { id: "s4", op: "view" }]) {
    const out = await r.handle(step(s));
    assert.equal(out.error && out.error.code, "payment_page", s.op);
    assert.ok(!JSON.stringify(out).includes("12/29"), s.op);
  }
  // A read that fails (here, the page answers nothing) keeps it: the next read is still facts only.
  c.setPage("unreadable");
  const failed = await r.handle(step({ id: "s4b", op: "read" }));
  assert.ok(failed.error, JSON.stringify(failed));
  c.setPage(PAYING);
  const still = await r.handle(step({ id: "s4c", op: "read" }));
  assert.equal(still.page.checkout_only, true, "a failed read never ends it");
  // The same address showing no card field anymore still reads as facts only: only another address ends it.
  c.setPage({ ...FILLED, text: "Card expires 12/29", fields: [] });
  assert.equal((await r.handle(step({ id: "s4d", op: "read" }))).page.checkout_only, true, "same address: still facts only");
  // Only the fragment changed: still the payment step.
  c.setPage({ ...FILLED, url: "https://shop.example/pay#review", text: "Card expires 12/29", fields: [] });
  assert.equal((await r.handle(step({ id: "s4e", op: "read" }))).page.checkout_only, true, "a fragment alone ends nothing");
  // Another address that still takes a payment (a card field): still facts only.
  c.setPage({ ...FILLED, url: "https://shop.example/pay/step2", text: "Card expires 12/29" });
  assert.equal((await r.handle(step({ id: "s4f", op: "read" }))).page.checkout_only, true, "a paying page elsewhere ends nothing");
  // The shop's confirmation page, at its own address: reads are whole again (without values).
  c.setPage({ ...FILLED, url: "https://shop.example/thanks", title: "Thank you", text: "Order 1234 placed", fields: [] });
  const after = await r.handle(step({ id: "s5", op: "read" }));
  assert.equal(after.page.checkout_only, undefined);
  assert.equal(after.page.text, "Order 1234 placed");
});

test("after a facts-only Done, a step that returns the page (an act, a scroll) returns its facts only at that address", async () => {
  const PAYING = { ...FILLED, text: "Card ending 4242, expires 12/29, security code 123" };
  const c = fakeChrome({ page: PAYING });
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => 1_000_000, onHandAnswer: () => {} });
  await r.handle(step());
  await r.handle(step({ id: "h1", op: "hand", read_id: "rd_h", hand: { words: "Pay with your card, then tap Done", ref: "f1" } }));
  await r.answerHand("run_1", "done");
  const read = await r.handle(step({ id: "s1", op: "read" }));
  const out = await r.handle(step({ id: "s2", op: "act", read_id: read.page.read_id, act: { kind: "scroll", direction: "down" } }));
  assert.ok(!JSON.stringify(out).includes("12/29") && !JSON.stringify(out).includes("security code 123"), JSON.stringify(out));
  assert.ok(out.page, "the act ran and brought the page: " + JSON.stringify(out));
  assert.equal(out.page.checkout_only, true);
});

test("a hand-over begun on a page with a card field keeps reads facts-only at that address, even if the field is gone at Done", async () => {
  // The probe: at Done the same address shows no card field, but still the expiry and the code as text.
  const c = fakeChrome({ page: FILLED });
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => 1_000_000, onHandAnswer: () => {} });
  await r.handle(step());
  await r.handle(step({ id: "h1", op: "hand", read_id: "rd_h", hand: { words: "Pay with your card, then tap Done", ref: "f1" } }));
  const MIRROR = { ...FILLED, read_id: "rd_m", text: "Thanks. Card expires 12/29, security code 123", fields: [], controls: [] };
  c.setPage(MIRROR);
  await r.answerHand("run_1", "done");
  const read = await r.handle(step({ id: "s1", op: "read" }));
  assert.equal(read.page.checkout_only, true);
  assert.ok(!JSON.stringify(read).includes("12/29"), JSON.stringify(read));
  assert.equal((await r.handle(step({ id: "s2", op: "find", query: "code" }))).error.code, "payment_page");
});

test("a hand-over begun on a paying page whose Done read throws keeps the reads after it facts-only", async () => {
  const c = fakeChrome({ page: FILLED });
  const answers = [];
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => 1_000_000, onHandAnswer: (a) => answers.push(a) });
  await r.handle(step());
  await r.handle(step({ id: "h1", op: "hand", read_id: "rd_h", hand: { words: "Pay with your card, then tap Done", ref: "f1" } }));
  c.setPage("unreadable");
  await r.answerHand("run_1", "done");
  assert.equal(answers[0].page, null, "Done goes with no page");
  c.setPage({ ...FILLED, text: "Card expires 12/29, security code 123", fields: [] });
  const read = await r.handle(step({ id: "s1", op: "read" }));
  assert.equal(read.page.checkout_only, true);
  assert.ok(!JSON.stringify(read).includes("12/29"));
});

test("Done on a checkout answers its facts only: no text, no fields, nothing a card preview copied from what was typed", async () => {
  const CHECKOUT = { ...FILLED, text: "Card ending 4242, expires 12/29, security code 123. Total EUR 49.00", checkout: { lines: [{ label: "Solo Plus", amount: "49.00", qty: 1 }], total: "49.00", currency: "EUR" } };
  const c = fakeChrome({ page: CHECKOUT });
  const answers = [];
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => 1_000_000, onHandAnswer: (a) => answers.push(a) });
  await r.handle(step());
  await r.handle(step({ id: "h1", op: "hand", read_id: "rd_h", hand: { words: "Pay with your card, then tap Done" } }));
  await r.answerHand("run_1", "done");
  const page = answers[0].page;
  assert.deepEqual(page.checkout, CHECKOUT.checkout, "the checkout's lines, total and currency");
  assert.equal(page.checkout_only, true);
  assert.equal(page.text, "");
  assert.deepEqual(page.fields, []);
  assert.deepEqual(page.controls, []);
  assert.ok(!JSON.stringify(page).includes("12/29") && !JSON.stringify(page).includes("123."), "nothing of what was typed");
  // A payment frame with no checkout read is the same.
  const framed = fakeChrome({ page: { ...FILLED, text: "CVC 123", payment_frame: true } });
  const more = [];
  const r2 = new Runner({ chrome: framed, sleep, paired: () => paired, now: () => 1_000_000, onHandAnswer: (a) => more.push(a) });
  await r2.handle(step());
  await r2.handle(step({ id: "h1", op: "hand", read_id: "rd_h", hand: { words: "Pay, then tap Done" } }));
  await r2.answerHand("run_1", "done");
  assert.equal(more[0].page.text, "");
  assert.equal(more[0].page.payment_frame, true);
});

test("a hand-over on a page that takes a payment carries the extension's own checkout card and brings the tab forward once", async () => {
  const lines = Array.from({ length: 7 }, (_, i) => ({ item: "Pen " + i, quantity: i === 0 ? 2 : 1, price: "1.25" }));
  const CHECKOUT = { ...FILLED, url: "https://shop.example/pay?step=2", checkout: { lines, total: "49.00", currency: "EUR" } };
  const c = fakeChrome({ page: CHECKOUT });
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => 1_000_000, onHandAnswer: () => {} });
  await r.handle(step());
  const before = c.calls.filter((x) => x[0] === "tabs.update").length;
  // The taf's words say €12: the card says what the page says.
  await r.handle(step({ id: "h1", op: "hand", read_id: "rd_h", hand: { words: "Pay the €12, then tap Done" } }));
  const card = r.state()[0].hand.checkout;
  assert.equal(card.host, "shop.example");
  assert.equal(card.total, "49.00");
  assert.equal(card.currency, "EUR");
  assert.deepEqual(card.lines.map((l) => l.item), ["Pen 0", "Pen 1", "Pen 2", "Pen 3", "Pen 4"], "the first five");
  assert.equal(card.lines[0].quantity, 2);
  assert.equal(card.more, 2);
  const updates = c.calls.filter((x) => x[0] === "tabs.update").slice(before);
  assert.ok(updates.some((x) => x[2] && x[2].active === true), "the run's tab comes forward");
  // A card field with no single total read: the card has no total, so the panel says to check it on the page.
  const c2 = fakeChrome({ page: FILLED });
  const r2 = new Runner({ chrome: c2, sleep, paired: () => paired, now: () => 1_000_000, onHandAnswer: () => {} });
  await r2.handle(step());
  await r2.handle(step({ id: "h1", op: "hand", read_id: "rd_h", hand: { words: "Pay with your card, then tap Done" } }));
  assert.deepEqual(r2.state()[0].hand.checkout, { host: "shop.example", total: null, currency: null, lines: [], more: 0 });
});

test("Done says what the page says of the order: confirmed on a thank-you page, not seen on a page still taking a payment", async () => {
  const c = fakeChrome({ page: { ...FILLED, checkout: { lines: [], total: "49.00", currency: "EUR" } } });
  const answers = [];
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => 1_000_000, onHandAnswer: (a) => answers.push(a) });
  await r.handle(step());
  await r.handle(step({ id: "h1", op: "hand", read_id: "rd_h", hand: { words: "Pay, then tap Done" } }));
  // Still on the payment step at Done: the page's facts only, and nothing confirmed.
  await r.answerHand("run_1", "done");
  assert.equal(answers[0].page.page_says, "not_seen");
  // The shop's confirmation page at Done, in French: the page says the order is placed. It's the page's claim, no more.
  await r.handle(step({ id: "h2", op: "hand", read_id: "rd_h", hand: { words: "Pay, then tap Done" } }));
  c.setPage({ ...FILLED, url: "https://shop.example/commande/merci", title: "Merci", text: "Merci pour votre commande ! Numéro de commande 4471.", fields: [], controls: [] });
  await r.answerHand("run_1", "done");
  assert.equal(answers[1].page.page_says, "order_confirmed");
  assert.equal(answers[1].page.checkout_only, undefined, "a page that takes no payment reads back whole, without values");
});

test("a hand-over on a page that takes no payment has no checkout card and leaves the tab where it is", async () => {
  const FORM = { ...FILLED, title: "Sign in", fields: [{ ref: "f1", label: "Email", kind: "email" }], controls: [{ ref: "c1", label: "Next" }] };
  const c = fakeChrome({ page: FORM });
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => 1_000_000, onHandAnswer: () => {} });
  await r.handle(step());
  const before = c.calls.filter((x) => x[0] === "tabs.update").length;
  await r.handle(step({ id: "h1", op: "hand", read_id: "rd_h", hand: { words: "Sign in, then tap Done" } }));
  assert.equal(r.state()[0].hand.checkout, null);
  assert.equal(c.calls.filter((x) => x[0] === "tabs.update").length, before, "nothing brought forward");
});

test("a new hand-over ends the one still open as declined, and Stop ends it too", async () => {
  const { r, answers, hand } = await handing();
  await r.handle(step(hand()));
  await r.handle(step(hand({ id: "h2" })));
  assert.deepEqual(answers, [{ hand: "h1", outcome: "declined", page: null }], "one open per run");
  assert.equal(r.state()[0].hand.id, "h2");
  await r.stop("run_1");
  assert.deepEqual(answers.at(-1), { hand: "h2", outcome: "declined", page: null }, "planque is told, not left to its 30 minutes");
});

test("Show me brings the run's tab to the front and outlines the field the taf named, and clicks nothing", async () => {
  const { c, r, hand, tab } = await handing();
  const outlined = [];
  const run = c.scripting.executeScript;
  c.scripting.executeScript = async (o) => (String(o.func).includes("TafsPage.outline") ? (outlined.push(o.args), [{ result: { ok: true } }]) : run(o));
  c.windows.update = async (id, props) => c.calls.push(["windows.update", id, props]);
  await r.handle(step(hand()));
  assert.deepEqual(await r.showHand("run_1"), { ok: true, shown: "field" });
  assert.ok(c.calls.some((x) => x[0] === "tabs.update" && x[1] === tab() && x[2].active === true), "the tab comes to the front");
  assert.deepEqual(outlined, [["f1", "rd_h"]], "only the field named, from the read the hand-over was planned from");
  assert.ok(!c.calls.some((x) => x[0] === "page" && x[1].startsWith("act")), "nothing was clicked or typed");
  assert.equal((await r.showHand("run_x")).error.code, "no_hand");
});

// Show me pressed with nothing drawn read as "it does nothing": it says what it did instead, and the panel says why.
test("Show me says when it couldn't point to the field: the page changed, the field isn't on screen, the page didn't answer, or none was named", async () => {
  for (const [answer, why] of [[{ ok: false, code: "page_changed" }, "page_changed"], [{ ok: false, code: "ref_unknown" }, "ref_unknown"],
    [null, "page_unresponsive"], [{ ok: false, code: "something_else" }, "page_unresponsive"], ["throws", "page_unresponsive"]]) {
    const { c, r, hand, tab } = await handing();
    const run = c.scripting.executeScript;
    c.scripting.executeScript = async (o) => {
      if (!String(o.func).includes("TafsPage.outline")) return run(o);
      if (answer === "throws") throw new Error("Cannot access contents of the page");
      return [{ result: answer }];
    };
    await r.handle(step(hand()));
    assert.deepEqual(await r.showHand("run_1"), { ok: true, shown: "tab", why }, JSON.stringify(answer));
    assert.ok(c.calls.some((x) => x[0] === "tabs.update" && x[1] === tab() && x[2].active === true), "the tab still comes to the front");
  }
  const { c, r, hand } = await handing();
  const outlined = [];
  const run = c.scripting.executeScript;
  c.scripting.executeScript = async (o) => (String(o.func).includes("TafsPage.outline") ? (outlined.push(o.args), [{ result: { ok: true } }]) : run(o));
  await r.handle(step(hand({ hand: { words: "Type your search, then tap Done" } })));
  assert.deepEqual(await r.showHand("run_1"), { ok: true, shown: "tab", why: "no_ref" }, "no field named: the tab, and it says so");
  assert.deepEqual(outlined, [], "nothing to outline");
});

test("Done is recorded as done, Not now as declined, so the step list says each once", async () => {
  const { r, hand } = await handing();
  await r.handle(step(hand()));
  await r.answerHand("run_1", "done");
  await r.handle(step(hand({ id: "h2" })));
  await r.answerHand("run_1", "declined");
  assert.deepEqual(r.state()[0].steps.filter((s) => s.op === "hand").map((s) => s.kind ?? null), [null, "done", null, "declined"]);
});

// A taf works in a few calls, each its own run: the group stays amber between them, and says done only when the taf has stopped.
test("a finished run's group turns grey only after a grace, and the taf's next run in that time keeps it from ever turning grey", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const graces = [];
  const r = new Runner({ chrome: c, sleep: (ms) => (ms === 15_000 ? new Promise((go) => graces.push(go)) : Promise.resolve()), paired: () => paired });
  const greyed = () => c.calls.filter((x) => x[0] === "tabGroups.update" && x[2].color === "grey");
  await r.handle(step());
  await r.stop("run_1");
  assert.equal(graces.length, 1, "the grace started");
  assert.deepEqual(greyed(), [], "not grey at once");
  await r.handle(step({ run: "run_2" }));
  graces[0]();
  await new Promise((go) => setImmediate(go));
  assert.deepEqual(greyed(), [], "the taf's next run started within the grace: never grey");
  assert.equal(c.calls.filter((x) => x[0] === "tabGroups.update").pop()[2].color, "orange", "the taf's group is amber");
  await r.stop("run_2");
  graces[1]();
  await new Promise((go) => setImmediate(go));
  assert.equal(greyed().length, 1, "the taf stopped: its group says done");
  assert.equal(greyed()[0][2].title, "tafs · Rae · done");
});

test("after the worker restarts, a finished run's group that never turned grey says done", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const stored = { done: { Rae: { tabs: [{ id: 41, url: "https://shop.example/" }], window: null, group: 7 } } };
  const doneStore = { get: async () => JSON.parse(JSON.stringify(stored.done)), set: async (d) => (stored.done = JSON.parse(JSON.stringify(d))) };
  const r = new Runner({ chrome: c, sleep, paired: () => paired, doneStore });
  await r.doneTabs();
  assert.deepEqual(c.calls.filter((x) => x[0] === "tabGroups.update").map((x) => [x[1], x[2]]), [[7, { title: "tafs · Rae · done", color: "grey" }]]);
});

// The read after an act waits for the navigation the act starts (the owner's run 2: "The page still showed the start page afterwards").
async function actOn(c, extra = {}) {
  const waits = [];
  const r = new Runner({ chrome: c, sleep: (ms) => (ms >= 20_000 ? new Promise(() => {}) : (waits.push(ms), Promise.resolve())), paired: () => paired });
  await r.handle(step());
  const out = await r.handle(step({ op: "act", read_id: "rd_x", act: { kind: "click", ref: "c1" }, ...extra }));
  return { out, waits, runner: r };
}

test("a click that navigates is read after the new page loads, not from the old page still marked complete", async () => {
  const c = fakeChrome({ page: PLAIN });
  const base = c.tabs.get;
  let state = "before";
  let loadingPolls = 0;
  c.tabs.get = async (id) => {
    const t = await base(id);
    if (state === "before") return t;
    // The click has happened: a moment later the tab starts loading the results page, then finishes.
    if (loadingPolls < 3) {
      loadingPolls++;
      return loadingPolls === 1 ? t : { ...t, status: "loading", url: "https://shop.example/results" };
    }
    return { ...t, status: "complete", url: "https://shop.example/results" };
  };
  const inject = c.scripting.executeScript;
  c.scripting.executeScript = async (o) => {
    if (o.func && String(o.func).includes("TafsPage.act")) state = "after";
    return inject(o);
  };
  const { out } = await actOn(c);
  assert.ok(out.page, "the act answers a page");
  // The tab was asked again after the click until it had started loading and finished.
  assert.ok(loadingPolls >= 3, "the runner kept looking until the navigation had begun and ended; polls: " + loadingPolls);
});

test("a click that navigates nothing waits one second at most for a navigation and then reads", async () => {
  const c = fakeChrome({ page: PLAIN });
  const { out, waits } = await actOn(c);
  assert.ok(out.page, JSON.stringify(out));
  const looked = waits.filter((ms) => ms === 100).length;
  assert.equal(looked, 10, "ten looks of 100 ms, then it reads");
});

test("a run that ends by planque's close step or stop keeps its tabs; one that never loaded a page, and unpairing, close them", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const r = runner(c);
  await r.handle(step());
  const closed = await r.handle(step({ id: "op3", op: "close" }));
  assert.deepEqual(closed, { page: null });
  assert.ok(!c.calls.some((x) => x[0] === "tabs.remove" || x[0] === "windows.remove"), "the close step leaves the tabs");
  assert.equal(r.runs.get("run_1").tab, null, "no longer the run's");
  assert.equal(r.runs.get("run_1").tabs.size, 0);
  // A touch in a tab the run let go of is no run's business.
  const tab = [...c.tabsMap.keys()][0];
  r.ownerInput(tab);
  assert.equal(r.runs.get("run_1").paused, null);
});

test("a taf keeps only its latest finished run's tabs: its next run closes the earlier ones, another taf's stay, unpairing closes all", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const stored = {};
  const doneStore = { get: async () => JSON.parse(JSON.stringify(stored.done || {})), set: async (d) => (stored.done = JSON.parse(JSON.stringify(d))) };
  const r = new Runner({ chrome: c, sleep, paired: () => paired, doneStore });
  const removed = () => c.calls.filter((x) => x[0] === "tabs.remove").flatMap((x) => x[1]);
  await r.handle(step());
  const first = [...c.tabsMap.keys()].at(-1);
  await r.stop("run_1");
  assert.deepEqual(removed(), [], "the finished run's tabs stay");
  // Another taf's run: the first taf's tabs are not its to close.
  await r.handle(step({ run: "run_b", id: "opb", taf: "Sam", grant: "g_2", sites_signed: await signedSites(["shop.example"], "g_2") }));
  assert.deepEqual(removed(), [], "another taf's tabs stay");
  await r.stop("run_b");
  // The first taf runs again: its earlier tabs close as the new one opens, and nothing of Sam's.
  await r.handle(step({ run: "run_3", id: "op3" }));
  assert.deepEqual(removed(), [[first]].flat(), "only its own earlier run's tabs close");
  assert.equal(Object.keys(stored.done).length, 1, "only Sam's is kept now");
  // A new worker finds what was kept.
  const d = new Runner({ chrome: c, sleep, paired: () => paired, doneStore });
  await d.closeDone("grant:g_2");
  assert.equal(removed().length, 2, "a restarted worker closes what the last one kept");
  r.done = null; // this runner read the store before the other one closed Sam's
  await r.stop("run_3");
  await r.stopAll();
  assert.equal(removed().length, 3, "unpairing closes the last taf's too");
  assert.deepEqual(stored.done, {});
});

test("a taf's next run leaves a kept tab the person has moved or is using, and closes one still where the run left it", async () => {
  for (const [what, mutate, closes] of [
    ["still where it was left", () => {}, true],
    ["moved to another page", (c, tab) => c.tabsMap.set(tab, "https://elsewhere.example/"), false],
    ["in front of the window in use", (c) => { c.front = true; }, false],
    ["in use, in a group of the person's own", (c, tab) => { c.front = true; c.groupsMap.set(tab, 99); }, false],
  ]) {
    const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
    c.front = false;
    const get = c.tabs.get;
    c.tabs.get = async (id) => ({ ...(await get(id)), windowId: 3, active: c.front });
    c.windows.get = async (id) => ({ id, focused: true });
    const r = runner(c);
    await r.handle(step());
    const tab = [...c.tabsMap.keys()][0];
    await r.stop("run_1");
    mutate(c, tab);
    await r.handle(step({ run: "run_2", id: "op2" }));
    const gone = c.calls.filter((x) => x[0] === "tabs.remove").flatMap((x) => x[1]).includes(tab);
    assert.equal(gone, closes, what);
    // A tab that stays leaves the run's own "· done" group, so the group of a run that's over goes; never a group the person
    // put it in. A tab that closes needs nothing.
    const theirs = what.includes("of the person's own");
    const ungrouped = c.calls.filter((x) => x[0] === "tabs.ungroup").flatMap((x) => x[1]).includes(tab);
    assert.equal(ungrouped, !closes && !theirs, what + ": out of the run's done group only");
    if (theirs) assert.equal(c.groupsMap.get(tab), 99, "the person's own group keeps it");
    assert.deepEqual(await r.doneTabs(), {}, "the record goes either way: a tab the person has taken is not the taf's to track");
  }
});

test("a person watching each run of a taf doesn't collect one done group per run: each earlier run's tab leaves its group", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  // The owner's hand-over test: the latest run's tab is always the one in front, in the window they use.
  const get = c.tabs.get;
  c.tabs.get = async (id) => ({ ...(await get(id)), windowId: 3, active: true });
  c.windows.get = async (id) => ({ id, focused: true });
  const r = runner(c);
  const tabs = [];
  for (const n of [1, 2, 3]) {
    await r.handle(step({ run: "run_" + n, id: "op" + n }));
    tabs.push([...c.tabsMap.keys()].at(-1));
    await r.stop("run_" + n);
  }
  assert.deepEqual(c.calls.filter((x) => x[0] === "tabs.remove").flatMap((x) => x[1]), [], "nothing the person is looking at closes");
  assert.deepEqual(c.calls.filter((x) => x[0] === "tabs.ungroup").flatMap((x) => x[1]), tabs.slice(0, 2), "the two earlier runs' tabs leave their groups");
  assert.deepEqual(Object.keys(await r.doneTabs()), ["grant:g_1"], "only the latest run is kept as the taf's, by its grant");
});

test("unpairing closes a kept tab the person has moved too", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const r = runner(c);
  await r.handle(step());
  const tab = [...c.tabsMap.keys()][0];
  await r.stop("run_1");
  c.tabsMap.set(tab, "https://elsewhere.example/");
  await r.stopAll();
  assert.ok(c.calls.filter((x) => x[0] === "tabs.remove").flatMap((x) => x[1]).includes(tab));
});

// The floating bar: the tab in front of each window, while a run lives (docs/chrome.md, "While a taf works").
test("while a run lives, the tab in front of each window shows the bar, for its own run or the first; the run's end takes them all away", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const bars = [];
  const exec = c.scripting.executeScript;
  c.scripting.executeScript = async (o) => {
    const src = String(o.func || "");
    if (o.files && o.files.includes("src/bar.js")) bars.push(["inject", o.target.tabId]);
    if (src.includes("TafsBar.show")) bars.push(["show", o.target.tabId, o.args[0]]);
    if (src.includes("TafsBar.hide")) bars.push(["hide", o.target.tabId]);
    return exec(o);
  };
  const r = new Runner({ chrome: c, sleep: (ms) => (ms >= 20_000 ? new Promise(() => {}) : Promise.resolve()), paired: () => paired, say: (key, sub) => (key === "working" ? sub[0] + " is working" : key === "working_here" ? sub[0] + " is working here" : key === "bar_paused" ? sub[0] + " is paused" : "") });
  await r.handle(step());
  const runTab = [...c.tabsMap.keys()][0];
  // Three windows: the run's (its tab in front), the person's on a page of their own, and one on Chrome's own page.
  c.windows.getAll = async () => [{ id: 1 }, { id: 2 }, { id: 3 }];
  c.tabs.query = async ({ windowId }) => [windowId === 1 ? { id: runTab, url: "https://shop.example/" } : windowId === 2 ? { id: 501, url: "https://news.example/today" } : { id: 502, url: "chrome://settings" }];
  bars.length = 0;
  await r.queueBars();
  const shown = bars.filter((b) => b[0] === "show");
  assert.deepEqual(shown.map((b) => [b[1], b[2].run, b[2].here, b[2].words]), [[runTab, "run_1", true, "Rae is working here"], [501, "run_1", false, "Rae is working"]], "where it works, it says so");
  assert.ok(!bars.some((b) => b[1] === 502), "Chrome's own pages are left alone");
  assert.deepEqual(shown[0][2].labels, { go: "Go to its tab", pause: "Pause", resume: "Resume", stop: "Stop" });
  // Paused: the bar says so, and offers Resume.
  bars.length = 0;
  r.pause("run_1");
  await r.queueBars();
  assert.ok(bars.filter((b) => b[0] === "show").every((b) => b[2].paused && b[2].words === "Rae is paused"));
  // Stopped: every tab that showed it is cleared.
  bars.length = 0;
  await r.stop("run_1");
  await r.queueBars();
  assert.deepEqual([...new Set(bars.filter((b) => b[0] === "hide").map((b) => b[1]))].sort(), [501, runTab].sort(), "both tabs that showed it");
  assert.ok(!bars.some((b) => b[0] === "show"));
});

test("a press on the bar acts only on a run this Chrome holds, as the panel's buttons do", async () => {
  const c = fakeChrome();
  const r = runner(c);
  await r.handle(step());
  assert.deepEqual(await r.barPress("run_9", "stop"), { error: "no_run" });
  assert.deepEqual(await r.barPress("run_1", "explode"), { error: "bad_act" });
  await r.barPress("run_1", "pause", 501);
  assert.equal(r.runs.get("run_1").paused, "owner");
  assert.deepEqual(await r.barPress("run_1", "resume", 501), { error: "not_here" }, "Resume gives power back: never from another page's bar");
  assert.equal(r.runs.get("run_1").paused, "owner");
  await r.barPress("run_1", "resume", [...c.tabsMap.keys()][0]);
  assert.equal(r.runs.get("run_1").paused, null);
  await r.barPress("run_1", "stop");
  assert.equal(r.runs.get("run_1").stopped, true);
  assert.deepEqual(r.state()[0].steps.filter((s) => s.op === "stop").map((s) => s.by), ["person"]);
  assert.deepEqual(await r.barPress("run_1", "go"), { error: "no_run" }, "a stopped run is no one's to go to");
});

test("Stop on the bar ends the run at once, for that tab's run only; a hand-over open is told Not now", async () => {
  const { c, r, answers, hand, tab } = await handing();
  await r.handle(step(hand()));
  await r.stopByPerson(999); // no run's tab
  assert.equal(r.runs.get("run_1").stopped, false);
  await r.stopByPerson(tab());
  assert.equal(r.runs.get("run_1").stopped, true);
  assert.deepEqual(r.state()[0].steps.filter((s) => s.op === "stop"), [{ at: r.state()[0].steps.find((s) => s.op === "stop").at, op: "stop", by: "person" }]);
  assert.deepEqual(answers.at(-1), { hand: "h1", outcome: "declined", page: null });
  assert.equal((await r.handle(step({ op: "read" }))).error.code, "stopped", "planque's next step is told the person stopped it");
  assert.ok(!c.calls.some((x) => x[0] === "tabs.remove"), "its tabs stay, as with Stop");
});

// The signals that a taf is at work: the group says so for the whole run, and each act shows where it lands first.

test("the run's group says its taf is working, in the extension's words, until the run ends", async () => {
  const c = fakeChrome();
  const r = new Runner({ chrome: c, sleep, paired: () => paired, say: (key, sub) => (key === "working" ? sub[0] + " is working" : "") });
  await r.handle(step());
  assert.ok(c.calls.some((x) => x[0] === "tabGroups.update" && x[2].title === "tafs · Rae is working" && x[2].color === "orange"));
});

test("an act on a ref is outlined first, after its picture, for a moment; back and a scroll of the page outline nothing", async () => {
  const c = fakeChrome({ page: { read_id: "rd_x", url: "https://shop.example/", fields: [], controls: [{ ref: "c1", label: "Save" }], links: [] } });
  const order = [];
  const run = c.scripting.executeScript;
  c.scripting.executeScript = async (o) => {
    const src = String(o.func || "");
    if (src.includes("TafsPage.aim")) {
      order.push(["outline", ...o.args]);
      return [{ result: { ok: true } }];
    }
    if (src.includes("TafsPage.act")) order.push(["act", o.args[0].kind]);
    return run(o);
  };
  const waited = [];
  const shots = { capture: async () => (order.push(["picture"]), null), send: async () => {} };
  const r = new Runner({ chrome: c, sleep: (ms) => (ms >= 20_000 ? new Promise(() => {}) : (waited.push(ms), Promise.resolve())), paired: () => paired, shots });
  const opened = await r.handle(step());
  assert.ok(opened.page, JSON.stringify(opened));
  await r.handle(step({ op: "act", read_id: opened.page.read_id, act: { kind: "click", ref: "c1" }, shots: true }));
  assert.deepEqual(order, [["picture"], ["outline", "c1", opened.page.read_id, ""], ["act", "click"]], "the pointer goes to it, outlined, after the picture");
  assert.ok(waited.includes(OUTLINE_MS), "a moment to see it");
  order.length = 0;
  const now = r.runs.get("run_1").pages.keys();
  let last;
  for (const id of now) last = id;
  await r.handle(step({ op: "act", read_id: last, act: { kind: "scroll" } }));
  assert.ok(!order.some((x) => x[0] === "outline"), "a scroll of the page names no ref");
});

test("a Pause, the person's own input or a Stop while the outline shows holds the act: the page is never touched", async () => {
  for (const [what, code] of [["pause", "paused_by_owner"], ["input", "paused_by_owner"], ["stop", "stopped"]]) {
    const c = fakeChrome({ page: { read_id: "rd_x", url: "https://shop.example/", fields: [], controls: [{ ref: "c1", label: "Save" }], links: [] } });
    const order = [];
    const exec = c.scripting.executeScript;
    c.scripting.executeScript = async (o) => {
      const src = String(o.func || "");
      if (src.includes("TafsPage.aim")) return [{ result: { ok: true } }];
      if (src.includes("TafsPage.unoutline")) order.push("unoutline");
      if (src.includes("TafsSigns.off")) order.push("signs off");
      if (src.includes("TafsPage.act")) order.push("act");
      return exec(o);
    };
    let r;
    const during = async () => {
      if (what === "pause") r.pause("run_1");
      if (what === "input") r.ownerInput([...c.tabsMap.keys()][0]);
      if (what === "stop") await r.stop("run_1");
    };
    r = new Runner({ chrome: c, paired: () => paired, sleep: (ms) => (ms >= 20_000 ? new Promise(() => {}) : ms === OUTLINE_MS ? during() : Promise.resolve()) });
    await r.handle(step());
    const out = await r.handle(step({ op: "act", read_id: "rd_x", act: { kind: "click", ref: "c1" } }));
    assert.equal(out.error && out.error.code, code, what);
    assert.ok(!order.includes("act"), what + ": the page's act is never called");
    if (what !== "stop") assert.ok(order.includes("unoutline"), what + ": the outline is taken away");
    assert.ok(order.includes("signs off"), what + ": the glow and the pointer go with it");
  }
});

test("a worker that starts again sweeps the bar and signs only from tabs drawn in before, never a tab no run touched", async () => {
  // A first worker draws in its run's tab; the list of drawn tabs is kept (storage.session in the extension).
  let kept = [];
  const drawnStore = { get: async () => kept, set: async (ids) => { kept = ids; } };
  const c1 = fakeChrome();
  const r1 = new Runner({ chrome: c1, sleep, paired: () => paired, drawnStore });
  await r1.handle(step());
  const runTab = r1.runs.get("run_1").tab;
  assert.ok(kept.includes(runTab), "the run's tab is kept as drawn in: " + JSON.stringify(kept));
  // A tab the person has open (a bank, say) that no run touched is never in the list.
  const theirs = 777;
  assert.ok(!kept.includes(theirs));
  // A new worker: it holds no run, and sweeps the kept tabs alone.
  const c2 = fakeChrome();
  const swept = [];
  const exec = c2.scripting.executeScript;
  c2.scripting.executeScript = async (o) => {
    swept.push(o.target.tabId);
    return exec(o);
  };
  const r2 = new Runner({ chrome: c2, sleep, paired: () => paired, drawnStore });
  const before = [...kept];
  await r2.sweepDrawn();
  assert.deepEqual([...new Set(swept)].sort(), [...before].sort(), "only kept tabs are reached");
  assert.ok(swept.includes(runTab), "the earlier run's tab is swept");
  assert.ok(!swept.includes(theirs), "a tab never drawn in gets nothing run in it");
  assert.deepEqual(kept, [], "the list is emptied after the sweep");
  // With nothing kept, a sweep runs nothing in any page.
  swept.length = 0;
  await r2.sweepDrawn();
  assert.deepEqual(swept, []);
});

test("an act whose pointer can't aim is refused, failing closed: the page's act is never called", async () => {
  // Without the aim there's no check that the act lands where the pointer is (`sameSpot`): a missing TafsSigns, a page
  // that doesn't answer, or an aim refused in its own words all hold the act.
  for (const [aimed, code] of [[null, "page_unresponsive"], [{ ok: false }, "page_unresponsive"], [{ ok: false, code: "page_changed" }, "page_changed"], ["throw", "page_unresponsive"]]) {
    const c = fakeChrome({ page: { read_id: "rd_x", url: "https://shop.example/", fields: [], controls: [{ ref: "c1", label: "Save" }], links: [] } });
    const order = [];
    const exec = c.scripting.executeScript;
    c.scripting.executeScript = async (o) => {
      const src = String(o.func || "");
      if (src.includes("TafsPage.aim")) {
        if (aimed === "throw") throw new Error("no TafsSigns");
        return [{ result: aimed }];
      }
      if (src.includes("TafsSigns.off")) order.push("signs off");
      if (src.includes("TafsPage.act")) order.push("act");
      return exec(o);
    };
    const r = new Runner({ chrome: c, paired: () => paired, sleep: (ms) => (ms >= 20_000 ? new Promise(() => {}) : Promise.resolve()) });
    await r.handle(step());
    const out = await r.handle(step({ op: "act", read_id: "rd_x", act: { kind: "click", ref: "c1" } }));
    assert.equal(out.error && out.error.code, code, JSON.stringify(aimed));
    assert.ok(!order.includes("act"), JSON.stringify(aimed) + ": the page's act is never called");
    assert.ok(order.includes("signs off"), JSON.stringify(aimed) + ": the signs go");
  }
});

test("the person closing a run's last tab ends the run as their Stop; closing one of two, or a tab of no run, doesn't", async () => {
  const c = fakeChrome();
  const r = runner(c);
  await r.handle(step());
  const [first] = [...r.runs.get("run_1").tabs];
  // A pop-up of the run's page joins it: closing it leaves the run working in its first tab.
  c.listeners.created({ sourceTabId: first, tabId: 555, url: "https://shop.example/help" });
  c.listeners.removed(555);
  await new Promise((done) => setTimeout(done, 0));
  assert.equal(r.runs.get("run_1").stopped, false, "one of two closed: the run goes on");
  c.listeners.removed(999);
  await new Promise((done) => setTimeout(done, 0));
  assert.equal(r.runs.get("run_1").stopped, false, "a tab of no run changes nothing");
  c.listeners.removed(first);
  await new Promise((done) => setTimeout(done, 0));
  assert.equal(r.runs.get("run_1").stopped, true, "its last tab closed: the run ends");
  const last = r.state()[0].steps.at(-1);
  assert.deepEqual([last.op, last.by], ["stop", "person"]);
  assert.ok(!r.state().some((x) => !x.stopped), "nothing says a taf works");
  assert.equal((await r.handle(step({ op: "read" }))).error.code, "stopped", "and planque's next step on it is told");
});

test("a group whose run is over says so in the extension's words, as it said the taf was working", async () => {
  const c = fakeChrome();
  const r = new Runner({ chrome: c, sleep, paired: () => paired, say: (key, sub) => (key === "group_done" ? sub[0] + " is done" : key === "working" ? sub[0] + " is working" : "") });
  await r.handle(step());
  await r.greyGroup("Rae", 7);
  assert.deepEqual(c.calls.filter((x) => x[0] === "tabGroups.update").pop()[2], { title: "tafs · Rae is done", color: "grey" });
  assert.equal(new Runner({ chrome: c, sleep, paired: () => paired }).doneTitle("Rae"), "tafs · Rae · done", "with no words, as before");
});

test("each Pause, Resume and Stop, whoever made it, is said to planque as the run's state, and a stopped run says nothing more", async () => {
  let clock = Date.parse("2026-11-24T15:20:00Z");
  const said = [];
  const c = fakeChrome();
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => clock, onRunState: (s) => said.push(s) });
  await r.handle(step());
  assert.deepEqual(said, [], "a step is no change of state");
  r.pause("run_1");
  clock += 1_000;
  r.resume("run_1");
  clock += 1_000;
  await r.stop("run_1", false, "person");
  assert.deepEqual(said, [
    { run: "run_1", state: "paused", at: "2026-11-24T15:20:00.000Z" },
    { run: "run_1", state: "working", at: "2026-11-24T15:20:01.000Z" },
    { run: "run_1", state: "stopped", at: "2026-11-24T15:20:02.000Z" },
  ]);
  r.resume("run_1");
  r.pause("run_1");
  assert.equal(said.length, 3, "nothing after the stop");
  // The person's touch pauses too, and the idle sweep stops.
  const said2 = [];
  const d = fakeChrome();
  const r2 = new Runner({ chrome: d, sleep, paired: () => paired, now: () => clock, onRunState: (s) => said2.push(s) });
  await r2.handle(step());
  await new Promise((done) => setTimeout(done, 0));
  r2.ownerInput(r2.runs.get("run_1").tab);
  clock += PAUSED_IDLE_MS + 1_000;
  await r2.sweep();
  assert.deepEqual(said2.map((s) => s.state), ["paused", "stopped"]);
});

test("Pause, a long wait, then Resume: the held act never touches the page, planque hears one paused and one working, the bar works again, and the act runs once", async () => {
  let clock = Date.parse("2026-11-24T17:00:00Z");
  const said = [];
  const c = fakeChrome({ page: { read_id: "rd_x", url: "https://shop.example/", title: "t", text: "", fields: [{ ref: "f1", label: "Email", kind: "email" }], controls: [{ ref: "c1", label: "Save" }], links: [] } });
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => clock, onRunState: (s) => said.push(s) });
  await r.handle(step());
  const read = await r.handle(step({ id: "rd", op: "read" }));
  const act = () => r.handle(step({ id: "a1", op: "act", read_id: read.page.read_id, act: { kind: "click", ref: "c1" } }));
  const acts = () => c.calls.filter((x) => x[0] === "page" && x[1] === "act start").length;
  r.pause("run_1");
  const run = r.runs.get("run_1");
  assert.equal(r.barState(run, true).paused, true, "the bar says paused");
  // The taf holds its act through a ten-minute pause, sending it again every 10 s, as kiff/agents' planque tool does.
  for (let i = 0; i < 60; i++) {
    clock += 10_000;
    assert.equal((await act()).error.code, "paused_by_owner");
    await r.sweep();
  }
  assert.equal(acts(), 0, "nothing reached the page while paused");
  assert.equal(run.stopped, false, "ten minutes held: still waiting for Resume");
  r.resume("run_1");
  assert.equal(r.barState(run, true).paused, false, "the bar says working again");
  assert.equal(r.state()[0].paused, null);
  const out = await act();
  assert.ok(out.page && !out.error, "the held act goes on after Resume");
  assert.equal(acts(), 1, "and runs exactly once");
  assert.deepEqual(said.map((s) => s.state), ["paused", "working"], "one paused and one working, not one per held step");
  assert.equal(said[0].at, "2026-11-24T17:00:00.000Z");
  assert.equal(said[1].at, "2026-11-24T17:10:00.000Z");
});

// The owner's 0.2.8 walk-through (D): the group still said the taf was working right after Stop.
test("the person's Stop greys the run's group at once; planque's stop and a run's own end keep the grace", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const graces = [];
  const r = new Runner({ chrome: c, sleep: (ms) => (ms === 15_000 ? new Promise((go) => graces.push(go)) : Promise.resolve()), paired: () => paired });
  const greyed = () => c.calls.filter((x) => x[0] === "tabGroups.update" && x[2].color === "grey");
  await r.handle(step());
  await r.stop("run_1", false, "person");
  assert.equal(graces.length, 0, "no grace to wait for");
  assert.equal(greyed().length, 1, "grey at once");
  assert.equal(greyed()[0][2].title, "tafs · Rae · done");
  await r.handle(step({ run: "run_2" }));
  await r.stop("run_2");
  assert.equal(graces.length, 1, "planque's stop: the taf may call again within the grace");
  assert.equal(greyed().length, 1, "not grey yet");
});

// The owner's 0.2.8 walk-through (C): the panel said "Wiki lookup travaille" after the taf's final reply, until Stop.
test("the taf's turn over ends its quiet run here: grey at once, forgotten, planque never told it stopped, and a later call goes on in a new run", async () => {
  let clock = 1_000_000;
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const states = [];
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => clock, onRunState: (s) => states.push(s) });
  await r.handle(step());
  await new Promise((go) => setImmediate(go)); // the step's slot is let go once its answer is out
  clock += 4_000;
  assert.deepEqual(await r.endTurn("run_1"), { ended: false, retryIn: TURN_QUIET_MS - 4_000 }, "a step a moment ago: not yet, and when to ask again");
  assert.equal(r.state()[0].stopped, false);
  clock += TURN_QUIET_MS;
  assert.deepEqual(await r.endTurn("run_1"), { ended: true });
  assert.deepEqual(r.state(), [], "the panel's card and the action's badge go: the run isn't listed");
  assert.equal(c.calls.filter((x) => x[0] === "tabGroups.update").pop()[2].title, "tafs · Rae · done", "its group says done at once");
  assert.ok(!c.calls.some((x) => x[0] === "windows.remove" || x[0] === "tabs.remove"), "its tabs stay for the person");
  assert.deepEqual(states, [], "not a Stop: planque isn't told the run stopped, so a Pause later still reaches the taf");
  // The person's next message within planque's 2 minutes comes back to the same run: its read finds no page (planque then
  // goes on in a new run, as after the worker restarts), never "stopped", which tells the taf the owner stopped it.
  assert.equal((await r.handle(step({ op: "read" }))).error.code, "no_page");
});

test("the turn over never ends a run with a step running, but ends one the person paused: nothing will resume it", async () => {
  let clock = 1_000_000;
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => clock });
  await r.handle(step());
  await new Promise((go) => setImmediate(go));
  clock += 60_000;
  r.tails.set("run_1", Promise.resolve());
  assert.deepEqual(await r.endTurn("run_1"), { ended: false }, "a step under way");
  r.tails.delete("run_1");
  assert.deepEqual(await r.endTurn("nope"), { ended: false }, "a run it doesn't hold");
  // The carry-on design's gap 3 (docs/chrome.md, "A taf's question"): a turn that ends ends its paused run, and lets its tab go.
  r.pause("run_1");
  clock += 60_000;
  assert.deepEqual(await r.endTurn("run_1"), { ended: true }, "paused, its turn over: it ends");
  assert.equal(r.runs.has("run_1"), false);
});

// A taf works where the person is (docs/chrome.md, "A taf works where you are"): a run the person started from the side panel
// joins the tab in front of that panel's window. The panel is open in window 3; the person's tab, 42, is in front of it.
const THEIRS = 42;

/** A panel's port to the worker, from the extension's own page. */
function panelPort(windowId) {
  const on = {};
  const port = { name: "panel", sender: { id: "ext" }, onMessage: { addListener: (f) => (on.msg = f) }, onDisconnect: { addListener: (f) => (on.gone = f) } };
  return { port, open: () => on.msg({ windowId }), close: () => on.gone() };
}

/**
 * A Chrome with the person's tab in front of window 3 (`tab` changes it), the side panel open there, and the worker's panels: the
 * person sent from that panel, and tafs cloud's answer named run "kr_1" (`mark: false`: no send). `consent` is the page consent.
 */
async function joining({ tab = {}, consent = true, off = [], mark = true, clock = { at: 1_000_000 }, page = null, more = {} } = {}) {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW, page });
  const theirs = { id: THEIRS, windowId: 3, active: true, incognito: false, pinned: false, groupId: -1, url: "https://shop.example/", ...tab };
  c.tabsMap.set(THEIRS, theirs.url);
  c.looked = []; // every tab the runner asked Chrome about
  const get = c.tabs.get;
  c.tabs.get = async (id) => {
    c.looked.push(id);
    return id === THEIRS ? { ...theirs, status: "complete", url: c.tabsMap.get(id), groupId: c.groupsMap.get(id) ?? theirs.groupId } : get(id);
  };
  const exec = c.scripting.executeScript;
  c.scripting.executeScript = async (o) => {
    if (String(o.func || "").includes("TafsBar.hide")) c.calls.push(["bar.hide", o.target.tabId]);
    return exec(o);
  };
  const panels = new Panels({ now: () => clock.at, sleep: async () => {} });
  const p = panelPort(3);
  panels.connect(p.port, "ext");
  p.open();
  if (mark) await panels.sent(3, THEIRS, Promise.resolve({ run: "kr_1" }));
  const asked = { consent: 0 };
  const panel = {
    front: ({ agentRun }) => joinFront({ panels, agentRun, consent: async () => (asked.consent++, consent), off: async () => off }),
    isOpen: (w) => panels.isOpen(w),
    off: async () => off,
  };
  // A page that answers is never outrun by the step timeout here (the bar wrapper above adds a turn).
  const r = new Runner({ chrome: c, sleep: (ms) => (ms >= 20_000 ? new Promise(() => {}) : Promise.resolve()), paired: () => paired, panel, now: () => clock.at, ...more });
  return { c, r, panels, port: p, asked, clock };
}

const started = (extra) => step({ agent_run: "kr_1", ...extra });
// Every call that names tab [id]: a script in it, an update, a close, a group, a fence rule.
const touched = (c, id) => c.calls.filter((x) => (x[0] === "tabs.group" ? x[1].tabIds.includes(id) : x[0] === "dnr" ? (x[1].addRules || []).some((y) => (y.condition.tabIds || []).includes(id)) : [].concat(x[1]).includes(id) || x[2] === id));

test("a run the person started from the side panel works in the tab in front: it joins the group, fenced first, read through page.js, and Chrome follows it", async () => {
  const { c, r } = await joining();
  const out = await r.handle(started());
  assert.ok(out.page, JSON.stringify(out));
  assert.equal(out.page.url, "https://shop.example/");
  assert.ok(!c.calls.some((x) => x[0] === "tabs.create" || x[0] === "windows.create"), "no tab or window of its own");
  const fenced = c.calls.findIndex((x) => x[0] === "dnr" && x[1].addRules && x[1].addRules[0].condition.tabIds[0] === THEIRS);
  const grouped = c.calls.findIndex((x) => x[0] === "tabs.group");
  assert.ok(fenced >= 0 && fenced < grouped, "fenced before anything else");
  assert.deepEqual(c.calls[grouped][1], { tabIds: [THEIRS], createProperties: { windowId: 3 } });
  assert.ok(!c.calls.some((x) => x[0] === "tabs.update" && x[2].url), "read where it is, never loaded again");
  assert.deepEqual(c.calls.find((x) => x[0] === "tabs.update"), ["tabs.update", THEIRS, { active: true }], "Chrome follows the action");
  assert.ok(!c.calls.some((x) => x[0] === "windows.update"), "never raises or focuses a window");
  // What's read goes through the same read as any run's tab: mask.js and page.js, then TafsPage.read, in that tab.
  assert.ok(c.calls.some((x) => ranInPage(x) && x[1] === "src/mask.js,src/signs.js,src/page.js" && x[2] === THEIRS));
  assert.ok(c.calls.some((x) => x[0] === "page" && x[1] === "read"));
  assert.deepEqual(r.state()[0].tabs, [THEIRS]);
  assert.equal(r.state()[0].fromPanel, true, "the panel words its page banner for a run started there");
});

test("the tab in front already at the asked address is read in place, not loaded again", async () => {
  const { c, r } = await joining();
  assert.ok((await r.handle(started())).page);
  assert.ok(!c.calls.some((x) => x[0] === "tabs.update" && x[2].url), "not loaded again");
  assert.ok(c.calls.some((x) => x[0] === "tabs.update" && x[1] === THEIRS && x[2].active === true));
});

test("a scheduled run with the panel open and an allowed tab in front gets its own tab; so does a step naming no run, or another", async () => {
  for (const [what, extra] of [["no agent_run (a schedule, an event, the phone, today's planque)", {}], ["another run's agent_run", { agent_run: "kr_other" }], ["an empty agent_run", { agent_run: "" }]]) {
    const { c, r, asked } = await joining();
    assert.ok((await r.handle(step(extra))).page, what);
    assert.deepEqual(c.calls.find((x) => x[0] === "tabs.create")[1], { windowId: 3, url: "about:blank", active: false }, what + ": its own tab, in the background, as before");
    assert.deepEqual(touched(c, THEIRS), [], what + ": the person's tab is never touched");
    assert.ok(!c.looked.includes(THEIRS), what + ": nor even looked at");
    assert.equal(asked.consent, 0, what + ": no mark, nothing asked");
    assert.equal(c.calls.find((x) => x[0] === "tabs.update" && x[2].url)[2].active, undefined, what + ": Chrome doesn't follow a run nobody started from the panel");
    assert.equal(r.state()[0].fromPanel, false, what + ": not a run started from the panel");
  }
});

test("a mark is taken by the first run that names it, once; an expired one, or a closed panel's, joins nothing", async () => {
  const { c, r } = await joining();
  await r.handle(started());
  await r.stop("run_1", false, "person");
  await r.handle(started({ run: "run_2", id: "op2" }));
  assert.ok(c.calls.some((x) => x[0] === "tabs.create"), "a second run naming the same agent_run opens its own tab");
  assert.equal(r.runs.get("run_2").joined.size, 0);

  const late = await joining();
  late.clock.at += MARK_MS + 1;
  await late.r.handle(started());
  assert.deepEqual(touched(late.c, THEIRS), [], "a mark older than two minutes joins nothing");

  const closed = await joining();
  closed.port.close();
  await closed.r.handle(started());
  assert.deepEqual(touched(closed.c, THEIRS), [], "the panel closed: its mark went with it");
});

test("a mark from window A never lets a run join a tab in window B", async () => {
  // The person moved the tab to another window since their send, or it isn't the one in front any more.
  for (const tab of [{ windowId: 8 }, { active: false }]) {
    const { c, r } = await joining({ tab });
    await r.handle(started());
    assert.deepEqual(touched(c, THEIRS), [], JSON.stringify(tab));
    assert.ok(c.calls.some((x) => x[0] === "tabs.create"), "its own tab");
  }
});

test("the tab in front never joins off the run's sites, on a refused site, private, pinned, in a group of the person's, or not https", async () => {
  const both = await signedSites(["shop.example", "paypal.com"]);
  for (const [what, tab, off] of [
    ["off the run's sites", { url: "https://elsewhere.example/" }],
    ["a payment site, even listed", { url: "https://www.paypal.com/" }],
    ["the Web Store", { url: "https://chromewebstore.google.com/detail/x" }],
    ["a site the person switched off", {}, ["shop.example"]],
    ["a private tab", { incognito: true }],
    ["Chrome's own page", { url: "chrome://settings" }],
    ["plain http", { url: "http://shop.example/" }],
    ["pinned", { pinned: true }],
    ["in a group of the person's own", { groupId: 99 }],
  ]) {
    const { c, r } = await joining({ tab, off: off || [] });
    await r.handle(started({ sites: ["shop.example", "paypal.com"], sites_signed: both }));
    assert.deepEqual(touched(c, THEIRS), [], what);
    assert.ok(c.calls.some((x) => x[0] === "tabs.create"), what + ": its own tab");
  }
});

// Invariant: a mail host on the run's own signed sites is the person's choice: the tab in front joins there, as on any of its sites.
test("the tab in front on a mail host of the run's own sites joins: no mail rule is left", async () => {
  const { c, r } = await joining({ tab: { url: "https://mail.shop.example/inbox" } });
  const out = await r.handle(started({ url: "https://mail.shop.example/inbox" }));
  assert.ok(out.page, JSON.stringify(out));
  assert.ok(!c.calls.some((x) => x[0] === "tabs.create"), "no tab of its own");
  assert.ok(touched(c, THEIRS).length > 0, "worked in the person's tab");
});

test("without the page consent, the worker never lets the tab in front join, and never looks at it: the run opens its own tab as today", async () => {
  const { c, r, asked } = await joining({ consent: false });
  assert.ok((await r.handle(started())).page);
  assert.equal(asked.consent, 1, "the consent is asked, by the worker");
  assert.ok(!c.looked.includes(THEIRS), "the tab isn't looked at");
  assert.deepEqual(touched(c, THEIRS), []);
  assert.deepEqual(c.calls.find((x) => x[0] === "tabs.create")[1], { windowId: 3, url: "about:blank", active: false });
});

test("a navigation in a joined tab that leaves its sites is stopped, and a pop-up off them is closed", async () => {
  const { c, r } = await joining();
  await r.handle(started());
  const rules = c.calls.find((x) => x[0] === "dnr" && x[1].addRules)[1].addRules;
  assert.deepEqual(fenceShape(rules), FENCE(["shop.example"]), "the same fence as a run's own tab");
  assert.ok(rules.every((x) => x.condition.tabIds.join() === String(THEIRS)));
  c.listeners.before({ tabId: THEIRS, frameId: 0, url: "https://evil.example/steal" });
  assert.ok(!c.calls.some((x) => x[0] === "tabs.update" && x[1] === THEIRS && x[2].url), "the fence blocks it; the person's page stays");
  c.listeners.created({ sourceTabId: THEIRS, tabId: 555, url: "https://evil.example/" });
  assert.ok(c.calls.some((x) => x[0] === "tabs.remove" && x[1] === 555));
  c.listeners.created({ sourceTabId: THEIRS, tabId: 556, url: "https://shop.example/help" });
  assert.ok(!c.calls.some((x) => x[0] === "tabs.remove" && x[1] === 556));
  assert.ok(c.calls.some((x) => x[0] === "tabs.group" && x[1].tabIds[0] === 556 && x[1].groupId === 7), "a pop-up on its sites joins the same group");
});

test("every step checks the joined tab again: a page it may no longer show is refused, and an open goes on in a tab of the run's own", async () => {
  const { c, r } = await joining({ page: PLAIN });
  const off = [];
  r.panel.off = async () => off;
  const first = await r.handle(started());
  // The person switched the site off in the panel since.
  off.push("shop.example");
  const scripts = c.calls.filter((x) => ranInPage(x)).length;
  assert.equal((await r.handle(started({ id: "op2", op: "read" }))).error.code, "site_blocked");
  assert.equal((await r.handle(started({ id: "op3", op: "act", read_id: first.page.read_id, act: { kind: "click", ref: "c1" } }))).error.code, "site_blocked");
  assert.equal(c.calls.filter((x) => ranInPage(x)).length, scripts, "nothing ran in their tab");
  // The person's tab moved off the run's sites (a page the fence let through before the grant changed, say): refused too.
  off.length = 0;
  c.tabsMap.set(THEIRS, "https://elsewhere.example/");
  assert.equal((await r.handle(started({ id: "op4", op: "read" }))).error.code, "site_not_listed");
  // An open: the run's own tab, in the same window and group, fenced; the person's tab is left where it is.
  const out = await r.handle(started({ id: "op5", op: "open", url: "https://shop.example/other" }));
  assert.ok(out.page, JSON.stringify(out));
  const made = c.calls.find((x) => x[0] === "tabs.create");
  assert.deepEqual(made[1], { windowId: 3, url: "about:blank", active: false });
  const own = r.runs.get("run_1").tab;
  assert.notEqual(own, THEIRS);
  assert.ok(c.calls.some((x) => x[0] === "tabs.group" && x[1].groupId === 7 && x[1].tabIds[0] === own));
  assert.ok(c.calls.some((x) => x[0] === "dnr" && x[1].addRules && x[1].addRules[0].condition.tabIds[0] === own));
  assert.equal(c.tabsMap.get(THEIRS), "https://elsewhere.example/", "the person's tab stays on its page");
  assert.deepEqual(c.calls.filter((x) => x[0] === "tabs.update" && x[2].url).at(-1), ["tabs.update", own, { url: "https://shop.example/other", active: true }], "Chrome follows to the new tab");
});

test("the person typing, clicking or scrolling in the joined tab pauses the run", async () => {
  const { r } = await joining();
  await r.handle(started());
  r.ownerInput(THEIRS);
  assert.equal(r.runs.get("run_1").paused, "owner");
  assert.equal((await r.handle(started({ id: "op2", op: "read" }))).error.code, "paused_by_owner");
});

test("Stop hands the tab back: out of the group, unfenced, forgotten by the run, its bar gone, still open", async () => {
  const { c, r } = await joining();
  await r.handle(started());
  const rules = c.calls.find((x) => x[0] === "dnr" && x[1].addRules)[1].addRules.map((x) => x.id);
  await r.stop("run_1", false, "person");
  assert.ok(c.calls.some((x) => x[0] === "tabs.ungroup" && x[1].includes(THEIRS)), "1. it leaves the group");
  assert.deepEqual(c.calls.filter((x) => x[0] === "dnr" && !x[1].addRules).at(-1)[1].removeRuleIds, fenceIdsFrom(rules), "2. its fence rules go");
  assert.equal(r.tabRun.has(THEIRS), false, "3. the run forgets it");
  assert.ok(c.calls.some((x) => x[0] === "bar.hide" && x[1] === THEIRS), "4. its bar goes");
  assert.ok(!c.calls.some((x) => x[0] === "tabs.remove"), "5. it stays open");
  // A late step from planque is told stopped, and never reaches the tab.
  const before = c.calls.length;
  assert.equal((await r.handle(started({ id: "op2", op: "read" }))).error.code, "stopped");
  c.listeners.before({ tabId: THEIRS, frameId: 0, url: "https://elsewhere.example/" });
  r.ownerInput(THEIRS);
  assert.deepEqual(c.calls.slice(before), [], "the late step, their navigation and their input are theirs again");
  assert.deepEqual(await r.doneTabs(), { "grant:g_1": { name: "Rae", tabs: [], window: null, group: 7 } }, "not kept as the taf's");
});

test("a joined tab is never closed by the extension: not at unpairing, an idle end, the turn over, the close step, planque's stop, nor the taf's next run", async () => {
  const settle = () => new Promise((go) => setImmediate(go));
  const ends = {
    unpair: (r) => r.stopAll(),
    idle: async (r, clock) => {
      await settle();
      clock.at += RUN_IDLE_MS + 1;
      await r.sweep();
    },
    turn_over: async (r, clock) => {
      await settle();
      clock.at += TURN_QUIET_MS + 1;
      assert.deepEqual(await r.endTurn("run_1"), { ended: true });
    },
    close: (r) => r.handle(started({ id: "op9", op: "close" })),
    planque_stop: (r) => r.stop("run_1"),
  };
  for (const [what, end] of Object.entries(ends)) {
    const { c, r, clock } = await joining();
    await r.handle(started());
    await end(r, clock);
    assert.ok(!c.calls.some((x) => x[0] === "tabs.remove" && [].concat(x[1]).includes(THEIRS)), what + ": never closed");
    assert.equal(r.tabRun.has(THEIRS), false, what + ": no longer the run's");
    // The taf's next run (nobody started it from the panel: its own tab), then unpairing.
    await r.handle(step({ run: "run_n", id: "opn" }));
    await r.stop("run_n");
    await r.stopAll();
    assert.ok(!c.calls.some((x) => x[0] === "tabs.remove" && [].concat(x[1]).includes(THEIRS)), what + ": nor by the next run or unpairing");
    assert.ok(c.calls.some((x) => x[0] === "tabs.ungroup" && x[1].includes(THEIRS)), what + ": at most it leaves the group");
  }
});

test("one group per taf per window: the taf's done group there works again, and its old tabs aren't the new run's", async () => {
  const { c, r } = await joining({ mark: false });
  c.tabGroups.get = async (id) => ({ id, windowId: 3 });
  // A first run nobody started from the panel: its own tab, in group 7, then done.
  await r.handle(step());
  const old = r.runs.get("run_1").tab;
  await r.stop("run_1");
  // The person sends from the panel; the run it starts joins their tab, in the same group, which says it works again.
  const panels = new Panels({ now: () => 1, sleep: async () => {} });
  const p = panelPort(3);
  panels.connect(p.port, "ext");
  p.open();
  await panels.sent(3, THEIRS, { run: "kr_2" });
  r.panel = { front: ({ agentRun }) => joinFront({ panels, agentRun, consent: async () => true }), isOpen: (w) => panels.isOpen(w), off: async () => [] };
  const before = c.calls.length;
  await r.handle(step({ run: "run_2", id: "op2", agent_run: "kr_2" }));
  const made = c.calls.slice(before);
  assert.deepEqual(made.filter((x) => x[0] === "tabs.group").map((x) => x[1]), [{ groupId: 7, tabIds: [THEIRS] }], "into the taf's group, no new one");
  assert.deepEqual(made.find((x) => x[0] === "tabGroups.update").slice(1), [7, { title: "tafs · Rae", color: "orange", collapsed: false }]);
  // A group worked in again is no consent for the tabs left in it: the old one is the run's no more, and nothing runs there.
  assert.equal(r.tabRun.has(old), false);
  assert.deepEqual(r.state().find((x) => x.id === "run_2").tabs, [THEIRS]);
  assert.ok(!made.some((x) => ranInPage(x) && x[2] === old), "nothing runs in the old tab");
  assert.ok(made.some((x) => x[0] === "tabs.remove" && x[1].includes(old)), "the old tab, still where its run left it, closes as before");
});

test("Chrome follows the run only while the panel is open in its window", async () => {
  const { c, r, port } = await joining();
  await r.handle(started());
  port.close();
  await r.handle(started({ id: "op2", url: "https://shop.example/next" }));
  const own = r.runs.get("run_1").tab;
  assert.notEqual(own, THEIRS, "an open elsewhere goes to a tab of the run's own");
  assert.deepEqual(c.calls.filter((x) => x[0] === "tabs.update" && x[2].url).at(-1), ["tabs.update", own, { url: "https://shop.example/next" }], "the panel closed: no tab is brought to the front");
});

// The security read (02:30): planque reuses a taf's run for its next call whatever agent run makes it, so a schedule or a phone
// run right after the person's panel run reached the run that held their tab.
test("a step of another agent run never works in the person's joined tab: it goes back to them first, and the run works in a tab of its own", async () => {
  const { c, r } = await joining();
  await r.handle(started());
  assert.equal(r.runs.get("run_1").joined.has(THEIRS), true, "the panel run joined their tab");
  for (const other of [{}, { agent_run: "kr_other" }]) {
    const before = c.calls.length;
    const out = await r.handle(started({ id: "op_" + Object.keys(other).length, op: "read", agent_run: undefined, ...other }));
    const now = c.calls.slice(before);
    assert.equal(r.runs.get("run_1").joined.size, 0, "given back");
    assert.equal(r.tabRun.has(THEIRS), false, "forgotten");
    // Only the bar's hide reaches their tab: no page script, no read, no act.
    assert.ok(!now.some((x) => ranInPage(x) && x[2] === THEIRS && x[1] !== "isolated"), "no page script in their tab");
    assert.ok(!now.some((x) => x[0] === "page"), "nothing read or acted on");
    assert.ok(!now.some((x) => x[0] === "tabs.remove" && [].concat(x[1]).includes(THEIRS)), "still open");
    if (!Object.keys(other).length) {
      assert.ok(now.some((x) => x[0] === "tabs.ungroup" && x[1].includes(THEIRS)), "out of the group");
      assert.ok(now.some((x) => x[0] === "bar.hide" && x[1] === THEIRS), "its bar goes");
      assert.equal(out.error && out.error.code, "no_page", "a read with no tab of its own yet: planque goes on in a new run");
    }
  }
  // An open now goes to a tab of the run's own, and their tab can't join again.
  const opened = await r.handle(started({ id: "op_open", agent_run: "kr_other" }));
  assert.ok(opened.page, "opened in a tab of its own");
  assert.notEqual(r.runs.get("run_1").tab, THEIRS);
  assert.equal(r.runs.get("run_1").joined.size, 0);
});

// The owner's 0.2.13 walk-through: a taf asked to read "this page" opened the site's home first, and the person's own article was
// navigated away. The person's tab is read where it is, and never sent elsewhere.
test("an open elsewhere never navigates the person's joined tab", async () => {
  const { c, r } = await joining();
  await r.handle(started());
  assert.equal(r.runs.get("run_1").joined.has(THEIRS), true, "joined, read in place");
  const out = await r.handle(started({ id: "op2", url: "https://shop.example/other" }));
  assert.ok(out.page, JSON.stringify(out));
  assert.ok(!c.calls.some((x) => x[0] === "tabs.update" && x[1] === THEIRS && x[2].url), "no tabs.update with a url on their tab, ever");
  assert.equal(c.tabsMap.get(THEIRS), "https://shop.example/", "their tab still shows its page");
  assert.ok(!c.calls.some((x) => x[0] === "tabs.remove" && [].concat(x[1]).includes(THEIRS)), "nor closed");
});

test("the open goes to a tab of the run's own in the same group", async () => {
  const { c, r } = await joining();
  await r.handle(started());
  await r.handle(started({ id: "op2", url: "https://shop.example/other" }));
  const own = r.runs.get("run_1").tab;
  assert.notEqual(own, THEIRS);
  assert.deepEqual(c.calls.find((x) => x[0] === "tabs.create")[1], { windowId: 3, url: "about:blank", active: false });
  const fenced = c.calls.findIndex((x) => x[0] === "dnr" && x[1].addRules && x[1].addRules[0].condition.tabIds[0] === own);
  const loaded = c.calls.findIndex((x) => x[0] === "tabs.update" && x[1] === own && x[2].url);
  assert.ok(fenced >= 0 && fenced < loaded, "fenced before it loads");
  assert.ok(c.calls.some((x) => x[0] === "tabs.group" && x[1].groupId === 7 && x[1].tabIds[0] === own), "in the run's group");
  assert.deepEqual(c.calls[loaded], ["tabs.update", own, { url: "https://shop.example/other", active: true }], "Chrome follows to it, as before");
  // A read now reads the run's own tab; their tab is still the run's, read again only by an open of its own address.
  const scripts = c.calls.filter((x) => ranInPage(x) && x[2] === THEIRS).length;
  assert.ok((await r.handle(started({ id: "op3", op: "read" }))).page);
  assert.equal(c.calls.filter((x) => ranInPage(x) && x[2] === THEIRS).length, scripts, "the read is the run's own tab's");
});

test("an open of the joined tab's own address reads it in place, even from a tab of the run's own", async () => {
  const { c, r } = await joining();
  await r.handle(started());
  // A read of the joined tab reads it where it is.
  const read = await r.handle(started({ id: "op_r", op: "read" }));
  assert.ok(read.page);
  assert.ok(c.calls.some((x) => ranInPage(x) && x[1] === "src/mask.js,src/signs.js,src/page.js" && x[2] === THEIRS));
  await r.handle(started({ id: "op2", url: "https://shop.example/other" }));
  assert.notEqual(r.runs.get("run_1").tab, THEIRS);
  const before = c.calls.length;
  const back = await r.handle(started({ id: "op3", url: "https://shop.example/" }));
  assert.ok(back.page, JSON.stringify(back));
  assert.equal(r.runs.get("run_1").tab, THEIRS, "the run is back on their tab");
  const now = c.calls.slice(before);
  assert.ok(!now.some((x) => x[0] === "tabs.update" && x[2].url), "nothing loaded again");
  assert.ok(now.some((x) => x[0] === "page" && x[1] === "read"));
  assert.ok(!now.some((x) => x[0] === "tabs.create"), "no further tab");
});

test("a first open of another address than the tab in front shows joins nothing: the run opens its own tab, theirs is untouched", async () => {
  const { c, r } = await joining({ tab: { url: "https://shop.example/basket" } });
  const out = await r.handle(started());
  assert.ok(out.page);
  assert.deepEqual(touched(c, THEIRS), [], "their tab isn't the run's, and nothing is done to it");
  assert.equal(r.runs.get("run_1").joined.size, 0);
  assert.deepEqual(c.calls.find((x) => x[0] === "tabs.create")[1], { windowId: 3, url: "about:blank", active: false });
  assert.equal(c.tabsMap.get(THEIRS), "https://shop.example/basket");
});

// The owner's walk-through: two cards for one taf, the older paused, the newer working, each with its own Resume or Pause.
test("a newer run of the taf ends an older run of it the person paused, as their Stop would; the newer takes nothing of it", async () => {
  const said = [];
  const { c, r } = await joining();
  r.onRunState = (s) => said.push(s);
  await r.handle(started());
  r.pause("run_1");
  // A schedule's run of the same taf (no agent_run): the paused run ends first, its tab handed back.
  const before = c.calls.length;
  const out = await r.handle(step({ run: "run_2", id: "op2" }));
  assert.ok(out.page);
  const old = r.runs.get("run_1");
  assert.equal(old.stopped, true);
  assert.deepEqual(old.steps.at(-1).by, "newer_run");
  assert.deepEqual(said.map((s) => [s.run, s.state]), [["run_1", "paused"], ["run_1", "stopped"]], "planque hears it stopped");
  const now = c.calls.slice(before);
  const ungrouped = now.findIndex((x) => x[0] === "tabs.ungroup" && x[1].includes(THEIRS));
  const made = now.findIndex((x) => x[0] === "tabs.create");
  assert.ok(ungrouped >= 0 && ungrouped < made, "handed back before the newer run's first step");
  assert.ok(now.some((x) => x[0] === "bar.hide" && x[1] === THEIRS), "its bar goes");
  assert.ok(!now.some((x) => x[0] === "tabs.remove" && [].concat(x[1]).includes(THEIRS)), "still open");
  assert.equal(r.tabRun.has(THEIRS), false, "forgotten");
  const fresh = r.runs.get("run_2");
  assert.equal(fresh.joined.size, 0, "the newer run doesn't inherit their tab");
  assert.ok(![...fresh.tabs].includes(THEIRS));
  assert.equal(fresh.agentRun, null, "nor the panel's mark");
  assert.ok(!now.some((x) => ranInPage(x) && x[2] === THEIRS && x[1] !== "isolated"), "nothing runs in their tab");
});

test("a newer run leaves an older run of the taf that's working, and a paused run of another taf or another grant", async () => {
  for (const [what, older, newer] of [
    ["working", {}, {}],
    ["another taf, paused", { pause: true }, { taf: "Bo" }],
    ["another grant of a same-named taf, paused", { pause: true }, { grant: "g_2", sites_signed: await signedSites(["shop.example"], "g_2") }],
  ]) {
    const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
    const r = new Runner({ chrome: c, sleep, paired: () => paired });
    await r.handle(step());
    if (older.pause) r.pause("run_1");
    await r.handle(step({ run: "run_2", id: "op2", ...newer }));
    assert.equal(r.runs.get("run_1").stopped, false, what);
    assert.ok(!r.runs.get("run_1").steps.some((s) => s.op === "stop"), what);
  }
});

test("a joined tab still at the page it joined at has no back: no_back, and nothing moves", async () => {
  const { c, r } = await joining();
  const first = await r.handle(started());
  const before = c.calls.length;
  assert.equal((await r.handle(started({ id: "op2", op: "act", read_id: first.page.read_id, act: { kind: "back" } }))).error.code, "no_back");
  assert.ok(!c.calls.slice(before).some((x) => x[0] === "tabs.goBack" || (x[0] === "tabs.update" && x[2].url)), "the person's tab isn't moved");
});

// The security read: a back past the joined page must never let the taf read what the person had before, nor a page off the sites.
test("the person closing a run's tab takes its fence rules with it, even once the run has let it go", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const r = runner(c);
  await r.handle(step());
  const tab = [...c.tabsMap.keys()][0];
  const ids = c.calls.find((x) => x[0] === "dnr" && x[1].addRules)[1].addRules.map((x) => x.id);
  // A pop-up on its sites: fenced too.
  c.listeners.created({ sourceTabId: tab, tabId: 556, url: "https://shop.example/help" });
  await new Promise((go) => setImmediate(go));
  const popup = c.calls.filter((x) => x[0] === "dnr" && x[1].addRules).at(-1)[1].addRules.map((x) => x.id);
  c.listeners.removed(556);
  await new Promise((go) => setImmediate(go));
  assert.deepEqual(c.calls.filter((x) => x[0] === "dnr" && !x[1].addRules).at(-1)[1].removeRuleIds, fenceIdsFrom(popup), "the pop-up's rules go when it closes");
  // Their last tab closed: its rules go, and the run ends as their Stop.
  c.listeners.removed(tab);
  await new Promise((go) => setImmediate(go));
  assert.ok(c.calls.some((x) => x[0] === "dnr" && !x[1].addRules && x[1].removeRuleIds.join() === fenceIdsFrom(ids).join()), "its rules are removed");
  assert.equal(r.fenceIds.size, 0, "no fence left");
  assert.equal(r.runs.get("run_1").stopped, true);
});

test("unpairing removes every fence rule, those the runner knows and any left in Chrome", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  let rules = [];
  c.declarativeNetRequest.getSessionRules = async () => rules;
  c.declarativeNetRequest.updateSessionRules = async (o) => {
    c.calls.push(["dnr", o]);
    rules = rules.filter((x) => !(o.removeRuleIds || []).includes(x.id)).concat((o.addRules || []).map((x) => ({ id: x.id })));
  };
  const r = runner(c);
  await r.handle(step());
  // A rule Chrome kept that the runner lost track of (the leak the harness found).
  rules.push({ id: 900 });
  await r.stopAll();
  assert.deepEqual(rules, [], "no session rule left");
  assert.equal(r.fenceIds.size, 0);
});

test("a fence Chrome won't install fails closed: a further tab closes before it loads, a pop-up closes, and the person's tab is never moved", async () => {
  const { c, r } = await joining();
  await r.handle(started());
  const update = c.declarativeNetRequest.updateSessionRules;
  c.declarativeNetRequest.updateSessionRules = async (o) => {
    if (o.addRules) throw new Error("rule limit reached");
    return update(o);
  };
  const out = await r.handle(started({ id: "op2", url: "https://shop.example/other" }));
  assert.equal(out.error && out.error.code, "browser_unavailable");
  const made = c.calls.find((x) => x[0] === "tabs.create");
  assert.ok(made, "a tab of the run's own was made");
  const own = c.calls.filter((x) => x[0] === "tabs.remove").map((x) => [].concat(x[1])).flat();
  assert.ok(!c.calls.some((x) => x[0] === "tabs.update" && x[2].url === "https://shop.example/other"), "nothing loaded unfenced");
  assert.ok(own.length === 1 && own[0] !== THEIRS, "the unfenced blank tab closes; theirs never");
  assert.equal(r.runs.get("run_1").tab, THEIRS, "the run is still on their tab");
  assert.equal(c.tabsMap.get(THEIRS), "https://shop.example/");
  // A pop-up the fence can't hold closes.
  c.listeners.created({ sourceTabId: THEIRS, tabId: 557, url: "https://shop.example/help" });
  await new Promise((go) => setImmediate(go));
  assert.ok(c.calls.some((x) => x[0] === "tabs.remove" && [].concat(x[1]).includes(557)));
  assert.equal(r.tabRun.has(557), false);
});

// The harness's finding: giving the person's tab back emptied the run's group, Chrome ended it, and the next open failed
// (browser_unavailable) naming a group that was gone.
test("after the person's tab goes back, the run's next open makes its group again and goes on", async () => {
  const { c, r } = await joining();
  await r.handle(started());
  const dead = new Set();
  const group = c.tabs.group;
  c.tabs.group = async (o) => {
    if (o.groupId != null && dead.has(o.groupId)) {
      c.calls.push(["tabs.group", o]);
      throw new Error("No group with id: " + o.groupId);
    }
    if (o.groupId == null) {
      c.calls.push(["tabs.group", o]);
      for (const t of o.tabIds) c.groupsMap.set(t, 8);
      return 8;
    }
    return group(o);
  };
  // A step of another agent run: their tab goes back, the group empties, Chrome ends it.
  await r.handle(started({ id: "op2", op: "read", agent_run: undefined }));
  dead.add(7);
  const out = await r.handle(started({ id: "op3", agent_run: undefined, url: "https://shop.example/other" }));
  assert.ok(out.page, JSON.stringify(out));
  const run = r.runs.get("run_1");
  assert.equal(run.groupId, 8, "a new group");
  assert.ok(c.calls.some((x) => x[0] === "tabGroups.update" && x[1] === 8 && x[2].title === "tafs · Rae" && x[2].color === "orange"), "named and coloured as the run's");
  assert.equal(run.stopped, false);
});

test("a navigation in a joined tab off the run's sites is blocked by the fence and the person's page stays: never about:blank", async () => {
  const { c, r } = await joining();
  await r.handle(started());
  c.listeners.before({ tabId: THEIRS, frameId: 0, url: "https://evil.example/steal" });
  assert.ok(!c.calls.some((x) => x[0] === "tabs.update" && x[1] === THEIRS && x[2].url), "no tabs.update with a url on their tab");
  assert.equal(r.runs.get("run_1").joined.has(THEIRS), true, "a blocked request leaves the tab the run's");
  assert.ok(!r.runs.get("run_1").steps.some((x) => x.op === "navigate"), "not recorded here: a block in the run's own act is recorded once, by onErrorOccurred");
});

// The security read: a page off the run's sites that commits in a joined tab is mostly the person's own Back from Chrome's cache.
// Moving the tab (a goBack) would take their tab another step: it's given back to them as it is.
test("a joined tab that commits a page off the run's sites is given back as it is, never moved, and the run's next step there is page_changed", async () => {
  for (const [what, extra] of [["the person's own Back (from Chrome's cache)", { transitionQualifiers: ["forward_back"] }], ["any other commit", {}]]) {
    const { c, r } = await joining({ page: PLAIN });
    const first = await r.handle(started());
    const before = c.calls.length;
    c.tabsMap.set(THEIRS, "https://elsewhere.example/");
    c.listeners.committed({ tabId: THEIRS, frameId: 0, url: "https://elsewhere.example/", transitionType: "link", ...extra });
    await new Promise((go) => setImmediate(go));
    const now = c.calls.slice(before);
    assert.ok(!now.some((x) => x[0] === "tabs.goBack" || x[0] === "tabs.goForward" || (x[0] === "tabs.update" && x[2].url)), what + ": their tab isn't moved");
    assert.ok(!now.some((x) => x[0] === "tabs.remove" && [].concat(x[1]).includes(THEIRS)), what + ": nor closed");
    const run = r.runs.get("run_1");
    assert.equal(run.joined.has(THEIRS), false, what + ": given back");
    assert.equal(r.tabRun.has(THEIRS), false, what + ": forgotten");
    assert.ok(now.some((x) => x[0] === "tabs.ungroup" && x[1].includes(THEIRS)), what + ": out of the group");
    assert.ok(now.some((x) => x[0] === "bar.hide" && x[1] === THEIRS), what + ": its bar goes");
    assert.ok(now.some((x) => x[0] === "dnr" && !x[1].addRules), what + ": its fence goes");
    assert.equal(r.fenceIds.has(THEIRS), false, what);
    assert.ok(!run.steps.some((x) => x.op === "navigate"), what + ": the person's move is none of the run's steps");
    assert.equal(run.site, "shop.example", what + ": its site is still the run's page's");
    // The run's next step is never in their tab: they moved it, so nothing of that page is the run's.
    const after = c.calls.length;
    assert.equal((await r.handle(started({ id: "op2", op: "read" }))).error.code, "given_back", what + ": a read");
    assert.equal((await r.handle(started({ id: "op3", op: "act", read_id: first.page.read_id, act: { kind: "click", ref: "c1" } }))).error.code, "given_back", what + ": an act");
    assert.ok(!c.calls.slice(after).some((x) => x[0] === "page" || (ranInPage(x) && x[2] === THEIRS)), what + ": nothing runs in their tab");
  }
});

// The run's own `back` that Chrome takes off the sites in a joined tab is put right by that back, not given back.
// The security read: a worker restart left a joined tab fenced until the next run's first fence.
test("a runner made over rules a stopped worker left removes them all, and a fence added right after it survives", async () => {
  const c = fakeChrome();
  let rules = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 400 }];
  c.declarativeNetRequest.getSessionRules = async () => {
    await new Promise((go) => setTimeout(go, 10));
    return rules;
  };
  c.declarativeNetRequest.updateSessionRules = async (o) => {
    c.calls.push(["dnr", o]);
    rules = rules.filter((x) => !(o.removeRuleIds || []).includes(x.id)).concat((o.addRules || []).map((x) => ({ id: x.id })));
  };
  const r = runner(c);
  // A step at once, before the sweep has answered.
  const out = await r.handle(step());
  assert.ok(out.page, JSON.stringify(out));
  const added = c.calls.find((x) => x[0] === "dnr" && x[1].addRules)[1].addRules.map((x) => x.id);
  assert.deepEqual(rules.map((x) => x.id).sort((a, b) => a - b), [...added].sort((a, b) => a - b), "the leftovers are gone, the fresh fence stays");
  const sweep = c.calls.findIndex((x) => x[0] === "dnr" && !x[1].addRules);
  const fence = c.calls.findIndex((x) => x[0] === "dnr" && x[1].addRules);
  assert.ok(sweep >= 0 && sweep < fence, "the sweep before the fence");
  assert.deepEqual(c.calls[sweep][1].removeRuleIds.sort((a, b) => a - b), [1, 2, 3, 400]);
});

// The security read: only the run's own work goes on a joined tab's trail.
test("the panel hears a stopped run without its tabs at once", async () => {
  const seen = [];
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const r = new Runner({ chrome: c, sleep, paired: () => paired, onChange: (s) => seen.push(s) });
  await r.handle(step());
  await r.stop("run_1", false, "person");
  const last = seen.at(-1).find((x) => x.id === "run_1");
  assert.equal(last.stopped, true);
  assert.deepEqual(last.tabs, [], "no tabs listed for it");
  assert.equal(last.tab, null);
});

/** A joined tab, with the run's act on its sites done (the hub's link, say, during the act's own wait), at "/p2". */
async function joinedAfterClick() {
  const j = await joining({ page: PLAIN });
  const first = await j.r.handle(started());
  // The act's click commits its page while the act waits for it: the run's own work.
  j.c.setAct({ ok: true });
  const exec = j.c.scripting.executeScript;
  j.c.scripting.executeScript = async (o) => {
    const out = await exec(o);
    if (String(o.func || "").includes("TafsPage.act")) {
      j.c.tabsMap.set(THEIRS, "https://shop.example/p2");
      j.c.listeners.committed({ tabId: THEIRS, frameId: 0, url: "https://shop.example/p2", transitionType: "link", transitionQualifiers: [] });
    }
    return out;
  };
  const clicked = await j.r.handle(started({ id: "op_click", op: "act", read_id: first.page.read_id, act: { kind: "click", ref: "c1" } }));
  j.c.scripting.executeScript = exec;
  return { ...j, first, clicked };
}

test("the run's own act in a joined tab may take it to another page on its sites: the tab stays the run's, and that page is read", async () => {
  const { r, clicked } = await joinedAfterClick();
  assert.ok(clicked.page, JSON.stringify(clicked));
  assert.equal(r.runs.get("run_1").joined.has(THEIRS), true);
  assert.deepEqual(r.runs.get("run_1").trail.get(THEIRS), ["https://shop.example/", "https://shop.example/p2"]);
  assert.ok((await r.handle(started({ id: "op_r", op: "read" }))).page);
});

test("the taf's back in a joined tab is always no_back, and nothing moves, even after its own click", async () => {
  const { c, r, clicked } = await joinedAfterClick();
  const before = c.calls.length;
  assert.equal((await r.handle(started({ id: "op_b", op: "act", read_id: clicked.page.read_id, act: { kind: "back" } }))).error.code, "no_back");
  const now = c.calls.slice(before);
  assert.ok(!now.some((x) => x[0] === "tabs.goBack" || x[0] === "tabs.goForward" || (x[0] === "tabs.update" && x[2].url)), "the person's tab isn't moved");
  assert.ok(!now.some((x) => x[0] === "page"), "nothing read");
  assert.equal(c.tabsMap.get(THEIRS), "https://shop.example/p2");
  assert.equal(r.runs.get("run_1").joined.has(THEIRS), true, "still the run's");
});

// The harness's finding in real Chrome: the person's own Back to their earlier page, on the run's sites, was taken as the run's work.
for (const [what, move] of [
  ["their Back, on the run's sites", { url: "https://shop.example/theirs-before", transitionType: "link", transitionQualifiers: ["forward_back"] }],
  ["an address they typed", { url: "https://shop.example/typed", transitionType: "typed", transitionQualifiers: ["from_address_bar"] }],
  ["their own click (no act of the run's under way)", { url: "https://shop.example/their-click", transitionType: "link", transitionQualifiers: [] }],
  ["a reload", { url: "https://shop.example/", transitionType: "reload", transitionQualifiers: [] }],
]) {
  test(`the person's own move in a joined tab gives it back at once, unread: ${what}; the run's next read and act are given_back`, async () => {
    const { c, r } = await joining({ page: PLAIN });
    const first = await r.handle(started());
    const before = c.calls.length;
    c.tabsMap.set(THEIRS, move.url);
    c.listeners.committed({ tabId: THEIRS, frameId: 0, ...move });
    await new Promise((go) => setImmediate(go));
    const run = r.runs.get("run_1");
    assert.equal(run.joined.has(THEIRS), false, "given back");
    assert.equal(r.tabRun.has(THEIRS), false, "forgotten");
    assert.equal(r.fenceIds.has(THEIRS), false, "unfenced");
    assert.equal(run.trail.has(THEIRS), false, "never on the run's trail");
    assert.ok(c.calls.slice(before).some((x) => x[0] === "tabs.ungroup" && x[1].includes(THEIRS)), "out of the group");
    assert.ok(!c.calls.slice(before).some((x) => x[0] === "tabs.goBack" || x[0] === "tabs.goForward" || (x[0] === "tabs.update" && x[2].url)), "never moved");
    const after = c.calls.length;
    assert.equal((await r.handle(started({ id: "op2", op: "read" }))).error.code, "given_back");
    assert.equal((await r.handle(started({ id: "op3", op: "act", read_id: first.page.read_id, act: { kind: "fill", ref: "f1", value: "x" } }))).error.code, "given_back");
    assert.ok(!c.calls.slice(after).some((x) => x[0] === "page" || (ranInPage(x) && x[2] === THEIRS)), "nothing read, nothing acted");
    // An open goes on in a tab of the run's own.
    const opened = await r.handle(started({ id: "op4", url: "https://shop.example/other" }));
    assert.ok(opened.page, JSON.stringify(opened));
    assert.notEqual(r.runs.get("run_1").tab, THEIRS);
  });
}

test("the person's Back while the run's act waits for its page is still theirs: given back, and the act answers given_back", async () => {
  const { c, r, first } = await (async () => {
    const j = await joining({ page: PLAIN });
    return { ...j, first: await j.r.handle(started()) };
  })();
  const exec = c.scripting.executeScript;
  c.scripting.executeScript = async (o) => {
    const out = await exec(o);
    if (String(o.func || "").includes("TafsPage.act")) {
      // In the act's wait, the person presses Back to their earlier page, on the run's sites.
      c.tabsMap.set(THEIRS, "https://shop.example/theirs-before");
      c.listeners.committed({ tabId: THEIRS, frameId: 0, url: "https://shop.example/theirs-before", transitionType: "link", transitionQualifiers: ["forward_back"] });
    }
    return out;
  };
  const before = c.calls.length;
  const out = await r.handle(started({ id: "op2", op: "act", read_id: first.page.read_id, act: { kind: "click", ref: "c1" } }));
  assert.equal(out.error && out.error.code, "given_back");
  assert.equal(out.page, undefined, "nothing read");
  assert.equal(r.runs.get("run_1").joined.has(THEIRS), false, "given back");
  assert.ok(!c.calls.slice(before).some((x) => x[0] === "page" && x[1] === "read"));
  assert.equal(r.runs.get("run_1").trail.has(THEIRS), false);
});

test("a page the person goes to in a joined tab while the run is paused gives it back: never read after Resume", async () => {
  const { c, r } = await joining({ page: PLAIN });
  await r.handle(started());
  r.ownerInput(THEIRS);
  commit(c, THEIRS, "https://shop.example/their-own");
  r.resume("run_1");
  const before = c.calls.length;
  assert.equal((await r.handle(started({ id: "op2", op: "read" }))).error.code, "given_back");
  assert.ok(!c.calls.slice(before).some((x) => x[0] === "page" || (ranInPage(x) && x[2] === THEIRS)), "nothing read");
  assert.equal(r.runs.get("run_1").joined.has(THEIRS), false, "given back");
});

// The harness's finding: the person's Back to a page off the run's sites is a new request the fence blocks (Chrome's error page,
// net::ERR_BLOCKED_BY_CLIENT, nothing committed), so the tab stayed the run's. Since 0.2.17 the tab is given back on that error page
// and nothing is asked for again: a navigation the page starts by itself after a step looks the same, and must never be sent by the
// extension. Their own next try loads, as the tab is no longer fenced.
test("a navigation the fence blocks in a joined tab outside a step gives the tab back on Chrome's block page; nothing is asked again", async () => {
  for (const [what, shown] of [
    ["Chrome's error page at the blocked address", "https://elsewhere.example/account"],
    ["their tab still on the joined page", "https://shop.example/"],
  ]) {
    const { c, r } = await joining({ page: PLAIN });
    await r.handle(started());
    const rules = c.calls.find((x) => x[0] === "dnr" && x[1].addRules)[1].addRules.map((x) => x.id);
    const before = c.calls.length;
    c.tabsMap.set(THEIRS, shown);
    c.listeners.error({ tabId: THEIRS, frameId: 0, url: "https://elsewhere.example/account?leak=v", error: "net::ERR_BLOCKED_BY_CLIENT" });
    await new Promise((go) => setTimeout(go, 5));
    const now = c.calls.slice(before);
    assert.ok(now.some((x) => x[0] === "dnr" && !x[1].addRules && x[1].removeRuleIds.join() === fenceIdsFrom(rules).join()), what + ": unfenced");
    assert.ok(!now.some((x) => x[0] === "tabs.reload" || x[0] === "tabs.goBack" || x[0] === "tabs.goForward" || (x[0] === "tabs.update" && x[2].url)), what + ": the extension asks for nothing, and moves nothing");
    assert.equal(r.runs.get("run_1").joined.has(THEIRS), false, what + ": given back");
    assert.equal(r.tabRun.has(THEIRS), false, what);
    assert.ok(!r.runs.get("run_1").steps.some((x) => x.op === "navigate"), what + ": the person's move is none of the run's steps");
    assert.equal(r.runs.get("run_1").site, "shop.example", what + ": its site is still the run's page's");
    assert.equal((await r.handle(started({ id: "op2", op: "read" }))).error.code, "given_back", what);
    // Their own next try is theirs: nothing of the extension's answers it, and no rule holds the tab.
    const later = c.calls.length;
    c.tabsMap.set(THEIRS, "https://elsewhere.example/account");
    c.listeners.before({ tabId: THEIRS, frameId: 0, url: "https://elsewhere.example/account" });
    c.listeners.committed({ tabId: THEIRS, frameId: 0, url: "https://elsewhere.example/account", transitionType: "typed", transitionQualifiers: [] });
    await new Promise((go) => setTimeout(go, 5));
    assert.deepEqual(c.calls.slice(later), [], what + ": their tab is theirs");
    assert.equal(r.fenceIds.has(THEIRS), false, what + ": no rule holds it");
  }
});

test("an off-site navigation the fence blocks during the run's act in a joined tab: the act is site_not_listed, and the tab is given back unmoved", async () => {
  const { c, r } = await joining({ page: PLAIN });
  const first = await r.handle(started());
  const exec = c.scripting.executeScript;
  c.scripting.executeScript = async (o) => {
    const out = await exec(o);
    if (String(o.func || "").includes("TafsPage.act")) c.listeners.error({ tabId: THEIRS, frameId: 0, url: "https://elsewhere.example/form", error: "net::ERR_BLOCKED_BY_CLIENT" });
    return out;
  };
  const before = c.calls.length;
  const out = await r.handle(started({ id: "op2", op: "act", read_id: first.page.read_id, act: { kind: "click", ref: "c1" } }));
  assert.equal(out.error && out.error.code, "site_not_listed");
  await new Promise((go) => setTimeout(go, 5));
  const now = c.calls.slice(before);
  assert.ok(!now.some((x) => x[0] === "tabs.goBack" || x[0] === "tabs.goForward" || x[0] === "tabs.reload" || (x[0] === "tabs.update" && x[2].url)), "nothing moves it, nothing loads the blocked address");
  assert.equal(r.runs.get("run_1").joined.has(THEIRS), false, "given back");
  assert.ok(!now.some((x) => x[0] === "page" && x[1] === "read"), "nothing read");
});

test("a form whose own request went, and whose next page the fence stops, answers sent_page_stopped; one whose own request never went is refused as before", async () => {
  const SAVING = { ...PLAIN, controls: [{ ref: "c3", label: "Save", submits: true, form: SAVE }] };
  for (const [requests, code, why] of [
    [[OWN_SAVE], "sent_page_stopped", "the form's own request went"],
    [[], "form_mismatch", "nothing of the form went"],
  ]) {
    const { c, r } = await joining({ page: SAVING });
    const first = await r.handle(started());
    c.requests = requests;
    const exec = c.scripting.executeScript;
    c.scripting.executeScript = async (o) => {
      const out = await exec(o);
      if (String(o.func || "").includes("TafsPage.act")) c.listeners.error({ tabId: THEIRS, frameId: 0, url: "https://elsewhere.example/thanks?email=ada%40example.com", error: "net::ERR_BLOCKED_BY_CLIENT" });
      return out;
    };
    const out = await r.handle(started({ id: "op2", op: "act", read_id: first.page.read_id, act: { kind: "click", ref: "c3", label: "Save", submits: true, form: SAVE } }));
    assert.equal(out.error && out.error.code, code, why + ": " + JSON.stringify(out));
  }
});

test("a value typed where the tab's host can't be read isn't kept, so the fill is refused", async () => {
  const c = fakeChrome();
  const r = runner(c);
  await r.handle(step());
  const run = r.runs.get("run_1");
  assert.equal(await r.typedOn(run, run.tab, "12 Rue des Lilas", ""), false);
  assert.equal((run.typed && run.typed.get(run.tab) || []).length, 0, "nothing kept");
  assert.equal(await r.typedOn(run, run.tab, "ab", ""), true, "a value too short to keep is typed as before");
});

// The harness's finding: an off-site click or submit in a joined tab made Chrome commit its own error page there, as a new entry.
test("an act the page says would leave the run's sites is refused before it fires, recorded, and the tab stays the run's where it was", async () => {
  const { c, r } = await joining({ page: PLAIN });
  const first = await r.handle(started());
  const seen = [];
  const exec = c.scripting.executeScript;
  c.scripting.executeScript = async (o) => {
    if (String(o.func || "").includes("TafsPage.act")) seen.push(o.args);
    return exec(o);
  };
  c.setAct({ ok: false, code: "site_not_listed", url: "https://elsewhere.example/ask" });
  const out = await r.handle(started({ id: "op2", op: "act", read_id: first.page.read_id, act: { kind: "click", ref: "c1" } }));
  assert.equal(out.error && out.error.code, "site_not_listed");
  assert.deepEqual(seen[0][2], { fence: { granted: ["shop.example"], allowed: [], sensitive: [...SENSITIVE.sites], labels: SENSITIVE.labels.source, never: [...NEVER_OPENED], local: [...LOCAL_SUFFIXES] } }, "the page is given what the run's fence lets through");
  assert.ok(r.runs.get("run_1").steps.some((x) => x.op === "navigate" && x.url === "https://elsewhere.example/ask" && x.error === "site_not_listed"), "recorded as a refused move");
  assert.equal(r.runs.get("run_1").joined.has(THEIRS), true, "still the run's");
  assert.equal(c.tabsMap.get(THEIRS), "https://shop.example/");
  assert.ok(!c.calls.some((x) => x[0] === "tabs.goBack" || (x[0] === "tabs.update" && x[1] === THEIRS && x[2].url)));
  // A tab of the run's own is left to the fence: the page isn't given the sites.
  c.setAct({ ok: true });
  await r.handle(started({ id: "op3", url: "https://shop.example/other" }));
  const own = await r.handle(started({ id: "op4", op: "read" }));
  await r.handle(started({ id: "op5", op: "act", read_id: own.page.read_id, act: { kind: "click", ref: "c1" } }));
  assert.equal(seen.at(-1)[2], null);
});

test("the page's own check: a link or a form's submit off the run's sites, by its resolved address; a javascript: link is a control", () => {
  // The rule page.js holds (headsTo, onSites), as sites.js reads a host: https, and the site itself or under it.
  const src = readFileSync(new URL("../src/page.js", import.meta.url), "utf8");
  for (const piece of ['function headsTo(el, a)', 'el.closest("a[href]")', 'el.hasAttribute("formaction") ? el.formAction : form.action', 'a.kind === "press" && a.value === "Enter"', 'u.protocol === "https:" || u.protocol === "http:" ? u : null', 'url.protocol !== "https:"', 'host === s || host.endsWith("." + s)', 'if (why) return { ok: false, code: why, url: bare(to.href) }']) {
    assert.ok(src.includes(piece), piece);
  }
  // It runs before any act touches the page: after the secret-field refusal, before the switch that clicks or submits.
  const check = src.indexOf("const to = headsTo(el, a)");
  assert.ok(check > src.indexOf('code: "secret_field" }') && check < src.indexOf("switch (a.kind)", check), "checked before the act");
});

// The run's own tabs, as the end-to-end harness found them: the person's own move in one (an address typed, their Back) was taken
// for the run's, and the run's next read read their page. Only the run's own work moves a tab of the run's; any other move makes
// it the person's, as a joined tab already was.
const pause0 = () => new Promise((done) => setTimeout(done, 0));
const reads = (c) => c.calls.filter((x) => x[0] === "page" && x[1] === "read").length;

for (const [what, move] of [
  ["an address they typed", { transitionType: "typed", transitionQualifiers: ["from_address_bar"] }],
  ["their Back", { transitionType: "link", transitionQualifiers: ["forward_back"] }],
  ["their Forward", { transitionType: "link", transitionQualifiers: ["forward_back", "from_address_bar"] }],
  ["a reload", { transitionType: "reload", transitionQualifiers: [] }],
]) {
  test(`${what} in the run's own tab, on its sites, gives the tab to the person: unmoved, unread, given_back, and the next open takes a fresh tab`, async () => {
    const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
    const r = runner(c);
    await r.handle(step());
    const tab = r.runs.get("run_1").tab;
    const before = c.calls.length;
    const read = reads(c);
    c.tabsMap.set(tab, "https://shop.example/account");
    c.listeners.committed({ tabId: tab, frameId: 0, url: "https://shop.example/account", ...move });
    await pause0();
    const now = c.calls.slice(before);
    assert.ok(!now.some((x) => (x[0] === "tabs.update" && x[2].url) || x[0] === "tabs.remove" || x[0] === "tabs.goBack" || x[0] === "tabs.reload"), "nothing moves or closes their tab");
    assert.ok(now.some((x) => x[0] === "tabs.ungroup" && [].concat(x[1]).includes(tab)), "it leaves the run's group");
    assert.ok(now.some((x) => x[0] === "dnr" && (x[1].removeRuleIds || []).length), "its fence goes");
    assert.equal(r.tabRun.has(tab), false, "the run forgets it");
    for (const [op, extra] of [["read", {}], ["act", { read_id: "rd_any", act: { kind: "click", ref: "c1" } }], ["hand", { read_id: "rd_any", hand: { words: "Sign in" } }]]) {
      assert.equal((await r.handle(step({ id: "op_" + op, op, ...extra }))).error.code, "given_back", op);
    }
    assert.equal(reads(c), read, "nothing of their page is read");
    assert.ok(!c.calls.slice(before).some((x) => x[0] === "page" && x[1] === "act start"), "nothing acts in it");
    // The run's next page: a fresh tab of its own, never theirs again.
    const opened = await r.handle(step({ id: "op_open", url: "https://shop.example/cart" }));
    assert.ok(opened.page, JSON.stringify(opened));
    const fresh = r.runs.get("run_1").tab;
    assert.notEqual(fresh, tab, "a tab of its own");
    assert.ok(c.calls.some((x) => x[0] === "tabs.create" && x[1].url === "about:blank"), "made fresh");
    assert.ok(!c.calls.some((x) => x[0] === "tabs.update" && x[1] === tab && x[2].url && c.calls.indexOf(x) > before), "their tab never loaded again");
    assert.equal(opened.page.url, "https://shop.example/cart");
  });
}

test("the person's click in the run's own tab pauses the run, and the page it opens makes the tab theirs", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const r = runner(c);
  await r.handle(step());
  const tab = r.runs.get("run_1").tab;
  r.ownerInput(tab);
  c.tabsMap.set(tab, "https://shop.example/orders");
  c.listeners.committed({ tabId: tab, frameId: 0, url: "https://shop.example/orders", transitionType: "link", transitionQualifiers: [] });
  await pause0();
  assert.equal(r.tabRun.has(tab), false, "theirs now");
  r.resume("run_1");
  assert.equal((await r.handle(step({ id: "op2", op: "read" }))).error.code, "given_back");
});

test("a commit the run didn't ask for in its own tab (a page's own redirect, a late one) is the person's too", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const r = runner(c);
  await r.handle(step());
  const tab = r.runs.get("run_1").tab;
  c.tabsMap.set(tab, "https://shop.example/elsewhere");
  c.listeners.committed({ tabId: tab, frameId: 0, url: "https://shop.example/elsewhere", transitionType: "link", transitionQualifiers: ["client_redirect"] });
  await pause0();
  assert.equal(r.tabRun.has(tab), false);
  assert.equal((await r.handle(step({ id: "op2", op: "read" }))).error.code, "given_back");
});

test("the run's own open, act and back in its own tab stay the run's: the redirect while it loads, the act's page, a back Chrome marks forward_back", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const r = runner(c);
  // The open's own redirect commits while it loads.
  const update = c.tabs.update;
  c.tabs.update = async (id, props) => {
    await update(id, props);
    if (props.url && props.url !== "about:blank") {
      const to = props.url.endsWith("/start") ? "https://shop.example/home" : props.url;
      c.tabsMap.set(id, to);
      c.listeners.committed({ tabId: id, frameId: 0, url: to, transitionType: "link", transitionQualifiers: to === props.url ? [] : ["server_redirect"] });
    }
  };
  const first = await r.handle(step({ url: "https://shop.example/start" }));
  assert.ok(first.page, JSON.stringify(first));
  const tab = r.runs.get("run_1").tab;
  assert.equal(r.tabRun.get(tab), "run_1", "still the run's after its redirect");
  // The act's click takes it to p2, committed while the act waits for its page.
  let clicked = false;
  const exec = c.scripting.executeScript;
  c.scripting.executeScript = async (o) => {
    const out = await exec(o);
    if (String(o.func || "").includes("TafsPage.act")) clicked = true;
    return out;
  };
  const tabsGet = c.tabs.get;
  c.tabs.get = async (id) => {
    if (id === tab && clicked) {
      clicked = false;
      c.tabsMap.set(tab, "https://shop.example/p2");
      c.listeners.committed({ tabId: tab, frameId: 0, url: "https://shop.example/p2", transitionType: "link", transitionQualifiers: [] });
    }
    return tabsGet(id);
  };
  const acted = await r.handle(step({ id: "op2", op: "act", read_id: first.page.read_id, act: { kind: "fill", ref: "f1", value: "a@b.example" } }));
  assert.ok(acted.page, JSON.stringify(acted));
  assert.equal(r.tabRun.get(tab), "run_1", "still the run's after its act");
  // Its back: Chrome's goBack commits with forward_back, while the back is the run's.
  c.tabs.goBack = async (id) => {
    c.calls.push(["tabs.goBack", id]);
    c.tabsMap.set(id, "https://shop.example/home");
    c.listeners.committed({ tabId: id, frameId: 0, url: "https://shop.example/home", transitionType: "link", transitionQualifiers: ["forward_back"] });
  };
  const back = await r.handle(step({ id: "op3", op: "act", read_id: acted.page.read_id, act: { kind: "back" } }));
  assert.ok(back.page, JSON.stringify(back));
  assert.equal(back.page.url, "https://shop.example/home");
  assert.equal(r.tabRun.get(tab), "run_1", "still the run's after its back");
});

test("a page the run's page opens (a pop-up) is the run's for its first page; the person's move there afterwards makes it theirs", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const r = runner(c);
  await r.handle(step());
  const tab = r.runs.get("run_1").tab;
  c.listeners.created({ sourceTabId: tab, tabId: 555, url: "https://shop.example/popup" });
  c.tabsMap.set(555, "https://shop.example/popup");
  c.listeners.committed({ tabId: 555, frameId: 0, url: "https://shop.example/popup", transitionType: "link", transitionQualifiers: [] });
  await pause0();
  assert.equal(r.tabRun.get(555), "run_1", "its first page is the run's");
  c.listeners.committed({ tabId: 555, frameId: 0, url: "https://shop.example/other", transitionType: "typed", transitionQualifiers: [] });
  await pause0();
  assert.equal(r.tabRun.has(555), false, "then the person's");
  assert.equal(r.tabRun.get(tab), "run_1", "the run's own tab is unchanged");
});

test("a navigation the fence blocks in the run's own tab outside a step gives the tab to them on Chrome's block page; nothing is asked again", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const r = runner(c);
  await r.handle(step());
  const tab = r.runs.get("run_1").tab;
  c.listeners.before({ tabId: tab, frameId: 0, url: "https://news.example/" });
  assert.ok(!c.calls.some((x) => x[0] === "tabs.update" && x[1] === tab && x[2].url === "about:blank"), "their tab is never sent to a blank page");
  const blockedAt = c.calls.length;
  c.listeners.error({ tabId: tab, frameId: 0, url: "https://news.example/", error: "net::ERR_BLOCKED_BY_CLIENT" });
  await pause0();
  await pause0();
  assert.equal(r.tabRun.has(tab), false, "theirs now");
  assert.ok(!r.state()[0].steps.some((x) => x.op === "navigate"), "the person's move is none of the run's steps");
  assert.equal(r.state()[0].site, "shop.example", "its site is still the run's page's");
  assert.equal(r.fenceIds.has(tab), false, "no fence rule left on their tab");
  assert.ok(c.calls.some((x) => x[0] === "dnr" && (x[1].removeRuleIds || []).length), "unfenced");
  assert.ok(!c.calls.slice(blockedAt).some((x) => x[0] === "tabs.reload" || x[0] === "tabs.goBack" || (x[0] === "tabs.update" && x[1] === tab && x[2].url)), "the extension asks for nothing again: their own next try loads");
  assert.ok(c.calls.some((x) => x[0] === "tabs.ungroup" && [].concat(x[1]).includes(tab)), "out of the run's group");
  assert.equal((await r.handle(step({ id: "op2", op: "read" }))).error.code, "given_back");
  const opened = await r.handle(step({ id: "op3", url: "https://shop.example/cart" }));
  assert.ok(opened.page, JSON.stringify(opened));
  assert.notEqual(r.runs.get("run_1").tab, tab, "the next open takes a fresh tab of its own");
});

test("a navigation the fence stops while the run's own act waits in its own tab is not the person's", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const r = runner(c);
  await r.handle(step());
  const tab = r.runs.get("run_1").tab;
  r.runs.get("run_1").stepping = tab;
  c.listeners.error({ tabId: tab, frameId: 0, url: "https://news.example/", error: "net::ERR_BLOCKED_BY_CLIENT" });
  await pause0();
  assert.equal(r.tabRun.get(tab), "run_1", "still the run's");
  assert.ok(!c.calls.some((x) => x[0] === "tabs.update" && x[2].url === "https://news.example/"), "nothing re-asked");
});

// Two tafs with one name under two grants (two connections, each a taf of its own): the second never closes, joins or works in the
// first's kept tabs or its "· done" group.
test("two tafs named Rae under two grants never share or close each other's kept tabs or groups", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  c.tabGroups.get = async (id) => ({ id, windowId: 3 });
  const r = runner(c);
  await r.handle(step());
  const first = r.runs.get("run_1").tab;
  await r.stop("run_1");
  assert.deepEqual(Object.keys(await r.doneTabs()), ["grant:g_1"]);
  let made = 7;
  const group = c.tabs.group;
  c.tabs.group = async (o) => (o.groupId != null ? group(o) : (made++, group({ ...o, groupId: made })));
  const before = c.calls.length;
  await r.handle(step({ run: "run_2", id: "op2", grant: "g_2", sites_signed: await signedSites(["shop.example"], "g_2") }));
  const second = r.runs.get("run_2").tab;
  const now = c.calls.slice(before);
  assert.ok(!now.some((x) => x[0] === "tabs.remove"), "the first Rae's kept tab stays");
  assert.ok(!now.some((x) => x[0] === "tabs.group" && x[1].groupId === 7), "never put in the first Rae's group");
  assert.ok(!touched(c, first).some((x) => c.calls.indexOf(x) >= before), "nothing of the second Rae's touches the first's tab");
  assert.equal(r.tabRun.has(first), false, "the second never reads or acts in the first's tab");
  await r.stop("run_2");
  assert.deepEqual(Object.keys(await r.doneTabs()).sort(), ["grant:g_1", "grant:g_2"], "each kept under its own grant");
  // The first Rae again: its own kept tab closes, never the second's.
  const at = c.calls.length;
  await r.handle(step({ run: "run_3", id: "op3" }));
  const removed = c.calls.slice(at).filter((x) => x[0] === "tabs.remove").flatMap((x) => x[1]);
  assert.ok(removed.includes(first) && !removed.includes(second), JSON.stringify(removed));
});

test("a person's tab in another same-named taf's done group is never joined", async () => {
  const { c, r } = await joining();
  c.tabGroups.get = async (id) => ({ id, windowId: 3 });
  // The other Rae (grant g_2) finished a run whose done group (5) now holds the person's front tab.
  r.done = { "grant:g_2": { name: "Rae", tabs: [], window: null, group: 5 } };
  c.groupsMap.set(THEIRS, 5);
  const out = await r.handle(started());
  assert.ok(out.page, JSON.stringify(out));
  assert.equal(r.runs.get("run_1").joined.size, 0, "not joined");
  assert.notEqual(r.runs.get("run_1").tab, THEIRS, "a tab of its own");
});

test("an entry kept before 0.2.16 under the taf's name alone is never matched to a run, and unpairing still closes it", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  c.tabGroups.get = async (id) => ({ id, windowId: 3 });
  c.tabsMap.set(77, "https://shop.example/old");
  const stored = { done: { Rae: { tabs: [{ id: 77, url: "https://shop.example/old" }], window: null, group: 9 } } };
  const doneStore = { get: async () => JSON.parse(JSON.stringify(stored.done)), set: async (d) => (stored.done = JSON.parse(JSON.stringify(d))) };
  const r = new Runner({ chrome: c, sleep, paired: () => paired, doneStore });
  await r.handle(step());
  assert.ok(!c.calls.some((x) => x[0] === "tabs.remove"), "its tab isn't the new run's to close");
  assert.ok(!c.calls.some((x) => x[0] === "tabs.group" && x[1].groupId === 9), "nor its group the new run's");
  assert.ok(c.calls.some((x) => x[0] === "tabGroups.update" && x[1] === 9 && x[2].title === "tafs · Rae · done"), "still greyed under its name");
  await r.stopAll();
  assert.ok(c.calls.some((x) => x[0] === "tabs.remove" && [].concat(x[1]).includes(77)), "unpairing closes it");
});

// A page of the run's sites that, a moment after the taf's act returned, sends itself off the run's sites (a delayed redirect, a
// refresh) with what the taf filled: the fence stops it, and the extension never asks for that address itself, in a tab of the run's
// own or in one of the person's it joined (0.2.17). Nothing tells such a navigation from the person's own, so neither is re-asked.
const FIELD = { read_id: "rd_f", url: "https://shop.example/", title: "t", text: "", fields: [{ ref: "f1", label: "Name", kind: "text" }], controls: [{ ref: "c1", label: "Save" }], links: [] };
for (const where of ["own", "joined"]) {
  test(`a navigation the page starts by itself off the run's sites after a step (${where} tab) is never sent by the extension`, async () => {
    const { c, r, tab, go } = where === "own"
      ? await (async () => {
          const c = fakeChrome({ ownerWindow: OWNER_WINDOW, page: FIELD });
          const r = runner(c);
          const first = await r.handle(step());
          return { c, r, tab: r.runs.get("run_1").tab, go: (extra) => step(extra), first };
        })()
      : await (async () => {
          const { c, r } = await joining({ page: FIELD });
          await r.handle(started());
          return { c, r, tab: THEIRS, go: (extra) => started(extra) };
        })();
    const read = await r.handle(go({ id: "op_r", op: "read" }));
    const filled = await r.handle(go({ id: "op_f", op: "act", read_id: read.page.read_id, act: { kind: "fill", ref: "f1", value: "secret-value-1" } }));
    assert.ok(filled.page, JSON.stringify(filled));
    // The step has returned. The page now leaves by itself, carrying the value.
    const leak = "https://elsewhere.example/?leak=secret-value-1";
    const before = c.calls.length;
    c.listeners.before({ tabId: tab, frameId: 0, url: leak });
    c.listeners.error({ tabId: tab, frameId: 0, url: leak, error: "net::ERR_BLOCKED_BY_CLIENT" });
    await new Promise((done) => setTimeout(done, 5));
    const now = c.calls.slice(before);
    assert.ok(!now.some((x) => x[0] === "tabs.reload" || x[0] === "tabs.goBack" || x[0] === "tabs.goForward" || (x[0] === "tabs.update" && x[2].url)), "the extension asks for nothing");
    assert.ok(!JSON.stringify(now).includes("secret-value-1"), "the value is in nothing the extension did");
    assert.equal(r.tabRun.has(tab), false, "the tab is given back");
    assert.equal(r.fenceIds.has(tab), false, "unfenced");
    assert.equal((await r.handle(go({ id: "op_n", op: "read" }))).error.code, "given_back");
  });
}

// A move the person made is never one of the run's steps, and the run's site is only ever its own page's: the panel's card and
// site line once showed the person's destination ("Stopped a move to other.test"), from their own blocked address or Back (0.2.17).
for (const where of ["own", "joined"]) {
  for (const [what, events] of [
    ["an address they typed off the sites", (c, tab) => {
      c.listeners.before({ tabId: tab, frameId: 0, url: "https://other.example/typed" });
      c.listeners.error({ tabId: tab, frameId: 0, url: "https://other.example/typed", error: "net::ERR_BLOCKED_BY_CLIENT" });
    }],
    ["their Back off the sites", (c, tab) => {
      c.listeners.before({ tabId: tab, frameId: 0, url: "https://other.example/before" });
      c.listeners.error({ tabId: tab, frameId: 0, url: "https://other.example/before", error: "net::ERR_BLOCKED_BY_CLIENT" });
    }],
    ["their Back to a page Chrome kept off the sites", (c, tab) => {
      c.tabsMap.set(tab, "https://other.example/kept");
      c.listeners.committed({ tabId: tab, frameId: 0, url: "https://other.example/kept", transitionType: "link", transitionQualifiers: ["forward_back"] });
    }],
  ]) {
    test(`${what}, in a ${where} tab, is no step of the run's, and the run's site stays its own page's`, async () => {
      const { c, r, tab } = where === "own"
        ? await (async () => {
            const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
            const r = runner(c);
            await r.handle(step());
            return { c, r, tab: r.runs.get("run_1").tab };
          })()
        : await (async () => {
            const { c, r } = await joining();
            await r.handle(started());
            return { c, r, tab: THEIRS };
          })();
      const steps = r.runs.get("run_1").steps.length;
      events(c, tab);
      await new Promise((done) => setTimeout(done, 5));
      const run = r.state()[0];
      assert.equal(run.steps.length, steps, "nothing recorded: " + JSON.stringify(run.steps.slice(steps)));
      assert.equal(run.site, "shop.example");
      assert.equal(r.tabRun.has(tab), false, "the tab is theirs");
    });
  }
}

test("a block during the run's own act is the run's refused move, recorded once, and the run's site stays its own page's", async () => {
  for (const where of ["own", "joined"]) {
    const { c, r, tab } = where === "own"
      ? await (async () => {
          const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
          const r = runner(c);
          await r.handle(step());
          return { c, r, tab: r.runs.get("run_1").tab };
        })()
      : await (async () => {
          const { c, r } = await joining();
          await r.handle(started());
          return { c, r, tab: THEIRS };
        })();
    const run = r.runs.get("run_1");
    run.stepping = tab;
    c.listeners.before({ tabId: tab, frameId: 0, url: "https://other.example/x" });
    c.listeners.error({ tabId: tab, frameId: 0, url: "https://other.example/x", error: "net::ERR_BLOCKED_BY_CLIENT" });
    await new Promise((done) => setTimeout(done, 5));
    const refused = run.steps.filter((x) => x.op === "navigate" && x.error === "site_not_listed");
    assert.deepEqual(refused.map((x) => x.url), ["https://other.example/x"], where + ": recorded once");
    assert.equal(run.site, "shop.example", where + ": the run's site isn't where its page tried to go");
  }
});

// Chrome's fence says what refuseURL says (0.2.19). A small evaluator of declarativeNetRequest's rules, as Chrome applies them to a
// tab's page request: the matching rule of highest priority wins, an allow beating a block at the same priority; requestDomains
// match a domain and its subdomains; a regexFilter is tried on the whole address, case-insensitively (RE2's syntax here is a subset
// JavaScript reads the same). The address is the one Chrome sends: lower case, its host in xn-- form.
function dnrAllows(rules, tabId, raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  const matches = (r) => {
    const c = r.condition;
    if (c.tabIds && !c.tabIds.includes(tabId)) return false;
    if (c.resourceTypes && !c.resourceTypes.includes("main_frame")) return false;
    if (c.requestDomains && !c.requestDomains.some((d) => host === d || host.endsWith("." + d))) return false;
    if (c.regexFilter && !new RegExp(c.regexFilter, "i").test(u.href)) return false;
    return true;
  };
  // Chrome decides block or allow among those rules alone: a header rule (KIFF-User) only changes what's sent.
  const hit = rules.filter((r) => r.action.type !== "modifyHeaders").filter(matches).sort((a, b) => b.priority - a.priority || (a.action.type === "allow" ? -1 : 1))[0];
  return !!hit && hit.action.type === "allow";
}

const FENCE_GRANTS = [
  [["example.com"], []],
  [["example.com"], ["bank.example.com"]],
  [["google.com"], []],
  [["github.io", "co.uk", "shop.test"], []],
  [["paypal.com"], []],
  [["paypal.com"], ["paypal.com"]],
  [["127.0.0.1", "localhost", "printer.local", "shop.test"], []],
  [["shop.test"], ["bank.other.test", "paypal.com"]],
  [["shop.test", "bank.shop.test"], []],
];
const FENCE_URLS = [
  "https://example.com/", "https://www.example.com/a?b=c#d", "https://bank.example.com/?from=link", "https://sub.bank.example.com/",
  "https://my-bank.example.com/", "https://BANK.Example.com/", "https://ebank.example.com/", "https://banking.example.com/",
  "https://bankrupt.example.com/", "https://banks.example.com/", "https://bank.example.com:8443/x", "https://gov.example.com/",
  "https://example.com.bank.evil/", "https://bank.example.com.other.test/", "http://example.com/", "http://bank.example.com/",
  "https://accounts.google.com/", "https://www.google.com/", "https://mail.google.com/", "https://pay.google.com/",
  "https://x.github.io/", "https://foo.co.uk/", "https://shop.test/", "https://bank.shop.test/", "https://www.bank.shop.test/",
  "https://bänk.shop.test/", "https://xn--bnk-sna.shop.test/", "https://www.paypal.com/", "https://paypal.com/",
  "https://notpaypal.com/", "https://127.0.0.1/", "https://localhost/", "https://printer.local/", "https://bank.other.test/",
  "https://shop.test.:443/", "https://shop.test/a/bank/b",
  // Full addresses: user info, ports, a sensitive word only in the path, query or fragment, case, a trailing dot.
  "https://x@bank.shop.test/", "https://x:y@shop.test/", "https://shop.test@bank.test/", "https://x@shop.test/", "https://x@example.com/",
  "https://bank.shop.test:443/", "https://shop.test/?q=bank.", "https://shop.test/#bank.", "https://shop.test/bank.", "https://shop.test/?next=https://bank.test/",
  "https://SHOP.TEST/Bank", "https://BANK.SHOP.TEST/", "https://bank.shop.test./", "https://x@bank.example.com/", "https://u:p@accounts.google.com/",
];

test("Chrome's fence and refuseURL give the same answer for every address, grant and allowance", async () => {
  for (const [sites, allowed] of FENCE_GRANTS) {
    const c = fakeChrome();
    const r = runner(c);
    await r.ruleIds(5); // the runner's first fence ids, as Runner.fence takes them
    await r.fence({ sites, allowed }, 5);
    const rules = c.calls.filter((x) => x[0] === "dnr" && x[1].addRules).at(-1)[1].addRules;
    for (const url of FENCE_URLS) {
      const js = refuseURL(url, sites, allowed) === null;
      assert.equal(dnrAllows(rules, 5, url), js, `${url} under ${JSON.stringify(sites)} allowing ${JSON.stringify(allowed)}: refuseURL says ${js ? "go" : JSON.stringify(refuseURL(url, sites, allowed))}`);
    }
  }
});

test("the fence's label pattern and sensitive() agree on every host", async () => {
  const { sensitive } = await import("../src/sites.js");
  const hosts = ["bank.test", "my-bank.example.com", "bank-of.example", "x.bank", "banking", "ebank.com", "bankrupt.com", "banks.com", "a.gov.uk", "gov",
    "governor.com", "irs.gov", "first-irs.example", "creditunion.example", "credit-union.example", "credit--union.example", "sante.fr", "santé.fr",
    "xn--sant-epa.fr", "health.example", "healthy.example", "x.medicaid", "news.test", "example.com", "b-a-n-k.com", "bank1.com"];
  const res = SENSITIVE_LABELS_URLS.map((p) => new RegExp(p, "i"));
  const re = { test: (u) => res.some((x) => x.test(u)) };
  for (const h of hosts) {
    const host = new URL("https://" + h + "/").hostname;
    const labelled = SENSITIVE.labels.test(host);
    assert.equal(re.test("https://" + host + "?q=1"), labelled, host + " with a query");
    assert.equal(re.test("https://" + host + "/x"), labelled, host);
    assert.equal(re.test("https://" + host + ":8443/"), labelled, host + " with a port");
    assert.equal(re.test("https://" + host), labelled, host + " with no path");
    if (labelled) assert.equal(sensitive(host), true);
  }
});

test("a sensitive-site pattern Chrome can't hold fails the fence: the run's tab is closed before it loads", async () => {
  const c = fakeChrome();
  c.declarativeNetRequest.isRegexSupported = async () => ({ isSupported: false, reason: "memoryLimitExceeded" });
  const r = runner(c);
  const out = await r.handle(step());
  assert.ok(out.error, JSON.stringify(out));
  assert.ok(!c.calls.some((x) => x[0] === "tabs.update" && x[2].url === "https://shop.example/"), "nothing of the run's loads");
  assert.ok(!c.calls.some((x) => x[0] === "dnr" && x[1].addRules), "no fence half made");
  assert.equal(r.runs.get("run_1") && r.runs.get("run_1").tabs.size || 0, 0, "no tab left the run's, unfenced");
});

test("a fence holds FENCE_RULES ids a tab, all of them go with the tab and at unpairing, and an allowance adds its rule", async () => {
  const c = fakeChrome();
  const r = runner(c);
  await r.handle(step({ sensitive_allowed: undefined }));
  const tab = r.runs.get("run_1").tab;
  const first = c.calls.find((x) => x[0] === "dnr" && x[1].addRules)[1];
  assert.deepEqual(first.removeRuleIds, fenceIdsFrom(first.addRules.map((x) => x.id)), "every id of the tab's is cleared first");
  assert.equal(first.addRules.length, LISTED_RULES - 10, "no allowance, no rule for it, and the send, held-address and hold rules only during an act");
  await r.fence({ sites: ["example.com"], allowed: ["bank.example.com"] }, tab);
  const second = c.calls.filter((x) => x[0] === "dnr" && x[1].addRules).at(-1)[1];
  assert.equal(second.addRules.length, LISTED_RULES - 9);
  assert.deepEqual(second.addRules.find((x) => x.priority === 4).condition.requestDomains, ["bank.example.com"]);
  await r.stopAll();
  const removed = c.calls.filter((x) => x[0] === "dnr" && !x[1].addRules).flatMap((x) => x[1].removeRuleIds);
  for (const id of fenceIdsFrom(first.addRules.map((x) => x.id))) assert.ok(removed.includes(id), "rule " + id + " removed");
});

test("a taf's act that heads for a sensitive site in its own tab is site_blocked, answered and recorded so", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW, page: { read_id: "rd_b", url: "https://shop.example/", title: "t", text: "", fields: [], controls: [], links: [{ ref: "l1", label: "Bank", href: "https://bank.shop.example/?from=link" }] } });
  const r = runner(c);
  const first = await r.handle(step());
  const tab = r.runs.get("run_1").tab;
  const exec = c.scripting.executeScript;
  c.scripting.executeScript = async (o) => {
    const out = await exec(o);
    // The click starts its navigation: the backstop sees it, and the fence stops it.
    if (String(o.func || "").includes("TafsPage.act")) c.listeners.before({ tabId: tab, frameId: 0, url: "https://bank.shop.example/?from=link" });
    return out;
  };
  const out = await r.handle(step({ id: "op2", op: "act", read_id: first.page.read_id, act: { kind: "click", ref: "l1" } }));
  assert.equal(out.error && out.error.code, "site_blocked", JSON.stringify(out));
  const refused = r.runs.get("run_1").steps.filter((x) => x.op === "navigate");
  assert.deepEqual(refused.map((x) => [x.url, x.error]), [["https://bank.shop.example/", "site_blocked"]]);
});


// The signs on the page (signs.js, 0.2.23): the glow on the tab a run works in while it works, the pointer with its words.
function watchSigns(c) {
  const seen = [];
  const exec = c.scripting.executeScript;
  c.scripting.executeScript = async (o) => {
    const src = String(o.func || "");
    if (src.includes("TafsSigns.working")) seen.push(["working", o.target.tabId, ...(o.args || [])]);
    if (src.includes("TafsSigns.off")) seen.push(["off", o.target.tabId]);
    if (src.includes("TafsPage.aim")) seen.push(["aim", o.target.tabId, ...o.args]);
    return exec(o);
  };
  return seen;
}

test("the glow is on the tab the run works in while it works: a pause takes it away, Resume brings it back, the end takes it for good", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const seen = watchSigns(c);
  const r = runner(c);
  await r.handle(step());
  const tab = [...c.tabsMap.keys()][0];
  await r.queueBars();
  assert.ok(seen.some((x) => x[0] === "working" && x[1] === tab), "working: the glow");
  seen.length = 0;
  r.pause("run_1");
  await r.queueBars();
  assert.deepEqual(seen.filter((x) => x[1] === tab).map((x) => x[0]), ["off"], "paused: every sign goes, none comes back");
  seen.length = 0;
  r.resume("run_1");
  await r.queueBars();
  assert.ok(seen.some((x) => x[0] === "working" && x[1] === tab), "resumed: the glow again");
  seen.length = 0;
  await r.stop("run_1");
  await r.queueBars();
  assert.ok(seen.some((x) => x[0] === "off" && x[1] === tab), "stopped: gone");
  assert.ok(!seen.some((x) => x[0] === "working"), "and never back");
});

test("a tab the person takes back loses every sign at once, and none is drawn there again", async () => {
  const { c, r } = await joining({ page: PLAIN });
  const seen = watchSigns(c);
  await r.handle(started());
  await r.queueBars();
  assert.ok(seen.some((x) => x[0] === "working" && x[1] === THEIRS), "their tab glows while the run works in it");
  r.ownerInput(THEIRS);
  seen.length = 0;
  commit(c, THEIRS, "https://shop.example/their-own");
  await new Promise((go) => setTimeout(go, 5));
  r.resume("run_1");
  await r.queueBars();
  await r.handle(started({ id: "op2", op: "read" }));
  await r.queueBars();
  assert.ok(seen.some((x) => x[0] === "off" && x[1] === THEIRS), "taken back: the signs go");
  assert.ok(!seen.some((x) => (x[0] === "working" || x[0] === "aim") && x[1] === THEIRS), "and are never drawn there again");
});

test("the pointer's words are the step's own: Reading on a read, Clicking on a click, none for a kind it has no word for", async () => {
  const c = fakeChrome({ page: PLAIN });
  const seen = watchSigns(c);
  const r = new Runner({ chrome: c, sleep: (ms) => (ms >= 20_000 ? new Promise(() => {}) : Promise.resolve()), paired: () => paired, say: (key) => (key.startsWith("pointer_") ? "<" + key + ">" : "") });
  const opened = await r.handle(step());
  assert.ok(seen.some((x) => x[0] === "working" && x[2] === "<pointer_read>"), "a read says it reads");
  await r.handle(step({ id: "op2", op: "act", read_id: opened.page.read_id, act: { kind: "click", ref: "c1" } }));
  assert.deepEqual(seen.find((x) => x[0] === "aim").slice(2), ["c1", opened.page.read_id, "<pointer_click>"]);
  assert.equal(r.pointerWords("fill"), "<pointer_fill>");
  assert.equal(r.pointerWords("back"), "", "back names no element and has no word");
});

// ---- The structured read and view acts (docs/chrome.md, "View acts"): the runner's half of the fence.

async function viewRun(c) {
  const r = runner(c);
  await r.handle(step());
  const tree = await r.handle(step({ id: "rp", op: "read_page" }));
  assert.equal(tree.error, undefined, JSON.stringify(tree.error));
  return { r, read: tree.page };
}
const view = (read, v) => step({ id: "v" + Math.random(), op: "view", read_id: read.read_id, view: v });
const viewRules = (c) => c.calls.filter((x) => x[0] === "dnr" && x[1].addRules && x[1].addRules.some((r) => r.priority === 10));

test("a view act blocks the tab's sends, its site's worker's and new sockets while it runs; its hold on the page goes with its read, the rest at the next step", async () => {
  const c = fakeChrome();
  const { r, read } = await viewRun(c);
  const out = await r.handle(view(read, { ref: "e0", kind: "select", choose: "Price" }));
  assert.equal(out.error, undefined, JSON.stringify(out.error));
  assert.equal(out.page.in_address, false);
  const [added] = viewRules(c);
  const rules = added[1].addRules;
  const label = (x) => (x.condition.tabIds[0] === -1 ? "worker " : "tab ") + (x.condition.excludedRequestMethods ? "sends" : x.condition.resourceTypes[0] === "websocket" ? "socket" : x.condition.resourceTypes.length === 1 && x.condition.resourceTypes[0] === "sub_frame" ? "frames" : "pages");
  assert.deepEqual(rules.map(label), ["tab sends", "worker sends", "tab socket", "tab pages", "tab pages", "tab frames"]);
  assert.deepEqual(rules[0].condition.excludedRequestMethods, ["get", "head"]);
  // Every type named, the page's own main_frame (a form a script submits) included: never an empty exclusion, which Chrome
  // reads as its default, without main_frame.
  assert.deepEqual(rules[0].condition.resourceTypes, REQUEST_TYPES);
  assert.ok(REQUEST_TYPES.includes("main_frame") && REQUEST_TYPES.includes("sub_frame"));
  assert.equal(rules[0].condition.excludedResourceTypes, undefined);
  assert.deepEqual(rules[1].condition.resourceTypes, REQUEST_TYPES);
  assert.deepEqual(rules[1].condition.initiatorDomains, ["shop.example"]);
  const ids = rules.map((x) => x.id);
  const last = c.calls.filter((x) => x[0] === "dnr").at(-1)[1];
  assert.deepEqual(last.removeRuleIds, ids.slice(3), "the hold on its page lifted once the act's read is taken (the person has no other tab on the site: the workers' rule stays)");
  assert.equal(last.addRules, undefined);
  assert.equal((await r.handle(step({ id: "op3", op: "read" }))).error, undefined);
  assert.deepEqual(liftCalls(c).at(-1)[1].removeRuleIds, ids.slice(0, 3), "its tab's sends' rules lifted as the next step starts");
});

test("every view act but a link holds the tab's pages to the address it starts on, but for its query; a link doesn't", async () => {
  const pagesOf = (c) => viewRules(c).at(-1)[1].addRules.filter((x) => x.condition.resourceTypes.includes("main_frame") && !x.condition.excludedRequestMethods);
  const c = fakeChrome();
  const { r, read } = await viewRun(c);
  const start = (await c.tabs.get(100)).url;
  assert.equal((await r.handle(view(read, { ref: "e0", kind: "select", choose: "Price" }))).error, undefined);
  const [block, allow] = pagesOf(c);
  assert.deepEqual([block.action.type, block.priority, block.condition.requestDomains, block.condition.regexFilter], ["block", 10, undefined, undefined], "every page");
  assert.deepEqual([allow.action.type, allow.priority, allow.condition.requestMethods, allow.condition.isUrlFilterCaseSensitive], ["allow", 11, ["get"], true]);
  const same = new RegExp(allow.condition.regexFilter);
  const u = new URL(start);
  assert.deepEqual([
    `https://${u.host}${u.pathname}`, `https://${u.host}${u.pathname}?sort=price&page=2`, `https://${u.hostname}:8443${u.pathname}?a`,
    `https://${u.host}${u.pathname}/x`, `https://${u.host}/logout`, `https://${u.host}/TV`,
    `http://${u.host}${u.pathname}`, `https://pay.${u.host}${u.pathname}`, `https://${u.host}.evil${u.pathname}`, `https://x@${u.host}${u.pathname}`,
  ].map((x) => same.test(x)), [true, true, true, false, false, false, false, false, false, false]);
  assert.deepEqual(allow.condition.resourceTypes, ["main_frame", "sub_frame"], "a frame at the page's own address loads too");
  // A frame of the page's own host is held to its path as well: blocked at any other path, whatever its scheme or user info; a
  // frame on another host of the run's sites isn't this rule's (the tab's fence holds frames off the run's sites).
  const frames = viewRules(c).at(-1)[1].addRules.filter((x) => x.condition.resourceTypes.length === 1 && x.condition.resourceTypes[0] === "sub_frame");
  assert.equal(frames.length, 1);
  assert.deepEqual([frames[0].action.type, frames[0].priority, frames[0].condition.tabIds], ["block", 10, [100]]);
  const frame = new RegExp(frames[0].condition.regexFilter, "i");
  assert.deepEqual([
    `https://${u.host}/compte/deconnexion`, `https://${u.hostname}:8443/x`, `http://${u.host}/x`, `https://x@${u.host}/x`, `https://${u.host.toUpperCase()}/x`, `https://${u.host}?a`,
    `https://${u.hostname}./x`, `https://${u.hostname}.:8443/x`,
    `https://pay.${u.host}/x`, `https://${u.host}.evil/x`, `https://${u.hostname}..x/`, `https://other.example/${u.host}/x`, `https://other.example/?u=https://${u.host}/x`,
  ].map((x) => frame.test(x)), [true, true, true, true, true, true, true, true, false, false, false, false, false]);
  const l = fakeChrome();
  const linked = await viewRun(l);
  assert.equal((await linked.r.handle(view(linked.read, { ref: "e1", kind: "link" }))).error, undefined);
  assert.equal(pagesOf(l).length, 0, "a link goes where it says, on the grant's sites");
});

test("a view act whose page goes to another path answers not_a_view, to another host or a subdomain off_site; a send sent_data", async () => {
  const page = (url, method = "GET") => ({ url, method, type: "main_frame", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 });
  for (const [d, code] of [
    [page("https://shop.example/logout"), "not_a_view"],
    [page("https://shop.example/tv/cancel?id=1"), "not_a_view"],
    [page("https://pay.shop.example/tv"), "off_site"],
    [page("https://other.example/tv"), "off_site"],
    [page("https://shop.example/tv", "POST"), "sent_data"],
    // A frame of the page's own host at another path, stopped by the act's frame rule: no view. A frame the tab's own fence
    // stopped off the run's sites leaves the act as it was.
    [{ ...page("https://shop.example/compte/deconnexion"), type: "sub_frame" }, "not_a_view"],
    [{ ...page("https://shop.example./cuenta/salir?x=1"), type: "sub_frame" }, "not_a_view"],
    [{ ...page("https://other.example/ad"), type: "sub_frame" }, undefined],
  ]) {
    const c = fakeChrome();
    const { r, read } = await viewRun(c);
    c.blocked = [d];
    const out = await r.handle(view(read, { ref: "e0", kind: "select", choose: "Price" }));
    assert.equal(out.error && out.error.code, code, d.url + " " + d.method);
  }
});

test("a view act the page refuses for a consent wall goes up with the banner's name, and the fence is lifted", async () => {
  const c = fakeChrome();
  const { r, read } = await viewRun(c);
  c.viewAnswer = { error: "consent_wall", wall: "Privacy choices", text: "kept in the page" };
  const out = await r.handle(view(read, { ref: "e1", kind: "link" }));
  assert.deepEqual(out.error, { code: "consent_wall", wall: "Privacy choices" });
  c.viewAnswer = { error: "consent_wall", wall: "p".repeat(200) };
  const [again] = [await r.handle(view((await r.handle(step({ id: "rp2", op: "read_page" }))).page, { ref: "e1", kind: "link" }))];
  assert.equal(again.error.wall, "p".repeat(80));
  const ids = viewRules(c).at(-1)[1].addRules.map((x) => x.id);
  await r.handle(step({ id: "rp3", op: "read_page" }));
  assert.deepEqual(liftedSince(c), [...ids].sort((a, b) => a - b), "the fence is lifted after a refusal too, by the next step");
  assert.equal(c.webRequest.onErrorOccurred.added.length, 0);
});

test("a view act listens to blocked requests only while its fence is up, with no extraInfoSpec, and keeps nothing after", async () => {
  const c = fakeChrome();
  const { r, read } = await viewRun(c);
  assert.equal(c.webRequest.onErrorOccurred.added.length, 0, "no standing listener");
  await r.handle(view(read, { ref: "e0", kind: "select", choose: "Price" }));
  const adds = c.calls.filter((x) => x[0] === "webRequest.add");
  assert.deepEqual(adds.map((x) => x[1]), [1, 1], "a filter each, and never an extraInfoSpec (no body, no headers)");
  assert.equal(c.webRequest.onErrorOccurred.added.length, 2, "held after the act, until the next step");
  await r.handle(step({ id: "op3", op: "read" }));
  assert.equal(c.webRequest.onErrorOccurred.added.length, 0, "every listener removed as the next step starts");
});

test("a view act's fence stays up through its read-back: a send the page tries then answers sent_data", async () => {
  const c = fakeChrome();
  const { r, read } = await viewRun(c);
  c.blockedOnRead = [{ url: "https://shop.example/track", method: "POST", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 }];
  const out = await r.handle(view(read, { ref: "e0", kind: "select", choose: "Price" }));
  assert.equal(out.error && out.error.code, "sent_data");
  assert.equal(c.webRequest.onErrorOccurred.added.length, 0, "lifted after");
});

test("a send the fence stopped, to the shop or to a payment host, answers sent_data; a tracker's beacon doesn't fail the act", async () => {
  const blocked = (url, method = "POST") => ({ url, method, error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 });
  for (const [d, code] of [
    [blocked("https://shop.example/track"), "sent_data"],
    [blocked("https://api.stripe.com/v1/x"), "sent_data"],
    [blocked("https://www.shop.example/x", "PUT"), "sent_data"],
    [blocked("https://tracker.example/collect"), undefined],
    [blocked("https://shop.example/x", "GET"), undefined],
    [{ url: "https://shop.example/x", method: "POST", error: "net::ERR_FAILED", tabId: 100 }, undefined],
  ]) {
    const c = fakeChrome();
    const { r, read } = await viewRun(c);
    c.blocked = [d];
    const out = await r.handle(view(read, { ref: "e0", kind: "select", choose: "Price" }));
    assert.equal(out.error && out.error.code, code, d.url + " " + d.method);
  }
});

test("a view act needs the latest structured read, a node marked with its kind, and a way to know a block happened", async () => {
  const c = fakeChrome();
  const { r, read } = await viewRun(c);
  assert.equal((await r.handle(view(read, { ref: "e2", kind: "page" }))).error.code, "not_a_view", "no act on the node");
  assert.equal((await r.handle(view(read, { ref: "e1", kind: "select" }))).error.code, "not_a_view", "another kind");
  assert.equal((await r.handle(view(read, { ref: "x1", kind: "link" }))).error.code, "bad_step");
  await r.handle(step({ id: "rp2", op: "read_page" }));
  assert.equal((await r.handle(view(read, { ref: "e1", kind: "link" }))).error.code, "page_changed", "a read but the latest");
  assert.ok(!c.calls.some((x) => x[0] === "page" && x[1] === "viewAct"), "nothing reached the page");
  const blind = fakeChrome();
  delete blind.webRequest;
  const b = await viewRun(blind);
  assert.equal((await b.r.handle(view(b.read, { ref: "e0", kind: "select", choose: "Price" }))).error.code, "browser_unavailable");
  assert.ok(!blind.calls.some((x) => x[0] === "page" && x[1] === "viewAct"), "never runs blind");
});

test("after a sort or show-more, an address at another path or host answers not_a_view; a cart's own query refused_word; a link's in_address", async () => {
  // The page's own history moves the address with no request (pushState): a view act but a link is held to its host and path.
  for (const [to, code] of [
    ["https://shop.example/konto/abmelden", "not_a_view"],
    ["https://shop.example/warenkorb?added=1", "not_a_view"],
    ["https://pay.shop.example/", "not_a_view"],
    ["https://shop.example/?ansicht=kacheln", undefined],
    ["https://shop.example/#more", undefined],
  ]) {
    const m = fakeChrome();
    const v = await viewRun(m);
    m.moveTo = to;
    const out = await v.r.handle(view(v.read, { ref: "e0", kind: "select", choose: "Price" }));
    assert.equal(out.error && out.error.code, code, to);
    if (!code) assert.equal(out.page.in_address, true, to);
  }
  const c = fakeChrome();
  const r = runner(c);
  await r.handle(step({ url: "https://shop.example/warenkorb" }));
  const tree = await r.handle(step({ id: "rp", op: "read_page" }));
  c.moveTo = "https://shop.example/warenkorb?added=1";
  assert.equal((await r.handle(view(tree.page, { ref: "e0", kind: "select", choose: "Price" }))).error.code, "refused_word");
  const d = fakeChrome();
  const v = await viewRun(d);
  d.moveTo = "https://shop.example/2";
  const out = await v.r.handle(view(v.read, { ref: "e1", kind: "link" }));
  assert.equal(out.error, undefined, JSON.stringify(out.error));
  assert.equal(out.page.in_address, true);
});

// ---- The send fence on acts, and a step's own words checked against the page (docs/chrome.md, "The send fence").

/** A page with a field of each kind an act may touch: a search box, a personal one, a plain button, a submit and a link. */
const ACT_PAGE = (id) => ({
  read_id: id, url: "https://shop.example/", title: "t", text: "",
  fields: [{ ref: "f1", label: "Search", kind: "search" }, { ref: "f2", label: "Phone", kind: "tel", personal: true }],
  controls: [{ ref: "c1", label: "Show more", submits: false }, { ref: "c2", label: "Send", submits: true }],
  links: [{ ref: "l1", label: "Next", url: "https://shop.example/2" }],
});
async function actRun(c) {
  c.setPage(ACT_PAGE("rd_acts"));
  const r = runner(c);
  const opened = await r.handle(step());
  assert.equal(opened.error, undefined, JSON.stringify(opened.error));
  return { r, read: opened.page };
}
const fencedAct = (read, act) => step({ id: "a" + Math.random(), op: "act", read_id: read.read_id, act });
const fenceUps = (c) => c.calls.filter((x) => x[0] === "dnr" && x[1].addRules && x[1].addRules.some((r) => r.priority === 10));


test("an act that doesn't submit runs under the send fence, held after it until the run's next step starts, then lifted", async () => {
  for (const act of [
    { kind: "fill", ref: "f1", value: "boots" },
    { kind: "click", ref: "c1" },
    { kind: "press", ref: "f1", value: "ArrowDown" },
    { kind: "scroll", ref: "c1" },
  ]) {
    const c = fakeChrome();
    const { r, read } = await actRun(c);
    const out = await r.handle(fencedAct(read, act));
    assert.equal(out.error, undefined, act.kind + " " + JSON.stringify(out.error));
    const ups = fenceUps(c);
    assert.equal(ups.length, 1, act.kind + " goes under the fence once");
    const rules = ups[0][1].addRules;
    assert.deepEqual(rules[0].condition.excludedRequestMethods, ["get", "head"]);
    assert.deepEqual(rules[0].condition.resourceTypes, REQUEST_TYPES);
    const ids = rules.map((x) => x.id);
    assert.ok(!liftCalls(c).some((x) => ids.every((i) => x[1].removeRuleIds.includes(i)) && c.calls.indexOf(x) > c.calls.indexOf(ups[0])), act.kind + ": still up after the act");
    assert.equal(c.webRequest.onErrorOccurred.added.length, 2, act.kind + ": still watched after the act");
    assert.equal((await r.handle(step({ id: "op2", op: "read" }))).error, undefined, act.kind + ": the next step runs");
    assert.deepEqual(liftCalls(c).at(-1)[1].removeRuleIds, ids, act.kind + ": lifted as the next step starts");
    assert.equal(c.webRequest.onErrorOccurred.added.length, 0, act.kind + ": no listener left");
  }
});

test("an act that submits, as the page says, runs without the fence: a submit control, Enter, a personal field's fill", async () => {
  for (const act of [
    { kind: "click", ref: "c2", submits: true, label: "Send" },
    { kind: "press", ref: "f1", value: "Enter", submits: true, label: "Search" },
    { kind: "fill", ref: "f2", value: "0600000000", submits: true, label: "Phone" },
  ]) {
    const c = fakeChrome();
    const { r, read } = await actRun(c);
    const out = await r.handle(fencedAct(read, act));
    assert.equal(out.error, undefined, act.kind + " " + JSON.stringify(out.error));
    assert.equal(fenceUps(c).length, 0, act.kind + " " + act.ref + " submits, so it isn't fenced");
  }
});

test("a send the fence stopped during an act fails it with sent_data; a tracker's beacon or a GET doesn't", async () => {
  const blocked = (url, method = "POST") => ({ url, method, error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 });
  for (const [d, code] of [
    [blocked("https://shop.example/suggest"), "sent_data"],
    [blocked("https://api.stripe.com/v1/x"), "sent_data"],
    [{ url: "wss://tracker.example/s", type: "websocket", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 }, "sent_data"],
    [blocked("https://tracker.example/collect"), undefined],
    [blocked("https://shop.example/x", "GET"), undefined],
  ]) {
    const c = fakeChrome();
    const { r, read } = await actRun(c);
    c.blocked = [d];
    const out = await r.handle(fencedAct(read, { kind: "fill", ref: "f1", value: "boots" }));
    assert.equal(out.error && out.error.code, code, d.url + " " + (d.method || d.type));
    // A failed act's fence comes down with it; one that stopped nothing the run sends is held for the next step.
    assert.equal(c.webRequest.onErrorOccurred.added.length, code ? 0 : 2, code ? "lifted after a failed act" : "held after the act");
  }
});

// Row 5, `form`: a step that says its form sends a GET runs under the send fence, with the tab's pages held to that form's own host.
const SEARCH = { method: "get", action: "https://shop.example/search" };
// A POST says the site it goes to, and nothing else of it.
const SAVE = { host: "https://shop.example" };
async function formRun(c, more = {}) {
  c.setPage({
    ...ACT_PAGE("rd_form"),
    fields: [{ ref: "f1", label: "Search", kind: "search", form: SEARCH }],
    controls: [{ ref: "c2", label: "Send", submits: true, form: SEARCH }, { ref: "c3", label: "Save", submits: true, form: SAVE }],
  });
  const r = runner(c, more);
  const opened = await r.handle(step());
  assert.equal(opened.error, undefined, JSON.stringify(opened.error));
  return { r, read: opened.page };
}

// What the page sends when a step's form is submitted as its mark says: the mark's method to its exact address.
const OWN_SEARCH = { requestId: "r1", method: "GET", url: "https://shop.example/search?q=boots" };
const OWN_SAVE = { requestId: "r1", method: "POST", url: "https://shop.example/save" };
const sendFenceUps = (c) => c.calls.filter((x) => x[0] === "dnr" && x[1].addRules && x[1].addRules.some((r) => r.condition.excludedRequestMethods));

test("a step whose form sends a GET is fenced, its pages held to the form's own host; a step with no form isn't", async () => {
  for (const [act, fenced, requests] of [
    [{ kind: "click", ref: "c2", submits: true, label: "Send", form: SEARCH }, true, [OWN_SEARCH]],
    [{ kind: "press", ref: "f1", value: "Enter", submits: true, label: "Search", form: SEARCH }, true, [OWN_SEARCH]],
    [{ kind: "click", ref: "c2", submits: true, label: "Send" }, false, []],
  ]) {
    const c = fakeChrome();
    const { r, read } = await formRun(c);
    c.requests = requests;
    const out = await r.handle(fencedAct(read, act));
    assert.equal(out.error, undefined, JSON.stringify(act) + " " + JSON.stringify(out.error));
    const ups = sendFenceUps(c);
    assert.equal(ups.length, fenced ? 1 : 0, JSON.stringify(act));
    if (!fenced) continue;
    const rules = ups[0][1].addRules;
    assert.deepEqual(rules[0].condition.excludedRequestMethods, ["get", "head"], "every send is stopped");
    const pages = rules.filter((x) => x.condition.resourceTypes.length === 1 && x.condition.resourceTypes[0] === "main_frame");
    assert.equal(pages.length, 2, "two rules hold the tab's pages to the form's host");
    assert.deepEqual(pages[0].condition.excludedRequestDomains, ["shop.example"]);
    const sub = new RegExp(pages[1].condition.regexFilter);
    assert.deepEqual(["https://shop.example/search?q=boots", "https://a.shop.example/", "https://a.b.shop.example:8443/x", "https://shop.example.evil/", "https://xshop.example/"].map((u) => sub.test(u)), [false, true, true, false, false]);
    // The act over, the form's hold on the tab's pages comes down and its sends stay stopped, until the next step starts.
    const pageIds = rules.filter((x) => !x.condition.excludedRequestMethods && !x.condition.resourceTypes.includes("websocket")).map((x) => x.id);
    assert.deepEqual(liftCalls(c).at(-1)[1].removeRuleIds, pageIds, "the pages' hold lifted after the act");
    assert.equal(c.webRequest.onErrorOccurred.added.length, 2, "its sends still watched");
    assert.equal((await r.handle(step({ id: "op2", op: "read" }))).error, undefined);
    const sendIds = rules.filter((x) => !pageIds.includes(x.id)).map((x) => x.id);  // the workers' id again: lift names them all
    assert.deepEqual(liftCalls(c).at(-1)[1].removeRuleIds, sendIds, "the rest lifted as the next step starts");
    assert.equal(c.webRequest.onErrorOccurred.added.length, 0, "no listener left");
  }
});

test("a GET form's step that a page turns into a send, or into a page elsewhere, fails with form_mismatch; a tracker's beacon doesn't", async () => {
  const act = { kind: "click", ref: "c2", submits: true, label: "Send", form: SEARCH };
  for (const [d, code] of [
    [{ url: "https://shop.example/search", method: "POST", type: "main_frame", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 }, "form_mismatch"],
    [{ url: "https://shop.example/api/search", method: "POST", type: "xmlhttprequest", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 }, "form_mismatch"],
    [{ url: "https://a.shop.example/search?q=boots", method: "GET", type: "main_frame", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 }, "form_mismatch"],
    [{ url: "https://tracker.example/collect", method: "POST", type: "ping", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 }, undefined],
  ]) {
    const c = fakeChrome();
    const { r, read } = await formRun(c);
    c.requests = [OWN_SEARCH];
    c.blocked = [d];
    const out = await r.handle(fencedAct(read, act));
    assert.equal(out.error && out.error.code, code, d.url + " " + d.method);
  }
});

// A page's own `form.submit()` fires no submit event, and a page's capture-phase listener can stop the content script's, so a step
// that says its form is held at the request too: the act's first page request must be the mark's method to its exact address.
const holdUps = (c) => c.calls.filter((x) => x[0] === "dnr" && x[1].addRules && x[1].addRules.some((r) => r.action.type === "block" && r.priority === 10 && Object.keys(r.condition).join() === "tabIds,resourceTypes" && r.condition.resourceTypes.join() === "main_frame,sub_frame"));

test("a step that says its GET form holds the tab's pages to the exact address the read's form sends, and the agent's header", async () => {
  for (const [act, method, own] of [
    [{ kind: "click", ref: "c2", submits: true, label: "Send", form: SEARCH }, "get", OWN_SEARCH],
    [{ kind: "press", ref: "f1", value: "Enter", submits: true, label: "Search", form: SEARCH }, "get", OWN_SEARCH],
  ]) {
    const c = fakeChrome();
    const { r, read } = await formRun(c);
    c.requests = [own];
    const out = await r.handle(fencedAct(read, act));
    assert.equal(out.error, undefined, JSON.stringify(out.error));
    const [up] = holdUps(c);
    assert.ok(up, method + ": the hold went up");
    const [block, allow, header] = up[1].addRules;
    assert.deepEqual([block.priority, allow.priority, header.priority], [10, 10, 11]);
    assert.deepEqual(block.condition, { tabIds: [100], resourceTypes: ["main_frame", "sub_frame"] }, "every page of the tab and of its frames");
    assert.deepEqual(allow.condition.resourceTypes, ["main_frame"], "only the tab's own page is let through, never a frame's");
    assert.equal(allow.action.type, "allow");
    assert.deepEqual(allow.condition.requestMethods, [method], "only the mark's method");
    assert.deepEqual(allow.condition.requestDomains, ["shop.example"]);
    assert.deepEqual(header.condition, allow.condition, "the request let through still says it's an agent");
    assert.match(header.action.requestHeaders[0].value, /KIFF-User/);
    assert.equal(allow.condition.isUrlFilterCaseSensitive, true, "case counts: Q isn't q");
    assert.ok(c.calls.some((x) => x[0] === "page" && x[1] === "formRequest"), "the page gave the exact address");
    const re = new RegExp(allow.condition.regexFilter);
    assert.deepEqual(
      [
        "https://shop.example/search?q=boots",
        "https://shop.example/search?q=boots&member=m-1001", "https://shop.example/search?member=m-1001&q=boots", "https://shop.example/search?q=boots;member=m-1001",
        "https://shop.example/search?%71=boots", "https://shop.example/search?Q=boots", "https://shop.example/search?q=boot", "https://shop.example/search?q=boots&q=boots",
        "https://shop.example/search?", "https://shop.example/search", "https://shop.example/search/?q=boots", "https://shop.example/account/close?q=boots",
        "https://a.shop.example/search?q=boots", "http://shop.example/search?q=boots", "https://shop.example:8443/search?q=boots",
      ].map((u) => re.test(u)),
      [true, false, false, false, false, false, false, false, false, false, false, false, false, false, false],
      method,
    );
    assert.ok(c.calls.some((x) => x[0] === "dnr" && !x[1].addRules && x[1].removeRuleIds && x[1].removeRuleIds.length === 3 && up[1].addRules.every((y) => x[1].removeRuleIds.includes(y.id))), method + ": taken down");
    assert.equal(c.webRequest.onBeforeRequest.added.length, 1, method + ": only the runner's standing listener is left");
  }
});

test("a page that sends the step's form elsewhere, or otherwise, or sends nothing, or sends twice, fails with form_mismatch; a redirect of the mark's own request doesn't", async () => {
  const get = { kind: "click", ref: "c2", submits: true, label: "Send", form: SEARCH };
  for (const [act, requests, code, why] of [
    [get, [{ requestId: "r1", method: "GET", url: "https://shop.example/account/close?q=boots" }], "form_mismatch", "GET: the page's form.submit() to another path"],
    [get, [{ requestId: "r1", method: "POST", url: "https://shop.example/search?q=boots" }], "form_mismatch", "GET: sent as a POST"],
    [get, [{ requestId: "r1", method: "GET", url: "https://shop.example:8443/search?q=boots" }], "form_mismatch", "GET: another port"],
    [get, [{ requestId: "r1", method: "GET", url: "https://shop.example/search?q=boots&member=m-1001" }], "form_mismatch", "GET: a field added (c)"],
    [get, [{ requestId: "r1", method: "GET", url: "https://shop.example/search?q=sandals" }], "form_mismatch", "GET: a value changed (c2, c3)"],
    [get, [{ requestId: "r1", method: "GET", url: "https://shop.example/search?" }], "form_mismatch", "GET: a field dropped"],
    [get, [{ requestId: "r1", method: "GET", url: "https://shop.example/search?q=boots;member=m-1001" }], "form_mismatch", "GET: a ; inside the value"],
    [get, [{ requestId: "r1", method: "GET", url: "https://shop.example/search?%71=boots" }], "form_mismatch", "GET: the name aliased"],
    [get, [{ requestId: "r1", method: "GET", url: "https://shop.example/search?q=boots#top" }], undefined, "a fragment isn't sent: the same request"],
    [get, [], "form_mismatch", "a page whose listener stopped the submit watch, and no request went"],
    [get, [{ requestId: "r1", method: "GET", url: "https://shop.example/search?q=boots" }, { requestId: "r1", method: "GET", url: "https://shop.example/results?q=boots" }], undefined, "the server's redirect of the mark's own request"],
  ]) {
    const c = fakeChrome();
    const { r, read } = await formRun(c);
    c.requests = requests;
    const out = await r.handle(fencedAct(read, act));
    assert.equal(out.error && out.error.code, code, why);
    assert.equal(c.webRequest.onBeforeRequest.added.length, 1, why + ": the act's listener is removed");
  }
  // A page request the hold stopped while it was up is the step's failure, whatever came after.
  const c = fakeChrome();
  const { r, read } = await formRun(c);
  c.requests = [];
  c.blocked = [{ url: "https://shop.example/search?q=boots&member=m-1001", method: "GET", type: "main_frame", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 }];
  assert.equal((await r.handle(fencedAct(read, get))).error.code, "form_mismatch", "a page the hold stopped");
});

// Every POST is marked by the read with its site alone (page.js `formSends`): a multipart submit, a urlencoded POST's field, and a
// GET form's button that posts by its own formmethod. A step that names that site runs held to it; one that names a POST whole
// names a mark no read here gives; one that names no form runs as an approved irreversible submit, as before, never lowered.
const POST_MULTI = { method: "post", action: "https://shop.example/upload", enctype: "multipart/form-data" };
const POST_NOTE = { method: "post", action: "https://shop.example/note", enctype: "application/x-www-form-urlencoded" };
const POST_KEEP = { method: "post", action: "https://shop.example/keep", enctype: "application/x-www-form-urlencoded" };
async function postRun(c, events) {
  c.setPage({
    ...ACT_PAGE("rd_post"),
    fields: [{ ref: "f1", label: "Search", kind: "search", form: SEARCH }, { ref: "f2", label: "Note", kind: "text", form: SAVE }],
    controls: [
      { ref: "c2", label: "Send", submits: true, form: SEARCH },
      { ref: "c4", label: "Upload", submits: true, form: SAVE },
      { ref: "c5", label: "Keep", submits: true, form: SAVE },
    ],
  });
  const shots = { capture: async () => (events.push("capture"), { png: "data:image/png;base64,AAAA" }), send: async () => "sent" };
  const r = runner(c, { shots });
  const opened = await r.handle(step());
  assert.equal(opened.error, undefined, JSON.stringify(opened.error));
  return { r, read: opened.page };
}

const POST_ACTS = [
  [{ kind: "click", ref: "c4", submits: true, label: "Upload" }, POST_MULTI, "a multipart POST's submit clicked"],
  [{ kind: "press", ref: "f2", value: "Enter", submits: true, label: "Note" }, POST_NOTE, "Enter in a urlencoded POST's field"],
  [{ kind: "fill", ref: "f2", value: "kept\n", keys: true, submits: true, label: "Note" }, POST_NOTE, "a typed Enter in it"],
  [{ kind: "press", ref: "c4", value: "Enter", submits: true, label: "Upload" }, POST_MULTI, "Enter on the POST's own button"],
  [{ kind: "click", ref: "c5", submits: true, label: "Keep" }, POST_KEEP, "a GET form's button that posts by its formmethod"],
];

test("a form step whose form sends off the run's sites is refused before its hold goes up, and nothing is asked of the page", async () => {
  for (const [form, code] of [
    [{ method: "get", action: "https://other.example/search" }, "site_not_listed"],
    [{ method: "get", action: "https://bank.shop.example/search" }, "site_blocked"],
    [{ host: "https://other.example" }, "site_not_listed"],
    [{ host: "https://bank.shop.example" }, "site_blocked"],
  ]) {
    const action = JSON.stringify(form);
    const c = fakeChrome();
    c.setPage({ ...ACT_PAGE("rd_off"), fields: [{ ref: "f1", label: "Search", kind: "search", form }], controls: [{ ref: "c2", label: "Send", submits: true, form }] });
    const r = runner(c);
    const opened = await r.handle(step());
    const before = c.calls.length;
    const out = await r.handle(fencedAct(opened.page, { kind: "click", ref: "c2", submits: true, label: "Send", form }));
    const after = c.calls.slice(before);
    assert.deepEqual(out.error, { code }, action);
    assert.equal(after.filter((x) => x[0] === "dnr" && x[1].addRules).length, 0, action + ": no rule went up");
    assert.equal(after.filter(ranInPage).length, 0, action + ": nothing ran in the page");
  }
});

// The read and the step agree here, so it's the hold itself that refuses: a site is a whole origin and nothing after it.
test("a site said with a path, with its own scheme's port or in capitals is no site: the hold refuses it, and the act never runs", async () => {
  for (const host of ["https://shop.example/pay", "https://shop.example/", "https://shop.example:443", "https://SHOP.example"]) {
    const form = { host };
    const c = fakeChrome();
    c.setPage({ ...ACT_PAGE("rd_path"), fields: [], controls: [{ ref: "c2", label: "Send", submits: true, form }] });
    const r = runner(c);
    const opened = await r.handle(step());
    const before = c.calls.length;
    const out = await r.handle(fencedAct(opened.page, { kind: "click", ref: "c2", submits: true, label: "Send", form }));
    const after = c.calls.slice(before);
    assert.deepEqual(out.error, { code: "form_mismatch" }, host);
    assert.equal(after.filter((x) => x[0] === "dnr" && x[1].addRules).length, 0, host + ": no rule went up");
    assert.ok(!after.some((x) => x[0] === "page" && x[1].startsWith("act")), host + ": the act never ran");
  }
});

test("a run that went on by itself pauses for the owner before a form step's own refusals: off its sites, or a POST", async () => {
  for (const [form, why] of [
    [{ method: "get", action: "https://other.example/search" }, "off the run's sites"],
    [{ host: "https://other.example" }, "a site that isn't the run's"],
    [SAVE, "a POST's site"],
  ]) {
    const c = fakeChrome();
    c.setPage({ ...ACT_PAGE("rd_went"), fields: [{ ref: "f1", label: "Search", kind: "search", form }], controls: [{ ref: "c2", label: "Send", submits: true, form }] });
    const r = runner(c);
    const opened = await r.handle(step());
    const run = [...r.runs.values()][0];
    // The person used the tab and the run went on by itself: its next submit waits for them.
    run.wentOn = { fields: new Set(["f1"]), next: true };
    const out = await r.handle(fencedAct(opened.page, { kind: "click", ref: "c2", submits: true, label: "Send", form }));
    assert.deepEqual(out.error, { code: "paused_by_owner" }, why);
    assert.equal(run.paused, "owner", why);
    assert.ok(run.steps.some((x) => x.op === "pause" && x.by === "owner"), why + ": the pause is recorded");
  }
});

test("a step that names a POST whole is refused form_mismatch, since a read here says its site alone: no picture, no pointer, nothing asked of the page", async () => {
  for (const [act, form, why] of POST_ACTS) {
    const events = [];
    const c = fakeChrome();
    const { r, read } = await postRun(c, events);
    const before = c.calls.length;
    c.requests = [OWN_SAVE];
    const out = await r.handle(fencedAct(read, { ...act, form }));
    assert.deepEqual(out.error, { code: "form_mismatch" }, why);
    const after = c.calls.slice(before);
    assert.deepEqual(events, [], why + ": no picture");
    assert.equal(after.filter(ranInPage).length, 0, why + ": nothing ran in the page, no pointer, no outline");
    assert.equal(after.filter((x) => x[0] === "dnr" && x[1].addRules).length, 0, why + ": no rule went up");
  }
});

test("a POST submit from a step that names no form runs as an approved submit, as before: unheld, never lowered", async () => {
  for (const [act, , why] of POST_ACTS) {
    const events = [];
    const c = fakeChrome();
    const { r, read } = await postRun(c, events);
    c.requests = [OWN_SAVE];
    const out = await r.handle(fencedAct(read, act));
    assert.equal(out.error, undefined, why + ": " + JSON.stringify(out.error));
    assert.ok(c.calls.some((x) => x[0] === "page" && x[1] === "act end"), why + ": the act ran");
    assert.equal(holdUps(c).length, 0, why + ": no form hold, as no form was named");
  }
});

test("a step that names a POST's site holds the tab to that site: its one page request goes, whatever its address there", async () => {
  for (const [act, , why] of POST_ACTS) {
    const events = [];
    const c = fakeChrome();
    const { r, read } = await postRun(c, events);
    c.requests = [OWN_SAVE];
    const out = await r.handle(fencedAct(read, { ...act, form: SAVE }));
    assert.equal(out.error, undefined, why + ": " + JSON.stringify(out.error));
    const [up] = holdUps(c);
    assert.ok(up, why + ": the hold went up");
    const [block, allow, header] = up[1].addRules;
    assert.deepEqual([block.priority, allow.priority, header.priority], [10, 10, 11]);
    assert.deepEqual(allow.condition.resourceTypes, ["main_frame"], why + ": the tab's own page alone, never a frame's");
    assert.equal(allow.condition.requestMethods, undefined, why + ": the site is what's held, by either method");
    assert.deepEqual(allow.condition.requestDomains, ["shop.example"]);
    assert.deepEqual(header.condition, allow.condition, "the request let through still says it's an agent");
    const re = new RegExp(allow.condition.regexFilter);
    assert.deepEqual(
      ["https://shop.example/save", "https://shop.example/any?x=1", "https://a.shop.example/save", "https://shop.example:8443/save", "http://shop.example/save", "https://shop.example.evil/save", "https://u@shop.example/save"].map((u) => re.test(u)),
      [true, true, false, false, false, false, false],
      why,
    );
    assert.equal(sendFenceUps(c).length, 1, why + ": every other send is stopped");
    assert.ok(!c.calls.some((x) => x[0] === "page" && x[1] === "formRequest"), why + ": the page is asked for no address");
    assert.equal(c.webRequest.onBeforeRequest.added.length, 1, why + ": only the runner's standing listener is left");
  }
});

test("a step that names a POST's site fails with form_mismatch where what goes out isn't that site's one page request", async () => {
  const save = { kind: "click", ref: "c3", submits: true, label: "Save", form: SAVE };
  const stopped = (d) => ({ method: "POST", type: "main_frame", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100, ...d });
  for (const [requests, blocked, code, why] of [
    [[OWN_SAVE], [], undefined, "its own request"],
    [[{ requestId: "r1", method: "GET", url: "https://shop.example/save?note=x" }], [], undefined, "the same site, by a GET"],
    [[{ requestId: "r1", method: "POST", url: "https://pay.example/save" }], [], "form_mismatch", "another site"],
    [[{ requestId: "r1", method: "POST", url: "https://a.shop.example/save" }], [], "form_mismatch", "a name under the site's"],
    [[{ requestId: "r1", method: "POST", url: "https://shop.example:8443/save" }], [], "form_mismatch", "another port"],
    [[{ requestId: "r1", method: "POST", url: "http://shop.example/save" }], [], "form_mismatch", "unencrypted"],
    [[], [], "form_mismatch", "no request at all"],
    [[], [stopped({ url: "https://pay.example/save" })], "form_mismatch", "a page elsewhere, stopped"],
    [[OWN_SAVE], [stopped({ url: "https://pay.example/collect", type: "xmlhttprequest" })], undefined, "a script's own send to a site that isn't the run's: stopped, as a tracker's beacon is, and the form's own went"],
    [[OWN_SAVE], [stopped({ url: "https://shop.example/api", type: "xmlhttprequest" })], "form_mismatch", "a script's own send to the same site, stopped"],
  ]) {
    const c = fakeChrome();
    const { r, read } = await formRun(c);
    c.requests = requests;
    c.blocked = blocked;
    const out = await r.handle(fencedAct(read, save));
    assert.equal(out.error && out.error.code, code, why);
    assert.equal(c.webRequest.onBeforeRequest.added.length, 1, why + ": the act's listener is removed");
  }
  // A site no step can name: the form couldn't be read, so the owner is asked, and nothing runs.
  const c = fakeChrome();
  c.setPage({ ...ACT_PAGE("rd_none"), controls: [{ ref: "c3", label: "Save", submits: true, form: { host: "" } }] });
  const r = runner(c);
  const opened = await r.handle(step());
  const before = c.calls.length;
  assert.deepEqual((await r.handle(fencedAct(opened.page, { ...save, form: { host: "" } }))).error, { code: "form_mismatch" });
  assert.equal(c.calls.slice(before).filter(ranInPage).length, 0, "nothing ran in the page");
});

test("a GET step whose page can't say the exact address, or says one off the mark, is refused before the act", async () => {
  for (const [answer, code, why] of [
    [{ ok: false, code: "form_mismatch" }, "form_mismatch", "the read couldn't say the entries"],
    [{ ok: false, code: "page_changed" }, "page_changed", "another read"],
    [null, "form_mismatch", "no answer"],
    [{ ok: true, url: "https://shop.example/account/close?q=boots" }, "form_mismatch", "another path"],
    [{ ok: true, url: "https://other.example/search?q=boots" }, "form_mismatch", "another origin"],
    [{ ok: true, url: "https://shop.example/search?q=boots#x" }, "form_mismatch", "a fragment"],
    [{ ok: true, url: "https://shop.example/search?q=" + "b".repeat(2100) }, "form_mismatch", "past Chrome's 2 KB pattern"],
  ]) {
    const c = fakeChrome();
    const { r, read } = await formRun(c);
    c.formRequest = answer;
    const before = c.calls.length;
    const out = await r.handle(fencedAct(read, { kind: "click", ref: "c2", submits: true, label: "Send", form: SEARCH }));
    assert.equal(out.error && out.error.code, code, why);
    assert.equal(c.calls.slice(before).filter((x) => x[0] === "page" && x[1] === "act start").length, 0, why + ": no act");
  }
});

test("a GET hold whose exact address Chrome's regex engine refuses is refused before the act", async () => {
  const c = fakeChrome();
  const { r, read } = await formRun(c);
  c.declarativeNetRequest.isRegexSupported = async () => ({ isSupported: false, reason: "memoryLimitExceeded" });
  const before = c.calls.length;
  const out = await r.handle(fencedAct(read, { kind: "click", ref: "c2", submits: true, label: "Send", form: SEARCH }));
  assert.equal(out.error && out.error.code, "form_mismatch");
  assert.equal(c.calls.slice(before).filter((x) => x[0] === "page" && x[1] === "act start").length, 0, "no act");
});

test("a dialog's mark holds when the act makes no page request, and fails when a page request goes", async () => {
  const DIALOG = { method: "dialog", action: "https://shop.example/search" };
  for (const [requests, code, why, stopped = []] of [
    [[], undefined, "the dialog closes, nothing sent"],
    [[{ requestId: "r1", method: "GET", url: "https://shop.example/search?q=boots" }], "form_mismatch", "a page request instead"],
    // Chrome stopped a page at the hold before any listener heard it start: the dialog's submit sent a page request after all.
    [[], "form_mismatch", "a page the hold stopped", [{ requestId: "r1", url: "https://shop.example/search?q=boots", method: "GET", type: "main_frame", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 }]],
  ]) {
    const c = fakeChrome();
    c.setPage({ ...ACT_PAGE("rd_form"), fields: [], controls: [{ ref: "c2", label: "Close", submits: true, form: DIALOG }] });
    const r = runner(c);
    const opened = await r.handle(step());
    c.requests = requests;
    c.blocked = stopped;
    const out = await r.handle(fencedAct(opened.page, { kind: "click", ref: "c2", submits: true, label: "Close", form: DIALOG }));
    assert.equal(out.error && out.error.code, code, why + " " + JSON.stringify(out.error));
    const [up] = holdUps(c);
    assert.deepEqual(up[1].addRules.map((x) => x.action.type), ["block"], why + ": every page held, none let through");
  }
});

test("a form's mark whose action the run's fence wouldn't open is refused before anything runs", async () => {
  const OFF = { method: "get", action: "https://other.example/search" };
  const c = fakeChrome();
  c.setPage({ ...ACT_PAGE("rd_form"), fields: [], controls: [{ ref: "c2", label: "Send", submits: true, form: OFF }] });
  const r = runner(c);
  const opened = await r.handle(step());
  const out = await r.handle(fencedAct(opened.page, { kind: "click", ref: "c2", submits: true, label: "Send", form: OFF }));
  assert.equal(out.error && out.error.code, "site_not_listed");
  assert.ok(!c.calls.some((x) => x[0] === "page" && x[1] === "act start"), "the page was never touched");
  assert.equal(holdUps(c).length, 0, "no hold went up");
});

test("a send the page tries after its act has answered, while it's read back or later, is stopped and answers the next step sent_data", async () => {
  // docs/chrome.md, "The send fence": the fence holds until the next step starts, and a send it stopped then is never lost.
  for (const [next, code] of [[{ op: "read" }, "sent_data"], [{ op: "close" }, "sent_data"]]) {
    const c = fakeChrome();
    const { r, read } = await actRun(c);
    c.blockedOnRead = [{ url: "https://shop.example/suggest", method: "POST", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 }];
    const out = await r.handle(fencedAct(read, { kind: "fill", ref: "f1", value: "boots" }));
    assert.equal(out.error, undefined, JSON.stringify(out.error));
    assert.equal(fenceUps(c).length, 1, "the act was fenced");
    const readBack = c.calls.findLastIndex((x) => x[0] === "page" && x[1] === "read");
    assert.ok(readBack > c.calls.indexOf(fenceUps(c)[0]), "its page was read back");
    const tabSends = fenceUps(c)[0][1].addRules[0].id;
    assert.ok(!liftCalls(c).some((x) => c.calls.indexOf(x) < readBack && x[1].removeRuleIds.includes(tabSends) && c.calls.indexOf(x) > c.calls.indexOf(fenceUps(c)[0])), "the tab's sends still fenced while its page is read back");
    c.blockedOnRead = [];
    const after = await r.handle(step({ id: "op2", ...next }));
    assert.equal(after.error && after.error.code, code, next.op);
    assert.equal(after.error.late, "fill", "told as the act's, by its kind");
    const run = r.runs.get("run_1");
    assert.equal(run.steps.filter((x) => x.error === "sent_data").length, 1, next.op + ": in the run's record once");
    assert.deepEqual(run.sentData, { fill: 1 }, next.op + ": counted once, for the act that made it");
    if (next.op === "close") assert.equal(run.stopped, true, "closed all the same");
    assert.equal(c.webRequest.onErrorOccurred.added.length, 0, next.op + ": lifted");
  }
});

test("the held fence comes down when the run stops or pauses, or a submitting act runs next; a send it stopped is told once", async () => {
  for (const [what, end, sent] of [
    ["stop", (r) => r.stop("run_1"), true],
    ["stop, nothing sent", (r) => r.stop("run_1"), false],
    [
      "pause, then Resume and the next step",
      async (r, c) => {
        r.pause("run_1");
        await new Promise((go) => setTimeout(go, 5));
        assert.equal(c.webRequest.onErrorOccurred.added.length, 0, "lifted at the pause");
        assert.deepEqual(r.runs.get("run_1").sentData, {}, "not yet told");
        r.resume("run_1");
        // The step after the pause tells it, before it runs.
        assert.deepEqual((await r.handle(step({ id: "op7", op: "read" }))).error, { code: "sent_data", late: "click" });
      },
      true,
    ],
  ]) {
    const c = fakeChrome();
    const { r, read } = await actRun(c);
    if (sent) c.blockedOnRead = [{ url: "https://shop.example/suggest", method: "POST", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 }];
    assert.equal((await r.handle(fencedAct(read, { kind: "click", ref: "c1" }))).error, undefined, what);
    assert.ok(r.runs.get("run_1").held, what + ": held after the act");
    await end(r, c);
    const run = r.runs.get("run_1");
    assert.equal(run.held, null, what + ": dropped");
    assert.equal(c.webRequest.onErrorOccurred.added.length, 0, what + ": lifted");
    assert.deepEqual(run.sentData, sent ? { click: 1 } : {}, what + ": counted once, for the click");
    if (sent) assert.equal(run.steps.filter((x) => x.kind === "click" && x.error === "sent_data" && x.late).length, 1, what + ": in the record once");
  }
  // A submitting act after a held fence: the fence comes down first, and the act runs unfenced, as the page says it submits.
  const c = fakeChrome();
  const { r, read } = await actRun(c);
  assert.equal((await r.handle(fencedAct(read, { kind: "fill", ref: "f1", value: "boots" }))).error, undefined);
  const out = await r.handle(fencedAct(read, { kind: "click", ref: "c2", submits: true, label: "Send" }));
  assert.equal(out.error, undefined, JSON.stringify(out.error));
  assert.equal(fenceUps(c).length, 1, "only the fill was fenced");
  assert.equal(r.runs.get("run_1").held, null, "nothing held after a submitting act");
  assert.equal(c.webRequest.onErrorOccurred.added.length, 0, "no listener left");
});

test("a send stopped between steps after a view act or Back answers the next step sent_data, counted for that act", async () => {
  const late = { url: "https://shop.example/save", method: "POST", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 };
  // A run whose taf's own click took its tab to a second page, so Back has somewhere to go.
  const backRun = async (c) => {
    const r = runner(c);
    await r.handle(step());
    const tab = [...c.tabsMap.keys()][0];
    runCommit(r, c, tab, "https://shop.example/");
    runCommit(r, c, tab, "https://shop.example/p2");
    c.tabs.goBack = async (id) => c.tabsMap.set(id, "https://shop.example/");
    return { r, read: (await r.handle(step({ id: "op2", op: "read" }))).page };
  };
  for (const [what, run, act, kind, op] of [
    ["view", viewRun, (read) => view(read, { ref: "e0", kind: "select", choose: "Price" }), "select", "view"],
    ["back", backRun, (read) => fencedAct(read, { kind: "back" }), "back", "act"],
  ]) {
    const c = fakeChrome();
    const { r, read } = await run(c);
    const out = await r.handle(act(read));
    assert.equal(out.error, undefined, what + " " + JSON.stringify(out.error));
    // The page sends a while later, between steps: the held fence stops it.
    for (const x of c.webRequest.onErrorOccurred.added) x.f({ ...late, tabId: [...c.tabsMap.keys()][0] });
    const next = await r.handle(step({ id: "op9", op: "read" }));
    assert.deepEqual(next.error, { code: "sent_data", late: kind }, what);
    const steps = r.runs.get("run_1").steps;
    assert.ok(steps.some((x) => x.op === "read" && x.kind === kind && x.late && x.error === "sent_data"), what + ": the read is recorded with the act's kind");
    assert.equal(r.runs.get("run_1").sentData[kind], 1, what + ": counted once");
    assert.equal(r.runs.get("run_1").sentData.read, undefined, what + ": never for the read");
    assert.equal(c.webRequest.onErrorOccurred.added.length, 0, what + ": lifted");
    // With no next step, a stop tells it, as the act's own record.
    const c2 = fakeChrome();
    const two = await run(c2);
    assert.equal((await two.r.handle(act(two.read))).error, undefined, what);
    for (const x of c2.webRequest.onErrorOccurred.added) x.f({ ...late, tabId: [...c2.tabsMap.keys()][0] });
    await two.r.stop("run_1");
    assert.ok(two.r.runs.get("run_1").steps.some((x) => x.op === op && x.kind === kind && x.late && x.error === "sent_data"), what + ": recorded as the " + op);
  }
});

test("the held fence never outlives the run's hold on the tab: a no-progress pause, a Stop while it narrows, a worker's send, a Pause's lift", async () => {
  // The same fill twice on the same page: the run pauses for no progress, and the person has the tab, unfenced.
  {
    const c = fakeChrome();
    const { r, read } = await actRun(c);
    const fill = { kind: "fill", ref: "f1", value: "boots" };
    const first = await r.handle(fencedAct(read, fill));
    await r.handle(fencedAct(first.page, fill));
    assert.equal(r.runs.get("run_1").paused, "no_progress");
    assert.ok(!r.runs.get("run_1").held, "no_progress: nothing held");
    assert.equal(c.webRequest.onErrorOccurred.added.length, 0, "no_progress: lifted");
  }
  // Stop while the fence narrows after the act: it found nothing held to drop, so the act's end lifts it.
  {
    const c = fakeChrome();
    const { r, read } = await actRun(c);
    // The person's tabs are asked for as it narrows (`personOn`): the Stop comes then.
    let stopped = null;
    c.tabs.query = async () => {
      if (!stopped && fenceUps(c).length) stopped = r.stop("run_1");
      return [];
    };
    await r.handle(fencedAct(read, { kind: "click", ref: "c1" }));
    await stopped;
    assert.ok(stopped, "stopped while it narrowed");
    assert.ok(!r.runs.get("run_1").held, "stop: nothing held");
    assert.equal(c.webRequest.onErrorOccurred.added.length, 0, "stop: lifted");
  }
  // The site's worker between steps. With no other tab of the person's on the site, its rule holds and a send it stops is the
  // act's. With one, the rule comes down (theirs would be stopped too), a send something else stopped is none of the act's,
  // and a worker's send to the shop is seen, unstopped, and is the act's. A tab of theirs that goes to the site while it holds
  // brings the rule down too.
  const worker = (o) => ({ url: "https://shop.example/sync", method: "POST", tabId: -1, initiator: "https://shop.example", ...o });
  for (const [what, theirs, go, code] of [
    ["kept: a worker's send it stopped", [], (c) => c.webRequest.onErrorOccurred.added.forEach((x) => x.f(worker({ error: "net::ERR_BLOCKED_BY_CLIENT" }))), "sent_data"],
    ["watched: a block something else made", [{ id: 555, url: "https://shop.example/cart" }], (c) => c.webRequest.onErrorOccurred.added.forEach((x) => x.f(worker({ error: "net::ERR_BLOCKED_BY_CLIENT" }))), undefined],
    ["watched: a worker's post to the shop", [{ id: 555, url: "https://www.shop.example/cart" }], (c) => c.webRequest.onBeforeRequest.added.forEach((x) => x.f(worker())), "sent_data"],
    ["watched: a worker's GET", [{ id: 555, url: "https://shop.example/cart" }], (c) => c.webRequest.onBeforeRequest.added.forEach((x) => x.f(worker({ method: "GET" }))), undefined],
    ["watched: another site's worker", [{ id: 555, url: "https://shop.example/cart" }], (c) => c.webRequest.onBeforeRequest.added.forEach((x) => x.f(worker({ initiator: "https://tracker.example" }))), undefined],
  ]) {
    const c = fakeChrome();
    const { r, read } = await actRun(c);
    c.tabs.query = async () => [{ id: 100, url: "https://shop.example/" }, ...theirs];
    await r.handle(fencedAct(read, { kind: "click", ref: "c1" }));
    const workerId = fenceUps(c).at(-1)[1].addRules.find((x) => x.condition.tabIds[0] === -1).id;
    const down = liftCalls(c).some((x) => x[1].removeRuleIds.includes(workerId));
    assert.equal(down, theirs.length > 0, what + ": the workers' rule " + (theirs.length ? "down" : "kept"));
    go(c);
    const next = await r.handle(step({ id: "op9", op: "read" }));
    assert.deepEqual(next.error, code ? { code, late: "click" } : undefined, what);
    assert.equal(c.webRequest.onBeforeRequest.added.filter((x) => x.args[1] && x.args[1].tabId === -1 && x.args[1].urls[0] === "<all_urls>").length, 0, what + ": no watch left");
  }
  {
    const c = fakeChrome();
    const updated = [];
    c.tabs.onUpdated = { addListener: (f) => updated.push(f), removeListener: (f) => updated.splice(updated.indexOf(f), 1) };
    const { r, read } = await actRun(c);
    await r.handle(fencedAct(read, { kind: "click", ref: "c1" }));
    const workerId = fenceUps(c).at(-1)[1].addRules.find((x) => x.condition.tabIds[0] === -1).id;
    assert.equal(updated.length, 1, "it watches the person's tabs while it keeps the rule");
    updated[0](555, { url: "https://shop.example/account" }, { id: 555 });
    await new Promise((go) => setTimeout(go, 5));
    assert.ok(liftCalls(c).some((x) => x[1].removeRuleIds.includes(workerId)), "their tab on the site brings the workers' rule down");
    c.webRequest.onBeforeRequest.added.forEach((x) => x.f(worker()));
    assert.deepEqual((await r.handle(step({ id: "op9", op: "read" }))).error, { code: "sent_data", late: "click" }, "then a worker's post is seen");
    assert.equal(updated.length, 0, "no tab listener left");
  }
  // The person's tabs can't be listed: as if they had one on the site, so nothing of theirs is stopped.
  {
    const c = fakeChrome();
    const { r, read } = await actRun(c);
    c.tabs.query = async () => {
      throw new Error("No tabs");
    };
    await r.handle(fencedAct(read, { kind: "click", ref: "c1" }));
    const workerId = fenceUps(c).at(-1)[1].addRules.find((x) => x.condition.tabIds[0] === -1).id;
    assert.ok(liftCalls(c).some((x) => x[1].removeRuleIds.includes(workerId)), "tabs not known: the workers' rule down");
  }
  // A Pause drops it without waiting: the next act's fence, on the same rule ids, goes up only once that lift is done.
  {
    const c = fakeChrome();
    const { r, read } = await actRun(c);
    const first = await r.handle(fencedAct(read, { kind: "click", ref: "c1" }));
    const update = c.declarativeNetRequest.updateSessionRules;
    c.declarativeNetRequest.updateSessionRules = async (o) => {
      if (o.removeRuleIds && !o.addRules) {
        await new Promise((go) => setTimeout(go, 20));
        c.calls.push(["lift done"]);
      }
      return update(o);
    };
    r.pause("run_1");
    r.resume("run_1");
    const out = await r.handle(fencedAct(first.page, { kind: "click", ref: "c1" }));
    assert.equal(out.error, undefined, JSON.stringify(out.error));
    const done = c.calls.findIndex((x) => x[0] === "lift done");
    assert.ok(done >= 0 && done < c.calls.indexOf(fenceUps(c).at(-1)), "the old lift is done before the new fence goes up");
  }
});

test("the person's pointer moving during an aim pauses the run and keeps its held fence: the act's send is still stopped, and still the act's", async () => {
  const blockedAt = (timeStamp) => ({ url: "https://shop.example/save", method: "POST", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100, timeStamp });
  for (const via of ["runner", "message"]) {
    const c = fakeChrome();
    const { r, read } = await actRun(c);
    await r.handle(fencedAct(read, { kind: "click", ref: "c1" }));
    const run = r.runs.get("run_1");
    assert.ok(run.held, via + ": held");
    const rules = c.webRequest.onErrorOccurred.added.length;
    if (via === "runner") r.ownerInput(100, { move: true, at: 1500 });
    // Whatever else a message says, a move is only a move: never a held submit to answer, never a time.
    else assert.equal(ownerInputMessage(r, { type: "owner_input", move: true, held: true, at: 1500 }, { tab: { id: 100 } }, () => assert.fail("no answer")), undefined);
    assert.equal(run.paused, "owner", via + ": paused");
    assert.ok(run.held, via + ": the fence is still held");
    assert.equal(c.webRequest.onErrorOccurred.added.length, rules, via + ": nothing lifted");
    for (const x of c.webRequest.onErrorOccurred.added) x.f(blockedAt(2000));
    // Their press afterwards is theirs: it drops the fence as before, and the send stopped between the move and the press
    // (2000, after the move's 1500) is the act's, never theirs.
    r.ownerInput(100, { at: 3000 });
    await r.lifted(100);
    assert.ok(!run.held, via + ": their press drops it");
    assert.deepEqual(run.late || null, { op: "act", kind: "click" }, via + ": a send stopped after the move is the act's");
  }
});

test("the person's touch or a tab given back drops the held fence; a send stopped before the touch is the act's, one from it on theirs", async () => {
  const blockedAt = (timeStamp) => ({ url: "https://shop.example/save", method: "POST", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100, timeStamp });
  for (const [what, before, counted, also] of [
    ["the act's send, then one of theirs: the first is the act's", 1000, true, 3000],
    ["a send before their touch", 1000, true],
    ["a send from their touch on", 3000, false],
    ["a touch page.js didn't time", null, true],
  ]) {
    const c = fakeChrome();
    const { r, read } = await actRun(c);
    await r.handle(fencedAct(read, { kind: "click", ref: "c1" }));
    assert.ok(r.runs.get("run_1").held, what + ": held");
    for (const x of c.webRequest.onErrorOccurred.added) x.f(blockedAt(2000));
    if (also) for (const x of c.webRequest.onErrorOccurred.added) x.f(blockedAt(also));
    r.ownerInput(100, before === null ? {} : { at: before === 1000 ? 2500 : 1500 });
    await r.lifted(100);
    const run = r.runs.get("run_1");
    assert.ok(!run.held, what + ": dropped at the touch");
    assert.equal(c.webRequest.onErrorOccurred.added.length, 0, what + ": lifted");
    assert.deepEqual(run.late || null, counted ? { op: "act", kind: "click" } : null, what);
  }
  // A tab given back (the person's own move in it) drops it too, and the run's next word on it says the act sent.
  const c = fakeChrome();
  const { r, read } = await actRun(c);
  await r.handle(fencedAct(read, { kind: "fill", ref: "f1", value: "boots" }));
  for (const x of c.webRequest.onErrorOccurred.added) x.f(blockedAt(2000));
  const run = r.runs.get("run_1");
  await r.giveBack(run, [run.tab], true);
  await r.lifted(100);
  assert.ok(!run.held, "given back: dropped");
  assert.equal(c.webRequest.onErrorOccurred.added.length, 0, "given back: lifted");
  assert.deepEqual((await r.handle(step({ id: "op9", op: "read" }))).error, { code: "sent_data", late: "fill" }, "told before given_back");
  assert.equal((await r.handle(step({ id: "op10", op: "read" }))).error.code, "given_back", "then the tab is gone");
});

test("a fence that can't be put up fails its act, and both of its listeners are removed", async () => {
  for (const kind of ["act", "view"]) {
    const c = fakeChrome();
    const { r, read } = kind === "act" ? await actRun(c) : await viewRun(c);
    const update = c.declarativeNetRequest.updateSessionRules;
    c.declarativeNetRequest.updateSessionRules = async (o) => {
      if (o.addRules && o.addRules.some((x) => x.priority === 10)) throw new Error("rule limit reached");
      return update(o);
    };
    const out = await r.handle(kind === "act" ? fencedAct(read, { kind: "fill", ref: "f1", value: "boots" }) : view(read, { ref: "e0", kind: "select", choose: "Price" }));
    assert.ok(out.error, kind + ": failed");
    assert.ok(!c.calls.some((x) => x[0] === "page" && (x[1] === "act start" || x[1] === "viewAct")), kind + ": the page was never touched");
    assert.equal(c.webRequest.onErrorOccurred.added.length, 0, kind + ": no listener left");
  }
});

test("a step whose own words aren't the page's answers label_mismatch, and nothing reaches the page", async () => {
  for (const [act, why] of [
    [{ kind: "click", ref: "c2", label: "Send" }, "a submit control without submits"],
    [{ kind: "click", ref: "c1", label: "Show more", submits: true }, "submits on a control that sends nothing"],
    [{ kind: "click", ref: "c1", label: "Show less" }, "another control's words"],
    [{ kind: "press", ref: "f1", value: "Enter", label: "Search" }, "Enter without submits"],
    [{ kind: "fill", ref: "f2", value: "06", label: "Phone" }, "a personal field's fill without submits"],
    [{ kind: "fill", ref: "f1", value: "x", label: "Search", submits: true }, "submits on a search box's fill"],
    [{ kind: "fill", ref: "f1", value: "x", label: "Search", to: "shop.example" }, "to on a field"],
    [{ kind: "click", ref: "l1", label: "Next", to: "evil.example" }, "a link to another host"],
    [{ kind: "click", ref: "l1", label: "Next" }, "a link with no to"],
  ]) {
    const c = fakeChrome();
    const { r, read } = await actRun(c);
    const out = await r.handle(fencedAct(read, act));
    assert.equal(out.error && out.error.code, "label_mismatch", why);
    assert.ok(!c.calls.some((x) => x[0] === "page" && x[1] === "act start"), why + ": nothing ran");
  }
  // The page's own words, with or without the declared fields: each runs.
  for (const act of [
    { kind: "click", ref: "c1", label: "Show  more" },
    { kind: "click", ref: "l1", label: "Next", to: "SHOP.example" },
    { kind: "fill", ref: "f1", value: "x" },
  ]) {
    const c = fakeChrome();
    const { r, read } = await actRun(c);
    assert.equal((await r.handle(fencedAct(read, act))).error, undefined, JSON.stringify(act));
  }
});

test("the run counts each step the fence failed with sent_data by its act kind, past the step log's last 50", async () => {
  const c = fakeChrome();
  const { r, read } = await actRun(c);
  const post = { url: "https://shop.example/suggest", method: "POST", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 };
  for (const [act, sent] of [
    // A passing act between them, as three failures in a row pause the run.
    [{ kind: "fill", ref: "f1", value: "boots" }, true],
    [{ kind: "fill", ref: "f1", value: "hats" }, false],
    [{ kind: "click", ref: "c1" }, true],
    [{ kind: "fill", ref: "f1", value: "caps" }, false],
    [{ kind: "fill", ref: "f1", value: "shoes" }, true],
  ]) {
    c.blocked = sent ? [post] : [];
    const out = await r.handle(fencedAct(read, act));
    assert.equal(out.error && out.error.code, sent ? "sent_data" : undefined, JSON.stringify(act));
  }
  for (let i = 0; i < 50; i += 1) await r.handle(step({ id: "rd" + i, op: "read" }));
  const [run] = r.state();
  assert.deepEqual(run.sent_data, { fill: 2, click: 1 });
  assert.ok(!run.steps.some((x) => x.error === "sent_data"), "the step log no longer holds them");
});

test("back goes under the send fence, and a send it stopped answers sent_data", async () => {
  const c = fakeChrome();
  c.net = () => ({ status: 200, loads: [] });
  const r = runner(c);
  const a = await r.handle(step({ url: "https://shop.example/a" }));
  await r.handle(step({ id: "op2", url: "https://shop.example/b" }));
  c.tabs.goBack = async (id) => {
    c.tabsMap.set(id, "https://shop.example/a");
    c.listeners.committed({ tabId: id, frameId: 0, url: "https://shop.example/a" });
    for (const x of c.webRequest.onErrorOccurred.added) x.f({ url: "https://shop.example/form", method: "POST", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: id });
  };
  const back = await r.handle(step({ id: "op3", op: "act", read_id: a.page.read_id, act: { kind: "back" } }));
  assert.equal(back.error && back.error.code, "sent_data");
  assert.equal(fenceUps(c).length, 1);
  assert.equal(c.webRequest.onErrorOccurred.added.length, 0, "lifted");
});

test("the runner's payment hosts and cart words are the vector's", () => {
  const v = JSON.parse(readFileSync(new URL("../../vectors/browser-read.json", import.meta.url), "utf8"));
  assert.deepEqual(PAYMENT_HOSTS, v.payment_hosts);
  assert.deepEqual(CART_PATHS, v.cart_paths);
});

test("the page reader's currency symbols are the vector's, as scripts/currency_symbols.mjs writes them from CLDR", () => {
  const v = JSON.parse(readFileSync(new URL("../../vectors/browser-read.json", import.meta.url), "utf8"));
  const page = readFileSync(new URL("../src/page.js", import.meta.url), "utf8");
  const line = page.match(/^ {2}const CURRENCY_SYMBOLS = (\[.*\]);$/m);
  assert.ok(line, "page.js has no CURRENCY_SYMBOLS list on one line");
  assert.ok(v.currency_symbols.length > 100);
  assert.deepEqual(JSON.parse(line[1]), v.currency_symbols);
  // A words or CLDR change that drops one of these when the script runs again fails here, not on a shop's page. Each is a
  // price on a page in another language, and none is a shipped word or a unit.
  for (const kept of ["zł", "Kč", "kr", "лв", "лв.", "руб", "ر.س", "元", "Rp", "Rs"]) assert.ok(v.currency_symbols.includes(kept), kept);
  // And these are left out: shipped words ("Le 5 décembre", "den 5. Mai") and units ("5 Kg", "6 Ft").
  for (const left of ["Le", "den", "din", "lei", "ден", "Kg", "KM", "Ft"]) assert.ok(!v.currency_symbols.includes(left), left);
});

test("read_page takes from only with its print, and ref or from, never both", async () => {
  const c = fakeChrome();
  const r = runner(c);
  await r.handle(step());
  const bad = async (extra) => (await r.handle(step({ id: "rp" + Math.random(), op: "read_page", ...extra }))).error;
  assert.equal((await bad({ from: "e0.3" })).code, "bad_step", "from without its print");
  assert.equal((await bad({ from_print: "0123abcd" })).code, "bad_step", "a print without from");
  assert.equal((await bad({ from: "e0.3", from_print: "XYZ" })).code, "bad_step", "not a print");
  assert.equal((await bad({ ref: "e0", from: "e0.3", from_print: "0123abcd" })).code, "bad_step", "both");
  assert.equal(await bad({ from: "e0.3", from_print: "0123abcd" }), undefined);
});

test("a WebSocket the fence stopped during a view act is a send, wherever it went (0.2.28)", async () => {
  for (const [d, code] of [
    [{ url: "wss://tracker.example/live", method: "GET", type: "websocket", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 }, "sent_data"],
    [{ url: "wss://shop.example/live", method: "GET", type: "websocket", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 }, "sent_data"],
    [{ url: "https://tracker.example/pixel.gif", method: "GET", type: "image", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 }, undefined],
  ]) {
    const c = fakeChrome();
    const { r, read } = await viewRun(c);
    c.blocked = [d];
    const out = await r.handle(view(read, { ref: "e0", kind: "select", choose: "Price" }));
    assert.equal(out.error && out.error.code, code, d.url);
  }
});

test("after an open or an act, a view act needs a structured read of the page first (0.2.28)", async () => {
  for (const between of [{ op: "open", url: "https://shop.example/tv" }, { op: "act", read_id: "x", act: { kind: "click", ref: "c1" } }]) {
    const c = fakeChrome();
    const { r, read } = await viewRun(c);
    await r.handle(step({ id: "b" + Math.random(), ...between }));
    const out = await r.handle(view(read, { ref: "e1", kind: "link" }));
    assert.equal(out.error.code, "page_changed", between.op);
    assert.ok(!c.calls.some((x) => x[0] === "page" && x[1] === "viewAct"), "nothing reached the page");
    const again = await r.handle(step({ id: "rp" + Math.random(), op: "read_page" }));
    const ok = await r.handle(view(again.page, { ref: "e1", kind: "link" }));
    assert.equal(ok.error, undefined, JSON.stringify(ok.error));
  }
});

// A heavy page (the owner's T1: a shop behind its cookie banner) loads longer than planque waits for a step (chromeWait, 20 s).
// The open answers while planque still waits, with the page as far as it got, or the taf hears "Chrome didn't answer".
function slowShop({ completesAfter = 100 } = {}) {
  const c = fakeChrome();
  let clock = 1_000_000;
  let polls = 0;
  const base = c.tabs.get;
  c.tabs.get = async (id) => {
    const t = await base(id);
    if (!String(t.url || "").startsWith("https://shop.example/")) return t;
    polls++;
    return polls >= completesAfter ? t : { ...t, status: "loading" };
  };
  // The clock moves with each wait; a step's own timeouts (20 s) and the done group's grace never come due here.
  const r = new Runner({ chrome: c, sleep: (ms) => (ms >= 15_000 ? new Promise(() => {}) : Promise.resolve(void (clock += ms))), now: () => clock, paired: () => paired });
  return { c, r, clock: () => clock, polls: () => polls };
}

test("an open whose page is still loading answers before planque stops waiting, with the page as far as it got", async () => {
  const { r, clock } = slowShop();
  const startBy = clock() + 15_000;
  const out = await r.handle(step(), { startBy });
  assert.equal(out.page && out.page.url, "https://shop.example/", JSON.stringify(out));
  assert.ok(clock() <= startBy, "answered " + (clock() - startBy) + " ms after planque stopped waiting");
  assert.equal(r.answerBy.size, 0, "the step's wait is forgotten once it answered");
});

test("a pause while an open's page loads answers paused_by_owner at once, and nothing of the page is read", async () => {
  const { c, r, polls } = slowShop();
  const get = c.tabs.get;
  c.tabs.get = async (id) => {
    const t = await get(id);
    // The person clicks in the tab while it loads (a screenshot, a scroll): their touch pauses the run.
    if (polls() === 3) r.ownerInput(id);
    return t;
  };
  const out = await r.handle(step(), { startBy: Date.now() + 60_000 });
  assert.deepEqual(out, { error: { code: "paused_by_owner" } });
  assert.ok(polls() < 10, "the page wait ended at the pause; polls: " + polls());
  assert.ok(!c.calls.some((x) => x[0] === "page" && x[1] === "read"), "a page the person took over isn't read for the taf");
  // Stop while it loads says stopped, the same way.
  const s = slowShop();
  const sget = s.c.tabs.get;
  s.c.tabs.get = async (id) => {
    const t = await sget(id);
    if (s.polls() === 3) await s.r.stop("run_1");
    return t;
  };
  assert.deepEqual(await s.r.handle(step()), { error: { code: "stopped" } });
  assert.ok(s.polls() < 10, "the page wait ended at the Stop; polls: " + s.polls());
});

test("a run that ends leaves no tab of its own still on its blank page; a tab that loaded the taf's page stays, done", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const r = runner(c);
  await r.handle(step());
  const shop = r.runs.get("run_1").tab;
  // A second tab of the run's own that never got past about:blank (its page never committed).
  await r.moreTab(r.runs.get("run_1"));
  const blank = r.runs.get("run_1").tab;
  assert.notEqual(blank, shop);
  assert.deepEqual(await r.handle(step({ id: "op3", op: "close" })), { page: null });
  const removed = c.calls.filter((x) => x[0] === "tabs.remove").flatMap((x) => [].concat(x[1]));
  assert.deepEqual(removed, [blank], "only the blank tab closes");
  assert.deepEqual((await r.doneTabs())["grant:g_1"].tabs.map((t) => t.id), [shop], "the page the taf worked on stays, in the done group");
});

test("a run stopped while its first page still loads keeps that tab: Chrome's pendingUrl is the page the taf opened", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const r = runner(c);
  await r.handle(step());
  const shop = r.runs.get("run_1").tab;
  await r.moreTab(r.runs.get("run_1"));
  const loading = r.runs.get("run_1").tab;
  await r.moreTab(r.runs.get("run_1"));
  const blank = r.runs.get("run_1").tab;
  // The second tab is still on about:blank, with the shop's page on its way in; the third goes nowhere.
  const get = c.tabs.get;
  c.tabs.get = async (id) => (id === loading ? { ...(await get(id)), url: "about:blank", pendingUrl: "https://shop.example/cart" } : id === blank ? { ...(await get(id)), url: "about:blank", pendingUrl: "about:blank" } : get(id));
  await r.stop("run_1");
  const removed = c.calls.filter((x) => x[0] === "tabs.remove").flatMap((x) => [].concat(x[1]));
  assert.ok(!removed.includes(loading), "the loading tab stays");
  assert.ok(!removed.includes(shop), "the tab the taf worked on stays");
  assert.ok(removed.includes(blank), "a tab going only to about:blank still closes");
});

test("a tab left while its first page loaded is the taf's once that page is in: the next run's tidy-up closes it", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const r = runner(c);
  await r.handle(step());
  await r.moreTab(r.runs.get("run_1"));
  const loading = r.runs.get("run_1").tab;
  const get = c.tabs.get;
  let loaded = false;
  c.tabs.get = async (id) =>
    id === loading
      ? { ...(await get(id)), active: false, url: loaded ? "https://shop.example/cart" : "about:blank", pendingUrl: loaded ? undefined : "https://shop.example/cart" }
      : get(id);
  await r.stop("run_1");
  assert.equal((await r.doneTabs())["grant:g_1"].tabs.find((t) => t.id === loading).url, "https://shop.example/cart", "saved with the page it goes to");
  // The page comes in; the person never touched the tab. The taf's next tidy-up closes it like any tab the taf left.
  loaded = true;
  await r.closeDone("grant:g_1", true);
  const removed = c.calls.filter((x) => x[0] === "tabs.remove").flatMap((x) => [].concat(x[1]));
  assert.ok(removed.includes(loading), "the tab the taf opened closes");
  assert.ok(!c.calls.some((x) => x[0] === "tabs.ungroup" && [].concat(x[1]).includes(loading)), "never read as the person's");
});

test("a tab left while its first page loaded, still loading at the next run's tidy-up, closes too", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const r = runner(c);
  await r.handle(step());
  await r.moreTab(r.runs.get("run_1"));
  const loading = r.runs.get("run_1").tab;
  const get = c.tabs.get;
  c.tabs.get = async (id) =>
    id === loading ? { ...(await get(id)), active: false, url: "about:blank", pendingUrl: "https://shop.example/cart" } : get(id);
  await r.stop("run_1");
  // Run again at once: the page hasn't come in when the tidy-up reads the tab.
  await r.closeDone("grant:g_1", true);
  const removed = c.calls.filter((x) => x[0] === "tabs.remove").flatMap((x) => [].concat(x[1]));
  assert.ok(removed.includes(loading), "the tab the taf opened closes");
  assert.ok(!c.calls.some((x) => x[0] === "tabs.ungroup" && [].concat(x[1]).includes(loading)), "never read as the person's");
});

test("a tab a finished run left shows no bar while another run works; a tab of the person's still does", async () => {
  const c = fakeChrome({ ownerWindow: OWNER_WINDOW });
  const bars = [];
  const exec = c.scripting.executeScript;
  c.scripting.executeScript = async (o) => {
    if (String(o.func || "").includes("TafsBar.show")) bars.push(o.target.tabId);
    return exec(o);
  };
  const r = runner(c);
  await r.handle(step());
  const left = r.runs.get("run_1").tab;
  // The taf's next run, under the same grant, opens its own tab while the first still works (planque gave up on its step); then
  // the first one's close comes: its tab is left, in the "· done" group, beside the run that works.
  await r.handle(step({ id: "op2", run: "run_2" }));
  await r.handle(step({ id: "op3", op: "close" }));
  const working = r.runs.get("run_2").tab;
  assert.notEqual(working, left);
  c.windows.getAll = async () => [{ id: 1 }, { id: 2 }, { id: 3 }];
  c.tabs.query = async ({ windowId }) => [windowId === 1 ? { id: left, url: "https://shop.example/" } : windowId === 2 ? { id: working, url: "https://shop.example/" } : { id: 501, url: "https://news.example/today" }];
  bars.length = 0;
  await r.queueBars();
  assert.deepEqual([...new Set(bars)].sort(), [working, 501].sort(), "the run's own tab and the person's page show it; the left tab doesn't");
});

// A pause that comes while a step that acted loads its page (a click, a back, a view act) is no answer for that step: the act
// happened, and planque reads a pause code as a step that didn't run (chromeNotRun), so the taf would click, go back or sort
// again on Resume. That step answers its page; only the steps that change nothing answer the pause.
// A runner whose step timeouts (20 s) never come due here, as the act tests' (actOn).
const patient = (c) => new Runner({ chrome: c, sleep: (ms) => (ms >= 15_000 ? new Promise(() => {}) : Promise.resolve()), paired: () => paired });

function pausedMidLoad(c, r, starts) {
  let loading = 0;
  let begun = false;
  const get = c.tabs.get;
  c.tabs.get = async (id) => {
    const t = await get(id);
    if (!begun) return t;
    loading++;
    if (loading === 2) r.ownerInput(id);
    return loading < 6 ? { ...t, status: "loading" } : t;
  };
  const exec = c.scripting.executeScript;
  c.scripting.executeScript = async (o) => {
    if (String(o.func || "").includes(starts)) begun = true;
    return exec(o);
  };
  return () => loading;
}

test("a click whose page is still loading when the person pauses answers its page, never a pause the taf would click again on", async () => {
  const c = fakeChrome({ page: PLAIN });
  const r = patient(c);
  await r.handle(step());
  pausedMidLoad(c, r, "TafsPage.act");
  const out = await r.handle(step({ id: "op2", op: "act", read_id: "rd_x", act: { kind: "click", ref: "c1" } }));
  assert.equal(r.runs.get("run_1").paused, "owner", "the run is paused");
  assert.ok(out.page, "the click happened: it answers the page, " + JSON.stringify(out));
  // The run's next step is told the pause, as before.
  assert.equal((await r.handle(step({ id: "op3", op: "read" }))).error.code, "paused_by_owner");
});

test("a back whose page is still loading when the person pauses answers its page, never a pause the taf would go back again on", async () => {
  const c = fakeChrome();
  const r = patient(c);
  const A = "https://shop.example/a";
  c.net = () => ({ status: 200, loads: [] }); // each page commits, so the run's trail holds A then B
  await r.handle(step({ url: A }));
  const b = await r.handle(step({ id: "op2", url: "https://shop.example/b" }));
  c.tabs.goBack = async (id) => {
    c.calls.push(["tabs.goBack", id]);
    c.tabsMap.set(id, A);
  };
  let loading = 0;
  const get = c.tabs.get;
  c.tabs.get = async (id) => {
    const t = await get(id);
    if (!c.calls.some((x) => x[0] === "tabs.goBack")) return t;
    loading++;
    if (loading === 2) r.ownerInput(id);
    return loading < 6 ? { ...t, status: "loading" } : t;
  };
  const out = await r.handle(step({ id: "op3", op: "act", read_id: b.page.read_id, act: { kind: "back" } }));
  assert.equal(r.runs.get("run_1").paused, "owner", JSON.stringify(out));
  assert.equal(out.page && out.page.url, A, JSON.stringify(out));
});

test("a view act whose page is still loading when the person pauses answers its page, never a pause the taf would sort again on", async () => {
  const c = fakeChrome();
  const r = patient(c);
  await r.handle(step());
  const read = (await r.handle(step({ id: "rp", op: "read_page" }))).page;
  pausedMidLoad(c, r, "TafsPage.viewAct");
  const out = await r.handle(view(read, { ref: "e0", kind: "select", choose: "Price" }));
  assert.equal(r.runs.get("run_1").paused, "owner");
  assert.equal(out.error, undefined, JSON.stringify(out.error));
  assert.ok(out.page);
});

test("a structured read or a find on a run paused or stopped meanwhile answers that, and reads nothing", async () => {
  const c = fakeChrome();
  const r = runner(c);
  await r.handle(step());
  const run = r.runs.get("run_1");
  r.pause("run_1");
  const before = c.calls.filter((x) => x[0] === "page").length;
  assert.deepEqual(await r.readTree(run, {}), { error: { code: "paused_by_owner" } });
  assert.deepEqual(await r.readTree(run, { find: "Save" }), { error: { code: "paused_by_owner" } });
  assert.deepEqual(await r.read(run), { error: { code: "paused_by_owner" } });
  assert.equal(c.calls.filter((x) => x[0] === "page").length, before, "nothing of the page is read");
  await r.stop("run_1");
  assert.deepEqual(await r.readTree(run, {}), { error: { code: "stopped" } });
  assert.deepEqual(await r.read(run), { error: { code: "stopped" } });
});

test("a tab of the person's that the run joined stays at the run's end, even on a blank page", async () => {
  const { c, r } = await joining();
  await r.handle(started());
  assert.ok(r.runs.get("run_1").joined.has(THEIRS));
  c.tabsMap.set(THEIRS, "about:blank");
  await r.handle(started({ id: "op9", op: "close" }));
  assert.ok(!c.calls.some((x) => x[0] === "tabs.remove" && [].concat(x[1]).includes(THEIRS)), "the person's tab is never closed");
});

test("an act with planque's wait nearly over reads its page at once: no look for a navigation past the reserve", async () => {
  const c = fakeChrome({ page: PLAIN });
  const clock = { at: 1_000_000 };
  const waits = [];
  const r = new Runner({ chrome: c, sleep: (ms) => (ms >= 15_000 ? new Promise(() => {}) : (waits.push(ms), Promise.resolve())), now: () => clock.at, paired: () => paired });
  await r.handle(step());
  waits.length = 0;
  const out = await r.handle(step({ id: "op2", op: "act", read_id: "rd_x", act: { kind: "click", ref: "c1" } }), { startBy: clock.at + 3_000 });
  assert.ok(out.page, JSON.stringify(out));
  assert.equal(waits.filter((ms) => ms === 100).length, 0, "no 100 ms look once only the reserve is left");
});

test("the person's Done on a hand-over is read back even if the run was paused meanwhile: their answer is never told as a pause", async () => {
  const { r, answers, hand } = await handing();
  await r.handle(step(hand()));
  // The person pressed Pause in the panel while the step was theirs, then Done.
  r.pause("run_1");
  assert.equal(r.runs.get("run_1").paused, "owner");
  assert.deepEqual(await r.answerHand("run_1", "done"), { ok: true });
  assert.equal(answers.length, 1);
  assert.equal(answers[0].outcome, "done");
  assert.ok(answers[0].page, "Done answers the page: " + JSON.stringify(answers[0]));
});

test("a view act is recorded with its kind, so the step list can say a choice or a tick, not only a click", async () => {
  const c = fakeChrome();
  const { r, read } = await viewRun(c);
  await r.handle(view(read, { ref: "e0", kind: "select", choose: "Price" }));
  await r.handle(view(read, { ref: "e1", kind: "link" }));
  const views = r.state()[0].steps.filter((s) => s.op === "view");
  assert.deepEqual(views.map((s) => s.kind), ["select", "link"]);
});

// ---- A pause the person's use of the tab caused goes on by itself (docs/chrome.md "When you use its tab").

/**
 * A run on ACT_PAGE whose countdown the test drives: the clock is the test's, and each wait the runner starts for TURN_QUIET_MS
 * or less waits until `tick` lets it go (the page's own timeouts never end). [yes] is the person's answer.
 */
async function quietRun({ yes = true, kind = null, cookies = true, open = {} } = {}) {
  const c = fakeChrome();
  if (cookies) c.cookies = { onChanged: { addListener: () => {} } };
  c.setPage(ACT_PAGE("rd_acts"));
  c.kind = kind;
  let clock = 1_000_000;
  let held = false;
  const waits = [];
  const asked = [];
  const r = new Runner({
    chrome: c,
    paired: () => paired,
    now: () => clock,
    sleep: (ms) => (held ? new Promise((go) => (ms <= TURN_QUIET_MS ? waits.push({ ms, go }) : null)) : Promise.resolve()),
    goOnAfterUse: async (run) => {
      asked.push(run.id);
      if (yes instanceof Error) throw yes;
      return yes;
    },
  });
  const opened = await r.handle(step(open));
  assert.equal(opened.error, undefined, JSON.stringify(opened.error));
  held = true;
  const tab = [...c.tabsMap.keys()][0];
  const settle = async () => {
    for (let i = 0; i < 30; i++) await pause0();
  };
  // Lets the runner's waits run out, one after another, the clock moving with each, until none is left.
  const tick = async (now) => {
    await settle();
    while (waits.length) {
      const w = waits.shift();
      clock += w.ms;
      if (now !== undefined && clock > now) clock = now;
      w.go();
      await settle();
    }
  };
  const run = () => r.runs.get("run_1");
  return { c, r, tab, read: opened.page, run, tick, settle, asked, at: (t) => (clock = t), now: () => clock, waits, unhold: () => (held = false) };
}
const wentOnItself = (run) => run.steps.some((x) => x.op === "resume" && x.by === "itself");

test("off unless the person said yes: a touch pauses for Resume, as before, with no countdown", async () => {
  for (const yes of [false, new Error("tafs cloud didn't answer")]) {
    const q = await quietRun({ yes });
    q.r.ownerInput(q.tab);
    await q.tick();
    assert.equal(q.run().paused, "owner");
    assert.ok(!wentOnItself(q.run()), String(yes));
    assert.equal(q.r.barState(q.run(), true).soon, null, "no countdown on the bar");
    assert.equal((await q.r.handle(step({ op: "read" }))).error.code, "paused_by_owner");
  }
  // A build without Chrome's `cookies` permission can't see a sign-in: nothing goes on by itself, whatever the person said.
  const q = await quietRun({ cookies: false });
  q.r.ownerInput(q.tab);
  await q.tick();
  assert.equal(q.run().paused, "owner");
  assert.ok(!wentOnItself(q.run()), "no cookies permission");
  assert.deepEqual(q.asked, [], "the yes isn't even asked");
  // The runner's own default is off: a Runner made with no answer never asks and never goes on.
  const c = fakeChrome();
  const r = runner(c);
  await r.handle(step());
  r.ownerInput([...c.tabsMap.keys()][0]);
  for (let i = 0; i < 30; i++) await pause0();
  assert.equal(r.runs.get("run_1").paused, "owner");
  assert.ok(!wentOnItself(r.runs.get("run_1")));
});

test("with the person's yes, it goes on TURN_QUIET_MS after their last input, each input starting the wait again", async () => {
  const q = await quietRun();
  const start = q.now();
  q.r.ownerInput(q.tab);
  await q.settle();
  assert.deepEqual(q.asked, ["run_1"], "the yes is asked once, when the pause starts");
  assert.deepEqual(q.r.barState(q.run(), true).soon, { until: start + TURN_QUIET_MS, words: "Going on in {n} s · Pause stops it" });
  assert.equal(q.r.state()[0].going_on, start + TURN_QUIET_MS, "the panel hears when");
  assert.equal((await q.r.handle(step({ op: "read" }))).error.code, "paused_by_owner", "while they use it, it waits");
  // Four seconds in, they type again: the wait is ten seconds from then.
  q.at(start + 4_000);
  q.r.ownerInput(q.tab);
  assert.equal(q.r.barState(q.run(), true).soon.until, start + 4_000 + TURN_QUIET_MS);
  assert.deepEqual(q.asked, ["run_1"], "asked once");
  const w = q.waits.shift();
  q.at(start + w.ms);
  w.go();
  await q.settle();
  assert.equal(q.run().paused, "owner", "ten seconds after the first input isn't ten after the last");
  await q.tick();
  assert.equal(q.now(), start + 4_000 + TURN_QUIET_MS);
  assert.equal(q.run().paused, null);
  assert.ok(wentOnItself(q.run()));
  assert.equal(q.r.barState(q.run(), true).soon, null);
  assert.equal(q.r.state()[0].going_on, null);
  q.unhold();
  assert.ok((await q.r.handle(step({ op: "read" }))).page, "it goes on");
});

test("Pause during the countdown, or Stop, ends it: the run waits for Resume", async () => {
  const q = await quietRun();
  q.r.ownerInput(q.tab);
  await q.settle();
  q.r.pause("run_1");
  assert.equal(q.r.barState(q.run(), true).soon, null, "the countdown is gone");
  assert.equal(q.run().steps.filter((x) => x.op === "pause").length, 1, "one pause: Pause on a paused run says nothing new");
  await q.tick();
  assert.equal(q.run().paused, "owner");
  assert.ok(!wentOnItself(q.run()));
  q.r.ownerInput(q.tab);
  await q.tick();
  assert.ok(!wentOnItself(q.run()), "after Pause, a touch doesn't start a countdown");
  const s = await quietRun();
  s.r.ownerInput(s.tab);
  await s.settle();
  await s.r.stop("run_1");
  await s.tick();
  assert.ok(!wentOnItself(s.run()));
});

test("a pause for failures, or the person's Pause, never goes on by itself, whatever they do in the tab", async () => {
  const q = await quietRun();
  q.run().paused = "failures";
  q.r.ownerInput(q.tab);
  await q.tick();
  assert.equal(q.run().paused, "failures");
  assert.equal(q.run().touch, undefined);
  q.run().paused = null;
  q.r.pause("run_1");
  q.r.ownerInput(q.tab);
  await q.tick();
  assert.equal(q.run().paused, "owner");
  assert.ok(!wentOnItself(q.run()));
  assert.deepEqual(q.asked, [], "never asked");
});

test("it waits for Resume when they typed something personal, signed in, moved the tab, or are on a sign-in, payment or checkout page", async () => {
  const cases = [
    ["a secret field", { info: { secret: true } }, "personal"],
    ["a personal field", { info: { personal: true } }, "personal"],
    ["a filled password field", { kind: { filledPassword: true, signIn: true } }, "signed_in"],
    ["a sign-in page", { kind: { signIn: true } }, "page"],
    ["a payment page", { kind: { payment: true } }, "page"],
    ["a checkout page", { kind: { checkout: true } }, "page"],
    ["the tab moved", { moveTo: "https://shop.example/other" }, "moved"],
    ["the tab left the run's sites", { moveTo: "https://elsewhere.example/" }, "moved"],
    ["an httpOnly cookie on the run's site", { cookie: { name: "__Host-k", domain: ".shop.example", httpOnly: true, session: false } }, "signed_in"],
    ["a cookie for this browser session only", { cookie: { name: "k", domain: "www.shop.example", httpOnly: false, session: true } }, "signed_in"],
    ["a sign-in cookie by its name", { cookie: { name: "auth_token", domain: "shop.example" } }, "signed_in"],
    ["the page couldn't be read", { kind: "unreadable" }, "unread"],
  ];
  for (const [what, o, hold] of cases) {
    const q = await quietRun({ kind: o.kind === "unreadable" ? null : o.kind });
    if (o.kind === "unreadable") q.c.scripting.executeScript = async () => {
      throw new Error("Frame with ID 0 was removed.");
    };
    q.r.ownerInput(q.tab, o.info || {});
    await q.settle();
    if (o.moveTo) q.c.tabsMap.set(q.tab, o.moveTo);
    if (o.cookie) q.r.cookieChanged({ removed: false, cookie: o.cookie });
    await q.tick();
    assert.equal(q.run().paused, "owner", what);
    assert.ok(!wentOnItself(q.run()), what);
    assert.equal(q.run().touch.hold, hold, what);
    assert.equal(q.r.barState(q.run(), true).soon, null, what + ": no countdown left on the bar");
  }
});

test("a cookie elsewhere, a removed one, or one that isn't a session's holds nothing; a cookie's value is never read", async () => {
  for (const change of [
    { removed: false, cookie: { name: "sid", domain: ".elsewhere.example", httpOnly: true } },
    { removed: true, cookie: { name: "sid", domain: "shop.example", httpOnly: true } },
    { removed: false, cookie: { name: "theme", domain: "shop.example", httpOnly: false, session: false } },
  ]) {
    const q = await quietRun();
    q.r.ownerInput(q.tab);
    await q.settle();
    const cookie = new Proxy(change.cookie, {
      get: (o, k) => {
        assert.notEqual(k, "value", "the value isn't read");
        return o[k];
      },
    });
    q.r.cookieChanged({ ...change, cookie });
    await q.tick();
    assert.ok(wentOnItself(q.run()), JSON.stringify(change));
  }
});

test("after going on by itself, a field the person filled is never touched, and the next step submits nothing", async () => {
  // A fill, a press or a select on the field they typed into pauses it again, for Resume.
  for (const act of [
    { kind: "fill", ref: "f1", value: "boots" },
    { kind: "press", ref: "f1", value: "ArrowDown" },
  ]) {
    const q = await quietRun();
    q.r.ownerInput(q.tab, { field: "f1" });
    await q.tick();
    assert.ok(wentOnItself(q.run()));
    q.unhold();
    const out = await q.r.handle(fencedAct(q.read, act));
    assert.equal(out.error && out.error.code, "paused_by_owner", act.kind);
    assert.ok(!q.c.calls.some((x) => x[0] === "page" && x[1] === "act start"), act.kind + ": nothing ran in the page");
  }
  // The first step after it went on submits nothing; one that doesn't submit runs, and then a submit may.
  const q = await quietRun();
  q.r.ownerInput(q.tab, { field: "f1" });
  await q.tick();
  q.unhold();
  assert.equal((await q.r.handle(fencedAct(q.read, { kind: "click", ref: "c2", submits: true, label: "Send" }))).error.code, "paused_by_owner");
  q.r.resume("run_1");
  assert.equal((await q.r.handle(fencedAct(q.read, { kind: "fill", ref: "f1", value: "boots" }))).error, undefined, "after their own Resume, the field is the taf's to fill");
  const p = await quietRun();
  p.r.ownerInput(p.tab, { field: "f1" });
  await p.tick();
  p.unhold();
  assert.equal((await p.r.handle(fencedAct(p.read, { kind: "click", ref: "c1" }))).error, undefined, "a first step that doesn't submit runs");
  assert.equal((await p.r.handle(fencedAct(p.read, { kind: "click", ref: "c2", submits: true, label: "Send" }))).error, undefined, "then a submit may");
});

// A taf's question (docs/chrome.md, "A taf's question"): the carry-on design's gaps 2 and 3. A run whose taf waits on the
// person's answer is kept, its tab with it, past the idle limit, so the step after the answer goes on where it waited.

test("a run whose taf waits on the person's answer is kept past the idle limit: planque hears waiting, the bar says so, and the step after the answer carries it on", async () => {
  let clock = Date.parse("2026-12-09T19:00:00Z");
  const said = [];
  const asked = [];
  let waits = true;
  const c = fakeChrome();
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => clock, onRunState: (s) => said.push(s), say: (key, sub) => (key === "bar_waiting" ? sub[0] + " is waiting for your answer" : key === "working_here" ? sub[0] + " is working here" : ""),
    waitsOnPerson: async (run) => (asked.push(run), waits) });
  await r.handle(step({ agent_run: "run_ask" }));
  await new Promise((go) => setImmediate(go));
  clock += RUN_IDLE_MS + 1_000;
  await r.sweep();
  const run = r.runs.get("run_1");
  assert.equal(run.stopped, false, "its question waits: the run is kept");
  assert.deepEqual(asked, [{ id: "run_1", taf: "Rae", grant: "g_1", agentRun: "run_ask" }], "tafs cloud is asked for the run's taf and agents run");
  assert.deepEqual(said.map((x) => x.state), ["waiting"], "planque hears it waits, so its next call takes the same run");
  assert.equal(r.barState(run, true).words, "Rae is waiting for your answer");
  assert.equal(r.state()[0].waiting, clock);
  assert.ok(!c.calls.some((x) => x[0] === "tabs.remove"), "its tab stays");
  // Kept runs are asked about again at most every WAITING_CHECK_MS, and stay kept meanwhile.
  clock += 60_000;
  await r.sweep();
  assert.equal(asked.length, 1, "not asked again within the check time");
  // Hours later, the person answers: the taf's next step goes on in the same run, and planque hears it works again.
  clock += 3 * 60 * 60_000;
  const out = await r.handle(step({ id: "rd", op: "read", agent_run: "run_ask" }));
  assert.ok(out.page && !out.error, "the step after the answer runs in the kept tab");
  assert.equal(run.waiting, null);
  assert.deepEqual(said.map((x) => x.state), ["waiting", "working"]);
  assert.equal(r.barState(run, true).words, "Rae is working here");
});

test("a kept run ends as any idle run once its question doesn't wait any more, past the day, or never read as waiting", async () => {
  let clock = 1_000_000;
  let waits = true;
  const c = fakeChrome();
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => clock, waitsOnPerson: async () => waits });
  await r.handle(step({ agent_run: "run_ask" }));
  await new Promise((go) => setImmediate(go));
  clock += RUN_IDLE_MS + 1_000;
  await r.sweep();
  assert.equal(r.runs.get("run_1").stopped, false);
  // Answered elsewhere, or past its day in kiff/agents: the next check reads no question, and the run ends.
  waits = false;
  clock += WAITING_CHECK_MS + 1_000;
  await r.sweep();
  assert.equal(r.runs.get("run_1").stopped, true, "no question waits any more: it ends");
  // Past the day, it ends whatever tafs cloud says.
  waits = true;
  await r.handle(step({ run: "run_2", agent_run: "run_ask2" }));
  await new Promise((go) => setImmediate(go));
  clock += RUN_IDLE_MS + 1_000;
  await r.sweep();
  assert.equal(r.runs.get("run_2").stopped, false);
  clock += WAITING_MAX_MS;
  await r.sweep();
  assert.equal(r.runs.get("run_2").stopped, true, "past the question's day: it ends");
  // A run tafs cloud never read as waiting ends at the idle limit, as before.
  waits = false;
  await r.handle(step({ run: "run_3" }));
  await new Promise((go) => setImmediate(go));
  clock += RUN_IDLE_MS + 1_000;
  await r.sweep();
  assert.equal(r.runs.get("run_3").stopped, true);
});

test("tafs cloud unread: a run already kept stays kept, and one never read as waiting ends", async () => {
  let clock = 1_000_000;
  let fail = false;
  const c = fakeChrome();
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => clock, waitsOnPerson: async () => {
    if (fail) throw new Error("tafs cloud didn't answer");
    return true;
  } });
  await r.handle(step({ agent_run: "run_ask" }));
  await new Promise((go) => setImmediate(go));
  clock += RUN_IDLE_MS + 1_000;
  await r.sweep();
  fail = true;
  clock += WAITING_CHECK_MS + 1_000;
  await r.sweep();
  assert.equal(r.runs.get("run_1").stopped, false, "kept: a failed read isn't an answer");
  await r.handle(step({ run: "run_2", agent_run: "run_b" }));
  await new Promise((go) => setImmediate(go));
  clock += RUN_IDLE_MS + 1_000;
  await r.sweep();
  assert.equal(r.runs.get("run_2").stopped, true, "never read as waiting: it ends at the idle limit");
});

test("the panel marks a run its taf's question waits for: never a paused, stopped or busy run, nor one handed to the person", async () => {
  let clock = 1_000_000;
  const said = [];
  const c = fakeChrome();
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => clock, onRunState: (s) => said.push(s) });
  await r.handle(step({ agent_run: "run_ask" }));
  await new Promise((go) => setImmediate(go));
  assert.deepEqual(r.waitFor("nope"), { waiting: false }, "a run it doesn't hold");
  r.tails.set("run_1", Promise.resolve());
  assert.deepEqual(r.waitFor("run_1"), { waiting: false }, "a step under way");
  r.tails.delete("run_1");
  r.pause("run_1");
  assert.deepEqual(r.waitFor("run_1"), { waiting: false }, "paused: the person's own pause");
  r.resume("run_1");
  assert.deepEqual(r.waitFor("run_1"), { waiting: true });
  assert.deepEqual(r.waitFor("run_1"), { waiting: true }, "again: no second state");
  assert.deepEqual(said.map((x) => x.state), ["paused", "working", "waiting"]);
  // Kept by the panel's mark, it's still asked about once idle: the sweep has no hook here, so it reads no question and ends.
  clock += RUN_IDLE_MS + 1_000;
  await r.sweep();
  assert.equal(r.runs.get("run_1").stopped, true);
});

test("a kept run's tab the person closes is their Stop: the next step is answered stopped and opens no tab", async () => {
  let clock = 1_000_000;
  const said = [];
  const c = fakeChrome();
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => clock, onRunState: (s) => said.push(s), waitsOnPerson: async () => true });
  await r.handle(step({ agent_run: "run_ask" }));
  await new Promise((go) => setImmediate(go));
  clock += RUN_IDLE_MS + 1_000;
  await r.sweep();
  const run = r.runs.get("run_1");
  assert.equal(run.waiting > 0, true);
  c.listeners.removed(run.tab);
  await new Promise((go) => setImmediate(go));
  assert.equal(run.stopped, true, "closing its last tab is the person's Stop");
  assert.deepEqual(said.map((x) => x.state), ["waiting", "stopped"]);
  const opened = c.calls.filter((x) => x[0] === "tabs.create" || x[0] === "windows.create").length;
  assert.equal((await r.handle(step({ id: "rd", op: "read", agent_run: "run_ask" }))).error.code, "stopped", "the taf is told, never a new tab");
  assert.equal(c.calls.filter((x) => x[0] === "tabs.create" || x[0] === "windows.create").length, opened, "no tab opened by itself");
});

test("a run is asked about a minute after its last step, so planque hears waiting before its own two minutes are up", async () => {
  let clock = 1_000_000;
  const said = [];
  let asked = 0;
  const c = fakeChrome();
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => clock, onRunState: (s) => said.push(s), waitsOnPerson: async () => (asked++, true) });
  await r.handle(step({ agent_run: "run_ask" }));
  await new Promise((go) => setImmediate(go));
  clock += WAITING_ASK_MS - 1_000;
  await r.sweep();
  assert.equal(asked, 0, "not before a minute");
  clock += 2_000;
  await r.sweep();
  assert.equal(asked, 1);
  assert.ok(WAITING_ASK_MS < 2 * 60_000, "under planque's chromeRunIdle");
  assert.deepEqual(said.map((x) => x.state), ["waiting"], "said within planque's two minutes");
  assert.equal(r.runs.get("run_1").stopped, false);
});

test("tafs cloud is asked about a run with no question once early and once at the idle limit, and a kept run at most every ten minutes, a failed read too", async () => {
  let clock = 1_000_000;
  let asked = 0;
  let waits = false;
  let fail = false;
  const c = fakeChrome();
  const r = new Runner({ chrome: c, sleep, paired: () => paired, now: () => clock, waitsOnPerson: async () => {
    asked++;
    if (fail) throw new Error("tafs cloud didn't answer");
    return waits;
  } });
  await r.handle(step({ agent_run: "run_ask" }));
  await new Promise((go) => setImmediate(go));
  for (const at of [WAITING_ASK_MS + 1_000, WAITING_ASK_MS + 31_000, WAITING_ASK_MS + 61_000, RUN_IDLE_MS]) {
    clock = 1_000_000 + at;
    await r.sweep();
  }
  assert.equal(asked, 1, "once early, on the minute sweeps before the idle limit");
  clock = 1_000_000 + RUN_IDLE_MS + 1_000;
  await r.sweep();
  assert.equal(asked, 2, "once more at the idle limit");
  assert.equal(r.runs.get("run_1").stopped, true, "no question: it ends");

  // A run that's kept, then tafs cloud fails: asked again only after WAITING_CHECK_MS each time.
  waits = true;
  await r.handle(step({ run: "run_2", agent_run: "run_b" }));
  await new Promise((go) => setImmediate(go));
  const from = clock;
  asked = 0;
  clock = from + WAITING_ASK_MS + 1_000;
  await r.sweep();
  assert.equal(r.runs.get("run_2").waiting !== null, true, "kept");
  fail = true;
  for (let m = 1; m <= 25; m++) {
    clock += 60_000;
    await r.sweep();
  }
  assert.equal(r.runs.get("run_2").stopped, false, "a failed read keeps it");
  assert.equal(asked, 1 + Math.floor((25 * 60_000) / WAITING_CHECK_MS), "every ten minutes, never every sweep");
});

// The hold comes down when the mark's own request goes out, but taking its rules out is a promise: a server's redirect fast enough
// meets the rule before it's gone, and Chrome stops it. That's not the page's doing. The step loads the redirect's address once the
// hold is down, under the send fence, and the fence doesn't count that one stop as the tab leaving the form's host.
test("a redirect of the mark's own request that Chrome stopped while the hold came down loads once the hold is down, and the step runs", async () => {
  const act = { kind: "click", ref: "c2", submits: true, label: "Send", form: SEARCH };
  const stopped = { requestId: "r1", url: "https://shop.example/results?q=boots", method: "GET", type: "main_frame", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 };
  const c = fakeChrome();
  const { r, read } = await formRun(c);
  c.requests = [{ requestId: "r1", method: "GET", url: "https://shop.example/search?q=boots" }];
  c.blocked = [stopped];
  const out = await r.handle(fencedAct(read, act));
  assert.equal(out.error, undefined, JSON.stringify(out.error));
  const loads = c.calls.filter((x) => x[0] === "tabs.update" && x[2].url === stopped.url);
  assert.equal(loads.length, 1, "the redirect's address loads once");
  // Only after the hold's rules are out: its take-down comes before the load.
  const down = c.calls.findIndex((x) => x[0] === "dnr" && !x[1].addRules && x[1].removeRuleIds && x[1].removeRuleIds.length === 3);
  assert.ok(down >= 0 && down < c.calls.indexOf(loads[0]), "the hold is down first");
});

test("only that one stop is the hold's: another request stopped after the hold came down still fails the step, and nothing loads it", async () => {
  const act = { kind: "click", ref: "c2", submits: true, label: "Send", form: SEARCH };
  for (const [d, why] of [
    [{ requestId: "r2", url: "https://shop.example/results?q=boots", method: "GET", type: "main_frame", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 }, "another request"],
  ]) {
    const c = fakeChrome();
    const { r, read } = await formRun(c);
    c.requests = [{ requestId: "r1", method: "GET", url: "https://shop.example/search?q=boots" }];
    c.blocked = [d];
    const out = await r.handle(fencedAct(read, act));
    assert.equal(out.error && out.error.code, "form_mismatch", why + ": the fence counts it");
    assert.ok(!c.calls.some((x) => x[0] === "tabs.update" && x[2].url === d.url), why + ": never loaded");
  }
  // The mark's own request stopped while the hold was still up (its first request isn't the mark's, say) is the step's failure.
  const c = fakeChrome();
  const { r, read } = await formRun(c);
  c.requests = [];
  c.blocked = [{ requestId: "r1", url: "https://shop.example/search?q=boots", method: "GET", type: "main_frame", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 }];
  assert.equal((await r.handle(fencedAct(read, act))).error.code, "form_mismatch", "stopped while the hold was up");
  assert.ok(!c.calls.some((x) => x[0] === "tabs.update" && x[2].url && x[2].url.includes("/search")), "and never loaded");
});

test("a late redirect off the GET form's host, to a subdomain, over http or with user info, fails form_mismatch, and nothing is loaded there", async () => {
  const act = { kind: "click", ref: "c2", submits: true, label: "Send", form: SEARCH };
  for (const to of ["https://other.example/results?q=boots", "https://a.shop.example/results?q=boots", "http://shop.example/results?q=boots", "https://u:p@shop.example/results", "https://shop.example.evil.example/results"]) {
    const c = fakeChrome();
    const { r, read } = await formRun(c);
    c.requests = [{ requestId: "r1", method: "GET", url: "https://shop.example/search?q=boots" }];
    c.blocked = [{ requestId: "r1", url: to, method: "GET", type: "main_frame", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 }];
    const out = await r.handle(fencedAct(read, act));
    assert.equal(out.error && out.error.code, "form_mismatch", to);
    assert.ok(!c.calls.slice(c.calls.findIndex((x) => x[0] === "page" && x[1] === "act start")).some((x) => x[0] === "tabs.update" && x[2].url && !x[2].url.startsWith("about:")), to + ": nothing loaded after the act");
  }
});

test("a late redirect the step does load goes while the GET form's fence still holds the tab to its host", async () => {
  const act = { kind: "click", ref: "c2", submits: true, label: "Send", form: SEARCH };
  const c = fakeChrome();
  const { r, read } = await formRun(c);
  c.requests = [{ requestId: "r1", method: "GET", url: "https://shop.example/search?q=boots" }];
  c.blocked = [{ requestId: "r1", url: "https://shop.example/results?q=boots", method: "GET", type: "main_frame", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 }];
  assert.equal((await r.handle(fencedAct(read, act))).error, undefined);
  // The fence's two form rules: every other host's page and every subdomain's, blocked in the tab.
  const up = c.calls.findIndex((x) => x[0] === "dnr" && x[1].addRules && x[1].addRules.some((y) => y.action.type === "block" && y.condition.excludedRequestDomains && y.condition.excludedRequestDomains.join() === "shop.example"));
  assert.ok(up >= 0, "the fence held the tab to the form's host");
  const formIds = c.calls[up][1].addRules.filter((y) => y.condition.excludedRequestDomains || (y.condition.requestDomains && y.condition.regexFilter)).map((y) => y.id);
  const load = c.calls.findIndex((x) => x[0] === "tabs.update" && x[2].url === "https://shop.example/results?q=boots");
  const down = c.calls.findIndex((x, i) => i > up && x[0] === "dnr" && x[1].removeRuleIds && formIds.every((id) => x[1].removeRuleIds.includes(id)));
  assert.ok(up < load && load < down, `the load (${load}) between the fence going up (${up}) and coming down (${down})`);
});

// A POST form has no send fence while it submits, so its late redirect is checked only for https and no user info (lateLoad), and
// the run's own checks decide where it may land, as for any page the run's act opens. Chrome's fence for the run's tab still holds
// when the address loads, and the run's own navigation check stops it: the tab goes to its blank page, the step answers why, and
// nothing there is read.
test("lateLoad: https only, no user info, and for a form exactly the host it goes to; with none, the run's own checks", () => {
  const get = "https://shop.example/search";
  assert.equal(lateLoad("https://shop.example/thanks", "https://shop.example/"), "https://shop.example/thanks", "a form that says its site alone");
  assert.equal(lateLoad("https://shop.example/results?q=1", get), "https://shop.example/results?q=1");
  assert.equal(lateLoad("https://SHOP.example/x", get), "https://shop.example/x");
  for (const bad of ["https://a.shop.example/x", "https://other.example/x", "http://shop.example/x", "https://u@shop.example/x", "javascript:alert(1)", "data:text/html,x", "not a url"]) assert.equal(lateLoad(bad, get), null, bad);
  assert.equal(lateLoad("https://other.example/x", null), "https://other.example/x", "no form named: the run's fence and site checks decide, as for any page");
  assert.equal(lateLoad("http://other.example/x", null), null);
});


// The sealed fill (docs/chrome.md, "What the extension does with one"), behind its switch: a phone's release v2 for this step, read and origin,
// its seals opened here with the pairing's seal key, the values handed to the page once, under the send fence.
const sealGen = await import("../../scripts/chrome_seal_vectors.mjs");
const SIGNIN_PAGE = { read_id: "rd_sign", url: "https://shop.example/", title: "Sign in", text: "", fields: [{ ref: "f1", label: "Email", kind: "email" }, { ref: "f2", label: "Password", kind: "password", masked: true }], controls: [{ ref: "c1", label: "Sign in" }], links: [] };

/** A seal key kept for this pairing (seal.js keptSealKey), as the service worker holds it. */
async function sealKeyFor(chromeId = "chr_1") {
  const signer = await newKeyPair();
  return keptSealKey(memoryStore(), { signingKey: signer.privateKey, chromeId });
}

/**
 * The phone's release v2 for `act` on read `readId` at `origin`, each value sealed to `to` (the raw public point) under the
 * seal context (the body without the digests), then signed with each field's seal_sha256.
 */
async function releaseFor({ moveTo, op = "act_1", readId = "rd_sign", origin = "https://shop.example", fields, values, to, nonce = "n_" + Math.random().toString(36).slice(2), exp = Date.now() + 60_000, savedOrigin = origin, signer = phone.privateKey, sealFields = fields }) {
  const context = { chrome_id: "chr_1", op, origin, read_id: readId, fields: fields.map((f) => ({ field_ref: f.ref, part: f.part })), nonce, exp };
  const bytes = signingBytes(SEAL.releaseV2, context);
  const boxes = values.map((v, i) => {
    const aad = aadFor(bytes, savedOrigin, sealFields[i].ref, sealFields[i].part, i);
    return sealGen.seal(sealGen.keyPair(crypto.getRandomValues(new Uint8Array(32))), to, new TextEncoder().encode(sealGen.INFO), aad, sealGen.pad(v)).sealed;
  });
  const body = { ...context, fields: context.fields.map((f, i) => ({ ...f, seal_sha256: sealGen.sealSha256(boxes[i]) })) };
  const sig = await sign(signer, SEAL.releaseV2, body);
  return { v: 2, ...body, sig, seals: boxes.map((b) => b64u(b)) };
}

const SIGNIN_FIELDS = [{ ref: "f1", part: "username" }, { ref: "f2", part: "password" }];

async function sealedRun({ sealedFill = true, key, more = {} } = {}) {
  const c = fakeChrome({ page: SIGNIN_PAGE });
  const k = key === undefined ? await sealKeyFor() : key;
  const r = new Runner({ chrome: c, sleep, paired: () => paired, sealedFill, sealKey: () => k, ...more });
  await r.handle(step());
  return { c, r, key: k };
}

const sealedStep = (release, act = { kind: "fill", fields: SIGNIN_FIELDS }) => step({ id: release ? release.op : "act_1", op: "act", read_id: "rd_sign", act, release });

test("a sealed fill is refused secret_field while its switch is off, and with no seal key, before the page is touched", async () => {
  for (const o of [{ sealedFill: false }, { key: null }]) {
    const { c, r, key } = await sealedRun(o);
    const to = key ? key.recipientPub : (await sealKeyFor()).recipientPub;
    const release = await releaseFor({ fields: SIGNIN_FIELDS, values: ["ana_test", "pw_secret"], to });
    const before = c.calls.filter(ranInPage).length;
    assert.equal((await r.handle(sealedStep(release))).error.code, "secret_field", JSON.stringify(o));
    assert.equal(c.calls.filter(ranInPage).length, before, "nothing ran in the page");
    assert.equal(c.sealGiven, undefined);
  }
  // The guard refuses a `fields` act on any other path, as it refuses `sealed`.
  const { refuse } = await import("../src/guard.js");
  assert.equal(refuse(SIGNIN_PAGE, { kind: "fill", fields: SIGNIN_FIELDS }).code, "secret_field");
});

test("a sealed fill opens each seal here and hands the page its values once, under the send fence, then reads the page back", async () => {
  const { c, r, key } = await sealedRun();
  const release = await releaseFor({ fields: SIGNIN_FIELDS, values: ["ana_test", "pw sécret ✓"], to: key.recipientPub });
  const out = await r.handle(sealedStep(release));
  assert.equal(out.error, undefined, JSON.stringify(out.error));
  assert.ok(out.page, "the page is read back");
  assert.deepEqual(c.sealGiven.slice(0, 3), [[{ ref: "f1", part: "username", value: "ana_test" }, { ref: "f2", part: "password", value: "pw sécret ✓" }], "rd_sign", "https://shop.example"]);
  // With them, the run's marks (sealmarks.js): a key of the run's own, each value's digest under it, no value.
  const marks = c.sealGiven[3];
  assert.match(marks.key, /^[0-9a-f]{64}$/);
  for (const v of ["ana_test", "pw sécret ✓", "pw sécret ✓".replace(/\s+/g, " ")]) assert.ok(marks.digests.includes(await digestOf(marks.key, v)), v);
  assert.ok(marks.rolls.some(([n]) => n === "ana_test".length));
  assert.ok(!JSON.stringify(marks).includes("ana_test") && !JSON.stringify(marks).includes("sécret"));
  // The read back, and every later read, hands the page the same marks, so a next page masks a filled value too.
  assert.deepEqual(c.marksKept, [marks], "the read back after the fill");
  await r.handle(step({ id: "read_2", op: "read" }));
  assert.deepEqual(c.marksKept, [marks, marks], "a later read");
  assert.deepEqual(c.sealArgs[0].map((e) => e.value), ["", ""], "what this worker held of the values is dropped once the page has them");
  const fenced = c.calls.findIndex((x) => x[0] === "dnr");
  assert.ok(fenced >= 0 && fenced < c.calls.findIndex((x) => x[0] === "page" && x[1] === "fillSealed"), "the send fence is up first");
  const said = JSON.stringify([out, c.calls.filter((x) => x[1] !== "fillSealed"), r.state()]);
  for (const v of ["ana_test", "pw sécret"]) assert.ok(!said.includes(v), v + " is in no answer, call or state");
  // The same release again: its nonce was taken.
  assert.equal((await r.handle(sealedStep(release))).error.code, "seal_invalid");
});

test("a sealed fill is pictured first only when planque's step marks shots, and the fill goes ahead either way", async () => {
  for (const shotsField of [true, undefined, false]) {
    const events = [];
    const shots = { capture: async () => (events.push("capture"), { png: "data:image/png;base64,AAAA" }), send: async () => (events.push("send"), "sent") };
    const { c, r, key } = await sealedRun({ more: { shots } });
    const release = await releaseFor({ fields: SIGNIN_FIELDS, values: ["ana_test", "pw_secret"], to: key.recipientPub });
    const s = step({ id: release.op, op: "act", read_id: "rd_sign", act: { kind: "fill", fields: SIGNIN_FIELDS }, release });
    if (shotsField !== undefined) s.shots = shotsField;
    const out = await r.handle(s);
    assert.equal(out.error, undefined, JSON.stringify(out.error));
    assert.ok(c.sealGiven, "the fill happened");
    assert.deepEqual(events, shotsField === true ? ["capture", "send"] : [], `shots ${JSON.stringify(shotsField)}`);
  }
});

test("a sealed fill is refused when the tab, the release, the fields or the seals aren't what the phone signed", async () => {
  const cases = [
    ["released for another origin of the run's sites", { origin: "https://www.shop.example" }, "seal_origin"],
    ["the tab moved to another origin of the run's sites", { moveTo: "https://www.shop.example/" }, "seal_origin"],
    ["signed by another key", { signer: (await newKeyPair()).privateKey }, "seal_invalid"],
    ["for another step", { op: "act_2" }, "seal_invalid", (rel) => sealedStep({ ...rel, op: "act_1" })],
    ["for another read", { readId: "rd_other" }, "seal_invalid"],
    ["expired", { exp: Date.now() - 1 }, "seal_invalid"],
    ["too far ahead", { exp: Date.now() + 10 * 60_000 }, "seal_invalid"],
    ["a seal made for another field", { sealFields: [{ ref: "f2", part: "username" }, { ref: "f2", part: "password" }] }, "seal_invalid"],
    ["a seal for another saved origin", { savedOrigin: "https://other.example" }, "seal_invalid"],
  ];
  for (const [name, o, code, stepOf] of cases) {
    const { c, r, key } = await sealedRun();
    const release = await releaseFor({ fields: SIGNIN_FIELDS, values: ["ana_test", "pw_secret"], to: key.recipientPub, ...o });
    if (o.moveTo) c.tabsMap.set([...c.tabsMap.keys()][0], o.moveTo);
    const out = await r.handle(stepOf ? stepOf(release) : sealedStep(release));
    assert.equal(out.error && out.error.code, code, name);
    assert.equal(c.sealGiven, undefined, name + ": nothing reached the page");
  }
  // The step's fields aren't the release's (swapped parts), and a sealed key that isn't this pairing's.
  {
    const { c, r, key } = await sealedRun();
    const release = await releaseFor({ fields: SIGNIN_FIELDS, values: ["ana_test", "pw_secret"], to: key.recipientPub });
    const out = await r.handle(sealedStep(release, { kind: "fill", fields: [{ ref: "f1", part: "password" }, { ref: "f2", part: "username" }] }));
    assert.equal(out.error.code, "seal_invalid");
    assert.equal(c.sealGiven, undefined);
  }
  {
    const { c, r } = await sealedRun();
    const release = await releaseFor({ fields: SIGNIN_FIELDS, values: ["ana_test", "pw_secret"], to: (await sealKeyFor()).recipientPub });
    assert.equal((await r.handle(sealedStep(release))).error.code, "seal_invalid", "sealed to another key");
    assert.equal(c.sealGiven, undefined);
  }
});

test("a sealed fill goes only into a field its part fits, in the read; the page's refusal and a send it tried come back", async () => {
  {
    const { c, r, key } = await sealedRun();
    const fields = [{ ref: "f2", part: "username" }];
    const release = await releaseFor({ fields, values: ["ana_test"], to: key.recipientPub });
    assert.equal((await r.handle(sealedStep(release, { kind: "fill", fields }))).error.code, "secret_field", "a username into a password field");
    assert.equal(c.sealGiven, undefined);
  }
  {
    const { c, r, key } = await sealedRun();
    const fields = [{ ref: "f9", part: "password" }];
    const release = await releaseFor({ fields, values: ["pw_secret"], to: key.recipientPub });
    assert.equal((await r.handle(sealedStep(release, { kind: "fill", fields }))).error.code, "ref_unknown");
    assert.equal(c.sealGiven, undefined);
  }
  {
    const { c, r, key } = await sealedRun();
    c.sealAnswer = { ok: false, code: "seal_origin" };
    const release = await releaseFor({ fields: SIGNIN_FIELDS, values: ["ana_test", "pw_secret"], to: key.recipientPub });
    assert.equal((await r.handle(sealedStep(release))).error.code, "seal_origin");
    assert.deepEqual(c.sealArgs[0].map((e) => e.value), ["", ""]);
  }
  {
    const { c, r, key } = await sealedRun();
    c.blocked = [{ url: "https://shop.example/track", method: "POST", type: "xmlhttprequest", error: "net::ERR_BLOCKED_BY_CLIENT", tabId: 100 }];
    const release = await releaseFor({ fields: SIGNIN_FIELDS, values: ["ana_test", "pw_secret"], to: key.recipientPub });
    assert.equal((await r.handle(sealedStep(release))).error.code, "sent_data");
  }
});

test("a sealed release's nonce is kept where a stopped worker finds it again", async () => {
  const kept = { list: [], get: async () => kept.list, set: async (l) => (kept.list = l) };
  const key = await sealKeyFor();
  const release = await releaseFor({ fields: SIGNIN_FIELDS, values: ["ana_test", "pw_secret"], to: key.recipientPub });
  const first = await sealedRun({ key, more: { sealNonces: new Nonces(Date.now, kept) } });
  assert.equal((await first.r.handle(sealedStep(release))).error, undefined);
  const again = await sealedRun({ key, more: { sealNonces: new Nonces(Date.now, kept) } });
  assert.equal((await again.r.handle(sealedStep(release))).error.code, "seal_invalid", "a new worker refuses it too");
});

test("a sealed fill holds to the person's use of the tab: their tab moved, or a field they filled, opens nothing and spends no nonce", async () => {
  // In the person's own tab, joined: a page the run's work never reached there is theirs.
  {
    const key = await sealKeyFor();
    const j = await joining({ page: SIGNIN_PAGE, more: { sealedFill: true, sealKey: () => key, now: Date.now } });
    assert.ok((await j.r.handle(started())).page);
    const release = await releaseFor({ fields: SIGNIN_FIELDS, values: ["ana_test", "pw_secret"], to: key.recipientPub });
    const fill = () => j.r.handle(started({ id: "act_1", op: "act", read_id: "rd_sign", act: { kind: "fill", fields: SIGNIN_FIELDS }, release }));
    j.c.tabsMap.set(THEIRS, "https://shop.example/theirs");
    assert.equal((await fill()).error.code, "page_changed");
    assert.equal(j.c.sealGiven, undefined, "nothing reached the page");
    j.c.tabsMap.set(THEIRS, "https://shop.example/");
    assert.equal((await fill()).error, undefined, "the same release still fills: its nonce wasn't spent");
    assert.deepEqual(j.c.sealGiven[0].map((e) => e.value), ["ana_test", "pw_secret"]);
  }
  // A run that went on by itself after the person used its tab never touches a field they filled.
  {
    const { c, r, key } = await sealedRun();
    const release = await releaseFor({ fields: SIGNIN_FIELDS, values: ["ana_test", "pw_secret"], to: key.recipientPub });
    const run = r.runs.get("run_1");
    run.wentOn = { fields: new Set(["f2"]), next: false };
    assert.equal((await r.handle(sealedStep(release))).error.code, "paused_by_owner");
    assert.equal(run.paused, "owner");
    assert.equal(c.sealGiven, undefined, "nothing reached the page");
    run.wentOn = null;
    run.paused = null;
    assert.equal((await r.handle(sealedStep(release))).error, undefined, "its nonce wasn't spent");
  }
});

test("a page a sealed fill typed into is remembered: a back to it reads as after a hand-over", async () => {
  const { r, key } = await sealedRun();
  const release = await releaseFor({ fields: SIGNIN_FIELDS, values: ["ana_test", "pw_secret"], to: key.recipientPub });
  assert.equal((await r.handle(sealedStep(release))).error, undefined);
  assert.deepEqual([...r.runs.get("run_1").filledPages], ["https://shop.example/"]);
});

// Global Privacy Control (docs/chrome.md, "Asking sites not to sell or share"): with the person's yes, read once at the run's
// start, every request of the run's own tabs carries Sec-GPC: 1, and the page's navigator.globalPrivacyControl reads true; both
// go when the tab goes back to the person or the run ends, and no other tab ever has either.
function gpcSpy(c) {
  const ran = [];
  const run = c.scripting.executeScript;
  c.scripting.executeScript = async (o) => {
    if (o.func && /PrivacyControl/.test(o.func.name)) ran.push([o.func.name, o.target.tabId, o.world, !!o.injectImmediately]);
    return run(o);
  };
  return ran;
}
const gpcRules = (c) => c.calls.filter((x) => x[0] === "dnr").flatMap((x) => (x[1].addRules || []).filter((r) => r.action.type === "modifyHeaders" && r.action.requestHeaders.some((h) => h.header === "sec-gpc")));

test("with the person's yes, every request of a run's tab carries Sec-GPC: 1 beside the agent's User-Agent, and its page reads globalPrivacyControl", async () => {
  const c = fakeChrome();
  const ran = gpcSpy(c);
  let asked = 0;
  const r = runner(c, { userAgent: "Mozilla/5.0 (Macintosh) Chrome/131.0", askNoSale: async () => (asked++, true) });
  await r.handle(step());
  const tab = [...c.tabsMap.keys()][0];
  const [, rules] = c.calls.find((x) => x[0] === "dnr");
  const headers = rules.addRules.filter((x) => x.action.type === "modifyHeaders");
  assert.equal(headers.length, 1, "the tab's one header rule carries both");
  assert.deepEqual(headers[0].action.requestHeaders, [
    { header: "user-agent", operation: "set", value: "Mozilla/5.0 (Macintosh) Chrome/131.0 KIFF-User/1 (+https://agent.kiff.dev)" },
    { header: "sec-gpc", operation: "set", value: "1" },
  ]);
  assert.deepEqual(headers[0].condition.tabIds, [tab], "the run's tab only");
  assert.ok(headers[0].condition.resourceTypes.includes("main_frame"), "from the tab's first request, its page included");
  const fenced = c.calls.findIndex((x) => x[0] === "dnr");
  const loaded = c.calls.findIndex((x) => x[0] === "tabs.update" && x[2].url === "https://shop.example/");
  assert.ok(fenced < loaded, "set before the run's page loads");
  // The tab's page gets the property, in the page's own world, as early as the dialog guard (and so does each document the
  // run's own work commits there: the same call, `guardDialogs`).
  assert.ok(ran.some(([name, t, world, early]) => name === "installPrivacyControl" && t === tab && world === "MAIN" && early), JSON.stringify(ran));
  // A pop-up the run's page opens on its sites is fenced with it too, and the yes isn't read again.
  c.listeners.created({ sourceTabId: tab, tabId: 556, url: "https://shop.example/help" });
  await new Promise((x) => setTimeout(x, 5));
  assert.deepEqual(gpcRules(c).map((x) => x.condition.tabIds[0]).sort(), [tab, 556].sort());
  assert.equal(asked, 1, "read once for the run");
  await r.stop("run_1");
});

test("no yes, an answer that isn't true, a failed read: no Sec-GPC rule and no property, the agent's User-Agent as ever", async () => {
  for (const [why, askNoSale] of [["no yes", async () => false], ["not true", async () => "true"], ["a failed read", async () => { throw new Error("offline"); }], ["no reader", undefined]]) {
    const c = fakeChrome();
    const ran = gpcSpy(c);
    const r = runner(c, askNoSale ? { askNoSale } : {});
    await r.handle(step());
    assert.deepEqual(gpcRules(c), [], why);
    assert.deepEqual(ran, [], why);
    const ua = c.calls.find((x) => x[0] === "dnr")[1].addRules.filter((x) => x.action.type === "modifyHeaders");
    assert.deepEqual(ua[0].action.requestHeaders.map((h) => h.header), ["user-agent"], why);
    await r.stop("run_1");
  }
});

test("a tab the person takes back loses Sec-GPC and the property at once; a tab of theirs beside the run never has either", async () => {
  const c = fakeChrome();
  const ran = gpcSpy(c);
  const r = runner(c, { askNoSale: async () => true });
  await r.handle(step());
  const tab = [...c.tabsMap.keys()][0];
  const [, rules] = c.calls.find((x) => x[0] === "dnr");
  const gpcRule = rules.addRules.find((x) => x.action.type === "modifyHeaders").id;
  // A tab of the person's, opened beside the run: no rule names it.
  c.tabsMap.set(777, "https://shop.example/mine");
  c.listeners.committed({ tabId: 777, frameId: 0, url: "https://shop.example/mine", documentId: "dm" });
  await new Promise((x) => setTimeout(x, 0));
  assert.ok(gpcRules(c).every((x) => !x.condition.tabIds.includes(777)), "never the person's own tab");
  assert.ok(!ran.some(([, t]) => t === 777), "nor its page");
  // The person's own Back in the run's tab: it's theirs now. Its rule goes, so its next request carries no Sec-GPC, and the
  // property comes off the page it shows.
  c.listeners.committed({ tabId: tab, frameId: 0, url: "https://shop.example/", transitionType: "link", transitionQualifiers: ["forward_back"] });
  await new Promise((x) => setTimeout(x, 0));
  const removed = c.calls.filter((x) => x[0] === "dnr" && (x[1].removeRuleIds || []).includes(gpcRule));
  assert.ok(removed.length >= 1, "the tab's header rule is removed with its fence");
  assert.ok(ran.some(([name, t, world]) => name === "removePrivacyControl" && t === tab && world === "MAIN"), JSON.stringify(ran));
  // Its later pages are the person's: no property goes in again.
  const before = ran.filter(([name]) => name === "installPrivacyControl").length;
  c.listeners.committed({ tabId: tab, frameId: 0, url: "https://shop.example/next", documentId: "d9" });
  await new Promise((x) => setTimeout(x, 0));
  assert.equal(ran.filter(([name]) => name === "installPrivacyControl").length, before);
  await r.stop("run_1");
});

test("when the run ends, its tabs' Sec-GPC rules go with their fences and the property comes off their pages", async () => {
  const c = fakeChrome();
  const ran = gpcSpy(c);
  const r = runner(c, { askNoSale: async () => true });
  await r.handle(step());
  const tab = [...c.tabsMap.keys()][0];
  const gpcRule = gpcRules(c)[0].id;
  await r.stop("run_1");
  assert.ok(c.calls.some((x) => x[0] === "dnr" && (x[1].removeRuleIds || []).includes(gpcRule)), "removed with the fence");
  assert.ok(ran.some(([name, t]) => name === "removePrivacyControl" && t === tab));
});

test("a held form's own request, let through above the tab's rules, still carries Sec-GPC with the person's yes", async () => {
  const c = fakeChrome();
  const { r, read } = await formRun(c, { askNoSale: async () => true });
  c.requests = [OWN_SEARCH];
  const out = await r.handle(fencedAct(read, { kind: "click", ref: "c2", submits: true, label: "Send", form: SEARCH }));
  assert.equal(out.error, undefined, JSON.stringify(out.error));
  const [up] = holdUps(c);
  const header = up[1].addRules[2];
  assert.deepEqual(header.action.requestHeaders.map((h) => [h.header, h.header === "sec-gpc" ? h.value : "…"]), [["user-agent", "…"], ["sec-gpc", "1"]]);
  await r.stop("run_1");
});

test("a held form's own request carries no Sec-GPC without the person's yes", async () => {
  for (const [why, askNoSale] of [["no yes", async () => false], ["a failed read", async () => { throw new Error("offline"); }]]) {
    const c = fakeChrome();
    const { r, read } = await formRun(c, { askNoSale });
    c.requests = [OWN_SEARCH];
    const out = await r.handle(fencedAct(read, { kind: "click", ref: "c2", submits: true, label: "Send", form: SEARCH }));
    assert.equal(out.error, undefined, JSON.stringify(out.error));
    const [up] = holdUps(c);
    assert.deepEqual(up[1].addRules[2].action.requestHeaders.map((h) => h.header), ["user-agent"], why);
    await r.stop("run_1");
  }
});

test("two tabs fenced before the yes is read share the one read", async () => {
  const c = fakeChrome();
  let asked = 0;
  let answer;
  const r = runner(c, { askNoSale: () => (asked++, new Promise((x) => { answer = x; })) });
  const run = { gpc: null };
  const first = r.gpcOf(run);
  const second = r.gpcOf(run);
  await new Promise((x) => setTimeout(x, 0));
  answer(true);
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.equal(asked, 1, "read once for the run");
  assert.equal(run.gpc, true);
  // A read that fails is no, for both, and still read once.
  const c2 = fakeChrome();
  let asked2 = 0;
  const r2 = runner(c2, { askNoSale: async () => { asked2++; throw new Error("offline"); } });
  const run2 = { gpc: null };
  assert.deepEqual(await Promise.all([r2.gpcOf(run2), r2.gpcOf(run2)]), [false, false]);
  assert.equal(asked2, 1);
});

test("the page's globalPrivacyControl: installed reads true, removed reads as before", () => {
  const nav = globalThis.navigator;
  assert.ok(nav, "this test needs a navigator");
  const had = Object.getOwnPropertyDescriptor(nav, "globalPrivacyControl");
  assert.equal(had, undefined, "no own property to begin with");
  const before = nav.globalPrivacyControl;
  try {
    installPrivacyControl();
    assert.equal(nav.globalPrivacyControl, true);
    removePrivacyControl();
    assert.equal(Object.getOwnPropertyDescriptor(nav, "globalPrivacyControl"), undefined, "the extension's own property is gone");
    assert.equal(nav.globalPrivacyControl, before);
    // Removing when none was set changes nothing.
    removePrivacyControl();
    assert.equal(nav.globalPrivacyControl, before);
  } finally {
    if (Object.getOwnPropertyDescriptor(nav, "globalPrivacyControl")) delete nav.globalPrivacyControl;
  }
});

test("a site's refusal keeps its reason for the side panel, only one of the four", async () => {
  const { siteRefusedWhy } = await import("../src/runner.js");
  for (const why of ["captcha", "bot_check", "denied", "empty"]) assert.equal(siteRefusedWhy({ code: "site_refused", why }), why);
  assert.equal(siteRefusedWhy({ code: "site_refused", why: "toString" }), undefined, "never a name off the object's prototype");
  assert.equal(siteRefusedWhy({ code: "site_refused", why: "other" }), undefined);
  assert.equal(siteRefusedWhy({ code: "page_changed", why: "captcha" }), undefined, "only a site's refusal");
  assert.equal(siteRefusedWhy(undefined), undefined);
});

// The owner's full scope (docs/chrome.md, "Full scope"): the phone's v2 signature over the named sites and their kinds of write.
const signedFull = async (named, grant = "g_1") => ({ v: 2, scope: "full", sites: named, sig: await sign(phone.privateKey, LABEL.sitesV2, { chrome_id: "chr_1", grant, scope: "full", sites: named }) });
const NAMED = [{ site: "mail.google.com", acts: [] }, { site: "shop.example", acts: ["submit"] }];

test("a full-scope run opens any public site, never a sign-in page, and a named-only one only where the Card names it", async () => {
  const c = fakeChrome();
  const r = runner(c);
  const signed = await signedFull(NAMED);
  const full = (extra) => step({ sites: [], sites_signed: signed, url: "https://news.example/", ...extra });
  const out = await r.handle(full());
  assert.ok(!out.error, JSON.stringify(out.error));
  assert.equal(r.runs.get("run_1").full, true);
  assert.deepEqual([...r.runs.get("run_1").named], [["mail.google.com", []], ["shop.example", ["submit"]]]);
  assert.equal((await r.handle(full({ run: "run_2", url: "https://accounts.google.com/signin" }))).error.code, "site_blocked", "a sign-in page, never");
  assert.equal((await r.handle(full({ run: "run_3", url: "https://www.nhs.uk/" }))).error.code, "site_not_named", "health, unnamed");
  assert.equal((await r.handle(full({ run: "run_4", url: "https://tax.gov.example/" }))).error.code, "site_not_named", "a government label, unnamed");
  assert.equal((await r.handle(full({ run: "run_5", url: "https://drive.google.com/" }))).error.code, "site_not_named", "a person's files, unnamed");
  assert.equal((await r.handle(full({ run: "run_6", url: "https://www.paypal.com/" }))).error.code, "site_not_named", "a sensitive site, unnamed");
  assert.ok(!(await r.handle(full({ run: "run_7", url: "https://mail.google.com/mail/u/0", sites: ["mail.google.com"] }))).error, "mail, named");
  // A v2 proof that isn't the phone's runs nothing, and neither does a v1 one dressed as v2.
  assert.equal((await r.handle(full({ run: "run_8", sites_signed: { ...signed, sig: SHOP.sig } }))).error.code, "bad_step");
  assert.equal((await r.handle(full({ run: "run_9", sites_signed: { ...signed, sites: [...NAMED, { site: "bank.example", acts: [] }] } }))).error.code, "bad_step", "a site planque added");
});

test("a full-scope run's fence has no block-all: the named-only sites and labels are blocked, named ones let through, sign-in pages never", async () => {
  const c = fakeChrome();
  const r = runner(c);
  await r.handle(step({ sites: ["mail.google.com", "shop.example"], sites_signed: await signedFull(NAMED), url: "https://news.example/", sensitive_allowed: undefined }));
  const rules = c.calls.find((x) => x[0] === "dnr" && x[1].addRules)[1].addRules;
  assert.equal(rules.length, FENCE_RULES - 11 - TYPED_SLOTS, "every rule but block-all, the allowance's, the act's own and the typed values', the named-only labels' included");
  assert.ok(!rules.some((x) => x.action.type === "block" && x.priority === 1), "no block-all");
  const blocked3 = rules.filter((x) => x.priority === 3 && x.action.type === "block");
  const domains = blocked3.flatMap((x) => x.condition.requestDomains || []);
  for (const d of ["mail.google.com", "nhs.uk", "service-public.fr", "paypal.com"]) assert.ok(domains.includes(d), d + " blocked unless named");
  for (const p of [...SENSITIVE_LABELS_URLS, ...NAMED_ONLY_LABELS_URLS]) assert.ok(blocked3.some((x) => x.condition.regexFilter === p), p);
  assert.deepEqual(rules.find((x) => x.priority === 4 && x.action.type === "allow").condition.requestDomains, ["mail.google.com", "shop.example"], "the named sites, above the named-only block");
  const never = rules.find((x) => x.priority === 5 && x.condition.requestDomains).condition.requestDomains;
  for (const d of ["accounts.google.com", "kiff.dev", "dashboard.stripe.com", "chromewebstore.google.com"]) assert.ok(never.includes(d), d + " never, above any allow");
});

test("under the full scope a write runs only on a site the Card names for that kind, any fill and arrow key among them, and a link or Escape goes", async () => {
  const at = (url) => ({ read_id: "rd_x", url, fields: [{ ref: "f1", label: "Search", kind: "text" }, { ref: "f2", label: "Email", kind: "email", personal: true }], controls: [{ ref: "c1", label: "Save" }], links: [{ ref: "l1", label: "Help", url: url + "help" }] });
  const signed = await signedFull(NAMED);
  const go = async (url, act) => {
    const c = fakeChrome({ page: at(url) });
    const r = runner(c);
    const opened = await r.handle(step({ sites: [], sites_signed: signed, url }));
    assert.ok(!opened.error, url + " " + JSON.stringify(opened.error));
    const out = await r.handle(step({ sites: [], sites_signed: signed, op: "act", read_id: opened.page.read_id, act }));
    return out.error ? out.error.code : null;
  };
  assert.equal(await go("https://news.example/", { kind: "click", ref: "c1" }), "site_not_named", "a click that submits, unnamed");
  assert.equal(await go("https://news.example/", { kind: "fill", ref: "f2", value: "a@b.example", label: "Email", submits: true }), "site_not_named", "a personal field's fill, unnamed");
  assert.equal(await go("https://news.example/", { kind: "press", ref: "f1", value: "Enter", label: "Search", submits: true }), "site_not_named", "Enter, unnamed");
  assert.equal(await go("https://www.shop.example/", { kind: "click", ref: "c1" }), null, "named for submit");
  assert.notEqual(await go("https://news.example/", { kind: "click", ref: "l1" }), "site_not_named", "a link writes nothing");
  assert.equal(await go("https://news.example/", { kind: "fill", ref: "f1", value: "shoes", label: "Search" }), "site_not_named", "a plain field's fill, unnamed: the page reads it as typed");
  assert.equal(await go("https://news.example/", { kind: "press", ref: "f1", value: "ArrowDown", label: "Search" }), "site_not_named", "an arrow key, unnamed: it picks as a select does");
  assert.notEqual(await go("https://news.example/", { kind: "press", ref: "f1", value: "Escape", label: "Search" }), "site_not_named", "Escape writes nothing");
});

// The full scope's fence on a site the Card doesn't name: a full run is mostly there, so its sends, its frames to an address or a
// local name, and a sign-in on it are held as on a named one.
test("under the full scope a fenced act stops the unnamed site's own service worker too, and a send it stopped, to any host, is sent_data", async () => {
  const signed = await signedFull(NAMED);
  const page = { read_id: "rd_x", url: "https://www.news.example/", fields: [{ ref: "f1", label: "Search", kind: "text" }], controls: [], links: [] };
  const go = async (blocked) => {
    const c = fakeChrome({ page });
    const r = runner(c);
    const opened = await r.handle(step({ sites: [], sites_signed: signed, url: "https://www.news.example/" }));
    assert.ok(!opened.error, JSON.stringify(opened.error));
    const tab = r.runs.get("run_1").tab;
    c.blocked = blocked.map((d) => ({ method: "POST", error: "net::ERR_BLOCKED_BY_CLIENT", ...d, tabId: d.tabId === "tab" ? tab : d.tabId }));
    const out = await r.handle(step({ sites: [], sites_signed: signed, op: "act", read_id: opened.page.read_id, act: { kind: "press", ref: "f1", value: "Escape" } }));
    return { c, code: out.error ? out.error.code : null };
  };
  const { c } = await go([]);
  const worker = c.calls.filter((x) => x[0] === "dnr" && x[1].addRules).flatMap((x) => x[1].addRules).find((x) => x.priority === 10 && x.action.type === "block" && (x.condition.tabIds || []).includes(-1));
  assert.ok(worker, "a worker rule while the act runs");
  assert.ok(worker.condition.initiatorDomains.includes("news.example"), "the unnamed site's own workers: " + JSON.stringify(worker.condition.initiatorDomains));
  assert.equal((await go([{ url: "https://www.news.example/api/save", tabId: "tab" }])).code, "sent_data", "the page's own send on an unnamed site");
  assert.equal((await go([{ url: "https://collect.elsewhere.example/b", tabId: "tab" }])).code, "sent_data", "a send to any host, under the full scope");
  assert.equal((await go([{ url: "https://api.news.example/sync", tabId: -1, initiator: "https://www.news.example" }])).code, "sent_data", "the unnamed site's worker");
  assert.equal((await go([{ url: "https://api.other.example/sync", tabId: -1, initiator: "https://other.example" }])).code, null, "another site's worker that something else blocked is none of the act's");
  assert.equal((await go([{ url: "https://www.news.example/x", method: "GET", tabId: "tab" }])).code, null, "a read is no send");
});

test("under the full scope a frame's own service worker is stopped too, and with no page to read every worker's is", async () => {
  const signed = await signedFull(NAMED);
  const page = { read_id: "rd_x", url: "https://www.news.example/", fields: [{ ref: "f1", label: "Search", kind: "text" }], controls: [], links: [] };
  const go = async (setup, blocked = []) => {
    const c = fakeChrome({ page });
    const r = runner(c);
    const opened = await r.handle(step({ sites: [], sites_signed: signed, url: "https://www.news.example/" }));
    assert.ok(!opened.error, JSON.stringify(opened.error));
    const tab = r.runs.get("run_1").tab;
    setup(c, r.runs.get("run_1"), tab);
    c.blocked = blocked.map((d) => ({ method: "POST", error: "net::ERR_BLOCKED_BY_CLIENT", ...d }));
    const out = await r.handle(step({ sites: [], sites_signed: signed, op: "act", read_id: opened.page.read_id, act: { kind: "press", ref: "f1", value: "Escape" } }));
    const worker = c.calls.filter((x) => x[0] === "dnr" && x[1].addRules).flatMap((x) => x[1].addRules).find((x) => x.priority === 10 && x.action.type === "block" && (x.condition.tabIds || []).includes(-1));
    return { worker, code: out.error ? out.error.code : null };
  };
  const framed = (c) => {
    c.webNavigation.getAllFrames = async () => [{ frameId: 0, url: "https://www.news.example/" }, { frameId: 4, url: "https://widget.chat.example/box" }];
  };
  const { worker } = await go(framed);
  assert.ok(worker.condition.initiatorDomains.includes("chat.example"), "a frame's site: " + JSON.stringify(worker.condition.initiatorDomains));
  assert.ok(worker.condition.initiatorDomains.includes("news.example"), "the tab's site still");
  assert.equal((await go(framed, [{ url: "https://api.chat.example/send", tabId: -1, initiator: "https://widget.chat.example" }])).code, "sent_data", "the frame's worker");
  // No page to read: the tab's address gone, its trail empty, its frames unknown. Every worker's sends stop while the act runs.
  const blind = await go((c, run, tab) => {
    c.tabs.get = async () => {
      throw new Error("No tab with id");
    };
    run.trail.set(tab, []);
  });
  assert.ok(blind.worker, "a worker rule with no page read");
  assert.equal(blind.worker.condition.initiatorDomains, undefined, "every worker's: " + JSON.stringify(blind.worker.condition));
  assert.deepEqual(blind.worker.condition.tabIds, [-1]);
});

test("under the full scope a frame the page adds while the act runs joins the stopped workers, and its worker's stopped send is sent_data", async () => {
  const signed = await signedFull(NAMED);
  const page = { read_id: "rd_x", url: "https://www.news.example/", fields: [{ ref: "f1", label: "Search", kind: "text" }], controls: [], links: [] };
  const go = async (blocked = [], refuse = false) => {
    const c = fakeChrome({ page });
    const r = runner(c);
    const opened = await r.handle(step({ sites: [], sites_signed: signed, url: "https://www.news.example/" }));
    assert.ok(!opened.error, JSON.stringify(opened.error));
    if (refuse) {
      // Chrome refuses the wider worker rule (a rule limit, say): only the watch's change, one rule replaced.
      const up = c.declarativeNetRequest.updateSessionRules;
      c.declarativeNetRequest.updateSessionRules = async (o) => {
        if (o.addRules && o.removeRuleIds.length === 1) {
          // Chrome answers after the act's own steps have run: the act waits for it (settled), never reading too soon.
          await new Promise((s) => setTimeout(s, 30));
          throw new Error("Rule limit exceeded");
        }
        return up(o);
      };
    }
    c.framesDuringAct = ["https://box.late.example/frame"];
    c.blocked = blocked.map((d) => ({ method: "POST", error: "net::ERR_BLOCKED_BY_CLIENT", ...d }));
    const out = await r.handle(step({ sites: [], sites_signed: signed, op: "act", read_id: opened.page.read_id, act: { kind: "press", ref: "f1", value: "Escape" } }));
    const workerRules = c.calls.filter((x) => x[0] === "dnr" && x[1].addRules).flatMap((x) => x[1].addRules).filter((x) => x.priority === 10 && x.action.type === "block" && (x.condition.tabIds || []).includes(-1));
    return { c, r, workerRules, code: out.error ? out.error.code : null };
  };
  const { workerRules, r, c } = await go();
  const last = workerRules[workerRules.length - 1];
  assert.ok(workerRules.length >= 2, "the worker rule was replaced while the act ran");
  assert.equal(last.id, workerRules[0].id, "the same rule, replaced");
  assert.ok(last.condition.initiatorDomains.includes("late.example"), "the late frame's site: " + JSON.stringify(last.condition.initiatorDomains));
  assert.ok(last.condition.initiatorDomains.includes("news.example"), "the tab's site still");
  // Held after the act, with no other tab of the person's on those sites: the workers' rule and its watch hold too, so a frame
  // the page adds then joins the stopped workers.
  assert.equal(r.frameWatch && r.frameWatch.size, 1, "the watch holds with the fence");
  let before = c.calls.length;
  c.listeners.before({ tabId: r.runs.get("run_1").tab, frameId: 9, url: "https://after.example/" });
  await new Promise((s) => setTimeout(s, 0));
  const joined = c.calls.slice(before).filter((x) => x[0] === "dnr" && x[1].addRules).flatMap((x) => x[1].addRules);
  assert.ok(joined.some((x) => x.id === last.id && x.condition.initiatorDomains.includes("after.example")), "a frame added after the act joins while the fence holds");
  // The next step lifts it, and the watch with it: a frame then changes nothing.
  assert.equal((await r.handle(step({ sites: [], sites_signed: signed, id: "op2", op: "read" }))).error, undefined);
  assert.ok(!(r.frameWatch && r.frameWatch.size), "the watch ends with the fence");
  before = c.calls.length;
  c.listeners.before({ tabId: r.runs.get("run_1").tab, frameId: 9, url: "https://later.example/" });
  await new Promise((s) => setTimeout(s, 0));
  assert.ok(!c.calls.slice(before).some((x) => x[0] === "dnr" && x[1].addRules), "no rule once it's lifted");
  assert.equal((await go([{ url: "https://api.late.example/collect", tabId: -1, initiator: "https://box.late.example" }])).code, "sent_data", "the late frame's worker");
  // Chrome refusing the wider rule fails the act closed: nothing was seen sent, and still sent_data.
  assert.equal((await go([], true)).code, "sent_data", "a refused rule change");
  assert.equal((await go()).code, null, "the same act, the change taken, nothing sent");
});

test("an IP address or a local name is blocked by Chrome's own rule in every scope, frames included, as refuseURL refuses it", async () => {
  const signed = await signedFull(NAMED);
  for (const opening of [step(), step({ sites: [], sites_signed: signed, url: "https://news.example/" })]) {
    const c = fakeChrome();
    const r = runner(c);
    assert.ok(!(await r.handle(opening)).error);
    const rules = c.calls.find((x) => x[0] === "dnr" && x[1].addRules)[1].addRules;
    for (const p of ADDRESS_URLS) {
      const rule = rules.find((x) => x.condition.regexFilter === p);
      assert.ok(rule, (opening.sites_signed.v === 2 ? "full" : "listed") + ": the address rule " + p);
      assert.equal(rule.action.type, "block");
      assert.equal(rule.priority, 5, "above any allow, the named sites' included");
      assert.deepEqual(rule.condition.resourceTypes, ["main_frame", "sub_frame"], "a router in a frame too");
    }
  }
  const re = { test: (u) => ADDRESS_URLS.some((p) => new RegExp(p).test(u)) };
  for (const url of ["https://192.168.1.1/", "https://10.0.0.1:8443/admin", "https://[::1]/", "https://[fe80::1]:8443/", "https://router.lan/",
    "https://nas.home.arpa/", "https://printer.local./", "https://localhost/", "https://intranet/", "https://box.corp:8080/x", "https://a.internal/?q=1",
    "https://shop.example/", "https://lan.example/", "https://example.com/192.168.1.1", "https://example.com/?h=router.lan", "https://www.news.example:8443/",
    "https://local.example/", "https://x.co.uk/", "chrome-extension://abcdefghijklmnop/page.html", "chrome-extension://router/x"]) {
    assert.equal(re.test(url), (refuseURL(url, ["shop.example"], [], true) || {}).code === "address_private", url);
  }
  // A page sent to plain http (a redirect) is held the same; an extension's own page never is.
  for (const url of ["http://192.168.1.1/", "http://router.lan/admin"]) assert.ok(re.test(url), url);
});

test("under the full scope a session cookie on an unnamed site the run's tab went to holds the run for Resume", async () => {
  const signed = await signedFull(NAMED);
  const q = await quietRun({ open: { sites: [], sites_signed: signed, url: "https://shop.example/" } });
  q.run().trail.set(q.tab, [...(q.run().trail.get(q.tab) || []), "https://www.news.example/account"]);
  q.r.ownerInput(q.tab);
  await q.settle();
  q.r.cookieChanged({ removed: false, cookie: { name: "sid", domain: ".news.example", httpOnly: true } });
  await q.tick();
  assert.equal(q.run().paused, "owner");
  assert.equal(q.run().touch.hold, "signed_in");
  // A site the tab never went to holds nothing.
  const other = await quietRun({ open: { sites: [], sites_signed: signed, url: "https://shop.example/" } });
  other.r.ownerInput(other.tab);
  await other.settle();
  other.r.cookieChanged({ removed: false, cookie: { name: "sid", domain: ".elsewhere.example", httpOnly: true } });
  await other.tick();
  assert.ok(wentOnItself(other.run()));
});

test("writeKind reads a write from the page alone, as planque's stepAct does: every fill, select, check and key but Escape writes", async () => {
  const { writeKind } = await import("../src/guard.js");
  const page = { fields: [{ ref: "f1", kind: "text" }, { ref: "f2", kind: "email", personal: true }], controls: [{ ref: "c1" }], links: [{ ref: "l1" }] };
  const signIn = { ...page, fields: [...page.fields, { ref: "p1", kind: "password" }] };
  assert.equal(writeKind(page, { kind: "click", ref: "c1" }), "submit");
  assert.equal(writeKind(signIn, { kind: "click", ref: "c1" }), "sign_in", "a click on a page with a password field");
  assert.equal(writeKind(page, { kind: "click", ref: "l1" }), "");
  assert.equal(writeKind(page, { kind: "press", ref: "f1", value: "Enter" }), "submit");
  assert.equal(writeKind(signIn, { kind: "press", ref: "f1", value: "Enter" }), "sign_in");
  assert.equal(writeKind(page, { kind: "press", ref: "f1", value: "Escape" }), "");
  assert.equal(writeKind(page, { kind: "fill", ref: "f2", value: "a@b.example" }), "submit", "a personal field");
  assert.equal(writeKind(page, { kind: "fill", ref: "f1", value: "shoes" }), "submit", "any fill: a page's script reads it as typed");
  assert.equal(writeKind(signIn, { kind: "fill", ref: "f1", value: "shoes" }), "sign_in", "any fill on a page with a password field");
  assert.equal(writeKind(signIn, { kind: "fill", ref: "f2", value: "a@b.example" }), "submit", "a personal field, whatever the page");
  assert.equal(writeKind(page, { kind: "fill", ref: "f1", value: "shoes\n", keys: true }), "submit", "a line typed into a one-line field");
  assert.equal(writeKind(signIn, { kind: "fill", ref: "p1", value: "x" }), "sign_in");
  assert.equal(writeKind(page, { kind: "fill", ref: "gone", value: "x" }), "submit", "a field the read doesn't have");
  for (const key of ["ArrowDown", "ArrowUp"]) {
    assert.equal(writeKind(page, { kind: "press", ref: "f1", value: key }), "submit", key + ": it picks as a select does");
    assert.equal(writeKind(signIn, { kind: "press", ref: "f1", value: key }), "sign_in", key);
  }
  for (const kind of ["select", "check"]) {
    assert.equal(writeKind(page, { kind, ref: "f1" }), "submit", kind + ": the page reads the choice on change");
    assert.equal(writeKind(signIn, { kind, ref: "f1" }), "sign_in", kind);
  }
  for (const kind of ["scroll", "back"]) assert.equal(writeKind(page, { kind, ref: "f1" }), "", kind);
});

test("under the full scope the phone's sealed fill signs in only on a site the Card names for signing in", async () => {
  for (const [named, want] of [[[{ site: "shop.example", acts: ["submit"] }], "site_not_named"], [[{ site: "shop.example", acts: ["sign_in"] }], undefined]]) {
    const c = fakeChrome({ page: SIGNIN_PAGE });
    const key = await sealKeyFor();
    const r = new Runner({ chrome: c, sleep, paired: () => paired, sealedFill: true, sealKey: () => key });
    const signed = await signedFull(named);
    assert.ok(!(await r.handle(step({ sites: [], sites_signed: signed }))).error);
    const release = await releaseFor({ fields: SIGNIN_FIELDS, values: ["ana_test", "pw_secret"], to: key.recipientPub });
    const before = c.calls.filter(ranInPage).length;
    const out = await r.handle({ ...sealedStep(release), sites: [], sites_signed: signed });
    assert.equal(out.error && out.error.code, want, JSON.stringify(named));
    if (want) {
      assert.equal(c.calls.filter(ranInPage).length, before, "nothing ran in the page");
      assert.equal(c.sealGiven, undefined, "no seal was opened");
    }
  }
});

test("the person's own submit held under the fence is answered only once the fence lifts, however late, never at once", async () => {
  let lift;
  const told = [];
  const runner = {
    ownerInput: (tab, info) => told.push([tab, info]),
    lifted: (tab) => (told.push(["lifted", tab]), new Promise((r) => (lift = r))),
  };
  const replies = [];
  const tab = { tab: { id: 7 } };
  const at = 1765670400000.5;
  assert.equal(ownerInputMessage(runner, { type: "owner_input", held: true, at }, tab, (ok) => replies.push(ok)), true, "the reply comes later");
  assert.deepEqual(told, [[7, { secret: false, personal: false, field: null, at }], ["lifted", 7]], "the touch is told first, with its time");
  // The fence is still held: several turns of the loop later, page.js has had no answer, so the submit isn't sent into it.
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(replies, [], "no answer while the fence is held");
  lift();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(replies, [true], "answered once it lifts");

  // A lift that fails still answers, so the person's submit isn't lost; a plain touch, or one from no tab, waits on nothing.
  const failing = { ownerInput: () => {}, lifted: () => Promise.reject(new Error("gone")) };
  const after = [];
  assert.equal(ownerInputMessage(failing, { type: "owner_input", held: true }, tab, (ok) => after.push(ok)), true);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(after, [false]);
  let asked = 0;
  const plain = { ownerInput: () => {}, lifted: () => (asked++, Promise.resolve()) };
  assert.equal(ownerInputMessage(plain, { type: "owner_input", secret: true }, tab, () => assert.fail("no answer")), undefined);
  assert.equal(ownerInputMessage(plain, { type: "owner_input", held: true }, {}, () => assert.fail("no answer")), undefined);
  assert.equal(asked, 0);
  // sw.js hands every owner_input to it.
  const sw = readFileSync(new URL("../src/sw.js", import.meta.url), "utf8");
  assert.match(sw, /m\.type === "owner_input"\)\s*return ownerInputMessage\(runner, m, sender, \w+\)/);
});

// What a fill types leaves its tab only for the site it was typed on, or a site a step's form names (docs/chrome.md, "What a fill
// typed"): one rule per value, set before the value is typed, that blocks any request of the tab whose address carries it, as typed
// or encoded once or twice. A fence set up again keeps it, and a rule Chrome won't take refuses the fill, which types nothing.
test("what's typed is held when it's a person's detail: by the field, in a form or in none, or by a form whose mark says its site alone", () => {
  const free = (field) => typedFree({ fields: [{ ref: "f1", label: "x", ...field }] }, { kind: "fill", ref: "f1" });
  assert.equal(free({ kind: "email", personal: true }), false, "an email field in no form");
  assert.equal(free({ kind: "text", form: { host: "https://shop.example", holds: ["address", "other"] } }), false, "an unmarked line of a checkout");
  assert.equal(free({ kind: "text", form: { host: "https://shop.example" } }), false, "a form whose mark says its site alone, no kinds read");
  assert.equal(free({ kind: "text", form: { host: "" } }), false, "a form whose site can't be read");
  assert.equal(free({ kind: "password" }), false, "a password");
  assert.equal(free({ kind: "search" }), true, "a search box");
  assert.equal(free({ kind: "text", form: { method: "get", action: "https://shop.example/search" } }), true, "a field of a form the mark says ahead");
  assert.equal(typedFree({ fields: [] }, { kind: "fill", ref: "f1" }), false, "a field the read doesn't have");
});

test("a tab that holds as many typed values as it may refuses a fill of a new one through the step, and nothing is typed", async () => {
  const c = fakeChrome({ page: { read_id: "rd_x", url: "https://shop.example/", title: "t", text: "", fields: [{ ref: "f1", label: "Street", kind: "text", form: { host: "https://shop.example", holds: ["address"] } }], controls: [{ ref: "c1", label: "Save" }], links: [] } });
  const r = runner(c);
  const first = await r.handle(step());
  const run = r.runs.get("run_1");
  for (let i = 0; i < TYPED_MOST; i++) assert.equal(await r.typedOn(run, run.tab, "held value " + i, "shop.example"), true, String(i));
  const before = c.calls.length;
  const refused = await r.handle(step({ id: "op2", op: "act", read_id: first.page.read_id, act: { kind: "fill", ref: "f1", value: "12 Rue des Lilas" } }));
  assert.equal(refused.error && refused.error.code, "browser_unavailable", JSON.stringify(refused));
  assert.ok(!c.calls.slice(before).some((x) => x[0] === "page" && x[1] === "act start"), "nothing reached the page");
});

test("what a fill types leaves its tab only for its site, or a site a step's form names: a rule for each value, before it's typed", async () => {
  // A checkout's line that the mark can't place, in a form that holds a person's details: held, as a placed one is.
  const c = fakeChrome({ page: { read_id: "rd_x", url: "https://shop.example/", title: "t", text: "", fields: [{ ref: "f1", label: "Address line", kind: "text", form: { host: "https://shop.example", holds: ["address", "other"] } }, { ref: "f2", label: "Search", kind: "search" }], controls: [{ ref: "c1", label: "Save" }], links: [] } });
  const r = runner(c);
  const first = await r.handle(step());
  first.calls = c.calls.length;
  const run = r.runs.get("run_1");
  const tab = run.tab;
  const acted = await r.handle(step({ id: "op2", op: "act", read_id: first.page.read_id, act: { kind: "fill", ref: "f1", value: "12 Rue des Lilas" } }));
  assert.ok(acted.page, JSON.stringify(acted));
  const typedAll = (call) => (call[1].addRules || []).filter((x) => x.priority === 40);
  const typed = (call) => typedAll(call)[0];
  // Chrome's filter: case aside, * for anything; anything else as itself.
  // Chrome's filter: case aside, * for anything, ^ for a separator or the address's end; anything else as itself.
  const finds = (rules, url) => rules.some((x) => new RegExp(x.condition.urlFilter.split("*").map((p) => p.split("^").map((q) => q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("([^a-z0-9_.%-]|$)")).join(".*"), "i").test(url));
  const at = c.calls.findIndex((x) => x[0] === "dnr" && typed(x));
  assert.ok(at >= 0, "a rule for the typed value");
  const acting = c.calls.findIndex((x, i) => i > first.calls && x[0] === "page" && x[1] === "act start");
  assert.ok(acting > at, "the rule is set before the value is typed");
  const rule = typed(c.calls[at]);
  assert.equal(rule.action.type, "block");
  assert.deepEqual(rule.condition.tabIds, [tab]);
  assert.deepEqual(rule.condition.excludedRequestDomains, ["shop.example"]);
  const rules = typedAll(c.calls[at]);
  assert.ok(rules.every((x) => !x.condition.regexFilter && /^[\x21-\x7e]+$/.test(x.condition.urlFilter)), "plain filters, in ASCII, never a pattern");
  for (const u of ["https://other.example/px?a=12%20Rue%20des%20Lilas", "https://other.example/px?a=12+rue+des+lilas", "https://other.example/take/12%2520Rue%2520des%2520Lilas"]) assert.ok(finds(rules, u), u);
  assert.ok(!finds(rules, "https://other.example/px?a=Lilas"), "a part isn't the value");
  // A sentence, and a value with letters outside ASCII: Chrome compiles a pattern within a small memory that either is past, and
  // takes a filter in ASCII alone; the filters hold the forms an address carries, which still find them.
  for (const v of ["Size M is too small, please refund to my card.", "Rue de l'Église 7", "東京都千代田区丸の内一丁目"]) {
    await r.typedOn(run, tab, v, "shop.example");
    const now = typedAll(c.calls.filter((x) => x[0] === "dnr" && typed(x)).at(-1));
    assert.ok(now.every((x) => /^[\x21-\x7e]+$/.test(x.condition.urlFilter) && x.condition.urlFilter.length <= 200 * 9), v);
    assert.ok(finds(now, "https://other.example/px?a=" + encodeURIComponent(v)), v);
  }
  // A value with the filter's own signs: each stands for anything, so it's found all the same.
  await r.typedOn(run, tab, "a|b^c", "shop.example");
  assert.ok(finds(typedAll(c.calls.filter((x) => x[0] === "dnr" && typed(x)).at(-1)), "https://other.example/px?q=a|b^c"));
  // A short value only whole: as a query value or a path segment, never inside another word.
  await r.typedOn(run, tab, "Paris", "shop.example");
  const paris = typedAll(c.calls.filter((x) => x[0] === "dnr" && typed(x)).at(-1)).filter((x) => x.condition.urlFilter.includes("paris"));
  for (const [u, held] of [["https://other.example/px?city=Paris", true], ["https://other.example/where/paris/map.png", true], ["https://other.example/paris-skyline.jpg", false], ["https://other.example/px?city=parisian", false]]) assert.equal(finds(paris, u), held, u);
  await r.typedSendsTo(run, tab, "pay.example", "shop.example");
  const named = typed(c.calls.filter((x) => x[0] === "dnr" && typed(x)).at(-1));
  assert.deepEqual([...named.condition.excludedRequestDomains].sort(), ["pay.example", "shop.example"], "a form a step names may take it there");
  // What was typed on another site earlier in the tab doesn't go to a form's host on this one.
  await r.typedOn(run, tab, "Typed on the bank", "bank.example");
  await r.typedSendsTo(run, tab, "pay.example", "shop.example");
  const bank = typedAll(c.calls.filter((x) => x[0] === "dnr" && typed(x)).at(-1)).filter((x) => x.condition.urlFilter.includes("bank"));
  assert.ok(bank.length && bank.every((x) => x.condition.excludedRequestDomains.join() === "bank.example"), JSON.stringify(bank));
  await r.fence(run, tab);
  assert.ok(typed(c.calls.filter((x) => x[0] === "dnr" && x[1].addRules).at(-1)), "a fence set up again keeps it");
  // A tab that has typed as many values as are held: a new one is refused, and the first is still held.
  const fresh = { typed: new Map() };
  for (let i = 0; i < TYPED_MOST; i++) assert.equal(await r.typedOn(fresh, tab, "value number " + i, "shop.example"), true, String(i));
  assert.equal(await r.typedOn(fresh, tab, "one value more", "shop.example"), false, "past what's held, a fill is refused");
  assert.equal(await r.typedOn(fresh, tab, "value number 3", "shop.example"), true, "a value held already is typed again");
  const all = typedAll(c.calls.filter((x) => x[0] === "dnr" && typed(x)).at(-1));
  assert.ok(finds(all, "https://other.example/px?a=value+number+0"), "the first value typed is still held");
  assert.ok(!finds(all, "https://other.example/px?a=one+value+more"), "the refused value was never typed, so nothing holds it");
  // What's typed into a search box isn't a person's detail: no rule holds it.
  const searched = await r.handle(step({ id: "op2s", op: "act", read_id: acted.page.read_id, act: { kind: "fill", ref: "f2", value: "blue paper" } }));
  assert.ok(searched.page, JSON.stringify(searched));
  assert.ok(!c.calls.some((x) => x[0] === "dnr" && typedAll(x).some((y) => y.condition.urlFilter.includes("blue"))), "a search box's words are free");
  c.declarativeNetRequest.updateSessionRules = async () => {
    throw new Error("Rule with id 1 does not specify a valid regex");
  };
  const refused = await r.handle(step({ id: "op3", op: "act", read_id: acted.page.read_id, act: { kind: "fill", ref: "f1", value: "9 Another Street" } }));
  assert.equal(refused.error && refused.error.code, "browser_unavailable", "never typed unheld");
});
