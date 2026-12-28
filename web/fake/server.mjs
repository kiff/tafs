// The local fake of KIFF and tafs cloud that tafs on the web previews and is tested against (docs/web.md, "Preview and
// tests"). It serves the repository's files (web/, chrome/src, app/strings, contracts) and answers, under /fake/kiff and
// /fake/cloud, the calls the web makes, from contracts/ fixtures. Its sign-in checks PKCE, the way back and the Terms as
// KIFF's app sign-in does, and its signed reads are checked against the key the sign-in sent, as KIFF checks them. It
// listens on this machine only, and reaches nothing.

import http from "node:http";
import { readFile } from "node:fs/promises";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash, createPublicKey, createVerify } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SERVED = ["web/", "chrome/src/", "app/strings/", "contracts/", "vectors/currency-digits.json"];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml" };

/** KIFF's held calls for the fake: a refund over its Card, a purchase, and one that doesn't read. */
export function defaultHolds() {
  const later = new Date(Date.now() + 8 * 60 * 1000).toISOString();
  return [
    { id: "exc_refund_1", subject: "rae", title: "Refund a payment", reason_text: "Over the €500 a call this Card allows", taf_about: "Order 1042, a damaged parcel", created_at: "2026-12-18T04:00:00Z", expires_at: later, accounting_version: 3, askable: true, moves: { read: true, minor: 64000, scale: 2, currency: "EUR", text: "€640.00" } },
    { id: "exc_buy_1", subject: "rae", title: "Buy labels", reason_text: "A purchase asks you each time", created_at: "2026-12-18T04:01:00Z", expires_at: later, accounting_version: 1, purchase: { case: "p1" }, askable: false, askable_reason: "phone_only" },
    { id: 7, created_at: null },
  ];
}

/**
 * A taf's work (`GET /v1/tafs/{id}/work`) in tafs cloud's shape (runtime/src/cloud/work.ts; it has no contract file): a run
 * that needs the person, a skipped firing, and a run whose door reply wasn't sent, with the oldest case past its promise.
 */
/** A taf's two notes, newest first, as tafs cloud sends them. */
export function defaultNotes() {
  return [
    { id: "n-2", path: "/customers/regulars.md", content: "Customers who write every week get a reply the same morning.", updated_at: "2026-11-01T10:17:00.000Z" },
    { id: "n-1", path: "/how-you-like-it.md", content: "You'd rather I explain a decision in one line than in a paragraph.", updated_at: "2026-11-01T09:17:00.000Z" },
  ];
}

export function defaultWork() {
  return {
    time_zone: "Europe/Paris",
    summary: { status: "idle", line: "Next run Thu 19:00", needs_you: 1 },
    requests: [
      { id: "run-2", at: "2026-11-01T11:00:00.000Z", state: "needs_you", line: "Waiting for you: a refund of €640", deliveries: [], credits: { credits: 3, counted: true, words: "Used 3 credits" } },
      { id: "run-1", at: "2026-11-01T09:00:00.000Z", state: "done", line: "Answered 2 cases", deliveries: [{ place: "door_reply", state: "not_sent", line: "The reply wasn't sent after 3 tries", send_again: true }] },
    ],
    skipped: [{ due: "2026-11-01T10:00:00.000Z", why: "busy", words: "10:00 was skipped: the last run was still working" }],
    oldest_waiting: { words: "Oldest case waiting 5 h", late: true },
    promise: { hours: 4 },
  };
}

/** The runs it kept (`GET /v1/tafs/{id}/work/runs`), as work.ts's `runsPage` writes a first page. */
export function defaultKept() {
  return { requests: [{ id: "run-1", at: "2026-11-01T09:00:00.000Z", state: "done", line: "Answered 2 cases", deliveries: [{ place: "door_reply", state: "sent", line: "Replied in Slack" }], credits: { words: "Used 2 credits" } }],
    title: "Its runs", more_title: "See all runs", end_words: "That's every run it kept" };
}

/** The period's credits, as tafs cloud's `CreditsView` writes them: this period and the last. */
export function defaultCredits() {
  return {
    current: { period: { start: "2026-12-01", end: "2026-12-31", current: true }, credits: 412, runs: 58, words: "412 credits used this period",
      tafs: [{ taf: "taf-aaaa0000000000000000", credits: 400, runs: 50, words: "Rae · 400 credits · 50 runs", pace: "At this pace, about 640 this month" }, { taf: null, credits: 12, runs: 8, words: "Removed tafs · 12 credits" }, { words: "" }],
      coach: { credits: 30, runs: 3, words: "Coach, past what's included · 30 credits" },
      not_counted: { runs: 19, words: "19 runs weren't counted", lines: [{ why: "coach_included", runs: 16, words: "Coach, included · 16 runs" }, { why: "failed", runs: 3, words: "Failed runs · 3 runs" }, { why: "x" }] },
      note: "Credits are counted when a run ends." },
    previous: { period: { start: "2026-11-01", end: "2026-11-30", current: false }, credits: 950, runs: 120, words: "950 credits used last period",
      tafs: [{ taf: "taf-aaaa0000000000000000", credits: 950, runs: 120, words: "Rae · 950 credits · 120 runs" }], coach: null,
      not_counted: { runs: 0, words: "", lines: [] }, note: "" },
  };
}

export function fakeState() {
  return { codes: new Map(), sessions: new Map(), home: "home.json", terms: "2026-12-01", calls: [], tokens: [], mode: "view", chats: new Map(), sent: [], aiConsent: "given", holds: defaultHolds(), refused: [], offers: new Map(), approved: new Set(), pairMode: "phone", asks: new Map(), askRefusal: undefined,
    // The sidebar's reads: KIFF's access by agent, the gallery (the iPad's sample), and the balance (no plan line unless a test sets one).
    access: { agents: { rae: { use: true, oversee: true, manage: true } } }, gallery: "ios/Tafs/Samples/gallery.json",
    balance: { balance: { state: "ok", meter_pct: 41, words: "588 credits left", detail: "Solo · 1,000 credits a month, renews 1 January", warning: null, raise: null,
      buy: { solo: false, packs: true, tiers: false, first_month: null, coach: "Coach is included." }, credits_panel: true }, plan_line: "Solo", plan_tone: "ok", home_line: null },
    // The Overview's reads: each taf's runs and its report from tafs cloud's contracts; KIFF's people, groups and grants.
    runs: "taf-runs.json", report: "taf-run-report.json",
    // `GET /v1/recipes`: tafs cloud's contract for Home's part, with the jobs and categories of the iPad's gallery sample
    // (the contract leaves the recipes out); a test may change it with `editRecipes`.
    editRecipes: undefined,
    groups: [{ id: "g_everyone", name: "Everyone", everyone: true, members: [{ subject: "sub_fake", role: "manager" }, { subject: "sub_ana", role: "member" }], agents: ["rae"] }, { id: "g_support", name: "Support", members: [{ subject: "sub_ana", role: "member" }, { subject: "sub_bo", role: "member" }], agents: ["rae"] }],
    members: [{ subject: "sub_fake", role: "owner", status: "active", email: "you@example.com", you: true }, { subject: "sub_ana", role: "member", status: "active", email: "ana@example.com" }, { subject: "sub_bo", role: "member", status: "active" }],
    grants: { rae: [{ group: "g_support" }, { subject: "sub_ana" }] },
    // A taf's Activity tab: the Activity from tafs cloud's contract (a test may set `activity` to its own pages by cursor,
    // or to null for one that fails), its work and the runs it kept (null fails), and Run now's answer.
    activity: undefined, work: defaultWork(), kept: defaultKept(), runNow: { status: 200, body: { session: "s_run" } },
    // Halts, as tafs cloud's `/v1/halt` and `/v1/tafs/{id}/halt` serve them, the account's under "": running until halted.
    // A halt is Halting at its POST and Halted at the next read; `haltRefused` answers a POST with its status and body.
    // `haltSheet` is Halt all's ⓘ sheet, served beside the account's halt.
    halts: {}, haltRefused: undefined, haltHeldLine: "2 messages wait: they run as soon as you resume, oldest first.",
    // A taf's open trial (`GET /v1/tafs/{id}/trial`, null for none) and its own chat; a message to it is kept in `sent`.
    trial: null, trialMessages: [],
    // KIFF's capabilities for the session (`/v1/me`), none sent unless a test sets them.
    meCapabilities: undefined, meAccount: "Fake Shop", meZone: "Europe/Paris",
    // Download my data (`/v1/me/data-export`, contracts/data-export.json): its state; `dataExportOff` answers 404; a start
    // is `preparing` for `dataExportReads` reads, then ready; `dataExportFail` refuses each start with that status.
    dataExport: { status: "none" }, dataExportOff: false, dataExportReads: 1, dataExportFail: undefined,
    // planque's list of the account's connections (`GET /v1/accounts/{tenant}/grants`), as planque answers it.
    planqueGrants: [],
    // KIFF's drafts of Cards by id, as `GET /v1/me/agent-drafts/{id}` answers them; one not here is 404.
    drafts: {},
    // The Record (`GET /v1/record`), as tafs cloud answers it: `record` holds every call, newest first; a page is
    // `recordPage` calls; `recordFail` answers each read with that status; `recordChanged` refuses the next cursor (409);
    // `recordSlowFor` answers that search late, after a newer one.
    record: defaultRecord(), recordPage: 20, recordFail: undefined, recordChanged: false, recordSlowFor: undefined,
    // Export receipts: how many calls have no receipt yet, and a status that refuses the export.
    exportMissing: 1, exportFail: undefined,
    // Plan & usage: the period's credits by period, a status refusing them, and KIFF's usage (who bills the plan).
    credits: defaultCredits(), creditsFail: undefined, kiffUsage: { plan: "solo", billing: { source: "apple" }, requests: [] },
    // The Calendar: the account's zone its days are in, a status that refuses each read, and a halted account.
    calendarZone: "Europe/Paris", calendarFail: undefined, calendarHalted: false,
    // KIFF's receipts by trace, as the bytes it answers (`GET /v1/receipts/{trace}`): the shared signed test receipt,
    // checked against the fake's test signer; `receiptFail` answers each with that status. A taf's calls (`tafCalls`, by
    // taf id) name the lines; `reportFail` answers Report this payment with that status.
    receipts: { "01KTRACE": SIGNED_RECEIPT }, receiptFail: undefined, tafCalls: {}, reportFail: undefined,
    haltSheet: { title: "Halt all", sections: [{ heading: "What it does", text: "Every taf stops at once." }, { heading: "What waits", text: "Mail that comes in is kept." }] } };
}

/**
 * The tafs cloud routes the web may call (contracts/web-cloud-routes.json, the list tafs cloud's CORS lets its origin read),
 * each as a pattern with its methods. A call to any other, or with another method, is refused here and fails the test that
 * made it, so a page can't call what tafs cloud wouldn't let it read. With TAFS_WEB_ROUTES_LOG set to a folder, each route
 * called is written there, one file per process, for scripts/routes-called.mjs: a listed route the web never calls fails too.
 */
const WEB_CLOUD_ROUTES = JSON.parse(readFileSync(path.join(ROOT, "contracts", "web-cloud-routes.json"), "utf8")).routes.map((r) => ({
  route: r.path, methods: r.methods,
  pattern: new RegExp("^" + r.path.split("/").map((seg) => (/^\{[a-z_]+\}$/.test(seg) ? "[^/]+" : seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("/") + "$"),
}));
const ROUTES_LOG = process.env.TAFS_WEB_ROUTES_LOG;
const called = new Set();

/** The listed route a cloud call is, or undefined; a call off the list is said loudly and fails the process's tests. */
export function webCloudRoute(method, cloudPath) {
  const hit = WEB_CLOUD_ROUTES.find((r) => r.pattern.test(cloudPath) && r.methods.includes(method));
  if (!hit) {
    console.error(`the web called ${method} ${cloudPath}, which isn't in contracts/web-cloud-routes.json`);
    process.exitCode = 1;
    return undefined;
  }
  const key = `${method} ${hit.route}`;
  if (ROUTES_LOG && !called.has(key)) {
    called.add(key);
    mkdirSync(ROUTES_LOG, { recursive: true });
    writeFileSync(path.join(ROUTES_LOG, `${process.pid}.txt`), [...called].join("\n") + "\n");
  }
  return hit.route;
}

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(body === undefined ? "" : JSON.stringify(body));
};

async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

/** A chat's first state: Coach's, as its contract writes it; a taf's, a question its run waits on the person with. */
async function startChat(id) {
  if (id === "coach-1") return JSON.parse(await readFile(path.join(ROOT, "contracts", "coach-conversation.json"), "utf8")).answer;
  return {
    messages: [{ id: "m1", at: "2026-12-18T04:00:00.000Z", from: "taf", kind: "message", text: "I found **2 refunds** to check.", session: "s1" }],
    components: [{ run: "run1", session: "s1", component: { type: "ask_owner", id: "q1", title: "Which first?", text: "Pick the refund to look at first.", options: [{ label: "The oldest", value: "oldest" }, { label: "The largest", value: "largest" }] } }],
    // KIFF's held calls where the taf made them: the refund Needs you lists, and one answered since, which it no longer lists.
    items: [
      { type: "message", message: { id: "m1" } },
      { type: "held", held: { at: "2026-12-18T03:59:00.000Z", session: "s1", run: "run1", exception: "exc_answered_0" } },
      { type: "held", held: { at: "2026-12-18T04:00:30.000Z", session: "s1", run: "run1", exception: "exc_refund_1" } },
    ],
    working: null,
  };
}

/** KIFF's check of `KIFF-Device-Signature` on a read, over `kiff.request.v1`, against the key the sign-in sent. */
function signedBy(req, session, pathAndQuery, raw) {
  const m = /^t=([^,]+),v1=(.+)$/.exec(req.headers["kiff-device-signature"] ?? "");
  if (!m) return false;
  const hash = createHash("sha256").update(raw).digest("hex");
  const message = ["kiff.request.v1", session.tenant, req.method, pathAndQuery, hash, m[1]].join("\n");
  const key = createPublicKey({ key: Buffer.from(session.pub, "base64url"), format: "der", type: "spki" });
  return createVerify("SHA256").update(message).verify(key, Buffer.from(m[2], "base64"));
}

export function handler(state) {
  return async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const p = url.pathname;
    const raw = req.method === "GET" ? "" : await body(req);
    if (p.startsWith("/fake/")) state.calls.push(`${req.method} ${p}`);
    // Only what tafs cloud lets the web's origin read: anything else is refused, as the browser would refuse its answer.
    if (p.startsWith("/fake/cloud/") && !webCloudRoute(req.method, p.slice("/fake/cloud".length))) return json(res, 404, { error: "not_a_web_route" });
    if (p === "/fake/kiff/v1/auth/app/terms") return json(res, 200, { terms_version: state.terms });
    const bearer = (req.headers.authorization ?? "").replace(/^Bearer /, "");

    // The phone: it approves the newest pairing KIFF has seen claimed, as a phone that scanned its QR would.
    if (p === "/fake/phone/approve") {
      const last = [...state.offers.keys()].pop();
      if (!last) return json(res, 409, { error: "no_offer" });
      state.approved.add(last);
      return json(res, 200, { nonce: last, offer: state.offers.get(last) });
    }
    if (p === "/fake/kiff/v1/pair/claim" && req.method === "POST") {
      const c = JSON.parse(raw || "{}");
      if (!state.offers.has(c.nonce)) state.offers.set(c.nonce, c);
      if (!state.approved.has(c.nonce)) return json(res, 400, { error: "authorization_pending" });
      state.approved.delete(c.nonce);
      const token = "tok_" + Math.random().toString(36).slice(2);
      // A test may have the phone be another account's (`pairTenant`).
      const tenant = state.pairTenant ?? "01faketenant0000000000000";
      state.sessions.set(token, { tenant, pub: c.pub });
      state.claimed = [...(state.claimed ?? []), token];
      return json(res, 200, { access_token: token, tenant, subject: "sub_fake", approval_mode: state.pairMode, expires_in: 0 });
    }
    // KIFF's asks: a paired browser asks its phone; the stand-in phone answers one (`/fake/phone/answer?status=done|declined`).
    if (p === "/fake/kiff/v1/me/asks" && req.method === "POST") {
      const s = state.sessions.get(bearer);
      if (!s) return json(res, 401, { error: "invalid_token" });
      if (!signedBy(req, s, "/v1/me/asks", raw)) return json(res, 401, { error: "bad_signature" });
      if (state.askRefusal) return json(res, 403, { error: state.askRefusal, phone_name: "Ana's iPhone" });
      const a = JSON.parse(raw);
      const m = /^https:\/\/api\.kiff\.dev\/v1\/me\/card-exceptions\/([^/]+)\/approve-once$/.exec(a.url ?? "");
      // Coach's start: the first start's batch on KIFF's gateway, as KIFF's BatchAskable takes it (each connection control).
      const batch = a.url === "https://mcp.kiff.dev/v1/connections/batch" && typeof a.body === "string"
        && (() => { try { const b = JSON.parse(a.body); return b.connections?.length > 0 && b.connections.every((c) => c.control === true); } catch { return false; } })();
      if (a.method !== "POST" || !(m ? a.body === "" : batch) || Object.keys(a).join() !== "method,url,body") return json(res, 400, { error: "not_askable" });
      const id = "ask_" + (state.asks.size + 1);
      state.asks.set(id, { id, status: "open", expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(), phone_name: "Ana's iPhone", ...(m ? { hold: decodeURIComponent(m[1]) } : { start: a.body }) });
      return json(res, 201, state.asks.get(id));
    }
    const askPath = /^\/fake\/kiff\/v1\/me\/asks\/([^/]+)(\/cancel)?$/.exec(p);
    if (askPath) {
      if (!state.sessions.has(bearer)) return json(res, 401, { error: "invalid_token" });
      const a = state.asks.get(askPath[1]);
      if (!a) return json(res, 404, { error: "not_found" });
      if (askPath[2]) {
        if (a.status !== "open") return json(res, 409, { error: "ask_not_open" });
        a.status = "cancelled";
        state.calls.push("cancelled " + a.id);
      } else if (state.askReadDelay) {
        // A read held on its way: it answers with the ask as it was when asked.
        const then = { ...a };
        state.askReadsHeld = (state.askReadsHeld ?? 0) + 1;
        await new Promise((r) => setTimeout(r, state.askReadDelay));
        return json(res, 200, then);
      }
      return json(res, 200, a);
    }
    if (p === "/fake/phone/answer") {
      const a = [...state.asks.values()].reverse().find((x) => x.status === "open");
      if (!a) return json(res, 409, { error: "no_ask" });
      a.status = url.searchParams.get("status");
      if (a.status === "done") state.holds = state.holds.filter((h) => h.id !== a.hold);
      // The phone signed the pair: tafs cloud starts Coach.
      if (a.status === "done" && a.start) state.noCoach = false;
      return json(res, 200, a);
    }
    if (p === "/fake/revoke") {
      state.sessions.clear();
      return json(res, 200, {});
    }
    if (p === "/fake/set") {
      for (const [k, v] of url.searchParams) state[k] = v;
      return json(res, 200, {});
    }

    // KIFF's sign-in page, as a stand-in: the person's tap is the link, which goes back with a code bound to this trip.
    if (p === "/fake/kiff/oauth/authorize") {
      const q = url.searchParams;
      if (q.get("client_id") !== "tafs-app" || q.get("code_challenge_method") !== "S256" || !q.get("state") || !q.get("code_challenge")) return json(res, 400, { error: "invalid_request" });
      if (state.authorizeError) {
        const back = new URL(q.get("redirect_uri"));
        back.searchParams.set("error", state.authorizeError);
        back.searchParams.set("state", q.get("state"));
        res.writeHead(302, { location: back.href }).end();
        return;
      }
      const code = "code_" + Math.random().toString(36).slice(2);
      state.codes.set(code, { challenge: q.get("code_challenge"), redirect: q.get("redirect_uri") });
      const back = new URL(q.get("redirect_uri"));
      back.searchParams.set("code", code);
      back.searchParams.set("state", q.get("state"));
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(`<!doctype html><title>KIFF (fake)</title><a id="approve" href="${back.href.replace(/&/g, "&amp;")}">Approve (fake KIFF)</a>`);
      return;
    }
    if (p === "/fake/kiff/v1/auth/app/token" && req.method === "POST") {
      const t = JSON.parse(raw || "{}");
      state.tokens.push(t);
      const c = state.codes.get(t.code);
      state.codes.delete(t.code);
      const challenge = createHash("sha256").update(t.code_verifier ?? "").digest("base64url");
      if (!c || t.client_id !== "tafs-app" || c.challenge !== challenge || c.redirect !== t.redirect_uri) return json(res, 400, { error: "invalid_grant" });
      if (t.terms_version !== state.terms) return json(res, 409, { error: "terms_outdated", terms_version: state.terms });
      if (t.platform !== "web" || t.approval !== "passkey" || t.key_store !== "software" || t.approval_public_key) return json(res, 400, { error: "invalid_request" });
      const token = "tok_" + Math.random().toString(36).slice(2);
      const pub = Buffer.from(t.public_key, "base64").toString("base64url");
      state.sessions.set(token, { tenant: "01faketenant0000000000000", pub });
      return json(res, 200, { access_token: token, token_type: "Bearer", expires_in: 0, tenant: "01faketenant0000000000000", subject: "sub_fake", approval_mode: state.mode });
    }
    if (p === "/fake/kiff/v1/auth/device/logout") {
      state.sessions.delete(bearer);
      res.writeHead(204).end();
      return;
    }
    if (p === "/fake/kiff/v1/me") {
      const s = state.sessions.get(bearer);
      if (!s) return json(res, 401, { error: "invalid_token" });
      if (!signedBy(req, s, "/v1/me", raw)) return json(res, 401, { error: "bad_signature" });
      // KIFF's own fields (cloud api/internal/handlers/me.go): the account's slug and name, the zone, and the role.
      return json(res, 200, { subject: "sub_fake", tenant_id: s.tenant, tenant_slug: "fake-shop", tenant_display_name: state.meAccount, time_zone: state.meZone,
        member_role: "owner", approval_mode: "view", device_id: "dev_fake_web", email: "you@example.com", ...(state.meCapabilities ? { capabilities: state.meCapabilities } : {}) });
    }
    // A draft of Cards (`GET /v1/me/agent-drafts/{id}`), signed by the device key as every KIFF read.
    const draft = /^\/fake\/kiff\/v1\/me\/agent-drafts\/([^/]+)$/.exec(p);
    if (draft && req.method === "GET") {
      const s = state.sessions.get(bearer);
      if (!s) return json(res, 401, { error: "invalid_token" });
      if (!signedBy(req, s, p.replace("/fake/kiff", ""), raw)) return json(res, 401, { error: "bad_signature" });
      const id = decodeURIComponent(draft[1]);
      state.sent.push({ route: "kiff/draft", id });
      return state.drafts[id] ? json(res, 200, state.drafts[id]) : json(res, 404, { error: "not_found" });
    }
    // KIFF's usage (`GET /v1/me/usage`), signed by the device key as every KIFF read: who bills the plan (`kiffUsage`).
    if (p === "/fake/kiff/v1/me/usage" && req.method === "GET") {
      const s = state.sessions.get(bearer);
      if (!s) return json(res, 401, { error: "invalid_token" });
      if (!signedBy(req, s, "/v1/me/usage", raw)) return json(res, 401, { error: "bad_signature" });
      state.sent.push({ route: "kiff/usage" });
      return state.kiffUsage ? json(res, 200, state.kiffUsage) : json(res, 503, { error: "unavailable" });
    }
    if (p === "/fake/kiff/v1/me/access" && req.method === "GET") {
      const s = state.sessions.get(bearer);
      if (!s) return json(res, 401, { error: "invalid_token" });
      if (!signedBy(req, s, "/v1/me/access", raw)) return json(res, 401, { error: "bad_signature" });
      return state.access ? json(res, 200, state.access) : json(res, 404, { error: "not_found" });
    }
    // KIFF's people and a taf's grants, each read signed.
    const people = { "/fake/kiff/v1/groups": () => ({ groups: state.groups }), "/fake/kiff/v1/tenant/members": () => ({ members: state.members }) };
    const grantsOf = /^\/fake\/kiff\/v1\/agents\/([^/]+)\/grants$/.exec(p);
    if ((people[p] || grantsOf) && req.method === "GET") {
      const s = state.sessions.get(bearer);
      if (!s) return json(res, 401, { error: "invalid_token" });
      if (!signedBy(req, s, p.replace("/fake/kiff", ""), raw)) return json(res, 401, { error: "bad_signature" });
      if (people[p]) return json(res, 200, people[p]());
      const grants = state.grants?.[decodeURIComponent(grantsOf[1])];
      return grants ? json(res, 200, { grants }) : json(res, 404, { error: "not_found" });
    }
    // One receipt, as KIFF wrote it: its bytes, never re-encoded.
    const receipt = /^\/fake\/kiff\/v1\/receipts\/([^/]+)$/.exec(p);
    if (receipt && req.method === "GET") {
      const s = state.sessions.get(bearer);
      if (!s) return json(res, 401, { error: "invalid_token" });
      if (!signedBy(req, s, p.replace("/fake/kiff", ""), raw)) return json(res, 401, { error: "bad_signature" });
      const trace = decodeURIComponent(receipt[1]);
      state.sent.push({ route: "kiff/receipt", trace });
      if (state.receiptFail) return json(res, state.receiptFail, { error: "unavailable" });
      const bytes = state.receipts[trace];
      if (bytes === undefined) return json(res, 404, { error: "not_found" });
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(bytes);
    }
    if (p === "/fake/kiff/v1/me/card-exceptions" && req.method === "GET") {
      const s = state.sessions.get(bearer);
      if (!s) return json(res, 401, { error: "invalid_token" });
      if (!signedBy(req, s, p.replace("/fake/kiff", "") + url.search, raw)) return json(res, 401, { error: "bad_signature" });
      return json(res, 200, { exceptions: state.holds });
    }
    const reject = /^\/fake\/kiff\/v1\/me\/card-exceptions\/([^/]+)\/reject$/.exec(p);
    if (reject && req.method === "POST") {
      const s = state.sessions.get(bearer);
      if (!s) return json(res, 401, { error: "invalid_token" });
      if (!signedBy(req, s, p.replace("/fake/kiff", ""), raw)) return json(res, 401, { error: "bad_signature" });
      const id = decodeURIComponent(reject[1]);
      const hold = state.holds.find((x) => x.id === id);
      if (!hold) return json(res, 404, { error: "not_found" });
      const b = JSON.parse(raw);
      const message = ["kiff.answer.v1", s.tenant, id, "reject", "", "", String(hold.accounting_version), b.signature.signed_at].join("\n");
      const key = createPublicKey({ key: Buffer.from(s.pub, "base64url"), format: "der", type: "spki" });
      if (!createVerify("SHA256").update(message).verify(key, Buffer.from(b.signature.value, "base64"))) return json(res, 403, { error: "answer_signature_invalid", words: "KIFF couldn't check this answer's signature." });
      state.refused.push(id);
      state.holds = state.holds.filter((x) => x.id !== id);
      return json(res, 200, { status: "rejected" });
    }
    // planque: Your turn's view and Not now, and a sign-in's view, each checked as planque checks a device's signature:
    // `planque.request.v1` over planque's base (this fake's), the account, the method, the path, the body's hash and the
    // time, with `d=` KIFF's id for the device. A hand no longer waiting is 410. `state.planqueOffOrigin` answers a view on
    // another origin (a plant: the page must open nothing); `state.planqueWindow` answers 403 window_required.
    const pq = /^\/fake\/planque(\/v1\/accounts\/([^/]+)\/grants\/([^/]+)\/(?:sign-in|hands\/([^/]+)\/(view|decline)))$/.exec(p);
    if (pq && req.method === "POST") {
      const [, uri, tenant, grant, hand, act] = pq;
      // planque gets no session token: the signature is checked against the keys KIFF knows for the account.
      const m = /^t=([^,]+),v1=([^,]+),d=(.+)$/.exec(req.headers["planque-device-signature"] ?? "");
      if (!m || m[3] !== "dev_fake_web") return json(res, 401, { error: "unsigned", code: "unsigned" });
      const base = `http://${req.headers.host}/fake/planque`;
      const message = ["planque.request.v1", base, decodeURIComponent(tenant), "POST", uri, createHash("sha256").update(raw).digest("hex"), m[1]].join("\n");
      const signer = [...state.sessions.values()].find((x) => x.tenant === decodeURIComponent(tenant)
        && createVerify("SHA256").update(message).verify(createPublicKey({ key: Buffer.from(x.pub, "base64url"), format: "der", type: "spki" }), Buffer.from(m[2], "base64")));
      if (!signer) return json(res, 401, { error: "bad signature", code: "bad_signature" });
      state.planque = [...(state.planque ?? []), `${act ?? "sign-in"} ${hand ?? decodeURIComponent(grant)}`];
      if (state.planqueWindow) return json(res, 403, { error: "needs a window", code: "window_required" });
      const lists = ["your_turns", "held_sends"].map((k) => state.homeNeeds?.[k] ?? []);
      if (hand && !lists.flat().some((t) => t.hand === decodeURIComponent(hand))) return json(res, 410, { error: "gone", code: "gone" });
      if (act === "decline") {
        for (const k of ["your_turns", "held_sends"]) if (state.homeNeeds?.[k]) state.homeNeeds[k] = state.homeNeeds[k].filter((t) => t.hand !== decodeURIComponent(hand));
        res.writeHead(204).end();
        return;
      }
      const view = state.planqueOffOrigin ? "https://evil.example/view" : `${base}/view/${hand ?? grant}`;
      return json(res, 200, { view, words: "Sign in on the page that opens." });
    }
    // planque's list of the account's connections, read by Coach's chat: signed as planque checks a device's read (`d=`
    // KIFF's id for this browser), with no session token. `state.planqueGrants` is its list; `state.planqueGrantsFail` a refusal.
    const pqGrants = /^\/fake\/planque(\/v1\/accounts\/([^/]+)\/grants)$/.exec(p);
    if (pqGrants && req.method === "GET") {
      const [, uri, tenant] = pqGrants;
      const m = /^t=([^,]+),v1=([^,]+),d=(.+)$/.exec(req.headers["planque-device-signature"] ?? "");
      if (!m || m[3] !== "dev_fake_web") return json(res, 401, { error: "unsigned", code: "unsigned" });
      const message = ["planque.request.v1", `http://${req.headers.host}/fake/planque`, decodeURIComponent(tenant), "GET", uri, createHash("sha256").update("").digest("hex"), m[1]].join("\n");
      const signer = [...state.sessions.values()].find((x) => x.tenant === decodeURIComponent(tenant)
        && createVerify("SHA256").update(message).verify(createPublicKey({ key: Buffer.from(x.pub, "base64url"), format: "der", type: "spki" }), Buffer.from(m[2], "base64")));
      if (!signer) return json(res, 401, { error: "bad signature", code: "bad_signature" });
      state.sent.push({ route: "planque/grants", zone: req.headers["x-time-zone"] ?? null, authorization: req.headers.authorization ?? null, cookie: req.headers.cookie ?? null });
      if (state.planqueGrantsFail) return json(res, state.planqueGrantsFail, { error: "refused" });
      return json(res, 200, { grants: state.planqueGrants ?? [] });
    }
    if (/^\/fake\/planque\/view\/[^/]+$/.test(p)) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end("<!doctype html><title>planque view</title><p>planque's live view</p>");
      return;
    }
    // A sign-in's answer: Later (one needed soon) or Skip this run (one stopped); each leaves Home's list.
    const later = /^\/fake\/cloud\/v1\/needs-you\/sign-in\/([^/]+)\/([^/]+)\/later$/.exec(p);
    const skip = /^\/fake\/cloud\/v1\/tafs\/([^/]+)\/held-sign-in\/skip$/.exec(p);
    if ((later || skip) && req.method === "POST") {
      if (!state.sessions.has(bearer)) return json(res, 401, { error: "unauthorized" });
      const list = state.homeNeeds?.sign_ins ?? [];
      const hit = later
        ? list.find((s) => s.kind === "sign_in_soon" && s.grant === decodeURIComponent(later[1]) && s.site === decodeURIComponent(later[2]))
        : list.find((s) => s.kind === "sign_in_stopped" && s.taf.id === decodeURIComponent(skip[1]));
      if (!hit) return json(res, later ? 404 : 409, { error: "nothing_waiting" });
      state.signInAnswers = [...(state.signInAnswers ?? []), later ? `later ${hit.site}` : `skip ${hit.taf.id}`];
      state.homeNeeds.sign_ins = list.filter((s) => s !== hit);
      return json(res, 200, later ? { later: { grant: hit.grant, site: hit.site, until_check_after: "2026-11-28T06:00:00.000Z" } } : { skipped: "2026-11-28T06:00:00.000Z" });
    }
    // Coach's waiting chats set aside: one by its session, or all; each leaves Home's list.
    const aside = /^\/fake\/cloud\/v1\/home\/coach-waiting(?:\/([^/]+))?\/set-aside$/.exec(p);
    if (aside && req.method === "POST") {
      if (!state.sessions.has(bearer)) return json(res, 401, { error: "unauthorized" });
      const one = aside[1] ? decodeURIComponent(aside[1]) : undefined;
      const waiting = state.homeNeeds?.coach_waiting ?? [];
      if (one && !waiting.some((c) => c.session === one)) return json(res, 404, { error: "no Coach chat of yours waits by that id" });
      const gone = one ? [one] : waiting.map((c) => c.session);
      state.setAside = [...(state.setAside ?? []), ...gone];
      if (state.homeNeeds) {
        state.homeNeeds.coach_waiting = waiting.filter((c) => !gone.includes(c.session));
        if (state.homeNeeds.coach_waiting.length < 2) delete state.homeNeeds.coach_waiting_clear;
      }
      return json(res, 200, { set_aside: gone, withdrawn: 0, words: { done: gone.length === 1 ? "Set aside." : `${gone.length} set aside.` } });
    }
    // Your step at KIFF: the hand-off read for its version, and the answer, its kiff.handoff.v1 signature checked as KIFF
    // does. An answered one leaves Home's list; a second answer is 409.
    const hof = /^\/fake\/kiff\/v1\/me\/handoffs\/([^/]+)(\/answer)?$/.exec(p);
    if (hof) {
      const s = state.sessions.get(bearer);
      if (!s) return json(res, 401, { error: "invalid_token" });
      if (!signedBy(req, s, p.replace("/fake/kiff", ""), raw)) return json(res, 401, { error: "bad_signature" });
      const id = decodeURIComponent(hof[1]);
      const x = state.handoffs?.[id];
      if (!x) return json(res, 404, { error: "not_found" });
      if (!hof[2] && req.method === "GET") return json(res, 200, { id, version: x.version, status: x.status });
      if (!hof[2] || req.method !== "POST") return json(res, 405, {});
      if (x.status !== "waiting") return json(res, 409, { error: "already_answered" });
      const b = JSON.parse(raw);
      const message = ["kiff.handoff.v1", s.tenant, id, b.answer, String(x.version), b.signature.signed_at].join("\n");
      const key = createPublicKey({ key: Buffer.from(s.pub, "base64url"), format: "der", type: "spki" });
      if (!createVerify("SHA256").update(message).verify(key, Buffer.from(b.signature.value, "base64"))) return json(res, 403, { error: "answer_signature_invalid" });
      x.status = b.answer;
      state.answeredSteps = [...(state.answeredSteps ?? []), { id, answer: b.answer }];
      if (state.homeNeeds?.your_steps) state.homeNeeds.your_steps = state.homeNeeds.your_steps.filter((st) => st.handoff !== id);
      return json(res, 200, { id, status: b.answer });
    }
    if (p === "/fake/cloud/v1/home") {
      if (!state.sessions.has(bearer)) return json(res, 401, { error: "unauthorized", words: "KIFF did not accept this sign-in" });
      const fixture = JSON.parse(await readFile(path.join(ROOT, "contracts", state.home), "utf8"));
      // A test may add Needs you's parts Home serves (Coach waiting, a taf's question, an app to sign in again).
      return json(res, 200, state.homeNeeds ? { ...fixture.answer, ...state.homeNeeds } : fixture.answer);
    }
    // tafs cloud's chats: Coach's from its contract, a taf's starting with a question its run waits on the person with.
    if (p.startsWith("/fake/cloud/v1/") && p !== "/fake/cloud/v1/home" && !state.sessions.has(bearer)) return json(res, 401, { error: "unauthorized" });
    // Your brief (`GET /v1/brief?label=`): a test's own (`brief`), else none (404), so Needs you shows as before; Later
    // (`POST …/decisions/{id}/later`) is kept in `sent`, refused 409 for an urgent one.
    if (p === "/fake/cloud/v1/brief" && req.method === "GET") {
      state.sent?.push({ route: "brief", label: url.searchParams.get("label") });
      // A session KIFF ended while the brief was read, where a test asks for it.
      if (state.briefEnded) return json(res, 401, { error: "invalid_token" });
      return state.brief ? json(res, 200, state.brief) : json(res, 404, { error: "not_found" });
    }
    const laterOf = /^\/fake\/cloud\/v1\/brief\/decisions\/([^/]+)\/later$/.exec(p);
    if (laterOf && req.method === "POST") {
      const id = decodeURIComponent(laterOf[1]);
      state.sent?.push({ route: "later", id });
      const d = state.brief?.decisions?.find((x) => x.id === id);
      if (!d) return json(res, 404, { error: "not_found" });
      if (d.urgent) return json(res, 409, { error: "urgent", code: "urgent" });
      return json(res, 200, { id, until: state.brief.next_at ?? "2026-11-01T17:00:00.000Z" });
    }
    // The gallery and the balance the sidebar reads; a test that sets either to null gets a tafs cloud without it (404).
    if (p === "/fake/cloud/v1/recipes/gallery" && req.method === "GET") {
      if (!state.gallery) return json(res, 404, { error: "not_found" });
      return json(res, 200, JSON.parse(await readFile(path.join(ROOT, state.gallery), "utf8")));
    }
    // A taf's runs, then a run's report, from tafs cloud's contracts; a test sets `state.runs` to null for runs that don't read.
    const runsOf = /^\/fake\/cloud\/v1\/tafs\/([^/]+)\/runs(?:\/([^/]+))?$/.exec(p);
    if (runsOf && req.method === "GET") {
      const file = runsOf[2] ? state.report : state.runs;
      if (!file) return json(res, 500, { error: "internal" });
      return json(res, 200, JSON.parse(await readFile(path.join(ROOT, "contracts", file), "utf8")).answer);
    }
    if (p === "/fake/cloud/v1/recipes" && req.method === "GET") {
      const home = JSON.parse(await readFile(path.join(ROOT, "contracts", "recipes-home.json"), "utf8")).answer;
      const gallery = JSON.parse(await readFile(path.join(ROOT, "ios/Tafs/Samples/gallery.json"), "utf8"));
      const answer = { ...home, categories: gallery.categories, recipes: gallery.recipes };
      return json(res, 200, state.editRecipes ? state.editRecipes(answer) : answer);
    }
    // The period's credits, tafs cloud's shape (`GET /v1/usage/credits`, `?period=previous`): `credits` by period, a
    // status in `creditsFail` refusing each read.
    if (p === "/fake/cloud/v1/usage/credits" && req.method === "GET") {
      const period = url.searchParams.get("period") === "previous" ? "previous" : "current";
      state.sent.push({ route: "usage/credits", period });
      if (state.creditsFail) return json(res, state.creditsFail, { error: "unavailable", words: "Credits are being counted. Try again in a minute." });
      return json(res, 200, state.credits[period]);
    }
    // Download my data: tafs cloud's answer, with a start's planque proof checked as planque checks a device's read.
    if (p === "/fake/cloud/v1/me/data-export") {
      if (state.dataExportOff) return json(res, 404, { error: "data_export_off" });
      if (req.method === "POST") {
        const sent = JSON.parse(raw || "{}");
        const tenant = [...state.sessions.values()][0]?.tenant ?? "";
        const uri = `/v1/accounts/${encodeURIComponent(tenant)}/export/mine`;
        const m = /^t=([^,]+),v1=([^,]+),d=(.+)$/.exec(sent.planque_signatures?.mine ?? "");
        const message = m && ["planque.request.v1", `http://${req.headers.host}/fake/planque`, tenant, "GET", uri, createHash("sha256").update("").digest("hex"), m[1]].join("\n");
        const mine = Boolean(m && m[3] === "dev_fake_web" && [...state.sessions.values()].some((x) =>
          createVerify("SHA256").update(message).verify(createPublicKey({ key: Buffer.from(x.pub, "base64url"), format: "der", type: "spki" }), Buffer.from(m[2], "base64"))));
        state.sent.push({ route: "data-export/start", keys: Object.keys(sent).sort(), proofs: Object.keys(sent.planque_signatures ?? {}).sort(), mine });
        if (state.dataExportFail) return json(res, state.dataExportFail, { error: "refused" });
        state.dataExport = { status: "preparing", at: "2026-12-19T15:00:00.000Z", reads: state.dataExportReads };
        return json(res, 200, { status: "preparing", at: state.dataExport.at });
      }
      const d = state.dataExport;
      if (d.status === "preparing" && --d.reads < 0) state.dataExport = { status: "ready", at: d.at, size: 48213504, url: "https://downloads.example/exp_1", expires: "2026-12-19T15:01:00.000Z" };
      const { reads, ...answer } = state.dataExport;
      state.sent.push({ route: "data-export/read", status: answer.status });
      return json(res, 200, answer);
    }
    if (p === "/fake/cloud/v1/usage/balance" && req.method === "GET") {
      return state.balance ? json(res, 200, state.balance) : json(res, 404, { error: "not_found" });
    }
    // Account › Brand: the account's signed kit, as its contract (named links), or `state.brand` as a test sets it. The
    // logo is read only at its signed hash's path; the contract's kit has none, so a logo read is a 404.
    if (p === "/fake/cloud/v1/brand" && req.method === "GET") {
      return json(res, 200, state.brand ?? JSON.parse(await readFile(path.join(ROOT, "contracts", "brand-kit-v2.json"), "utf8")).answer);
    }
    if (/^\/fake\/cloud\/v1\/brand\/logo\/[0-9a-f]{64}$/.test(p) && req.method === "GET") {
      // `state.brandLogo`: the bytes served at any logo path, as a test sets them (other bytes than the signed ones, too).
      if (!state.brandLogo) return json(res, 404, { error: "not_found" });
      res.writeHead(200, { "content-type": "image/png", "content-length": state.brandLogo.length });
      return res.end(state.brandLogo);
    }
    // Setup: Coach, or with `state.noCoach` the first start tafs cloud builds for an account with none, from its contract.
    if (p === "/fake/cloud/v1/setup") {
      if (!state.noCoach) return json(res, 200, { setup: { id: "coach-1" } });
      return json(res, 200, JSON.parse(await readFile(path.join(ROOT, "contracts", "setup-start.json"), "utf8")).answer);
    }
    // The AI-data consent, as its contract writes it: version 5; a yes to another version is a 409 with the words again.
    if (p === "/fake/cloud/v1/me/ai-consent") {
      const cases = JSON.parse(await readFile(path.join(ROOT, "contracts", "ai-consent.json"), "utf8")).cases;
      const notYet = cases.find((c) => c.name === "not given yet").body;
      // A yes at an earlier version: what's new, until the person answers it (Allow, or Not now kept by upgrade-seen).
      const earlier = cases.find((c) => c.name === "an earlier yes, with what's new").body;
      const seen = () => { const b = structuredClone(earlier); delete b.consent.upgrade; return b; };
      // Withdraw: from now on, not given.
      if (req.method === "DELETE") {
        state.sent.push({ route: "ai-consent-withdraw" });
        // A test may have tafs cloud refuse it: the consent stays given.
        if (state.withdrawRefused) return json(res, state.withdrawRefused, { error: "unavailable" });
        state.aiConsent = "withdrawn";
        // A test may have the read after it fail.
        if (state.readFailsAfterWithdraw) state.consentReadFails = true;
        return json(res, 200, cases.find((c) => c.name === "withdrawn").body);
      }
      if (req.method === "GET" && state.consentReadFails) { state.consentReadFails = false; return json(res, 503, { error: "unavailable" }); }
      if (req.method === "GET" && state.aiConsent === "withdrawn") return json(res, 200, cases.find((c) => c.name === "withdrawn").body);
      if (req.method === "GET") return json(res, 200, state.aiConsent === "given" ? cases.find((c) => c.name === "given").body
        : state.aiConsent === "earlier" ? earlier : state.aiConsent === "seen" ? seen() : notYet);
      const b = JSON.parse(raw || "{}");
      state.sent.push({ route: "ai-consent", body: b });
      // A test may have the words change once while the screen is up: the first yes is to the old words, so it's a 409
      // naming the new version, which the next yes then gives.
      if (state.wordsChangeTo && b.version !== state.wordsChangeTo) {
        const again = structuredClone(cases.find((c) => c.name === "a yes from an older screen").body);
        again.consent.version = state.wordsChangeTo;
        again.consent.words.title = "Your data and the AI, updated";
        return json(res, 409, again);
      }
      if (b.version !== (state.wordsChangeTo ?? notYet.consent.version)) return json(res, 409, cases.find((c) => c.name === "a yes from an older screen").body);
      state.aiConsent = "given";
      return json(res, 200, cases.find((c) => c.name === "given").body);
    }
    // Not now on what's new (tafs#3692): kept for the person; an old screen's version is a 409 with the consent again.
    // A test may have tafs cloud not know the route yet (404), or hold its answer until `release` is called.
    if (p === "/fake/cloud/v1/me/ai-consent/upgrade-seen" && req.method === "POST") {
      const b = JSON.parse(raw || "{}");
      state.sent.push({ route: "upgrade-seen", body: b });
      if (state.upgradeSeenMissing) return json(res, 404, { error: "not_found" });
      if (state.holdUpgradeSeen) await new Promise((r) => { state.release = r; });
      const earlier = JSON.parse(await readFile(path.join(ROOT, "contracts", "ai-consent.json"), "utf8")).cases.find((c) => c.name === "an earlier yes, with what's new").body;
      if (b.version !== earlier.consent.version) return json(res, 409, earlier);
      state.aiConsent = "seen";
      const kept = structuredClone(earlier);
      delete kept.consent.upgrade;
      return json(res, 200, kept);
    }
    // Connect apps, from its contracts: the first page, the provider's next page, a search.
    if (p === "/fake/cloud/v1/connect/apps" && req.method === "GET") {
      const q = url.searchParams;
      state.sent.push({ route: "connect-apps", query: Object.fromEntries(q) });
      if (state.appsFail) return json(res, 503, { error: "unavailable" });
      // A test may have one search answer late, after a newer one.
      if (state.appsSlowFor && q.get("q") === state.appsSlowFor) {
        await new Promise((r) => setTimeout(r, 800));
        return json(res, 200, JSON.parse(await readFile(path.join(ROOT, "contracts", "connect-apps.json"), "utf8")).answer);
      }
      // A capture may serve another answer of tafs cloud's for the first page: the store's sample, which the iPad's shows.
      if (state.appsAnswer && !q.get("cursor") && !(q.get("q") ?? "").trim()) return json(res, 200, structuredClone(state.appsAnswer));
      const file = q.get("cursor") ? (q.get("provider") === "p" && q.get("cursor") === "cur_2" ? "connect-apps-next.json" : null) : (q.get("q") ?? "").trim() ? "connect-apps-search.json" : "connect-apps.json";
      if (!file) return json(res, 400, { error: "bad_cursor" });
      return json(res, 200, JSON.parse(await readFile(path.join(ROOT, "contracts", file), "utf8")).answer);
    }
    // One case: every call about the same thing, oldest first, and the latest step that didn't go through; none is 404.
    const rc = /^\/fake\/cloud\/v1\/record\/cases\/([^/]+)$/.exec(p);
    if (rc && req.method === "GET") {
      const about = decodeURIComponent(rc[1]);
      state.sent.push({ route: "record/case", about });
      if (state.recordFail) return json(res, state.recordFail, { error: "unavailable" });
      const steps = state.record.filter((e) => e.about?.toLowerCase() === about.toLowerCase()).reverse();
      if (!steps.length) return json(res, 404, { error: "not found", words: "No call of yours is about that." });
      const bad = [...steps].reverse().find((e) => e.kind === "not_done" || e.kind === "refused");
      return json(res, 200, { about: steps.at(-1).about, steps, ...(bad ? { failed: { id: bad.id, words: `${bad.title} didn't go through: ${bad.detail}` } } : {}) });
    }
    // The Calendar, tafs cloud's shape (`GET /v1/calendar?from=&to=`): every occurrence still to come in the range, each
    // with its day, time and minute in the account's zone (`calendarZone`). Rae runs every day at 09:00; on the day after
    // tomorrow a dense check is folded into one event ×108 at 06:30; a taf this person doesn't list (Bo) follows up at
    // 19:30 tomorrow. `calendarFail` answers with that status; `calendarHalted` serves the halted line.
    if (p === "/fake/cloud/v1/calendar" && req.method === "GET") {
      const from = url.searchParams.get("from") ?? "", to = url.searchParams.get("to") ?? "";
      state.sent.push({ route: "calendar", from, to });
      if (state.calendarFail) return json(res, state.calendarFail, { error: "unavailable" });
      const zone = state.calendarZone;
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      const plus = (n) => new Date(Date.parse(today + "T12:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
      const ev = (taf, name, color, kind, day, time, words, count) => ({ taf, name, color, kind, at: `${day}T${time}:00Z`, day, time, minute: Number(time.slice(0, 2)) * 60 + Number(time.slice(3)), words, ...(count ? { count } : {}) });
      const events = [];
      if (state.calendarHalted) return json(res, 200, { time_zone: zone, events: [], words: "Halted: nothing runs until it's resumed", more: false, halted: true });
      for (let d = from; d && d <= to; d = new Date(Date.parse(d + "T12:00:00Z") + 86_400_000).toISOString().slice(0, 10)) {
        if (d < today) continue;
        events.push(ev("taf-aaaa0000000000000000", "Rae", 0, "schedule", d, "09:00", "Every day at 09:00"));
        if (d === plus(2)) events.push(ev("taf-aaaa0000000000000000", "Rae", 0, "schedule", d, "06:30", "Every 5 minutes", 108));
        if (d === plus(1)) events.push(ev("taf-bbbb0000000000000000", "Bo", 1, "follow_up", d, "19:30", "A follow-up it set"));
      }
      events.push({ taf: "broken" });
      return json(res, 200, { time_zone: zone, events, words: `${events.length - 1} to come`, more: false, halted: false });
    }
    // Export receipts, tafs cloud's shape: the range it covers, KIFF's receipts as issued, their CSV, and how many calls
    // have none yet. At most 92 days; `exportFail` answers with that status and a refusal's words.
    if (p === "/fake/cloud/v1/record/receipts" && req.method === "GET") {
      const from = url.searchParams.get("from") ?? "", to = url.searchParams.get("to") ?? "";
      state.sent.push({ route: "record/receipts", from, to, signed: Boolean(req.headers["kiff-device-signature"] || req.headers["planque-device-signature"]) });
      if (state.exportFail) return json(res, state.exportFail, { error: "forbidden", words: "Only someone who sees every taf's Record can export its receipts." });
      const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
      if (!(days >= 1 && days <= 92)) return json(res, 400, { error: "a range is 1 to 92 days" });
      const receipts = state.record.filter((e) => e.call?.receipt?.status === "signed").map((e) => ({ trace_id: e.call.receipt.trace_id, at: e.at }));
      const csv = "at,taf,title,amount,receipt\n" + state.record.filter((e) => e.call?.receipt).map((e) => [e.at, e.taf.name, e.title, e.amount_text ?? "", e.call.receipt.trace_id].join(",")).join("\n") + "\n";
      return json(res, 200, { from, to, receipts, csv, missing: state.exportMissing });
    }
    // The Record, tafs cloud's shape: the calls found, the same calls by day, a cursor, the end's words, nothing found's.
    if (p === "/fake/cloud/v1/record" && req.method === "GET") {
      const q = (url.searchParams.get("q") ?? "").trim(), cursor = url.searchParams.get("cursor");
      state.sent.push({ route: "record", query: Object.fromEntries(url.searchParams) });
      if (state.recordFail) return json(res, state.recordFail, { error: "unavailable" });
      if (q.length > 100) return json(res, 400, { error: "a search is at most 100 characters" });
      if (cursor && state.recordChanged) { state.recordChanged = false; return json(res, 409, { error: "The Record changed; search again to see the newest", code: "record_changed" }); }
      if (state.recordSlowFor && q === state.recordSlowFor) await new Promise((r) => setTimeout(r, 800));
      const found = state.record.filter((e) => !q || [e.title, e.detail, e.about, e.amount_text].some((x) => typeof x === "string" && x.toLowerCase().includes(q.toLowerCase())));
      const from = cursor ? Number(cursor.slice(4)) : 0;
      const entries = found.slice(from, from + state.recordPage), more = from + state.recordPage < found.length;
      const groups = [];
      for (const e of entries) {
        const day = e.at.slice(0, 10);
        let g = groups.find((x) => x.id === day);
        if (!g) groups.push((g = { id: day, title: day, entries: [] }));
        g.entries.push(e);
      }
      return json(res, 200, { q, hint: "Search by order, invoice, amount or action", entries, groups,
        ...(more ? { next_cursor: `cur_${from + state.recordPage}` } : { end_words: "That's everything." }),
        ...(!entries.length && !more && q ? { none_words: `Nothing matches “${q}”.` } : {}) });
    }
    // A taf's calls, by KIFF's key for each and the value it acted on: what names a Record line.
    const tc = /^\/fake\/cloud\/v1\/tafs\/([^/]+)\/calls$/.exec(p);
    if (tc && req.method === "GET") {
      const id = decodeURIComponent(tc[1]);
      state.sent.push({ route: "taf/calls", id });
      return json(res, 200, { calls: state.tafCalls[id] ?? [] });
    }
    // Report this payment: no body, nothing signed; tafs cloud has KIFF mark the receipt and halts the taf.
    const rp = /^\/fake\/cloud\/v1\/record\/([^/]+)\/report$/.exec(p);
    if (rp && req.method === "POST") {
      const trace = decodeURIComponent(rp[1]);
      state.sent.push({ route: "record/report", trace, signed: Boolean(req.headers["kiff-device-signature"] || req.headers["planque-device-signature"]) });
      if (state.reportFail) return json(res, state.reportFail, { error: "unavailable" });
      for (const e of state.record) if (e.report?.trace_id === trace) { e.reported_at = new Date().toISOString(); delete e.report; }
      return json(res, 200, { reported: true });
    }
    // A taf's open trial and its own chat. Starting one, Install and Go back aren't the web's: the fake answers none.
    const tr = /^\/fake\/cloud\/v1\/tafs\/([^/]+)\/trial(?:\/(conversation|messages))?$/.exec(p);
    if (tr) {
      const id = decodeURIComponent(tr[1]);
      if (!tr[2] && req.method === "GET") return json(res, 200, { trial: state.trial });
      if (!state.trial) return json(res, 409, { error: "no open trial" });
      if (tr[2] === "conversation" && req.method === "GET") return json(res, 200, { messages: state.trialMessages, components: [], working: false, steering: [] });
      if (tr[2] === "messages" && req.method === "POST") {
        const b = JSON.parse(raw || "{}");
        state.sent.push({ id, route: "trial/messages", body: b });
        state.trialMessages.push({ id: `tm_${state.trialMessages.length + 1}`, from: "owner", text: b.text, at: new Date().toISOString() },
          { id: `tm_${state.trialMessages.length + 2}`, from: "taf", text: "Version 2 here: done.", at: new Date().toISOString() });
        return json(res, 200, { session: state.trial.session ?? "s_trial" });
      }
      return json(res, 404, { error: "not found" });
    }
    // A halt, a taf's or the account's: read, or halted with one call and no key. Resume is never asked of the fake.
    const halt = /^\/fake\/cloud\/v1\/(?:tafs\/([^/]+)\/)?halt$/.exec(p);
    if (halt) {
      const key = halt[1] ? decodeURIComponent(halt[1]) : "";
      const now = state.halts[key] ?? { state: "running", halted_at: null, runtime: false, kiff: false, planque: false, account: false, stopped: 0 };
      if (req.method === "GET") {
        state.sent.push({ id: key, route: "halt", method: "GET" });
        // Halting at the POST, Halted once read again: every part holds it.
        if (now.state === "halting") state.halts[key] = { ...now, state: "halted", halted_at: "2026-12-19T09:00:00Z", kiff: true, planque: true };
        return json(res, 200, { halt: now, held_count: 0, ...(key === "" && state.haltSheet ? { sheet: state.haltSheet } : {}), ...(now.state === "halted" && state.haltHeldLine ? { held_line: state.haltHeldLine } : {}) });
      }
      if (req.method === "POST") {
        state.sent.push({ id: key, route: "halt", method: "POST", body: JSON.parse(raw || "{}") });
        if (state.haltRefused) return json(res, state.haltRefused.status, state.haltRefused.body);
        state.halts[key] = { ...now, state: "halting", runtime: true };
        return json(res, 200, { halt: state.halts[key] });
      }
      return json(res, 404, { error: "not found" });
    }
    // The account's tafs (`GET /v1/tafs`) and a taf's Setup (`GET /v1/tafs/{id}/setup`): tafs cloud's contracts, or a test's
    // own (`tafsList`, `setups[id]`); null answers 503. Each read kept in `sent`.
    if (p === "/fake/cloud/v1/tafs" && req.method === "GET") {
      state.sent.push({ route: "tafs" });
      if (state.tafsList === null) return json(res, 503, { error: "unavailable" });
      return json(res, 200, state.tafsList ?? JSON.parse(await readFile(path.join(ROOT, "contracts", "tafs.json"), "utf8")).answer);
    }
    const setupOf = /^\/fake\/cloud\/v1\/tafs\/([^/]+)\/setup$/.exec(p);
    if (setupOf && req.method === "GET") {
      const id = decodeURIComponent(setupOf[1]);
      state.sent.push({ id, route: "setup" });
      const own = state.setups?.[id];
      if (own === null) return json(res, 503, { error: "unavailable" });
      // As tafs cloud: its connections only with this device's planque proof, else its words saying so and none.
      const proved = Boolean(req.headers["planque-device-signature"]);
      state.sent.push({ id, route: "setup-proof", proved });
      if (own) return json(res, 200, proved ? own : { ...own, connections: [], connections_error: "Connect this device to read its connected apps" });
      const answer = JSON.parse(await readFile(path.join(ROOT, "contracts", proved ? "taf-setup-connected.json" : "taf-setup.json"), "utf8")).answer;
      return json(res, 200, proved ? answer : { ...answer, connections: [], connections_error: "Connect this device to read its connected apps" });
    }
    // Improve in Coach (`POST /v1/tafs/{id}/improve` with `{text}`): a new Coach conversation on the taf, kept in `sent`.
    const improveOf = /^\/fake\/cloud\/v1\/tafs\/([^/]+)\/improve$/.exec(p);
    if (improveOf && req.method === "POST") {
      const b = JSON.parse(raw || "{}");
      state.sent.push({ id: decodeURIComponent(improveOf[1]), route: "improve", text: b.text });
      if (typeof b.text !== "string" || !b.text.trim()) return json(res, 400, { error: "text is required" });
      return json(res, 200, { session: "s_improve", new_session: true, message: { id: "m_improve" } });
    }
    // What starts it (`GET /v1/tafs/{id}/knob`): a test's own (`knobs[id]`), else a schedule and an app event; null answers 503.
    const knobOf = /^\/fake\/cloud\/v1\/tafs\/([^/]+)\/knob$/.exec(p);
    if (knobOf && req.method === "GET") {
      const id = decodeURIComponent(knobOf[1]);
      state.sent.push({ id, route: "knob" });
      const own = state.knobs?.[id];
      if (own === null) return json(res, 503, { error: "unavailable" });
      return json(res, 200, own ?? { wakes: [
        { id: "trg_schedule_1", kind: "schedule", label: "Weekdays 09:00", words: "Every weekday at 09:00", on: true },
        { id: "trg_event_1", kind: "app_event", label: "New ticket", words: "When a ticket comes in on Zendesk", on: true },
        { id: "trg_follow_1", kind: "follow_up", label: "Check again", words: "Check ticket #4825 again", expires: "2026-11-04T09:00:00.000Z", on: true },
      ], results: [
        { id: "res_door_reply", place: "door_reply", label: "Reply to the sender", words: "", on: true },
        { id: "res_notion", place: "notion", label: "A row in Notion", words: "Each answered ticket, in the Support log", on: true },
      ], setting: { wakes: [], busy: "skip", results: [] } });
    }
    // Forget (`DELETE /v1/tafs/{id}/memory/{note}`): that note goes from the taf's notes; `forgetFails` answers 503 instead.
    const forget = /^\/fake\/cloud\/v1\/tafs\/([^/]+)\/memory\/([^/]+)$/.exec(p);
    if (forget && req.method === "DELETE") {
      const id = decodeURIComponent(forget[1]), note = decodeURIComponent(forget[2]);
      state.sent.push({ id, route: "forget", note });
      if (state.forgetFails) return json(res, 503, { error: "unavailable" });
      state.notes = { ...state.notes, [id]: (state.notes?.[id] ?? defaultNotes()).filter((n) => n.id !== note) };
      return json(res, 200, { forgotten: note });
    }
    // Its notes (`GET /v1/tafs/{id}/memory`, `?all=true` from See all): a test's own (`notes[id]`), else two; null answers 503.
    const notesOf = /^\/fake\/cloud\/v1\/tafs\/([^/]+)\/memory$/.exec(p);
    if (notesOf && req.method === "GET") {
      const id = decodeURIComponent(notesOf[1]);
      state.sent.push({ id, route: "memory", query: Object.fromEntries(url.searchParams) });
      const own = state.notes?.[id];
      if (own === null) return json(res, 503, { error: "unavailable" });
      return json(res, 200, { notes: own ?? defaultNotes() });
    }
    // A taf's Activity tab: its calls, its work and the runs it kept; Run now, Answer within and Send again, each kept in `sent`.
    const tab = /^\/fake\/cloud\/v1\/tafs\/([^/]+)\/(activity|work|work\/runs|run|promise|requests\/([^/]+)\/deliveries\/([^/]+)\/send)$/.exec(p);
    if (tab) {
      const id = decodeURIComponent(tab[1]);
      const route = tab[2].startsWith("requests/") ? "send" : tab[2];
      if (req.method === "GET") state.sent.push({ id, route, query: Object.fromEntries(url.searchParams) });
      if (route === "activity" && req.method === "GET") {
        if (state.activity === null) return json(res, 503, { error: "unavailable" });
        if (state.activity) {
          const page = state.activity[url.searchParams.get("cursor") ?? ""];
          return page ? json(res, 200, page) : json(res, 400, { error: "bad_cursor" });
        }
        const answer = JSON.parse(await readFile(path.join(ROOT, "contracts", "taf-activity.json"), "utf8")).answer;
        return json(res, 200, { ...answer, filter: url.searchParams.get("filter") ?? "all" });
      }
      if (route === "work" && req.method === "GET") return state.work ? json(res, 200, { taf: id, ...state.work }) : json(res, 503, { error: "unavailable" });
      if (route === "work/runs" && req.method === "GET") return state.kept ? json(res, 200, state.kept) : json(res, 503, { error: "unavailable" });
      const b = JSON.parse(raw || "{}");
      if (route === "run" && req.method === "POST") {
        state.sent.push({ id, route, body: b });
        return json(res, state.runNow.status, state.runNow.body);
      }
      if (route === "promise" && req.method === "PUT") {
        state.sent.push({ id, route, body: b });
        if (b.hours !== null && !(Number.isInteger(b.hours) && b.hours >= 1 && b.hours <= 168)) return json(res, 400, { error: "hours is a whole number from 1 to 168, or null for no promise" });
        if (b.hours === null) delete state.work.promise; else state.work.promise = { hours: b.hours };
        return json(res, 200, { taf: id, promise: b.hours === null ? null : { hours: b.hours } });
      }
      if (route === "send" && req.method === "POST") {
        state.sent.push({ id, route, run: decodeURIComponent(tab[3]), place: decodeURIComponent(tab[4]) });
        const r = state.work?.requests.find((x) => x.id === decodeURIComponent(tab[3]));
        for (const d of r?.deliveries ?? []) if (d.send_again) { delete d.send_again; d.state = "sent"; d.line = "Replied in Slack"; }
        return json(res, 200, { sent: true });
      }
    }
    // A chat by its session (`/conversation/{session}`): a new conversation's only messages are its own.
    const one = /^\/fake\/cloud\/v1\/tafs\/([^/]+)\/conversation\/([^/]+)$/.exec(p);
    if (one) {
      const c = state.chats.get(decodeURIComponent(one[1]));
      const session = decodeURIComponent(one[2]);
      return json(res, 200, { messages: (c?.messages ?? []).filter((m) => m.session === session), components: [] });
    }
    const chat = /^\/fake\/cloud\/v1\/tafs\/([^/]+)\/(conversation|messages|steer|components\/([^/]+)\/answer)$/.exec(p);
    if (chat) {
      const id = decodeURIComponent(chat[1]);
      if (!state.chats.has(id)) state.chats.set(id, await startChat(id));
      const c = state.chats.get(id);
      if (chat[2] === "conversation") return json(res, 200, c);
      const body = JSON.parse(raw || "{}");
      state.sent.push({ id, route: chat[2].split("/")[0], body });
      // A turn, or a questions card's answers, that would start Coach's run wait for the AI-data consent.
      if ((chat[2] === "messages" || (chat[3] && body.answer && typeof body.answer === "object")) && state.aiConsent !== "given") {
        const cases = JSON.parse(await readFile(path.join(ROOT, "contracts", "ai-consent.json"), "utf8")).cases;
        return json(res, 403, cases.find((c) => c.name === "a turn refused for want of it").body);
      }
      if (chat[2] === "messages") {
        // A new conversation's first message starts a chat of its own.
        const session = body.new_chat ? "s_new" + c.messages.length : "s1";
        c.messages.push({ id: "in" + c.messages.length, at: new Date().toISOString(), from: "owner", kind: "message", text: body.text, session });
        // A test may have the answer name no chat.
        return json(res, 200, state.noSessionInAnswer ? {} : { session });
      }
      if (chat[2] === "steer") return json(res, 200, { sent: true });
      const card = c.components.find((x) => x.component?.id === decodeURIComponent(chat[3]));
      if (!card) return json(res, 409, { error: "not_waiting", words: "That question was already answered." });
      // `answerFail` answers a card's answer with that status, the card left waiting.
      if (state.answerFail) return json(res, state.answerFail, { error: "fake_refused" });
      if (body.answer && typeof body.answer === "object") {
        // A questions card's answers, held as tafs cloud holds them: answered, in the person's words.
        const said = Object.values(body.answer).map((a) => a.value ?? a.values?.join(", ") ?? a.own).join(" · ");
        card.answer = { state: "answered", words: said };
        return json(res, 200, { session: card.session ?? "s1", run: "r_answered", status: "running" });
      }
      card.answer = body.answer;
      return json(res, 200, {});
    }
    if (p.startsWith("/fake/")) return json(res, 404, { error: "not_found" });

    // The repository's files the page reads, and nothing else.
    const rel = decodeURIComponent(p.replace(/^\/+/, ""));
    const file = path.resolve(ROOT, rel.endsWith("/") ? rel + "index.html" : rel);
    // SERVED is written with "/"; on Windows path.relative answers with "\\", so it's read in the same form first.
    const served = path.relative(ROOT, file).split(path.sep).join("/");
    if (!file.startsWith(ROOT + path.sep) || !SERVED.some((s) => served.startsWith(s))) return json(res, 404, {});
    try {
      const data = await readFile(file);
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
      res.end(data);
    } catch {
      json(res, 404, {});
    }
  };
}

export function serve(port = 0, state = fakeState()) {
  return new Promise((resolve) => {
    const server = http.createServer(handler(state));
    server.listen(port, "127.0.0.1", () => resolve({ server, state, url: `http://127.0.0.1:${server.address().port}` }));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await serve(Number(process.env.PORT ?? 8787));
  console.log(`tafs on the web, against the fake: ${url}/web/?fake`);
}

/** The Record's calls for the fake: today a payment done, two reads and a held call; yesterday a refusal; before, a call
 * done in tafs. Each is tafs cloud's `RecordEntry`. */
/** The shared signed test receipt (tafs-windows' fixture), as bytes: signed by the test key, never KIFF's. */
export const SIGNED_RECEIPT = readFileSync(path.join(ROOT, "web", "test", "receipt-signed.json"));

/**
 * The Record's entries: four today, one yesterday, one three days back. With `sinceMidnight` (the hours since midnight in
 * the zone the page draws in), each lands on its day whatever the hour: today's within the time since midnight, yesterday's
 * and the older one at about noon. Without it, at fixed hours before now, which a run just after midnight splits.
 */
export function defaultRecord(now = Date.now(), sinceMidnight = undefined) {
  const at = (hoursAgo) => new Date(now - hoursAgo * 3600_000).toISOString();
  const today = (h) => (sinceMidnight === undefined ? h : h * Math.min(1, sinceMidnight / 0.5));
  const daysBack = (days, h) => (sinceMidnight === undefined ? h : sinceMidnight + 24 * (days - 1) + 12);
  const taf = { id: "taf-aaaa0000000000000000", name: "Rae" }, other = { id: "taf-bbbb0000000000000000", name: "Bo" };
  return [
    { id: "r1", at: at(today(0.1)), kind: "done", title: "Paid invoice 1042", detail: "Within its Card · done", time: "09:12", amount_text: "€150.00", about: "Invoice 1042", taf,
      call: { read_only: false, proposal_id: "p1", actor_id: "agt_rae", amount: { value: "150.00", unit: "EUR" }, receipt: { trace_id: "01KTRACE", status: "signed" } }, report: { trace_id: "01KTRACE", at: at(0.1) } },
    { id: "r2", at: at(today(0.2)), kind: "done", title: "Read the orders", detail: "Within its Card · done", time: "09:10", taf, call: { read_only: true } },
    { id: "r3", at: at(today(0.3)), kind: "done", title: "Read the customers", detail: "Within its Card · done", time: "09:08", taf, call: { read_only: true } },
    { id: "r4", at: at(today(0.4)), kind: "held", title: "Refund order 1042", detail: "Waiting for you", time: "09:05", amount_text: "€40.00", about: "Order 1042", taf },
    { id: "r5", at: at(daysBack(1, 26)), kind: "refused", title: "Refund order 977", detail: "Refused by its Card", time: "Yesterday", amount_text: "€900.00", about: "Order 977", taf: other },
    { id: "r6", at: at(daysBack(3, 74)), kind: "in_tafs", title: "Wrote the weekly summary", detail: "Done in tafs", time: "Mon", taf },
  ];
}
