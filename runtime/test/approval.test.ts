import { readFileSync } from "node:fs";
import { buyingKey } from "../src/cloud/buying.js";
import { hasOwnWords, LANGUAGES, type Lang, wordsIn } from "../src/cloud/words/index.js";
import { PAY_WAY_WORDS, payWayWords } from "../src/cloud/pay-way-words.js";
import { en } from "../src/cloud/words/en.js";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentsError } from "../src/cloud/agents.js";
import { SAID_NO, REPLACED_ANSWER, CONNECT_AGAIN, TOOLS_NEXT, readGrant, answerWithin, checkNoApp, sentencesWithin, approvedHandsOffKey, AT_SETUP_ON_MAX, CARD_TIME_APPROVED, CARD_TIME_FIXED, cardTimeLong, FIRST_RUN_UNAPPROVED, FIRST_RUN_UNDRAWN, CARD_TIME_PASSED, cardTimeOf, handsOffShownKey, HANDS_OFF_APPROVED, HANDS_OFF_FIXED, unwordedCard, LOOKUP_CARD_WHOLE, RULES_AGAIN, ANSWER_MAX, ASK_REFUSED, ASK_REFUSED_PAY, GATE_CLOSED, OPENS_UNNEEDED, ASK_REFUSED_BY_RULES, BROWSE_OPENS_OFF, MONEY_LOOKUP_OFF, UNASKED_SAID, LOOKUPS_STILL_ASK, cardGrantOf, refreshConnected, askedInSession, toolsAddedInSession, checkDraft, type DecideContext, connectedKey, SHOW_NOW, approvalWords, ASK_KEPT_MS, DRAW_AGAIN, KEEP_THE_REST, NOT_FINISHED, rulesFirstAnswer, MONEY_NEVER_CANT, MONEY_CARDS_AS_GIVEN, MONEY_UNBUILT, READS_A_DAY, REFUSAL_CLOSED, splitApproval, reportOf, WAITING_DRAFT_KEPT_MS, waitingDraftKey, WORDS, type ApprovalGrant, stepFor, titledWords, ASK_UNHELD, MONEY_UNOPENED } from "../src/cloud/approval.js";
import { CARD_WINDOWS } from "../src/cloud/card-grammar.js";
import { askUnheld, cardsFromRules, cardsKeepRule, covers, isGuard, type AgreedLimit, type AgreedRule, type MoneyCard, grantSuffix } from "../src/cloud/rules.js";
import { triggerOf, wakeOf } from "../src/cloud/triggers.js";
import { approvalAnswerWords, checkedOnReadFor, handle, hourWords, madeAnswer, runsRead, runsReadWords, handleStream, settledApprovalAnswer, type Deps, type HTTPEvent, type Taf } from "../src/cloud/handler.js";
import { sha256 } from "../src/cloud/jcs.js";
import { digest } from "../src/cloud/tafdef.js";
import { TAF_SKILLS } from "../src/taf-skills.js";
import { AI_CONSENT_VERSION } from "../src/cloud/consent.js";
import { contract } from "./contract.js";
import { ITEM_ACTIONS } from "../src/cloud/items-mcp.js";
import { asKIFFDraws, fakeAgents, takesAnswer, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";
import { keys as coachKeys } from "../src/cloud/coach.js";
import { type CardRule, type HeldTool, rulesDigest } from "../src/cloud/agreed-rules.js";

/**
 * An approval card's outcome is tafs cloud's to decide (kiff/tafs#413): the phone says
 * Approve was tapped, tafs cloud reads planque's grant and KIFF's draft and says what to
 * sign, and answers Coach itself when nothing is. The report is checked with KIFF before
 * Coach hears "approved".
 */

const ME = { tenant_id: "t_acme", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage", "keys.manage"] };
/** Ana's colleague, who may read but not manage Cards. */
const CY = { tenant_id: "t_acme", subject: "u_cy", api_key: false, capabilities: ["read"] };
const BO = { tenant_id: "t_other", subject: "u_bo", api_key: false, capabilities: ["read", "cards.manage"] };
const NOW = new Date("2026-10-16T12:00:00Z");
/** What Coach hears once a person signed in to an app that was given no tools yet. */
const NEXT = `failed: Stripe is signed in; ${TOOLS_NEXT}`;
const COACH = "taf-cccc0000000000000000";
const ANA = { requester: { kind: "member" as const, id: "u_ana" } };
const PROOF = "t=2026-10-16T12:00:00Z,v1=synthetic,d=dev_1";
const PROFILE = { kind: "kiff.profile.v1", tools: { refund: { unit: "cents" } } };

/** A draft's Cards where a test is about something else: KIFF never shows a draft without them that Approve signs. */
const ONE_CARD = [{ id: "c1", subject: "refunds-x", grants: [], aggregates: [] }];

/** A grant as planque sends it, its digest the hash of its request, as planque makes it. */
function grant(over: Record<string, unknown> = {}, request: Record<string, unknown> = {}) {
  const req = { agent: "refunds-x", server: "mcp.stripe.com", tools: [{ tool: "refund" }], ...request };
  return { id: "g_1", status: "pending", vendor: "Stripe", digest: sha256(req), request: req, events: [], ...over };
}

/** grant() as planque sends it with digest_v 2: its French words, and the digest over them, the language and the request. */
function grantV2(over: Record<string, unknown> = {}) {
  const g = grant();
  const lang = "fr", text = "Refunds pourra rembourser vos clients sur Stripe";
  return { ...g, digest_v: 2 as number | null, lang: lang as string | undefined, text: text as string | undefined, digest: sha256({ lang, request: g.request, text }), ...over };
}

/** What a draft of rules is completed with. */
interface Completing { version: string; suggested: Array<{ tool: string; on?: string; limit?: number; words?: string; for?: { tool: string } }>; deliver_to?: unknown; chat_lang?: string }

interface Services {
  /** The account's connections KIFF's gateway lists (GET /v1/connections), for the item tools' read. */
  connections?: unknown[];
  /** KIFF's gateway list can't be read (a 503): a check that needs the classes reads again. */
  connectionsDown?: boolean;
  grants: unknown[];
  drafts: Record<string, { status: string; version?: string; agent_id?: string; expires_at?: string; cards?: unknown[]; confirm_key?: string; label?: string; connections?: unknown; category_lines?: unknown; terms?: unknown }>;
  /** What a job's yes gave Coach that KIFF hasn't connected yet (GET /v1/me/coach-given), or a status; none is a KIFF with no such list. */
  coachSigned?: string[] | number;
  /** KIFF going on with it (POST /v1/connections/coach): its answer, -1 for a call that fails, or "never" for one still open. */
  coachGoesOn?: number | "never";
  /** Each time KIFF was asked for either, in order, with what Coach had heard of the card by then. */
  coachAsked?: string[];
  /** Each time planque was asked to connect a job's apps, as asked: its path, session and proof. */
  connects?: Array<{ path: string; session: string; proof?: string }>;
  /** planque's connect fails with this status; -1 is a network that never answered. Unset, it connects as planque does. */
  connectDown?: number;
  /** Grants planque can't open for now: its connect answers `failed` for each. */
  connectFails?: string[];
  /** How this session approves, as KIFF shows it (`approval_mode`): "passkey" on a computer. */
  approvalMode?: string;
  /** What KIFF answers the device-signature check: signed, or a status. */
  signed: true | number;
  /** KIFF's code with a refused signature (`error`), as its 400s and 403s send it. */
  signedCode?: string;
  /** KIFF's word for how a refused request goes on, beside its refusal. */
  goOn?: string;
  /** Which key KIFF says signed, and the window it named (kiff/tafs#494); none, as a KIFF from before. */
  signedKey?: string;
  signedWindow?: { id: string; open: boolean };
  /** Every signature check KIFF was asked, as sent. */
  checks: Array<Record<string, unknown>>;
  proofs: string[];
  /** The Accept-Language of each read of planque's grant list, "" for none. */
  grantLangs?: string[];
  /** The account's Cards, as KIFF lists them (GET /v1/me/mandates); a status when the list fails. */
  mandates: unknown[] | number;
  /** The account's agents, as KIFF lists them (GET /v1/me/agents); none, as a test that doesn't say. */
  agents?: Array<{ id: string; archived_at?: string }>;
  /** KIFF's agents read fails with this status. */
  agentsDown?: number;
  /** KIFF completing a draft made from rules, as it's asked to. */
  complete?: (draft: string, body: Completing) => Response;
  /** Each withdrawal of a draft KIFF was asked for: whose session, which draft, and how it stood. */
  withdrawn?: string[];
  /** Each request planque was asked to end (DELETE …/grants/{id}/tools): whose session, and which. */
  ended?: string[];
  /** What planque answers that with, a status: 204 unless a test says. */
  endAnswers?: number;
  /** KIFF's withdrawal failing (a status). */
  withdrawDown?: number;
  /** KIFF's draft read failing (a status), as when it's slow past the chat's read. */
  draftDown?: number;
  /** How long planque takes to answer the grants read, as when it's slow past the chat's read (27 Nov: 1.8 to 4 s). */
  grantsDelayMs?: number;
  /** What planque answers for one connection by its id (GET …/grants/{id}), where it isn't the list's: a status, or how long it takes. */
  grantsByID?: Record<string, { status?: number; ms?: number }>;
  /** The connections read by their id, in order. */
  readByID?: string[];
  /** planque refusing the grants read (a status). */
  grantsDown?: number;
  /** Each Card's statement as KIFF answers it (GET /v1/me/mandates/{id}/statement), or a status; none is 404. */
  statements?: Record<string, unknown>;
  /** KIFF's view of Setup's read Card for a re-ask (GET /v1/me/setup-reads/preview), or a status; none is 404. */
  setupReadsView?: Record<string, unknown> | number;
  /** The queries that view was read with, as sent. */
  setupReadsViewed?: string[];
  /** What KIFF says this person may do with Refunds (GET /v1/me/access): use it, unless a test says; a status when the read fails. */
  refundsAccess?: { use: boolean; oversee: boolean; manage: boolean } | number;
}

function services(): Services {
  return { grants: [grant()], drafts: {}, signed: true, checks: [], proofs: [], mandates: [] };
}

/**
 * planque connecting a confirmed draft's apps, as its route does: by KIFF's record of the approval and never the caller's
 * word, each grant opened only while the connection it states is the one that was approved, value by value; one this very
 * approval connected is connected, and one another approval did is changed.
 */
function connectAs(s: Services, path: string, draft: string, headers: Record<string, string>): Response {
  (s.connects ??= []).push({ path, session: headers.authorization ?? "", proof: headers["Planque-Device-Signature"] });
  if (s.connectDown === -1) throw new TypeError("fetch failed");
  if (s.connectDown) return new Response("{}", { status: s.connectDown });
  const d = s.drafts[draft];
  if (d?.status !== "confirmed" && d?.status !== "claimed") return new Response("{}", { status: 403 });
  const connections = (d.connections as Array<{ grant: string; app: string }>).map((c) => {
    const g = (s.grants as Array<{ id: string; status: string; job_connection?: unknown; job_yes?: string }>).find((x) => x.id === c.grant);
    if (s.connectFails?.includes(c.grant)) return { grant: c.grant, app: c.app, status: "failed" };
    if (g?.status === "connected" && g.job_yes === draft) return { grant: c.grant, app: c.app, status: "connected" };
    if (!g?.job_connection || sha256(g.job_connection) !== sha256(c)) return { grant: c.grant, app: c.app, status: "changed" };
    s.grants = s.grants.map((x) => (x === g ? { ...g, status: "connected", job_yes: draft, job_connection: undefined } : x));
    return { grant: c.grant, app: c.app, status: "connected" };
  });
  return new Response(JSON.stringify({ connections }), { status: 200 });
}

function net(s: Services) {
  return (async (url: string, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    if (url.startsWith("https://planque.test/")) {
      const job = /^https:\/\/planque\.test(\/v1\/accounts\/t_acme\/drafts\/([^/]+)\/connect)$/.exec(url);
      if (job && init?.method === "POST") return connectAs(s, job[1]!, decodeURIComponent(job[2]!), headers);
      const ends = /\/v1\/accounts\/t_acme\/grants\/([^/?]+)\/tools$/.exec(url)?.[1];
      if (ends && init?.method === "DELETE") {
        (s.ended ??= []).push(`${headers.authorization?.replace("Bearer ", "")} ${ends}`);
        return new Response(null, { status: s.endAnswers ?? 204 });
      }
      const byID = /\/v1\/accounts\/t_acme\/grants\/([^/?]+)$/.exec(url)?.[1];
      if (byID && (init?.method ?? "GET") === "GET") {
        if (!headers.authorization?.startsWith("Bearer ") || headers["Planque-Device-Signature"]) return new Response("{}", { status: 401 });
        (s.readByID ??= []).push(byID);
        const { status, ms } = s.grantsByID?.[byID] ?? {};
        const found = s.grants.find((g) => g.id === byID);
        if (ms) await new Promise((resolve) => setTimeout(resolve, ms));
        return status || !found ? new Response("{}", { status: status ?? 404 }) : new Response(JSON.stringify(found), { status: 200 });
      }
      // planque takes each signed proof once (verifySigned), where the test asks for it.
      s.proofs.push(headers["Planque-Device-Signature"] ?? "");
      (s.grantLangs ??= []).push(headers["accept-language"] ?? "");
      if (!headers["Planque-Device-Signature"]) return new Response("{}", { status: 401 });
      const grants = s.grants;
      if (s.grantsDelayMs) await new Promise((resolve) => setTimeout(resolve, s.grantsDelayMs));
      if (s.grantsDown) return new Response("{}", { status: s.grantsDown });
      return new Response(JSON.stringify({ grants }), { status: 200 });
    }
    const token = String(headers.authorization ?? "").replace("Bearer ", "");
    // ana-ro: Ana on a session whose role can't manage Cards (view only).
    // ana-ed: Ana as an editor, who manages Cards and no keys: KIFF takes no draft's yes from her.
    // taf-key: a taf's own agent key, with every capability its account has.
    const me = token === "ana" ? ME : token === "ana-ro" ? { ...ME, capabilities: ["read"] } : token === "ana-ed" ? { ...ME, capabilities: ["read", "cards.manage"] } : token === "bo" ? BO : token === "cy" ? CY
      : token === "taf-key" ? { ...ME, subject: "mail-echo", api_key: true, agent_id: "mail-echo" } : undefined;
    if (!me) return new Response("{}", { status: 401 });
    if (url.endsWith("/v1/me/access")) return typeof s.refundsAccess === "number" ? new Response("{}", { status: s.refundsAccess })
      : new Response(JSON.stringify({ agents: { "setup-acme": { use: true, oversee: false, manage: true }, "refunds-x": s.refundsAccess ?? { use: true, oversee: false, manage: false } } }), { status: 200 });
    if (url.endsWith("/v1/me")) return new Response(JSON.stringify({ ...me, ...(s.approvalMode ? { approval_mode: s.approvalMode } : {}) }), { status: 200 });
    if (url.endsWith("/v1/me/device-signature")) {
      s.checks.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return s.signed === true ? new Response(JSON.stringify({ signed: true, grant: "dg_1", grant_until: "2026-10-16T12:01:30Z", ...(s.signedKey ? { key: s.signedKey } : {}), ...(s.signedWindow ? { window: s.signedWindow } : {}) }), { status: 200 }) : new Response(JSON.stringify({ error: s.signedCode ?? "no", ...(s.goOn ? { go_on: s.goOn } : {}) }), { status: s.signed });
    }
    if (url.endsWith("/v1/me/agents")) {
      if (s.agentsDown) return new Response("{}", { status: s.agentsDown });
      return new Response(JSON.stringify({ agents: s.agents ?? [] }), { status: 200 });
    }
    if (url.includes("/v1/me/setup-reads/preview?")) {
      (s.setupReadsViewed ??= []).push(url.slice(url.indexOf("?") + 1));
      const v = s.setupReadsView;
      return v === undefined ? new Response("{}", { status: 404 }) : typeof v === "number" ? new Response("{}", { status: v }) : new Response(JSON.stringify(v), { status: 200 });
    }
    const statement = url.match(/\/v1\/me\/mandates\/([^/]+)\/statement$/);
    if (statement) {
      const st = s.statements?.[decodeURIComponent(statement[1]!)];
      return st === undefined ? new Response(JSON.stringify({ error: "no such Card" }), { status: 404 }) : typeof st === "number" ? new Response("{}", { status: st }) : new Response(JSON.stringify(st), { status: 200 });
    }
    if (url.endsWith("/v1/me/coach-given")) {
      (s.coachAsked ??= []).push(`${token} reads`);
      return s.coachSigned === undefined ? new Response("{}", { status: 404 }) : typeof s.coachSigned === "number" ? new Response("{}", { status: s.coachSigned })
        : new Response(JSON.stringify({ tools: s.coachSigned }), { status: 200 });
    }
    if (url === "https://mcp.kiff.dev/v1/connections/coach") {
      (s.coachAsked ??= []).push(`${token} ${init?.method} ${String(init?.body)}`);
      if (s.coachGoesOn === -1) throw new TypeError("fetch failed");
      if (s.coachGoesOn === "never") return new Promise<Response>(() => {});
      if (!s.coachGoesOn) s.coachSigned = [];
      return new Response(JSON.stringify({ connected: [], already: [], replaced: [], cards: [] }), { status: s.coachGoesOn ?? 200 });
    }
    if (url.endsWith("/v1/me/mandates")) {
      const listed = s.mandates;
      return typeof listed === "number" ? new Response("{}", { status: listed }) : new Response(JSON.stringify({ mandates: listed }), { status: 200 });
    }
    // KIFF's gateway always answers its list: none set is an empty one (a test of a failed read breaks it with `connectionsDown`).
    if (url.endsWith("/v1/connections")) return s.connectionsDown ? new Response("down", { status: 503 }) : new Response(JSON.stringify({ connections: s.connections ?? [] }), { status: 200 });
    // What only a draft's person can say of it (KIFF's POST …/complete), where a test has a draft made from rules.
    const complete = /\/v1\/me\/agent-drafts\/([^/?]+)\/complete$/.exec(url);
    if (complete && s.complete) return s.complete(complete[1]!, JSON.parse(String(init?.body)) as Completing);
    const draft = /\/v1\/me\/agent-drafts\/([^/?]+)$/.exec(url);
    // KIFF's withdrawal of a draft: one that waits is gone for good, one being tried or approved isn't taken here.
    if (draft && init?.method === "DELETE") {
      const id = decodeURIComponent(draft[1]!), d = s.drafts[id];
      (s.withdrawn ??= []).push(`${token} ${id} ${d?.status}`);
      if (s.withdrawDown) return new Response("{}", { status: s.withdrawDown });
      if (d?.status !== "draft") return new Response(JSON.stringify({ error: "the draft moved" }), { status: d ? 409 : 404 });
      s.drafts[id] = { ...d, status: "discarded" };
      return new Response(null, { status: 204 });
    }
    if (draft) {
      if (s.draftDown) return new Response("{}", { status: s.draftDown });
      const d = s.drafts[decodeURIComponent(draft[1]!)];
      return d ? new Response(JSON.stringify({ id: draft[1], ...asKIFFDraws(d) }), { status: 200 }) : new Response("{}", { status: 404 });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
}

/** Coach (t_acme) paused on an approval card `a1` for grant g_1, with a draft when named. */
/**
 * The rules an owner agreed to for a draft's Cards, for a test that shows none of its own: tafs cloud refuses a draft with
 * no agreed rules, and most tests here are about something else. Each tool a Card covers gets the figures its Cards hold
 * (each call's max, each total but KIFF's own count), with what happens past each as its Card says. A money tool's rule is
 * checked against its Cards with cardsKeepRule, the reader the approval uses: where the Cards don't keep it, no rules are
 * agreed at all (undefined), so a test that expects a signature fails at once with rules_required, never quietly.
 */
export function agreedFromCards(grants: readonly unknown[], cards: readonly unknown[]): AgreedRule[] | undefined {
  return rulesOfCards(grants, cards, true);
}

/**
 * A draft's Cards with each money tool's replaced by exactly the Cards its rules give (cardsFromRules): with the rules
 * required, the only money Cards that sign. For a test whose subject is another check, drafting what Coach drafts.
 */
function ruled(grants: readonly unknown[], cards: readonly unknown[], agent = "refunds-x"): unknown[] {
  const built = cardsFromRules(grants as never, rulesOfCards(grants, cards, false)!, agent);
  const money = built.flatMap((b) => ("cards" in b ? [b] : []));
  const kept = cards.filter((c) => !money.some((b) => covers(c, b.action.trim().toLowerCase())));
  return [...kept, ...money.flatMap((b) => b.cards)];
}

function rulesOfCards(grants: readonly unknown[], cards: readonly unknown[], keep: boolean): AgreedRule[] | undefined {
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  type Grant = { action?: string; opens?: Array<{ class?: string }>; per_action_max?: Array<{ quantity: string; max: number }> };
  type Card = { on_exceed?: string; grants?: Grant[]; aggregates?: Array<{ quantity: string; window: string; limit: number; per?: string }> };
  const out: AgreedRule[] = [];
  const reads: AgreedRule[] = [];
  for (const g of grants as Array<{ request?: { tools?: Array<{ tool?: string; name?: string; read_only?: boolean }> } }>) {
    for (const t of g.request?.tools ?? []) {
      const name = fold(t.name || t.tool);
      const covering = (cards as Card[]).filter((c) => covers(c, name));
      // Reads are open (rulesMismatch): a rule is agreed for each write the Cards cover. With no write, the reads' own
      // rules, so the notice agrees to tools at all (rules: [] agrees to none).
      if (!name || !covering.length) continue;
      if (t.read_only) { reads.push({ tool: t.tool || t.name!, over: covering[0]!.on_exceed === "refuse" ? "refuse" : "ask" }); continue; }
      const limits: AgreedLimit[] = [];
      let over: "ask" | "refuse" | undefined;
      for (const c of covering) {
        const o = c.on_exceed === "refuse" ? "refuse" : "ask";
        over ??= o;
        // One figure per measure, window and item, as a notice holds them (rules.ts limitsOf): the first Card's.
        const add = (l: AgreedLimit) => { if (!limits.some((x) => x.quantity === l.quantity && x.window === l.window && x.per === l.per)) limits.push(l); };
        for (const gr of (c.grants ?? []).filter((x) => fold(x.action) === name)) {
          for (const m of gr.per_action_max ?? []) add({ quantity: m.quantity, window: "call", limit: m.max, over: o });
        }
        for (const a of c.aggregates ?? []) {
          if (!isGuard(a)) add({ quantity: a.quantity, window: a.window, limit: a.limit, over: o, ...(a.per ? { per: a.per } : {}) });
        }
      }
      const rule: AgreedRule = { tool: t.tool || t.name!, over: over!, ...(limits.length ? { limits } : {}) };
      // A money tool, as cardsFromRules builds its Cards: a write whose rule sums an amount. Its Cards are every Card covering it.
      const money = limits.some((l) => l.quantity.startsWith("sum("));
      if (keep && money && !cardsKeepRule(rule, covering as unknown as MoneyCard[])) return undefined;
      out.push(rule);
    }
  }
  return out.length ? out : reads;
}

/** A Card that comes home with a count of 0: every call asks the owner, as "asks you each time" agrees (askUnheld). */
const ASKS_EACH = [{ quantity: "count", limit: 0, window: "calendar_day" }];

async function world(s: Services, card: Record<string, unknown> = {}, opts: { items?: boolean; said?: string; coachSaid?: string; rules?: false; rulesFrom?: unknown[]; asShown?: true; unread?: true; noStore?: true } = {}) {
  let clock = NOW;
  const agents = fakeAgents(() => clock);
  const tafs = memoryTafs();
  const taf: Taf = { id: COACH, name: "Coach", job: "setup", kiffAgent: "setup-acme", nameClaim: "c", created: "2026-10-15T09:00:00Z" };
  tafs.held.set(`t_acme#${COACH}`, taf);
  // The taf being set up, whose agent the grant is for: the phone's prompt names it.
  tafs.held.set("t_acme#taf-rrrr0000000000000000", { id: "taf-rrrr0000000000000000", name: "Refunds", job: "refunds", kiffAgent: "refunds-x", nameClaim: "r", created: "2026-10-15T09:00:00Z" });
  await agents.api.putAgent("t_acme", COACH, {} as never);
  agents.access.set("u_ana", { cards_manage: true });
  const run = await agents.api.startRun("t_acme", COACH, opts.said ?? "Set up refunds", ANA);
  const stored = agents.runs.find((r) => r.id === run.id)!;
  // Coach's own message in the chat before its card, when a test gives one.
  if (opts.coachSaid) agents.say(stored, opts.coachSaid);
  agents.ask(stored, { type: "approval", id: "a1", grant: "g_1", ...card });
  // Bo, on another account, has a Coach by the same id paused on a card by the same id.
  tafs.held.set(`t_other#${COACH}`, { ...taf });
  await agents.api.putAgent("t_other", COACH, {} as never);
  agents.access.set("u_bo", { cards_manage: true });
  const bosRun = await agents.api.startRun("t_other", COACH, "Set up refunds", { requester: { kind: "member", id: "u_bo" } });
  const bosStored = agents.runs.find((r) => r.id === bosRun.id)!;
  agents.ask(bosStored, { type: "approval", id: "a1", grant: "g_1", ...card });
  agents.calls.length = 0;
  const coach = memoryCoach(() => clock);
  /** The phones tafs is open on, and the silent word each heard. */
  const phones: Array<{ token: string; environment: "production"; subject: string; answers: boolean; at: string }> = [];
  const heard: Array<{ token: string; payload: unknown }> = [];
  /** Whether a model turn needs the person's AI consent, as in production (lambda.ts sets it on). */
  let aiConsent = false;
  /**
   * The owner's agreed rules for the card's draft, unless the test shows its own (or says rules: false): shown and agreed
   * before each call, worked out again from the draft as it is then, and never after a notice of the test's.
   */
  const FIXTURE = "rules-from-cards";
  /** Whether the test read the chat since its rules last changed. */
  let readItself = false;
  const agreeDefault = (body: unknown) => {
    // The conversation the request names (an Improve's later session), else the card's.
    const session = (body as { session?: unknown } | undefined)?.session;
    const run = (typeof session === "string" && agents.runs.find((r) => r.session === session)) || stored;
    const list = agents.events.get(run.session);
    if (opts.rules === false || !list) return;
    const mine = (e: { body?: unknown }) => String((e.body as { id?: unknown } | undefined)?.id ?? "").endsWith(FIXTURE);
    const draft = (body as { draft?: string } | undefined)?.draft ?? (card.draft as string | undefined);
    // The rules the owner agreed: from the Cards the test says they agreed to (rulesFrom), else from the draft's own.
    const cards = opts.rulesFrom ?? ((draft && s.drafts[draft]?.cards) || []);
    // No Cards, no rules to agree; and the grants aren't read for it (a test counts their reads).
    if (!cards.length) return;
    const rules = agreedFromCards(s.grants, cards);
    const shown = list.find((e) => mine(e) && e.kind === "component");
    // The same rules shown already: nothing changes in the conversation.
    if (shown && rules && JSON.stringify((shown.body as { rules?: unknown }).rules) === JSON.stringify(rules)) return;
    for (let i = list.length - 1; i >= 0; i--) if (mine(list[i]!)) list.splice(i, 1);
    if (list.some((e) => e.kind === "component" && (e.body as { type?: string; rules?: unknown })?.type === "notice" && Array.isArray((e.body as { rules?: unknown }).rules))) return;
    if (!rules) return;
    // Each figure as the owner reads it: an amount with its currency, a count as a number.
    const text = rules.flatMap((r) => (r.limits ?? []).map((l) => `${r.tool}: ${l.quantity.startsWith("sum(") ? `€${l.limit / 100}` : l.limit} a ${l.window}`)).join("; ") || "The rules.";
    agents.show(run, { type: "notice", id: FIXTURE, tone: "info", text, rules });
    readItself = false;
    agents.show(run, { type: "confirm", id: `ok-${FIXTURE}`, text: "Agree?", agrees: FIXTURE, options: [{ value: "agree", label: "Agree" }] });
    list.push({ session: run.session, run: run.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: `ok-${FIXTURE}`, type: "confirm", answer: "agree", words: "Agree" } } as never);
  };
  /**
   * Coach shows the rules, then the approval under them. The card here is asked first and a test shows its rules after, so
   * those rules are moved above it, unless the test keeps its own order (asShown).
   */
  const rulesAboveApproval = () => {
    if (opts.asShown) return;
    for (const list of agents.events.values()) {
      const type = (e: { body?: unknown }) => (e.body as { type?: unknown } | null)?.type;
      const at = list.findIndex((e) => e.kind === "component" && type(e) === "approval");
      if (at < 0) continue;
      const late = list.slice(at).filter((e) => e.kind === "component" && type(e) === "notice" && Array.isArray((e.body as { rules?: unknown }).rules));
      if (!late.length) continue;
      const rest = list.filter((e) => !late.includes(e));
      const card = list[at]!, before = at ? list[at - 1]!.seq : card.seq - 1;
      late.forEach((e, i) => Object.assign(e, { time: card.time, seq: before + ((card.seq - before) * (i + 1)) / (late.length + 1) }));
      rest.splice(at, 0, ...late);
      list.splice(0, list.length, ...rest);
    }
  };
  /**
   * The chat read an app makes before anyone can tap an approval, which keeps the words the rules were served in. Read as
   * someone who can't manage Cards, over its own copy of the services, so it checks no card ahead of the tap and a test's
   * counts of reads stay the tap's own. A test that reads the chat itself has done it, and one about a chat never read says so
   * (opts.unread).
   */
  const readFirst = async (method: string, path: string) => {
    if (method === "GET" && path.endsWith("/conversation")) readItself = true;
    if (opts.unread || readItself || method !== "POST" || !/\/components\/[^/]+\/approval$/.test(path)) return;
    const calls = agents.calls.length;
    await handle({
      rawPath: `/v1/tafs/${COACH}/conversation`, requestContext: { http: { method: "GET" } }, headers: { authorization: "Bearer ana-ro" },
    }, { ...deps(), fetch: net({ ...s, proofs: [], checks: [], grantLangs: [] }) });
    agents.calls.length = calls;
  };
  const deps = (): Deps => ({
      agents: agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs, names: memoryNames(), slots: memorySlots(), claims: memoryClaims(),
      removals: memoryRemovals(), archived: memoryArchived(),
      push: { get: async () => ({ devices: phones, secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
      apns: { send: async (d, n) => { heard.push({ token: d.token, payload: n.payload }); return "sent" as const; } }, forward: async () => undefined,
      fetch: net(s), now: () => clock, coach: opts.noStore ? undefined : coach, planqueBase: "https://planque.test", kiffBase: "https://api.test", aiConsent,
      // No real wait: a test that needs something to happen while tafs cloud waits says so (onWait).
      sleep: async () => { (s as { onWait?: () => void }).onWait?.(); },
      ...(opts.items ? { publicURL: "https://tafs.test" } : {}),
  });
  const call = async (method: string, path: string, body: unknown, headers: Record<string, string> = {}, query?: string, token = "ana") => {
    agreeDefault(body);
    rulesAboveApproval();
    await readFirst(method, path);
    const event: HTTPEvent = {
      rawPath: path, ...(query ? { rawQueryString: query } : {}), requestContext: { http: { method } },
      headers: { authorization: `Bearer ${token}`, "planque-device-signature": PROOF, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    };
    const r = await handle(event, deps());
    return { status: r.statusCode, body: JSON.parse(r.body) as Record<string, unknown> };
  };
  /** What Coach heard for the card, if anything. */
  const told = () => (stored.requirements ?? []).find((q) => (q.input as { id?: string }).id === "a1")?.result as { answer?: unknown } | undefined;
  const boTold = () => (bosStored.requirements ?? []).find((q) => (q.input as { id?: string }).id === "a1")?.result as { answer?: unknown } | undefined;
  return { agents, tafs, stored, call, told, boTold, coach, phones, screens: heard, at: (d: Date) => { clock = d; }, requireConsent: (on: boolean) => { aiConsent = on; },
    /** The taps to come are on a chat no app read first, but where the test reads it itself. */
    neverRead: () => { opts.unread = true; },
    losesStore: () => { opts.noStore = true; }, deps };
}

const ASK = `/v1/tafs/${COACH}/components/a1/approval`;


/**
 * Drafts as KIFF itself serves them for the rules both services read (kiff/cloud contract/testdata/rules.json), so that a new
 * sentence of KIFF's fails here and not on a person. One total over two tools was refused so: the line drawn names the tools,
 * and the Card's own line, read alone, doesn't.
 */
const SERVED = JSON.parse(readFileSync(new URL("./fixtures/kiff-drafts-served.json", import.meta.url), "utf8")) as Array<{ name: string; cards: Array<{ id: string; lines: string[]; grants: Array<{ action: string; title: string }> }>;
  category_lines: Array<{ category: string; words: string }>; terms: Record<string, string[]>; rules: CardRule[]; rules_digest: string; holds: HeldTool[] }>;

/** What the log's approval_ask line gives as the tap's code: the person reads one sentence for several causes. */
async function codeSaid(tap: () => Promise<unknown>): Promise<unknown> {
  const lines: string[] = [];
  const log = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { lines.push(a.map(String).join(" ")); });
  try {
    await tap();
  } finally {
    log.mockRestore();
  }
  return lines.filter((l) => l.includes('"event":"approval_ask"')).map((l) => (JSON.parse(l) as { code?: unknown }).code).at(-1);
}

/** How many answers are kept that Coach wasn't told. */
const untold = (coach: { held: Map<string, { value?: unknown }> }): number =>
  [...coach.held.values()].filter((v) => (v.value as { told?: unknown } | undefined)?.told === false).length;

describe("an approval card: tafs cloud decides what needs signing", () => {
  it("a new connection: one message for the device's key, and planque's approve body as the phone must send it", async () => {
    const s = services();
    const w = await world(s);
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      outcome: "sign",
      ask: { step: "connect", message: `tafs.connect.v1|t_acme|g_1|${sha256(grant().request)}`, reason: "Connect Stripe to Refunds", planque: { grant: "g_1", body: { digest: sha256(grant().request) } } },
    });
    expect((r.body.ask as { planque: { body: object } }).planque.body).not.toHaveProperty("kiff_profile");
    expect(w.told()).toBeUndefined();
    // planque was read as the phone: its proof forwarded, nothing signed here.
    expect(s.proofs).toEqual([PROOF]);
  });

  it("a browser connection that takes pictures is approved only under the account's picture yes (consent version 3)", async () => {
    const s = services();
    const looks = grant({ provider: "browser" }, { browser: { sites: ["shop.example"], look: true } });
    s.grants = [looks];
    const w = await world(s);
    const ask = () => w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(looks.request) });
    // No yes at 3 on the account: refused before anything is signed, and Coach hears why.
    const refused = await ask();
    expect(refused.body).toMatchObject({ outcome: "answered" });
    expect(String(w.told()?.answer)).toContain("pictures of websites");
    // On another card (this one is answered): a manager allows the current version, the account's picture yes, and the card asks
    // for the device's key.
    const w2 = await world(s);
    expect((await w2.call("POST", "/v1/me/ai-consent", { version: AI_CONSENT_VERSION })).status).toBe(200);
    expect((await w2.call("POST", ASK, { grant: "g_1", shown_digest: sha256(looks.request) })).body).toMatchObject({ outcome: "sign", ask: { step: "connect" } });
    // Withdrawn: the picture yes no longer holds, and the same card is refused at once.
    expect((await w2.call("DELETE", "/v1/me/ai-consent", undefined)).status).toBe(200);
    expect((await w2.call("POST", ASK, { grant: "g_1", shown_digest: sha256(looks.request) })).body).toMatchObject({ outcome: "answered" });
    expect(String(w2.told()?.answer)).toContain("pictures of websites");
  });

  it("keys the picture gate on the request alone: no provider, another provider or a look that isn't a plain false", async () => {
    // planque's view `provider` is unset in older views and a Telegram grant's own word, so it never decides the gate.
    // The owner's Chrome says it with `shots` (planque's own), the hosted browser with `look`: either asks the same yes.
    for (const [view, field, value] of [[{}, "look", true], [{ provider: "telegram" }, "look", true], [{ provider: "browser" }, "look", "yes"], [{}, "look", 1],
      [{}, "shots", true], [{ provider: "browser" }, "shots", true], [{ provider: "telegram" }, "shots", "on"]] as const) {
      const s = services();
      const looks = grant(view, { browser: { sites: ["shop.example"], [field]: value as unknown as boolean } });
      s.grants = [looks];
      const w = await world(s);
      expect((await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(looks.request) })).body).toMatchObject({ outcome: "answered" });
      expect(String(w.told()?.answer)).toContain("pictures of websites");
    }
    // A plain false asks for no picture yes.
    const s = services();
    const none = grant({}, { browser: { sites: ["shop.example"], look: false, shots: false } });
    s.grants = [none];
    const w = await world(s);
    expect((await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(none.request) })).body).toMatchObject({ outcome: "sign" });
  });

  it("a browser connection that takes no pictures asks for no picture yes", async () => {
    const s = services();
    const plain = grant({ provider: "browser" }, { browser: { sites: ["shop.example"] } });
    s.grants = [plain];
    const w = await world(s);
    expect((await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(plain.request) })).body).toMatchObject({ outcome: "sign" });
  });

  it("reads the grant only with the phone's proof, and says so without it", async () => {
    const s = services();
    const w = await world(s);
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) }, { "planque-device-signature": "" });
    expect(r.status).toBe(503);
    expect(w.told()).toBeUndefined();
  });

  it("a connection with a profile is signed only with KIFF's words for exactly that profile", async () => {
    const s = services();
    s.grants = [grant({}, { profile: PROFILE })];
    const w = await world(s);
    const digest = sha256(grant({}, { profile: PROFILE }).request);
    const unread = await w.call("POST", ASK, { grant: "g_1", shown_digest: digest });
    expect(unread.body).toEqual({ outcome: "read_again", note: WORDS.wordsUnread });
    const other = await w.call("POST", ASK, { grant: "g_1", shown_digest: digest, words: { profile_sha256: "0".repeat(64), words_sha256: "1".repeat(64) } });
    expect(other.body).toEqual({ outcome: "read_again", note: WORDS.wordsUnread });
    const words = { profile_sha256: sha256(PROFILE), words_sha256: "1".repeat(64) };
    const ok = await w.call("POST", ASK, { grant: "g_1", shown_digest: digest, words });
    expect(ok.body).toMatchObject({ outcome: "sign", ask: { step: "connect", planque: { body: { digest, kiff_profile: words } } } });
    expect(w.told()).toBeUndefined();
  });

  // Card lines in the owner's language: the language the phone read KIFF's words in goes into what it signs, as sent,
  // so KIFF checks the digest against its words in that language. Absent, it's English, and the body is as before.
  it("signs the language the owner read KIFF's words in, and refuses one that isn't a language tag", async () => {
    const s = services();
    s.grants = [grant({}, { profile: PROFILE })];
    const w = await world(s);
    const digest = sha256(grant({}, { profile: PROFILE }).request);
    const words = { profile_sha256: sha256(PROFILE), words_sha256: "1".repeat(64) };
    for (const lang of ["fr", "pt-BR", "sr-Latn", "zh-Hant", "fil"]) {
      const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: digest, words: { ...words, words_lang: lang } });
      expect(r.body).toMatchObject({ outcome: "sign", ask: { step: "connect", planque: { body: { digest, kiff_profile: { ...words, words_lang: lang } } } } });
    }
    const english = await w.call("POST", ASK, { grant: "g_1", shown_digest: digest, words });
    expect(english.body.ask.planque.body.kiff_profile).toEqual(words);
    for (const lang of ["", "FR", "fr_FR", "fr-", "français", 7, null, "en-US-x-private", "fr\n"]) {
      const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: digest, words: { ...words, words_lang: lang } });
      expect(r.status, JSON.stringify(lang)).toBe(400);
    }
    expect(w.told()).toBeUndefined();
  });

  // Gap 14: the grant's tools that send outside the company, as its profile says, are noted for its taf's agent
  // as the owner signs, so Coach's result can be checked against them; a card read again notes nothing.
  it("notes the tools a connection's profile says send outside the company, as the owner signs", async () => {
    const s = services();
    const sends = { v: "kiff.profile.v1", operations: [{ tool: "send_email", kind: "write", effect: "sends", resource: { noun: "email", outside: true } }, { tool: "list", kind: "read" }] };
    s.grants = [grant({}, { profile: sends })];
    const w = await world(s);
    const digest = sha256(grant({}, { profile: sends }).request);
    expect((await w.call("POST", ASK, { grant: "g_1", shown_digest: "old" })).body).toEqual({ outcome: "read_again", note: WORDS.outOfDate });
    expect(await w.coach.get("t_acme#sends-outside#refunds-x")).toBeUndefined();
    const words = { profile_sha256: sha256(sends), words_sha256: "1".repeat(64) };
    expect((await w.call("POST", ASK, { grant: "g_1", shown_digest: digest, words })).body).toMatchObject({ outcome: "sign", ask: { step: "connect" } });
    expect(await w.coach.get("t_acme#sends-outside#refunds-x")).toMatchObject({ grants: { g_1: ["send_email"] } });
  });

  // Eval 43975057022, Replay run 2: an API-key connection carries no profile. Its writes planque marked with text fields
  // (a draft's body) are noted as sending; a write with none (a status) and a read aren't.
  it("notes an API-key connection's writes with text fields as sending, as the owner signs", async () => {
    const s = services();
    const tools = [{ tool: "createDraft", name: "create_draft_k3", title: "Create a draft", text_fields: ["body"] },
      { tool: "setStatus", name: "set_status_k3", title: "Set a status" },
      { tool: "listMail", name: "list_mail_k3", title: "List mail", read_only: true }];
    s.grants = [grant({ title: "Mail · ana@shop.example" }, { api: { url: "https://mail.example/openapi.json" }, tools })];
    const w = await world(s);
    const digest = sha256(grant({}, { api: { url: "https://mail.example/openapi.json" }, tools }).request);
    expect((await w.call("POST", ASK, { grant: "g_1", shown_digest: digest })).body).toMatchObject({ outcome: "sign", ask: { step: "connect" } });
    expect(await w.coach.get("t_acme#sends-outside#refunds-x")).toMatchObject({ grants: { g_1: ["create_draft_k3"] }, fields: { g_1: { create_draft_k3: { words: ["body"] }, set_status_k3: { never: [] }, list_mail_k3: { never: [] } } } });
    // And every tool's names, since a rule may name a tool by either: never the connection's title, which can hold an address.
    expect(await w.coach.get("t_acme#sends-outside#refunds-x")).toHaveProperty("names", { g_1: { tools: tools.map(({ tool, name }) => ({ tool, name })) } });
  });

  it("a card whose terms changed since it was shown is read again, and Coach hears nothing", async () => {
    const s = services();
    const w = await world(s);
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: "old" });
    expect(r.body).toEqual({ outcome: "read_again", note: WORDS.outOfDate });
    expect(w.told()).toBeUndefined();
    expect(await w.coach.held.size).toBe(0);
  });

  it("a request whose digest isn't its hash is never signed: Coach hears it failed", async () => {
    const s = services();
    s.grants = [grant({ digest: "forged" })];
    const w = await world(s);
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: "forged" });
    expect(r.body).toMatchObject({ outcome: "answered", answer: `failed: ${WORDS.digestMismatch}`, note: WORDS.digestMismatch });
    expect(w.told()).toEqual({ answer: `failed: ${WORDS.digestMismatch}`, words: `failed: ${WORDS.digestMismatch}` });
  });

  it("a digest_v 2 grant is recomputed over its words and language, and signed with the digest the phone showed", async () => {
    const s = services();
    s.grants = [grantV2()];
    const w = await world(s);
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: grantV2().digest }, { "accept-language": "fr-FR,fr;q=0.9" });
    expect(r.body).toMatchObject({ outcome: "sign", ask: { step: "connect", planque: { grant: "g_1", body: { digest: grantV2().digest } } } });
    // planque's list was read in the phone's language, so tafs cloud checks the view the phone showed.
    expect(s.grantLangs?.length).toBeGreaterThan(0);
    expect(new Set(s.grantLangs)).toEqual(new Set(["fr-FR,fr;q=0.9"]));
  });

  it("a digest_v 2 grant whose digest isn't over its words, its language, or a version tafs cloud knows is never signed", async () => {
    const g = grant();
    const views = {
      "the request's digest alone": grantV2({ digest: sha256(g.request) }),
      "words changed": { ...grantV2(), text: "Refunds pourra tout faire sur Stripe" },
      "language changed": { ...grantV2(), lang: "en" },
      "no words": { ...grantV2(), text: undefined },
      "no language": { ...grantV2(), lang: undefined },
      "version 3": { ...grantV2(), digest_v: 3 },
      "version 1": { ...grantV2({ digest: sha256(g.request) }), digest_v: 1 },
      "version null": { ...grantV2({ digest: sha256(g.request) }), digest_v: null },
    };
    for (const [why, view] of Object.entries(views)) {
      const s = services();
      s.grants = [view];
      const w = await world(s);
      const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: view.digest });
      expect(r.body, why).toMatchObject({ outcome: "answered", answer: `failed: ${WORDS.digestMismatch}`, note: WORDS.digestMismatch });
      expect(r.body.ask, why).toBeUndefined();
    }
  });

  it("a phone that signed a v2 grant's request alone is asked to read it again, never signed", async () => {
    const s = services();
    s.grants = [grantV2()];
    const w = await world(s);
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    expect(r.body).toEqual({ outcome: "read_again", note: WORDS.outOfDate });
  });

  it("a header that isn't a language list is never forwarded to planque", async () => {
    const s = services();
    const w = await world(s);
    await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) }, { "accept-language": "fr\r\nx-evil: 1" });
    await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    expect(new Set(s.grantLangs)).toEqual(new Set([""]));
  });

  it("a connection planque failed, or none by that id, is told to Coach as failed with why", async () => {
    const s = services();
    s.grants = [grant({ status: "failed", reason: "the tool name is taken" })];
    const w = await world(s);
    const failed = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    // Coach hears why, whole, and that only a new one mends it; the person reads one plain sentence, never planque's reason.
    expect(failed.body).toMatchObject({ outcome: "answered", answer: `failed: the tool name is taken. ${CONNECT_AGAIN}`, note: "The connection to Stripe didn't work, so nothing was connected. You can try again, or ask Coach why." });
    for (const lang of ["en", "de", "fr", "es", "it", "pt", "nl", "pl"] as const) {
      const L = approvalWords(lang);
      for (const line of [L.notApprovable("Gmail", "listed"), L.notApprovable("Gmail", "failed"), L.notApprovable("Gmail", "disconnected")]) {
        expect(line).toContain("Gmail");
        expect(line).not.toMatch(/listed|failed|disconnected|signed_in|connection is/);
      }
    }
    // Signed in already: the line says so, and the way forward to another account of the same app.
    expect(WORDS.notApprovable("Gmail", "listed")).toBe("You're already signed in to Gmail on this connection, so there's nothing to sign in to here. To use another Gmail account, ask Coach to connect it.");
    expect(approvalWords("es").notApprovable("Gmail", "signed_in")).toBe("Ya has iniciado sesión en Gmail en esta conexión, así que aquí no hace falta iniciar sesión. Para usar otra cuenta de Gmail, pide a Coach que la conecte.");
    expect(approvalWords("pt").notApprovable("Gmail", "listed")).toBe("Já tem sessão iniciada em Gmail nesta ligação, por isso não é preciso iniciar sessão aqui. Para usar outra conta Gmail, peça ao Coach para a ligar.");
    for (const lang of ["en", "de", "fr", "es", "it", "pt", "nl", "pl"] as const) {
      const line = approvalWords(lang).notApprovable("Outlook", "listed");
      expect(line.split("Outlook").length - 1).toBe(2); // the app's name, never a hard-coded one, in both halves
      expect(line).toContain("Coach");
      expect(line).not.toMatch(/nada que iniciar|nada para iniciar/);
    }
    const w2 = await world(services());
    const none = await w2.call("POST", ASK, { grant: "g_9" });
    expect(none.body).toMatchObject({ outcome: "answered", answer: `failed: ${WORDS.noGrant}`, note: WORDS.noGrant });
    expect(w2.told()).toMatchObject({ answer: `failed: ${WORDS.noGrant}` });
  });

  // The owner's sign-in card read "it didn't go through: This connection is listed.": the phone worded planque's status itself.
  // A sign-in card asks tafs cloud too when its connection takes no approval now, and draws tafs cloud's words.
  it("a sign-in card whose connection takes no approval now is answered in the person's words; anything to sign stays the phone's", async () => {
    const s = services();
    s.grants = [grant({ status: "failed", reason: "the tool name is taken" })];
    const w = await world(s, { type: "sign_in" });
    const failed = await w.call("POST", ASK, { grant: "g_1" });
    expect(failed.body).toMatchObject({ outcome: "answered", note: "The connection to Stripe didn't work, so nothing was connected. You can try again, or ask Coach why." });
    expect(w.told()).toMatchObject({ answer: `failed: the tool name is taken. ${CONNECT_AGAIN}` });
    // Signed in already, with nothing to confirm: Coach hears "signed in", the card's own answer.
    const s2 = services();
    s2.grants = [grant({ status: "listed" })];
    const w2 = await world(s2, { type: "sign_in" });
    const listed = await w2.call("POST", ASK, { grant: "g_1" });
    expect(listed.body).toMatchObject({ outcome: "answered", answer: "signed in", note: WORDS.signedInNext("Stripe") });
    expect(w2.told()).toMatchObject({ answer: "signed in" });
    // A connection still to sign in: tafs cloud decides nothing here, and Coach hears nothing; the phone signs in as before.
    const w3 = await world(services(), { type: "sign_in" });
    const pending = await w3.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    expect(pending.body).toEqual({ outcome: "sign_in" });
    expect(w3.told()).toBeUndefined();
  });

  it("a connection already connected with no Card to confirm signs nothing: Coach hears why, never approved", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" })];
    const w = await world(s);
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: "an older request's digest" });
    expect(r.body).toMatchObject({ outcome: "answered", answer: "failed: Stripe is already connected; nothing new to approve", note: WORDS.nothingToApprove("Stripe") });
    expect(w.told()).toMatchObject({ answer: "failed: Stripe is already connected; nothing new to approve" });
  });

  // Its tools aren't given yet: told "approved", Coach drafted a Card for tools the taf didn't have.
  it("a connection signed in already (its report lost) says on a new tap that its tools come next, and approves nothing", async () => {
    const s = services();
    s.grants = [grant({ status: "listed" })];
    const w = await world(s);
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    expect(r.body).toMatchObject({ outcome: "answered", answer: `failed: Stripe is signed in; ${TOOLS_NEXT}`, note: "You're signed in to Stripe. Next, what may be done there." });
    expect(w.told()).toMatchObject({ answer: `failed: Stripe is signed in; ${TOOLS_NEXT}` });
  });

  it("a connection asking for more tools again loses its connected note, so its card shows what it asks", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" })];
    const w = await world(s);
    await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    expect(await w.coach.get(connectedKey("t_acme", "g_1"))).toEqual({ vendor: "Stripe", read_only: false });
    // Tools added once connected: planque shows it pending again, and the card is no longer marked connected.
    s.grants = [grant({ status: "pending" })];
    await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    expect(await w.coach.get(connectedKey("t_acme", "g_1"))).toBeUndefined();
  });

  // 30 Nov, a test purchase: a browser grant connected before planque named it by its sites kept a note naming its
  // worker's host for 30 days, and every later card said "<host> is connected". The note keeps the app as the card names
  // it, never the server's address, and a read of the grant connected rewrites one kept before.
  it("notes a browser grant by its sites, never its worker's host, and a read rewrites a note kept before", async () => {
    const store = memoryCoach(() => NOW);
    const host = "abc123.lambda-url.eu-west-1.on.aws";
    await store.put(connectedKey("t_acme", "g_b"), { vendor: host, read_only: false }, new Date(NOW.getTime() + 86400_000));
    const browser = grant({ id: "g_b", status: "connected", vendor: "shop.example" }, { server: `https://${host}/mcp`, tools: [{ tool: "browse_open" }] });
    await refreshConnected(store, "t_acme", [browser as unknown as ApprovalGrant, grant({ id: "g_p", status: "pending" }) as unknown as ApprovalGrant], NOW);
    expect(await store.get(connectedKey("t_acme", "g_b"))).toEqual({ vendor: "shop.example", read_only: false });
    // planque's title, when it gives one, is the card's name for the app.
    await refreshConnected(store, "t_acme", [{ ...browser, title: "Test shop" } as unknown as ApprovalGrant], NOW);
    expect(await store.get(connectedKey("t_acme", "g_b"))).toEqual({ vendor: "Test shop", read_only: false });
    // A grant not connected gets no note from a read.
    expect(await store.get(connectedKey("t_acme", "g_p"))).toBeUndefined();
  });

  it("a connection connected as the card showed it (its report lost) is already approved on a new tap, never failed", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" })];
    const w = await world(s);
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    expect(r.body).toMatchObject({ outcome: "answered", answer: "already approved: Stripe is connected", note: "Approved" });
    expect(w.told()).toMatchObject({ answer: "already approved: Stripe is connected" });
    // tafs cloud notes it, so a later card naming this grant says only that it's connected (docs/secure-connection.md).
    expect(await w.coach.get(connectedKey("t_acme", "g_1"))).toEqual({ vendor: "Stripe", read_only: false });
  });

  // Setup's reads asked again (planque's re-ask): the card shows the re-ask, and Approve names its digest. tafs cloud
  // answers one tap to sign, planque's approve with {digest} alone: no profile words, no picks.
  it("Setup's reads asked again: the re-ask's digest alone is signed, with the approval key behind the fingerprint, nothing else in its body", async () => {
    const s = services();
    s.grants = [grant({ status: "connected", setup_reads_ask: { tools: ["stripe_api_details"], digest: "sha256:reask-1" } }, { profile: PROFILE })];
    const w = await world(s);
    const words = { profile_sha256: sha256(PROFILE), words_sha256: "a".repeat(64) };
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: "sha256:reask-1", words });
    expect(r.body).toMatchObject({ outcome: "sign" });
    const signing = r.body.ask as Record<string, unknown>;
    expect(signing).toMatchObject({ step: "connect", key: "critical", message: "tafs.connect.v1|t_acme|g_1|sha256:reask-1" });
    expect(signing.planque).toEqual({ grant: "g_1", body: { digest: "sha256:reask-1" } });
    expect(signing.kiff).toBeUndefined();
  });

  it("Setup's reads asked again: a card that showed any other digest is out of date, never already approved", async () => {
    const s = services();
    const g = grant({ status: "connected", setup_reads_ask: { tools: ["stripe_api_details"], digest: "sha256:reask-1" } });
    s.grants = [g];
    const w = await world(s);
    for (const shown of [g.digest, "sha256:reask-0"]) {
      const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: shown });
      expect(r.body).toEqual({ outcome: "read_again", note: WORDS.outOfDate });
      expect(await codeSaid(() => w.call("POST", ASK, { grant: "g_1", shown_digest: shown }))).toBe("setup_digest");
    }
    // A card that showed no digest at all is read again too.
    expect((await w.call("POST", ASK, { grant: "g_1" })).body).toMatchObject({ outcome: "read_again" });
  });

  it("a Card KIFF already confirmed was approved earlier, with its own signature: already approved, never failed", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" })];
    s.drafts.drf_1 = { status: "confirmed", version: "v3", agent_id: "refunds-x" };
    const w = await world(s, { draft: "drf_1" });
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request), draft: "drf_1", shown_draft: "v3" });
    expect(r.body).toMatchObject({ outcome: "answered", answer: "already approved: Stripe is connected and its Card is confirmed", note: "Approved" });
    expect(w.told()).toMatchObject({ answer: "already approved: Stripe is connected and its Card is confirmed" });
  });

  it("the phone's signing prompt names the app and the taf in the person's language, never a server slug or agent id", async () => {
    // As the French iPad showed it: planque's vendor was the server's slug and the agent its id.
    const s = services();
    s.grants = [grant({ vendor: "stripe-mcp" })];
    const w = await world(s);
    const fr = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) }, { "accept-language": "fr-FR" });
    expect((fr.body.ask as { reason: string }).reason).toBe("Connecter Stripe à Refunds");
    // A taf tafs cloud doesn't hold by that agent: the app alone, never the agent id.
    s.grants = [grant({}, { agent: "taf-x9" })];
    const unnamed = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant({}, { agent: "taf-x9" }).request) }, { "accept-language": "fr-FR" });
    expect((unnamed.body.ask as { reason: string }).reason).toBe("Connecter Stripe");
    expect(JSON.stringify(unnamed.body)).not.toContain("taf-x9\"");
  });

  it("names a managed app by the app, never by the sign-in partner whose platform its server is", async () => {
    // 14 Nov: the owner's fingerprint prompt for Gmail named the sign-in partner, from the grant's server host.
    const s = services();
    const managed = { kind: "connector", server: "https://backend.partner-platform.example/api/v3", tools: [] };
    s.grants = [grant({ vendor: "Gmail" }, managed)];
    const w = await world(s);
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant({}, managed).request) });
    expect((r.body.ask as { reason: string }).reason).toBe("Connect Gmail to Refunds");
    expect(JSON.stringify(r.body.ask)).not.toMatch(/partner-platform/i);
  });

  it("a connect while Coach sets the taf up, before it's listed: the prompt names it as planque keeps it, and a Card by the draft's label", async () => {
    const s = services();
    const setup = { agent: "remb-x2" };
    s.grants = [grant({ vendor: "stripe-mcp", agent_name: "Remboursements du lundi" }, setup)];
    const w = await world(s);
    const fr = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant({}, setup).request) }, { "accept-language": "fr-FR" });
    expect((fr.body.ask as { reason: string }).reason).toBe("Connecter Stripe à Remboursements du lundi");
    // Its Cards, the vendor connected: the draft's label names it, and with none, planque's agent_name does.
    s.grants = [grant({ status: "connected", agent_name: "Remboursements du lundi" }, setup)];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "remb-x2", label: "Remboursements", cards: ONE_CARD };
    const card = await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    expect((card.body.ask as { reason: string }).reason).toBe("Give Remboursements its Card");
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "remb-x2", cards: ONE_CARD };
    const unlabelled = await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    expect((unlabelled.body.ask as { reason: string }).reason).toBe("Give Remboursements du lundi its Card");
    expect(JSON.stringify([fr.body, card.body, unlabelled.body])).not.toContain("remb-x2\"");
  });

  // A taf renamed in the chat while it's set up (the person's "make it Thursday instead"): its connect is asked under the
  // first name, and the prompt names it as its draft now does, as the Card's prompt does; with no label, planque's name.
  it("a connect over a draft renamed since the app was asked: the prompt names the taf by the draft, never the first name", async () => {
    const s = services();
    const setup = { agent: "calls-x2" };
    s.grants = [grant({ vendor: "stripe-mcp", agent_name: "Friday call-back list" }, setup)];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "calls-x2", label: "Thursday call-back list", cards: ONE_CARD };
    const w = await world(s);
    const renamed = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant({}, setup).request), draft: "drf_1", shown_draft: "v3" });
    expect((renamed.body.ask as { reason: string }).reason).toBe("Connect Stripe to Thursday call-back list");
    expect(JSON.stringify(renamed.body)).not.toContain("Friday");
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "calls-x2", cards: ONE_CARD };
    const unlabelled = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant({}, setup).request), draft: "drf_1", shown_draft: "v3" });
    expect((unlabelled.body.ask as { reason: string }).reason).toBe("Connect Stripe to Friday call-back list");
  });

  // 14 Nov: one fingerprint signed a removed taf's Gmail connection with a new taf's Card, and the new taf ran as the
  // removed taf's agent. A grant asked for a removed taf (its agent archived in KIFF, or the other form of an archived
  // agent's name) is never approved again, and a Card drafted for another agent than the grant's is never signed.
  it("refuses to approve over a removed taf's connection, or a Card for another taf than the grant's, signing nothing", async () => {
    const s = services();
    s.agents = [{ id: "news-digest", archived_at: "2026-11-13T20:26:00Z" }, { id: "refunds-x" }];
    s.grants = [grant({ status: "connected" }, { agent: "news-digest-k3f9x2ab", created_at: "2026-11-13T20:10:00Z" })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "news-digest-k3f9x2ab", cards: ONE_CARD };
    const removed = await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    expect(removed.body).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_removed_tafs_connection("Stripe") });
    expect(String(removed.body.answer)).toContain("asked for a taf that was removed");
    expect(removed.body).not.toHaveProperty("ask");

    // The Card is for another agent than the grant's: refused before anything is signed.
    const t = services();
    t.grants = [grant({ status: "connected" })];
    t.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "another-taf-a1b2c3d4", cards: ONE_CARD };
    const other = await (await world(t, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    expect(other.body).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_other_tafs_connection("Stripe") });
    expect(other.body).not.toHaveProperty("ask");

    // A taf re-made under the removed one's name: its new agent's connection, asked after the archive day, is its own.
    const r = services();
    r.agents = [{ id: "news-digest", archived_at: "2026-11-13T20:26:00Z" }];
    r.grants = [grant({ status: "connected" }, { agent: "news-digest-a1b2c3d4", created_at: "2026-11-14T09:00:00Z" })];
    r.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "news-digest-a1b2c3d4", cards: ONE_CARD };
    expect((await (await world(r, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "sign", ask: { step: "cards" } });

    // The same day: a taf removed at 20:26 and made again at 22:00 is its own, by the full times.
    const d = services();
    d.agents = [{ id: "news-digest", archived_at: "2026-11-13T20:26:00Z" }];
    d.grants = [grant({ status: "connected" }, { agent: "news-digest-a1b2c3d4", created_at: "2026-11-13T22:00:00Z" })];
    d.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "news-digest-a1b2c3d4", cards: ONE_CARD };
    expect((await (await world(d, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "sign", ask: { step: "cards" } });

    // A live taf on the other form of an archived name is its own: approved as before.
    const u = services();
    u.agents = [{ id: "refunds", archived_at: "2026-11-13T20:26:00Z" }];
    u.grants = [grant({ status: "connected" })];
    u.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    expect((await (await world(u, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
  });

  it("the Cards over a connected vendor: KIFF's draft at the version shown, one message to sign", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await world(s, { draft: "drf_1" });
    const old = await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v2" });
    expect(old.body).toEqual({ outcome: "read_again", note: WORDS.outOfDate });
    const r = await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    expect(r.body).toMatchObject({ outcome: "sign", ask: { step: "cards", message: "tafs.cards.v1|t_acme|drf_1|v3", reason: "Give Refunds its Card", kiff: { draft: "drf_1", version: "v3" } } });
    expect(r.body.ask).not.toHaveProperty("planque");
    expect(w.told()).toBeUndefined();
  });

  it("the words after a hand-off's line keep whole sentences only, in any script", () => {
    const two = "Approve signs Stripe in. Its Card comes next.";
    expect(sentencesWithin(two, two.length, "en")).toBe(two);
    expect(sentencesWithin(two, two.length - 1, "en")).toBe("Approve signs Stripe in.");
    expect(sentencesWithin(two, 23, "en")).toBe("");
    expect(sentencesWithin(two, -5, "en")).toBe("");
    expect(sentencesWithin("先に承認します。次にCardです。", 9, "ja")).toBe("先に承認します。");
    expect(sentencesWithin("पहले मंज़ूरी दें। फिर Card आता है।", 20, "hi")).toBe("पहले मंज़ूरी दें।");
    expect(sentencesWithin("پہلے منظور کریں۔ پھر Card آتا ہے۔", 20, "ur")).toBe("پہلے منظور کریں۔");
  });

  // A setup's hand-off rides in its one approval, never a second. The card names the account's tafs the new taf hands its
  // result to; the owner reads them by tafs cloud's names in the card's words, Approve keeps the exact list, and the
  // approval keeps it by the draft for the taf made from it. A card naming no live taf of the account is never approved.
  // 31 Dec: a card that waited for Outlook read "for Friday call-back list" over a taf its person had renamed Thursday's.
  // A card that waits for its app is titled in tafs cloud's words, from its grant's own taf, and the model's title and text
  // go, so no other name for the taf stands beside the yes.
  it("a connect card that waits: titled by tafs cloud from its grant's own taf, never by the model's words", async () => {
    const read = async (w: Awaited<ReturnType<typeof world>>) => {
      const chat = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
      return (chat.body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === "a1")!.component;
    };
    const STALE = { title: "Connect Stripe", text: "Approve to connect Stripe for Friday call-back list." };
    // A taf still being set up, renamed since its app was asked: named by its own draft, as the phone's prompt names it.
    const s = services();
    s.grants = [grant({ vendor: "stripe-mcp", agent_name: "Friday call-back list" }, { agent: "calls-x2" })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "calls-x2", label: "Thursday call-back list", cards: ONE_CARD };
    const renamed = await read(await world(s, { draft: "drf_1", ...STALE }));
    expect(renamed.title).toBe("Connect Stripe to Thursday call-back list");
    expect(renamed).not.toHaveProperty("text");
    expect(JSON.stringify(renamed)).not.toContain("Friday");
    // A listed taf: named as tafs cloud holds it, whatever the model wrote, and whatever another taf's draft is called.
    const listed = services();
    listed.grants = [grant({ vendor: "stripe-mcp", agent_name: "Friday call-back list" }, { agent: "refunds-x" })];
    listed.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "someone-else", label: "Thursday call-back list", cards: ONE_CARD };
    const own = await read(await world(listed, { ...STALE }));
    expect(own.title).toBe("Connect Stripe to Refunds");
    expect(own).not.toHaveProperty("text");
    // Not listed, and no draft of its own: the name planque was asked with, never the model's.
    const unlisted = services();
    unlisted.grants = [grant({ vendor: "stripe-mcp", agent_name: "Friday call-back list" }, { agent: "calls-x2" })];
    const first = await read(await world(unlisted, { title: "Connect Stripe", text: "Approve to connect Stripe for Weekend list." }));
    expect(first.title).toBe("Connect Stripe to Friday call-back list");
    expect(JSON.stringify(first)).not.toContain("Weekend");
  });

  // 31 Dec: on a read with no planque proof, or whose planque read fails, the waiting card kept the model's title and text.
  // Each way a read can end drops them first; only a read of its grant titles it.
  describe("a waiting connect card on a read that can't name its taf: no word of the model's, ever", () => {
    const STALE = { title: "Connect Stripe", text: "Approve to connect Stripe for Friday call-back list." };
    const card = (body: Record<string, unknown>) => (body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === "a1")!.component;
    const listed = () => {
      const s = services();
      s.grants = [grant({ vendor: "stripe-mcp", agent_name: "Friday call-back list" }, { agent: "refunds-x" })];
      return s;
    };

    it("a read with no planque proof: no title and none of the model's words", async () => {
      const w = await world(listed(), { ...STALE });
      const bare = card((await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, { "planque-device-signature": "" }, "can=signs")).body);
      expect(bare).not.toHaveProperty("title");
      expect(bare).not.toHaveProperty("text");
    });

    it("a read whose planque read fails, by the list and by the grant's id: no title and none of the model's words", async () => {
      const s = listed();
      const w = await world(s, { ...STALE });
      s.grantsDown = 503;
      s.grantsByID = { g_1: { status: 503 } };
      const bare = card((await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs")).body);
      expect(bare).not.toHaveProperty("title");
      expect(bare).not.toHaveProperty("text");
    });

    it("an answered card keeps the words it was answered with", async () => {
      const w = await world(listed(), { ...STALE });
      const list = w.agents.events.get(w.stored.session)!;
      list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered",
        body: { id: "a1", type: "approval", answer: "approve", words: "Approved" } } as never);
      const done = card((await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs")).body);
      expect(done).toMatchObject(STALE);
    });
  });

  it("a setup's hand-off: read in the card's words, kept by Approve exactly, and refused when it names no live taf", async () => {
    const SIGNED = { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" };
    const REFUNDS = "taf-rrrr0000000000000000";
    const s = services();
    s.grants = [grant({ status: "connected" })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await world(s, { draft: "drf_1", hands_off: [REFUNDS] });
    // The owner reads where the result goes, by the taf's name as tafs cloud holds it, among the words every app draws.
    const chat = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    const a1 = (chat.body.components as Array<{ component: { id?: string; signs?: { words?: string }; hands_off_words?: unknown } }>).find((c) => c.component.id === "a1")!;
    expect(a1.component.signs?.words).toContain(wordsIn("en").approval_hands_off(["Refunds"]));
    expect(a1.component).not.toHaveProperty("hands_off_words");
    // Approve keeps the list by the draft before the phone signs, so it's there whether or not the phone's report comes.
    const r = await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    expect(r.body).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    expect(await w.coach.get(approvedHandsOffKey("t_acme", "drf_1"))).toMatchObject({ hands_off: [REFUNDS] });
    s.drafts.drf_1 = { status: "confirmed", version: "v3", agent_id: "refunds-x" };
    expect((await w.call("POST", `${ASK}/${(r.body.ask as { id: string }).id}`, { result: "confirmed" }, SIGNED)).body).toMatchObject({ answer: "approved" });
    expect(await w.coach.get(approvedHandsOffKey("t_acme", "drf_1"))).toMatchObject({ hands_off: [REFUNDS] });
    // Approve takes a hand-off only once a read drew its whole line for the owner: with no read yet, or after one that drew
    // no signs (planque refuses this device's read), the card is read again, never approved over words never shown.
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const unread = await world(s, { draft: "drf_1", hands_off: [REFUNDS] });
    expect((await unread.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "read_again" });
    await unread.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    s.grantsDown = 403;
    const dark = await unread.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    s.grantsDown = undefined;
    const darkCard = (dark.body.components as Array<{ component: { id?: string; signs?: { words?: string } } }>).find((c) => c.component.id === "a1")!;
    expect(darkCard.component.signs?.words ?? "").not.toContain("hands its result");
    expect((await unread.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "read_again" });
    // The hand-off is the card's own draft's: a phone that asks to sign another draft on it reads the card again.
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    s.drafts.drf_2 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const elsewhere = await world(s, { draft: "drf_1", hands_off: [REFUNDS] });
    await elsewhere.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    expect((await elsewhere.call("POST", ASK, { grant: "g_1", draft: "drf_2", shown_draft: "v3" })).body).toMatchObject({ outcome: "read_again" });
    expect(await codeSaid(() => elsewhere.call("POST", ASK, { grant: "g_1", draft: "drf_2", shown_draft: "v3" }))).toBe("other_draft");
    expect(await elsewhere.coach.get(approvedHandsOffKey("t_acme", "drf_2"))).toBeUndefined();
    // The apps draw 160 characters of these words: a line that can't fit whole there is never drawn nor approved, and one
    // that fits comes first, whole, before any other words.
    const LONG = "A taf with a long name that takes most of sixty characters", OTHER = "taf-oooo0000000000000000";
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const long = await world(s, { draft: "drf_1", hands_off: [REFUNDS, OTHER] });
    long.tafs.held.set(`t_acme#${REFUNDS}`, { ...long.tafs.held.get(`t_acme#${REFUNDS}`)!, name: LONG });
    long.tafs.held.set(`t_acme#${OTHER}`, { ...long.tafs.held.get(`t_acme#${REFUNDS}`)!, id: OTHER, name: `${LONG}!` });
    const longRead = await long.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    expect(((longRead.body.components as Array<{ component: { id?: string; signs?: { words?: string } } }>).find((c) => c.component.id === "a1")!.component.signs?.words ?? "")).not.toContain("hands its result");
    const longAsk = (await long.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body as { answer?: string };
    expect(longAsk).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_hands_off_refused });
    // The refusal lists the tafs it may name, as the one for an unknown name does.
    expect(longAsk.answer).toContain("The tafs this person can give work to, each name and id");
    // A first connection's card already says the Card comes next: the hand-off line goes first, whole, within 160.
    const first = services();
    first.grants = [grant()];
    first.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const fw = await world(first, { draft: "drf_1", hands_off: [REFUNDS] });
    const fread = await fw.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    const fwords = (fread.body.components as Array<{ component: { id?: string; signs?: { words?: string } } }>).find((c) => c.component.id === "a1")!.component.signs?.words ?? "";
    expect(fwords.startsWith(wordsIn("en").approval_hands_off(["Refunds"]))).toBe(true);
    expect(fwords.length).toBeLessThanOrEqual(160);
    // What follows it is whole sentences of the card's own words, never one cut short.
    const own = (((await (await world(first, { draft: "drf_1" })).call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs")).body.components as Array<{ component: { id?: string; signs?: { words?: string } } }>)
      .find((c) => c.component.id === "a1")!.component.signs?.words ?? "");
    const cutAt = async (name: string) => {
      const cw = await world(first, { draft: "drf_1", hands_off: [REFUNDS] });
      cw.tafs.held.set(`t_acme#${REFUNDS}`, { ...cw.tafs.held.get(`t_acme#${REFUNDS}`)!, name });
      const read = (await cw.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs")).body.components as Array<{ component: { id?: string; signs?: { words?: string } } }>;
      return { line: wordsIn("en").approval_hands_off([name]), words: read.find((c) => c.component.id === "a1")!.component.signs?.words };
    };
    const cut = await cutAt(LONG);
    expect(cut.line.length + 1 + own.length).toBeGreaterThan(160);
    expect(cut.words).toBe([cut.line, sentencesWithin(own, 160 - cut.line.length - 1, "en")].filter(Boolean).join(" "));
    // A taf being removed is no place for a hand-off: no line, never approved.
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const going = await world(s, { draft: "drf_1", hands_off: [REFUNDS] });
    going.tafs.held.set(`t_acme#${REFUNDS}`, { ...going.tafs.held.get(`t_acme#${REFUNDS}`)!, removing: true } as never);
    const goingRead = await going.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    expect(((goingRead.body.components as Array<{ component: { id?: string; signs?: { words?: string } } }>).find((c) => c.component.id === "a1")!.component.signs?.words ?? "")).not.toContain("hands its result");
    expect((await going.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_hands_off_refused });
    // A taf that isn't one of the account's live tafs (Setup included): no line, and never approved.
    for (const named of [["taf-nope000000000000000000"], [COACH], [REFUNDS, REFUNDS]]) {
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
      const bad = await world(s, { draft: "drf_1", hands_off: named });
      const read = await bad.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
      const card = (read.body.components as Array<{ component: { id?: string; signs?: { words?: string } } }>).find((c) => c.component.id === "a1")!;
      expect(card.component.signs?.words ?? "", String(named)).not.toContain("hands its result");
      expect((await bad.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body, String(named)).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_hands_off_refused });
    }
  });

  // The hour as the person of these chats typed it, which Coach quotes on its approval.
  const ASKED = "every weekday at 9";
  const handOffWorld = async (s: Services, card: Record<string, unknown>, headers: Record<string, string> = {}) => {
    s.grants = [grant({ status: "connected" })];
    s.drafts.drf_1 ??= { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await world(s, card, { said: `Work my refunds, ${ASKED}, please.` });
    const read = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, headers, "can=signs");
    const words = (read.body.components as Array<{ component: { id?: string; signs?: { words?: string } } }>).find((c) => c.component.id === "a1")?.component.signs?.words ?? "";
    return { w, words, ask: () => w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" }), kept: () => w.coach.get(approvedHandsOffKey("t_acme", "drf_1")) };
  };
  const HANDS = "taf-rrrr0000000000000000";

  // 23 Dec: Coach is told no taf's name, so a hand-off names one as the person does. tafs cloud finds the one taf it is,
  // draws its own name for it, and Approve keeps the id; a name that is no taf's, or two tafs', is never guessed.
  it("a setup's hand-off by the person's name: drawn as the taf's own, kept by its id, and refused with the tafs listed when it names none", async () => {
    const named = await handOffWorld(services(), { draft: "drf_1", hands_off: ["  refunds "] });
    expect(named.words).toContain(wordsIn("en").approval_hands_off(["Refunds"]));
    expect((await named.ask()).body).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    expect(await named.kept()).toMatchObject({ hands_off: [HANDS] });
    const none = await handOffWorld(services(), { draft: "drf_1", hands_off: ["Invoices"] });
    expect(none.words).not.toContain("hands its result");
    const refused = (await none.ask()).body as { outcome: string; answer: string; note: string };
    expect(refused).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_hands_off_refused });
    expect(refused.answer).toContain(`"Refunds" ${HANDS}`);
    expect(await none.kept()).toBeUndefined();
  });

  // A rename between the card and the tap never points a hand-off at another taf: Approve holds it to the ids the card drew.
  it("a hand-off by name whose taf was renamed, and another took the name, after the card was drawn: read again, never the other", async () => {
    const OTHER = "taf-oooo0000000000000000";
    const named = await handOffWorld(services(), { draft: "drf_1", hands_off: ["Refunds"] });
    expect(named.words).toContain(wordsIn("en").approval_hands_off(["Refunds"]));
    const was = named.w.tafs.held.get(`t_acme#${HANDS}`)!;
    named.w.tafs.held.set(`t_acme#${HANDS}`, { ...was, name: "Old refunds" });
    named.w.tafs.held.set(`t_acme#${OTHER}`, { ...was, id: OTHER, name: "Refunds" });
    expect((await named.ask()).body).toMatchObject({ outcome: "read_again" });
    expect(await named.kept()).toBeUndefined();
  });

  // A hand-off gives a taf work, so it names only tafs KIFF lets this person use. One it hides from them, or lets them only
  // oversee, is never named to them, whatever id the card carries.
  it("a setup's hand-off to a taf this person can't give work to: its name is never drawn, and Approve refuses it", async () => {
    for (const access of [{ use: false, oversee: false, manage: false }, { use: false, oversee: true, manage: false }]) {
      const s = services();
      s.refundsAccess = access;
      const { w, words, ask, kept } = await handOffWorld(s, { draft: "drf_1", hands_off: [HANDS] });
      expect(words, JSON.stringify(access)).not.toContain("Refunds");
      expect((await ask()).body, JSON.stringify(access)).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_hands_off_refused });
      expect(String((w.told() as { answer?: unknown }).answer)).not.toContain("Refunds");
      expect(await kept()).toBeUndefined();
    }
    // KIFF's access unread: nothing is drawn, and the card is read again, never approved.
    const s = services();
    s.refundsAccess = 503;
    const { words, ask, kept } = await handOffWorld(s, { draft: "drf_1", hands_off: [HANDS] });
    expect(words).not.toContain("Refunds");
    expect((await ask()).body).toMatchObject({ outcome: "read_again" });
    expect(await kept()).toBeUndefined();
  });

  // A taf's name is a person's words: the line draws it cleaned, as Coach's own line of the tafs does.
  it("a setup's hand-off draws the taf's name on one line, with nothing unseen in it", async () => {
    const { w } = await handOffWorld(services(), { draft: "drf_1", hands_off: [HANDS] });
    w.tafs.held.set(`t_acme#${HANDS}`, { ...w.tafs.held.get(`t_acme#${HANDS}`)!, name: "Ref\u200bunds\nand more" });
    const read = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    const words = (read.body.components as Array<{ component: { id?: string; signs?: { words?: string } } }>).find((c) => c.component.id === "a1")!.component.signs!.words!;
    expect(words).toContain(wordsIn("en").approval_hands_off(["Refunds and more"]));
  });

  // What the owner signs is kept before the phone is asked: a write that fails gives no ask, so nothing is signed that the
  // taf made from the draft wouldn't hold.
  it("a setup's hand-off that can't be kept gives nothing to sign, and the next Approve does", async () => {
    const { w, ask, kept } = await handOffWorld(services(), { draft: "drf_1", hands_off: [HANDS] });
    const putAt = w.coach.putAt.bind(w.coach);
    w.coach.putAt = async (key, ...rest) => { if (key === approvedHandsOffKey("t_acme", "drf_1")) throw new Error("down"); return putAt(key, ...rest); };
    const down = await ask();
    expect(down.status).toBeGreaterThanOrEqual(500);
    expect(down.body.ask).toBeUndefined();
    expect(await kept()).toBeUndefined();
    w.coach.putAt = putAt;
    expect((await ask()).body).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    expect(await kept()).toMatchObject({ hands_off: [HANDS] });
  });

  // The first ask of a draft fixes its hand-off, since its phone may still sign it: a later card of that draft with another
  // one, or with none, is answered back to Coach, never signed over the first. The same one is asked again as before.
  it("a draft put to a signature keeps its hand-off: another one, or none, needs a new draft", async () => {
    const other = "taf-oooo0000000000000000";
    for (const [first, then] of [[[HANDS], []], [[], [HANDS]], [[other], [HANDS]]] as const) {
      const { w, ask, kept } = await handOffWorld(services(), { draft: "drf_1", ...(then.length ? { hands_off: then } : {}) });
      await w.coach.put(approvedHandsOffKey("t_acme", "drf_1"), { hands_off: first }, new Date("2027-01-01"));
      expect((await ask()).body, String(first)).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_out_of_date });
      expect((w.told() as { answer?: string }).answer, String(first)).toBe(`failed: ${HANDS_OFF_FIXED}`);
      expect(await kept(), String(first)).toMatchObject({ hands_off: first });
    }
    const again = await handOffWorld(services(), { draft: "drf_1", hands_off: [HANDS] });
    expect((await again.ask()).body).toMatchObject({ outcome: "sign" });
    expect((await again.ask()).body).toMatchObject({ outcome: "sign" });
  });

  // KIFF issued the draft already: "already approved" says the hand-off was approved too, so only the one it was signed with.
  it("a draft approved already is approved only with the hand-off it was signed with", async () => {
    const approved = () => { const s = services(); s.drafts.drf_1 = { status: "confirmed", version: "v3", agent_id: "refunds-x" }; return s; };
    const without = await handOffWorld(approved(), { draft: "drf_1", hands_off: [HANDS] });
    expect((await without.ask()).body).toMatchObject({ outcome: "answered" });
    expect((without.w.told() as { answer?: string }).answer).toBe(`failed: ${HANDS_OFF_APPROVED}`);
    const signed = await handOffWorld(approved(), { draft: "drf_1", hands_off: [HANDS] });
    await signed.w.coach.put(approvedHandsOffKey("t_acme", "drf_1"), { hands_off: [HANDS] }, new Date("2027-01-01"));
    await signed.ask();
    expect(String((signed.w.told() as { answer?: unknown }).answer)).toMatch(/^already approved/);
    const none = await handOffWorld(approved(), { draft: "drf_1" });
    await none.ask();
    expect(String((none.w.told() as { answer?: unknown }).answer)).toMatch(/^already approved/);
  });

  // The hour a taf works at is its person's to read before the yes: the card says it from the value the taf is made with
  // (`once`, a day and hour, or `cron`), in the line every app draws above the Card, and never from Coach's own text.
  const DAY = "2027-01-14T09:00", WORKDAYS = "0 9 * * 1-5";
  it("a setup's card says when its taf works, first and whole, for one date, for weekdays and for several times a day", async () => {
    const line = async (card: Record<string, unknown>, headers: Record<string, string> = {}) => (await handOffWorld(services(), { draft: "drf_1", ...(card.once || card.cron ? { asked: ASKED } : {}), ...card }, headers)).words;
    expect(await line({ once: DAY })).toMatch(/^Once, on 14 January 2027 at 09:00 \u00b7 UTC\./);
    expect(await line({ cron: WORKDAYS })).toMatch(/^Weekdays at 09:00 \u00b7 UTC\./);
    expect(await line({ cron: " 0  9,17 * * 1-5 " })).toMatch(/^Weekdays at 09:00 and 17:00 \u00b7 UTC\./);
    // A language with no words for the hours says the whole line in English, never half of each.
    if (!hasOwnWords("el", "dial_on_schedule")) expect(await line({ cron: WORKDAYS }, { "Accept-Language": "el" })).toMatch(/^Weekdays at 09:00 \u00b7 UTC\./);
    expect(await line({ once: DAY }, { "Accept-Language": "es" })).toMatch(/^Una vez, el 14 de enero de 2027 a las 09:00 \u00b7 /);
    // An hour the dial has no closer words for still says that the taf starts by itself, and a day that went by is said as it was given.
    expect(await line({ cron: "0 9 1 1 *" })).toMatch(/^On a schedule\./);
    expect(await line({ once: "2025-01-14T09:00" })).toMatch(/^Once, on 14 January 2025 at 09:00 \u00b7 UTC\./);
    // With no hour, a day that never comes, two at once, or no draft to make a taf from, the card is as it was.
    const plain = await line({});
    for (const card of [{ once: "2027-02-30T09:00" }, { once: DAY, cron: WORKDAYS }, { once: 7 }]) {
      expect(await line(card), JSON.stringify(card)).toBe(plain);
    }
    expect((await handOffWorld(services(), { once: DAY })).words).not.toContain("Once");
  });

  // 31 Dec: the card's hour said "Thursday at 15:00" where Coach was told "Thursdays at 15:00". It takes the dial's words, which
  // the engine's shared cases hold, and keeps its own only where the dial has none closer than "On a schedule".
  it("says a card's hour in the dial's words, as Coach is told it, and its own words where the dial has none", () => {
    const now = new Date("2026-12-31T19:00:00Z");
    const hour = (cron: string) => hourWords(triggerOf({ cron }, "UTC") ?? wakeOf({ cron }, "UTC"), cron, "UTC", "en", now);
    expect(hour("0 15 * * 4")).toBe("Thursdays at 15:00 \u00b7 UTC");
    expect(hour("30 7 * * 1,3,5")).toBe("Mondays, Wednesdays and Fridays at 07:30 \u00b7 UTC");
    expect(hour("*/30 9-17 * * 1-5")).toBe("Every 30 minutes from 09:00 to 18:00 on weekdays \u00b7 UTC");
    expect(hour("30 7,19 * * *")).toBe("Every day at 07:30, 19:30 \u00b7 UTC");
    // No hour in it, so no zone.
    expect(hour("0 * * * *")).toBe("Every hour");
    expect(hour("*/15 * * * *")).toBe("Every 15 minutes");
    // Forms the dial can't word yet keep the card's own, and never read "On a schedule" where the card had better.
    expect(hour("0 9,17 * * 1-5")).toBe("Weekdays at 09:00 and 17:00 \u00b7 UTC");
    expect(hour("0 20-23 * * *")).toBe("Every hour from 20:00 to 24:00 \u00b7 UTC");
    expect(hour("0 9 * 1 *")).toBe("On a schedule");
  });

  it("an hour on a card says that it's Coach's suggestion, unless its words stand in what the person typed", async () => {
    const line = async (card: Record<string, unknown>, headers: Record<string, string> = {}) => (await handOffWorld(services(), { draft: "drf_1", cron: WORKDAYS, ...card }, headers));
    const theirs = /^Weekdays at 09:00 \u00b7 UTC\./, coachs = /^Coach's suggestion: Weekdays at 09:00 \u00b7 UTC\./;
    expect((await line({ asked: ASKED })).words).toMatch(theirs);
    expect((await line({ asked: `  ${ASKED.toUpperCase()} ` })).words, "case and spaces aside").toMatch(theirs);
    // Marked by Coach, with nothing to go by, or quoted from words nobody typed: Coach's.
    for (const card of [{ suggested: true }, {}, { suggested: true, asked: ASKED }, { asked: "every weekday at nine" }, { asked: 7 }, { asked: "" }]) {
      expect((await line(card)).words, JSON.stringify(card)).toMatch(coachs);
    }
    expect((await line({ suggested: true }, { "Accept-Language": "es" })).words.startsWith(wordsIn("es").suggest_label("").trim())).toBe(true);
    // What a yes to it keeps is the hour alone: somebody who says yes to Coach's idea has it as their own.
    const yes = await line({ suggested: true });
    expect((await yes.ask()).body).toMatchObject({ outcome: "sign" });
    expect(await yes.kept()).toMatchObject({ cron: WORKDAYS, zone: "UTC" });
    // The quote is no app's to draw.
    const served = (await yes.w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs")).body.components as Array<{ component: { id?: string } }>;
    expect(served.find((c) => c.component.id === "a1")!.component).not.toHaveProperty("asked");
  });

  // 26 Dec: "this week's payments, and again every Monday": the taf ran at its yes, and no card had ever said that a new one does.
  const ON = "this week's payments", FIRST_RUN = { runs: true, on: ON };
  it("a setup's card says that its taf works as soon as it's set up, on what, and whose idea that was, beside its hour or alone", async () => {
    const line = async (card: Record<string, unknown>, headers: Record<string, string> = {}) => (await handOffWorld(services(), { draft: "drf_1", ...card }, headers)).words;
    const first = `${wordsIn("en").dial_at_setup(ON)}.`, coachs = `Coach's suggestion: ${first}`, hour = "Weekdays at 09:00 \u00b7 UTC.", THEIRS = "Work my refunds";
    expect(first).toBe("Once as soon as it's set up: this week's payments.");
    // Each of the two is its person's by a quote of its own: the hour's words never vouch for the first run, nor the other way.
    for (const [card, said] of [
      [{ cron: WORKDAYS, asked: ASKED, at_setup: { ...FIRST_RUN, asked: THEIRS } }, `${hour} ${first}`],
      [{ cron: WORKDAYS, asked: ASKED, at_setup: { ...FIRST_RUN, suggested: true } }, `${hour} ${coachs}`],
      [{ cron: WORKDAYS, asked: ASKED, at_setup: FIRST_RUN }, `${hour} ${coachs}`],
      [{ cron: WORKDAYS, asked: ASKED, at_setup: { ...FIRST_RUN, asked: "right now as well" } }, `${hour} ${coachs}`],
      [{ cron: WORKDAYS, suggested: true, at_setup: { ...FIRST_RUN, asked: THEIRS } }, `Coach's suggestion: ${hour} ${first}`],
      [{ at_setup: { ...FIRST_RUN, asked: THEIRS } }, first],
      [{ at_setup: { ...FIRST_RUN, suggested: true, asked: THEIRS } }, coachs],
    ] as Array<[Record<string, unknown>, string]>) {
      const words = await line(card);
      expect(words.startsWith(said), `${JSON.stringify(card)}: ${words}`).toBe(true);
      expect(words.length).toBeLessThanOrEqual(160);
    }
    expect(await line({ cron: WORKDAYS, asked: ASKED, at_setup: { ...FIRST_RUN, asked: THEIRS } }, { "Accept-Language": "es" })).toContain(wordsIn("es").dial_at_setup(ON));
    // A stop that Coach or its person wrote at the end isn't drawn twice, in any script.
    for (const [on, lang, said] of [["the mail already waiting.", "en", "the mail already waiting."], ["which ones are open?!", "en", "which ones are open."], ["\u4eca\u9031\u306e\u652f\u6255\u3044\u3002", "ja", "\u4eca\u9031\u306e\u652f\u6255\u3044\u3002"]] as const) {
      const words = await line({ cron: WORKDAYS, asked: ASKED, at_setup: { runs: true, on, asked: THEIRS } }, { "Accept-Language": lang });
      const bare = on.replace(/[.?!\u3002]+$/, "");
      expect(words, on).toContain(`${wordsIn(lang).dial_at_setup(bare)}${said.slice(-1)}`);
      expect(words, on).not.toMatch(/[.?!\u3002]{2}/);
    }
    // A no, a yes that doesn't say on what, or one that can't be drawn as it is: the card says its hour alone. One date is that date's alone.
    for (const at_setup of [{ runs: false }, { runs: true }, { runs: true, on: "  " }, { runs: true, on: " ." }, { runs: true, on: "x".repeat(AT_SETUP_ON_MAX + 1) }, { runs: true, on: "a\u202eb" }, { runs: "yes", on: ON }, "yes"]) {
      const words = await line({ cron: WORKDAYS, asked: ASKED, at_setup });
      expect(words.startsWith(hour), JSON.stringify(at_setup)).toBe(true);
      expect(words, JSON.stringify(at_setup)).not.toContain("as soon as");
    }
    expect(await line({ once: DAY, asked: ASKED, at_setup: FIRST_RUN })).not.toContain("as soon as");
    // The quote is no app's to draw.
    const { w } = await handOffWorld(services(), { draft: "drf_1", at_setup: { ...FIRST_RUN, asked: THEIRS } });
    const served = (await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs")).body.components as Array<{ component: { id?: string; at_setup?: unknown } }>;
    expect(served.find((c) => c.component.id === "a1")!.component.at_setup).toEqual(FIRST_RUN);
  });

  it("a yes keeps the first run its card said, and no other: a changed one needs a new draft, and one that no read drew is read again", async () => {
    const both = await handOffWorld(services(), { draft: "drf_1", cron: WORKDAYS, at_setup: { ...FIRST_RUN, suggested: true } });
    expect((await both.ask()).body).toMatchObject({ outcome: "sign" });
    expect(cardTimeOf(await both.kept())).toEqual({ cron: WORKDAYS, at_setup: FIRST_RUN });
    const alone = await handOffWorld(services(), { draft: "drf_1", at_setup: FIRST_RUN });
    expect((await alone.ask()).body).toMatchObject({ outcome: "sign" });
    expect(cardTimeOf(await alone.kept())).toEqual({ at_setup: FIRST_RUN });
    for (const at_setup of [{ runs: false }, undefined]) {
      const no = await handOffWorld(services(), { draft: "drf_1", cron: WORKDAYS, ...(at_setup ? { at_setup } : {}) });
      expect((await no.ask()).body).toMatchObject({ outcome: "sign" });
      expect(cardTimeOf(await no.kept())).toEqual({ cron: WORKDAYS });
    }
    // Drawn with its hour alone, as a card shown before did: the first run was never read.
    const unread = await handOffWorld(services(), { draft: "drf_1", cron: WORKDAYS, at_setup: FIRST_RUN });
    const key = handsOffShownKey("t_acme", COACH, "a1"), { at_setup: _none, ...was } = (await unread.w.coach.get(key)) as Record<string, unknown>;
    await unread.w.coach.put(key, was, new Date("2027-01-01"));
    expect(await codeSaid(unread.ask)).toBe("time_unread");
    expect(await unread.kept()).toBeUndefined();
    // Signed for with another, or with none: this card isn't what was approved.
    for (const before of [{ cron: WORKDAYS }, { cron: WORKDAYS, at_setup: { runs: true, on: "every payment so far" } }]) {
      const signed = await handOffWorld(services(), { draft: "drf_1", cron: WORKDAYS, at_setup: FIRST_RUN });
      await signed.w.coach.put(approvedHandsOffKey("t_acme", "drf_1"), { hands_off: [], ...before, zone: "UTC" }, new Date("2027-01-01"));
      await signed.ask();
      expect((signed.w.told() as { answer?: string }).answer, JSON.stringify(before)).toBe(`failed: ${CARD_TIME_FIXED}`);
      expect(await signed.kept()).toMatchObject(before);
    }
  });

  // kiff/agents' show tool refuses by the same cases, before anybody sees the card (tool/show/testdata/first-run-words.json).
  it("reads what a first run works on as Coach's tool does, by one list of cases", () => {
    const shared = JSON.parse(readFileSync(new URL("./fixtures/first-run-words.json", import.meta.url), "utf8")) as { max: number; cases: Array<{ name: string; on: string; drawn: string | null }> };
    expect(AT_SETUP_ON_MAX).toBe(shared.max);
    expect(shared.cases.map(({ name, on }) => [name, cardTimeOf({ at_setup: { runs: true, on } })?.at_setup?.on ?? null])).toEqual(shared.cases.map(({ name, drawn }) => [name, drawn]));
  });

  it("a yes to a card that names a first run it can't say is answered back, and never taken for its hour alone", async () => {
    const undrawn = [{ runs: true }, { runs: true, on: " ." }, { runs: true, on: "x".repeat(AT_SETUP_ON_MAX + 1) }, { runs: true, on: "a\u202eb" }, { runs: true, on: "this week's thank-you mails \u2764\ufe0f" }];
    for (const card of [...undrawn.flatMap((at_setup) => [{ cron: WORKDAYS, at_setup }, { at_setup }]), { once: DAY, at_setup: FIRST_RUN }]) {
      const say = JSON.stringify(card), one = await handOffWorld(services(), { draft: "drf_1", ...card });
      expect(await codeSaid(one.ask), say).toBe("first_run_undrawn");
      expect((one.w.told() as { answer?: string }).answer, say).toBe(`failed: ${FIRST_RUN_UNDRAWN}`);
      expect(await one.kept(), say).toBeUndefined();
      // Approved another way, with KIFF: the approval stands for the hour its card said, and Coach hears that nobody approved a first run.
      const s = services();
      const over = await handOffWorld(s, { draft: "drf_1", ...card });
      s.drafts.drf_1 = { status: "confirmed", version: "v3", agent_id: "refunds-x" };
      await over.ask();
      expect((over.w.told() as { answer?: string }).answer, say).toBe(`failed: ${FIRST_RUN_UNAPPROVED}`);
      expect(cardTimeOf(await over.kept()), say).toEqual(cardTimeOf({ ...card, at_setup: undefined }));
    }
    // A character is one, however it is written, and a closing stop is none; and a no, or nothing said, is signed as before.
    for (const at_setup of [{ runs: true, on: "\u{1f4e6}".repeat(40) }, { runs: true, on: `${"x".repeat(AT_SETUP_ON_MAX)}.` }]) {
      const fits = await handOffWorld(services(), { draft: "drf_1", at_setup });
      expect((await fits.ask()).body).toMatchObject({ outcome: "sign" });
      expect(cardTimeOf(await fits.kept())?.at_setup).toBeDefined();
    }
    for (const at_setup of [{ runs: false }, undefined]) {
      expect((await (await handOffWorld(services(), { draft: "drf_1", cron: WORKDAYS, ...(at_setup ? { at_setup } : {}) })).ask()).body).toMatchObject({ outcome: "sign" });
    }
  });

  it("a card whose hour and first run can't both be read whole is never signed: Coach says it in fewer words", async () => {
    const long = "w".repeat(AT_SETUP_ON_MAX), said = (cron: string) => ({ draft: "drf_1", cron, suggested: true, at_setup: { runs: true, on: long, suggested: true } });
    // The zone's name gives way first, where the zone is the person's own.
    const own = await handOffWorld(services(), said(WORKDAYS));
    await own.w.coach.put(`t_acme#chat-zone#${own.w.stored.session}`, { zone: "Asia/Tokyo" }, new Date("2027-01-01"));
    const read = await own.w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    const words = (read.body.components as Array<{ component: { id?: string; signs?: { words?: string } } }>).find((c) => c.component.id === "a1")!.component.signs!.words!;
    expect(words.startsWith(`Coach's suggestion: Weekdays at 09:00. Coach's suggestion: ${wordsIn("en").dial_at_setup(long)}.`), words).toBe(true);
    expect(words.length).toBeLessThanOrEqual(160);
    expect((await own.ask()).body).toMatchObject({ outcome: "sign" });
    const over = await handOffWorld(services(), said("0 9,11,13,15,17 * * 1-5"));
    expect(over.words.length).toBeGreaterThan(160);
    expect(await codeSaid(over.ask)).toBe("time_long");
    const FEWER = "say what at_setup works on in fewer words or say no to it (runs: false)", RANGE = "write hours that follow each other as a range (9-17), or name fewer of them";
    expect((over.w.told() as { answer?: string }).answer).toContain(`the card: ${FEWER}, or ${RANGE}, and show it again.`);
    expect(await over.kept()).toBeUndefined();
    // With no first run on it, only its hours can be shorter; and as a range they are.
    const hours = await handOffWorld(services(), { draft: "drf_1", cron: "0 8,9,10,11,12,13,14,15,16,17,18,19 * * 1,2,3,4,6", suggested: true }, { "Accept-Language": "es" });
    expect(hours.words.length).toBeGreaterThan(160);
    expect(await codeSaid(hours.ask)).toBe("time_long");
    expect((hours.w.told() as { answer?: string }).answer).toBe(`failed: what this approval says of when the taf works is too long to be read whole on the card: ${RANGE}, and show it again.`);
    const range = await handOffWorld(services(), { draft: "drf_1", cron: "0 8-19 * * 1,2,3,4,6", suggested: true }, { "Accept-Language": "es" });
    expect(range.words.length).toBeLessThanOrEqual(160);
    expect((await range.ask()).body).toMatchObject({ outcome: "sign" });
  });

  it("a card's hour is the person's own, where their chat is", async () => {
    const h = await handOffWorld(services(), { draft: "drf_1", once: DAY, asked: ASKED });
    await h.w.coach.put(`t_acme#chat-zone#${h.w.stored.session}`, { zone: "Asia/Tokyo" }, new Date("2027-01-01"));
    const read = await h.w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    expect((read.body.components as Array<{ component: { id?: string; signs?: { words?: string } } }>).find((c) => c.component.id === "a1")!.component.signs?.words)
      .toMatch(/^Once, on 14 January 2027 at 09:00 \u00b7 Japan Standard Time\./);
    await h.ask();
    expect(await h.kept()).toMatchObject({ once: DAY, zone: "Asia/Tokyo" });
  });

  it("a card's hour and its hand-off are both said whole, the hour first, or the hand-off is refused", async () => {
    const both = await handOffWorld(services(), { draft: "drf_1", cron: WORKDAYS, asked: ASKED, hands_off: [HANDS] });
    const said = `Weekdays at 09:00 \u00b7 UTC. ${wordsIn("en").approval_hands_off(["Refunds"])}`;
    expect(both.words.startsWith(said)).toBe(true);
    expect(both.words.length).toBeLessThanOrEqual(160);
    expect((await both.ask()).body).toMatchObject({ outcome: "sign" });
    expect(await both.kept()).toMatchObject({ hands_off: [HANDS], cron: WORKDAYS, zone: "UTC" });
    // One date and a longer name don't fit with the zone's name: nobody said a zone, so UTC stays named and the hand-off is
    // refused, with what to do; in the person's own zone the zone's name makes room, and both are said.
    const one = await handOffWorld(services(), { draft: "drf_1", once: DAY, asked: ASKED, hands_off: [HANDS] }), { w } = one, long = "N".repeat(48);
    w.tafs.held.set(`t_acme#${HANDS}`, { ...w.tafs.held.get(`t_acme#${HANDS}`)!, name: long });
    const read = async () => {
      const r = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
      return (r.body.components as Array<{ component: { id?: string; signs?: { words?: string } } }>).find((c) => c.component.id === "a1")!.component.signs?.words ?? "";
    };
    const alone = await read();
    expect(alone).toMatch(/^Once, on 14 January 2027 at 09:00 \u00b7 UTC\./);
    expect(alone).not.toContain(long);
    await w.coach.put(`t_acme#chat-zone#${w.stored.session}`, { zone: "Europe/Paris" }, new Date("2030-01-01T00:00:00Z"));
    expect(await read()).toBe(`Once, on 14 January 2027 at 09:00. ${wordsIn("en").approval_hands_off([long])}`);
    await w.coach.put(`t_acme#chat-zone#${w.stored.session}`, {}, new Date("2030-01-01T00:00:00Z"));
    await read();
    const refused = (await one.ask()).body as { answer?: string };
    expect(refused).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_hands_off_refused });
    expect(refused.answer).toContain("beside it: name one taf, or ask the owner to give that taf a shorter name");
  });

  it("Approve keeps the hour the card said, and the draft keeps it: another hour needs a new draft", async () => {
    const one = await handOffWorld(services(), { draft: "drf_1", once: DAY });
    expect((await one.ask()).body).toMatchObject({ outcome: "sign" });
    expect(await one.kept()).toMatchObject({ hands_off: [], once: DAY, zone: "UTC" });
    // A card that says none is signed with none: its taf starts nothing by itself (makeTaf).
    const none = await handOffWorld(services(), { draft: "drf_1" });
    expect((await none.ask()).body).toMatchObject({ outcome: "sign" });
    expect(cardTimeOf(await none.kept())).toBeUndefined();
    expect(await none.kept()).toMatchObject({ hands_off: [] });
    // An hour that no read drew is read again, never signed over; drawn at the next read, it's signed.
    const unread = await handOffWorld(services(), { draft: "drf_1", once: DAY });
    await unread.w.coach.remove(handsOffShownKey("t_acme", COACH, "a1"));
    expect((await unread.ask()).body).toMatchObject({ outcome: "read_again" });
    expect(await codeSaid(unread.ask)).toBe("time_unread");
    expect(await unread.kept()).toBeUndefined();
    await unread.w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    expect((await unread.ask()).body).toMatchObject({ outcome: "sign" });
    // A computer with no key of its own polls the same chat and has no Approve: what the phone drew stays, and its yes goes on.
    // A device whose read planque refused drew none of it, so its card is read again.
    for (const [proof, down, outcome] of [["", undefined, "sign"], [PROOF, 403, "read_again"]] as const) {
      const s = services(), two = await handOffWorld(s, { draft: "drf_1", once: DAY });
      s.grantsDown = down;
      await two.w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, { "planque-device-signature": proof }, "can=signs");
      s.grantsDown = undefined;
      expect((await two.ask()).body, String(outcome)).toMatchObject({ outcome });
    }
    // A day that went by while the card waited, or that never comes, ends the card: Coach asks for another.
    for (const once of ["2025-01-14T09:00", "2027-02-30T09:00"]) {
      const gone = await handOffWorld(services(), { draft: "drf_1", once });
      expect((await gone.ask()).body, once).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_time_passed });
      expect(wordsIn("en").approval_time_passed).not.toBe(wordsIn("en").approval_out_of_date);
      expect((gone.w.told() as { answer?: string }).answer).toBe(`failed: ${CARD_TIME_PASSED}`);
      expect(await gone.kept(), once).toBeUndefined();
    }
    // The draft was put to a signature with another hour: answered back to Coach, and the first one stands.
    const signed = await handOffWorld(services(), { draft: "drf_1", cron: WORKDAYS });
    await signed.w.coach.put(approvedHandsOffKey("t_acme", "drf_1"), { hands_off: [], once: DAY, zone: "UTC" }, new Date("2027-01-01"));
    expect((await signed.ask()).body).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_out_of_date });
    expect((signed.w.told() as { answer?: string }).answer).toBe(`failed: ${CARD_TIME_FIXED}`);
    expect(await signed.kept()).toMatchObject({ once: DAY });
    // The same hour asked again is taken; a card that says none now isn't, since its phone may still sign the first.
    const same = async (card: Record<string, unknown>) => {
      const again = await handOffWorld(services(), { draft: "drf_1", ...card });
      await again.w.coach.put(approvedHandsOffKey("t_acme", "drf_1"), { hands_off: [], once: DAY, zone: "UTC" }, new Date("2027-01-01"));
      const { body } = await again.ask();
      expect(await again.kept()).toMatchObject({ once: DAY });
      return { body, told: again.w.told() as { answer?: string } };
    };
    expect((await same({ once: DAY })).body).toMatchObject({ outcome: "sign" });
    expect((await same({})).told.answer).toBe(`failed: ${CARD_TIME_FIXED}`);
    // A draft asked for before with no hour said: the card says one now, and it's the one kept.
    const later = await handOffWorld(services(), { draft: "drf_1", once: DAY });
    await later.w.coach.put(approvedHandsOffKey("t_acme", "drf_1"), { hands_off: [] }, new Date("2027-01-01"));
    expect((await later.ask()).body).toMatchObject({ outcome: "sign" });
    expect(await later.kept()).toMatchObject({ hands_off: [], once: DAY, zone: "UTC" });
  });

  it("a draft approved already is approved only with the hour it was signed with", async () => {
    const approved = () => { const s = services(); s.drafts.drf_1 = { status: "confirmed", version: "v3", agent_id: "refunds-x" }; return s; };
    for (const [kept, card, said] of [[{ once: DAY }, { cron: WORKDAYS }, `failed: ${CARD_TIME_APPROVED}`], [{ once: DAY }, { once: DAY }, "already approved"], [{}, {}, "already approved"],
      // Signed with none: a card that says an hour now is no yes to it.
      [{}, { once: DAY }, `failed: ${CARD_TIME_APPROVED}`], [{ once: DAY }, {}, `failed: ${CARD_TIME_APPROVED}`]] as const) {
      const h = await handOffWorld(approved(), { draft: "drf_1", ...card });
      await h.w.coach.put(approvedHandsOffKey("t_acme", "drf_1"), { hands_off: [], ...kept, zone: "UTC" }, new Date("2027-01-01"));
      await h.ask();
      expect(String((h.w.told() as { answer?: unknown }).answer).startsWith(said), JSON.stringify([kept, card])).toBe(true);
    }
  });

  // A connection's own approval signs no Cards, so it says nothing of the draft's hand-off: the Cards' approval, still to
  // come, is the one that fixes it.
  it("approving the connection alone, or tapping a sign-in card, keeps no hand-off", async () => {
    const s = services();
    s.grants = [grant()];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await world(s, { draft: "drf_1", hands_off: [HANDS] });
    await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    const r = await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", shown_digest: sha256(grant().request) });
    expect(r.body).toMatchObject({ outcome: "sign", ask: { step: "connect" } });
    expect(await w.coach.get(approvedHandsOffKey("t_acme", "drf_1"))).toBeUndefined();
    // Nor does a tap on a sign-in card that names a draft: it approves nothing.
    s.grants = [grant({ status: "connected" })];
    const tap = await world(s, { type: "sign_in", draft: "drf_1" });
    expect((await tap.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body).toEqual({ outcome: "sign_in" });
    expect(await tap.coach.get(approvedHandsOffKey("t_acme", "drf_1"))).toBeUndefined();
  });

  // Gap 14: the Card's approval notes the grant's sending tools again, as its profile says now, so a connection
  // that changed since it was connected counts as it is when the taf's Card is approved.
  it("notes the connection's sending tools again as its Card is approved, as its profile says now", async () => {
    const s = services();
    const sends = { v: "kiff.profile.v1", operations: [{ tool: "reply", kind: "write", effect: "sends", resource: { noun: "ticket", outside: true } }] };
    s.grants = [grant({ status: "connected" }, { profile: sends })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await world(s, { draft: "drf_1" });
    await w.coach.put("t_acme#sends-outside#refunds-x", { grants: { g_1: [], g_other: ["post"] }, at: "x" }, new Date("2027-01-01"));
    expect((await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    expect(await w.coach.get("t_acme#sends-outside#refunds-x")).toMatchObject({ grants: { g_1: ["reply"], g_other: ["post"] } });
  });

  // Eval 42781271564: Setup gave Refunds get_charge and read_charge, and drafted its Card over read_charge
  // alone; KIFF refused every get_charge, and the taf asked its owner for a Card it shouldn't need.
  it("a draft that leaves one of the taf's tools uncovered, with no Card in force covering it, isn't signed", async () => {
    const s = services();
    const tools = [{ tool: "create_refund", name: "refund_k3", title: "Refund a payment" }, { tool: "stripe_api_read", name: "get_charge", title: "Read a charge", read_only: true },
      { tool: "stripe_api_read", name: "read_charge", title: "Check a charge", read_only: true }, { tool: "stripe_api_details", name: "fields_ab", read_only: true, setup_reads: true },
      // Listed with no KIFF name: left out, never compared by the vendor's own name, which no Card covers.
      { tool: "vendor_only_name", title: "A tool with no KIFF name" }];
    s.grants = [grant({ status: "connected" }, { tools })];
    const card = { id: "c1", subject: "refunds-x", grants: [{ action: "refund_k3" }, { action: " READ_CHARGE " }], on_exceed: "owner", aggregates: [{ quantity: "count", limit: 20, window: "calendar_day" }] };
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [card] };
    const ask = async () => (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    const r = await ask();
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.uncovered("Read a charge") });
    expect(String(r.answer)).toMatch(/^failed: no Card covers "Read a charge".*no_mandate_issued/);
    // A Card in force covers it, the agent's own: the draft revises only the Cards it names, so it's signed.
    s.mandates = [{ id: "c0", subject: "refunds-x", active: true, grants: [{ action: "get_charge" }] }];
    expect(await ask()).toMatchObject({ outcome: "sign" });
    // Another agent's Card, or one no longer in force, covers nothing of this taf's.
    s.mandates = [{ id: "c0", subject: "other-y", active: true, grants: [{ action: "get_charge" }] }, { id: "c9", subject: "refunds-x", active: false, grants: [{ action: "get_charge" }] }];
    expect(await ask()).toMatchObject({ outcome: "answered", note: WORDS.uncovered("Read a charge") });
    // The draft covering it: signed. Setup's own read (fields_ab) is never asked for, nor the tool with no KIFF name.
    s.mandates = [];
    s.drafts.drf_1.cards = [{ ...card, grants: [...card.grants, { action: "get_charge" }] }];
    expect(await ask()).toMatchObject({ outcome: "sign" });
    // The Cards in force can't be read: read again, never signed on trust.
    s.mandates = 503;
    expect(await ask()).toEqual({ outcome: "read_again", note: WORDS.cardsUnread });
  });

  // Eval 43657637947: the taf held a read from a connection the draft didn't touch, which no Card covered; KIFF refused
  // it, and the session's latch then stopped the refund KIFF would have allowed. Every connected app of the taf is checked.
  it("a draft that leaves a tool of the taf's other connected app uncovered, with no Card in force covering it, isn't signed", async () => {
    const s = services();
    const refunds = grant({ status: "connected" }, { tools: [{ tool: "create_refund", name: "refund_k3", title: "Refund a payment" }] });
    const reads = (over: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => grant({ id: "g_2", status: "connected", vendor: "Stripe reads", ...over },
      { tools: [{ tool: "stripe_api_read", name: "get_charge", title: "Read a charge", read_only: true }, { tool: "stripe_api_details", name: "fields_ab", read_only: true, setup_reads: true }], ...request });
    s.grants = [refunds, reads()];
    const card = { id: "c1", subject: "refunds-x", grants: [{ action: "refund_k3" }], on_exceed: "owner", aggregates: [{ quantity: "count", limit: 20, window: "calendar_day" }] };
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [card] };
    const ask = async () => (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    const r = await ask();
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.uncovered("Read a charge") });
    expect(String(r.answer)).toMatch(/^failed: no Card covers "Read a charge", which the taf's Stripe reads connection gives it.*no_mandate_issued/);
    // The reads' Card has no total of its own: KIFF adds its count there (2.4 (b)), never the owner's.
    expect(String(r.answer)).toContain(`the reads' Card, with no total: KIFF adds its own count there, never the owner's`);
    // The draft covering it, or a Card of the agent's in force: signed. Setup's own read (fields_ab) is never asked for.
    s.drafts.drf_1.cards = [{ ...card, grants: [...card.grants, { action: " GET_CHARGE " }] }];
    expect(await ask()).toMatchObject({ outcome: "sign" });
    s.drafts.drf_1.cards = [card];
    s.mandates = [{ id: "c0", subject: "refunds-x", active: true, grants: [{ action: "get_charge" }] }];
    expect(await ask()).toMatchObject({ outcome: "sign" });
    s.mandates = [];
    // Another taf's connection, a removed one, or one whose tools still wait for their own approval: not this check's.
    for (const other of [reads({}, { agent: "chargebacks-y" }), reads({ status: "disconnected" }), reads({ status: "pending" })]) {
      s.grants = [refunds, other];
      expect((await ask()).note).not.toBe(WORDS.uncovered("Read a charge"));
    }
  });

  // tafs cloud once built its own Cards for the phones that said they sign them (`built_cards`, `built_combined`). A phone
  // from then still says so: it gets Coach's own draft on the cards step, on the tap and on /check, as any other does.
  it("a phone that still says built_cards signs Coach's draft on the cards step", async () => {
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" },
      { tool: "get_charge", name: "get_charge_k3", title: "Read a charge", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    s.connections = [{ name: "refund_charge_k3", class: "money" }, { name: "get_charge_k3", class: "read" }];
    const each = { id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [] };
    const daily = { id: "daily", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 20_000, window: "calendar_day" }] };
    const reads = { id: "reads", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "get_charge_k3" }], aggregates: [{ quantity: "count", limit: 10_000, window: "calendar_day", origin: "guard" }] };
    const cards = ruled(s.grants, [each, daily, reads]);
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards };
    const can = ["built_cards", "built_combined", "signs"];
    const w = await world(s, { draft: "drf_1" }, { rulesFrom: cards });
    expect((await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can })).body).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    const checked = (await w.call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3", conversation: w.agents.events.get(w.stored.session) ?? [], can })).body;
    expect(checked).toMatchObject({ outcome: "ok", version: "v3" });
    for (const k of ["step", "request", "preview"]) expect(checked).not.toHaveProperty(k);
  });

  // A read goes ahead by default; a person who wants to be asked before one is asked: the stricter choice is theirs.
  it("signs a plain read the person agreed asks them each time", async () => {
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" },
      { tool: "list_charges", name: "list_charges_k3", title: "List charges", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    s.connections = [{ name: "refund_charge_k3", class: "money" }, { name: "list_charges_k3", class: "read", read_only: true }];
    const each = { id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [] };
    const lists = { id: "lists", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "list_charges_k3", gate: "asks" }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] };
    const daily = { id: "daily", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 20_000, window: "calendar_day" }] };
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards: ruled(s.grants, [each, daily, lists]) };
    const agreed = [{ tool: "refund_charge", over: "ask", limits: [{ quantity: "sum(amount)", window: "call", limit: 5000, over: "ask" }, { quantity: "sum(amount)", window: "calendar_day", limit: 20_000, over: "refuse" }] },
      { tool: "list_charges", over: "ask" }];
    const ask = async (line: string) => {
      const w = await world(s, { draft: "drf_1" }, { rules: false });
      const rules = agreed.map((r) => (r.tool === "list_charges" ? { ...r, line } : r));
      w.agents.show(w.stored, { type: "notice", id: "rules-r", tone: "info", text: "Refunds up to €50 each ask you, €200 a day; listing charges asks you each time.", rules });
      w.agents.show(w.stored, { type: "confirm", id: "ok-rules-r", text: "Agree?", agrees: "rules-r", options: [{ value: "agree", label: "Agree" }] });
      const list = w.agents.events.get(w.stored.session)!;
      list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: "ok-rules-r", type: "confirm", answer: "agree", words: "Agree" } } as never);
      return (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    };
    expect(await ask("Lists charges, asking you each time")).toMatchObject({ outcome: "sign" });
  });

  // The yes is for what stands above the tapped card: every app draws a chat in order, so rules shown after it are ones the
  // person can't have read. Whether they differ in a figure or only in one more tool, that tap signs nothing.
  describe("rules shown after an approval aren't what its tap agrees to", () => {
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" }, { tool: "send_note", name: "send_note_k3", title: "Send a note" }];
    const refunds = (day: number) => ({ tool: "refund_charge", over: "refuse", limits: [{ quantity: "sum(amount)", window: "calendar_day", limit: day }] });
    const note = { tool: "send_note", over: "ask" };
    const opened = async () => {
      const s = services();
      s.grants = [grant({ status: "connected" }, { tools })];
      s.connections = [{ name: "refund_charge_k3", class: "money" }, { name: "send_note_k3", class: "message" }];
      const cards = [{ id: "daily", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 20_000, window: "calendar_day" }] },
        { id: "notes", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "send_note_k3", gate: "asks" }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] }];
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards: ruled(s.grants, cards) };
      const w = await world(s, { draft: "drf_1" }, { rules: false, asShown: true });
      const notice = (id: string, text: string, rules: unknown[]) => w.agents.show(w.stored, { type: "notice", id, tone: "info", text, rules });
      const approval = (id: string) => w.agents.ask(w.stored, { type: "approval", id, grant: "g_1", draft: "drf_1" });
      const tap = async (id: string) => (await w.call("POST", `/v1/tafs/${COACH}/components/${id}/approval`, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
      return { w, notice, approval, tap };
    };
    const A = "Refunds up to €200 a day; past it, refused. Each note asks you.";

    it("signs when nothing was shown since", async () => {
      const { notice, approval, tap } = await opened();
      notice("rules-a", A, [refunds(20_000), note]);
      approval("a2");
      expect(await tap("a2")).toMatchObject({ outcome: "sign" });
    });

    it.each([
      ["another figure", "rules-b", [refunds(20_000), note], [refunds(50_000), note]],
      ["one more tool, the same figures", "rules-b", [refunds(20_000)], [refunds(20_000), note]],
      ["the same notice, changed", "rules-a", [refunds(20_000)], [refunds(20_000), note]],
    ])("refuses a tap on the earlier approval: %s", async (_what, id, before, after) => {
      const { notice, approval, tap } = await opened();
      notice("rules-a", A, before);
      approval("a2");
      notice(id, "Refunds up to €500 a day; past it, refused. Each note asks you.", after);
      const r = await tap("a2");
      expect(r).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_out_of_date });
      expect(r.answer).toContain("Show the approval again");
      expect(await codeSaid(() => tap("a2"))).toBe("rules_shown_after");
    });

    it("reads again, with nothing more for Coach to do, where a newer approval stands under the new rules, and that one signs", async () => {
      const { notice, approval, tap } = await opened();
      notice("rules-a", A, [refunds(20_000)]);
      approval("a2");
      notice("rules-b", A, [refunds(20_000), note]);
      approval("a3");
      expect(await tap("a2")).toMatchObject({ outcome: "read_again" });
      expect(await codeSaid(() => tap("a2"))).toBe("rules_newer_approval");
      expect(await tap("a3")).toMatchObject({ outcome: "sign" });
    });

    // One app draws an approval shown again under its own id where it first stood, above the newer rules: so it's read there,
    // and only a new id can stand under them.
    it("refuses the same approval shown again under its old id after new rules, and signs it under a new one", async () => {
      const { w, notice, approval, tap } = await opened();
      notice("rules-a", A, [refunds(20_000), note]);
      approval("a2");
      notice("rules-b", A, [refunds(20_000), note]);
      approval("a2");
      expect(await tap("a2")).toMatchObject({ outcome: "answered" });
      const heard = JSON.stringify(w.agents.runs.flatMap((r) => r.requirements ?? []).filter((q) => (q.input as { id?: string }).id === "a2").map((q) => q.result));
      expect(heard).toContain("under a new id");
      approval("a4");
      expect(await tap("a4")).toMatchObject({ outcome: "sign" });
    });

    // kiff/agents returns a chat run by run, so a run resumed after a newer one began has its later events listed first. The
    // screen draws by time, and so does this check.
    it("reads the order the screen draws, never the order the events come in", async () => {
      const { w, notice, approval, tap } = await opened();
      notice("rules-a", A, [refunds(20_000), note]);
      approval("a2");
      notice("rules-b", A, [refunds(20_000), note]);
      const list = w.agents.events.get(w.stored.session)!;
      const at = (id: string) => list.findIndex((e) => (e.body as { id?: unknown } | null)?.id === id);
      const [late] = list.splice(at("rules-b"), 1);
      list.splice(at("a2"), 0, { ...late!, time: new Date(Date.parse(late!.time) + 60_000).toISOString() });
      expect(await tap("a2")).toMatchObject({ outcome: "answered" });
    });

    it("refuses it too when the rules were taken back", async () => {
      const { w, notice, approval, tap } = await opened();
      notice("rules-a", A, [refunds(20_000), note]);
      approval("a2");
      w.agents.show(w.stored, { type: "notice", id: "rules-a", tone: "info", text: "Those rules are gone." });
      expect(await tap("a2")).toMatchObject({ outcome: "answered" });
    });
  });

  // What the person agrees to and signs is theirs, whoever said it first: a figure
  // Coach suggested is held to the notice and the Cards like one they typed, and their tap signs it.
  it("signs a figure Coach suggested, and a tool Coach suggested, on the person's one tap", async () => {
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" },
      { tool: "stripe_api_read", name: "read_charge_k3", title: "Read a charge", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    s.connections = [{ name: "refund_charge_k3", class: "money" }, { name: "read_charge_k3", class: "money" }];
    const each = { id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [] };
    const daily = { id: "daily", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 20_000, window: "calendar_day" }] };
    const lookups = { id: "lookups", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "read_charge_k3", opens: [{ class: "money" }], gate: "asks" }], aggregates: [] };
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards: ruled(s.grants, [each, daily, lookups]) };
    const agreed = [{ tool: "refund_charge", over: "ask", limits: [{ quantity: "sum(amount)", window: "call", limit: 5000, over: "ask" }, { quantity: "sum(amount)", window: "calendar_day", limit: 20_000, over: "refuse" }] },
      { tool: "stripe_api_read", over: "ask" }];
    const w = await world(s, { draft: "drf_1" }, { rules: false });
    const list = w.agents.events.get(w.stored.session)!;
    list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "owner_message", body: { text: "Handle my refunds." } } as never);
    w.agents.show(w.stored, { type: "notice", id: "rules-f", tone: "info", text: "Refunds up to €50 each, €200 a day; a charge read asks you each time.", rules: agreed });
    const drawn = ((await w.call("GET", `/v1/tafs/${COACH}/conversation`)).body.components as Array<{ component: { id?: string; text?: string } }>).find((c) => c.component.id === "rules-f")!.component.text!;
    // Neither figure is marked by Coach, and the person typed none: tafs cloud says whose they are, and nothing is refused for it.
    // With no currency on the rule its figures can't be written as money, so the tool is named alone.
    expect(drawn.split("\n").slice(1)).toEqual(["Coach's suggestion: Refund charge"]);
    expect((await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "sign" });
  });

  // A lookup agreed as asking each time is proved only by the gate KIFF serves on its Card (askUnheld), refused with none.
  it("a read agreed as asking is proved by KIFF's served gate alone", () => {
    const grantOfTools = { id: "g_1", request: { tools: [{ tool: "read_charge", name: "read_charge_k3", read_only: true }] } } as unknown as ApprovalGrant;
    const rules: AgreedRule[] = [{ tool: "read_charge", over: "ask" }];
    const card = (gate?: string) => [{ id: "lookups", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "read_charge_k3", opens: [{ class: "money" }], ...(gate ? { gate } : {}) }], aggregates: [] }];
    expect(askUnheld([grantOfTools], card("asks"), rules)).toBeUndefined();
    expect(askUnheld([grantOfTools], card(), rules)).toMatchObject({ action: "read_charge_k3", gate: "" });
  });

  // A money write whose agreed figures give no Card KIFF signs is the owner's to answer: nothing was drafted, so
  // the owner reads that the rules leave it out, never that a Card's limit differs from the rules.
  it("agreed figures that give a money write no Card ask the owner, and say nothing was drafted", async () => {
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" },
      { tool: "get_charge", name: "get_charge_k3", title: "Read a charge", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    s.connections = [{ name: "refund_charge_k3", class: "money" }, { name: "get_charge_k3", class: "read" }];
    const each = { id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [] };
    const reads = { id: "reads", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "get_charge_k3" }], aggregates: [{ quantity: "count", limit: 10_000, window: "calendar_day", origin: "guard" }] };
    const cards = ruled(s.grants, [each, reads]);
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards };
    const w = await world(s, { draft: "drf_1" }, { rulesFrom: cards });
    const r = (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesMissing("Refund a charge") });
  });

  // What's signed is Coach's draft, on each step that signs a Card, so every check reads its shapes there: one Card over both
  // tools, with no opening, cap or total of the agreed rules, is refused; so is one lifetime cap the owner never agreed.
  describe("every step that signs Cards checks each Card of the draft against the agreed rules", () => {
    const tools = [{ tool: "refund_charge", name: "refund_charge_g1", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" },
      { tool: "get_charge", name: "get_charge_g1", title: "Read a charge", read_only: true }];
    const each = { id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_g1", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [] };
    const daily = { id: "daily", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_g1", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 20_000, window: "calendar_day" }] };
    const reads = { id: "reads", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "get_charge_g1" }], aggregates: [{ quantity: "count", limit: 10_000, window: "calendar_day", origin: "guard" }] };
    const API = { kind: "api_key", api: { url: "https://example.com/desk/openapi.json", digest: "a".repeat(64), base: "https://desk.example.com/v1", auth: { in: "header", name: "X-Desk-Key" } } };
    const steps = [
      { step: "cards", g: (t: unknown[]) => grant({ status: "connected" }, { tools: t }) },
      { step: "tools_and_cards", g: (t: unknown[]) => grant({ status: "pending", connected: [{ tool: "get_charge" }] }, { tools: t }) },
      { step: "key_and_cards", g: (t: unknown[]) => grant({}, { ...API, tools: t }) },
    ] as const;
    // `built_*` is what a phone from before may still say: it changes nothing.
    const asked = async (s: Services, g: ReturnType<typeof grant>, step: string, agreed: unknown[]) => {
      const w = await world(s, { draft: "drf_1" }, { rulesFrom: agreed });
      return (await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(g.request), draft: "drf_1", shown_draft: "v3", can: [step, "built_cards", "built_combined"] })).body;
    };
    for (const { step, g: made } of steps) {
      it(`${step}: the agreed Cards are signed, and a Card over every tool with none of the agreed shapes is refused`, async () => {
        const s = services();
        const g = made(tools);
        s.grants = [g];
        s.connections = [{ name: "refund_charge_g1", class: "money" }, { name: "get_charge_g1", class: "read" }];
        const agreed = ruled(s.grants, [each, daily, reads]);
        s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards: agreed };
        expect(await asked(s, g, step, agreed)).toMatchObject({ outcome: "sign", ask: { step } });
        s.drafts.drf_1.cards = [{ id: "all", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_g1" }, { action: "get_charge_g1" }], aggregates: [] }];
        expect(await asked(s, g, step, agreed)).toMatchObject({ outcome: "answered" });
      });
      it(`${step}: a Card with a limit the owner never agreed is refused`, async () => {
        const s = services();
        const g = made([...tools, { tool: "send_reply", name: "send_reply_g1", title: "Send a reply" }]);
        s.grants = [g];
        s.connections = [{ name: "refund_charge_g1", class: "money" }, { name: "get_charge_g1", class: "read" }, { name: "send_reply_g1", class: "write" }];
        const agreed = ruled(s.grants, [each, daily, reads, { id: "send", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "send_reply_g1" }], aggregates: [] }]);
        const capped = agreed.map((c) => ((c as { id: string }).id === "send" ? { ...(c as object), aggregates: [{ quantity: "count", limit: 1, window: "lifetime" }] } : c));
        s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards: capped };
        const r = await asked(s, g, step, agreed);
        expect(r).toMatchObject({ outcome: "answered" });
        expect(String(r.answer)).toContain("a limit the owner never agreed: 1 on count, per lifetime.");
      });
    }
  });

  // Eval 43681227913: list_charges was taken in KIFF by another connection, so planque granted this taf "list_charges_noyy". Coach drafted
  // the Card over "list_charges", the other connection's name, and it was signed: the taf's own list tool had no Card. A Card
  // covers a renamed tool by its registered name (request.tools[].name) only, never the vendor's (tool).
  it("a Card over a renamed tool's vendor name isn't signed: Coach hears the name planque registered for this taf", async () => {
    const s = services();
    const tools = [{ tool: "stripe_api_details", name: "stripe_api_details_noyy", title: "Stripe API details", setup_reads: true },
      { tool: "list_charges", name: "list_charges_noyy", title: "List charges", read_only: true },
      { tool: "stripe_api_read", name: "read_charge", title: "Read a charge", read_only: true },
      { tool: "create_refund", name: "refund_charge", title: "Refund a charge", resource_argument: "charge" }];
    // The same taf's earlier Stripe connection, still connected, holds "list_charges": the stray check alone let the Card through.
    const earlier = grant({ id: "g_0", status: "connected" }, { tools: [{ tool: "list_charges", name: "list_charges", read_only: true }] });
    s.grants = [earlier, grant({ status: "connected" }, { tools })];
    const reads = (action: string) => ({ id: "list-charges", subject: "refunds-x", grants: [{ action }], aggregates: [{ quantity: "count", limit: 1000, window: "calendar_day" }] });
    const others = [
      { id: "refund-each", subject: "refunds-x", grants: [{ action: "refund_charge", limits: { amount: 500 } }], on_exceed: "owner", aggregates: [] },
      { id: "refund-day", subject: "refunds-x", grants: [{ action: "refund_charge" }], on_exceed: "refuse", aggregates: [{ quantity: "sum(amount)", limit: 5000, window: "calendar_day" }] },
      { id: "read-charge", subject: "refunds-x", grants: [{ action: "read_charge" }], aggregates: [{ quantity: "count", limit: 1000, window: "calendar_day" }] },
    ];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [others[0], others[1], reads("list_charges"), others[2]] };
    const ask = async () => (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    const r = await ask();
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.registeredName("List charges") });
    expect(String(r.answer)).toBe(`failed: the Card covers "list_charges", but this taf's connection gives that tool as "list_charges_noyy": "list_charges" is another connection's name in KIFF, so it isn't signed. Draft it again with "list_charges_noyy" in its place. ${REFUSAL_CLOSED} ${DRAW_AGAIN} ${KEEP_THE_REST}`);
    // The list tool marked as Setup's own read (setup_reads): the coverage check leaves it out, and the earlier connection's
    // "list_charges" passes the stray check, so before this check the draft was signed with the taf's list tool on no Card.
    const setupList = tools.map((t) => (t.tool === "list_charges" ? { ...t, setup_reads: true } : t));
    s.grants = [{ ...earlier, request: { ...earlier.request } }, grant({ status: "connected" }, { tools: setupList })];
    s.drafts.drf_1.cards = [others[0], others[1], { ...reads("list_charges"), grants: [{ action: "list_charges" }] }, others[2]];
    expect((await ask()).note).toBe(WORDS.registeredName("List charges"));
    s.drafts.drf_1.cards = [others[0], others[1], reads("list_charges"), others[2]];
    // With no other connection holding the name: the same answer, not the stray one, so Coach hears the name to use.
    s.grants = [grant({ status: "connected" }, { tools })];
    expect((await ask()).note).toBe(WORDS.registeredName("List charges"));
    // KIFF folds case and spaces: so does the check.
    s.drafts.drf_1.cards = [others[0], others[1], reads(" LIST_Charges "), others[2]];
    expect((await ask()).note).toBe(WORDS.registeredName("List charges"));
    // A renamed tool of the same taf's other connection is checked too.
    s.grants = [grant({ id: "g_2", status: "connected", vendor: "Mail" }, { server: "mcp.mail.example", tools: [{ tool: "send", name: "send_ab12", title: "Send" }] }),
      grant({ status: "connected" }, { tools: tools.map((t) => (t.tool === "list_charges" ? { ...t, name: "list_charges" } : t)) })];
    s.drafts.drf_1.cards = [...others, reads("list_charges"), { id: "mail", subject: "refunds-x", grants: [{ action: "send" }], aggregates: [] }];
    expect((await ask()).note).toBe(WORDS.registeredName("Send"));
    // Over the registered name: signed. (The earlier connection's "list_charges" would need its own Card: uncoveredElsewhere.)
    s.grants = [grant({ status: "connected" }, { tools })];
    // The refund's Cards as its rules give them (cardsFromRules), as Coach drafts them.
    s.drafts.drf_1.cards = ruled(s.grants, [others[0], others[1], reads("list_charges_noyy"), others[2]]);
    expect(await ask()).toMatchObject({ outcome: "sign" });
    // Two of the taf's apps with the same vendor name, each under its own name, on one Card: both covered, signed.
    s.grants = [grant({ id: "g_2", status: "connected", vendor: "Mail" }, { server: "mcp.mail.example", tools: [{ tool: "list_charges", name: "list_charges", read_only: true }] }),
      grant({ status: "connected" }, { tools })];
    s.drafts.drf_1.cards = ruled(s.grants, [others[0], others[1], { ...reads("list_charges_noyy"), grants: [{ action: "list_charges_noyy" }, { action: "list_charges" }] }, others[2]]);
    expect(await ask()).toMatchObject({ outcome: "sign" });
    // Its registered name on a Card in force already: the vendor name beside it is the other app's, signed.
    s.mandates = [{ id: "c0", subject: "refunds-x", active: true, grants: [{ action: "list_charges_noyy" }] }];
    s.drafts.drf_1.cards = ruled(s.grants, [others[0], others[1], reads("list_charges"), others[2]]);
    expect(await ask()).toMatchObject({ outcome: "sign" });
  });

  // A payments lookup (planque: read-only; KIFF: money, its answer carries a receipt link) runs on its own within the job
  // (the owner's rulings, 16 Dec: "one fingerprint for the job, Cards as protections, no counts shown").
  // On the Refunds desk, 14 Dec, version 1's Card opened nothing for them and KIFF refused the first lookup as closed;
  // version 2 left them under the refund's totals, and KIFF refused it again. They sit on a Card of their own: each grant
  // opens money and nothing else, its only total is KIFF's own count (never shown to the owner), and past it a lookup is
  // refused, never asked: KIFF can't approve a call past a count above 0, so an ask would wait for nothing.
  it("signs a money lookup only on a Card of the lookups alone that opens money and holds for the owner within KIFF's count", async () => {
    const s = services();
    const tools = [{ tool: "create_refund", name: "create_refund", title: "Refund a payment" },
      { tool: "list_payments", name: "list_payments", title: "Look up payments", read_only: true },
      { tool: "get_charge", name: "get_charge", title: "Look up a charge", read_only: true },
      { tool: "list_customers", name: "list_customers", title: "Look up customers", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    const day = (limit: number, more: Record<string, unknown> = {}) => ({ quantity: "count", limit, window: "calendar_day", ...more });
    const guard = day(10000, { origin: "guard" });
    const reads = { id: "c1", subject: "refunds-x", grants: [{ action: "list_customers", tool_class: "read" }], on_exceed: "refuse", aggregates: [day(10000, { origin: "guard" })] };
    const refundGrant = { action: "create_refund", tool_class: "money", opens: [{ class: "money" }] };
    const refund = { id: "c2", subject: "refunds-x", grants: [refundGrant], on_exceed: "owner", aggregates: [day(0)] };
    const lookup = (action: string, g: Record<string, unknown> = {}) => ({ action, tool_class: "money", opens: [{ class: "money" }], ...g });
    const lookups = (card: Record<string, unknown> = {}, grants = [lookup("list_payments"), lookup("get_charge")]) =>
      ({ id: "c3", subject: "refunds-x", grants, on_exceed: "owner", aggregates: [guard], ...card });
    const ask = async () => (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    const draw = (cards: unknown[]) => { s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards }; };
    const refused = async (tool: string, kind: keyof typeof MONEY_LOOKUP_OFF) => {
      const r = await ask();
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.moneyLookups(tools.find((t) => t.name === tool)?.title ?? tool) });
      expect(r.answer).toContain(MONEY_LOOKUP_OFF[kind](tool));
      expect(r.answer).toContain(REFUSAL_CLOSED);
      // A change the owner didn't ask for (S7's re-draft, 17 Dec: "everything else unchanged" over three changed Cards):
      // Coach says it in its own sentence before they approve.
      expect(r.answer).toContain(UNASKED_SAID);
      // The lookups still wait for the owner each time (KIFF asks before every money-class call): Coach says so, since
      // the Card's lines don't yet.
      expect(r.answer).toContain(LOOKUPS_STILL_ASK);
    };
    // As it should be: signed, its only total KIFF's own count.
    draw([reads, refund, lookups()]);
    expect(await ask()).toMatchObject({ outcome: "sign" });
    // 1. Keyed by name: a lookup never sits on the refund's Card (its totals would refuse every lookup), nor beside a read.
    draw([reads, { ...refund, grants: [refundGrant, lookup("list_payments"), lookup("get_charge")] }]);
    await refused("list_payments", "shared");
    draw([reads, refund, lookups({}, [lookup("list_payments"), lookup("get_charge"), { action: "list_customers", tool_class: "read" }])]);
    await refused("list_payments", "shared");
    // Version 1: nothing opened. An opening of another class, one narrowed to a value, or a per-call cap isn't it either.
    for (const g of [{ opens: undefined }, { opens: [{ class: "irreversible" }] }, { opens: [{ class: "money" }, { class: "delete" }] },
      { opens: [{ class: "money", argument: "livemode", value: false }] }, { opens: [{ class: "money", value: false }] },
      { per_action_max: [{ quantity: "sum(amount)", max: 20400 }] }]) {
      draw([reads, refund, lookups({}, [lookup("list_payments"), lookup("get_charge", g)])]);
      await refused("get_charge", "opens");
    }
    // 2. On its own, with no total of the owner's: none (KIFF adds its count on accept, 2.4 (b)), or KIFF's own exactly as
    // KIFF marks it. Each call asking (a count of 0), a count the owner would see, an amount, a count per item, or a guard
    // mark on any other figure: refused.
    for (const aggregates of [[], [guard]]) {
      draw([reads, refund, lookups({ aggregates })]);
      expect(await ask(), JSON.stringify(aggregates)).toMatchObject({ outcome: "sign" });
    }
    for (const aggregates of [[day(0)], [guard, day(0)], [day(20)], [guard, day(20)], [guard, { quantity: "sum(amount)", limit: 40800, window: "calendar_day" }],
      [day(10000, { origin: "guard", per: "charge" })], [day(5000, { origin: "guard" })], [day(10000)], [guard, guard], [{ quantity: "sum(amount)", limit: 0, window: "calendar_day" }]]) {
      draw([reads, refund, lookups({ aggregates })]);
      await refused("list_payments", "count");
    }
    // Set to refuse, KIFF refuses the ask it makes before every money-class call (Setup alone, 16 Dec): it holds for the owner.
    draw([reads, refund, lookups({ on_exceed: "refuse" })]);
    await refused("list_payments", "on_exceed");
    // A tool that moves money isn't a lookup, and a read KIFF classes read keeps its reads Card.
    draw([reads, refund, lookups(), { ...refund, id: "c4", grants: [{ action: "create_refund", tool_class: "money", opens: [{ class: "money" }] }] }]);
    expect(await ask()).toMatchObject({ outcome: "sign" });
  });

  // KIFF asks the owner before some calls (its draft says gate "asks") and holds that ask only on a Card that comes home; on
  // Cards set to refuse alone, every call is refused. The lead-triage taf, 16 Dec: its board read, unreviewed and so
  // irreversible to KIFF, sat on the reads Card set to refuse, and its first read was refused.
  it("refuses a draft whose Cards would refuse KIFF's ask for a call, so Coach puts it on a Card that holds it for the owner", async () => {
    const s = services();
    const tools = [{ tool: "list_boards", name: "list_boards", title: "List boards", read_only: true }, { tool: "get_card", name: "get_card", title: "Read a card", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    const guard = { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" };
    const boards = { action: "list_boards", tool_class: "irreversible", gate: "asks" };
    const reads = (grants: unknown[], on_exceed = "refuse") => ({ id: "c1", subject: "refunds-x", grants, on_exceed, aggregates: [guard] });
    const ask = async () => (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    const draw = (cards: unknown[]) => { s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards }; };
    draw([reads([boards, { action: "get_card", tool_class: "read" }])]);
    const r = await ask();
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.askRefused("List boards") });
    expect(r.answer).toContain(ASK_REFUSED("list_boards"));
    // Coach hears which Cards KIFF read covering the call, by id and on_exceed, so a redraft fixes the Card KIFF holds
    // (bench 13, 20 Dec: the refusal came back after a redraft, and the trace couldn't say which Card refused).
    expect(r.answer).toContain(`As KIFF read this draft, the Cards covering it are "c1" (on_exceed refuse).`);
    // Moving the call onto a Card that holds it for the owner is a change they didn't ask for: Coach says it (tafs#3653 review).
    expect(r.answer).toContain(UNASKED_SAID);
    // Held for the owner, on its own Card or with the reads, it's signed.
    draw([reads([{ action: "get_card", tool_class: "read" }]), { ...reads([boards], "owner"), id: "c2" }]);
    expect(await ask()).toMatchObject({ outcome: "sign" });
  });

  // 3.4's read-back, 20 Dec: changing how a pay pays, Coach drafted the pay's Card set to refuse while its purchase asks each
  // time, so KIFF's ask on every purchase was refused. ASK_REFUSED's advice (add the tool to a Card that holds it) can't be
  // followed for a pay: KIFF allows one Card that buys. Coach hears the pay's own way: hold it on this same Card.
  it("refuses a pay's Card set to refuse while its purchase asks, naming the one Card's on_exceed \"owner\", never a second Card", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" }, { tools: [{ tool: "browse_pay", name: "browse_pay", title: "Pay a checkout" }] })];
    const guard = { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" };
    const purchase = { mode: "ask_each_time", ways: ["card_on_page"], per_purchase: 3000, per_day: 3000, currency: "EUR", categories: ["stationery_stores_office_and_school_supply_stores"] };
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [{ id: "c1", subject: "refunds-x", on_exceed: "refuse",
      grants: [{ action: "browse_pay", opens: [{ class: "money" }], gate: "asks", purchase }], aggregates: [guard] }] };
    const r = (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    expect(r).toMatchObject({ outcome: "answered" });
    expect(r.answer).toContain(ASK_REFUSED_PAY("browse_pay"));
    expect(r.answer).not.toContain(ASK_REFUSED("browse_pay"));
  });

  // Whether a job that lists its items also needs a read of one is Coach's to judge and the person's to agree, never a refusal.
  it("signs a taf that lists its items with no read of one, whatever planque says of the list", async () => {
    const s = services();
    const guard = { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" };
    const list = { tool: "list_charges", name: "list_charges", title: "List charges", read_only: true };
    s.grants = [{ ...grant({ status: "connected" }, { tools: [list] }), tool_kinds: { list_charges: "list" } } as ApprovalGrant];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [{ id: "c1", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "list_charges" }], aggregates: [guard] }] };
    const r = (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    expect(r).toMatchObject({ outcome: "sign" });
  });

  // Bench 04 and 02, 20 Dec: a ticket read opened irreversible and a charge list opened money, though KIFF serves both as class
  // read. KIFF adds an opening only for the tool's class (draft_openings.go): any other is a term the owner never agreed.
  it("refuses an opening KIFF's class never calls for on a read, and keeps a money lookup's", async () => {
    const s = services();
    const tools = [{ tool: "fetch_ticket", name: "fetch_ticket", title: "Fetch a ticket", read_only: true }, { tool: "read_charge", name: "read_charge", title: "Read a charge", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    s.connections = [{ name: "fetch_ticket", class: "read" }, { name: "read_charge", class: "money" }];
    const guard = { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" };
    const ask = async () => (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    const draw = (opens: unknown[], lookupOpens: unknown[] = [{ class: "money" }]) => {
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [
        { id: "c1", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "fetch_ticket", gate: "asks", ...(opens.length ? { opens } : {}) }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] },
        { id: "c2", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "read_charge", gate: "asks", opens: lookupOpens }], aggregates: [guard] }] };
    };
    for (const cls of ["irreversible", "delete", "money"]) {
      draw([{ class: cls }]);
      const r = await ask();
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.opensUnneeded("Fetch a ticket") });
      expect(r.answer).toContain(OPENS_UNNEEDED("fetch_ticket", cls));
    }
    // No opening on the read: not this refusal. The money lookup's own money opening (KIFF's class money) is never refused here.
    draw([]);
    expect(String((await ask()).answer ?? "")).not.toContain("so its calls are never");
  });

  // A tool KIFF hasn't reviewed is said nowhere at the tools' approval. KIFF still holds its calls: a draft whose Card for it comes home is signed, and ask_refused never
  // fires (the redraft loop that made the Card signed differ from the one agreed).
  it("a tool KIFF hasn't reviewed, on a Card that comes home: signed with no ask_refused", async () => {
    const s = services();
    const tools = [{ tool: "list_boards", name: "list_boards", title: "List boards", read_only: true }, { tool: "get_card", name: "get_card", title: "Read a card", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    const guard = { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" };
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [
      { id: "reads", subject: "refunds-x", grants: [{ action: "get_card", tool_class: "read" }], on_exceed: "refuse", aggregates: [guard] },
      { id: "boards", subject: "refunds-x", grants: [{ action: "list_boards", tool_class: "irreversible", gate: "asks" }], on_exceed: "owner", aggregates: [guard] }] };
    const r = (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    expect(r).toMatchObject({ outcome: "sign" });
  });

  // The owner's rulings (16 Dec): no counts shown that nobody asked them for. The reads' Card carries KIFF's own count as
  // KIFF marks it (origin "guard"), which KIFF never draws. The same count unmarked is KIFF's to refuse, at the draft itself
  // (kiff/cloud unmarkedCeilingRefusal, with KIFF_GUARD_ON_ACCEPT on), so it never reaches Approve and tafs keeps no copy.
  it("signs the reads' Card with KIFF's own count marked as KIFF's, and leaves an unmarked one to KIFF", async () => {
    const s = services();
    const tools = [{ tool: "list_customers", name: "list_customers", title: "Look up customers", read_only: true },
      { tool: "list_orders", name: "list_orders", title: "List orders", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    const day = (limit: number, more: Record<string, unknown> = {}) => ({ quantity: "count", limit, window: "calendar_day", ...more });
    const reads = (aggregates: unknown[]) => ({ id: "c1", subject: "refunds-x", grants: [{ action: "list_customers", tool_class: "read" }, { action: "list_orders", tool_class: "read" }], on_exceed: "refuse", aggregates });
    const ask = async () => (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    const draw = (cards: unknown[]) => { s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards }; };
    draw([reads([day(10000, { origin: "guard" })])]);
    expect(await ask()).toMatchObject({ outcome: "sign" });
    // Unmarked, tafs cloud says nothing of its own about it: KIFF refuses that draft before it is ever read here.
    draw([reads([day(10000)])]);
    expect((await ask()).answer ?? "").not.toContain("with no mark");
  });

  // The Card as lines by category: KIFF draws the lines the owner reads from the Cards themselves (kiff/cloud#802), and a
  // draft's read serves them as `category_lines`, never Coach's own `lines`. A draft is signed on its
  // Cards' checks alone: Run 7 of the Setup Eval (18 Dec) had every draft refused for "no lines" once KIFF stopped keeping them.
  it("signs a draft as KIFF serves it, with KIFF's own lines and none of Coach's", async () => {
    const s = services();
    const tools = [{ tool: "list_customers", name: "list_customers", title: "Look up customers", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    const reads = { id: "c1", subject: "refunds-x", grants: [{ action: "list_customers", tool_class: "read" }], on_exceed: "refuse",
      aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] };
    const kiffs = [{ group: "goes_ahead", category: "read", words: "Reads your customers" }, { group: "cant", category: "limit", words: "KIFF stops it if it runs away" }];
    const ask = async () => (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [{ ...reads, lines: ["Look up customers", "KIFF stops it if it runs away"] }], category_lines: kiffs, terms: { c1: ["KIFF stops it if it runs away"] } };
    expect(await ask()).toMatchObject({ outcome: "sign" });
  });

  // The one tap signs KIFF's own lines, so a Card KIFF drew none for is never put to a signature: a term KIFF has no words
  // for leaves the whole Card without them (kiff/cloud card_lines.go withLines).
  it("puts no Card to a signature with no line to read, and says why before the tap", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" }, { tools: [{ tool: "list_customers", name: "list_customers", title: "Look up customers", read_only: true }] })];
    const reads = (lines: unknown) => ({ id: "c1", subject: "refunds-x", grants: [{ action: "list_customers", tool_class: "read" }], on_exceed: "refuse", aggregates: [], lines });
    for (const lines of [undefined, null, [], ["", " "], "Reads", [7]]) {
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [reads(lines)] };
      const r = (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
      expect(r, JSON.stringify(lines)).toMatchObject({ outcome: "answered", note: WORDS.cardUnworded });
      expect(String(r.answer)).toContain('KIFF drew no lines for some of the Card "c1"');
      expect(r.signs).toBeUndefined();
    }
  });

  // The person signs KIFF's lines, and KIFF says which of them are each Card's terms. So every one is among the lines drawn, held
  // as data, KIFF's string to KIFF's string: what isn't there is signed unread, and nothing here says which lines are terms.
  it("puts a Card to a signature only where each term KIFF marks is a line the person reads", async () => {
    const real = JSON.parse(readFileSync(new URL("./fixtures/kiff-card-lines.json", import.meta.url), "utf8")) as Array<{ name: string; card: { id: string }; terms: string[] }>;
    const drawn = (...words: string[]) => [{ category: "money", words: "Take payments: goes ahead" }, ...words.map((w) => ({ category: "limit", words: w })), { category: "closed", words: "Everything else: can't" }];
    for (const { name, card, terms } of real) {
      const once = [...new Set(terms)], its = { [card.id]: terms };
      expect(unwordedCard([card], drawn(...once), its), name).toBeUndefined();
      for (const gone of once) {
        const left = once.filter((w) => w !== gone);
        expect(unwordedCard([card], drawn(...left), its), `${name}, without: ${gone}`).toBe(card.id);
        // Nothing stands in for it: not another term drawn twice, another Card's line, nor the same words said of something else.
        expect(unwordedCard([card], [...drawn(...left, left[0] ?? "", "Reads up to 20 a day"), { category: "connection", words: gone }], its), `${name}, without: ${gone}`).toBe(card.id);
      }
      // One line for two Cards that say the same, true of each. A Card KIFF gives no terms for is refused, whatever the others have.
      const two = [card, { ...card, id: "c9" }];
      expect(unwordedCard(two, drawn(...once), { ...its, c9: terms }), name).toBeUndefined();
      expect(unwordedCard(two, drawn(...once), its), name).toBe("c9");
      for (const none of [undefined, {}]) expect(unwordedCard([card], drawn(...once), none), name).toBe(card.id);
    }
    // An empty list says a Card has no term; a name every object has is no entry.
    expect(unwordedCard([{ id: "c1" }], drawn(), { c1: [] })).toBeUndefined();
    expect(unwordedCard([{ id: "constructor" }], drawn(), {})).toBe("constructor");
    // And on the card itself, with terms that aren't KIFF's shape too: Coach hears it, and nothing is signed.
    const s = services();
    s.grants = [grant({ status: "connected" }, { tools: [{ tool: "list_customers", name: "list_customers", title: "Look up customers", read_only: true }] })];
    const line = "20 calls a day, then calls are refused", kiffs = [{ group: "goes_ahead", category: "read", words: "Reads your customers" }, { group: "goes_ahead", category: "limit", words: line }];
    const draw = (terms: unknown, category_lines: unknown = kiffs) => { s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [{ id: "c1", subject: "refunds-x", grants: [{ action: "list_customers", tool_class: "read" }], on_exceed: "refuse", aggregates: [], lines: ["Look up customers", line] }], category_lines, terms }; };
    const ask = async () => (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    for (const [terms, lines] of [[{}], [[]], ["c1"], [{ c1: line }], [{ c1: [line, 7] }], [{ c1: [line], c2: null }], [{ c1: [line, " "] }], [{ c1: [line, "Only 5 a week"] }], [{ c1: [line] }, []], [{ c1: [line] }, kiffs.slice(0, 1)]] as unknown[][]) {
      draw(terms, lines);
      expect(await ask(), JSON.stringify([terms, lines])).toMatchObject({ outcome: "answered", note: WORDS.cardUnworded });
      expect(s.checks).toEqual([]);
    }
    draw({ c1: [line] });
    expect(await ask()).toMatchObject({ outcome: "sign" });
  });

  it("finds every term of what KIFF serves: a total over two tools, Coach's suggestion of one, a purchase inside a total", () => {
    expect(SERVED).toHaveLength(3);
    for (const { name, cards, category_lines, terms } of SERVED) {
      const lines = category_lines.map(({ category, words }) => ({ category, words }));
      expect(unwordedCard(cards, lines, terms), name).toBeUndefined();
      for (const l of lines.filter((x) => x.category === "limit")) expect(unwordedCard(cards, lines.filter((x) => x !== l), terms), `${name}, without: ${l.words}`).toBe(cards[0]!.id);
      if (name.startsWith("410")) {
        const total = terms[cards[0]!.id]![0]!;
        expect(total).toContain("Make deposit, Send invoice: €410");
        expect(cards[0]!.lines).not.toContain(total);
      }
    }
  });

  // KIFF decides a kind against its tool's class (kiff/cloud card_kind_floor.go): every draft path refuses a drafted kind
  // below the class, and only the person lowers one, on their phone (draft_kinds.go, kind_from "person"). tafs cloud doesn't
  // rank kinds a second time: a draft KIFF serves is signed whatever kind and class it shows.
  it("signs a draft as KIFF serves its kinds, a kind the person lowered included: KIFF decides a kind, never tafs", async () => {
    const s = services();
    const tools = [{ tool: "browse_open", name: "browse_open_4vxj", title: "Open a page" }, { tool: "browse_read", name: "browse_read_4vxj", title: "Read a page" },
      { tool: "browse_act", name: "browse_act_4vxj", title: "Fill in and click on a page" }];
    s.grants = [grant({ status: "connected" }, { tools })];
    const day = (limit: number) => [{ quantity: "count", limit, window: "calendar_day" }];
    const reads = { id: "c1", subject: "refunds-x", grants: [{ action: "browse_open_4vxj" }, { action: "browse_read_4vxj" }], on_exceed: "refuse", aggregates: day(10000) };
    const act = (g: Record<string, unknown>) => ({ id: "c2", subject: "refunds-x",
      grants: [{ action: "browse_act_4vxj", opens: [{ class: "irreversible" }], ...g }], on_exceed: "owner", aggregates: day(0) });
    const ask = async () => (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    for (const g of [{ kind: "write", tool_class: "irreversible", kind_floor: "write", kind_from: "person" }, { kind: "irreversible", tool_class: "irreversible" }, { kind: "write" }]) {
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [reads, act(g)] };
      expect(await ask(), JSON.stringify(g)).toMatchObject({ outcome: "sign" });
    }
  });

  // A door's own send: its Cards are only send_connect's (doors/send.ts doorCardsDraft), so what the owner read on the
  // taf's doors holds. A Coach draft that also covers a door tool, a looser door_send or a door_answer with no scope, is
  // never signed, even when a door Card is in force already (the stray check lets an action in force through).
  it("never signs a draft whose Cards cover a door tool: those Cards are only the ones given on the taf's doors", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" }, { tools: [{ tool: "create_refund", name: "refund_charge", title: "Refund a charge" }] })];
    const covered = { id: "c1", subject: "refunds-x", grants: [{ action: "refund_charge" }], on_exceed: "owner", aggregates: ASKS_EACH };
    const ask = async () => (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [covered] };
    expect(await ask()).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    for (const action of ["door_send_de5c0000000000000000", " Door_Answer_de5c0000000000000000 "]) {
      s.drafts.drf_1.cards = [covered, { id: "c2", subject: "refunds-x", grants: [{ action }], on_exceed: "refuse", aggregates: [{ quantity: "count", limit: 50, window: "calendar_day" }] }];
      const r = await ask();
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.stray(action.trim()) });
      // Coach hears why, then that the approval is closed and to draw a new one (a redraft code).
      expect(r.answer.startsWith(`failed: a Card in the draft covers "${action.trim()}", a door's own send. Its Cards are only the ones the owner gives on the taf's doors in tafs, never a draft's, so it isn't signed. Draft it again without "${action.trim()}".`)).toBe(true);
      expect(r.answer).toContain(REFUSAL_CLOSED);
    }
    // A tool whose name only starts the same way is a vendor's, not a door's.
    s.drafts.drf_1.cards = [{ ...covered, grants: [{ action: "refund_charge" }, { action: "door_sender_report" }] }];
    expect((await ask()).answer ?? "").not.toMatch(/a door's own send/);
  });

  // A taf's own list needs no Card (KIFF runs it with none), so a Card naming an item tool covers something no connection
  // of the taf gives. Coach hears that the list needs none, and drafts again without it, before the person sees a card.
  it("refuses a Card naming an item tool, and tells Coach the taf's own list needs none", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" }, { tools: [{ tool: "create_refund", name: "refund_charge", title: "Refund a charge" }] })];
    const covered = { id: "c1", subject: "refunds-x", grants: [{ action: "refund_charge" }], on_exceed: "owner", aggregates: ASKS_EACH };
    const list = (action: string) => ({ id: "items-write", subject: "refunds-x", domain: "gateway", on_exceed: "refuse", grants: [{ action }], aggregates: [{ quantity: "count", limit: 500, window: "calendar_day" }] });
    const w = () => world(s, { draft: "drf_1" });
    const ask = async () => (await (await w()).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    for (const action of ITEM_ACTIONS) {
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [covered, list(action)] };
      const r = await ask();
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.stray(action) });
      expect(String(r.answer)).toContain("A taf keeps its own list with no Card and nothing to approve: draft it again without the item tools.");
      expect((await (await w()).call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "answered", code: "stray", redraft: true });
    }
    // A stray that isn't an item tool is told as before, with no word about a list.
    s.drafts.drf_1!.cards = [covered, list("send_mail")];
    expect(String((await ask()).answer)).toContain("Draft it again over the taf's connected tools only.");
    expect(String((await ask()).answer)).not.toContain("own list");
    // Without it, the same draft goes on to signing.
    s.drafts.drf_1!.cards = [covered];
    expect(await ask()).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    // A taf that already holds an item Card keeps it: a draft naming the same tool changes nothing that isn't in force.
    s.drafts.drf_1!.cards = [covered, list("tafs_create_item")];
    s.mandates = [{ id: "items-write", subject: "refunds-x", active: true, grants: [{ action: "tafs_create_item" }] }];
    expect(await ask()).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
  });

  // On #1067: every coverage check ran under `if (draft.cards)`, so a draft read without its Cards skipped them
  // all, and only an on-demand grant insisted on them. KIFF shows a draft with no Card as `cards: null`. Fail closed.
  it("a draft read without its Cards is never signed, whatever the grant: read again, every check runs or nothing is signed", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" }, { tools: [{ tool: "create_refund", name: "refund_charge", title: "Refund a charge" }] })];
    const covered = [{ id: "c1", subject: "refunds-x", grants: [{ action: "refund_charge" }], on_exceed: "owner", aggregates: ASKS_EACH }];
    const ask = async () => (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    // A read that didn't bring the Cards: read again, nothing to sign, Coach told nothing.
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x" };
    expect(await ask()).toEqual({ outcome: "read_again", note: WORDS.cardsUnread });
    // A draft with no Card (KIFF's null, or an empty list): answered, so Coach drafts one, never the same draft read
    // again (#1067). The app's answer carries no reason code.
    for (const cards of [null, []]) {
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: cards as unknown[] };
      const r = await ask();
      expect(r).toEqual({ outcome: "answered", answer: expect.stringMatching(/^failed: the Card draft drf_1 has no Card, so nothing in it covers the taf's tools/), note: WORDS.noCard, session: expect.anything(), run: expect.anything(), status: expect.anything() });
    }
    // With its Cards, the checks run: one covering the tool is asked; one leaving it out is refused, as before.
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: covered };
    expect(await ask()).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    s.drafts.drf_1.cards = [{ ...covered[0], grants: [] }];
    expect(await ask()).toMatchObject({ outcome: "answered", note: WORDS.uncovered("Refund a charge") });
  });

  it("a managed app's writes are the owner's choice on the Card: a planque unproved mark no longer holds them", async () => {
    const s = services();
    const tools = [{ tool: "send", name: "send_x", title: "Send an email" }, { tool: "list", name: "list_x", title: "List emails", read_only: true }];
    // An older planque's mark is read as nothing: a Card that lets a write run up to 20 a day is signed.
    s.grants = [grant({ status: "connected", unproved: true } as never, { tools })];
    const card = (over: Record<string, unknown>) => ({ id: "c1", subject: "refunds-x", grants: [{ action: "send_x" }, { action: "list_x" }], on_exceed: "owner", aggregates: [{ quantity: "count", limit: 20, window: "calendar_day" }], ...over });
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [card({})] };
    expect((await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    // Set up on demand, the same: the owner's choice on the Card (row 4 B, 12 Dec).
    s.grants = [grant({ status: "connected", unproved: true, on_demand: true } as never, { tools })];
    expect((await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
  });

  // The owner's row 4 B (12 Dec 12:03): an app set up on demand is treated like every other app. Coach drafts its writes
  // to ask each time, and the owner may open one to run on its own, up to a count: the floors that stay are KIFF's
  // (money asks each call; delete needs its opening; a tool that hands out access always asks), never this check.
  it("signs an on-demand app's Card as the owner set it: a write that runs up to a count, or one that asks each time", async () => {
    const s = services();
    const tools = [{ tool: "send", name: "send_x", title: "Send an email" }, { tool: "list", name: "list_x", title: "List emails", read_only: true }];
    s.grants = [grant({ status: "connected", on_demand: true }, { tools })];
    const card = (over: Record<string, unknown>) => ({ id: "c1", subject: "refunds-x", grants: [{ action: "send_x" }, { action: "list_x" }], on_exceed: "owner", aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }], ...over });
    const ask = async () => (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    for (const cards of [
      [card({ aggregates: [{ quantity: "count", limit: 20, window: "calendar_day" }] })], // opened: up to 20 a day
      [card({})], // the first draft's default: asks each time
      [card({}), { id: "c2", subject: "refunds-x", grants: [{ action: "list_x" }], on_exceed: "refuse", aggregates: [{ quantity: "count", limit: 1000, window: "calendar_day" }] }],
    ]) {
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards };
      expect(await ask()).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    }
    // The other checks still read its Cards: one read without them is read again, never signed on trust.
    delete s.drafts.drf_1.cards;
    expect(await ask()).toEqual({ outcome: "read_again", note: WORDS.cardsUnread });
  });

  it("a draft KIFF dropped, or has no more, is told as failed", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" })];
    s.drafts.drf_1 = { status: "draft", version: "v3", expires_at: "2026-10-16T11:00:00Z", cards: ONE_CARD };
    const w = await world(s, { draft: "drf_1" });
    const expired = await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    expect(expired.body).toMatchObject({ outcome: "answered", answer: "failed: the Card draft is expired" });
    const w2 = await world(s, { draft: "drf_9" });
    const gone = await w2.call("POST", ASK, { grant: "g_1", draft: "drf_9", shown_draft: "v3" });
    expect(gone.body).toMatchObject({ outcome: "answered", answer: "failed: KIFF has no Card draft drf_9 on this account" });
  });

  it("refuses an ask that names no grant, or a card that isn't an approval of theirs", async () => {
    const s = services();
    const w = await world(s);
    expect((await w.call("POST", ASK, {})).status).toBe(400);
    expect((await w.call("POST", `/v1/tafs/${COACH}/components/nope/approval`, { grant: "g_1" })).status).toBe(404);
  });
});

// A half-made connection of the same taf from an earlier conversation (asked before this one began, still pending or
// approved and never signed in to) is resumed only with this conversation's Card draft for its taf, inside its seven days,
// its tools all on that Card, and a fresh tap; anything else, Coach asks for the app again for this taf.
describe("a half-made connection from an earlier conversation: resumed only for its taf, in its time, under this conversation's Card", () => {
  // The Coach run (this conversation) began at NOW; a day earlier is an earlier conversation's.
  const EARLIER = "2026-10-15T12:00:00Z";
  const TOOLS = [{ tool: "refund", name: "refund" }];
  const CARD = (...actions: string[]) => [{ id: "c1", subject: "refunds-x", grants: actions.map((action) => ({ action })), on_exceed: "owner", aggregates: ASKS_EACH }];
  const resumed = (over: Record<string, unknown> = {}, request: Record<string, unknown> = {}) =>
    grant({ status: "pending", ...over }, { created_at: EARLIER, tools: TOOLS, ...request });
  const ask = (g: ReturnType<typeof grant>, draft?: string) =>
    ({ grant: "g_1", shown_digest: g.digest, ...(draft ? { draft, shown_draft: "v3" } : {}) });
  /** A refusal of the resumed rule: the earlier-connection note, Coach asked to request the app again, nothing to sign. */
  const refusedAsResumed = (body: Record<string, unknown>, why: string) => {
    expect(body).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_earlier_connection("Stripe") });
    expect(String(body.answer)).toContain(why);
    expect(String(body.answer)).toContain("request Stripe again for this taf as a new connection");
    expect(body).not.toHaveProperty("ask");
  };

  it("the same taf's connection, with this conversation's Card over all its tools: signed on a fresh tap", async () => {
    for (const status of ["pending", "approved"]) {
      const s = services();
      const g = resumed({ status });
      s.grants = [g];
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: CARD("refund") };
      const r = await (await world(s, { draft: "drf_1" })).call("POST", ASK, ask(g, "drf_1"));
      expect(r.body, status).toMatchObject({ outcome: "sign" });
      expect((r.body.ask as { message: string }).message).toContain("|g_1|");
    }
  });

  // 28 Nov, the owner's phone: a pending GitHub grant asked in an earlier chat for another taf ("GitHub morning balance",
  // read-only) was shown in this chat with Approve. The owner spent a fingerprint on it, and it came back "Approve · it
  // didn't go through". The chat's read now answers it before Approve exists, with tafs cloud's note, and Coach asks again.
  it("the chat's read answers it before Approve, so no fingerprint is spent, and never says it didn't go through", async () => {
    const CHAT = `/v1/tafs/${COACH}/conversation`;
    const s = services();
    const g = resumed();
    s.grants = [g];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "another-taf-a1b2c3d4", cards: CARD("refund") };
    const w = await world(s, { draft: "drf_1" });
    const a1 = (r: { body: Record<string, unknown> }) =>
      (r.body.components as Array<{ component: { id?: string; signs?: unknown }; answer?: { state: string; words: string; answer?: string } }>).find((c) => c.component.id === "a1");
    const read = await w.call("GET", CHAT, undefined);
    expect(a1(read)?.answer?.state).toBe("answered");
    expect(a1(read)?.component.signs).toBeUndefined();
    expect(a1(read)?.answer?.words).toBe(wordsIn("en").approval_earlier_connection("Stripe"));
    expect(a1(read)?.answer?.answer).toBe("asked again");
    expect(JSON.stringify(a1(read))).not.toContain("didn't go through");
    // Coach hears decide's own refusal, and asks for the app again for this taf.
    expect(String(w.told()?.answer)).toMatch(/^failed: this Stripe connection was started in an earlier conversation, /);
    expect(String(w.told()?.answer)).toContain("request Stripe again for this taf as a new connection");
    // Once, across reads: drawn answered again, and Coach is told nothing more.
    const told = w.told();
    const again = await w.call("GET", CHAT, undefined);
    expect(a1(again)?.answer?.words).toBe(wordsIn("en").approval_earlier_connection("Stripe"));
    expect(w.told()).toEqual(told);
    // An Approve sent anyway, from any app, gets nothing to sign: the card is answered and no longer waits.
    const tapped = await w.call("POST", ASK, ask(g, "drf_1"));
    expect(tapped.status).toBe(409);
    expect(tapped.body).not.toHaveProperty("ask");
    // With no note kept (past its time), the same words, never "it didn't go through".
    expect(approvalAnswerWords({ type: "approval", answer: String(told?.answer) }, "en")).toBe(wordsIn("en").approval_earlier_connection("Stripe"));
    expect(settledApprovalAnswer(String(told?.answer))).toBe("asked again");
  });

  it("the server stops as Coach is told, and the look ends otherwise by then: a read a minute later tells what was found, once", async () => {
    const CHAT = `/v1/tafs/${COACH}/conversation`;
    const s = services();
    s.grants = [resumed()];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "another-taf-a1b2c3d4", cards: CARD("refund") };
    const w = await world(s, { draft: "drf_1" });
    const answerCard = w.agents.api.answerCard;
    let asked = 0;
    w.agents.api.answerCard = () => { asked++; return new Promise(() => undefined); };
    void w.call("GET", CHAT, undefined);
    await vi.waitFor(() => expect(asked).toBe(1));
    w.agents.api.answerCard = async (...args: Parameters<typeof answerCard>) => { asked++; return answerCard(...args); };
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: CARD("refund") };
    w.at(new Date(NOW.getTime() + 60_000));
    const read = await w.call("GET", CHAT, undefined);
    expect((read.body.components as Array<{ component: { id?: string }; answer?: { answer?: string } }>).find((c) => c.component.id === "a1")?.answer?.answer).toBe("asked again");
    expect(asked).toBe(2);
    expect(String(w.told()?.answer)).toMatch(/^failed: this Stripe connection was started in an earlier conversation, /);
    expect(untold(w.coach)).toBe(0);
  });

  it("a card whose conversation start can't be read is drawn with nothing to sign, and nothing is told", async () => {
    const CHAT = `/v1/tafs/${COACH}/conversation`;
    const s = services();
    const g = resumed();
    s.grants = [g];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "another-taf-a1b2c3d4", cards: CARD("refund") };
    const w = await world(s, { draft: "drf_1" });
    const sess = (w.agents.sessions as Array<{ id: string; started?: string }>).find((x) => x.id === w.stored.session)!;
    delete sess.started;
    const read = await w.call("GET", CHAT, undefined);
    const a1 = (read.body.components as Array<{ component: { id?: string; signs?: { card?: boolean; takes?: string } }; answer?: unknown }>).find((c) => c.component.id === "a1");
    // Never offered with a fingerprint while it can't be told whether this conversation asked for it.
    expect(a1?.answer).toBeUndefined();
    expect(a1?.component.signs).toEqual({ card: false, takes: "none" });
    expect(w.told()).toBeUndefined();
  });

  it("this conversation's own connection, or its taf's under its Card, is drawn with Approve as before", async () => {
    const CHAT = `/v1/tafs/${COACH}/conversation`;
    const s = services();
    const g = resumed();
    s.grants = [g];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: CARD("refund") };
    const w = await world(s, { draft: "drf_1" });
    const read = await w.call("GET", CHAT, undefined);
    const a1 = (read.body.components as Array<{ component: { id?: string }; answer?: unknown }>).find((c) => c.component.id === "a1");
    expect(a1?.answer).toBeUndefined();
    expect(w.told()).toBeUndefined();
  });

  it("with no Card draft: refused, so it's never signed alone", async () => {
    const s = services();
    const g = resumed();
    s.grants = [g];
    refusedAsResumed((await (await world(s)).call("POST", ASK, ask(g))).body, "only with this conversation's Card draft");
  });

  it("with a Card draft for another taf: refused, naming neither that taf nor the grant", async () => {
    const s = services();
    const g = resumed();
    s.grants = [g];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "another-taf-a1b2c3d4", cards: CARD("refund") };
    const r = await (await world(s, { draft: "drf_1" })).call("POST", ASK, ask(g, "drf_1"));
    refusedAsResumed(r.body, "isn't for its taf");
    expect(String(r.body.answer)).not.toContain("another-taf");
    expect(String(r.body.answer)).not.toContain("g_1");
  });

  it("asked over seven days ago: refused, even with its taf's Card", async () => {
    const s = services();
    const g = resumed({}, { created_at: "2026-10-09T11:59:00Z" });
    s.grants = [g];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: CARD("refund") };
    refusedAsResumed((await (await world(s, { draft: "drf_1" })).call("POST", ASK, ask(g, "drf_1"))).body, "over seven days ago");
  });

  it("asking for a tool this conversation's Card doesn't cover: refused, whatever Cards were in force before", async () => {
    const s = services();
    const g = resumed({}, { tools: [...TOOLS, { tool: "payout", name: "payout", title: "Pay out" }] });
    s.grants = [g];
    s.mandates = [{ id: "m_old", subject: "refunds-x", active: true, grants: [{ action: "payout" }] }];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: CARD("refund") };
    const r = await (await world(s, { draft: "drf_1" })).call("POST", ASK, ask(g, "drf_1"));
    refusedAsResumed(r.body, "this conversation's Card doesn't cover");
    expect(String(r.body.answer)).toContain("Pay out");
  });

  it("a grant this conversation asked for, or one connected already, isn't resumed: the rule leaves it as it was", async () => {
    // Asked after this conversation began, past the clocks' margin: this conversation's own, no draft needed to connect.
    const s = services();
    const g = resumed({}, { created_at: "2026-10-16T12:00:30Z" });
    s.grants = [g];
    expect((await (await world(s)).call("POST", ASK, ask(g))).body).toMatchObject({ outcome: "sign", ask: { step: "connect" } });
    // Connected in an earlier conversation, with a new version's Card over one tool here and the other on a Card in
    // force: the Cards step, as before. Read as resumed, the payout this Card leaves to the earlier one would refuse it.
    const c = services();
    const connected = resumed({ status: "connected" }, { tools: [...TOOLS, { tool: "payout", name: "payout" }] });
    c.grants = [connected];
    c.mandates = [{ id: "m_old", subject: "refunds-x", active: true, grants: [{ action: "payout" }] }];
    c.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: CARD("refund") };
    expect((await (await world(c, { draft: "drf_1" })).call("POST", ASK, ask(connected, "drf_1"))).body).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
  });

  it("asked a few seconds after this conversation began is still read as earlier, unless this conversation's own request answered with it", async () => {
    const s = services();
    const g = resumed({}, { created_at: "2026-10-16T12:00:05Z" });
    s.grants = [g];
    refusedAsResumed((await (await world(s)).call("POST", ASK, ask(g))).body, "only with this conversation's Card draft");

    // Coach's own planque request in this conversation answered with g_1: it's this conversation's, not resumed.
    const w = await world(s);
    const list = w.agents.events.get(w.stored.session) ?? [];
    const at = { session: w.stored.session, run: w.stored.id, time: "2026-10-16T12:00:04Z" };
    list.push({ ...at, seq: list.length + 1, kind: "tool_call", body: { call_id: "c_req", tool: "planque", input: { action: "request", entry: "stripe@3" } } });
    list.push({ ...at, seq: list.length + 1, kind: "tool_result", body: { call_id: "c_req", text: JSON.stringify({ grant: "g_1", status: "pending" }) } });
    w.agents.events.set(w.stored.session, list);
    expect((await w.call("POST", ASK, ask(g))).body).toMatchObject({ outcome: "sign", ask: { step: "connect" } });
  });

  // 28 Nov: a new Improve chat added the draft write to the taf's connection from an earlier chat; its first card was
  // answered "started in an earlier chat, isn't resumed here", though the addition was this chat's own ask.
  it("a grant from an earlier chat that this conversation added tools to is this conversation's ask, not resumed", async () => {
    const s = services();
    const g = resumed({}, {});
    s.grants = [g];
    // Without the addition: refused as resumed, as before.
    refusedAsResumed((await (await world(s)).call("POST", ASK, ask(g))).body, "only with this conversation's Card draft");
    // Coach's own tools addition to g_1 in this conversation, answered: its own ask, decided as one.
    const w = await world(s);
    const list = w.agents.events.get(w.stored.session) ?? [];
    const at = { session: w.stored.session, run: w.stored.id, time: "2026-10-16T12:00:04Z" };
    list.push({ ...at, seq: list.length + 1, kind: "tool_call", body: { call_id: "c_tools", tool: "planque", input: { action: "tools", grant: g.id, tools: ["refund"] } } });
    list.push({ ...at, seq: list.length + 1, kind: "tool_result", body: { call_id: "c_tools", text: JSON.stringify({ grant: g.id, status: "pending" }) } });
    w.agents.events.set(w.stored.session, list);
    const r = (await w.call("POST", ASK, ask(g))).body;
    expect(String(r.answer ?? "")).not.toMatch(/started in an earlier conversation/);
    expect(r).toMatchObject({ outcome: "sign" });
  });

  it("a tools addition counts only when it's Coach's planque call on exactly that grant, answered without an error", () => {
    const call = (id: string, input: Record<string, unknown>, tool = "planque") => ({ kind: "tool_call", body: { call_id: id, tool, input } });
    const result = (id: string, is_error = false, text = `{"grant":"g_1","status":"pending"}`) => ({ kind: "tool_result", body: { call_id: id, text, is_error } });
    expect(toolsAddedInSession([call("c1", { action: "tools", grant: "g_1" }), result("c1")], "g_1")).toBe(true);
    // planque's answer must name the grant: the model's own input isn't proof.
    expect(toolsAddedInSession([call("c1", { action: "tools", grant: "g_1" }), result("c1", false, "{}")], "g_1")).toBe(false);
    expect(toolsAddedInSession([call("c1", { action: "tools", grant: "g_1" }), result("c1", false, `{"grant":"g_12"}`)], "g_1")).toBe(false);
    expect(toolsAddedInSession([call("c1", { action: "tools", grant: "g_1" }), result("c1", true)], "g_1")).toBe(false);
    expect(toolsAddedInSession([call("c1", { action: "tools", grant: "g_12" }), result("c1")], "g_1")).toBe(false);
    expect(toolsAddedInSession([call("c1", { action: "status", grant: "g_1" }), result("c1")], "g_1")).toBe(false);
    expect(toolsAddedInSession([call("c1", { action: "tools", grant: "g_1" }, "other"), result("c1")], "g_1")).toBe(false);
    expect(toolsAddedInSession([call("c1", { action: "tools", grant: "g_1" })], "g_1")).toBe(false);
    expect(toolsAddedInSession([call("c1", { action: "tools", grant: "g_1" }), result("c1")], "")).toBe(false);
  });

  it("a request's answer names the grant only when it's this conversation's own request that answered: never a read, never a failure", () => {
    const call = (id: string, action: string) => ({ kind: "tool_call", body: { call_id: id, tool: "planque", input: { action } } });
    const result = (id: string, text: string, is_error = false) => ({ kind: "tool_result", body: { call_id: id, text, is_error } });
    expect(askedInSession([call("c1", "request"), result("c1", `{"grant":"g_1"}`)], "g_1")).toBe(true);
    expect(askedInSession([call("c1", "status"), result("c1", `{"grant":"g_1"}`)], "g_1")).toBe(false);
    expect(askedInSession([call("c1", "request"), result("c1", `{"grant":"g_1"}`, true)], "g_1")).toBe(false);
    expect(askedInSession([call("c1", "request"), result("c1", `{"grant":"g_2"}`)], "g_1")).toBe(false);
    expect(askedInSession([call("c1", "request"), result("c1", `{"grant":"g_1"}`)], "")).toBe(false);
    // Another tool's "request" isn't Coach's connection request.
    expect(askedInSession([{ kind: "tool_call", body: { call_id: "c1", tool: "other", input: { action: "request" } } }, result("c1", `{"grant":"g_1"}`)], "g_1")).toBe(false);
    // The id as a whole token: g_12 isn't g_1.
    expect(askedInSession([call("c1", "request"), result("c1", `{"grant":"g_12"}`)], "g_1")).toBe(false);
  });

  it("a grant asked before this conversation began isn't its own, even when its own request answered with it (planque handing back a pending grant)", async () => {
    const s = services();
    const g = resumed();
    s.grants = [g];
    const w = await world(s);
    const list = w.agents.events.get(w.stored.session) ?? [];
    const at = { session: w.stored.session, run: w.stored.id, time: "2026-10-16T12:00:04Z" };
    list.push({ ...at, seq: list.length + 1, kind: "tool_call", body: { call_id: "c_req", tool: "planque", input: { action: "request", entry: "stripe@3" } } });
    list.push({ ...at, seq: list.length + 1, kind: "tool_result", body: { call_id: "c_req", text: JSON.stringify({ grant: "g_1", status: "pending" }) } });
    w.agents.events.set(w.stored.session, list);
    refusedAsResumed((await w.call("POST", ASK, ask(g))).body, "only with this conversation's Card draft");
  });

  describe("the rule as the chat's read checks a draft (checkDraft), and when the conversation can't be read", () => {
    const ctxOf = (s: Services, over: Partial<DecideContext>): DecideContext => ({
      tenant: "t_acme", taf: COACH, component: "a1", token: "ana", proof: PROOF, store: memoryCoach(() => NOW),
      planqueBase: "https://planque.test", kiffBase: "https://api.test", fetch: net(s), now: NOW, newID: () => "id_1", lang: "en",
      session: "sess1", sessionStarted: async () => NOW.toISOString(), ...over,
    });
    const DRAFT = { grant: "g_1", draft: "drf_1", shown_draft: "v3" };

    it("another taf's draft over an earlier grant: refused on the read too, before a card is drawn", async () => {
      const s = services();
      const g = resumed();
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "another-taf-a1b2c3d4", cards: CARD("refund") };
      expect(await checkDraft(DRAFT, ctxOf(s, {}), [g as unknown as ApprovalGrant])).toMatchObject({ outcome: "answered", code: "resumed_other_taf" });
    });

    it("its start unread, or none: read again, never taken as this conversation's", async () => {
      const s = services();
      const g = resumed();
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: CARD("refund") };
      for (const sessionStarted of [async () => { throw new Error("agents down"); }, async () => undefined]) {
        expect(await checkDraft(DRAFT, ctxOf(s, { sessionStarted }), [g as unknown as ApprovalGrant])).toMatchObject({ outcome: "read_again", code: "session_unread" });
      }
    });

    it("its requests unread, for a grant inside the clocks' margin: read again, never taken as its own", async () => {
      const s = services();
      const g = resumed({}, { created_at: "2026-10-16T12:00:05Z" });
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: CARD("refund") };
      const askedHere = async () => { throw new Error("agents down"); };
      expect(await checkDraft(DRAFT, ctxOf(s, { askedHere }), [g as unknown as ApprovalGrant])).toMatchObject({ outcome: "read_again", code: "session_unread" });
    });
  });
});

describe("the report: Coach hears approved only after KIFF says the phone signed it and the service holds it", () => {
  async function asked(s: Services, card: Record<string, unknown> = {}, ask: Record<string, unknown> = { grant: "g_1", shown_digest: sha256(grant().request) }) {
    const w = await world(s, card);
    const r = await w.call("POST", ASK, ask);
    expect(r.body.outcome).toBe("sign");
    const id = (r.body.ask as { id: string }).id;
    const report = (body: unknown, headers: Record<string, string> = { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" }) =>
      w.call("POST", `${ASK}/${id}`, body, headers);
    return { ...w, id, report };
  }

  // 23 Dec: a sentence on KIFF's asking was put after "approved" for an app that moves money. kiff/agents takes "approved" alone,
  // so the person's yes was refused, with the app connected and its Card signed, and no taf was made.
  it("connected, with a tool that moves money: Coach's service takes the yes, and the phone reads approved", async () => {
    const s = services();
    const w = await asked(s);
    s.grants = [grant({ status: "connected" })];
    const name = `refund${grantSuffix("g_1")}`;
    s.connections = [{ name, class: "money" }];
    const r = await w.report({ result: "connected" });
    expect(r.body).toMatchObject({ outcome: "answered", answer: "approved" });
    expect(r.status).toBe(200);
    expect(w.told()).toMatchObject({ answer: "approved" });
    for (const connections of [[{ name, class: "read" }], undefined]) {
      const s2 = services();
      const w2 = await asked(s2);
      s2.grants = [grant({ status: "connected" })];
      s2.connections = connections;
      await w2.report({ result: "connected" });
      expect(w2.told()).toMatchObject({ answer: "approved" });
    }
  });

  it("connected: the signed report is checked with KIFF as sent, planque says connected, and Coach hears approved", async () => {
    const s = services();
    const w = await asked(s);
    s.grants = [grant({ status: "connected" })];
    const r = await w.report({ result: "connected" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ outcome: "answered", answer: "approved" });
    expect(w.told()).toMatchObject({ answer: "approved" });
    // KIFF was asked about exactly this request: its path and the hash of the body as sent.
    expect(s.checks).toEqual([{ method: "POST", uri: `${ASK}/${w.id}`, body_sha256: createHash("sha256").update(JSON.stringify({ result: "connected" })).digest("hex"), signature: "t=2026-10-16T12:00:30Z,v1=sig" }]);
    // The ask is spent, and a second report of it (the sign-in's return, then the fingerprint) hears what settled it, signed
    // as the first was: never a 404, and Coach, told once, isn't told again.
    const again = await w.report({ result: "connected" });
    expect([again.status, again.body.outcome, again.body.answer]).toEqual([200, "answered", "approved"]);
    expect(s.checks).toHaveLength(2);
    expect(w.agents.calls.filter((c) => c.startsWith("answerCard")).length).toBe(1);
  });

  it("has KIFF go on with what the yes gave Coach before Coach hears it, and naming nothing to it", async () => {
    const s = services();
    s.coachSigned = ["taf_run", "tafs_state"];
    const w = await asked(s);
    s.grants = [grant({ status: "connected" })];
    let heard = -1;
    const answered = () => w.agents.calls.filter((c) => c.startsWith("answerCard")).length;
    const asks: string[] = [];
    s.coachAsked = new Proxy(asks, { get: (t, k) => (k === "push" ? (x: string) => { heard = answered(); return t.push(x); } : Reflect.get(t, k)) });
    expect((await w.report({ result: "connected" })).body).toMatchObject({ outcome: "answered", answer: "approved" });
    expect(asks).toEqual(["ana reads", "ana POST {}"]);
    expect([heard, answered()]).toEqual([0, 1]);
  });

  it("asks KIFF for nothing where nothing was signed for Coach, and never where the person's answer isn't a yes", async () => {
    const s = services();
    s.coachSigned = [];
    const w = await asked(s);
    s.grants = [grant({ status: "connected" })];
    expect((await w.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
    expect(s.coachAsked).toEqual(["ana reads"]);
    const no = services();
    no.coachSigned = ["taf_run"];
    const wn = await asked(no);
    const r = await wn.report({ result: "failed", why: "Stripe said no." });
    expect(String(r.body.answer)).toMatch(/^failed: /);
    expect(no.coachAsked).toBeUndefined();
  });

  it("takes the yes all the same where KIFF can't go on with Coach's tools, or can't say what was signed", async () => {
    for (const over of [{ coachGoesOn: 503 }, { coachGoesOn: 403 }, { coachGoesOn: -1 }, { coachSigned: 503 }, { coachSigned: undefined }] as Array<Partial<Services>>) {
      const s = Object.assign(services(), { coachSigned: ["taf_run"] }, over);
      const w = await asked(s);
      s.grants = [grant({ status: "connected" })];
      const r = await w.report({ result: "connected" });
      expect([r.status, r.body.outcome, r.body.answer], JSON.stringify(over)).toEqual([200, "answered", "approved"]);
      expect(w.told()).toMatchObject({ answer: "approved" });
    }
  });

  it("answers the yes after five seconds where KIFF is still going on with Coach's tools", async () => {
    const s = Object.assign(services(), { coachSigned: ["taf_run"], coachGoesOn: "never" as const });
    const w = await asked(s);
    s.grants = [grant({ status: "connected" })];
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      let answered = false;
      const report = w.report({ result: "connected" }).then((r) => { answered = true; return r; });
      const turn = async () => { for (let i = 0; i < 50; i++) await new Promise((go) => setImmediate(go)); };
      for (let i = 0; i < 100 && !s.coachAsked?.some((a) => a.includes("POST")); i++) await turn();
      expect(s.coachAsked).toEqual(["ana reads", "ana POST {}"]);
      await vi.advanceTimersByTimeAsync(4_900);
      await turn();
      expect(answered).toBe(false);
      await vi.advanceTimersByTimeAsync(100);
      await turn();
      expect(answered).toBe(true);
      expect((await report).body).toMatchObject({ outcome: "answered", answer: "approved" });
      expect(w.told()).toMatchObject({ answer: "approved" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("an approval Coach couldn't be told of is told by the next report of it, once", async () => {
    const s = services();
    const w = await asked(s);
    s.grants = [grant({ status: "connected" })];
    w.agents.fail.set("answerCard", new AgentsError(502, "away"));
    expect((await w.report({ result: "connected" })).status).toBeGreaterThanOrEqual(500);
    expect(w.told()).toBeUndefined();
    const next = await w.report({ result: "connected" });
    expect([next.status, next.body.answer]).toEqual([200, "approved"]);
    expect(w.told()).toMatchObject({ answer: "approved" });
    expect((await w.report({ result: "connected" })).body.answer).toBe("approved");
    expect(w.agents.calls.filter((c) => c.startsWith("answerCard")).length).toBe(2);
  });

  it("two reports at once, the other told Coach first: only answered, and no note says the approval came late", async () => {
    const s = services();
    const w = await asked(s);
    s.grants = [grant({ status: "connected" })];
    w.agents.fail.set("answerCard", new AgentsError(502, "away"));
    await w.report({ result: "connected" });
    // This report reads the outcome as not told; by the time it tells it, the card has its answer and the outcome is marked.
    const get = w.coach.get.bind(w.coach);
    let reads = 0;
    const spy = vi.spyOn(w.coach, "get").mockImplementation(async (key: string) => {
      const kept = await get(key);
      return key.endsWith("#settled") && ++reads > 1 ? { ...(kept as object), told: true } : kept;
    });
    w.agents.fail.set("answerCard", new AgentsError(409, "answered", undefined, "card_not_waiting"));
    const late = vi.spyOn(w.coach, "appendKept");
    expect((await w.report({ result: "connected" })).body).toMatchObject({ outcome: "answered", answer: "approved" });
    expect(late).not.toHaveBeenCalled();
    spy.mockRestore(); late.mockRestore();
  });

  it("a reason longer than Coach's service takes is cut to its room, and the answer still arrives", async () => {
    const s = services();
    s.grants = [grant({ vendor: "Stripe ".repeat(400) })];
    const w = await asked(s);
    s.grants = [grant({ status: "disconnected", vendor: "Stripe ".repeat(400) })];
    expect((await w.report({ result: "connected" })).status).toBe(200);
    expect(String(w.told()?.answer).length).toBeGreaterThan(1900);
    const { why_max } = JSON.parse(readFileSync(new URL("../../contracts/card-answers.json", import.meta.url), "utf8")) as { why_max: number };
    expect(ANSWER_MAX).toBe(why_max);
    for (const word of ["failed: ", "already approved: "]) {
      const long = answerWithin(word + "é🙂".repeat(why_max));
      expect(takesAnswer("approval", long)).toBe(true);
      expect([...long].length).toBe(word.length + why_max);
    }
    expect(["approved", "declined", "failed: no"].map(answerWithin)).toEqual(["approved", "declined", "failed: no"]);
    expect(takesAnswer("approval", "approved; KIFF asks before each call")).toBe(false);
  });

  // The desk test account (13:38:44Z): the phone's report after the sign-in's fingerprint got a 404, and Approve
  // again read "Already approved". A report of an ask already settled answers that outcome, failed ones too.
  it("a report of an ask already settled answers what settled it, only when KIFF says this phone signed it, and only while an ask is kept", async () => {
    const s = services();
    const w = await asked(s);
    s.grants = [grant({ status: "error" })];
    const first = await w.report({ result: "failed", why: "the sign-in was cancelled" });
    expect(String(first.body.answer)).toMatch(/^failed: /);
    const again = await w.report({ result: "connected" });
    expect([again.status, again.body.answer]).toEqual([200, first.body.answer]);
    expect(w.agents.calls.filter((c) => c.startsWith("answerCard")).length).toBe(1);
    // Unsigned, it's refused before anything is said.
    const unsigned = await w.report({ result: "connected" }, {});
    expect(unsigned.status).toBe(403);
    expect(unsigned.body.answer).toBeUndefined();
    // Past an ask's time, nothing is kept: nothing waits.
    w.at(new Date(NOW.getTime() + ASK_KEPT_MS + 1000));
    expect((await w.report({ result: "connected" })).status).toBe(404);
  });

  it("a settled outcome is kept from its settling alone: reports of it never keep it longer", async () => {
    const s = services();
    const w = await asked(s);
    s.grants = [grant({ status: "connected" })];
    expect((await w.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
    w.at(new Date(NOW.getTime() + 15 * 60_000));
    expect((await w.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
    w.at(new Date(NOW.getTime() + 21 * 60_000));
    expect((await w.report({ result: "connected" })).status).toBe(404);
  });

  it("answers again only an outcome a report could have settled with, never whatever is kept", async () => {
    for (const kept of [{ answer: "approved anyway", key: "window" }, { answer: 5 }, { note: "approved" }, "approved"]) {
      const s = services();
      const w = await asked(s);
      s.grants = [grant({ status: "connected" })];
      expect((await w.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
      await w.coach.put(`t_acme#approval-ask#${COACH}#a1#${w.id}#settled`, kept, new Date(NOW.getTime() + ASK_KEPT_MS));
      expect((await w.report({ result: "connected" })).status, JSON.stringify(kept)).toBe(404);
    }
  });

  it("Setup's reads asked again: approved only once planque no longer waits on the re-ask; still waiting, not refused", async () => {
    const asking = () => grant({ status: "connected", setup_reads_ask: { tools: ["stripe_api_details"], digest: "sha256:reask-1" } });
    const s = services();
    s.grants = [asking()];
    let w = await asked(s, {}, { grant: "g_1", shown_digest: "sha256:reask-1" });
    // KIFF's record that it issued Setup's read Card again for this re-ask: a revision of setup-reads-<grant> naming the
    // re-ask's digest, at or after the ask, holding exactly its reads. Only an approve the approval key signed writes it
    // (kiff/cloud#638), and no other route writes that Card.
    const revision = (changed_at: string, tools = ["stripe_api_details"], reask: string | null = "sha256:reask-1") => ({ revision: 2, changed_at, changed_by: "ana", ...(reask ? { reask } : {}), grants: tools.map((action) => ({ action })) });
    const issuedNow = { id: "setup-reads-g_1", revisions: [revision("2026-10-15T09:00:00Z", undefined, null), revision("2026-10-16T12:00:20Z")] };
    s.statements = { "setup-reads-g_1": issuedNow };
    s.grants = [grant({ status: "connected" })];
    // The report is the phone's device signature, v1, as on main for a connect step: the approve was the approval key's.
    expect((await w.report({ result: "connected" })).body).toMatchObject({ outcome: "answered", answer: "approved" });

    // planque no longer waits, but KIFF holds no Card issued for this re-ask: never "approved", whatever the report says.
    const reported = async (statements: Record<string, unknown> | undefined, report: Record<string, unknown> = { result: "connected" }, headers?: Record<string, string>) => {
      const sx = services();
      sx.grants = [asking()];
      const wx = await asked(sx, {}, { grant: "g_1", shown_digest: "sha256:reask-1" });
      sx.statements = statements;
      sx.grants = [grant({ status: "connected" })];
      return { r: await wx.report(report, headers), sx, wx };
    };
    const ended = "Coach's reads of Stripe couldn't be set up. Next: ask Coach to go on without reading Stripe first.";
    const cases: Array<[string, Record<string, unknown> | undefined, Record<string, unknown>?]> = [
      ["no Card at all (404)", undefined],
      ["a Card issued before the ask", { "setup-reads-g_1": { revisions: [revision("2026-10-16T11:59:59Z")] } }],
      ["a Card issued for other reads", { "setup-reads-g_1": { revisions: [revision("2026-10-16T12:00:20Z", ["stripe_api_details", "stripe_balance"])] } }],
      ["another grant's Card", { "setup-reads-g_2": issuedNow }],
      // A revision that names no re-ask (the Card re-issued another way) or another re-ask's digest.
      ["a revision naming no re-ask", { "setup-reads-g_1": { revisions: [revision("2026-10-16T12:00:20Z", undefined, null)] } }],
      ["a revision naming another re-ask", { "setup-reads-g_1": { revisions: [revision("2026-10-16T12:00:20Z", undefined, "sha256:reask-2")] } }],
      ["a Card with no revision", { "setup-reads-g_1": { revisions: [] } }],
      // The report's own body names a Card: it isn't KIFF's record, and nothing reads it.
      ["a proof in the report's body", undefined, { result: "connected", statement: issuedNow, card: "setup-reads-g_1" }],
    ];
    for (const [name, statements, report] of cases) {
      const { r } = await reported(statements, report);
      expect(r.body, name).toMatchObject({ outcome: "answered", note: ended });
      expect((r.body as { answer: string }).answer, name).toMatch(/^failed: .*no read Card issued for them; nothing was approved$/);
    }
    // The phone says planque didn't take its approve (a re-ask past its day: 409): it ended, even beside a Card KIFF holds.
    for (const report of [{ result: "failed", why: "Setup's reads asked again on this connection are no longer waiting: it asks again" }, { result: "not_connected", status: "connected" }]) {
      const { r } = await reported({ "setup-reads-g_1": issuedNow }, report);
      expect(r.body, report.result).toMatchObject({ outcome: "answered", note: ended });
      expect((r.body as { answer: string }).answer, report.result).toMatch(/ended before an approve was taken; nothing was approved$/);
    }
    // KIFF's record unread (a failure, not "no Card"): never "approved". The phone reads that the Cards couldn't be read,
    // the ask waits, and its next report, once KIFF answers, settles it.
    // KIFF answering 200 but saying it couldn't read the Card's history ("unknown, not empty") is unread too.
    const historyUnread = { id: "setup-reads-g_1", revisions: [], revisions_error: "this card's issuance history could not be read; it is unknown, not empty" };
    for (const down of [502, 500, 401, historyUnread] as Array<number | Record<string, unknown>>) {
      const { r, sx, wx } = await reported({ "setup-reads-g_1": down });
      expect(r.status, `KIFF ${down}`).toBe(502);
      expect(r.body, `KIFF ${down}`).toEqual({ error: WORDS.tafCardsUnread, code: "cards_unread" });
      expect(wx.told(), `KIFF ${down}`).toBeUndefined();
      sx.statements = { "setup-reads-g_1": issuedNow };
      expect((await wx.report({ result: "connected" }, { "kiff-device-signature": "t=2026-10-16T12:00:40Z,v1=sig2" })).body, `KIFF ${down}`).toMatchObject({ outcome: "answered", answer: "approved" });
    }
    // The report still takes a device signature KIFF checks: none, or one KIFF refuses, settles nothing.
    {
      const { r } = await reported({ "setup-reads-g_1": issuedNow }, { result: "connected" }, {});
      expect(r.body).toMatchObject({ code: "signature_missing" });
      const sx = services();
      sx.grants = [asking()];
      const wx = await asked(sx, {}, { grant: "g_1", shown_digest: "sha256:reask-1" });
      sx.statements = { "setup-reads-g_1": issuedNow };
      sx.grants = [grant({ status: "connected" })];
      sx.signed = 403;
      sx.signedCode = "signature_invalid";
      expect((await wx.report({ result: "connected" })).status).toBe(403);
      expect(wx.told()).toBeUndefined();
    }
    // KIFF naming the approval key, or no key (a KIFF from before), a passkey, or a tap in an open window: the report
    // only says what happened, so each settles on KIFF's Card. A window that has ended is refused, as for any report.
    for (const [key, headers, win] of [
      ["critical", undefined, undefined], [undefined, undefined, undefined],
      ["critical", { "kiff-passkey-assertion": "t=2026-10-16T12:00:30Z,a=assertion" }, undefined],
      ["device", { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v2=sig,w=win_abcdefghijklmnopqrstuvwxyz" }, { id: "win_abcdefghijklmnopqrstuvwxyz", open: true }],
    ] as Array<[string | undefined, Record<string, string> | undefined, { id: string; open: boolean } | undefined]>) {
      const sx = services();
      sx.grants = [asking()];
      const wx = await asked(sx, {}, { grant: "g_1", shown_digest: "sha256:reask-1" });
      sx.statements = { "setup-reads-g_1": issuedNow };
      sx.grants = [grant({ status: "connected" })];
      sx.signedKey = key;
      sx.signedWindow = win;
      expect((await wx.report({ result: "connected" }, headers)).body, `key ${key}`).toMatchObject({ outcome: "answered", answer: "approved" });
    }
    {
      const sx = services();
      sx.grants = [asking()];
      const wx = await asked(sx, {}, { grant: "g_1", shown_digest: "sha256:reask-1" });
      sx.statements = { "setup-reads-g_1": issuedNow };
      sx.grants = [grant({ status: "connected" })];
      sx.signedKey = "device";
      sx.signedWindow = { id: "win_abcdefghijklmnopqrstuvwxyz", open: false };
      expect((await wx.report({ result: "connected" }, { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v2=sig,w=win_abcdefghijklmnopqrstuvwxyz" })).body).toMatchObject({ code: "window_required" });
    }
    // A re-ask planque named no reads for: no Card can hold exactly them, so even a revision naming its digest isn't one.
    {
      const sx = services();
      sx.grants = [grant({ status: "connected", setup_reads_ask: { digest: "sha256:reask-1" } })];
      const wx = await asked(sx, {}, { grant: "g_1", shown_digest: "sha256:reask-1" });
      sx.statements = { "setup-reads-g_1": { revisions: [revision("2026-10-16T12:00:20Z", [])] } };
      sx.grants = [grant({ status: "connected" })];
      expect((await wx.report({ result: "connected" })).body).toMatchObject({ outcome: "answered", note: ended });
    }
    // planque still waiting on this re-ask is never "approved", even with a Card KIFF issued for it.
    {
      const sx = services();
      sx.grants = [asking()];
      const wx = await asked(sx, {}, { grant: "g_1", shown_digest: "sha256:reask-1" });
      sx.statements = { "setup-reads-g_1": issuedNow };
      expect(((await wx.report({ result: "connected" })).body as { answer: string }).answer).toMatch(/the request is kept/);
    }

    // The failures, each in the words that stay true for it; none says "Not connected", which is false.
    const failing = async (now: ReturnType<typeof grant>[], report: Record<string, unknown>, headers: Record<string, string> = {}) => {
      const sx = services();
      sx.grants = [asking()];
      const wx = await asked(sx, {}, { grant: "g_1", shown_digest: "sha256:reask-1" });
      sx.grants = now;
      const r = await wx.report(report, { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig", ...headers });
      expect(r.body).toMatchObject({ outcome: "answered" });
      const b = r.body as { answer: string; note: string };
      expect(b.answer).toMatch(/^failed: /);
      expect(b.note).not.toMatch(/Not connected/);
      return b;
    };
    // planque still waits on this re-ask (KIFF refused it, and the re-ask waits): the request is kept, approve again.
    const kiffSaid = "KIFF didn't set Setup's reads up again: the Card isn't ready.";
    let b = await failing([asking()], { result: "failed", why: kiffSaid });
    expect(b.note).toBe("Stripe is connected: the reads Coach makes while it sets up weren't approved again: KIFF didn't set Setup's reads up again: the Card isn't ready. Nothing was approved. The request is kept: approve again when you're ready.");
    expect(b.answer).toMatch(/the request is kept: show the approval again$/);
    b = await failing([asking()], { result: "connected" });
    expect(b.note).toBe("Stripe is connected: the reads Coach makes while it sets up weren't approved again. Nothing was approved. The request is kept: approve again when you're ready.");
    b = await failing([asking()], { result: "failed", why: "  " });
    expect(b.note).toBe(approvalWords("en").reaskNotApproved("Stripe"));
    // In the approving phone's language.
    b = await failing([asking()], { result: "failed", why: "KIFF a refusé." }, { "accept-language": "fr-FR" });
    expect(b.note).toBe("Stripe est connecté\u00a0: les lectures que Coach fait pendant la configuration n'ont pas été approuvées à nouveau\u00a0: KIFF a refusé. Rien n'a été approuvé. La demande est conservée\u00a0: approuvez à nouveau quand vous le souhaitez.");
    // planque waits on a newer re-ask: what was approved changed since it was shown, so read it again, never "approve again".
    const newer = grant({ status: "connected", setup_reads_ask: { tools: ["stripe_api_details"], digest: "sha256:reask-2" } });
    b = await failing([newer], { result: "failed", why: kiffSaid });
    expect(b.note).toBe(WORDS.outOfDate);
    expect(b.answer).toMatch(/asked again since this was shown/);
    // The connection isn't connected any more, or is gone: the re-ask ended with it, and nothing says the request is kept.
    for (const now of [[grant({ status: "needs_reconnect" })], []]) {
      b = await failing(now, { result: "failed", why: kiffSaid });
      expect(b.note).toBe("Coach's reads of Stripe couldn't be set up. Next: ask Coach to go on without reading Stripe first.");
      expect(b.note + b.answer).not.toMatch(/kept|approve again/i);
    }
  });

  // Built from words each language already says: step_reads_why's subject, then the apps' own
  // approval.nothing_approved_request_kept_approve (pt-BR's apps read pt's); only "weren't approved again" is new.
  it("Setup's reads not approved again: each language's line opens as its step_reads_why and ends as its apps' kept line", () => {
    const keptOf = (lang: string) => {
      const file = (l: string) => new URL(`../../app/strings/${l}/approval.json`, import.meta.url);
      const own = JSON.parse(readFileSync(file(lang), "utf8")) as Record<string, string>;
      return own["approval.nothing_approved_request_kept_approve"] ?? (JSON.parse(readFileSync(file("pt"), "utf8")) as Record<string, string>)["approval.nothing_approved_request_kept_approve"];
    };
    const langs = ["en", "ar", "bg", "cs", "de", "es", "et", "fr", "he", "hr", "hu", "id", "it", "ja", "ko", "lt", "lv", "nl", "pl", "pt", "pt-BR", "ro", "sk", "sl", "th", "tr", "ur", "vi", "zh-Hant"] as const;
    // Where the apps' kept line addresses the person as a man, tafs cloud's says it without a gender.
    const NEUTRAL: Partial<Record<string, [string, string]>> = { fr: ["quand vous êtes prêt", "quand vous le souhaitez"], it: ["quando sei pronto", "quando vuoi"],
      pt: ["quando estiver pronto", "quando quiser"], "pt-BR": ["quando estiver pronto", "quando quiser"], lv: ["kad esi gatavs", "kad vēlies"], he: ["אפשר לאשר שוב כשתהיה מוכן", "אפשר לאשר שוב בכל עת"] };
    for (const lang of langs) {
      const w = wordsIn(lang);
      for (const vendor of ["Stripe", ""]) {
        // The subject and the mark after it: step_reads_why up to its first separator (a colon, or Korean's full stop).
        // French takes the apps' no-break space before its colon, as their kept line does.
        const plain = (x: string) => x.replace(/\u00a0/g, " ");
        const subject = w.step_reads_why(vendor).match(/^.*?(?: ?[:：]|\. )/u)![0];
        for (const said of [w.reask_not_approved(vendor, "XYZ"), w.reask_not_approved(vendor)]) {
          expect(plain(said).startsWith(subject), `${lang} "${vendor}": ${said}`).toBe(true);
          expect(said.endsWith(keptOf(lang).replace(...(NEUTRAL[lang] ?? ["", ""]) as [string, string])), `${lang} "${vendor}": ${said}`).toBe(true);
          expect(said, lang).not.toMatch(/prêt\b|pronto\b|gatavs|מוכן/u);
          expect(said, lang).not.toMatch(/undefined|\$\{/);
        }
        expect(w.reask_not_approved(vendor, "XYZ")).toContain("XYZ");
        expect(w.reask_not_approved(vendor)).not.toContain("XYZ");
      }
    }
    // The ended re-ask's line: the title, its language's end mark, then its next step, with nothing doubled or missing.
    for (const lang of langs) {
      const w = wordsIn(lang);
      const said = approvalWords(lang).readsNotSetUp("Stripe");
      expect(said.startsWith(w.step_reads_not_set_up("Stripe")) && said.endsWith(w.step_reads_next("Stripe")), `${lang}: ${said}`).toBe(true);
      const mid = said.slice(w.step_reads_not_set_up("Stripe").length, said.length - w.step_reads_next("Stripe").length);
      expect(mid, lang).toBe({ ja: "。", "zh-Hant": "。", ur: "۔ ", th: " " }[lang as string] ?? ". ");
      expect(w.step_reads_not_set_up("Stripe"), lang).not.toMatch(/[.。۔!?]$/u);
    }
    // A partial language reads it in English, as it reads step_reads_why.
    expect(wordsIn("az").reask_not_approved("Stripe")).toBe(en.reask_not_approved("Stripe"));
  });

  // A taf moved to a new connection of an app (the phone's retest, 18 Nov): its kept tools held only the old
  // connection's, so its dial couldn't name the new connection's read. Approved, the connection's tools are the taf's.
  it("approved: the connection's tools are its taf's from then on, beside the ones it kept, and a failed approval keeps none", async () => {
    const s = services();
    const RAE = "t_acme#taf-rrrr0000000000000000";
    const w = await asked(s);
    w.tafs.held.set(RAE, { ...w.tafs.held.get(RAE)!, tools: ["list_invoices_3ojw"] });
    s.grants = [grant({ status: "connected" }, { tools: [{ tool: "list_invoices", name: "list_invoices_iyjq" }, { tool: "send_invoice" }] })];
    expect((await w.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
    // A tool asked for with no name has planque's: the vendor's name and the grant's suffix.
    expect(w.tafs.held.get(RAE)!.tools).toEqual(["list_invoices_3ojw", "list_invoices_iyjq", "send_invoice_g1"]);
    // Coach's own taf keeps nothing of it: the connection is the Refunds taf's.
    expect(w.tafs.held.get(`t_acme#${COACH}`)!.tools).toBeUndefined();
    const f = await asked(services());
    f.tafs.held.set(RAE, { ...f.tafs.held.get(RAE)!, tools: ["list_invoices_3ojw"] });
    expect((await f.report({ result: "sign_in_closed" })).body.answer).toMatch(/^failed/);
    expect(f.tafs.held.get(RAE)!.tools).toEqual(["list_invoices_3ojw"]);
  });

  // The purchase companion is chosen from the tools the owner approved (Taf.approvedTools), kept here from planque's grant,
  // never from Coach's words (Taf.tools), and kept for a taf not made yet until it's made.
  it("approved: the grant's tools are the taf's approved tools, and only the grant's, never Coach's", async () => {
    const s = services();
    const RAE = "t_acme#taf-rrrr0000000000000000";
    const w = await asked(s);
    // Coach's words already name a checkout the grant doesn't hold.
    w.tafs.held.set(RAE, { ...w.tafs.held.get(RAE)!, tools: ["browse_open_g1", "browse_checkout_g1"] });
    s.grants = [grant({ status: "connected" }, { tools: [{ tool: "browse_open", name: "browse_open_g1" }, { tool: "browse_read", name: "browse_read_g1" }] })];
    expect((await w.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
    expect(w.tafs.held.get(RAE)!.approvedTools).toEqual(["browse_open_g1", "browse_read_g1"]);
    expect(w.tafs.held.get(RAE)!.approvedTools).not.toContain("browse_checkout_g1");
    // A failed approval keeps none.
    const f = await asked(services());
    expect((await f.report({ result: "sign_in_closed" })).body.answer).toMatch(/^failed/);
    expect(f.tafs.held.get(RAE)!.approvedTools).toBeUndefined();
  });

  it("approved for a taf not made yet: its tools wait by its agent, and nothing is written to another taf", async () => {
    const s = services();
    const w = await asked(s);
    s.grants = [grant({ status: "connected" }, { agent: "buyer-x", tools: [{ tool: "browse_open", name: "browse_open_g1" }, { tool: "browse_checkout", name: "browse_checkout_g1" }] })];
    expect((await w.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
    expect(await w.coach.get("t_acme#approved-tools#buyer-x")).toEqual({ tools: ["browse_open_g1", "browse_checkout_g1"] });
    expect(w.tafs.held.get("t_acme#taf-rrrr0000000000000000")!.approvedTools).toBeUndefined();
    // A second approval for the same agent before the taf exists adds to the first, never replaces it.
    const s2 = services();
    const w2 = await asked(s2);
    await w2.coach.put("t_acme#approved-tools#buyer-x", { tools: ["browse_read_g0"] }, new Date("2026-10-20T00:00:00Z"));
    s2.grants = [grant({ status: "connected" }, { agent: "buyer-x", tools: [{ tool: "browse_open", name: "browse_open_g1" }, { tool: "browse_checkout", name: "browse_checkout_g1" }] })];
    expect((await w2.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
    expect(await w2.coach.get("t_acme#approved-tools#buyer-x")).toEqual({ tools: ["browse_read_g0", "browse_open_g1", "browse_checkout_g1"] });
  });

  it("approved: tools Coach already named are kept as approved too, and tools kept for the agent before join the taf, then are cleared", async () => {
    const s = services();
    const RAE = "t_acme#taf-rrrr0000000000000000";
    const w = await asked(s);
    // Coach's result named the same tools first, the common case: they're approved now, though tools doesn't grow.
    w.tafs.held.set(RAE, { ...w.tafs.held.get(RAE)!, tools: ["browse_open_g1", "browse_checkout_g1"] });
    // Tools approved for its agent while the taf was being made, kept for later.
    await w.coach.put("t_acme#approved-tools#refunds-x", { tools: ["browse_read_g0"] }, new Date("2026-10-20T00:00:00Z"));
    s.grants = [grant({ status: "connected" }, { tools: [{ tool: "browse_open", name: "browse_open_g1" }, { tool: "browse_checkout", name: "browse_checkout_g1" }] })];
    expect((await w.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
    expect(w.tafs.held.get(RAE)!.tools).toEqual(["browse_open_g1", "browse_checkout_g1"]);
    expect(w.tafs.held.get(RAE)!.approvedTools).toEqual(["browse_read_g0", "browse_open_g1", "browse_checkout_g1"]);
    expect((await w.coach.get("t_acme#approved-tools#refunds-x")) as { tools: string[] } | undefined).toMatchObject({ tools: [] });
  });

  it("approved: tools kept for the agent survive a first write that loses, and are kept again when both writes lose", async () => {
    const RAE = "t_acme#taf-rrrr0000000000000000";
    const tools = { tools: [{ tool: "browse_open", name: "browse_open_g1" }, { tool: "browse_checkout", name: "browse_checkout_g1" }] };
    // The first write loses to another (an upgrade landed): the second attempt still carries the kept tools.
    const s = services();
    const w = await asked(s);
    await w.coach.put("t_acme#approved-tools#refunds-x", { tools: ["browse_read_g0"] }, new Date("2026-10-20T00:00:00Z"));
    const putIf = w.tafs.putIf.bind(w.tafs);
    let lost = 0;
    w.tafs.putIf = async (t, next, cur) => (lost++ === 0 ? false : putIf(t, next, cur));
    s.grants = [grant({ status: "connected" }, tools)];
    expect((await w.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
    expect(lost).toBe(2);
    expect(w.tafs.held.get(RAE)!.approvedTools).toEqual(["browse_read_g0", "browse_open_g1", "browse_checkout_g1"]);
    // Both writes lose: the taken tools and this approval's own go to the kept list, for the taf's next approval, never dropped.
    const s2 = services();
    const w2 = await asked(s2);
    await w2.coach.put("t_acme#approved-tools#refunds-x", { tools: ["browse_read_g0"] }, new Date("2026-10-20T00:00:00Z"));
    w2.tafs.putIf = async () => false;
    s2.grants = [grant({ status: "connected" }, tools)];
    expect((await w2.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
    expect(await w2.coach.get("t_acme#approved-tools#refunds-x")).toEqual({ tools: ["browse_read_g0", "browse_open_g1", "browse_checkout_g1"] });
    // The taf is removed between the attempts: the second finds none, and the taken tools and this approval's own wait
    // for its agent, as for a taf not made yet.
    const s4 = services();
    const w4 = await asked(s4);
    await w4.coach.put("t_acme#approved-tools#refunds-x", { tools: ["browse_read_g0"] }, new Date("2026-10-20T00:00:00Z"));
    w4.tafs.putIf = async () => { w4.tafs.held.delete(RAE); return false; };
    s4.grants = [grant({ status: "connected" }, tools)];
    expect((await w4.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
    expect(await w4.coach.get("t_acme#approved-tools#refunds-x")).toEqual({ tools: ["browse_read_g0", "browse_open_g1", "browse_checkout_g1"] });
    // A write that fails rather than loses: the taken tools are kept again too.
    const s3 = services();
    const w3 = await asked(s3);
    await w3.coach.put("t_acme#approved-tools#refunds-x", { tools: ["browse_read_g0"] }, new Date("2026-10-20T00:00:00Z"));
    w3.tafs.putIf = async () => { throw new Error("store down"); };
    s3.grants = [grant({ status: "connected" }, tools)];
    expect((await w3.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
    expect(await w3.coach.get("t_acme#approved-tools#refunds-x")).toEqual({ tools: ["browse_read_g0", "browse_open_g1", "browse_checkout_g1"] });
  });

  it("approved: a checkout tool approved for a made taf names the purchase companion on its definition now, the skill stored first", async () => {
    const RAE = "t_acme#taf-rrrr0000000000000000";
    const checkout = { tools: [{ tool: "browse_open", name: "browse_open_g1" }, { tool: "browse_checkout", name: "browse_checkout_g1" }] };
    const s = services();
    const w = await asked(s);
    const def = { instructions: "Refunds.", model: "m" } as never;
    await w.agents.api.putAgent("t_acme", "taf-rrrr0000000000000000", def);
    const stored = await w.agents.api.getAgent("t_acme", "taf-rrrr0000000000000000");
    w.tafs.held.set(RAE, { ...w.tafs.held.get(RAE)!, definition: digest(stored!) });
    w.agents.calls.length = 0;
    s.grants = [grant({ status: "connected" }, checkout)];
    expect((await w.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
    const now = await w.agents.api.getAgent("t_acme", "taf-rrrr0000000000000000");
    expect(now?.skills).toEqual([{ name: "purchase-companion", version: TAF_SKILLS[0]!.version }]);
    // Only its skills changed, and the record's digest follows, so the Upgrade doesn't write it again.
    expect(now?.instructions).toBe("Refunds.");
    expect(w.tafs.held.get(RAE)!.definition).toBe(digest(now!));
    const putSkill = w.agents.calls.indexOf(`putSkill purchase-companion@${TAF_SKILLS[0]!.version}`);
    expect(putSkill).toBeGreaterThanOrEqual(0);
    expect(putSkill).toBeLessThan(w.agents.calls.findIndex((c) => c.startsWith("putAgent taf-rrrr")));
    // A connection with no checkout tool names nothing: the definition isn't written.
    const s2 = services();
    const w2 = await asked(s2);
    await w2.agents.api.putAgent("t_acme", "taf-rrrr0000000000000000", def);
    w2.agents.calls.length = 0;
    s2.grants = [grant({ status: "connected" }, { tools: [{ tool: "list_invoices", name: "list_invoices_g1" }] })];
    expect((await w2.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
    expect(w2.agents.calls.filter((c) => c.startsWith("putAgent taf-rrrr"))).toEqual([]);
    expect((await w2.agents.api.getAgent("t_acme", "taf-rrrr0000000000000000"))?.skills).toBeUndefined();
  });

  it("approved: a definition the record didn't write, or a taf being removed, is left to the Upgrade; a failed write still approves", async () => {
    const RAE = "t_acme#taf-rrrr0000000000000000";
    const checkout = { tools: [{ tool: "browse_open", name: "browse_open_g1" }, { tool: "browse_checkout", name: "browse_checkout_g1" }] };
    const def = { instructions: "Refunds.", model: "m" } as never;
    // The record's digest differs from the stored definition's: a switch or an Upgrade is under way. Nothing is written.
    const s = services();
    const w = await asked(s);
    await w.agents.api.putAgent("t_acme", "taf-rrrr0000000000000000", def);
    w.tafs.held.set(RAE, { ...w.tafs.held.get(RAE)!, definition: "a-different-digest" });
    w.agents.calls.length = 0;
    s.grants = [grant({ status: "connected" }, checkout)];
    expect((await w.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
    expect(w.agents.calls.filter((c) => c.startsWith("putAgent taf-rrrr"))).toEqual([]);
    expect(w.tafs.held.get(RAE)!.definition).toBe("a-different-digest");
    // The tools are still the taf's: the Upgrade names the skill from them.
    expect(w.tafs.held.get(RAE)!.approvedTools).toEqual(["browse_open_g1", "browse_checkout_g1"]);
    // A taf whose removal starts just after its tools are kept keeps its definition as it is.
    const s2 = services();
    const w2 = await asked(s2);
    await w2.agents.api.putAgent("t_acme", "taf-rrrr0000000000000000", def);
    const stored2 = await w2.agents.api.getAgent("t_acme", "taf-rrrr0000000000000000");
    w2.tafs.held.set(RAE, { ...w2.tafs.held.get(RAE)!, definition: digest(stored2!) });
    const putIf2 = w2.tafs.putIf.bind(w2.tafs);
    w2.tafs.putIf = async (t, next, cur) => {
      const ok = await putIf2(t, next, cur);
      if (ok) w2.tafs.held.set(RAE, { ...w2.tafs.held.get(RAE)!, removing: true });
      return ok;
    };
    w2.agents.calls.length = 0;
    s2.grants = [grant({ status: "connected" }, checkout)];
    await w2.report({ result: "connected" });
    expect(w2.agents.calls.filter((c) => c.startsWith("putAgent taf-rrrr"))).toEqual([]);
    // kiff/agents failing the write: the approval holds, the tools are the taf's, and the next Upgrade names the skill.
    const s3 = services();
    const w3 = await asked(s3);
    await w3.agents.api.putAgent("t_acme", "taf-rrrr0000000000000000", def);
    const stored3 = await w3.agents.api.getAgent("t_acme", "taf-rrrr0000000000000000");
    w3.tafs.held.set(RAE, { ...w3.tafs.held.get(RAE)!, definition: digest(stored3!) });
    const putAgent = w3.agents.api.putAgent.bind(w3.agents.api);
    w3.agents.api.putAgent = async (t, id, d) => (id === "taf-rrrr0000000000000000" ? Promise.reject(new Error("agents down")) : putAgent(t, id, d));
    s3.grants = [grant({ status: "connected" }, checkout)];
    expect((await w3.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
    expect(w3.tafs.held.get(RAE)!.approvedTools).toEqual(["browse_open_g1", "browse_checkout_g1"]);
    expect(w3.tafs.held.get(RAE)!.definition).toBe(digest(stored3!));
  });

  it("KIFF is asked about the public path exactly as the phone signed it: no prefix, the query kept, the device grant dropped", async () => {
    // tafs cloud is a function URL: `rawPath` is the public URL's path, with no stage or base
    // prefix, so the phone signs what tafs cloud sees. A query goes into the signed uri too.
    const s = services();
    const w = await asked(s);
    s.grants = [grant({ status: "connected" })];
    const r = await w.call("POST", `${ASK}/${w.id}`, { result: "connected" }, { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" }, "from=phone");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ answer: "approved" });
    expect(s.checks.at(-1)).toMatchObject({ method: "POST", uri: `${ASK}/${w.id}?from=phone` });
    // KIFF's answer also carried a one-minute device grant (the fake sends one): nothing of it
    // reaches the answer, and nothing is kept of it.
    expect(JSON.stringify(r.body)).not.toContain("dg_1");
    expect([...w.coach.held.values()].some((v) => JSON.stringify(v).includes("dg_1"))).toBe(false);
  });

  it("a sign-in with no tools given yet is never told as approved: Coach hears what's next, and the person reads it", async () => {
    const s = services();
    const w = await asked(s);
    s.grants = [grant({ status: "listed" })];
    const r = await w.report({ result: "listed" });
    expect(r.body).toMatchObject({ outcome: "answered", answer: NEXT, note: "You're signed in to Stripe. Next, what may be done there." });
    expect(w.told()).toMatchObject({ answer: NEXT });
    // One that is connected, its tools given with the tap, is approved as before.
    const s2 = services();
    const w2 = await asked(s2);
    s2.grants = [grant({ status: "connected" })];
    expect((await w2.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
  });

  // Signing in to an app gives nothing by itself, so the person's tap opens it with no signature (planque's sign_in_tap),
  // and a computer that only views can report it. What it reports is never believed: planque's record is.
  it("a sign-in that a tap opens is reported unsigned, once, and approved only as planque holds it", async () => {
    const s = services();
    s.grants = [grant({ status: "pending", sign_in_tap: true })];
    const w = await world(s);
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    expect(r.body).toMatchObject({ outcome: "sign", ask: { step: "connect", tap: true, planque: { grant: "g_1", body: { digest: sha256(grant().request) } } } });
    const report = (body: object, headers = {}) => w.call("POST", `${ASK}/${(r.body.ask as { id: string }).id}`, body, headers);
    // Said to be listed, and planque holds a sign-in nobody confirmed: not yet, whatever the report says.
    s.grants = [grant({ status: "signed_in" })];
    expect((await report({ result: "listed" })).body).toMatchObject({ code: "sign_in_not_confirmed" });
    expect(w.told()).toBeUndefined();
    s.grants = [grant({ status: "listed" })];
    expect((await report({ result: "listed" })).body).toMatchObject({ answer: NEXT });
    // The same report again hears the same, and Coach isn't told twice.
    expect((await report({ result: "listed" })).body).toMatchObject({ answer: NEXT });
    expect(s.checks).toEqual([]);
  });

  it("a report that comes signed is checked, tap or not, and one of anything else is never taken unsigned", async () => {
    const s = services();
    s.grants = [grant({ status: "pending", sign_in_tap: true })];
    const w = await world(s);
    const id = ((await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) })).body.ask as { id: string }).id;
    s.grants = [grant({ status: "listed" })];
    await w.call("POST", `${ASK}/${id}`, { result: "listed" }, { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" });
    expect(s.checks).toHaveLength(1);
    const plain = services();
    const w2 = await world(plain);
    const signed = (await w2.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) })).body.ask as { id: string; tap?: true };
    expect(signed.tap).toBeUndefined();
    plain.grants = [grant({ status: "listed" })];
    expect((await w2.call("POST", `${ASK}/${signed.id}`, { result: "listed" })).status).toBe(403);
    expect(w2.told()).toBeUndefined();
  });

  // Go-to-market job 1 (owner's phone, 13 Nov): the account's Google sign-in was held, so planque answered signed_in
  // with no link, and Coach was told "Nothing was connected". signed_in is planque's token held, unused, until the
  // approving phone confirms it with planque's one-use code; unconfirmed, planque revokes it. So it's "not yet":
  // never approved (it could still go), never failed, and the ask waits for the report after the phone's confirm.
  it("signed in but not confirmed is not yet: Coach hears nothing until planque lists it after the confirm", async () => {
    const s = services();
    const w = await asked(s);
    s.grants = [grant({ status: "signed_in" })];
    const before = s.proofs.length;
    const early = await w.report({ result: "not_connected", status: "signed_in" });
    expect(early.status).toBe(409);
    expect(early.body).toMatchObject({ code: "sign_in_not_confirmed", error: WORDS.confirmFirst });
    expect(JSON.stringify(early.body)).not.toContain("Nothing was connected");
    expect(w.told()).toBeUndefined();
    // planque was read once: it takes each signed read once, so a second read with the same proof would be refused.
    expect(s.proofs.length - before).toBe(1);
    // The phone confirms with planque's code, planque lists the tools, and the next report says what comes next.
    s.grants = [grant({ status: "listed" })];
    expect((await w.report({ result: "listed" })).body).toMatchObject({ answer: NEXT });
    expect(w.told()).toMatchObject({ answer: NEXT });
  });

  // A new sign-in on a connection that had one: planque's list keeps saying "sign in again" until the confirm, and says beside
  // it where the new sign-in stands. Not confirmed yet is "not yet" there too, never failed.
  it("a new sign-in planque says isn't confirmed yet is not yet, whatever the connection's own status says", async () => {
    const s = services();
    const w = await asked(s);
    s.grants = [grant({ status: "needs_reconnect", new_sign_in: "signed_in" } as Partial<ApprovalGrant>)];
    const early = await w.report({ result: "connected" });
    expect([early.status, (early.body as { code?: string }).code]).toEqual([409, "sign_in_not_confirmed"]);
    expect(w.told()).toBeUndefined();
    s.grants = [grant({ status: "connected" })];
    expect((await w.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
  });

  it("a sign-in confirmed after the report's read is approved on the phone's next report, never read twice with one proof", async () => {
    const s = services();
    const w = await asked(s);
    let reads = 0;
    Object.defineProperty(s, "grants", { get: () => [grant({ status: reads++ === 0 ? "signed_in" : "connected" })], configurable: true });
    const before = s.proofs.length;
    expect((await w.report({ result: "connected" })).body).toMatchObject({ code: "sign_in_not_confirmed" });
    expect(s.proofs.length - before).toBe(1);
    expect((await w.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
  });

  // A full-scope GitHub sign-in went through at GitHub, but tafs cloud read planque's grants twice with the phone's one proof:
  // planque refused the second (409, a signed request is used once), the report failed, and the ask was already taken, so
  // the owner's next try found nothing waiting and signed in to GitHub again.
  it("a report whose read planque refuses leaves the ask waiting, and the phone's next report settles it with no new sign-in", async () => {
    const s = services();
    const w = await asked(s);
    s.grants = [grant({ status: "connected" })];
    s.grantsDown = 409;
    const refused = await w.report({ result: "connected" });
    expect(refused.status).toBe(502);
    expect(w.told()).toBeUndefined();
    s.grantsDown = undefined;
    const again = await w.report({ result: "connected" });
    expect(again.body).toMatchObject({ answer: "approved" });
    expect(w.told()).toMatchObject({ answer: "approved" });
  });

  // Go-to-market job 3 (owner's phone, 13 Nov): a message typed while the owner approved GitHub (a fingerprint and a
  // sign-in) started a new run, the card stopped waiting, and it read "connected" beside Approve and "Your answer
  // didn't reach Coach". A message during an approval waits until it's settled; it never voids the card.
  it("a message sent between the fingerprint and the report waits in the approval's run, and the approval goes through", async () => {
    const s = services();
    const w = await asked(s);
    w.agents.calls.length = 0;
    // "The change is on." shown in this chat goes with their words, as it does with any message.
    const notes = `t_acme#coach-chat-notes#u_ana#${w.stored.session}`;
    await w.coach.append(notes, { at: NOW.toISOString(), taf: "Rae", taf_id: "taf-rae", text: "", said: "The change to Rae is on." }, new Date(NOW.getTime() + 3600_000));
    const sent = await w.call("POST", `/v1/tafs/${COACH}/messages`, { text: "Also post weekly, please" });
    expect(await w.coach.get(notes)).toBeFalsy();
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({ run: w.stored.id, new_session: false, held: "approval" });
    expect(w.agents.calls).toContain(`steerRun ${COACH} ${w.stored.id}`);
    expect(w.agents.calls.some((c) => c.startsWith("startRun"))).toBe(false);
    // The card still waits, so the report reaches Coach as the owner's answer.
    s.grants = [grant({ status: "connected" })];
    expect((await w.report({ result: "connected" })).body).toMatchObject({ outcome: "answered", answer: "approved" });
    expect(w.told()).toMatchObject({ answer: "approved" });
    // Settled: the next message is a message again.
    w.agents.calls.length = 0;
    const next = await w.call("POST", `/v1/tafs/${COACH}/messages`, { text: "Thanks" });
    expect(next.body.held).toBeUndefined();
  });

  it("an approval settled after its card stopped waiting still reaches Coach, and the card shows it, never a conflict", async () => {
    const s = services();
    const w = await asked(s);
    // The run went on before the report came in (an app that sent the message as a new run).
    w.stored.status = "COMPLETED";
    s.grants = [grant({ status: "connected" })];
    const r = await w.report({ result: "connected" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ outcome: "answered", answer: "approved" });
    // Kept for the card's chat alone: a new chat's first words never carry it, that chat's next words do, once.
    const settled = "[approval a1] The owner's approval was settled after their message: approved";
    expect(await w.coach.get("t_acme#coach-notes#u_ana")).toBeFalsy();
    // One kept for the person before this, which named no chat, reaches no chat either.
    await w.coach.append("t_acme#coach-notes#u_ana", { at: NOW.toISOString(), text: "[approval a0] The owner's approval was settled after their message: approved" }, new Date(NOW.getTime() + 3600_000));
    const said = (session: string) => (w.agents.events.get(session)!.filter((e) => e.kind === "owner_message").at(-1)!.body as { text: string }).text;
    const fresh = await w.call("POST", `/v1/tafs/${COACH}/messages`, { text: "Connect Slack", new_chat: true });
    expect(fresh.status).toBe(200);
    expect(fresh.body.session).not.toBe(w.stored.session);
    expect(said(fresh.body.session as string)).not.toContain("settled after their message");
    for (const r of w.agents.runs) Object.assign(r, { status: "COMPLETED" });
    expect((await w.call("POST", `/v1/tafs/${COACH}/messages`, { text: "Thanks", session: w.stored.session })).status).toBe(200);
    expect(said(w.stored.session)).toContain(settled);
    expect(said(w.stored.session)).not.toContain("[approval a0]");
    expect(await w.coach.get(`t_acme#coach-chat-notes#u_ana#${w.stored.session}`)).toBeFalsy();
  });

  // 26 Dec: a yes given on a phone left Decline standing on every other open screen.
  describe("every open screen of its person's hears that a card ended, and nobody else's does", () => {
    const phone = (token: string, subject: string) => ({ token, environment: "production" as const, subject, answers: true, at: "" });
    const word = (token: string) => ({ token, payload: { aps: { "content-available": 1 }, change: "taf", taf_id: COACH } });
    /** Ana's two phones and her colleague's, with tafs open on each. */
    const three = (w: Awaited<ReturnType<typeof world>>) => { w.phones.push(phone("ana-1", "u_ana"), phone("ana-2", "u_ana"), phone("cleo", "u_cleo")); return w; };
    const read = async (w: Awaited<ReturnType<typeof world>>) =>
      ((await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined)).body.components as Array<{ component: { id: string }; answer?: { state: string } }>).findLast((c) => c.component.id === "a1")?.answer;

    it("on a yes, once its card reads as answered at the next look", async () => {
      const s = services();
      const w = three(await asked(s));
      s.grants = [grant({ status: "connected" })];
      expect(w.screens).toEqual([]);
      expect((await w.report({ result: "connected" })).body).toMatchObject({ outcome: "answered", answer: "approved" });
      expect(w.screens).toEqual([word("ana-1"), word("ana-2")]);
      expect(await read(w)).toMatchObject({ state: "answered" });
    });

    it("on a no, and on a yes settled after its card stopped waiting", async () => {
      const no = three(await world(services()));
      expect((await no.call("POST", `/v1/tafs/${COACH}/components/a1/answer`, { answer: "declined" })).status).toBe(200);
      expect(no.screens).toEqual([word("ana-1"), word("ana-2")]);
      expect(await read(no)).toMatchObject({ state: "answered" });
      const s = services();
      const late = three(await asked(s));
      late.stored.status = "COMPLETED";
      s.grants = [grant({ status: "connected" })];
      expect((await late.report({ result: "connected" })).body).toMatchObject({ outcome: "answered", answer: "approved" });
      expect(late.screens).toEqual([word("ana-1"), word("ana-2")]);
    });

    it("on each of two cards that end within the same second", async () => {
      const w = three(await world(services()));
      w.agents.ask(w.stored, { type: "questions", id: "q1", questions: [{ id: "x", text: "Which day?" }] });
      expect((await w.call("POST", `/v1/tafs/${COACH}/components/a1/answer`, { answer: "declined" })).status).toBe(200);
      expect((await w.call("POST", `/v1/tafs/${COACH}/components/q1/answer`, { answer: { x: "Friday" } })).status).toBe(200);
      expect(w.screens).toEqual([word("ana-1"), word("ana-2"), word("ana-1"), word("ana-2")]);
      expect(JSON.stringify(w.screens)).not.toMatch(/Friday|declined/);
    });

    it("and hears nothing of a tap that ended none", async () => {
      const w = three(await world(services()));
      expect((await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) })).body).toMatchObject({ outcome: "sign" });
      expect((await w.call("POST", `/v1/tafs/${COACH}/components/a9/answer`, { answer: "declined" })).status).not.toBe(200);
      expect(w.screens).toEqual([]);
    });
  });

  it("a report this phone didn't sign is refused, and Coach hears nothing", async () => {
    const s = services();
    const w = await asked(s);
    s.grants = [grant({ status: "connected" })];
    const unsigned = await w.report({ result: "connected" }, {});
    expect(unsigned.status).toBe(403);
    s.signed = 403;
    const forged = await w.report({ result: "connected" });
    expect(forged.status).toBe(403);
    s.signed = 409;
    expect((await w.report({ result: "connected" })).status).toBe(409);
    expect(w.told()).toBeUndefined();
    // Still waiting: a signed report after KIFF is back goes through.
    s.signed = true;
    expect((await w.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
  });

  // KIFF refuses a signed time more than 5 minutes off. A slow touch and a wrong clock look the same to it, so the words
  // name the 5 minutes, say both, and give the way on.
  it("a signed time KIFF refuses as out of range says it took too long or the clock is off, and to approve again", () => {
    expect(WORDS.signClock).toBe("This approval took more than 5 minutes, or this device's clock is off, so nothing was done. Approve again. If it happens again, set this device's date and time to update automatically.");
  });

  it("KIFF's refusal of a signature reaches the app with its code and words for this device, never 'this phone'", async () => {
    // A view-only Mac heard "this phone didn't sign that answer": the reason was KIFF's, and it was lost here.
    const SIG = { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" };
    const cases: Array<[number, string, string, string]> = [
      [403, "view_only", WORDS.signViewOnly, "view_only"],
      [403, "device_session_required", WORDS.signSession, "device_session_required"],
      [403, "passkey_not_this_session", WORDS.signPasskey, "passkey_not_this_session"],
      [403, "signature_invalid", WORDS.signInvalid, "signature_invalid"],
      [403, "a_code_from_later", WORDS.signInvalid, "signature_invalid"],
      [400, "signed_at_out_of_range", WORDS.signClock, "signed_at_out_of_range"],
      [409, "replayed", WORDS.signTaken, "signature_taken"],
      [503, "", WORDS.signUnchecked, "signature_unchecked"],
    ];
    for (const [status, code, words, said] of cases) {
      const s = services();
      const w = await world(s);
      const id = ((await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) })).body.ask as { id: string }).id;
      s.grants = [grant({ status: "connected" })];
      s.signed = status;
      s.signedCode = code;
      const r = await w.call("POST", `${ASK}/${id}`, { result: "connected" }, SIG);
      expect(r.body, code).toEqual({ error: words, code: said });
      expect(r.status, code).toBe(status === 503 ? 502 : status);
      // Still waiting: the same answer, signed where KIFF takes it, goes through.
      s.signed = true;
      expect((await w.call("POST", `${ASK}/${id}`, { result: "connected" }, SIG)).body, code).toMatchObject({ answer: "approved" });
    }
    // Not signed at all, and in the person's language.
    const s = services();
    const w = await world(s);
    const id = ((await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) })).body.ask as { id: string }).id;
    expect((await w.call("POST", `${ASK}/${id}`, { result: "connected" }, {})).body).toEqual({ error: WORDS.signMissing, code: "signature_missing" });
    // KIFF was asked how to go on with it, nothing signed, and its word stands beside the same code and words.
    s.signed = 403;
    s.signedCode = "signature_required";
    s.goOn = "ask";
    s.checks.length = 0;
    expect((await w.call("POST", `${ASK}/${id}`, { result: "connected" }, {})).body).toEqual({ error: WORDS.signMissing, code: "signature_missing", go_on: "ask" });
    expect(s.checks).toEqual([{ method: "POST", uri: `${ASK}/${id}`, body_sha256: createHash("sha256").update(JSON.stringify({ result: "connected" }), "utf8").digest("hex") }]);
    s.goOn = undefined;
    s.signed = 403;
    s.signedCode = "view_only";
    const pl = await w.call("POST", `${ASK}/${id}`, { result: "connected" }, { ...SIG, "accept-language": "pl" });
    expect(pl.body).toEqual({ error: approvalWords("pl").signViewOnly, code: "view_only" });
    // Said of this device, whichever it is: no language's line names a phone.
    for (const lang of ["en", "de", "fr", "es", "it", "pt", "nl", "pl"] as const) {
      const W = approvalWords(lang);
      for (const line of [W.signMissing, W.signInvalid, W.signViewOnly, W.signSession, W.signPasskey, W.signClock, W.signTaken, W.signUnchecked]) {
        expect(line, `${lang}: ${line}`).not.toMatch(/phone|telefon|teléfono|téléphone|telefono|telefoon|telemóvel|telefone|móvil|portable/i);
        expect(line.length, `${lang}: ${line}`).toBeGreaterThan(20);
      }
    }
  });

  it("the service is the truth: a reported success planque doesn't hold is failed, in tafs cloud's words", async () => {
    const s = services();
    const w = await asked(s);
    // Approved but never signed in: planque holds nothing (signed_in waits for the phone's confirm: the test above).
    s.grants = [grant({ status: "approved" })];
    const r = await w.report({ result: "connected" });
    expect(r.body).toMatchObject({ answer: `failed: ${WORDS.notConnected("Stripe", "approved")}`, note: WORDS.notConnected("Stripe", "approved") });
    expect(w.told()).toMatchObject({ answer: `failed: ${WORDS.notConnected("Stripe", "approved")}` });
  });

  it("words each note in the approving request's language, the reason Coach hears with it, and keeps the protocol's words", async () => {
    // On #716: "Your approval window has ended…" read English in a Polish chat.
    const PL = approvalWords("pl");
    const SIG = { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig", "accept-language": "pl-PL,pl;q=0.9" };
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ result: "sign_in_closed" }, PL.signInClosed],
      [{ result: "no_code" }, PL.noCode("Stripe")],
      [{ result: "not_connected", status: "needs_reconnect" }, PL.cameBack("Stripe", "needs_reconnect")],
      [{ result: "failed" }, PL.failed()],
    ];
    for (const [body, why] of cases) {
      const s = services();
      const w = await asked(s);
      s.grants = [grant({ status: "approved" })];
      const r = await w.report(body, SIG);
      expect(r.body).toMatchObject({ outcome: "answered", answer: `failed: ${why}`, note: why });
      expect(w.told()).toMatchObject({ answer: `failed: ${why}` });
    }
    expect(PL.cameBack("Stripe", "needs_reconnect")).toBe("Nie otworzyła się strona logowania Stripe, więc nic nie zostało połączone. Spróbuj ponownie.");
    expect(PL.failed()).toBe("Nie połączono: nie powiodło się");
    // A note on a tap, and a refusal's words, the same.
    const w = await world(services());
    const none = await w.call("POST", ASK, { grant: "g_9" }, { "accept-language": "pl" });
    expect(none.body).toMatchObject({ outcome: "answered", answer: `failed: ${PL.noGrant}`, note: PL.noGrant });
    const s = services();
    const w2 = await world(s);
    const r = await w2.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    const id = (r.body.ask as { id: string }).id;
    s.signedKey = "device";
    s.signedWindow = { id: "win_abcdefghijklmnopqrstuvwxyz", open: false };
    const ended = await w2.call("POST", `${ASK}/${id}`, { result: "connected" }, { ...SIG, "kiff-device-signature": "t=2026-10-16T12:00:30Z,v2=sig,w=win_abcdefghijklmnopqrstuvwxyz" });
    expect(ended.body).toEqual({ error: "Czas na zatwierdzenie minął. Nic nie zostało zatwierdzone; zatwierdź ponownie odciskiem palca.", code: "window_required" });
    // English is as it was: no Accept-Language, or an English one.
    // Never planque's status ("the connection is needs reconnect"): what happened, and what to do.
    expect(WORDS.notConnected("Stripe")).toBe("The sign-in at Stripe didn't finish, so nothing was connected. Try signing in again.");
    // Already signed in: no page opened because none was needed, and the actions come next (14 Nov: "came back signed in with no sign-in link").
    expect(WORDS.cameBack("Gmail", "signed_in")).toBe("You're already signed in to Gmail, so no sign-in page opened, and nothing new is connected yet. Its actions come next.");
    expect(WORDS.cameBack("Gmail", "listed")).toBe(WORDS.cameBack("Gmail", "signed_in"));
    for (const lang of ["en", "de", "fr", "es", "it", "pt", "nl", "pl"] as const) {
      const L = approvalWords(lang);
      for (const line of [L.cameBack("Gmail", "signed_in"), L.cameBack("Gmail", "approved"), L.notConnected("Gmail")]) {
        expect(line).toContain("Gmail");
        expect(line).not.toMatch(/signed_in|needs_reconnect|needs reconnect|approved|listed|\(/);
      }
    }
  });

  it("a connection that failed at the app tells Coach the reason whole and what's left to do, and the person one plain sentence", async () => {
    const plain = "The connection to Stripe didn't work, so nothing was connected. You can try again, or ask Coach why.";
    const reasons: Array<[string | undefined, string]> = [["invalid_grant (AADSTS65001)", "invalid_grant (AADSTS65001)."], ["the app refused it!", "the app refused it!"], [undefined, "the connection failed at the app."]];
    for (const [reason, said] of reasons) {
      // Whatever the device saw of it, a closed sign-in page included.
      for (const body of [{ result: "failed", why: "planque answered 409" }, { result: "sign_in_closed" }]) {
        const s = services();
        const w = await asked(s);
        s.grants = [grant({ status: "failed", ...(reason ? { reason } : {}) })];
        const heard = reason === undefined && "why" in body ? "planque answered 409." : said;
        const r = await w.report(body);
        expect(r.body).toMatchObject({ outcome: "answered", answer: `failed: ${heard} ${CONNECT_AGAIN}`, note: plain });
        expect(w.told()).toMatchObject({ answer: `failed: ${heard} ${CONNECT_AGAIN}` });
      }
    }
  });

  it("says a request that its person had said no to as a no, at Approve and at the report, and goes by planque's code alone", async () => {
    const no = `failed: ${SAID_NO}`;
    const said = grant({ status: "failed", failed_cause: "declined", reason: "declined: the owner said no to this request" });
    const s = services();
    s.grants = [said];
    const w = await world(s);
    const tapped = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    expect(tapped.body).toMatchObject({ outcome: "answered", answer: no, note: "Declined" });
    expect(w.told()).toMatchObject({ answer: no });
    for (const body of [{ result: "failed", why: "planque answered 409" }, { result: "sign_in_closed" }]) {
      const s = services();
      const w = await asked(s);
      s.grants = [said];
      expect((await w.report(body)).body).toMatchObject({ outcome: "answered", answer: no, note: "Declined" });
      expect(w.told()).toMatchObject({ answer: no });
    }
    // Every app reads it as the no it was, in the words it has for one.
    expect(settledApprovalAnswer(no)).toBe("declined");
    for (const lang of ["en", "de", "ja"] as const) expect(approvalAnswerWords({ type: "approval", answer: no, note: "kept" }, lang)).toBe(approvalWords(lang).declined);
    // Neither the reason's words nor a code it doesn't know makes one: those read as they did.
    for (const g of [{ reason: "declined: the owner said no to this request" }, { failed_cause: "timed_out", reason: "it ran out" }]) {
      const s = services();
      s.grants = [grant({ status: "failed", ...g })];
      const w = await world(s);
      const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
      expect(r.body).toMatchObject({ answer: `failed: ${g.reason}. ${CONNECT_AGAIN}`, note: "The connection to Stripe didn't work, so nothing was connected. You can try again, or ask Coach why." });
      expect(settledApprovalAnswer(r.body.answer)).toBe(r.body.answer);
    }
  });

  it("tells a connection that ended only once it was read, and never a list of planque's that failed", async () => {
    const over = `failed: the app refused it. ${CONNECT_AGAIN}`;
    const ended = grant({ status: "failed", reason: "the app refused it" });
    // Over for good, or still waiting: while the list fails nobody can say which, so the two are answered alike.
    for (const g of [ended, grant({ status: "pending" })]) {
      const s = services();
      const w = await world(s);
      s.grants = [g];
      s.grantsDown = 503;
      const drawn = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
      expect((drawn.body.components as Array<{ component: { id?: string }; answer?: unknown }>).find((c) => c.component.id === "a1")!.answer).toBeUndefined();
      const tapped = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
      expect(JSON.stringify(tapped.body)).not.toContain(CONNECT_AGAIN);
      expect(tapped.body.outcome).not.toBe("answered");
      expect(w.told()).toBeUndefined();
    }
    // Read by its tap once the list answers: over, with its reason.
    const s = services();
    s.grants = [ended];
    const w = await world(s);
    expect((await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) })).body).toMatchObject({ outcome: "answered", answer: over });
    // A report that met the failed list settles nothing: the ask waits, and the next one hears what planque holds.
    const t = services();
    const r = await asked(t);
    t.grants = [ended];
    t.grantsDown = 503;
    expect((await r.report({ result: "sign_in_closed" })).status).toBe(502);
    expect(r.told()).toBeUndefined();
    t.grantsDown = undefined;
    expect((await r.report({ result: "sign_in_closed" })).body).toMatchObject({ outcome: "answered", answer: over });
  });

  it("each failure the phone can report has tafs cloud's words, for Coach and for the card", async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ result: "sign_in_closed" }, WORDS.signInClosed],
      [{ result: "no_code" }, WORDS.noCode("Stripe")],
      [{ result: "not_connected", status: "approved" }, WORDS.cameBack("Stripe", "approved")],
      [{ result: "failed", why: "planque answered 502" }, WORDS.failed("planque answered 502")],
    ];
    for (const [body, why] of cases) {
      const s = services();
      const w = await asked(s);
      s.grants = [grant({ status: "approved" })];
      const r = await w.report(body);
      expect(r.body).toMatchObject({ outcome: "answered", answer: `failed: ${why}`, note: why });
      expect(w.told()).toMatchObject({ answer: `failed: ${why}` });
    }
  });

  it("a reported failure the service contradicts is approved: what planque holds is what happened", async () => {
    const s = services();
    const w = await asked(s);
    s.grants = [grant({ status: "connected" })];
    expect((await w.report({ result: "sign_in_closed" })).body).toMatchObject({ answer: "approved" });
  });

  it("the Cards: approved once KIFF holds the draft confirmed, failed with why otherwise", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await asked(s, { draft: "drf_1" }, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    const notYet = await w.report({ result: "failed", why: "a Card moved on" });
    // The draft still waits: the device's step didn't finish, which Coach hears as never a refusal.
    expect(notYet.body).toMatchObject({ answer: `failed: ${WORDS.cardsNotIssued("a Card moved on")}. ${NOT_FINISHED}`, note: WORDS.cardsNotIssued("a Card moved on") });
    expect((notYet.body as { note: string }).note).not.toContain("refused");
    const again = await asked(s, { draft: "drf_1" }, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    s.drafts.drf_1 = { status: "confirmed", version: "v3" };
    expect((await again.report({ result: "confirmed" })).body).toMatchObject({ answer: "approved" });
    expect(again.told()).toMatchObject({ answer: "approved" });
  });

  // On an Android phone, a fingerprint closed or timed out on the phone came back as the step's report, failed, and Coach told the
  // owner they had refused the rules. Only Decline refuses: a failed report over a draft that still waits says so to Coach,
  // and one over a draft no longer waiting (discarded, expired) is told as before, with nothing about waiting.
  it("tells Coach a failed report over a waiting Card draft is not a refusal, and the same draft can be approved again", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await asked(s, { draft: "drf_1" }, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    const closed = await w.report({ result: "failed", why: "The fingerprint was closed." });
    const answer = (closed.body as { answer: string }).answer;
    expect(answer.startsWith("failed: ")).toBe(true);
    expect(answer).toContain(`The fingerprint was closed. ${NOT_FINISHED}`);
    expect(answer).toContain("never that they refused or declined");
    expect(w.told()).toMatchObject({ answer });
    // Never read by the apps as declined, and never as Coach's re-ask for the rules.
    expect(settledApprovalAnswer(answer)).toBe(answer);
    expect(rulesFirstAnswer(answer)).toBe(false);
    // The same draft, a new approval: asked again, and approved once KIFF holds it confirmed.
    const again = await asked(s, { draft: "drf_1" }, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    s.drafts.drf_1 = { status: "confirmed", version: "v3" };
    expect((await again.report({ result: "confirmed" })).body).toMatchObject({ answer: "approved" });
    // A reason that ends in another script's full stop gets no second one.
    s.drafts.drf_3 = { status: "draft", version: "v1", agent_id: "refunds-x", cards: ONE_CARD };
    const ja = await asked(s, { draft: "drf_3" }, { grant: "g_1", draft: "drf_3", shown_draft: "v1" });
    expect((await ja.report({ result: "failed", why: "指紋の確認が閉じられました。" })).body).toMatchObject({ answer: expect.stringContaining(`閉じられました。 ${NOT_FINISHED}`) });
    // A draft that no longer waits: no word of waiting.
    s.drafts.drf_2 = { status: "draft", version: "v1", agent_id: "refunds-x", cards: ONE_CARD };
    const gone = await asked(s, { draft: "drf_2" }, { grant: "g_1", draft: "drf_2", shown_draft: "v1" });
    s.drafts.drf_2 = { status: "discarded", version: "v1", agent_id: "refunds-x", cards: ONE_CARD };
    expect((await gone.report({ result: "failed", why: "The fingerprint was closed." })).body).not.toMatchObject({ answer: expect.stringContaining(NOT_FINISHED) });
  });

  // Coach found something wrong after the owner approved the Card (a rule pointed at the wrong tool) and drafted another
  // over the same connection: doubled Cards, a third approval, and a taf that never started. Once a connection's Card is
  // approved in a conversation, no other draft over it is approved there; the same draft is still what it was, and
  // another conversation (a later Improve) is its own.
  it("never approves a second draft over a connection whose Card this conversation approved", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await asked(s, { draft: "drf_1" }, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    s.drafts.drf_1 = { status: "confirmed", version: "v3", agent_id: "refunds-x" };
    expect((await w.report({ result: "confirmed" })).body).toMatchObject({ answer: "approved" });

    // The re-draft, in the same conversation: refused, nothing to sign, and Coach hears why.
    s.drafts.drf_2 = { status: "draft", version: "v1", agent_id: "refunds-x", cards: ONE_CARD };
    w.agents.ask(w.stored, { type: "approval", id: "a2", grant: "g_1", draft: "drf_2" });
    const redraft = await w.call("POST", `/v1/tafs/${COACH}/components/a2/approval`, { grant: "g_1", draft: "drf_2", shown_draft: "v1" });
    expect(redraft.body).toMatchObject({ outcome: "answered" });
    expect(String(redraft.body.answer)).toContain("failed: Stripe's Card was approved earlier in this conversation (draft drf_1), so no second draft over it is approved here");
    // The approved draft itself is still what it was: already approved.
    w.agents.ask(w.stored, { type: "approval", id: "a3", grant: "g_1", draft: "drf_1" });
    const same = await w.call("POST", `/v1/tafs/${COACH}/components/a3/approval`, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    expect(String(same.body.answer)).toMatch(/^already approved/);

    // Another conversation (an Improve later) drafts over the connection as its own.
    const later = await w.agents.api.startRun("t_acme", COACH, "Change Refunds", ANA);
    const laterRun = w.agents.runs.find((r) => r.id === later.id)!;
    w.agents.ask(laterRun, { type: "approval", id: "b1", grant: "g_1", draft: "drf_2" });
    const improve = await w.call("POST", `/v1/tafs/${COACH}/components/b1/approval`, { grant: "g_1", draft: "drf_2", shown_draft: "v1", session: later.session });
    expect(improve.body).toMatchObject({ outcome: "sign", ask: { step: "cards", kiff: { draft: "drf_2" } } });
  });

  it("an ask is taken once: two signed reports that arrive together settle it once, and Coach hears once", async () => {
    const s = services();
    const w = await asked(s);
    s.grants = [grant({ status: "connected" })];
    const [a, b] = await Promise.all([w.report({ result: "connected" }), w.report({ result: "connected" })]);
    expect([a.status, b.status].sort()).toEqual([200, 404]);
    expect(w.told()).toMatchObject({ answer: "approved" });
    expect(w.agents.calls.filter((c) => c.startsWith("answerCard")).length).toBe(1);
  });

  it("another account's session can't report on this account's ask, even with a card and ask id of the same name", async () => {
    const s = services();
    const w = await asked(s);
    s.grants = [grant({ status: "connected" })];
    const r = await w.call("POST", `${ASK}/${w.id}`, { result: "connected" }, { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" }, undefined, "bo");
    expect(r.status).toBe(404);
    expect(w.told()).toBeUndefined();
    expect(w.boTold()).toBeUndefined();
    expect(s.checks).toEqual([]);
    // Ana's ask still waits for Ana.
    expect((await w.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
  });

  it("an ask lapses: a report after its time finds nothing waiting", async () => {
    const s = services();
    const w = await asked(s);
    s.grants = [grant({ status: "connected" })];
    w.at(new Date(NOW.getTime() + ASK_KEPT_MS + 1000));
    expect((await w.report({ result: "connected" })).status).toBe(404);
    expect(w.told()).toBeUndefined();
    // A lapsed ask is never a refusal: the card still waits, Approve asks again, and that one approves.
    s.grants = [grant()];
    const again = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    expect(again.body).toMatchObject({ outcome: "sign", ask: { step: "connect" } });
    const id = (again.body.ask as { id: string }).id;
    s.grants = [grant({ status: "connected" })];
    expect((await w.call("POST", `${ASK}/${id}`, { result: "connected" }, { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" })).body).toMatchObject({ answer: "approved" });
    expect(w.told()).toMatchObject({ answer: "approved" });
  });

  it("refuses a report that says nothing tafs cloud takes, and the ask still waits for one that does", async () => {
    const s = services();
    const w = await asked(s);
    // An app that sends what it saw on screen ("cancelled") instead of a result: refused, and Coach hears nothing.
    expect((await w.report({ result: "maybe" })).status).toBe(400);
    expect((await w.report({ result: "cancelled" })).status).toBe(400);
    expect((await w.report({})).status).toBe(400);
    expect(w.told()).toBeUndefined();
    s.grants = [grant({ status: "connected" })];
    expect((await w.report({ result: "connected" })).body).toMatchObject({ answer: "approved" });
  });
});

describe("the approval window (kiff/tafs#494): which key an ask takes, and the report's check of it", () => {
  const SIG = { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" };
  const WIN = { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v2=sig,w=win_abcdefghijklmnopqrstuvwxyz" };

  it("says the key: connecting an app is a tap inside a window; a draft takes the fingerprint unless KIFF says it widens nothing", async () => {
    const s = services();
    const w = await world(s);
    const connect = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    expect(connect.body).toMatchObject({ outcome: "sign", ask: { step: "connect", key: "window" } });
    s.grants = [grant({ status: "connected" })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const cards = await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    expect(cards.body).toMatchObject({ outcome: "sign", ask: { step: "cards", key: "critical" } });
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", confirm_key: "window", cards: ONE_CARD };
    const routine = await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    expect(routine.body).toMatchObject({ outcome: "sign", ask: { step: "cards", key: "window" } });
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", confirm_key: "critical", cards: ONE_CARD };
    const widening = await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    expect(widening.body).toMatchObject({ outcome: "sign", ask: { step: "cards", key: "critical" } });
  });

  it("takes a critical ask's report signed by the device key outside a window, as every app does, and refuses one signed inside a window", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await world(s, { draft: "drf_1" });
    const r = await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    const id = (r.body.ask as { id: string }).id;
    // The phone took the window path for a critical call: refused, with the code and the words, and the ask stays.
    s.signedKey = "device";
    s.signedWindow = { id: "win_abcdefghijklmnopqrstuvwxyz", open: true };
    const refused = await w.call("POST", `${ASK}/${id}`, { result: "confirmed" }, WIN);
    expect(refused.status).toBe(403);
    expect(refused.body).toEqual({ error: WORDS.criticalKey, code: "critical_key_required" });
    expect(w.told()).toBeUndefined();
    // The report as the apps sign it (the device key, v1): the fingerprint went on KIFF's confirm, and the
    // draft confirmed is the proof (the apps installed today).
    s.signedWindow = undefined;
    s.drafts.drf_1 = { status: "confirmed", version: "v3", agent_id: "refunds-x" };
    expect((await w.call("POST", `${ASK}/${id}`, { result: "confirmed" }, SIG)).body).toMatchObject({ answer: "approved" });
    // Settled, a second report of it is held to the same key: one signed inside a window is refused, and only one signed
    // as the critical ask needs hears its outcome again. Coach heard it once.
    s.signedWindow = { id: "win_abcdefghijklmnopqrstuvwxyz", open: true };
    const windowed = await w.call("POST", `${ASK}/${id}`, { result: "confirmed" }, WIN);
    expect([windowed.status, windowed.body.code, windowed.body.answer]).toEqual([403, "critical_key_required", undefined]);
    s.signedWindow = undefined;
    expect((await w.call("POST", `${ASK}/${id}`, { result: "confirmed" }, SIG)).body).toMatchObject({ outcome: "answered", answer: "approved" });
    expect(w.agents.calls.filter((c) => c.startsWith("answerCard")).length).toBe(1);
  });

  // A computer approves with its passkey (KIFF-Passkey-Assertion), never a device key (16 Nov): tafs cloud
  // sent KIFF only `signature`, so every computer's report was refused. KIFF takes `passkey` in its place, one of the two.
  it("checks a computer's passkey with KIFF in place of a signature, refuses both at once, and says KIFF's refusals in tafs cloud's words", async () => {
    const PASSKEY = { "kiff-passkey-assertion": "t=2026-10-16T12:00:30Z,a=assertion" };
    const s = services();
    const w = await world(s);
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    const id = (r.body.ask as { id: string }).id;
    s.grants = [grant({ status: "connected" })];
    // Both at once: refused before KIFF is asked, and nothing is settled.
    const both = await w.call("POST", `${ASK}/${id}`, { result: "connected" }, { ...SIG, ...PASSKEY });
    expect(both.status).toBe(400);
    expect(both.body).toEqual({ error: WORDS.signBoth, code: "signature_twice" });
    expect(s.checks).toEqual([]);
    // A session that doesn't approve with a passkey: KIFF's code, in tafs cloud's words.
    s.signed = 403;
    s.signedCode = "passkey_not_this_session";
    const session = await w.call("POST", `${ASK}/${id}`, { result: "connected" }, PASSKEY);
    expect(session.status).toBe(403);
    expect(session.body).toEqual({ error: WORDS.signPasskey, code: "passkey_not_this_session" });
    // The same assertion again: KIFF takes each once.
    s.signed = 409;
    expect((await w.call("POST", `${ASK}/${id}`, { result: "connected" }, PASSKEY)).body).toEqual({ error: WORDS.signTaken, code: "signature_taken" });
    // The passkey KIFF checks: sent as `passkey`, as it came, with no `signature`; KIFF answers it as the approval key.
    s.signed = true;
    s.signedKey = "critical";
    expect((await w.call("POST", `${ASK}/${id}`, { result: "connected" }, PASSKEY)).body).toMatchObject({ answer: "approved" });
    expect(s.checks.at(-1)).toEqual({ method: "POST", uri: `${ASK}/${id}`, body_sha256: createHash("sha256").update(JSON.stringify({ result: "connected" })).digest("hex"), passkey: PASSKEY["kiff-passkey-assertion"] });
  });

  it("takes a routine ask signed inside an open window, and refuses one whose window has ended", async () => {
    const s = services();
    const w = await world(s);
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    const id = (r.body.ask as { id: string }).id;
    s.grants = [grant({ status: "connected" })];
    s.signedKey = "device";
    s.signedWindow = { id: "win_abcdefghijklmnopqrstuvwxyz", open: false };
    const ended = await w.call("POST", `${ASK}/${id}`, { result: "connected" }, WIN);
    expect(ended.status).toBe(403);
    expect(ended.body).toEqual({ error: WORDS.windowClosed, code: "window_required" });
    s.signedWindow = { id: "win_abcdefghijklmnopqrstuvwxyz", open: true };
    expect((await w.call("POST", `${ASK}/${id}`, { result: "connected" }, WIN)).body).toMatchObject({ answer: "approved" });
    // A KIFF from before the window says no key: taken as today.
    const s2 = services();
    const w2 = await world(s2);
    const r2 = await w2.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    s2.grants = [grant({ status: "connected" })];
    expect((await w2.call("POST", `${ASK}/${(r2.body.ask as { id: string }).id}`, { result: "connected" }, SIG)).body).toMatchObject({ answer: "approved" });
  });
});

describe("one signature for a connection's added tools and its Card (tools_and_cards, docs/secure-connection.md)", () => {
  const SIGNED = { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" };
  // A connected grant whose new tools wait for their approval: what it had before is in connected.
  const adding = (over: Record<string, unknown> = {}) => grant({ status: "pending", connected: [{ tool: "list_charges" }], ...over });

  async function addWorld(can = ["tools_and_cards"]) {
    const s = services();
    s.grants = [adding()];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await world(s, { draft: "drf_1" });
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(adding().request), draft: "drf_1", shown_draft: "v3", can });
    return { s, w, r };
  }

  // With no setting in front of it, the step's own guards are all that keep it to a pending addition with a draft beside it.
  it("never offers one signature for added tools with no draft to sign beside them", () => {
    const g = adding() as unknown as ApprovalGrant;
    expect(stepFor(g, { can: ["tools_and_cards"] })).toBe("connect");
    expect(stepFor(g, { draft: "drf_1", can: ["tools_and_cards"] })).toBe("tools_and_cards");
  });

  it("never offers it for a grant that isn't pending: an addition already answered, or one only listed", () => {
    for (const status of ["connected", "listed", "approved"]) {
      const g = adding({ status }) as unknown as ApprovalGrant;
      expect(stepFor(g, { draft: "drf_1", can: ["tools_and_cards"] }), status).not.toBe("tools_and_cards");
    }
    expect(stepFor(adding() as unknown as ApprovalGrant, { draft: "drf_1", can: ["tools_and_cards"] })).toBe("tools_and_cards");
  });

  it("asks the addition's approve and the Card's confirm as one signature, behind the fingerprint", async () => {
    const { r, w } = await addWorld();
    expect(r.body).toMatchObject({
      outcome: "sign",
      ask: { step: "tools_and_cards", scheme: "kiff.requests.v1", message: "", key: "critical", planque: { grant: "g_1", body: { digest: adding().digest } }, kiff: { draft: "drf_1", version: "v3" } },
    });
    expect(w.told()).toBeUndefined();
  });

  it("keeps the two steps for an app that can't sign it, a first connection, or a card without a draft", async () => {
    expect((await addWorld([])).r.body).toMatchObject({ ask: { step: "connect" } });
    const s = services();
    // A first connection (nothing connected before): its tools come with the sign-in, so the two steps.
    s.grants = [grant()];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await world(s, { draft: "drf_1" });
    expect((await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request), draft: "drf_1", shown_draft: "v3", can: ["tools_and_cards"] })).body).toMatchObject({ ask: { step: "connect" } });
    // No draft on the card: the addition alone.
    s.grants = [adding()];
    expect((await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(adding().request), can: ["tools_and_cards"] })).body).toMatchObject({ ask: { step: "connect" } });
  });

  it("answers approved only when the tools are in and the Card is issued, and says which half didn't", async () => {
    const both = await addWorld();
    both.s.grants = [adding({ status: "connected" })];
    both.s.drafts.drf_1 = { status: "confirmed", version: "v3", agent_id: "refunds-x" };
    expect((await both.w.call("POST", `${ASK}/${(both.r.body.ask as { id: string }).id}`, { result: "confirmed" }, SIGNED)).body).toMatchObject({ answer: "approved" });
    const half = await addWorld();
    half.s.grants = [adding({ status: "connected" })];
    const r = await half.w.call("POST", `${ASK}/${(half.r.body.ask as { id: string }).id}`, { result: "failed", why: "the confirm wasn't answered" }, SIGNED);
    expect(r.body.answer).toMatch(/^failed: Stripe is connected; /);
    const none = await addWorld();
    const r2 = await none.w.call("POST", `${ASK}/${(none.r.body.ask as { id: string }).id}`, { result: "failed", why: "the approve was refused" }, SIGNED);
    expect(r2.body.answer).toMatch(/^failed: /);
    expect(r2.body.answer).not.toMatch(/is connected/);
  });
});

// First tools whose sign-in planque doesn't hold yet (or that aren't declared in KIFF) can't go with the Card, so
// the combined step isn't offered: the card's connection is signed alone. Coach was told "approved" for the whole card, handed over a taf whose Card was
// never signed, and the hand-over waited for a confirm nothing asked for (13 Nov).
describe("a card with a grant and a draft, signed as the connection alone", () => {
  const SIGNED = { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" };

  async function reused(draft: Services["drafts"][string] = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD }) {
    const s = services();
    // Its first tools asked, nothing connected before them, and no sign-in held to approve them on.
    s.grants = [grant({ status: "pending" })];
    s.drafts.drf_1 = draft;
    const w = await world(s, { draft: "drf_1" });
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request), draft: "drf_1", shown_draft: "v3", can: ["tools_and_cards"] });
    return { s, w, r };
  }

  it("never reads as a failure when it worked by design: the card's words say it's connected and the Card is next, in the person's language", () => {
    expect(approvalAnswerWords({ type: "approval", answer: "failed: Gmail is connected; its Card is next: show the approval again for its Card alone" }, "en")).toBe("Gmail is connected. Next, its Card.");
    expect(approvalAnswerWords({ type: "approval", answer: "failed: Gmail is connected; its Card is next: show the approval again for its Card alone" }, "fr")).toBe("Gmail est connecté. Ensuite, la Card.");
    // A real failure still says so, in owner words: the reason after "failed: " is written for Coach, never shown (21 Nov,
    // the owner on the emulator read "Show the rules again as a new notice…"). With the owner's note, that's shown.
    expect(approvalAnswerWords({ type: "approval", answer: "failed: Gmail is connected; KIFF didn't issue the taf's Cards: the draft is revoked; show the approval again for its Card alone" }, "en"))
      .toBe("Approve · it didn't go through");
    expect(approvalAnswerWords({ type: "approval", answer: "failed: draft it again over the taf's connected tools only", note: "Nothing was approved. Coach drafts it again." }, "en"))
      .toBe("Approve · it didn't go through: Nothing was approved. Coach drafts it again.");
    expect(approvalAnswerWords({ type: "approval", answer: "failed: draft it again" }, "fr")).toBe("Approuver · cela n'a pas abouti");
  });

  // 1 Jan: a card that holds its taf, sent back to Coach as it was shown, before anybody pressed it, was struck through on every
  // app as "Approve · it didn't go through": an Approve nobody gave. It's a re-ask, as the settled answer says. The same answer
  // comes after a yes that made nothing (madeAnswer), so its line is true in both: it went back, and nothing was set up from it.
  // One with a note of tafs cloud's beside it keeps that note, as before.
  it("says a card sent back to be put right went back and set nothing up, before a press and after a yes alike, never that an Approve didn't go through", () => {
    const back = "failed: Fix this and show the approval again, with a new draft: disclose doesn't name send_mail";
    expect(approvalAnswerWords({ type: "approval", answer: back }, "en")).toBe("This card went back to Coach to be put right. Nothing was set up from it.");
    expect(settledApprovalAnswer(back)).toBe("asked again");
    for (const lang of ["fr", "es", "ja", "pt-BR"] as const) {
      const said = approvalAnswerWords({ type: "approval", answer: back }, lang);
      expect(said, lang).toBe(wordsIn(lang).approval_put_right);
      expect(said, lang).not.toMatch(/·/);
    }
    // After a yes that made nothing, the made card's answer carries the same fix: the same line, and the same settled answer.
    for (const lang of ["en", "de", "ja"] as const) expect(madeAnswer({ failed: back.slice("failed: ".length) }, lang), lang).toEqual({ answer: "asked again", words: wordsIn(lang).approval_put_right });
    // Any other failure after a yes still says that it didn't go through.
    expect(madeAnswer({ failed: "KIFF didn't issue the taf's Cards" }, "en")).toEqual({ answer: "failed: KIFF didn't issue the taf's Cards", words: "Approve · it didn't go through" });
    // With tafs cloud's own note beside it (an app that changed, after a yes), the note is still what's read.
    expect(approvalAnswerWords({ type: "approval", answer: back, note: "Outlook changed since you read it, so it isn't connected. Coach shows it again." }, "en"))
      .toBe("Approve · it didn't go through: Outlook changed since you read it, so it isn't connected. Coach shows it again.");
  });

  // The owner's Reject read "Approved · signed in to Stripe" on Windows (17 Nov): an app read anything that wasn't the
  // English "Declined" as approved. tafs cloud sends the answer settled, in no language, so every app maps the same values.
  it("settles an approval card's answer for the apps: approved, connected, declined or failed, nothing else", () => {
    const next = "failed: Gmail is connected; its Card is next: show the approval again for its Card alone";
    expect(settledApprovalAnswer("approved")).toBe("approved");
    expect(settledApprovalAnswer("declined")).toBe("declined");
    // 24 Dec: a yes given a second ago read "Already approved". Which of two reports came first is Coach's to know: for the person
    // it's one yes, and the card says so.
    for (const stands of ["already approved: Stripe is connected and its Card is confirmed", "already approved"]) {
      expect(settledApprovalAnswer(stands)).toBe("approved");
      expect(approvalAnswerWords({ type: "approval", answer: stands }, "en")).toBe("Approved");
    }
    expect(settledApprovalAnswer(next)).toBe("connected");
    const failed = "failed: Gmail is connected; KIFF didn't issue the taf's Cards: the draft is revoked; show the approval again for its Card alone";
    expect(settledApprovalAnswer(failed)).toBe(failed);
    expect(settledApprovalAnswer("failed: planque answered 409")).toBe("failed: planque answered 409");
    // Signed in, its tools next: a line of its own in every app, neither approved nor failed.
    expect(settledApprovalAnswer(NEXT)).toBe("asked again");
    expect(approvalAnswerWords({ type: "approval", answer: NEXT }, "en")).toBe("You're signed in to Stripe. Next, what may be done there.");
    expect(approvalAnswerWords({ type: "approval", answer: NEXT, note: "kept" }, "en")).toBe("kept");
    // A reason that only speaks of it isn't it.
    expect(settledApprovalAnswer(`failed: ${TOOLS_NEXT} And more`)).toBe(`failed: ${TOOLS_NEXT} And more`);
    // Anything else is nothing: the apps read it as not approved.
    for (const other of [undefined, null, 3, "", "Approved", "approve", "approvedish", "signed in", "Declined"]) expect(settledApprovalAnswer(other)).toBeUndefined();
  });

  // 17 Dec, the desk account: one tap connected Outlook and confirmed its Card, but the connect's report was read before KIFF
  // issued the Card, so Coach heard "its Card is next" and the owner read "it didn't go through". A draft still a draft is
  // read again, and a Card the same tap issued is approved.
  it("reads a draft still a draft again before saying its Card is next, so a Card the same tap issued is approved", async () => {
    const { s, w, r } = await reused({ status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD });
    s.grants = [grant({ status: "connected" })];
    let waits = 0;
    (s as { onWait?: () => void }).onWait = () => { waits++; s.drafts.drf_1 = { status: "confirmed", version: "v3", agent_id: "refunds-x", cards: ONE_CARD }; };
    const rep = await w.call("POST", `${ASK}/${(r.body.ask as { id: string }).id}`, { result: "connected" }, SIGNED);
    expect(rep.body.answer).toBe("approved");
    expect(waits).toBe(1);
  });

  it("says it didn't go through when the Card isn't the draft the card showed, or isn't a draft any more", async () => {
    for (const draft of [{ status: "draft", version: "v4", agent_id: "refunds-x", cards: ONE_CARD }, { status: "revoked", version: "v3", agent_id: "refunds-x", cards: ONE_CARD }]) {
      const { s, w, r } = await reused(draft as Services["drafts"][string]);
      s.grants = [grant({ status: "connected" })];
      const rep = await w.call("POST", `${ASK}/${(r.body.ask as { id: string }).id}`, { result: "connected" }, SIGNED);
      expect(String(rep.body.answer), draft.status + draft.version).toMatch(/^failed: Stripe is connected; KIFF didn't issue the taf's Cards: /);
    }
  });

  it("signs the connection alone, then tells Coach the Card isn't approved, and the next card asks the Card with its limits", async () => {
    const { s, w, r } = await reused();
    expect(r.body).toMatchObject({ outcome: "sign", ask: { step: "connect" } });
    expect(r.body.ask).not.toHaveProperty("kiff");
    // The phone's approve went through: Gmail is connected, the draft is still a draft.
    s.grants = [grant({ status: "connected" })];
    const rep = await w.call("POST", `${ASK}/${(r.body.ask as { id: string }).id}`, { result: "connected" }, SIGNED);
    // By design, the Card next: Coach shows it again alone, and the person never reads it as a failure.
    expect(rep.body.answer).toBe("failed: Stripe is connected; its Card is next: show the approval again for its Card alone");
    expect(rep.body.note).toBe("Stripe is connected. Next, its Card.");
    expect(w.told()?.answer).toBe(rep.body.answer);
    expect(w.stored.status).toBe("RUNNING");
    // Coach shows the approval again: the connection is in, so the Card alone, under the fingerprint.
    w.agents.ask(w.stored, { type: "approval", id: "a2", grant: "g_1", draft: "drf_1" });
    const ASK2 = `/v1/tafs/${COACH}/components/a2/approval`;
    const again = await w.call("POST", ASK2, { grant: "g_1", shown_digest: grant().digest, draft: "drf_1", shown_draft: "v3" });
    expect(again.body).toMatchObject({ outcome: "sign", ask: { step: "cards", key: "critical", kiff: { draft: "drf_1", version: "v3" } } });
    s.drafts.drf_1 = { status: "confirmed", version: "v3", agent_id: "refunds-x" };
    const done = await w.call("POST", `${ASK2}/${(again.body.ask as { id: string }).id}`, { result: "confirmed" }, SIGNED);
    expect(done.body.answer).toBe("approved");
    const a2 = (w.stored.requirements ?? []).find((q) => (q.input as { id?: string }).id === "a2")?.result as { answer?: unknown };
    expect(a2.answer).toBe("approved");
  });

  it("is approved when the draft is issued at the version shown, and never for another version or a draft that's gone", async () => {
    const ok = await reused({ status: "confirmed", version: "v3", agent_id: "refunds-x" });
    ok.s.grants = [grant({ status: "connected" })];
    expect((await ok.w.call("POST", `${ASK}/${(ok.r.body.ask as { id: string }).id}`, { result: "connected" }, SIGNED)).body.answer).toBe("approved");
    const other = await reused();
    other.s.grants = [grant({ status: "connected" })];
    other.s.drafts.drf_1 = { status: "confirmed", version: "v4", agent_id: "refunds-x" };
    const r = await other.w.call("POST", `${ASK}/${(other.r.body.ask as { id: string }).id}`, { result: "connected" }, SIGNED);
    expect(r.body.answer).toMatch(/^failed: Stripe is connected; KIFF didn't issue the taf's Cards: What you're asked to approve changed/);
    const gone = await reused();
    gone.s.grants = [grant({ status: "connected" })];
    delete gone.s.drafts.drf_1;
    const g = await gone.w.call("POST", `${ASK}/${(gone.r.body.ask as { id: string }).id}`, { result: "connected" }, SIGNED);
    expect(g.body.answer).toMatch(/^failed: Stripe is connected; KIFF didn't issue the taf's Cards: KIFF has no such draft/);
    // No code of KIFF's or kiff/agents' reaches Coach or the owner.
    for (const said of [r.body, g.body]) expect(JSON.stringify(said)).not.toMatch(/draft_not_ready|_not_|drf_/);
  });

  it("a card with no draft is approved on its connection, as before", async () => {
    const s = services();
    s.grants = [grant()];
    const w = await world(s);
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    s.grants = [grant({ status: "connected" })];
    expect((await w.call("POST", `${ASK}/${(r.body.ask as { id: string }).id}`, { result: "connected" }, SIGNED)).body.answer).toBe("approved");
  });
});

// A sign-in planque already holds, reused for another taf: its first tools are declared in KIFF while they wait, and
// approving them connects at once, with no sign-in between. So they go with the Card under one fingerprint.
describe("a held sign-in's first tools and the Card, under one fingerprint", () => {
  const SIGNED = { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" };
  const held = (over: Record<string, unknown> = {}) => grant({ status: "pending", signed_in: true, declared: true, ...over });

  async function heldWorld(g = held(), can = ["tools_and_cards", "signs"]) {
    const s = services();
    s.grants = [g];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await world(s, { draft: "drf_1" });
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: g.digest, draft: "drf_1", shown_draft: "v3", can });
    return { s, w, r };
  }

  it("asks the tools and the Card as one signature, marks the card so, and is approved once both hold", async () => {
    const { s, w, r } = await heldWorld();
    expect(r.body).toMatchObject({ outcome: "sign", ask: { step: "tools_and_cards", scheme: "kiff.requests.v1", key: "critical", kiff: { draft: "drf_1", version: "v3" } } });
    const chat = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=tools_and_cards,signs");
    expect((chat.body.components as Array<{ component: { id?: string; signs?: unknown } }>).find((c) => c.component.id === "a1")?.component.signs).toEqual({ card: true, takes: "fingerprint" });
    s.grants = [held({ status: "connected" })];
    s.drafts.drf_1 = { status: "confirmed", version: "v3", agent_id: "refunds-x" };
    const rep = await w.call("POST", `${ASK}/${(r.body.ask as { id: string }).id}`, { result: "confirmed" }, SIGNED);
    expect(rep.body.answer).toBe("approved");
    expect(w.told()?.answer).toBe("approved");
  });

  it("says which half didn't hold, so nothing is approved unsigned", async () => {
    const { s, w, r } = await heldWorld();
    s.grants = [held({ status: "connected" })];
    const rep = await w.call("POST", `${ASK}/${(r.body.ask as { id: string }).id}`, { result: "failed", why: "the confirm wasn't answered" }, SIGNED);
    expect(rep.body.answer).toMatch(/^failed: Stripe is connected; /);
  });

  it("keeps the two steps when the tools aren't declared, the sign-in isn't held, or the phone can't", async () => {
    expect((await heldWorld(held({ declared: false }))).r.body).toMatchObject({ ask: { step: "connect" } });
    expect((await heldWorld(held({ signed_in: false }))).r.body).toMatchObject({ ask: { step: "connect" } });
    expect((await heldWorld(held(), [])).r.body).toMatchObject({ ask: { step: "connect" } });
  });

  // A phone that signs both but draws the Card only for a connected grant (builds already in people's hands) would
  // sign this Card without its limits on screen: the new path is only for one that draws by the mark (can: signs).
  it("is offered only to a phone that draws the card by its mark", async () => {
    const old = await heldWorld(held(), ["tools_and_cards"]);
    expect(old.r.body).toMatchObject({ ask: { step: "connect" } });
    const chat = await old.w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=tools_and_cards");
    expect((chat.body.components as Array<{ component: { id?: string; signs?: unknown } }>).find((c) => c.component.id === "a1")?.component.signs)
      .toEqual({ card: false, words: "Its Card: you approve it next", takes: "tap" });
    // Added tools on a connected app are as before: a phone that signs both takes them with the Card.
    const added = await heldWorld(grant({ status: "pending", connected: [{ tool: "list_charges" }] }), ["tools_and_cards"]);
    expect(added.r.body).toMatchObject({ ask: { step: "tools_and_cards" } });
  });
});

// What the fingerprint signs is on the card before Approve (signs), from decide's own rule: the apps can't know the
// step before the tap, and a card that signs the connection alone must never draw the Card as being signed.
describe("each waiting approval card says what its fingerprint signs", () => {
  const CHAT = `/v1/tafs/${COACH}/conversation`;
  const signs = async (w: Awaited<ReturnType<typeof world>>, query?: string, headers: Record<string, string> = {}) => {
    const r = await w.call("GET", CHAT, undefined, headers, query);
    expect(r.status).toBe(200);
    return ((r.body.components as Array<{ component: { id?: string; signs?: unknown } }>).find((c) => c.component.id === "a1"))?.component.signs;
  };

  it("marks the Card signed or next exactly as decide then asks, for each kind of grant", async () => {
    const s = services();
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await world(s, { draft: "drf_1" });
    // First tools with no held sign-in: the connection alone, the Card next.
    s.grants = [grant({ status: "pending" })];
    expect(await signs(w, "can=tools_and_cards")).toEqual({ card: false, words: "Its Card: you approve it next", takes: "tap" });
    const asked = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request), draft: "drf_1", shown_draft: "v3", can: ["tools_and_cards"] });
    expect(asked.body).toMatchObject({ ask: { step: "connect" } });
    // Added tools on a connected app, with a phone that can sign both: the Card is signed now.
    const adding = grant({ status: "pending", connected: [{ tool: "list_charges" }] });
    s.grants = [adding];
    expect(await signs(w, "can=tools_and_cards")).toEqual({ card: true, takes: "fingerprint" });
    // The same, from a phone that can't: the connection alone.
    expect(await signs(w)).toEqual({ card: false, words: "Its Card: you approve it next", takes: "tap" });
    // Connected already: the card signs the Card.
    s.grants = [grant({ status: "connected" })];
    expect(await signs(w)).toEqual({ card: true, takes: "fingerprint" });
    // An app nobody signed in to, whose sign-in gives nothing by itself: the card says that the tap is enough.
    s.grants = [grant({ sign_in_tap: true })];
    expect(await signs(w)).toEqual({ card: false, words: "Its Card: you approve it next", takes: "tap", sign_in: "tap" });
  });

  it("says it in the reader's language, and an app's first connection says it before its draft exists", async () => {
    const s = services();
    s.grants = [grant({ status: "pending" })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const fr = await world(s, { draft: "drf_1" });
    expect(await signs(fr, undefined, { "accept-language": "fr" })).toEqual({ card: false, words: "Sa Card : vous l'approuvez ensuite", takes: "tap" });
    // The first sign-in's card, before its tools: no draft can exist yet, and a Card always follows.
    const first = await world(s);
    expect(await signs(first)).toEqual({ card: false, words: "Its Card: you approve it next", takes: "tap" });
    expect(await signs(first, undefined, { "accept-language": "de" })).toEqual({ card: false, words: "Seine Card: Du genehmigst sie als Nächstes", takes: "tap" });
    // A sign-in again keeps the Card in force, and tools added to a connected app with no draft name no Card: no words.
    s.grants = [grant({ status: "needs_reconnect" })];
    expect(await signs(first)).toEqual({ card: false, takes: "tap" });
    s.grants = [grant({ status: "pending", connected: [{ tool: "list_charges" }] })];
    expect(await signs(first)).toEqual({ card: false, takes: "tap" });
  });

  // A card whose Approve signs nothing (decide answers it) never lets an app name the fingerprint over it: unmarked,
  // such a card drew "Approve with your fingerprint", and the tap answered "Approved" with no prompt.
  it("marks a card whose Approve signs nothing, as decide then answers it", async () => {
    // Connected with no draft (already approved, or nothing new), signed in with its tools waiting for their own
    // approval (already approved), or past approving: each answered with nothing signed.
    for (const status of ["connected", "listed", "revoked"]) {
      const s = services();
      s.grants = [grant({ status })];
      const w = await world(s);
      expect(await signs(w)).toEqual({ card: false, takes: "none" });
      expect((await w.call("POST", ASK, { grant: "g_1", shown_digest: s.grants[0].digest })).body).toMatchObject({ outcome: "answered" });
    }
    // Anything Approve does sign keeps its mark.
    const s = services();
    s.grants = [grant({ status: "pending" })];
    expect(await signs(await world(s))).toMatchObject({ takes: "tap" });
  });

  // Invariant: a waiting card has its Approve however long planque takes to list a person's connections
  // Category: reliability
  // Attack: a person with forty apps, whose list comes after the 1.5 s a chat's read waits for it, or never
  // Refused: the card is marked from its own connection, read by its id as it stands, and from nothing kept
  it("marks a connection's card from that connection alone when planque's list is late", async () => {
    const s = services();
    s.grants = [grant({ status: "pending" })];
    s.grantsDelayMs = 4000;
    const w = await world(s);
    expect(await signs(w)).toEqual({ card: false, words: "Its Card: you approve it next", takes: "tap" });
    expect(s.readByID).toEqual(["g_1"]);
    // As it stands now, and never as an earlier read had it.
    s.grants = [grant({ status: "connected" })];
    expect(await signs(w)).toEqual({ card: false, takes: "none" });
    // It can't be read either: the card says so, and never that this device can't approve.
    for (const how of [{ status: 502 }, { status: 404 }, { ms: 4000 }]) {
      s.grantsByID = { g_1: how };
      expect(await signs(w)).toEqual({ card: false, takes: "none", words: en.approval_cards_unread });
    }
    expect(w.told()).toBeUndefined();
  }, 40_000);

  it("with the list late, a card that names its draft alone isn't named for one app while its Card holds another's tools", async () => {
    const s = services();
    const of = (id: string, status: string, tool: string) => ({ ...grant({ status }, { tools: [{ tool, name: tool }] }), id });
    s.grants = [of("g_1", "connected", "refund_k3f9"), of("g_0", "pending", "send_mail_k9")];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [{ grants: [{ action: "refund_k3f9" }, { action: "send_mail_k9" }], on_exceed: "owner", aggregates: ASKS_EACH }] };
    const w = await world(s, { grant: undefined, draft: "drf_1" });
    w.agents.show(w.stored, { type: "sign_in", id: "s1", grant: "g_1" });
    const card = async () => ((await w.call("GET", CHAT, undefined)).body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === "a1")!.component;
    s.grantsDelayMs = 4000;
    const late = await card();
    expect(s.readByID).toEqual(["g_1"]);
    expect(late).not.toHaveProperty("grant");
    expect(late.signs).toEqual({ card: false, takes: "none", words: en.approval_cards_unread });
    expect(w.told()).toBeUndefined();
    // Every tool on it is that app's: it's named for it.
    s.drafts.drf_1 = { status: "draft", version: "v4", agent_id: "refunds-x", cards: [{ grants: [{ action: "refund_k3f9" }], on_exceed: "owner", aggregates: ASKS_EACH }] };
    expect(await card()).toMatchObject({ grant: "g_1", signs: { card: true } });
    s.grantsDelayMs = 0;
    expect(await card()).toMatchObject({ grant: "g_0" });
  }, 20_000);

  // A request that ended is one state and one that couldn't be read is another: the card says which, on a device with no Approve too.
  describe("a card whose request ended", () => {
    const AT = "2026-12-28T13:05:00.000Z";
    const NO_PROOF = { "planque-device-signature": "" };
    const over = (more: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => ({ ...grant({ status: "failed", vendor: "Stripe" }, request), events: [{ at: "2026-12-20T09:00:00Z" }, { at: AT }], ...more });
    const cardOf = async (w: Awaited<ReturnType<typeof world>>, id = "a1", headers: Record<string, string> = {}) =>
      ((await w.call("GET", CHAT, undefined, headers)).body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === id)!.component as { ended?: { at?: string; words: string; again?: { words: { button: string }; ask: string } }; signs?: unknown };
    const days = (n: number) => new Date(NOW.getTime() + n * 24 * 3600_000);

    it("says that it's over, since when, and offers to ask anew in the same chat, with a device's proof or without", async () => {
      for (const headers of [{}, NO_PROOF]) {
        const s = services();
        s.grants = [over()] as unknown as typeof s.grants;
        const w = await world(s);
        w.at(days(2));
        const card = await cardOf(w, "a1", headers);
        expect(card.ended).toEqual({ at: AT, words: en.approval_gone, again: { words: { button: "Ask again" }, ask: expect.stringMatching(/^I still want to connect .+\.$/) } });
        // The apps already out draw this line, in place of "couldn't be read".
        expect(card.signs).toEqual({ card: false, takes: "none", words: en.approval_gone });
        expect(w.told()).toBeUndefined();
        // Kept: an old chat read again asks planque for it no more.
        const reads = s.readByID?.length;
        expect((await cardOf(w, "a1", headers)).ended?.at).toBe(AT);
        expect(s.readByID?.length).toBe(reads);
      }
    });

    it("says that a newer one took its place, at once, and offers nothing twice; one turned down isn't offered either", async () => {
      const s = services();
      s.grants = [over({ status: "disconnected" }), { ...grant({ status: "pending", vendor: "Stripe" }), id: "g_2" }] as unknown as typeof s.grants;
      const w = await world(s);
      w.agents.show(w.stored, { type: "sign_in", id: "s2", grant: "g_2" });
      expect((await cardOf(w)).ended).toEqual({ at: AT, words: en.approval_replaced });
      expect(await cardOf(w, "s2")).not.toHaveProperty("ended");
      const no = services();
      no.grants = [over({ failed_cause: "declined" })] as unknown as typeof no.grants;
      const w2 = await world(no);
      w2.at(days(2));
      expect((await cardOf(w2)).ended).toEqual({ at: AT, words: en.approval_gone });
    });

    // A yes that failed, then a new card for the same app that connected: the failed one stood as "Not connected" for good,
    // beside the one that worked ("why it shows 2 calendars, one connected and the other not").
    it("marks a card whose yes failed as replaced once a later card asks for the same app, and keeps its answer; alone, or before another app's, it stays", async () => {
      const answer = (w: Awaited<ReturnType<typeof world>>) => {
        const list = w.agents.events.get(w.stored.session)!;
        list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered",
          body: { id: "a1", type: "approval", answer: "failed: Not connected: the sign-in wasn't finished on this device" } } as never);
      };
      // Another app's card after it: it stays as it was answered.
      const other = services();
      other.grants = [over(), { ...grant({ status: "connected", vendor: "Gmail" }), id: "g_2" }] as unknown as typeof other.grants;
      const w0 = await world(other);
      answer(w0);
      w0.agents.show(w0.stored, { type: "sign_in", id: "s2", grant: "g_2" });
      expect(await cardOf(w0)).not.toHaveProperty("ended");
      // The same app's card after it, connected: the failed one says that card took its place, its answer kept, nothing to sign.
      const s = services();
      s.grants = [over(), { ...grant({ status: "connected", vendor: "Stripe" }), id: "g_2" }] as unknown as typeof s.grants;
      const w = await world(s);
      answer(w);
      expect(await cardOf(w)).not.toHaveProperty("ended");
      w.agents.show(w.stored, { type: "sign_in", id: "s2", grant: "g_2" });
      const card = await cardOf(w);
      expect(card.ended).toEqual({ at: AT, words: en.approval_replaced });
      expect(card).not.toHaveProperty("signs");
      const chat = (await w.call("GET", CHAT)).body.components as Array<{ component: { id: string }; answer?: { answer?: string } }>;
      expect(chat.find((c) => c.component.id === "a1")!.answer?.answer).toMatch(/^failed: /);
      expect(await cardOf(w, "s2")).not.toHaveProperty("ended");
    });

    // The hive job's chat: the second card held the connection and the taf's Card in one, by its draft and no grant, so the
    // failed first one wasn't seen as followed, and stood as Needs you for a day.
    it("takes a later card that holds only a draft as asking for the apps its draft connects", async () => {
      for (const answered of [false, true]) {
        const s = services();
        s.grants = [over(), { ...grant({ status: "connected", vendor: "Stripe" }), id: "grt_cal2" }] as unknown as typeof s.grants;
        s.drafts.drf_9 = { status: "draft", version: "v1", agent_id: "refunds-x", cards: [],
          connections: [{ grant: "grt_cal2", digest: "a".repeat(64), app: "Stripe", account: "", profile: "", tools: ["list_charges"] }] } as never;
        const w = await world(s);
        if (answered) {
          const list = w.agents.events.get(w.stored.session)!;
          list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered",
            body: { id: "a1", type: "approval", wrote: "it isn't working on your side, what now?" } } as never);
        }
        w.agents.show(w.stored, { type: "approval", id: "a9", draft: "drf_9" });
        const card = await cardOf(w);
        expect(card.ended, String(answered)).toEqual({ at: AT, words: en.approval_replaced });
      }
    });

    it("says it on each kind of card, in the shape that every app reads", async () => {
      const s = services();
      const of = (id: string, vendor: string, more = {}) => ({ ...grant({ status: "failed", vendor }, { server: `mcp.${vendor.toLowerCase()}.example` }), events: over().events, id, ...more });
      s.grants = [of("g_1", "Stripe"), of("g_2", "Gmail"), of("g_3", "Notion", { failed_cause: "declined" })] as unknown as typeof s.grants;
      const w = await world(s);
      w.agents.show(w.stored, { type: "sign_in", id: "s2", grant: "g_2" });
      w.agents.show(w.stored, { type: "sign_in", id: "s3", grant: "g_3" });
      w.at(days(2));
      const cards = (await w.call("GET", CHAT)).body.components as Array<{ component: { id: string; type: string; ended?: { again?: unknown } } }>;
      expect(cards.map(({ component: c }) => [c.type, !!c.ended, !!c.ended?.again])).toEqual([["approval", true, true], ["sign_in", true, true], ["sign_in", true, false]]);
      contract("conversation-ended", "GET /v1/tafs/{id}/conversation, three cards whose request ended: an approval, a sign-in card that can be asked anew (`again`: its button, and the message it sends), and one that its person turned down, with no `again`.", { components: cards });
    });

    it("offers nothing more once its person asked again, though it was kept as over before", async () => {
      const s = services();
      s.grants = [over()] as unknown as typeof s.grants;
      const w = await world(s);
      w.at(days(2));
      expect((await cardOf(w)).ended).toHaveProperty("again");
      // Another app's request after it takes nobody's place, and is read for it once.
      s.grants = [over(), { ...grant({ status: "pending", vendor: "Gmail" }), id: "g_2" }, { ...grant({ status: "pending", vendor: "Stripe" }), id: "g_3" }] as unknown as typeof s.grants;
      w.agents.show(w.stored, { type: "sign_in", id: "s2", grant: "g_2" });
      expect((await cardOf(w)).ended).toHaveProperty("again");
      expect((await cardOf(w)).ended).toHaveProperty("again");
      expect(s.readByID).toEqual(["g_1", "g_2"]);
      // The new one for the same app, not read at first: the card stays as it was, and is settled at the next read.
      w.agents.show(w.stored, { type: "sign_in", id: "s3", grant: "g_3" });
      s.grantsByID = { g_3: { status: 502 } };
      expect((await cardOf(w)).ended).toHaveProperty("again");
      s.grantsByID = {};
      expect((await cardOf(w)).ended).toEqual({ at: AT, words: en.approval_replaced });
      expect((await cardOf(w)).ended).toEqual({ at: AT, words: en.approval_replaced });
      expect(s.readByID?.filter((id) => id === "g_1")).toHaveLength(1);
    });

    it("stays as it was while it waits, when it wasn't read, and before it may have ended", async () => {
      const s = services();
      s.grants = [grant({ status: "pending" })];
      const w = await world(s);
      expect(await cardOf(w, "a1", NO_PROOF)).not.toHaveProperty("ended");
      expect(s.readByID).toBeUndefined();
      w.at(days(2));
      expect(await cardOf(w, "a1", NO_PROOF)).not.toHaveProperty("ended");
      expect(s.readByID).toEqual(["g_1"]);
      s.grants = [over()] as unknown as typeof s.grants;
      for (const how of [{ status: 502 }, { status: 404 }]) {
        s.grantsByID = { g_1: how };
        expect(await cardOf(w, "a1", NO_PROOF), String(how.status)).not.toHaveProperty("ended");
      }
      s.grantsByID = {};
      expect(await cardOf(w, "a1", NO_PROOF)).toHaveProperty("ended");
    });
  });

  it("takes no other connection's answer for the one it asked for", async () => {
    const answers = (id: string) => (async () => new Response(JSON.stringify({ ...grant({ status: "connected" }), id }), { status: 200 })) as unknown as typeof fetch;
    expect(await readGrant("https://planque.test", "t_acme", "ana", "g_1", answers("g_1"))).toMatchObject({ id: "g_1" });
    expect(await readGrant("https://planque.test", "t_acme", "ana", "g_1", answers("g_other"))).toBeUndefined();
  });

  // Invariant: planque's own fault never takes a card's Approve away, and its no to a device always does
  // Category: reliability
  // Attack: the list answers a fault (its table refuses one record), and each card stood with no mark
  // Refused: a card is marked from its own connection then, as when the list is late
  it("marks a card from its own connection when planque's list failed, and not when it was refused", async () => {
    const s = services();
    s.grants = [grant({ status: "pending" })];
    const w = await world(s);
    for (const status of [500, 503]) {
      s.grantsDown = status;
      expect(await signs(w), String(status)).toEqual({ card: false, words: "Its Card: you approve it next", takes: "tap" });
    }
    // Late, and then a fault: the same.
    s.grantsDelayMs = 1800;
    expect(await signs(w)).toMatchObject({ takes: "tap" });
    s.grantsDelayMs = 0;
    for (const status of [401, 403, 409]) {
      s.grantsDown = status;
      expect(await signs(w), String(status)).toBeUndefined();
    }
  }, 20_000);

  it("reads no connection by its id when the list came in time, or when planque refuses this device's read", async () => {
    const s = services();
    s.grants = [grant({ status: "pending" })];
    const w = await world(s);
    expect(await signs(w)).toMatchObject({ takes: "tap" });
    s.grantsDown = 403;
    expect(await signs(w)).toBeUndefined();
    expect(s.readByID).toBeUndefined();
    // Refused late, while its connection is being read: nothing is marked for a device planque doesn't take.
    s.grantsDelayMs = 1800;
    s.grantsByID = { g_1: { ms: 1000 } };
    expect(await signs(w)).toBeUndefined();
  }, 20_000);

  it("with the list late, never says a Card is signed with one app while its tools may be another's", async () => {
    const s = services();
    s.grants = [grant({ status: "pending", connected: [{ tool: "list_charges", name: "list_charges_k3f9" }] }, { tools: [{ tool: "refund", name: "refund_k3f9" }] })];
    const over = (...actions: string[]) => [{ grants: actions.map((action) => ({ action })), on_exceed: "owner", aggregates: ASKS_EACH }];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: over("refund_k3f9", "send_mail_k9") };
    s.grantsDelayMs = 4000;
    const w = await world(s, { draft: "drf_1" });
    expect(await signs(w, "can=tools_and_cards")).toEqual({ card: false, takes: "none", words: en.approval_cards_unread });
    // Every tool on it is this app's: nothing else can wait.
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: over("refund_k3f9", "list_charges_k3f9") };
    expect(await signs(w, "can=tools_and_cards")).toMatchObject({ card: true, takes: "fingerprint" });
    // Connected both, the other from another chat: the Card alone is signed, and that nobody here read the other app is no
    // fault of the draft's for Coach to hear.
    s.grants = [grant({ status: "connected" }, { tools: [{ tool: "refund", name: "refund_k3f9" }] }), { ...grant({ status: "connected" }, { tools: [{ tool: "send_mail", name: "send_mail_k9" }] }), id: "g_2" }];
    s.drafts.drf_1 = { status: "draft", version: "v4", agent_id: "refunds-x", cards: over("refund_k3f9", "send_mail_k9") };
    expect(await signs(w)).toMatchObject({ card: true });
    expect(w.told()).toBeUndefined();
  }, 20_000);

  it("leaves the card as it was without the phone's proof, when the connections can't be read, or once answered", async () => {
    const s = services();
    s.grants = [grant({ status: "pending" })];
    const w = await world(s, { draft: "drf_1" });
    expect(await signs(w, undefined, { "planque-device-signature": "" })).toBeUndefined();
    s.grants = [];
    expect(await signs(w)).toBeUndefined();
    s.grants = [grant({ status: "connected" })];
    s.drafts.drf_1 = { status: "confirmed", version: "v3", agent_id: "refunds-x" };
    await w.agents.api.answerCard("t_acme", COACH, w.stored.id, "a1", "approved", ANA.requester);
    expect(await signs(w)).toBeUndefined();
  });

  // The owner on Android 95: "No fingerprint for the next 4 minutes" showed on a card whose Approve took the fingerprint
  // (the tools and their Card, signed together). Each card says which it is, from the key decide then asks with.
  it("says whether Approve is a tap in the approval window or the fingerprint, as decide then asks", async () => {
    const s = services();
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await world(s, { draft: "drf_1" });
    // Tools and their Card under one signature: always the approval key.
    s.grants = [grant({ status: "pending", connected: [{ tool: "list_charges" }] })];
    expect(await signs(w, "can=tools_and_cards")).toMatchObject({ takes: "fingerprint" });
    const both = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(s.grants[0].request), draft: "drf_1", shown_draft: "v3", can: ["tools_and_cards"] });
    expect(both.body).toMatchObject({ ask: { key: "critical" } });
    // Connecting alone: a tap inside the window.
    s.grants = [grant({ status: "pending" })];
    expect(await signs(w)).toMatchObject({ takes: "tap" });
    // A Card alone: the key KIFF names for its draft.
    s.grants = [grant({ status: "connected" })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", confirm_key: "window", cards: ONE_CARD };
    expect(await signs(w)).toMatchObject({ takes: "tap" });
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", confirm_key: "critical", cards: ONE_CARD };
    expect(await signs(w)).toMatchObject({ takes: "fingerprint" });
  });

  it("says nothing of the key for a Card whose draft KIFF doesn't answer", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" })];
    const w = await world(s, { draft: "drf_gone" });
    const said = await signs(w) as { card?: boolean; takes?: string } | undefined;
    expect(said?.card).toBe(true);
    expect(said?.takes).toBeUndefined();
  });
});

// Negative 1 on #919: a draft whose Cards also allow a tool this connection doesn't give is never signed under it,
// whichever step signs the Card; a tool of the same taf's other connection is its own, so it may be on the same Card.
describe("never signs a Card that allows more than the taf's connections give", () => {
  const TOOLS = { tools: [{ tool: "refund", name: "refund_k3f9" }] };
  const API = { kind: "api_key", api: { url: "https://example.com/desk/openapi.json", digest: "a".repeat(64), base: "https://desk.example.com/v1", auth: { in: "header", name: "X-Desk-Key" } }, ...TOOLS };
  const cards = (extra: string[]) => [{ grants: [{ action: "refund_k3f9" }, { action: "list_charges_k3f9" }, ...extra.map((action) => ({ action }))], on_exceed: "owner", aggregates: ASKS_EACH }];

  for (const [step, made] of [
    ["tools_and_cards", () => grant({ status: "pending", connected: [{ tool: "list_charges", name: "list_charges_k3f9" }] }, TOOLS)],
    ["key_and_cards", () => grant({}, { ...API, tools: [{ tool: "refund", name: "refund_k3f9" }, { tool: "list_charges", name: "list_charges_k3f9" }] })],
  ] as const) {
    it(`refuses ${step} when the Card also allows a tool no connection of the taf gives, and signs it once another of its connections does`, async () => {
      const s = services();
      const g = made();
      s.grants = [g];
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: cards(["send_email_everyone"]) };
      const w = await world(s, { draft: "drf_1" });
      const ask = { grant: "g_1", shown_digest: g.digest, draft: "drf_1", shown_draft: "v3", can: [step] };
      const r = await w.call("POST", ASK, ask);
      expect(r.body).toMatchObject({ outcome: "answered", answer: expect.stringMatching(/^failed: the Card covers "send_email_everyone"/) });
      expect((r.body as { note: string }).note).toContain("send_email_everyone");
      // The same taf's mailbox gives it: one Card over both apps is the taf's own, so it's asked.
      s.grants = [g, grant({ id: "g_2", status: "connected", vendor: "Mail" }, { server: "mcp.mail.example", tools: [{ tool: "send", name: "send_email_everyone" }] })];
      expect((await w.call("POST", ASK, ask)).body).toMatchObject({ outcome: "sign", ask: { step } });
    });
  }
});

// Eval 18, intros replay: two key apps on one host (a sheet and a mailbox). The Card over both was refused with "show
// desk.example.com's approval first", the same name as the app asked, so Coach couldn't tell which went first: it asked
// the mailbox's key alone, then put the Card on the mailbox again (one grant approved twice). The waiting app is named
// so it differs from this one, by its tools, with its grant id for Coach.
describe("the app that waits is named so it differs from this one (other_app_first, Eval 18)", () => {
  const base = (name: string, tool: string, title: string) => ({ kind: "api_key", server: "desk.example.com",
    api: { url: `https://desk.example.com/${name}/openapi.json`, digest: "a".repeat(64), base: "https://desk.example.com/v1", auth: { in: "header", name: "X-Desk-Key" } },
    tools: [{ tool, name: `${tool}_k3`, title }] });
  const sheet = (over: Record<string, unknown> = {}) => grant({ id: "g_1", vendor: "desk.example.com", title: "desk.example.com", ...over }, base("sheet", "append_row", "Append a row"));
  const mailbox = (over: Record<string, unknown> = {}) => grant({ id: "g_2", vendor: "desk.example.com", title: "desk.example.com", ...over }, base("mail", "send_mail", "Send an email"));
  const both = [{ id: "c1", subject: "refunds-x", grants: [{ action: "append_row_k3" }, { action: "send_mail_k3" }], aggregates: [] }];

  it("names the waiting app by its tools and grant, and this one too, when both are one host", async () => {
    const s = services();
    s.grants = [sheet({ status: "connected" }), mailbox()];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: both };
    const w = await world(s, { draft: "drf_1" });
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sheet({ status: "connected" }).digest, draft: "drf_1", shown_draft: "v3" });
    expect(r.body).toMatchObject({ outcome: "answered" });
    const answer = String(r.body.answer);
    expect(answer).toContain("desk.example.com (Send an email)'s tools (grant g_2)");
    expect(answer).toContain("desk.example.com (Append a row) (grant g_1) is connected already: never show its approval again");
    expect(answer).not.toMatch(/show desk\.example\.com's approval/);
    // Eval 19, intros: the Card comes with the waiting app's approval, with the same draft; this one, connected, is never
    // asked again (told "then show this one again: it carries the Card", Coach showed the sheet's approval twice).
    expect(answer).toContain("The Card comes with the last app's approval: show desk.example.com (Send an email)'s approval with this same draft: it carries the Card.");
    expect(answer).not.toMatch(/again: it carries the Card|then show this one/);
    // The person reads the waiting app's name with its tools, never two apps called the same.
    expect(String(r.body.note)).toContain("desk.example.com (Send an email)");
  });

  it("names an app on another host by its name alone", async () => {
    const s = services();
    s.grants = [sheet({ status: "connected" }), grant({ id: "g_2", vendor: "Mail", title: "Mail · Demo Shop" }, { server: "mcp.mail.example", tools: [{ tool: "send_mail", name: "send_mail_k3" }] })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: both };
    const w = await world(s, { draft: "drf_1" });
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sheet({ status: "connected" }).digest, draft: "drf_1", shown_draft: "v3" });
    expect(r.body).toMatchObject({ outcome: "answered" });
    expect(String(r.body.answer)).toContain("show Mail · Demo Shop's approval with this same draft: it carries the Card");
    expect(String(r.body.note)).not.toContain("(");
  });

  // Eval 44162956815's night: five taps on two approval cards were answered 200, and the log said nothing of what tafs cloud
  // decided. Each tap now leaves its decision's code in the log (approvalAskLine), never in the phone's answer.
  it("logs each tap's decision with its code: other_app_first, and connection_digest for a card shown before it changed", async () => {
    const lines: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { lines.push(a.map(String).join(" ")); });
    try {
      const s = services();
      s.grants = [sheet({ status: "connected" }), mailbox()];
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: both };
      const w = await world(s, { draft: "drf_1" });
      const first = await w.call("POST", ASK, { grant: "g_1", shown_digest: sheet({ status: "connected" }).digest, draft: "drf_1", shown_draft: "v3" });
      expect(first.body).toMatchObject({ outcome: "answered" });
      expect(first.body).not.toHaveProperty("code");
      const asks = () => lines.filter((l) => l.includes('"event":"approval_ask"')).map((l) => JSON.parse(l));
      expect(asks().at(-1)).toEqual({ event: "approval_ask", tenant: "t_acme", component: "a1", kind: "approval", grant: "g_1", card_draft: true, shown_draft: "v3",
        outcome: "answered", code: "other_app_first", step: null });
      // A card the phone drew before its connection changed: read again, said in the log as connection_digest.
      const s2 = services();
      const w2 = await world(s2);
      const stale = await w2.call("POST", ASK, { grant: "g_1", shown_digest: "old" });
      expect(stale.body).toEqual({ outcome: "read_again", note: WORDS.outOfDate });
      expect(asks().at(-1)).toMatchObject({ grant: "g_1", card_draft: false, outcome: "read_again", code: "connection_digest", step: null });
    } finally {
      log.mockRestore();
    }
  });
});

// Eval 20b, intros run 1: told other_app_first, Coach showed the mailbox's key approval without the draft, the owner
// approved it, and the Card came on a third approval. tafs cloud now keeps the draft the waiting app's approval must
// carry, and answers that approval shown without it on the chat's read, before the owner sees Approve.
describe("the waiting app's approval is never shown without the waiting draft (other_app_first, Eval 20b)", () => {
  const CHAT = `/v1/tafs/${COACH}/conversation`;
  const base = (name: string, tool: string, title: string) => ({ kind: "api_key", server: "desk.example.com",
    api: { url: `https://desk.example.com/${name}/openapi.json`, digest: "a".repeat(64), base: "https://desk.example.com/v1", auth: { in: "header", name: "X-Desk-Key" } },
    tools: [{ tool, name: `${tool}_k3`, title }] });
  const sheet = (over: Record<string, unknown> = {}) => grant({ id: "g_1", vendor: "desk.example.com", title: "desk.example.com", ...over }, base("sheet", "append_row", "Append a row"));
  const mailbox = (over: Record<string, unknown> = {}) => grant({ id: "g_2", vendor: "desk.example.com", title: "desk.example.com", ...over }, base("mail", "send_mail", "Send an email"));
  const both = [{ id: "c1", subject: "refunds-x", grants: [{ action: "append_row_k3" }, { action: "send_mail_k3" }], aggregates: [] }];
  const services2 = () => {
    const s = services();
    s.grants = [sheet({ status: "connected" }), mailbox()];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: both };
    return s;
  };
  const a1 = (r: { body: Record<string, unknown> }) =>
    (r.body.components as Array<{ component: { id?: string; signs?: unknown }; answer?: { state: string } }>).find((c) => c.component.id === "a1");
  const NAME = "desk.example.com (Send an email)";

  it("keeps the draft and the waiting app's name when the Card is refused for the other app first", async () => {
    const w = await world(services2(), { draft: "drf_1" });
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sheet({ status: "connected" }).digest, draft: "drf_1", shown_draft: "v3" });
    expect(String(r.body.answer)).toMatch(/^failed: the Card also covers /);
    expect(await w.coach.get(waitingDraftKey("t_acme", "g_2"))).toEqual({ draft: "drf_1", name: NAME, at: NOW.toISOString() });
    // Which app goes first is tafs cloud's own word: no app of ours reads it off the answer.
    expect(r.body).not.toHaveProperty("waitsFor");
    // Kept against the waiting app only: the first app's own approval isn't held to it.
    expect(await w.coach.get(waitingDraftKey("t_acme", "g_1"))).toBeUndefined();
  });

  it("answers that app's approval shown with no draft on the chat's read, once, so the owner never approves its key alone", async () => {
    const w = await world(services2(), { grant: "g_2" });
    await w.coach.put(waitingDraftKey("t_acme", "g_2"), { draft: "drf_1", name: NAME, at: NOW.toISOString() }, new Date(NOW.getTime() + WAITING_DRAFT_KEPT_MS));
    const first = await w.call("GET", CHAT, undefined);
    expect(first.status).toBe(200);
    const answer = String(w.told()?.answer);
    expect(answer).toBe(`failed: ${NAME}'s approval was shown without the Card draft drf_1, which waits for it: ${NAME}'s connection and the Card go under one approval, so this one is never shown to the owner. ${REFUSAL_CLOSED} Show ${NAME}'s approval again with draft drf_1: it carries the Card. Show it once.`);
    // Drawn answered on this read: no signs, so no Approve.
    expect(a1(first)?.answer?.state).toBe("answered");
    expect(a1(first)?.component.signs).toBeUndefined();
    // Another read draws it answered and tells nothing more; another account's card by the same id is untouched.
    expect(a1(await w.call("GET", CHAT, undefined))?.answer?.state).toBe("answered");
    expect(w.boTold()).toBeUndefined();
    // The tap on it finds it waits no more.
    expect((await w.call("POST", ASK, { grant: "g_2", shown_digest: mailbox().digest })).status).toBe(409);
  });

  it("never signs that app's key alone on a tap either, as when a phone drew Approve before the chat's check", async () => {
    const s = services2();
    const w = await world(s, { grant: "g_2" });
    await w.coach.put(waitingDraftKey("t_acme", "g_2"), { draft: "drf_1", name: NAME, at: NOW.toISOString() }, new Date(NOW.getTime() + WAITING_DRAFT_KEPT_MS));
    const r = await w.call("POST", ASK, { grant: "g_2", shown_digest: mailbox().digest });
    expect(r.body).toMatchObject({ outcome: "answered", note: "desk.example.com is approved together with its Card. Coach shows it again with the Card." });
    expect(String(r.body.answer)).toMatch(/^failed: desk\.example\.com \(Send an email\)'s approval was shown without the Card draft drf_1/);
    expect(s.checks).toEqual([]);
    // With the draft, the tap goes on as before (no split answer).
    const w2 = await world(services2(), { grant: "g_2", draft: "drf_1" });
    await w2.coach.put(waitingDraftKey("t_acme", "g_2"), { draft: "drf_1", name: NAME, at: NOW.toISOString() }, new Date(NOW.getTime() + WAITING_DRAFT_KEPT_MS));
    const r2 = await w2.call("POST", ASK, { grant: "g_2", shown_digest: mailbox().digest, draft: "drf_1", shown_draft: "v3" });
    expect(String(r2.body.answer ?? "")).not.toContain("was shown without the Card draft");
  });

  it("forgets the note once its draft is confirmed, so a later draftless approval of that app is drawn and tapped as normal", async () => {
    // Run 1's sequence done right: the mailbox approved with the draft, so KIFF shows it confirmed. Then a Sign in again
    // (or a tools addition) of the same app, with no draft.
    const s = services2();
    s.drafts.drf_1 = { ...s.drafts.drf_1!, status: "confirmed" };
    const w = await world(s, { grant: "g_2" });
    const put = () => w.coach.put(waitingDraftKey("t_acme", "g_2"), { draft: "drf_1", name: NAME, at: NOW.toISOString() }, new Date(NOW.getTime() + WAITING_DRAFT_KEPT_MS));
    await put();
    expect(a1(await w.call("GET", CHAT, undefined))?.answer).toBeUndefined();
    expect(w.told()).toBeUndefined();
    expect(await w.coach.get(waitingDraftKey("t_acme", "g_2"))).toBeUndefined();
    await put();
    expect((await w.call("POST", ASK, { grant: "g_2", shown_digest: mailbox().digest })).body).toMatchObject({ outcome: "sign", ask: { step: "connect" } });
    expect(await w.coach.get(waitingDraftKey("t_acme", "g_2"))).toBeUndefined();
    // A draft KIFF no longer has: the same.
    delete s.drafts.drf_1;
    await put();
    expect((await w.call("POST", "/v1/connect/grants/g_2/check", { draft: "" })).body).toEqual({ outcome: "ok", checked_on_read: false, rules_unchecked: true });
  });

  it("answers the e2e's /check for a draftless card as the chat's read does (split_approval), and ok with no note", async () => {
    const w = await world(services2(), { grant: "g_2" });
    const CHECK = "/v1/connect/grants/g_2/check";
    expect((await w.call("POST", CHECK, { draft: "" })).body).toEqual({ outcome: "ok", checked_on_read: false, rules_unchecked: true });
    await w.coach.put(waitingDraftKey("t_acme", "g_2"), { draft: "drf_1", name: NAME, at: NOW.toISOString() }, new Date(NOW.getTime() + WAITING_DRAFT_KEPT_MS));
    const r = await w.call("POST", CHECK, { draft: "" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ outcome: "answered", code: "split_approval", redraft: true, checked_on_read: true, rules_unchecked: true });
    expect(String(r.body.answer)).toMatch(new RegExp(`^failed: ${NAME.replace(/[().]/g, "\\$&")}'s approval was shown without the Card draft drf_1`));
    // Only checked: Coach heard nothing, and the card still waits.
    expect(w.told()).toBeUndefined();
  });

  it("leaves the approval with the draft, a redraft's, and any app with no waiting draft as they were", async () => {
    const note = { draft: "drf_1", name: NAME, at: NOW.toISOString() };
    expect(splitApproval({ grant: "g_2", draft: "drf_1" }, note)).toBeUndefined();
    expect(splitApproval({ grant: "g_2", draft: "drf_2" }, note)).toBeUndefined();
    expect(splitApproval({ grant: "g_2" }, undefined)).toBeUndefined();
    expect(splitApproval({ grant: "g_2" }, { draft: "", name: NAME })).toBeUndefined();
    expect(splitApproval({ grant: "g_2" }, note)).toMatch(/^failed: /);
    // On the chat's read: the waiting app's approval with the draft isn't answered by this check.
    const w = await world(services2(), { grant: "g_2", draft: "drf_1" });
    await w.coach.put(waitingDraftKey("t_acme", "g_2"), note, new Date(NOW.getTime() + WAITING_DRAFT_KEPT_MS));
    await w.call("GET", CHAT, undefined);
    expect(String(w.told()?.answer ?? "")).not.toContain("was shown without the Card draft");
  });
});

describe("one signature for a key and its Card (key_and_cards, docs/secure-connection.md)", () => {
  const API = { kind: "api_key", api: { url: "https://example.com/desk/openapi.json", digest: "a".repeat(64), base: "https://desk.example.com/v1", auth: { in: "header", name: "X-Desk-Key" } } };
  const keyGrant = (over: Record<string, unknown> = {}) => grant(over, API);
  const SIGNED = { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" };

  async function keyWorld() {
    const s = services();
    s.grants = [keyGrant()];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await world(s, { draft: "drf_1" });
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(keyGrant().request), draft: "drf_1", shown_draft: "v3", can: ["key_and_cards"] });
    return { s, w, r };
  }

  it("asks a key grant with its Card's draft as one signature over both requests, behind the fingerprint", async () => {
    const { r, w } = await keyWorld();
    expect(r.body).toMatchObject({
      outcome: "sign",
      ask: { step: "key_and_cards", scheme: "kiff.requests.v1", message: "", key: "critical", planque: { grant: "g_1", body: { digest: keyGrant().digest } }, kiff: { draft: "drf_1", version: "v3" } },
    });
    expect(w.told()).toBeUndefined();
  });

  // A Card that opens a money tool with a key: what a day may come to, and what happens past it, are read before the yes, as on
  // every other Card. KIFF says which lines are its terms, so a drawing that lacks one is never signed, nor its key approved.
  it("signs no key beside a Card whose figures aren't among the lines drawn", async () => {
    const own = "Take deposit: €135 in total a day, Paris time, then it asks you", said = "Your words: €410 in total a day, Paris time, then calls are refused";
    const line = (words: string, category = "limit") => ({ group: "goes_ahead", category, words });
    const tap = async (drawn: ReturnType<typeof line>[], can: string[]) => {
      const s = services();
      s.grants = [keyGrant()];
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD, category_lines: [line("Takes a deposit", "money"), ...drawn], terms: { c1: [own, said] } } as never;
      return (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", shown_digest: sha256(keyGrant().request), draft: "drf_1", shown_draft: "v3", can })).body;
    };
    for (const drawn of [[], [line(own)], [line(said)], [line(own), line(said, "money")]]) {
      const r = await tap(drawn, ["key_and_cards"]);
      expect(r, JSON.stringify(drawn)).toMatchObject({ outcome: "answered", note: WORDS.cardUnworded });
      expect(r.ask, JSON.stringify(drawn)).toBeUndefined();
    }
    expect(await tap([line(own), line(said)], ["key_and_cards"])).toMatchObject({ outcome: "sign", ask: { step: "key_and_cards" } });
  });

  it("never offers one signature for a key with no draft to sign beside it", () => {
    // The route fills the card's draft in, so this pins the step itself: a phone that can sign both, a key grant, no draft.
    const g = keyGrant() as unknown as ApprovalGrant;
    expect(stepFor(g, { can: ["key_and_cards"] })).toBe("connect");
    expect(stepFor(g, { draft: "drf_1", can: ["key_and_cards"] })).toBe("key_and_cards");
  });

  it("asks it only of a phone that says it can sign it, only for a grant that takes a key, and only with a draft", async () => {
    const s = services();
    s.grants = [keyGrant()];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await world(s, { draft: "drf_1" });
    const shown = sha256(keyGrant().request);
    // An app from before (Android up to 67, today's iOS) doesn't say it: the two steps.
    expect((await w.call("POST", ASK, { grant: "g_1", shown_digest: shown, draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ ask: { step: "connect" } });
    // No draft on the card: the key alone.
    expect((await w.call("POST", ASK, { grant: "g_1", shown_digest: shown, can: ["key_and_cards"] })).body).toMatchObject({ ask: { step: "connect" } });
    // A grant that signs in at the vendor (no key): its tools come after the sign-in, so the two steps.
    s.grants = [grant()];
    expect((await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request), draft: "drf_1", shown_draft: "v3", can: ["key_and_cards"] })).body)
      .toMatchObject({ ask: { step: "connect" } });
  });

  it("never answers approved for an issued Card when the key didn't go in, and notes the connection once it did", async () => {
    const { s, w, r } = await keyWorld();
    const id = (r.body.ask as { id: string }).id;
    s.drafts.drf_1 = { status: "confirmed", version: "v3", agent_id: "refunds-x" };
    const r1 = await w.call("POST", `${ASK}/${id}`, { result: "confirmed" }, SIGNED);
    expect(r1.body.answer).toMatch(/^failed: /);
    expect(r1.body.answer).not.toBe("approved");
    expect(await w.coach.get(connectedKey("t_acme", "g_1"))).toBeUndefined();
    // Asked again with the key in: approved, and the connection noted for the done mark on Coach's next card.
    const again = await keyWorld();
    again.s.grants = [keyGrant({ status: "connected" })];
    again.s.drafts.drf_1 = { status: "confirmed", version: "v3", agent_id: "refunds-x" };
    const id2 = (again.r.body.ask as { id: string }).id;
    expect((await again.w.call("POST", `${ASK}/${id2}`, { result: "confirmed" }, SIGNED)).body).toMatchObject({ answer: "approved" });
    expect(await again.w.coach.get(connectedKey("t_acme", "g_1"))).toEqual({ vendor: "Stripe", read_only: false });
  });

  it("says a no to the app as a no, also on a card that holds the app and its Card", async () => {
    const { s, w, r } = await keyWorld();
    s.grants = [keyGrant({ status: "failed", failed_cause: "declined", reason: "declined: the owner said no to this request" })];
    const id = (r.body.ask as { id: string }).id;
    expect((await w.call("POST", `${ASK}/${id}`, { result: "failed", why: "planque answered 409" }, SIGNED)).body).toMatchObject({ outcome: "answered", answer: `failed: ${SAID_NO}`, note: "Declined" });
    expect(w.told()).toMatchObject({ answer: `failed: ${SAID_NO}` });
  });

  it("asks the key and its Card as one signature with no setting: it's the one way, everywhere", async () => {
    const { r } = await keyWorld();
    expect(r.body).toMatchObject({ outcome: "sign", ask: { step: "key_and_cards" } });
  });

  it("checks the draft as the cards step does: a version the card didn't show is read again", async () => {
    const s = services();
    s.grants = [keyGrant()];
    s.drafts.drf_1 = { status: "draft", version: "v4", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await world(s, { draft: "drf_1" });
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(keyGrant().request), draft: "drf_1", shown_draft: "v3", can: ["key_and_cards"] });
    expect(r.body).toEqual({ outcome: "read_again", note: WORDS.outOfDate });
  });

  it("answers approved only when the key went in and the Card is issued, and says which half didn't", async () => {
    const { s, w, r } = await keyWorld();
    const id = (r.body.ask as { id: string }).id;
    // The key went in, the Card didn't: connected, and the Card still waits.
    s.grants = [keyGrant({ status: "connected" })];
    const half = await w.call("POST", `${ASK}/${id}`, { result: "failed", why: "the confirm wasn't answered" }, SIGNED);
    expect(half.body.answer).toMatch(/^failed: Stripe is connected; /);
    // Coach hears it, so its next card asks for the Card alone (the connection is done).
    expect(w.told()).toMatchObject({ answer: expect.stringMatching(/^failed: Stripe is connected; /) });
  });

  it("answers approved for both at once, and failed when the key never went in", async () => {
    const both = await keyWorld();
    both.s.grants = [keyGrant({ status: "connected" })];
    both.s.drafts.drf_1 = { status: "confirmed", version: "v3", agent_id: "refunds-x" };
    const id = (both.r.body.ask as { id: string }).id;
    expect((await both.w.call("POST", `${ASK}/${id}`, { result: "confirmed" }, SIGNED)).body).toMatchObject({ answer: "approved" });
    const none = await keyWorld();
    const nid = (none.r.body.ask as { id: string }).id;
    const r = await none.w.call("POST", `${ASK}/${nid}`, { result: "failed", why: "the key was refused" }, SIGNED);
    expect(r.body.answer).toMatch(/^failed: /);
    expect(r.body.answer).not.toMatch(/is connected/);
  });
});

// P0, 14 Nov 2026 (Win-back offers): a Card over two apps, signed once, approved only the card's own app's tools;
// the other app's tools stayed waiting while the setup heard "approved". Whatever the fix, one signature never
// covers a Card whose other app's tools it doesn't approve, and "approved" waits for every app the Card covers.
describe("a Card over two apps approves every app's tools, or says which waits (P0, 14 Nov)", () => {
  const SIGNED = { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" };
  const gmail = (over: Record<string, unknown> = {}) =>
    grant({ id: "g_1", vendor: "Gmail", signed_in: true, declared: true, ...over }, { server: "gmail.example", tools: [{ tool: "send", name: "send_draft_m1" }] });
  const stripe = (over: Record<string, unknown> = {}) =>
    grant({ id: "g_2", vendor: "Stripe", connected: [{ tool: "list_customers", name: "list_customers_k3f9" }], ...over },
      { tools: [{ tool: "list_customers", name: "list_customers_k3f9" }, { tool: "create_coupon", name: "create_coupon_k3f9" }] });
  const both = { on_exceed: "refuse", grants: [{ action: "send_draft_m1" }, { action: "list_customers_k3f9" }, { action: "create_coupon_k3f9" }], aggregates: [] };

  async function twoApps(stripeNow = stripe()) {
    const s = services();
    s.grants = [gmail(), stripeNow];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [both] };
    const w = await world(s, { draft: "drf_1" });
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: gmail().digest, draft: "drf_1", shown_draft: "v3", can: ["tools_and_cards", "signs"] });
    return { s, w, r };
  }

  it("never signs the Card with only one app's tools while the other app's wait", async () => {
    const { r } = await twoApps();
    const ask = r.body.ask as { step?: string; planque?: unknown } | undefined;
    // One signature over the Card carries the other app's approve too, or the Card isn't in this signature at all.
    const signsCard = r.body.outcome === "sign" && (ask?.step === "tools_and_cards" || ask?.step === "cards");
    expect(signsCard && !JSON.stringify(ask?.planque ?? "").includes("g_2")).toBe(false);
  });

  it("says Stripe waits, and is never approved while it does", async () => {
    const { s, w, r } = await twoApps();
    const ask = r.body.ask as { id?: string } | undefined;
    if (r.body.outcome !== "sign" || !ask?.id) {
      // Not signed now: what it says names the app to approve first.
      expect(`${r.body.answer} ${r.body.note}`).toMatch(/Stripe/);
      return;
    }
    s.grants = [gmail({ status: "connected" }), stripe()];
    s.drafts.drf_1 = { status: "confirmed", version: "v3", agent_id: "refunds-x", cards: [both] };
    const rep = await w.call("POST", `${ASK}/${ask.id}`, { result: "confirmed" }, SIGNED);
    expect(rep.body.answer).not.toBe("approved");
    expect(String(rep.body.answer)).toMatch(/Stripe/);
  });

  it("with Stripe connected first, takes Gmail's tools and the Card in one signature, approved once both hold", async () => {
    const { s, w, r } = await twoApps(stripe({ status: "connected", connected: undefined }));
    expect(r.body).toMatchObject({ outcome: "sign", ask: { step: "tools_and_cards" } });
    s.grants = [gmail({ status: "connected" }), stripe({ status: "connected", connected: undefined })];
    s.drafts.drf_1 = { status: "confirmed", version: "v3", agent_id: "refunds-x", cards: [both] };
    expect((await w.call("POST", `${ASK}/${(r.body.ask as { id: string }).id}`, { result: "confirmed" }, SIGNED)).body.answer).toBe("approved");
  });

  // Defence in depth: the Card signed with Gmail's tools while Stripe was connected, but Stripe is waiting again by
  // the time the report comes (tools asked again): never "approved", and the answer names Stripe.
  it("is never approved while another app the Card covers waits, whenever that happens", async () => {
    const { s, w, r } = await twoApps(stripe({ status: "connected", connected: undefined }));
    expect(r.body).toMatchObject({ outcome: "sign", ask: { step: "tools_and_cards" } });
    s.grants = [gmail({ status: "connected" }), stripe()];
    s.drafts.drf_1 = { status: "confirmed", version: "v3", agent_id: "refunds-x", cards: [both] };
    const rep = await w.call("POST", `${ASK}/${(r.body.ask as { id: string }).id}`, { result: "confirmed" }, SIGNED);
    expect(rep.body.answer).not.toBe("approved");
    expect(String(rep.body.answer)).toMatch(/Stripe's tools \(grant g_2\) still wait/);
  });

  // Both apps waiting (Win-back: Gmail a held sign-in, Stripe added tools): each card moves forward, never sending the
  // person to the other. The first tapped is its own connect; the last carries the Card.
  it("Stripe's card, asked with the same draft while Gmail waits too, signs Stripe's tools rather than sending back to Gmail", async () => {
    const s = services();
    s.grants = [gmail(), stripe()];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [both] };
    const w = await world(s, { draft: "drf_1", grant: "g_2" });
    const r2 = await w.call("POST", ASK, { grant: "g_2", shown_digest: stripe().digest, draft: "drf_1", shown_draft: "v3", can: ["tools_and_cards", "signs"] });
    expect(r2.body.outcome).toBe("sign");
    expect(JSON.stringify((r2.body.ask as { planque?: unknown }).planque ?? "")).toContain("g_2");
  });

  it("with both waiting, the first card is its own connect and the last carries the Card, approved once both hold", async () => {
    const { s, w, r } = await twoApps();
    // Gmail first: its tools alone, never the Card while Stripe waits.
    expect(r.body).toMatchObject({ outcome: "sign", ask: { step: "connect" } });
    expect(JSON.stringify((r.body.ask as { planque?: unknown }).planque)).toContain("g_1");
    s.grants = [gmail({ status: "connected" }), stripe()];
    const rep = await w.call("POST", `${ASK}/${(r.body.ask as { id: string }).id}`, { result: "connected" }, SIGNED);
    expect(rep.body.answer).not.toBe("approved");
    // Then Stripe's card: its tools with the Card, in one signature.
    const w2 = await world(s, { draft: "drf_1", grant: "g_2" });
    const r2 = await w2.call("POST", ASK, { grant: "g_2", shown_digest: stripe().digest, draft: "drf_1", shown_draft: "v3", can: ["tools_and_cards", "signs"] });
    expect(r2.body).toMatchObject({ outcome: "sign", ask: { step: "tools_and_cards" } });
    s.grants = [gmail({ status: "connected" }), stripe({ status: "connected", connected: undefined })];
    s.drafts.drf_1 = { status: "confirmed", version: "v3", agent_id: "refunds-x", cards: [both] };
    expect((await w2.call("POST", `${ASK}/${(r2.body.ask as { id: string }).id}`, { result: "confirmed" }, SIGNED)).body.answer).toBe("approved");
  });
});

// Eval 43681227913: the e2e confirmed the draft in KIFF itself, so none of Approve's checks ran on it. The check route runs
// the same checks for such a caller, and only checks: nothing signed, confirmed, kept, or told to Coach.
describe("the check route: Approve's checks on a draft, with nothing signed (POST /v1/connect/grants/{grant}/check)", () => {
  const CHECK = "/v1/connect/grants/g_1/check";
  const tools = [{ tool: "list_charges", name: "list_charges_noyy", title: "List charges", read_only: true },
    { tool: "create_refund", name: "refund_charge", title: "Refund a charge" }];
  const card = (actions: string[]) => [{ id: "c1", subject: "refunds-x", grants: actions.map((action) => ({ action })), on_exceed: "owner", aggregates: ASKS_EACH }];

  it("answers the refusal Approve would, with its reason code, and ok with the version once the draft passes", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" }, { tools })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: card(["refund_charge", "list_charges"]) };
    const w = await world(s);
    const logged: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { logged.push(a.join(" ")); });
    try {
      const r = await w.call("POST", CHECK, { draft: "drf_1", shown_draft: "v3" });
      expect(r.status).toBe(200);
      expect(r.body).toEqual({ outcome: "answered", code: "vendor_name", redraft: true, checked_on_read: true, rules_unchecked: true, note: WORDS.registeredName("List charges"),
        answer: expect.stringMatching(/^failed: the Card covers "list_charges", but this taf's connection gives that tool as "list_charges_noyy"/) });
      // The draft over the registered name passes: ok, with the version it was checked at.
      s.drafts.drf_1.cards = card(["refund_charge", "list_charges_noyy"]);
      expect((await w.call("POST", CHECK, { draft: "drf_1", shown_draft: "v3" })).body).toEqual({ outcome: "ok", version: "v3", checked_on_read: true, rules_unchecked: true });
      // The log has the reason code only: never the draft, its Cards or the tools.
      expect(logged.filter((l) => l.startsWith("approval check:"))).toEqual(["approval check: vendor_name", "approval check: ok"]);
      expect(logged.join("\n")).not.toMatch(/drf_1|list_charges|refund_charge/);
    } finally {
      spy.mockRestore();
    }
    // Nothing was signed or asked of KIFF's signature check, nothing kept, and Coach heard nothing.
    expect(s.checks).toEqual([]);
    expect(w.told()).toBeUndefined();
    // The grant was read with the caller's own phone proof.
    expect(s.proofs.every((p) => p === PROOF)).toBe(true);
  });

  it("answers each of Approve's answers: a draft another version than read, a read without Cards, a draft with none, a grant not this account's", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" }, { tools })];
    s.drafts.drf_1 = { status: "draft", version: "v4", agent_id: "refunds-x", cards: card(["refund_charge", "list_charges_noyy"]) };
    const w = await world(s);
    const check = async (body: Record<string, unknown>, path = CHECK, headers: Record<string, string> = {}) => w.call("POST", path, body, headers);
    expect((await check({ draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "read_again", code: "draft_version" });
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x" };
    expect((await check({ draft: "drf_1", shown_draft: "v3" })).body).toEqual({ outcome: "read_again", code: "cards_unread", note: WORDS.cardsUnread, checked_on_read: true, rules_unchecked: true });
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: null as unknown as unknown[] };
    expect((await check({ draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "answered", code: "no_card", note: WORDS.noCard });
    // A draft for another taf than the grant's, and a grant planque doesn't list for this account.
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "someone-else", cards: card(["refund_charge", "list_charges_noyy"]) };
    const otherTaf = (await check({ draft: "drf_1", shown_draft: "v3" })).body;
    expect(otherTaf).toMatchObject({ outcome: "answered", code: "other_taf" });
    // Coach hears it on the chat's read, as every refusal: a caller that draws no card hands it over then too.
    expect(otherTaf.redraft).toBe(true);
    expect((await check({ draft: "drf_1", shown_draft: "v3" }, "/v1/connect/grants/g_9/check")).body).toMatchObject({ outcome: "answered", code: "no_grant" });
    // KIFF has no such draft for this person.
    expect((await check({ draft: "drf_9", shown_draft: "v3" })).body).toMatchObject({ outcome: "answered", code: "no_draft" });
  });

  // An e2e harness kept its own copy of which cards the chat's read checks, and it differed from tafs cloud's in two steps,
  // so a refusal the owner would meet at the tap didn't show in the Eval. The route says it, by the chat read's own rule.
  it("never checks the agreed rules, and says so on every answer (rules_unchecked)", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" }, { tools })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: card(["refund_charge", "list_charges_noyy"]) };
    const w = await world(s, {}, { rules: false });
    {
      // Approve would refuse this draft (no rules agreed in a conversation); the check route has none to read, so it says ok
      // and that the rules weren't checked: a caller never reads its ok as "the rules hold".
      expect((await w.call("POST", CHECK, { draft: "drf_1", shown_draft: "v3" })).body).toEqual({ outcome: "ok", version: "v3", checked_on_read: true, rules_unchecked: true });
      s.drafts.drf_1.version = "v4";
      expect((await w.call("POST", CHECK, { draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "read_again", rules_unchecked: true });
    }
  });

  describe("says whether the chat's read checks the card (checked_on_read), by the chat read's rule", () => {
    const g = (over: Record<string, unknown>, request: Record<string, unknown> = {}) => grant(over, { tools, ...request }) as unknown as Parameters<typeof checkedOnReadFor>[0];
    const all = ["tools_and_cards", "key_and_cards", "signs"];

    it("for each step: a Card alone, the tools or key with their Card, and never a connection alone", () => {
      // A connected grant's Card alone (cards): checked.
      expect(checkedOnReadFor(g({ status: "connected" }), "drf_1", [])).toBe(true);
      // A first connection (connect): never, even with a draft and every step the phone can sign.
      expect(checkedOnReadFor(g({ status: "pending" }), "drf_1", all)).toBe(false);
      // A pending grant signed in elsewhere but not declared yet: connect, not checked (where a copy took any signed-in grant).
      expect(checkedOnReadFor(g({ status: "pending", signed_in: true }), "drf_1", all)).toBe(false);
      // Tools added to a connected grant, or a held, declared sign-in, with their Card (tools_and_cards): checked.
      expect(checkedOnReadFor(g({ status: "pending", connected: [{ tool: "list_charges" }] }), "drf_1", all)).toBe(true);
      expect(checkedOnReadFor(g({ status: "pending", signed_in: true, declared: true }), "drf_1", all)).toBe(true);
      // A key grant with its Card (key_and_cards), in any approvable status, not only pending (where a copy took pending only).
      for (const status of ["pending", "approved", "needs_reconnect"]) {
        expect(checkedOnReadFor(g({ status }, { kind: "api_key" }), "drf_1", all), status).toBe(true);
      }
      // No draft, no grant: nothing to check.
      expect(checkedOnReadFor(g({ status: "connected" }), undefined, all)).toBe(false);
      expect(checkedOnReadFor(undefined, "drf_1", all)).toBe(false);
    });

    it("by what the phone can sign, as the chat's read does", () => {
      const added = g({ status: "pending", connected: [{ tool: "list_charges" }] });
      const key = g({ status: "pending" }, { kind: "api_key" });
      // A key and its Card are one signature, and so are added tools and theirs, with no setting.
      expect(checkedOnReadFor(added, "drf_1", all)).toBe(true);
      expect(checkedOnReadFor(key, "drf_1", all)).toBe(true);
      // A phone that can't sign the combined step: the connection alone.
      expect(checkedOnReadFor(added, "drf_1", ["key_and_cards"])).toBe(false);
      expect(checkedOnReadFor(key, "drf_1", ["tools_and_cards"])).toBe(false);
      // A held sign-in's first tools need the phone that draws the card by its mark (`signs`).
      expect(checkedOnReadFor(g({ status: "pending", signed_in: true, declared: true }), "drf_1", ["tools_and_cards"])).toBe(false);
    });

    it("on the route, with the caller's `can`, on an ok and on a refusal alike", async () => {
      const s = services();
      s.grants = [grant({ status: "pending", connected: [{ tool: "list_charges_noyy" }] }, { tools })];
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: card(["refund_charge", "list_charges_noyy"]) };
      const w = await world(s);
      expect((await w.call("POST", CHECK, { draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ checked_on_read: false });
      expect((await w.call("POST", CHECK, { draft: "drf_1", shown_draft: "v3", can: ["tools_and_cards"] })).body).toMatchObject({ checked_on_read: true });
      expect((await w.call("POST", CHECK, { draft: "drf_1", shown_draft: "v3", can: "tools_and_cards,signs" })).body).toMatchObject({ checked_on_read: true });
      // A grant planque doesn't list: refused, and not checked on the read.
      expect((await w.call("POST", "/v1/connect/grants/g_9/check", { draft: "drf_1", shown_draft: "v3", can: ["tools_and_cards"] })).body)
        .toMatchObject({ code: "no_grant", checked_on_read: false });
      expect(s.checks).toEqual([]);
    });
  });

  it("refuses a request it can't check: no phone proof, no session, a body without the draft or the version read", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" }, { tools })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: card(["refund_charge", "list_charges_noyy"]) };
    const w = await world(s);
    expect((await w.call("POST", CHECK, { draft: "drf_1", shown_draft: "v3" }, { "planque-device-signature": "" })).status).toBe(503);
    expect((await w.call("POST", CHECK, { draft: "drf_1", shown_draft: "v3" }, {}, undefined, "nobody")).status).toBe(401);
    // Only someone who may manage the account's Cards, as for the secure connection sheet.
    expect((await w.call("POST", CHECK, { draft: "drf_1", shown_draft: "v3" }, {}, undefined, "cy")).status).toBe(403);
    for (const body of [{ draft: "drf_1" }, { draft: "../x", shown_draft: "v3" }, { draft: "drf_1", shown_draft: "v".repeat(300) }]) {
      expect((await w.call("POST", CHECK, body)).status).toBe(400);
    }
    // A card with no draft is a check of its own (the waiting draft, Eval 20b): nothing to refuse here, with the proof.
    expect((await w.call("POST", CHECK, { shown_draft: "v3" })).body).toEqual({ outcome: "ok", checked_on_read: false, rules_unchecked: true });
    expect((await w.call("POST", CHECK, { draft: "" }, { "planque-device-signature": "" })).status).toBe(503);
    expect((await w.call("POST", "/v1/connect/grants/g%2F1/check", { draft: "drf_1", shown_draft: "v3" })).status).toBe(400);
    expect(s.checks).toEqual([]);
  });
});

// Eval 43690861487's Refunds: the owner approved a Card that Approve then refused (a renamed tool's vendor name), and
// approved the redraft: two Card approvals for one app. The same check runs as the phone reads the chat, before the card
// is drawn: a refusal a redraft mends goes to Coach then, and the card is never drawn with Approve.
describe("a Card draft is checked as the phone reads the chat, before its card is drawn", () => {
  const CHAT = `/v1/tafs/${COACH}/conversation`;
  const tools = [{ tool: "list_charges", name: "list_charges_noyy", title: "List charges", read_only: true },
    { tool: "create_refund", name: "refund_charge", title: "Refund a charge" }];
  const card = (actions: string[]) => [{ id: "c1", subject: "refunds-x", grants: actions.map((action) => ({ action })), on_exceed: "owner", aggregates: ASKS_EACH }];
  const a1 = (r: { body: Record<string, unknown> }) =>
    (r.body.components as Array<{ component: { id?: string; signs?: unknown }; answer?: { state: string; words: string } }>).find((c) => c.component.id === "a1");
  /** The precheck's keys for a card's showing (precheckKeys): the draft, its version, the chat, then the card's id, run and place. */
  const keyOf = (w: Awaited<ReturnType<typeof world>>, kind: "draft-precheck" | "draft-precheck-told", version = "v3", id = "a1") => {
    const e = (w.agents.events.get(w.stored.session) ?? []).findLast((x) => x.kind === "component" && (x.body as { id?: string }).id === id)!;
    return `t_acme#${kind}#drf_1#${version}#${w.stored.session}#${id}#${e.run}#${e.seq}`;
  };
  async function refused() {
    const s = services();
    s.grants = [grant({ status: "connected" }, { tools })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: card(["refund_charge", "list_charges"]) };
    return { s, w: await world(s, { draft: "drf_1" }) };
  }

  it("tells Coach Approve's refusal once, draws the card answered with no Approve, and logs the code only", async () => {
    const { s, w } = await refused();
    const logged: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { logged.push(a.join(" ")); });
    let first, again;
    try {
      first = await w.call("GET", CHAT, undefined);
      again = await w.call("GET", CHAT, undefined);
    } finally {
      spy.mockRestore();
    }
    expect(first.status).toBe(200);
    // Coach heard the refusal as the card's answer, with the line that keeps the rest of the draft as agreed.
    expect(String(w.told()?.answer)).toMatch(/^failed: the Card covers "list_charges", but this taf's connection gives that tool as "list_charges_noyy".* Change only what this names; every other line stays exactly as agreed\.$/);
    // Eval 43705726781: "failed: …" read as an approval still waiting. Told on the read, it says the card is closed.
    expect(String(w.told()?.answer)).toContain(`${REFUSAL_CLOSED} ${DRAW_AGAIN} ${KEEP_THE_REST}`);
    expect(String(w.told()?.answer)).not.toContain("approved either");
    // The card is answered on this read already: no signs, so no Approve.
    const c = a1(first);
    expect(c?.answer?.state).toBe("answered");
    expect(c?.component.signs).toBeUndefined();
    // A second read tells Coach nothing more and checks nothing again.
    expect(a1(again)?.answer?.state).toBe("answered");
    expect(logged.filter((l) => l.startsWith("approval precheck:"))).toEqual(["approval precheck: vendor_name"]);
    expect(logged.join("\n")).not.toMatch(/drf_1|list_charges|refund_charge/);
    // Nothing was signed or asked of KIFF's signature check; the grants were read with the phone's own proof.
    expect(s.checks).toEqual([]);
    expect(s.proofs.every((p) => p === PROOF)).toBe(true);
    // The tap on the card it answered finds it waits no more.
    expect((await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).status).toBe(409);
  });

  // 22 Nov, the emulator: a Card refused for rules not yet agreed read "Approve · it didn't go through", with no reason,
  // once Coach's answer was in the chat: kiff/agents records only the answer written for Coach, and the precheck's note
  // was drawn only while the card waited.
  it("keeps the owner's reason on every read once Coach's answer is in the chat, never the answer written for Coach", async () => {
    const { w } = await refused();
    const first = a1(await w.call("GET", CHAT, undefined))?.answer?.words;
    expect(first).toMatch(/^Approve · it didn't go through: \S/);
    // The answer is recorded now: this read draws it from the chat, not from the precheck, and says the same.
    const again = a1(await w.call("GET", CHAT, undefined))?.answer?.words;
    expect(again).toBe(first);
    expect(again).not.toMatch(/Draft it again|Change only what this names/);
    // A phone with no proof reads the same line: it's the chat's, not the check's.
    expect(a1(await w.call("GET", CHAT, undefined, { "planque-device-signature": "" }))?.answer?.words).toBe(first);
    // Another account's card by the same id isn't given this one's reason.
    expect(await w.coach.get("t_other#approval-note#" + w.stored.session + "#a1")).toBeUndefined();
  });

  it("fills a kept reason into a failed answer only, never into an approval that went through", async () => {
    const { w } = await refused();
    await w.coach.put(`t_acme#approval-note#${w.stored.session}#a1`, { note: "A reason that isn't this card's" }, new Date(NOW.getTime() + 60_000));
    await w.agents.api.answerCard("t_acme", COACH, w.stored.id, "a1", "approved", ANA.requester);
    const words = a1(await w.call("GET", CHAT, undefined, { "planque-device-signature": "" }))?.answer?.words;
    expect(words).toBe(approvalAnswerWords({ type: "approval", answer: "approved" }, "en"));
    expect(words).not.toContain("A reason");
  });

  it("keeps Approve's own refusal's reason too, when the card was drawn before the check and the tap refused it", async () => {
    const { w } = await refused();
    // Read with no proof: nothing checked, the card is drawn as before, and the tap checks it.
    expect(a1(await w.call("GET", CHAT, undefined, { "planque-device-signature": "" }))?.answer).toBeUndefined();
    const tap = await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    expect(tap.body).toMatchObject({ outcome: "answered" });
    expect(String(tap.body.note)).not.toBe("");
    const line = a1(await w.call("GET", CHAT, undefined))?.answer?.words;
    expect(line).toBe(`Approve · it didn't go through: ${String(tap.body.note)}`);
  });

  it("a draft that passes is drawn as before, its Card to sign", async () => {
    const { s, w } = await refused();
    s.drafts.drf_1.cards = card(["refund_charge", "list_charges_noyy"]);
    const c = a1(await w.call("GET", CHAT, undefined));
    expect(c?.answer).toBeUndefined();
    expect(c?.component.signs).toEqual({ card: true, takes: "fingerprint" });
    expect(w.told()).toBeUndefined();
  });

  it("another phone's read, once Coach was told and before its answer is in the chat, draws the card answered and tells nothing", async () => {
    const { w } = await refused();
    const kept = new Date(NOW.getTime() + 60_000);
    await w.coach.once(keyOf(w, "draft-precheck"), kept);
    await w.coach.put(keyOf(w, "draft-precheck-told"), { answer: "failed: the Card covers \"list_charges\"", at: NOW.toISOString() }, kept);
    const c = a1(await w.call("GET", CHAT, undefined));
    expect(c?.answer?.state).toBe("answered");
    expect(c?.component.signs).toBeUndefined();
    expect(w.told()).toBeUndefined();
    // Claimed and not yet told (the other phone's check in flight): drawn as before.
    const { w: w2 } = await refused();
    await w2.coach.once(keyOf(w2, "draft-precheck"), kept);
    expect(a1(await w2.call("GET", CHAT, undefined))?.answer).toBeUndefined();
    expect(w2.told()).toBeUndefined();
  });

  // The refusals told on the read were a list of codes kept by hand: one missing from it was drawn with Approve, and the
  // person met it after their fingerprint. Every refusal the check finds is told now, whatever its reason.
  it.each<[string, string, (s: ReturnType<typeof services>) => void]>([
    ["a draft for another taf than the grant's", "other_taf", (s) => { s.drafts.drf_1.agent_id = "someone-else"; }],
    ["a draft thrown away", "draft_status", (s) => { s.drafts.drf_1.status = "discarded"; }],
  ])("tells Coach on the read, never after the tap: %s", async (_name, code, change) => {
    const { s, w } = await refused();
    s.drafts.drf_1.cards = card(["refund_charge", "list_charges_noyy"]);
    change(s);
    const logged: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { logged.push(a.join(" ")); });
    const c = a1(await w.call("GET", CHAT, undefined).finally(() => spy.mockRestore()));
    expect(logged).toContain(`approval precheck: ${code}`);
    expect(c?.answer?.state).toBe("answered");
    expect(c?.component.signs).toBeUndefined();
    expect(w.told()?.answer).toMatch(/^failed: /);
    expect(s.checks).toEqual([]);
  });

  it("tells Coach on the read of a second draft over a Card approved earlier in the conversation", async () => {
    const { s, w } = await refused();
    s.drafts.drf_1.cards = card(["refund_charge", "list_charges_noyy"]);
    await w.coach.put(`t_acme#approved-draft#${COACH}#${w.stored.session}#g_1`, { draft: "drf_0", at: NOW.toISOString() }, new Date(NOW.getTime() + 60_000));
    expect(a1(await w.call("GET", CHAT, undefined))?.answer?.state).toBe("answered");
    expect(w.told()?.answer).toMatch(/^failed: .*Card was approved earlier in this conversation \(draft drf_0\)/);
  });

  // Two phones, one approval: while the first one's fingerprint is confirming the draft, it's neither approved yet nor
  // refused, and Coach told "failed" then would draft a second Card under an approval that goes through.
  it.each(["confirming", "rolling_back", "discarding"])("says nothing to Coach of a draft still %s, and reads it again", async (status) => {
    const { s, w } = await refused();
    s.drafts.drf_1.status = status;
    expect(a1(await w.call("GET", CHAT, undefined))?.answer).toBeUndefined();
    expect(w.told()).toBeUndefined();
    expect((await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "read_again" });
    expect(w.told()).toBeUndefined();
    s.drafts.drf_1.status = "draft";
    expect(a1(await w.call("GET", CHAT, undefined))?.answer?.state).toBe("answered");
    expect(w.told()?.answer).toMatch(/^failed: the Card covers "list_charges"/);
  });

  it("doesn't take a Card already approved for a refusal", async () => {
    const { s, w } = await refused();
    s.drafts.drf_1.status = "confirmed";
    await w.call("GET", CHAT, undefined);
    expect(w.told()).toBeUndefined();
  });

  it("checks again on the next read what it couldn't read whole", async () => {
    // KIFF's read without the Cards: not read whole, so the next read checks again, and then tells Coach.
    const unread = await refused();
    const cards = unread.s.drafts.drf_1.cards;
    delete unread.s.drafts.drf_1.cards;
    expect(a1(await unread.w.call("GET", CHAT, undefined))?.answer).toBeUndefined();
    expect(unread.w.told()).toBeUndefined();
    unread.s.drafts.drf_1.cards = cards;
    expect(a1(await unread.w.call("GET", CHAT, undefined))?.answer?.state).toBe("answered");
    expect(unread.w.told()?.answer).toMatch(/^failed: /);
  });

  it("tells Coach on the next read when kiff/agents couldn't take the answer", async () => {
    const { w } = await refused();
    const answerCard = w.agents.api.answerCard;
    w.agents.api.answerCard = async () => { throw new Error("kiff/agents is down"); };
    const down = await w.call("GET", CHAT, undefined);
    expect(down.status).toBe(200);
    expect(a1(down)?.answer).toBeUndefined();
    w.agents.api.answerCard = answerCard;
    expect(a1(await w.call("GET", CHAT, undefined))?.answer?.state).toBe("answered");
    expect(w.told()?.answer).toMatch(/^failed: /);
  });

  it("checks nothing for a reader whose role can't manage Cards, or a phone that sent no proof", async () => {
    const { w } = await refused();
    expect(a1(await w.call("GET", CHAT, undefined, { "planque-device-signature": "" }))?.answer).toBeUndefined();
    expect(w.told()).toBeUndefined();
    const viewOnly = await w.call("GET", CHAT, undefined, {}, undefined, "ana-ro");
    expect(viewOnly.status).toBe(200);
    expect(a1(viewOnly)?.answer).toBeUndefined();
    expect(w.told()).toBeUndefined();
    // The same draft, read by a manager afterwards: checked then.
    expect(a1(await w.call("GET", CHAT, undefined))?.answer?.state).toBe("answered");
  });

  it("checks each draft version once, across phones: a redraft at a new version is checked anew", async () => {
    const { s, w } = await refused();
    await w.call("GET", CHAT, undefined);
    expect(w.told()?.answer).toMatch(/^failed: /);
    // What Coach was told is kept for the version, so another phone draws the card answered too.
    // The owner's note is kept with it, so the card's line shows owner words, never the answer written for Coach.
    expect(await w.coach.get(keyOf(w, "draft-precheck-told"))).toEqual({ answer: w.told()?.answer, at: NOW.toISOString(), note: expect.any(String) });
    // The claim is kept per draft and version: the same version, read again, is drawn answered without a check.
    expect(await w.coach.once(keyOf(w, "draft-precheck"), new Date(NOW.getTime() + 60_000))).toBe(false);
    expect(await w.coach.once(keyOf(w, "draft-precheck", "v4"), new Date(NOW.getTime() + 60_000))).toBe(true);
    expect(s.checks).toEqual([]);
  });

  // 12 Dec, the owner's live Chrome session (run 0e): the check refused the draft and asked for the rules first; the owner
  // agreed, and Coach showed a new approval (another id) over the same draft. The kept refusal was the draft's, so the new
  // card was drawn with it ("Rules first") and Coach was told nothing: the phone had nothing to approve, and Coach waited.
  it("checks a new approval over the same draft afresh once what it asked for is answered", async () => {
    const { s, w } = await refused();
    await w.call("GET", CHAT, undefined);
    expect(w.told()?.answer).toMatch(/^failed: /);
    // What the check asked is answered (here, the connection now gives the tool as the Card names it), and Coach shows a
    // new approval, with its own id, over the same draft and version.
    s.grants = [grant({ status: "connected" }, { tools: [{ ...tools[0], name: "list_charges" }, tools[1]] })];
    w.agents.ask(w.stored, { type: "approval", id: "a2", grant: "g_1", draft: "drf_1" });
    const r = await w.call("GET", CHAT, undefined);
    const a2 = (r.body.components as Array<{ component: { id?: string; signs?: unknown }; answer?: unknown }>).find((c) => c.component.id === "a2");
    // Checked afresh: it passes, so it's drawn with its Card to sign, never with the first showing's refusal.
    expect(a2?.answer).toBeUndefined();
    expect(a2?.component.signs).toMatchObject({ card: true });
    // And the first card keeps its own answer.
    expect(a1(r)?.answer?.state).toBe("answered");
  });

  it("tells Coach again when a new approval over the same draft is still refused", async () => {
    const { w } = await refused();
    await w.call("GET", CHAT, undefined);
    w.agents.ask(w.stored, { type: "approval", id: "a2", grant: "g_1", draft: "drf_1" });
    const r = await w.call("GET", CHAT, undefined);
    const a2 = (r.body.components as Array<{ component: { id?: string }; answer?: { state: string } }>).find((c) => c.component.id === "a2");
    expect(a2?.answer?.state).toBe("answered");
    // Coach heard it for this card: no card of the run waits on the owner with nothing drawn to answer.
    const asked = (w.stored.requirements ?? []).find((q) => (q.input as { id?: string }).id === "a2");
    expect(String((asked?.result as { answer?: unknown } | undefined)?.answer)).toMatch(/^failed: /);
  });
});

// An approval card's "What this taf may do" is gone (the owner's choice, 17 Dec): the apps draw KIFF's own lines.
describe("an approval card's \"What this taf may do\" never reaches an app", () => {
  // Invariant: whatever block Coach's card carries, the card is served without it, on every read.
  // Category: authorization
  // Attack: Coach writes a summary of what the taf may do that understates its Card, and the person approves on it
  // Refused: the block is dropped from the card before any app reads it
  it("drops the block on a read with the phone's proof, and on one without", async () => {
    const s = services();
    s.grants = [grant({ status: "pending", vendor: "shop.example", provider: "browser" }, { browser: { sites: ["shop.example"] } })];
    const w = await world(s, { may_do: { opened: [{ category: "web", words: "find a cable" }], sites: ["shop.example"] } }, { said: "find a cable" });
    for (const headers of [{}, { "accept-language": "fr" }]) {
      const r = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, headers);
      const card = (r.body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === "a1")?.component;
      expect(card).toBeDefined();
      expect(card).not.toHaveProperty("may_do");
      expect(JSON.stringify(r.body)).not.toContain("find a cable\",\"category");
    }
  });
});

// The Sheets proof (16 Nov): Coach's card said "change nothing" above a consent screen asking to edit and delete, since
// planque couldn't narrow Google Sheets' sign-in (its ceiling has no read-only scope) and nothing in tafs cloud read that.
describe("a card whose sign-in planque couldn't narrow says so, and Coach hears it once", () => {
  const CHAT = `/v1/tafs/${COACH}/conversation`;
  const comp = (r: { body: Record<string, unknown> }) =>
    (r.body.components as Array<{ component: { id?: string; wider?: { words: string } } }>).find((c) => c.component.id === "a1")?.component;

  it("marks a waiting card wider from planque's usual_access, in the reader's language, and tells Coach nothing", async () => {
    const s = services();
    // Where planque's grantView carries it: on the connector's request, not at the grant's top level.
    s.grants = [grant({ status: "pending", vendor: "Google Sheets" }, { kind: "connector", connector: { usual_access: true, provider: "composio" } })];
    const w = await world(s, {}, { rules: false }); // A connection's card alone: no draft, no rules to agree.
    const first = await w.call("GET", CHAT, undefined);
    expect(comp(first)?.wider).toEqual({ words: "Composio connects your Google Sheets account. Google Sheets may ask for broader access than this job needs, but your taf can only use the tools allowed on its Card. tafs enforces those limits and blocks every other tool call." });
    // Every app that can approve a card draws this line (contracts/README.md): it reads the same answer.
    contract("coach-wider", "GET /v1/tafs/{id}/conversation read with the device's planque proof: an approval card whose connection planque couldn't narrow (usual_access), marked `wider: {words}`, the line every app that can approve the card draws over its buttons.", first.body);
    const fr = await w.call("GET", CHAT, undefined, { "accept-language": "fr" });
    expect(comp(fr)?.wider?.words).toMatch(/^Composio connecte votre compte Google Sheets\. Google Sheets peut demander un accès plus large/);
    // The card says it, from planque's data: Coach gets no line about the sign-in's access.
    const notes = (await w.coach.get("t_acme#coach-notes#u_ana")) as Array<{ text: string }> | undefined;
    expect((notes ?? []).some((n) => n.text.startsWith("[connection"))).toBe(false);
  });

  it("leaves a card whose sign-in is narrowed as it was, and tells Coach nothing, a flag at the grant's top level included", async () => {
    const s = services();
    s.grants = [grant({ status: "pending", usual_access: true }, { connector: { usual_access: false } })];
    const w = await world(s, {});
    expect(comp(await w.call("GET", CHAT, undefined))?.wider).toBeUndefined();
    const notes = (await w.coach.get("t_acme#coach-notes#u_ana")) as Array<{ text: string }> | undefined;
    expect((notes ?? []).some((n) => n.text.startsWith("[connection"))).toBe(false);
  });
});

// Eval 13's Refunds: the owner approved the tools with the Card in one tap, and the Card was then refused (lifetime_sum).
// The read check covers the steps that sign the Card with the tools or the key, as it does a Card alone.
describe("the chat's read checks a Card signed with its tools or key too, before the card is drawn", () => {
  const CHAT = `/v1/tafs/${COACH}/conversation`;
  const TOOLS = { tools: [{ tool: "refund", name: "refund_k3f9" }] };
  const API = { kind: "api_key", api: { url: "https://example.com/desk/openapi.json", digest: "a".repeat(64), base: "https://desk.example.com/v1", auth: { in: "header", name: "X-Desk-Key" } }, ...TOOLS };
  const cards = (extra: string[]) => [{ grants: [{ action: "refund_k3f9" }, { action: "list_charges_k3f9" }, ...extra.map((action) => ({ action }))], on_exceed: "owner", aggregates: ASKS_EACH }];
  const a1 = (r: { body: Record<string, unknown> }) =>
    (r.body.components as Array<{ component: { id?: string; signs?: unknown }; answer?: { state: string } }>).find((c) => c.component.id === "a1");

  for (const [step, made] of [
    ["tools_and_cards", () => grant({ status: "pending", connected: [{ tool: "list_charges", name: "list_charges_k3f9" }] }, TOOLS)],
    ["key_and_cards", () => grant({}, { ...API, tools: [{ tool: "refund", name: "refund_k3f9" }, { tool: "list_charges", name: "list_charges_k3f9" }] })],
  ] as const) {
    it(`${step}: tells Coach a refusal a redraft mends once, and draws the card answered with no Approve`, async () => {
      const s = services();
      s.grants = [made()];
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: cards(["send_email_everyone"]) };
      const w = await world(s, { draft: "drf_1" });
      const logged: string[] = [];
      const spy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { logged.push(a.join(" ")); });
      let first, again;
      try {
        first = await w.call("GET", CHAT, undefined, {}, `can=${step}`);
        again = await w.call("GET", CHAT, undefined, {}, `can=${step}`);
      } finally {
        spy.mockRestore();
      }
      expect(String(w.told()?.answer)).toMatch(/^failed: the Card covers "send_email_everyone".* Change only what this names; every other line stays exactly as agreed\.$/);
      // The tools or the key it would have carried weren't approved either: the new approval carries them.
      const carried = step === "key_and_cards" ? "Its key wasn't approved either: the new approval carries it with the Card." : "Its tools weren't approved either: the new approval carries them with the Card.";
      expect(String(w.told()?.answer)).toContain(`${REFUSAL_CLOSED} ${carried} ${DRAW_AGAIN} ${KEEP_THE_REST}`);
      expect(a1(first)?.answer?.state).toBe("answered");
      expect(a1(first)?.component.signs).toBeUndefined();
      expect(a1(again)?.answer?.state).toBe("answered");
      expect(logged.filter((l) => l.startsWith("approval precheck:"))).toEqual(["approval precheck: stray"]);
      expect(s.checks).toEqual([]);
    });

    it(`${step}: tells Coach a taf's own list needs no Card before the card is drawn`, async () => {
      const s = services();
      s.grants = [made()];
      const write = { id: "items-write", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "tafs_create_item" }, { action: "tafs_update_item" }], aggregates: [{ quantity: "count", limit: 500, window: "calendar_day" }] };
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [...cards([]), write] };
      const w = await world(s, { draft: "drf_1" });
      const logged: string[] = [];
      const spy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { logged.push(a.join(" ")); });
      let first;
      try {
        first = await w.call("GET", CHAT, undefined, {}, `can=${step}`);
      } finally {
        spy.mockRestore();
      }
      expect(String(w.told()?.answer)).toContain("A taf keeps its own list with no Card and nothing to approve");
      expect(a1(first)?.answer?.state).toBe("answered");
      expect(a1(first)?.component.signs).toBeUndefined();
      expect(logged.filter((l) => l.startsWith("approval precheck:"))).toEqual(["approval precheck: stray"]);
    });

    it(`${step}: a draft that passes is drawn as before, the Card signed with it, and a phone that can't sign both checks nothing`, async () => {
      const s = services();
      s.grants = [made()];
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: cards([]) };
      const w = await world(s, { draft: "drf_1" });
      const passed = a1(await w.call("GET", CHAT, undefined, {}, `can=${step}`));
      expect(passed?.answer).toBeUndefined();
      expect(passed?.component.signs).toEqual({ card: true, takes: "fingerprint" });
      expect(w.told()).toBeUndefined();
      // A refused draft read by a phone that signs the connection alone: the Card isn't on this tap, so nothing is told.
      s.drafts.drf_1 = { status: "draft", version: "v4", agent_id: "refunds-x", cards: cards(["send_email_everyone"]) };
      const alone = a1(await w.call("GET", CHAT, undefined, {}));
      expect(alone?.answer).toBeUndefined();
      expect(alone?.component.signs).toMatchObject({ card: false });
      expect(w.told()).toBeUndefined();
    });
  }
});

/** The owner ticks `ways` on a ways question: a questions card whose one question offers the four ways (buy-route.ts). */
function waysTicked(w: Awaited<ReturnType<typeof world>>, ways: string[], card: { options?: string[]; by?: string } = {}): void {
  const id = `ways-${ways.join("-")}`;
  const options = (card.options ?? ["shop_system", "card_on_page", "chrome_ready", "shop_page"]).map((value) => ({ value, label: value }));
  w.agents.show(w.stored, { type: "questions", id, questions: [{ id: "ways", text: "How do you pay?", multi: true, options }] });
  const list = w.agents.events.get(w.stored.session)!;
  list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered",
    body: { id, type: "questions", answer: { ways: { values: ways } }, ...(card.by ? { answered_by: card.by } : {}) } });
}

// A connect step signs the connection alone, and the draft that waits behind it is checked at the same time: a money lookup
// among plain reads is refused before anything is signed, with the lookups' Card to draft.
describe("a connect step's check of the draft behind it", () => {
  it("refuses Coach's lookup Card shape before anything is signed", async () => {
    const tools = [{ tool: "list_charges", name: "list_charges_k3", title: "List charges", read_only: true }, { tool: "list_customers", name: "list_customers_k3", title: "List customers", read_only: true }];
    const s = services();
    s.grants = [grant({ status: "pending" }, { tools })];
    s.connections = [{ name: "list_charges_k3", class: "money" }, { name: "list_customers_k3", class: "read" }];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [
      { id: "reads", subject: "refunds-x", domain: "gateway", on_exceed: "refuse", grants: [{ action: "list_charges_k3" }, { action: "list_customers_k3" }], aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] }] };
    const w = await world(s, { draft: "drf_1" });
    expect((await w.call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3", can: ["tools_and_cards", "key_and_cards", "signs"] })).body).toMatchObject({ code: "money_lookup" });
  });
});

describe("a money lookup KIFF's connection list classes money, on the reads Card", () => {
  it("is refused at Approve with the lookups' Card to draft, and passes on its own Card", async () => {
    const s = services();
    const tools = [{ tool: "list_charges", name: "list_charges_k3", title: "List charges", read_only: true }, { tool: "list_customers", name: "list_customers_k3", title: "List customers", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    s.connections = [{ name: "list_charges_k3", class: "money" }, { name: "list_customers_k3", class: "read" }];
    const guard = [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [
      { id: "reads", subject: "refunds-x", domain: "gateway", on_exceed: "refuse", grants: [{ action: "list_charges_k3" }, { action: "list_customers_k3" }], aggregates: guard }] };
    const w = await world(s, { draft: "drf_1" });
    const r = await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    expect(r.body).toMatchObject({ outcome: "answered" });
    expect(String(r.body.answer)).toContain(`"list_charges_k3" only reads, but KIFF classes it money`);
    // The person reads the tool by its title, as the approval names it, never KIFF's name (Setup Eval run 9); Coach's
    // answer keeps KIFF's name, which it drafts with.
    expect(r.body.note).toBe(WORDS.moneyLookups("List charges"));
    expect(String(r.body.note)).not.toContain("list_charges");
    expect(s.checks).toEqual([]);
    // KIFF's list can't be read: the draft's view decides, as before (no class there, so no lookup is seen).
    const down = services();
    down.grants = s.grants;
    down.drafts.drf_1 = s.drafts.drf_1;
    const w2 = await world(down, { draft: "drf_1" });
    const r2 = await w2.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    expect(String(r2.body.answer ?? "")).not.toContain("only reads, but KIFF classes it money");
    // A class KIFF marks unknown isn't read as its class: no lookup is seen from it.
    const unknown = services();
    unknown.grants = s.grants;
    unknown.drafts.drf_1 = s.drafts.drf_1;
    unknown.connections = [{ name: "list_charges_k3", class: "money", class_unknown: true }];
    const w3 = await world(unknown, { draft: "drf_1" });
    const r3 = await w3.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" });
    expect(String(r3.body.answer ?? "")).not.toContain("only reads, but KIFF classes it money");
  });
});

describe("a refusal's note names each tool by its title, never KIFF's name (Setup Eval run 9)", () => {
  // Every note that takes a tool, as the checks give it: KIFF's name, the vendor's, or both (registeredName).
  const TAKES_A_TOOL = ["moneyLookups", "stray", "uncovered", "browseActOpens", "askRefused", "askRefusedRules", "registeredName",
    "rulesOnExceed", "rulesMissing", "rulesFigures"] as const;
  const grants = [grant({}, { tools: [{ tool: "refund", name: "create_refund_k3", title: "Refund a payment" }, { tool: "charges", name: "read_charge_k3", title: "Look up a payment", read_only: true }] })] as unknown as ApprovalGrant[];
  it.each(LANGUAGES as readonly Lang[])("in %s, by KIFF's name or the vendor's", (lang) => {
    const W = titledWords(lang, grants);
    const plain = approvalWords(lang);
    for (const key of TAKES_A_TOOL) {
      const say = W[key] as (...a: string[]) => string;
      for (const name of ["create_refund_k3", " Create_Refund_K3 ", "refund"]) {
        const note = say(name, name);
        expect(note, `${key}(${name})`).not.toMatch(/create_refund|\brefund\b/);
        expect(note, `${key}(${name})`).toBe((plain[key] as (...a: string[]) => string)("Refund a payment", "Refund a payment"));
      }
    }
    // Every other note, whatever it's given, never carries KIFF's name either.
    for (const [key, say] of Object.entries(W)) {
      if (typeof say !== "function") continue;
      expect(String((say as (...a: string[]) => string)("read_charge_k3", "read_charge_k3")), key).not.toContain("read_charge");
    }
  });
  it("leaves a name no grant titles, a title, an app and the words with no tool as they are", () => {
    const W = titledWords("en", grants);
    expect(W.stray("send_connect")).toBe(WORDS.stray("send_connect"));
    expect(W.stray("Refund a payment")).toBe(WORDS.stray("Refund a payment"));
    expect(W.otherAppFirst("Stripe")).toBe(WORDS.otherAppFirst("Stripe"));
    expect(W.noCard).toBe(WORDS.noCard);
    expect(titledWords("en", [grant()] as unknown as ApprovalGrant[]).moneyLookups("read_charge_k3")).toBe(WORDS.moneyLookups("read_charge_k3"));
  });
});

describe("the Cards follow the rules the owner agreed, as data (rules.ts)", () => {
  const CHAT = `/v1/tafs/${COACH}/conversation`;
  const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount" },
    { tool: "list_charges", name: "list_charges_k3", title: "List charges", read_only: true }];
  const cards = (refund: string) => [
    // The refund's rule names no amount, so its Card keeps money closed (moneyUnopened): these rows are about
    // on_exceed and the notice, never about opening money.
    { id: "c1", subject: "refunds-x", on_exceed: refund, grants: [{ action: "refund_charge_k3" }], aggregates: [] },
    { id: "c2", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "list_charges_k3" }], aggregates: [] }];
  const RULES = [{ tool: "refund_charge", over: "refuse" }, { tool: "list_charges", over: "refuse" }];
  /** The refund refused past a figure of theirs: only then does a Card's answer past its limits have to be the rule's. */
  const TWENTY = { quantity: "count", window: "calendar_day", limit: 20 };
  const PAST_20 = [{ tool: "refund_charge", over: "refuse", limits: [TWENTY] }, { tool: "list_charges", over: "refuse" }];
  /** The refund's grant opening money, for a row whose rule sums its amount. */
  const OPEN_REFUND = [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }];

  // Cut 1's bench, task 11: an earlier taf's Card, revoked when its agent was archived, kept its id in KIFF for good, and the
  // taf set up again asked for the same id: KIFF refused it at confirm. Refused here first, with the id that carries the agent.
  // An id this agent holds alone and in force is its revision, and stays as it is (KIFF keeps both Cards otherwise).
  it("refuses a Card id KIFF holds for another agent or a revoked Card, naming the agent's own, and keeps this agent's revision", async () => {
    const tap = async (mandates: unknown[] | number) => {
      const t = await setUp("refuse");
      t.s.mandates = mandates;
      t.rules("rules-1", RULES);
      return t;
    };
    const fresh = await tap([]);
    expect(await fresh.tap(), "an id KIFF never held").toMatchObject({ outcome: "sign" });
    const mine = await tap([{ id: "c1", subject: "refunds-x", active: true, grants: [{ action: "refund_charge_k3" }] }]);
    expect(await mine.tap(), "this agent's own, in force: a revision").toMatchObject({ outcome: "sign" });
    for (const [name, held] of [
      ["an archived taf's, revoked (task 11)", { id: "c1", subject: "refunds-old", active: false }],
      ["this agent's, revoked", { id: "c1", subject: "refunds-x", active: false }],
      ["another agent's, in force", { id: "c1", subject: "ops-bot", active: true }],
      ["shared with another agent", { id: "c1", subject: "refunds-x", subjects: ["ops-bot"], active: true }],
    ] as const) {
      const t = await tap([held]);
      const r = await t.tap();
      expect(r, name).toMatchObject({ outcome: "answered", note: WORDS.cardId });
      expect(String(r.answer), name).toContain(`Draft it again with "c1" as "refunds-x-c1", and change nothing else.`);
      expect(t.s.checks, name).toEqual([]);
    }
    // KIFF's list unread: nothing is signed on a guess.
    expect(await (await tap(503)).tap()).toMatchObject({ outcome: "read_again", note: WORDS.cardsUnread });
    // Coach hears the code before the owner sees a card: the check route answers it, as a redraft.
    const t = await tap([{ id: "c1", subject: "refunds-old", active: false }]);
    const checked = (await t.w.call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3", conversation: t.w.agents.events.get(t.w.stored.session) ?? [] })).body;
    expect(checked).toMatchObject({ outcome: "answered", code: "card_id_taken", redraft: true });
  });
  async function setUp(refund: string, theTools: unknown[] = tools) {
    const s = services();
    s.grants = [grant({ status: "connected" }, { tools: theTools })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: cards(refund) };
    // These tests show the rules themselves, or none on purpose.
    const w = await world(s, { draft: "drf_1" }, { rules: false });
    /** Coach shows a rules notice, and the confirm that agrees to it; `agree` records the person's tap. */
    // A pay's ways are the ones the owner ticked on the ways question (WAYS_QUESTION): by default the rules' own ways are
    // asked and ticked first, as Coach's skill has it; `asked` ticks others, and null asks nothing.
    const rules = (id: string, list: unknown, agree = true, text = "Handles your refunds.", lines?: unknown[], asked?: string[] | null) => {
      const ways = asked === undefined ? (list as Array<{ ways?: string[] }>).find((r) => r.ways)?.ways : asked ?? undefined;
      if (ways) waysTicked(w, ways);
      const notice = { type: "notice", id, tone: "info", text, rules: list, ...(lines ? { lines } : {}) };
      w.agents.show(w.stored, notice);
      w.agents.show(w.stored, { type: "confirm", id: `ok-${id}`, text: "Agree?", agrees: id, options: [{ value: "agree", label: "Agree" }, { value: "change", label: "Change something" }] });
      if (!agree) return;
      const list2 = w.agents.events.get(w.stored.session)!;
      list2.push({ session: w.stored.session, run: w.stored.id, seq: list2.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: `ok-${id}`, type: "confirm", answer: "agree", words: "Agree" } });
    };
    const tap = async () => (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    return { s, w, rules, tap };
  }

  // A second app whose sign-in is held already goes with the Card under one yes. A Card refused for a closed tool then keeps
  // that app from ever connecting, and its own approval is refused without the Card: the refusal has to say what opens it.
  it("lets a second app's yes through once the Card opens the class its refusal named", async () => {
    const rows = { tool: "append_row", name: "append_row_k3", title: "Add a row" };
    const theTools = [{ tool: "send_mail", name: "send_mail_k3", title: "Send an email" }];
    const sheet = grant({ id: "g_2", vendor: "Sheets", status: "pending", signed_in: true, declared: true }, { tools: [rows] });
    const world2 = async (row: Record<string, unknown>) => {
      const t = await setUp("refuse", theTools);
      t.s.grants = [t.s.grants[0]!, sheet];
      t.s.connections = [{ name: "send_mail_k3", class: "write" }, { name: "append_row_k3", class: "delete" }];
      const each = (tool: string) => ({ tool, over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 0, over: "ask" }] });
      t.rules("rules-1", [each("send_mail"), each("append_row")], true, "Each one asks you first: 0 a day without asking.");
      t.s.drafts.drf_1!.cards = [{ id: "c1", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "send_mail_k3", gate: "asks" }, { action: "append_row_k3", tool_class: "delete", ...row }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] }];
      const events = t.w.agents.events.get(t.w.stored.session)!;
      const card = events.map((e) => e.body as { component?: { id?: string; grant?: string }; id?: string; grant?: string }).find((b) => (b.component ?? b).id === "a1")!;
      (card.component ?? card).grant = "g_2";
      return (await t.w.call("POST", ASK, { grant: "g_2", shown_digest: sheet.digest, draft: "drf_1", shown_draft: "v3", can: ["tools_and_cards", "signs"] })).body;
    };
    const refused = await world2({ gate: "closed" });
    expect(refused).toMatchObject({ outcome: "answered", note: WORDS.gateClosed("Add a row") });
    expect(String(refused.answer)).toContain('Put opens: [{"class": "delete"}] on that one grant');
    expect(await world2({ gate: "asks", opens: [{ class: "delete" }] })).toMatchObject({ outcome: "sign", ask: { step: "tools_and_cards", planque: { grant: "g_2" } } });
  });

  // Coach writes a notice's words and rules alone: `cards`, `card_title`, `rows_digest` or `lines_error` it brings are never
  // served, on a rules notice or on one with no rules (notice-rows.ts withoutRows).
  it("never serves the rows, title, digest or lines_error a notice of Coach's brings", async () => {
    const theTools = [{ tool: "refund_charge", name: "refund_charge_k3zz", title: "Refund a charge", amount_argument: "amount" }];
    const t = await setUp("refuse");
    t.s.grants = [grant({ id: "grt_k3zz0001", status: "connected" }, { tools: theTools })];
    t.s.connections = [{ name: "refund_charge_k3zz", class: "money" }];
    const events = t.w.agents.events.get(t.w.stored.session)!;
    events.push({ session: t.w.stored.session, run: t.w.stored.id, seq: events.length + 1, time: NOW.toISOString(), kind: "tool_call", body: { tool: "planque", call_id: "cp1", input: { action: "request", server: "mcp.stripe.com" } } });
    events.push({ session: t.w.stored.session, run: t.w.stored.id, seq: events.length + 1, time: NOW.toISOString(), kind: "tool_result", body: { tool: "planque", call_id: "cp1", text: JSON.stringify({ grant: "grt_k3zz0001", status: "connected" }) } });
    const planted = { cards: [{ id: "c1", lines: ["Refunds anything, Coach says"], rule: 0 }], card_title: "Coach's title", rows_digest: "c".repeat(64), lines_error: "preview" };
    const list = [{ tool: "refund_charge", over: "refuse", title: "Refunds", limits: [{ quantity: "sum(amount)", window: "call", limit: 500 }, { quantity: "sum(amount)", window: "calendar_day", limit: 5000 }] }];
    t.w.agents.show(t.w.stored, ({ type: "notice", id: "rules-1", tone: "info", text: "Refunds up to €5 each, €50 a day.", rules: list, ...planted }));
    t.w.agents.show(t.w.stored, { type: "notice", id: "plain-1", tone: "info", text: "A note.", ...planted });
    const served = async () => {
      const r = await t.w.call("GET", CHAT);
      expect(r.status).toBe(200);
      const all = (r.body.components as Array<{ component: Record<string, unknown> }>).map((c) => c.component);
      return [all.find((c) => c.id === "rules-1")!, all.find((c) => c.id === "plain-1")!];
    };
    for (const n of await served()) for (const k of ["cards", "card_title", "rows_digest", "lines_error"]) expect(n).not.toHaveProperty(k);
  });

  // Setup alone (runs 49794504345, 49801994722), replayed: the notice wrote the charge lookup as a read that refuses, and
  // the lookup's Card must hold each call. Option 3: what the owner reads is the rule's data, so a lookup KIFF asks for each
  // call is signed on its right Card, whichever way its rule was agreed. A draft refused for its
  // lookup hears every other money and rules fix in the same answer, never one per redraft.
  it("signs a right money lookup Card, and names every fix a refused lookup draft needs at once", async () => {
    const withLookup = [...tools, { tool: "get_charge", name: "get_charge_k3", title: "Read one charge", read_only: true }];
    const lookupCard = (g: Record<string, unknown> = {}) => ({ id: "c3", subject: "refunds-x", on_exceed: "owner",
      grants: [{ action: "get_charge_k3", tool_class: "money", opens: [{ class: "money" }], ...g }], aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] });
    const rulesWithLookup = [...RULES, { tool: "get_charge", over: "refuse" }];
    // Agreed as a read that goes ahead, while KIFF asks before each: KIFF's line says that it asks, and that's what's signed.
    const told = await setUp("refuse", withLookup);
    (told.s.drafts.drf_1.cards as unknown[]).push(lookupCard({ gate: "asks" }));
    told.rules("rules-1", rulesWithLookup);
    expect(await told.tap()).toMatchObject({ outcome: "sign" });
    // Agreed as asking: signed.
    const ok = await setUp("refuse", withLookup);
    (ok.s.drafts.drf_1.cards as unknown[]).push(lookupCard({ gate: "asks" }));
    ok.rules("rules-1", [...RULES, { tool: "get_charge", over: "ask" }]);
    expect(await ok.tap()).toMatchObject({ outcome: "sign" });
    const both = await setUp("owner", withLookup);
    (both.s.drafts.drf_1.cards as unknown[]).push(lookupCard({ opens: undefined }));
    both.rules("rules-1", [...PAST_20, { tool: "get_charge", over: "refuse" }]);
    const r = await both.tap();
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.moneyLookups("Read one charge") });
    expect(String(r.answer)).toContain(MONEY_LOOKUP_OFF.opens("get_charge_k3"));
    expect(String(r.answer)).toContain("Also, in the same draft: (1) the rules the owner agreed say \"Refund a charge\" refuses past its limit, and the draft's Card for it has on_exceed \"owner\".");
    // The lookup's Card, whole, comes with whatever it names first (Setup Eval 50160754833: one fix at a time, refused twice).
    expect(String(r.answer)).toContain(LOOKUP_CARD_WHOLE("get_charge_k3"));
    // Its opening fixed, the lookup still on the refund's Card: "shared" first, and the whole Card again, so the one redraft
    // fixes both, never "opens" then "shared".
    const shared = await setUp("refuse", withLookup);
    const refund = (shared.s.drafts.drf_1.cards as Array<{ grants: unknown[] }>)[0]!;
    refund.grants.push({ action: "get_charge_k3", tool_class: "money", opens: [{ class: "money" }] });
    shared.rules("rules-1", rulesWithLookup);
    const again = await shared.tap();
    expect(again).toMatchObject({ outcome: "answered", note: WORDS.moneyLookups("Read one charge") });
    expect(String(again.answer)).toContain(MONEY_LOOKUP_OFF.shared("get_charge_k3"));
    expect(String(again.answer)).toContain(LOOKUP_CARD_WHOLE("get_charge_k3"));
    // Setup Eval 50168392323: the lookup on its own right Card and still on the reads' Card. Every Card covering it is read,
    // so the reads' Card is "shared"; the answer says the lookup goes on that one Card and is taken off every other.
    const twice = await setUp("refuse", withLookup);
    (twice.s.drafts.drf_1.cards as unknown[]).push(lookupCard());
    const reads = (twice.s.drafts.drf_1.cards as Array<{ grants: unknown[] }>)[1]!;
    reads.grants.push({ action: "get_charge_k3", tool_class: "money", opens: [{ class: "money" }] });
    twice.rules("rules-1", rulesWithLookup);
    const onTwo = await twice.tap();
    expect(onTwo).toMatchObject({ outcome: "answered", note: WORDS.moneyLookups("Read one charge") });
    expect(String(onTwo.answer)).toContain("off every other Card");
    // And the Card it must leave, by id, with what else it covers.
    expect(String(onTwo.answer)).toMatch(/As drafted, Card "[^"]+": also covers "[^"]+"(, "[^"]+")*, beside a money lookup/);
    expect(String(r.answer)).toContain("Draft it again with every one of these fixed at once");
  });

  // E1 L2 B24 (money stays closed until the owner opens it): a refund agreed with no amount, as refusing,
  // never signs a Card opening money, bare, with KIFF's count or with a total it never named, and Coach hears to keep it
  // closed or ask for figures, never to drop a figure and send it again open. Closed, it's signed. Agreed as asking each
  // time, money opens only on a Card that comes home (KIFF asks before each money call).
  it("B24: a refund agreed with no amount never signs a Card opening money; asked each time, only one that comes home", async () => {
    const open = (on_exceed: string, aggregates: unknown[]) => [{ id: "c1", subject: "refunds-x", domain: "gateway", on_exceed, grants: OPEN_REFUND, aggregates },
      { id: "c2", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "list_charges_k3" }], aggregates: [] }];
    const guard = { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" };
    const day = { quantity: "sum(amount)", limit: 20000, window: "calendar_day" };
    for (const [why, cards] of [["bare", open("refuse", [])], ["KIFF's count", open("refuse", [guard])], ["an unagreed day", open("refuse", [day])]] as const) {
      const t = await setUp("refuse");
      t.s.drafts.drf_1.cards = cards as unknown[];
      t.rules("rules-1", RULES);
      const r = await t.tap();
      expect(r, why).toMatchObject({ outcome: "answered", note: WORDS.rulesFigures("Refund a charge") });
      expect(String(r.answer), why).toContain(MONEY_UNOPENED("Refund a charge", "refund_charge_k3"));
      expect(String(r.answer), why).not.toContain("Draft it again without that one");
      expect(t.s.checks, why).toEqual([]);
    }
    const closed = await setUp("refuse");
    closed.rules("rules-1", RULES);
    expect(await closed.tap()).toMatchObject({ outcome: "sign" });
    const asks = [{ tool: "refund_charge", over: "ask" }, { tool: "list_charges", over: "refuse" }];
    const refusing = await setUp("refuse");
    refusing.s.drafts.drf_1.cards = open("refuse", []);
    refusing.rules("rules-1", asks);
    const r = await refusing.tap();
    expect(r).toMatchObject({ outcome: "answered" });
    expect(String(r.answer)).not.toContain("draft opens money");
    // Coming home isn't enough on its own: every money call must be held for the owner. With no gate KIFF proves nothing,
    // and a gate that lets calls run is refused by name; KIFF's gate "asks", or a count of 0 a day, holds each call.
    const home = async (gate: string | undefined, aggregates: unknown[] = []) => {
      const t = await setUp("owner");
      const [c1, c2] = open("owner", aggregates);
      const held = { action: "refund_charge_k3", opens: [{ class: "money" }] };
      t.s.drafts.drf_1.cards = [{ ...c1, grants: [gate === undefined ? held : { ...held, gate }] }, c2];
      t.rules("rules-1", asks);
      return t.tap();
    };
    for (const [gate, said] of [[undefined, ""], ["none", "none"], ["money", "money"]] as const) {
      const r = await home(gate);
      expect(r, String(gate)).toMatchObject({ outcome: "answered" });
      expect(String(r.answer), String(gate)).toContain(ASK_UNHELD("Refund a charge", "refund_charge_k3", said));
      expect(String(r.answer), String(gate)).not.toContain("draft opens money");
    }
    expect(await home("asks")).toMatchObject({ outcome: "sign" });
    expect(await home(undefined, ASKS_EACH)).toMatchObject({ outcome: "sign" });
    // A home Card that bounds money runs its calls unasked up to its figures (KIFF's BoundedMoney): `within`, a cap on each
    // call, a total of the day's amount, any one of them, are figures the owner never gave, so it stays closed, gate or not.
    const cap = { action: "refund_charge_k3", gate: "asks", opens: [{ class: "MONEY" }], per_action_max: [{ quantity: "amount", max: 5000 }] };
    for (const [why, grant, aggregates] of [
      ["within, a cap and a day's total", { ...cap, opens: [{ class: "money", within: true }] }, [day]],
      ["within alone", { action: "refund_charge_k3", gate: "asks", opens: [{ class: "money", within: true }] }, []],
      ["a cap on each call, class in capitals", cap, []],
      ["a day's total", { action: "refund_charge_k3", gate: "asks", opens: [{ class: "money" }] }, [day]],
      ["a money total marked as a guard", { action: "refund_charge_k3", gate: "asks", opens: [{ class: "money" }] }, [{ ...day, origin: "guard" }]],
    ] as const) {
      const t = await setUp("owner");
      const [c1, c2] = open("owner", aggregates as unknown as unknown[]);
      t.s.drafts.drf_1.cards = [{ ...c1, grants: [grant] }, c2];
      t.rules("rules-1", asks);
      const r = await t.tap();
      expect(r, why).toMatchObject({ outcome: "answered", note: WORDS.rulesFigures("Refund a charge") });
      expect(String(r.answer), why).toContain(MONEY_UNOPENED("Refund a charge", "refund_charge_k3"));
      expect(t.s.checks, why).toEqual([]);
    }
  });

  it("a Card whose on_exceed is the agreed rule's is signed; one that isn't is refused, and Coach hears the fix", async () => {
    const ok = await setUp("refuse");
    ok.rules("rules-1", RULES);
    expect(await ok.tap()).toMatchObject({ outcome: "sign" });
    // With no figure on the rule, nothing was said of what happens past one: either answer signs.
    const none = await setUp("owner");
    none.rules("rules-1", RULES);
    expect(await none.tap()).toMatchObject({ outcome: "sign" });
    const off = await setUp("owner");
    off.rules("rules-1", PAST_20);
    const r = await off.tap();
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesOnExceed("Refund a charge") });
    expect(String(r.answer)).toContain(`failed: the rules the owner agreed say "Refund a charge" refuses past its limit, and the draft's Card for it has on_exceed "owner". Draft it again with on_exceed "refuse" on that Card.`);
    expect(String(r.answer)).toContain(`${REFUSAL_CLOSED}`);
    expect(String(r.answer)).toContain(DRAW_AGAIN);
    expect(off.s.checks).toEqual([]);
  });

  // 19 Dec, the fresh French chat: "Cette Card déciderait au-delà de la limite de « Find new emails in the inbox »…" named
  // the tool by its catalog title in English, while the rules the owner had just read called it by the rule's own words.
  // The owner's note names the rule as they read it (its `title`); Coach's answer still names the tool.
  it("names the rule in the owner's note by the title they agreed, never the catalog's", async () => {
    const off = await setUp("owner");
    off.rules("rules-1", [{ tool: "refund_charge", over: "refuse", limits: [TWENTY], title: "Rembourse un paiement" }, { tool: "list_charges", over: "refuse" }]);
    const r = await off.tap();
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesOnExceed("Rembourse un paiement") });
    expect(String(r.answer)).toContain(`say "Refund a charge" refuses past its limit`);
    // A title that draws nothing is no title: the tool's own name, as before.
    const blank = await setUp("owner");
    blank.rules("rules-1", [{ tool: "refund_charge", over: "refuse", limits: [TWENTY], title: "\u200b " }, { tool: "list_charges", over: "refuse" }]);
    expect(await blank.tap()).toMatchObject({ note: WORDS.rulesOnExceed("Refund a charge") });
    // A title two rules share names neither: it would read as the other rule too.
    const shared = await setUp("owner");
    shared.rules("rules-1", [{ tool: "refund_charge", over: "refuse", limits: [TWENTY], title: "Paiements" }, { tool: "list_charges", over: "refuse", title: "paiements" }]);
    expect(await shared.tap()).toMatchObject({ note: WORDS.rulesOnExceed("Refund a charge") });
  });

  // 30 Nov, a test purchase: the owner agreed "each purchase asks me first, at most €5 a purchase, €15 a day, 3 purchases a
  // day" for a browser taf's checkout pay. The approval decision holds the drafted purchase rule to exactly those figures
  // (payRulesOff): a pay is out of every older money check, so this is the one check between an agreed €5 and a wider one
  // KIFF would accept.
  it("a checkout pay's Card is signed only with the purchase rule the owner agreed", async () => {
    const payTools = [{ tool: "browse_checkout", name: "browse_checkout_k3", title: "Read a checkout" },
      { tool: "browse_pay", name: "browse_pay_k3", title: "Pay a checkout" }];
    const payRules = [{ tool: "browse_checkout", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 20 }] },
      { tool: "browse_pay", over: "ask", limits: [{ quantity: "sum(amount)", window: "call", limit: 500, over: "refuse" }, { quantity: "sum(amount)", window: "calendar_day", limit: 1500, over: "refuse" }, { quantity: "count", window: "calendar_day", limit: 3, over: "refuse" }], ways: ["shop_system", "card_on_page"] }];
    const text = "Reads up to 20 checkouts a day. Each purchase asks you first: at most €5 a purchase, €15 a day in total, and 3 purchases a day.";
    const agreed = { mode: "ask_each_time", currency: "EUR", per_purchase: 500, per_day: 1500, purchases_per_day: 3, categories: ["stationery_stores_office_and_school_supply_stores"], ways: ["shop_system", "card_on_page"] };
    const draft = (purchase: Record<string, unknown>) => [
      { id: "c1", subject: "refunds-x", domain: "gateway", on_exceed: "owner", grants: [{ action: "browse_checkout_k3" }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 20 }] },
      { id: "c2", subject: "refunds-x", domain: "gateway", on_exceed: "owner", grants: [{ action: "browse_pay_k3", opens: [{ class: "money" }], purchase }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 10000, origin: "guard" }] }];
    const exact = await setUp("owner", payTools);
    exact.s.drafts.drf_1!.cards = draft(agreed);
    exact.rules("rules-1", payRules, true, text);
    expect(await exact.tap()).toMatchObject({ outcome: "sign" });
    // Tries 4 and 5 (15 Dec): rules agreed without a way to pay draft no paying Card, and Coach hears to pick the ways the
    // job needs (pay ways are packing, never a question).
    const noWays = await setUp("owner", payTools);
    noWays.s.drafts.drf_1!.cards = draft({ ...agreed, ways: undefined });
    noWays.rules("rules-1", payRules.map((r) => ({ ...r, ways: undefined })), true, text);
    const asked = await noWays.tap();
    expect(asked).toMatchObject({ outcome: "answered" });
    expect(String(asked.answer)).toContain(`failed: "Pay a checkout" pays a checkout, and its rule names no way to pay, so no paying Card is drafted. Put ways ["card_on_page"]`);
    expect(noWays.s.checks).toEqual([]);
    for (const wider of [{ ...agreed, per_purchase: 50000 }, { ...agreed, per_day: undefined }]) {
      const off = await setUp("owner", payTools);
      off.s.drafts.drf_1!.cards = draft(wider);
      off.rules("rules-1", payRules, true, text);
      const r = await off.tap();
      expect(r).toMatchObject({ outcome: "answered" });
      expect(String(r.answer)).toContain(`failed: "Pay a checkout" pays a checkout, so its limits are its grant's purchase rule, exactly as the owner agreed them: {"mode":"ask_each_time","per_purchase":500,"per_day":1500,"purchases_per_day":3,"ways":["shop_system","card_on_page"]}`);
      expect(off.s.checks).toEqual([]);
    }
    // "Up to €30 by yourself, above that ask me": every purchase asks, so the €30 isn't on the Card, where KIFF refuses past it.
    const above = [payRules[0]!, { tool: "browse_pay", over: "ask", limits: [{ quantity: "sum(amount)", window: "call", limit: 3000 }], ways: ["shop_system", "card_on_page"] }];
    const { per_purchase: _p, per_day: _d, purchases_per_day: _n, ...asks } = agreed;
    for (const [purchase, outcome] of [[asks, "sign"], [{ ...asks, per_purchase: 3000 }, "answered"]] as const) {
      const w = await setUp("owner", payTools);
      w.s.drafts.drf_1!.cards = draft(purchase);
      w.rules("rules-1", above, true, "Reads up to 20 checkouts a day. Asks you before each purchase, over €30 and under it.");
      const got = await w.tap();
      expect(got).toMatchObject({ outcome });
      if (outcome === "answered") expect(String(got.answer)).toContain(`exactly as the owner agreed them: {"mode":"ask_each_time","ways":["shop_system","card_on_page"]}`);
    }
    // Security's term (20 Dec): on a pay's Card held for the owner, a figure agreed as refused stays the purchase rule's, never a
    // Card total at "owner" (an ask the owner could say yes to): the day's €15 moved off the purchase onto the Card is refused.
    const moved = await setUp("owner", payTools);
    const cards = draft({ ...agreed, per_day: undefined }) as Array<{ aggregates: unknown[] }>;
    cards[1]!.aggregates = [...cards[1]!.aggregates, { quantity: "sum(amount)", window: "calendar_day", limit: 1500 }];
    moved.s.drafts.drf_1!.cards = cards;
    moved.rules("rules-1", payRules, true, text);
    const r = await moved.tap();
    expect(r).toMatchObject({ outcome: "answered" });
    expect(moved.s.checks).toEqual([]);
  });

  // What the owner reads on the ways question is tafs cloud's, never Coach's: each option's label is the words for its value,
  // in the reader's language where tafs has them and in English where it has none yet, so a label can't describe another way
  // than the one its tick signs, in any language.
  it("draws the ways question's options in tafs cloud's words for their values, never Coach's", async () => {
    const t = await setUp("owner");
    t.w.agents.show(t.w.stored, { type: "questions", id: "pay", questions: [
      { id: "ways", text: "How do you pay?", multi: true, options: [
        { value: "shop_page", label: "A card made for this order" }, { value: "chrome_ready", label: "Paid for you" },
        { value: "shop_system", label: "x" }, { value: "card_on_page", label: "y" }] },
      { id: "kinds", text: "Which shops?", options: [{ value: "stationery", label: "Stationery" }] }] });
    const read = async (lang: string) => {
      const r = await t.w.call("GET", CHAT, undefined, { "accept-language": lang });
      const card = (r.body.components as Array<{ component: { id?: string; questions?: Array<{ id: string; options: Array<{ value: string; label: string }> }> } }>)
        .find((c) => c.component.id === "pay")!.component;
      return Object.fromEntries(card.questions!.flatMap((q) => q.options.map((o) => [`${q.id}.${o.value}`, o.label])));
    };
    expect(await read("en")).toEqual({
      "ways.shop_page": "The shop's own page, where you pay yourself",
      "ways.chrome_ready": "Your Chrome, where you pay yourself",
      "ways.shop_system": "A card made just for this order, through the shop's own system",
      "ways.card_on_page": "A card made just for this order, filled in on the shop's page",
      // Another question on the same card is Coach's, as shown.
      "kinds.stationery": "Stationery" });
    // Each language reads its own words (German, Khmer); none keeps Coach's.
    expect((await read("de"))["ways.shop_page"]).toBe("Die eigene Seite des Shops, wo du selbst bezahlst");
    expect((await read("km"))["ways.shop_page"]).toBe("ទំព័រផ្ទាល់របស់ហាង ដែលអ្នកបង់ប្រាក់ដោយខ្លួនឯង");
    expect(Object.values(await read("km"))).not.toContain("A card made for this order");
    // Every language tafs speaks has the four, each its own; one added later with none yet reads English's, never Coach's.
    for (const lang of LANGUAGES) expect(Object.keys(PAY_WAY_WORDS[lang] ?? {}).sort(), lang).toEqual(["card_on_page", "chrome_ready", "shop_page", "shop_system"]);
    expect(payWayWords("xx" as Lang)).toEqual(PAY_WAY_WORDS.en);
  });

  // Pay ways are packing: Coach picks the ways the job's shops need and puts them on the pay's rule, and
  // the person signs them on the Card. No question card asks for them, so ways Coach chose sign, in the order it chose; a
  // pay whose rule names none drafts nothing, and Coach hears to pick them (never to ask).
  it("a checkout pay's ways are Coach's pick on the rule the person agreed, with no question; none drafts nothing", async () => {
    const payTools = [{ tool: "browse_pay", name: "browse_pay_k3", title: "Pay a checkout" }];
    const payRule = (ways: string[]) => [{ tool: "browse_pay", over: "ask", ways }];
    const text = "Every purchase asks you first.";
    const card = (ways: string[]) => [{ id: "c2", subject: "refunds-x", domain: "gateway", on_exceed: "owner",
      grants: [{ action: "browse_pay_k3", opens: [{ class: "money" }], purchase: { mode: "ask_each_time", currency: "EUR", categories: ["stationery_stores_office_and_school_supply_stores"], ways } }],
      aggregates: [{ quantity: "count", window: "calendar_day", limit: 10000, origin: "guard" }] }];
    const run = async (ways: string[]) => {
      const t = await setUp("owner", payTools);
      t.s.drafts.drf_1!.cards = card(ways);
      t.rules("rules-1", payRule(ways), true, text, undefined, null);
      return t;
    };
    // Coach's own pick, never asked, in the order it chose: signed.
    for (const ways of [["shop_page"], ["card_on_page", "shop_system"]]) {
      expect(await (await run(ways)).tap(), ways.join(",")).toMatchObject({ outcome: "sign" });
    }
    // No way on the rule: nothing is drafted, and Coach hears to pick them, never to ask.
    const none = await run([]);
    const r = await none.tap();
    expect(r).toMatchObject({ outcome: "answered" });
    expect(String(r.answer)).toContain(`failed: "Pay a checkout" pays a checkout, and its rule names no way to pay, so no paying Card is drafted. Put ways ["card_on_page"]`);
    expect(String(r.answer)).toContain("Never ask the person to pick them on a question card.");
    expect(none.s.checks).toEqual([]);
  });

  // Where a purchase is delivered is the Card's to say, by KIFF's line on the approval: a notice that said the saved address while
  // no Card held it promised what KIFF then refused (23 Dec).
  it("says no address on a pay's notice, whatever the person keeps in Settings", async () => {
    const t = await setUp("owner", [{ tool: "browse_pay", name: "browse_pay_k3", title: "Pay a checkout" }]);
    const home = { line1: "1 rue de la Paix", postal_code: "75002", city: "Paris", country: "FR", name: "A. Martin" };
    await t.w.coach.put(buyingKey("t_acme"), { version: 1, profile: { buyer: { name: "A. Martin" }, deliver_to: [home] } }, new Date("2099-01-01T00:00:00Z"));
    t.rules("rules-1", [{ tool: "browse_pay", over: "ask", ways: ["shop_system"] }], false, "Buys your office supplies.", undefined, null);
    const read = await t.w.call("GET", `/v1/tafs/${COACH}/conversation`);
    expect((read.body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === "rules-1")!.component.text).toBe("Buys your office supplies.");
  });

  // 23 Dec: "Invoice 2026-117" was read as a limit of 2026 nobody had set, and the approval was refused. Coach's sentence says
  // the job, with whatever numbers the job has; what's agreed is the rules' data, and what's read is KIFF's lines.
  it("reads nothing in Coach's sentence: a job's own numbers are no limit, and a limit it leaves out is KIFF's to say", async () => {
    for (const text of ["Finds the mail about Invoice 2026-117 and answers it.", "Remboursements : la facture 2026-117, 30 € et 10 000 lignes.", "Handles your refunds.", "Refunds up to €900 each."]) {
      const t = await setUp("refuse");
      t.rules("rules-1", RULES, false, text);
      expect(await t.tap(), text).toMatchObject({ outcome: "sign" });
      const checked = (await t.w.call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3", conversation: t.w.agents.events.get(t.w.stored.session) ?? [] })).body;
      expect(checked, text).toMatchObject({ outcome: "ok" });
    }
    // Lines of an older notice, with where each is kept, say nothing either.
    const t = await setUp("refuse");
    t.rules("rules-1", RULES, false, "Handles your refunds.", [{ text: "At most 3 a day", kept: "connection", tools: ["refund_charge"] }]);
    expect(await t.tap()).toMatchObject({ outcome: "sign" });
  });

  // With no `lang` on the notice, what tafs cloud says on it is in the account's language (noticeLang), so Approve holds the tap
  // to that text, never to the approving app's: an account kept in French, approved from an app reading English.
  it("holds the tap to the text in the account's language, not the approving app's", async () => {
    const t = await setUp("refuse");
    t.w.neverRead();
    await t.w.coach.put("t_acme#lang", "fr", new Date(Date.now() + 86_400_000 * 365));
    t.rules("rules-1", RULES.map((r) => ({ ...r, suggested: true })), false);
    const read = await t.w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, { "accept-language": "en" });
    expect(String((read.body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === "rules-1")!.component.text)).toContain(wordsIn("fr").suggest_label("Refund charge"));
    const r = (await t.w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" }, { "accept-language": "en" })).body;
    expect(r).toMatchObject({ outcome: "sign" });
  });

  // The apps count a notice's rows against its rules, and turn Approve off where a rule has none: so it goes without them, and
  // they stay in the chat's record, where Approve reads them.
  describe("a rules notice goes to the app as Coach wrote it, without its rules", () => {
    const CONVERSATION = `/v1/tafs/${COACH}/conversation`;
    const shown = async () => {
      const t = await setUp("refuse");
      t.w.neverRead();
      t.rules("rules-1", RULES, false, "Handles your refunds.");
      const read = async () => ((await t.w.call("GET", CONVERSATION)).body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === "rules-1")!.component;
      const tap = async () => (await t.w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
      return { t, read, tap };
    };

    it("signs once it was read, and never before", async () => {
      const { t, read, tap } = await shown();
      expect(await tap()).toMatchObject({ outcome: "read_again", note: WORDS.outOfDate });
      expect(t.s.checks).toEqual([]);
      const n = await read();
      expect(n).toMatchObject({ type: "notice", id: "rules-1", text: "Handles your refunds." });
      for (const k of ["rules", "lines", "lines_error"]) expect(n).not.toHaveProperty(k);
      expect(await tap()).toMatchObject({ outcome: "sign" });
    });

    it("signs nothing on a sentence the person wasn't served", async () => {
      const { t, read, tap } = await shown();
      await read();
      const stored = t.w.agents.events.get(t.w.stored.session)!.find((e) => (e.body as { id?: unknown }).id === "rules-1")!.body as Record<string, unknown>;
      stored.text = "Handles your refunds, and your payouts.";
      expect(await tap()).toMatchObject({ outcome: "read_again", note: WORDS.outOfDate });
      await read();
      expect(await tap()).toMatchObject({ outcome: "sign" });
    });

    // One sentence for the person, and a word of its own in the log for each cause.
    it.each([
      ["the draft moved", "draft_version", (t: Awaited<ReturnType<typeof setUp>>) => { t.s.drafts.drf_1!.version = "v4"; }],
      ["the rules' words were never served", "rules_unserved", (t: Awaited<ReturnType<typeof setUp>>) => {
        (t.w.agents.events.get(t.w.stored.session)!.find((e) => (e.body as { id?: unknown }).id === "rules-1")!.body as Record<string, unknown>).text = "Handles your payouts.";
      }],
    ])("says in the log that %s: %s", async (_, code, moves) => {
      const { t, read, tap } = await shown();
      await read();
      moves(t);
      expect(await tap()).toEqual({ outcome: "read_again", note: WORDS.outOfDate });
      expect(await codeSaid(tap)).toBe(code);
    });

    // Coach may show its rules again under the same id with other words. The store takes writes in no order, so a read keeps
    // the last words it served, once: two writes at once could leave the older ones, and refuse a yes with nothing moved.
    it("signs under rules shown twice under one id, whichever write lands last", async () => {
      const { t, tap } = await shown();
      t.rules("rules-1", RULES, false, "Handles your refunds, up to 20 euros.");
      const coach = t.w.coach as unknown as { put: (k: string, v: unknown, e: Date) => Promise<void> };
      const put = coach.put.bind(coach);
      const kept: Array<() => Promise<void>> = [];
      coach.put = async (k, v, e) => { if (k.includes("#served#")) kept.push(() => put(k, v, e)); else await put(k, v, e); };
      await t.w.call("GET", CONVERSATION);
      coach.put = put;
      expect(kept.length).toBeGreaterThan(0);
      for (const write of kept.reverse()) await write();
      expect(await tap()).toMatchObject({ outcome: "sign" });
    });

    // What was read once and then served in other words isn't what stands on the screen: the last words alone count.
    it("signs nothing on words that were served before, once others were served after them", async () => {
      const { t, read, tap } = await shown();
      await read();
      const stored = t.w.agents.events.get(t.w.stored.session)!.find((e) => (e.body as { id?: unknown }).id === "rules-1")!.body as Record<string, unknown>;
      stored.text = "Handles your payouts.";
      await read();
      stored.text = "Handles your refunds.";
      expect(await tap()).toMatchObject({ outcome: "read_again", note: WORDS.outOfDate });
      await read();
      expect(await tap()).toMatchObject({ outcome: "sign" });
    });

    it("signs nothing where no store keeps what was served, and fails a read that can't keep it", async () => {
      const { t, read } = await shown();
      const coach = t.w.coach as unknown as { put: (k: string, v: unknown, e: Date) => Promise<void> };
      const put = coach.put.bind(coach);
      coach.put = async (k, v, e) => { if (k.includes("#served#")) throw new Error("store down"); return put(k, v, e); };
      expect(await t.w.call("GET", CONVERSATION)).toMatchObject({ status: 503, body: { code: "served_unkept" } });
      coach.put = put;
      await read();
      t.w.losesStore();
      expect((await t.w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body).toEqual({ error: "approvals aren't set up here" });
      expect(t.s.checks).toEqual([]);
    });
  });

  // 24 Dec: Coach shows its rules at each try, so the chat serves the last alone (chat.test.ts), and that's the one Approve holds to.
  it("signs under the last of several tries, the only one the person was served", async () => {
    const t = await setUp("refuse");
    t.w.neverRead();
    for (const id of ["rules-1", "rules-2", "rules-3"]) t.w.agents.show(t.w.stored, { type: "notice", id, tone: "info", text: "Handles your refunds.", rules: RULES });
    const read = (await t.w.call("GET", `/v1/tafs/${COACH}/conversation`)).body.components as Array<{ component: { id?: string } }>;
    expect(read.map((c) => c.component.id)).toEqual(["rules-3", "a1"]);
    expect(await t.tap()).toMatchObject({ outcome: "sign" });
  });

  // The approval is the one yes. A separate Agree over rules nobody can read above it is the empty Agree of 5 Dec, so one
  // shown before that is drawn nowhere, and taken by no path.
  it("takes no separate Agree, and says so on the confirm", async () => {
    const t = await setUp("refuse");
    t.w.agents.show(t.w.stored, { type: "notice", id: "rules-1", tone: "info", text: "Every refund asks you first.", rules: RULES });
    t.w.agents.ask(t.w.stored, { type: "confirm", id: "ok-1", text: "Agree?", agrees: "rules-1", options: [{ value: "agree", label: "Agree" }, { value: "change", label: "Change them" }] });
    const read = await t.w.call("GET", `/v1/tafs/${COACH}/conversation`);
    expect((read.body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === "ok-1")!.component).toMatchObject({ agreeable: false });
    expect(await t.w.call("POST", `/v1/tafs/${COACH}/components/ok-1/answer`, { answer: "agree", session: t.w.stored.session })).toMatchObject({ status: 409, body: { code: "rules_blank" } });
    expect((await t.w.call("POST", `/v1/tafs/${COACH}/components/ok-1/answer`, { answer: "change", session: t.w.stored.session })).status).toBe(200);
  });

  // The parent's job, 23 Dec: a refusal in no list let the card be drawn with Approve, and the fingerprint was answered with it.
  // Any refusal of the rules is Coach's to hear as the chat is read, and no Approve is drawn.
  it("is told to Coach as the chat is read, before anybody can approve, and the tap finds no card waiting", async () => {
    const t = await setUp("refuse");
    t.rules("rules-1", [{ tool: "list_charges", over: "refuse" }], false);
    const r = await t.w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    const drawn = (r.body.components as Array<{ component: { id?: string; signs?: { card?: boolean } }; answer?: { state?: string } }>).find((x) => x.component.id === "a1")!;
    expect(drawn.answer?.state).toBe("answered");
    expect(drawn.component.signs?.card).not.toBe(true);
    expect(String(t.w.told()?.answer)).toContain("the rules the owner agreed say nothing of");
    // It never reads as a figure to ask for: a plain write's rule needs none.
    expect(String(t.w.told()?.answer)).toContain("Its rule needs no figure");
    expect(String(t.w.told()?.answer)).not.toContain("past its limit was never agreed");
    expect(t.s.checks).toEqual([]);
  });

  // What KIFF asks for more than the rules said is on KIFF's line, which the person signs: a parent's calendar, 23 Dec, asked only
  // when an event invites somebody, was refused as if every event asked; and one that always asks says so, once.
  it("signs where KIFF asks more than the rules said, as its line says", async () => {
    for (const gate of [{ gate: "asks", gate_why: "access", gate_else: "none" }, { gate: "asks" }]) {
      const t = await setUp("refuse", [...tools, { tool: "add_event", name: "add_event_k3", title: "Add an event" }]);
      t.s.connections = [{ name: "list_charges_k3", class: "read" }, { name: "add_event_k3", class: "write" }];
      t.rules("rules-1", [...RULES, { tool: "add_event", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 10000 }] }], false);
      t.s.drafts.drf_1!.cards = [...cards("refuse"), { id: "c3", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "add_event_k3", tool_class: "write", ...gate }], aggregates: [] }];
      expect(await t.tap(), JSON.stringify(gate)).toMatchObject({ outcome: "sign" });
    }
  });

  // Bench 14 and 19, 20 Dec: a delete agreed as asking was drafted unopened, so KIFF closed it, and every call would be refused.
  // KIFF's own gate on the draft says so; a rule that lets the tool run or ask never agrees with it, one never allowed does.
  it("refuses a grant KIFF closes where the agreed rule runs or asks, never where the rule is never allowed", async () => {
    const theTools = [...tools, { tool: "delete_note", name: "delete_note_k3", title: "Delete a note" }];
    const tap = async (rule: Record<string, unknown>, gate: string, onExceed = "owner") => {
      const t = await setUp("refuse", theTools);
      t.s.connections = [{ name: "list_charges_k3", class: "read" }, { name: "delete_note_k3", class: "delete" }];
      t.rules("rules-1", [...RULES, rule], true);
      t.s.drafts.drf_1!.cards = [...cards("refuse"), { id: "c3", subject: "refunds-x", on_exceed: onExceed, grants: [{ action: "delete_note_k3", gate }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] }];
      return t.tap();
    };
    const asked = { tool: "delete_note", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 0, over: "ask" }] };
    const r = await tap(asked, "closed");
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.gateClosed("Delete a note") });
    expect(String(r.answer)).toContain(GATE_CLOSED("Delete a note", "delete_note_k3"));
    // With the class KIFF's draft says, which its title doesn't (a row added to a sheet is a delete to KIFF): that class, and the
    // words that open it. Opened already, or money, which needs its amount too: never told to open it.
    const told = async (grant: Record<string, unknown>) => {
      const t = await setUp("refuse", theTools);
      t.s.connections = [{ name: "list_charges_k3", class: "read" }, { name: "delete_note_k3", class: "delete" }];
      t.rules("rules-1", [...RULES, asked], true);
      t.s.drafts.drf_1!.cards = [...cards("refuse"), { id: "c3", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "delete_note_k3", gate: "closed", ...grant }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] }];
      return String((await t.tap()).answer ?? "");
    };
    for (const cls of ["delete", "irreversible"]) expect(await told({ tool_class: cls })).toContain(`Put opens: [{"class": "${cls}"}] on that one grant`);
    for (const grant of [{ tool_class: "delete", opens: [{ class: "delete" }] }, { tool_class: "write" }]) {
      const said = await told(grant);
      expect(said).toContain("as closed on this draft");
      expect(said).not.toContain("Put opens:");
    }
    // KIFF asks, as the rule says: not this refusal.
    expect(String((await tap(asked, "asks")).answer ?? "")).not.toContain("as closed on this draft");
    // Closed only for the calls that hand out access, the others asking (gate_else): not every call is refused, so not this.
    const t2 = await setUp("refuse", theTools);
    t2.s.connections = [{ name: "list_charges_k3", class: "read" }, { name: "delete_note_k3", class: "delete" }];
    t2.rules("rules-1", [...RULES, asked], true);
    t2.s.drafts.drf_1!.cards = [...cards("refuse"), { id: "c3", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "delete_note_k3", gate: "closed", gate_why: "access", gate_else: "asks" }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] }];
    expect(String((await t2.tap()).answer ?? "")).not.toContain("as closed on this draft");
    // Agreed as never allowed (a count of 0 refused): closed is what the owner agreed.
    const never = { tool: "delete_note", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 0 }] };
    expect(String((await tap(never, "closed", "refuse")).answer ?? "")).not.toContain("as closed on this draft");
  });

  // A Setup Eval, 18 Dec, "signs what was agreed": the owner agreed the charge read asks them each time ("Asks you each
  // time for now"), and the signed Card's grant for it read gate "none" in KIFF: every lookup ran unasked. KIFF's gate on
  // the draft is the one word read; a draft that carries none is never refused for it.
  it("refuses a draft where KIFF would run unasked a read the owner agreed asks them each time", async () => {
    const theTools = [...tools, { tool: "read_charge", name: "read_charge_k3", title: "Read a charge", read_only: true }];
    const t = await setUp("refuse", theTools);
    t.rules("rules-1", [...RULES, { tool: "read_charge", over: "ask" }]);
    const lookup = (gate?: string, extra: Record<string, unknown> = {}) => ({ id: "c3", subject: "refunds-x", on_exceed: "owner", aggregates: [],
      grants: [{ action: "read_charge_k3", opens: [{ class: "money" }], ...(gate ? { gate } : {}), ...extra }] });
    // Signed with a kind that makes KIFF decide it as a read: gate "none", refused, the tool named, nothing signed.
    t.s.drafts.drf_1!.cards = [...cards("refuse"), lookup("none", { kind: "read" })];
    const r = await t.tap();
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesOnExceed("Read a charge") });
    expect(String(r.answer)).toContain(ASK_UNHELD("Read a charge", "read_charge_k3", "none"));
    // Coach hears it before the owner sees a card: the check route answers the code, a redraft one.
    const check = async () => (await t.w.call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3", conversation: t.w.agents.events.get(t.w.stored.session) ?? [] })).body;
    expect(await check()).toMatchObject({ outcome: "answered", code: "rules_ask_unheld", redraft: true });
    // KIFF counts its calls but asks none of them: still not what was agreed.
    t.s.drafts.drf_1!.cards = [...cards("refuse"), lookup("limits")];
    const limits = await check();
    expect(limits).toMatchObject({ code: "rules_ask_unheld" });
    expect(String(limits.answer)).toContain(ASK_UNHELD("Read a charge", "read_charge_k3", "limits"));
    // KIFF asks before each call: ok.
    t.s.drafts.drf_1!.cards = [...cards("refuse"), lookup("asks")];
    expect(await check()).toMatchObject({ outcome: "ok" });
    // A tool that hands out access on some calls: those ask, every other call runs unasked (gate_else "none"): refused.
    t.s.drafts.drf_1!.cards = [...cards("refuse"), lookup("asks", { gate_why: "access", gate_else: "none" })];
    expect(await check()).toMatchObject({ code: "rules_ask_unheld" });
    // The calls that hand out are refused and every other one asks: ok.
    t.s.drafts.drf_1!.cards = [...cards("refuse"), lookup("closed", { gate_why: "access", gate_else: "asks" })];
    expect(await check()).toMatchObject({ outcome: "ok" });
    // Every other call asks, but the calls that hand out run unasked (gate "none"): refused, saying that gate.
    t.s.drafts.drf_1!.cards = [...cards("refuse"), lookup("none", { gate_why: "access", gate_else: "asks" })];
    const handsOut = await check();
    expect(handsOut).toMatchObject({ code: "rules_ask_unheld" });
    expect(String(handsOut.answer)).toContain('its gate on the draft is "none"');
    // No gate served (KIFF has no class stored under that name, as when planque and KIFF's gateway name the tool apart):
    // unproved, refused, and Coach hears to name the tool as KIFF's list does.
    t.s.drafts.drf_1!.cards = [...cards("refuse"), lookup()];
    const unknown = await check();
    expect(unknown).toMatchObject({ code: "rules_ask_unheld" });
    expect(String(unknown.answer)).toContain(ASK_UNHELD("Read a charge", "read_charge_k3", ""));
    expect(String(unknown.answer)).toContain("KIFF has no class stored for \"read_charge_k3\"");
    // KIFF reads every covering Card together (each must have room), so one that asks holds every call: a Card beside it
    // that runs unasked or carries no gate takes nothing away (the invariant table's row 24). Without it, refused (24b),
    // and a grant with no gate beside one that runs unasked proves nothing (row 25).
    t.s.drafts.drf_1!.cards = [...cards("refuse"), lookup("asks"), { ...lookup("none"), id: "c4" }];
    expect(await check()).not.toMatchObject({ code: "rules_ask_unheld" });
    t.s.drafts.drf_1!.cards = [...cards("refuse"), lookup("asks"), { ...lookup(), id: "c4" }];
    expect(await check()).not.toMatchObject({ code: "rules_ask_unheld" });
    t.s.drafts.drf_1!.cards = [...cards("refuse"), { ...lookup("none"), id: "c4" }];
    expect(await check()).toMatchObject({ code: "rules_ask_unheld" });
    t.s.drafts.drf_1!.cards = [...cards("refuse"), lookup(), { ...lookup("none"), id: "c4" }];
    expect(String((await check()).answer)).toContain("KIFF has no class stored for");
  });

  // "0 a day, asked" says the same as no figure: every call asks. Agreed so, a read KIFF runs unasked is refused too.
  it("reads a rule of 0 calls a day, asked, as asking each time", async () => {
    const theTools = [...tools, { tool: "read_charge", name: "read_charge_k3", title: "Read a charge", read_only: true }];
    const t = await setUp("refuse", theTools);
    t.rules("rules-1", [...RULES, { tool: "read_charge", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 0 }] }], true, "Every refund asks you first. Reading a charge asks you each time.");
    const lookup = (gate: string) => ({ id: "c3", subject: "refunds-x", on_exceed: "owner", aggregates: [{ quantity: "count", window: "calendar_day", limit: 0 }],
      grants: [{ action: "read_charge_k3", opens: [{ class: "money" }], gate, kind: "read" }] });
    const check = async () => (await t.w.call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3", conversation: t.w.agents.events.get(t.w.stored.session) ?? [] })).body;
    t.s.drafts.drf_1!.cards = [...cards("refuse"), lookup("none")];
    expect(await check()).toMatchObject({ code: "rules_ask_unheld" });
    t.s.drafts.drf_1!.cards = [...cards("refuse"), lookup("asks")];
    expect(await check()).not.toMatchObject({ code: "rules_ask_unheld" });
  });

  // Reads go ahead by default (the owner's rule for 2.6, 18 Dec): a read agreed as going ahead, run unasked, isn't this
  // check's, whatever its gate.
  it("leaves a read agreed as going ahead to run unasked", async () => {
    const theTools = [...tools, { tool: "read_charge", name: "read_charge_k3", title: "Read a charge", read_only: true }];
    const t = await setUp("refuse", theTools);
    t.rules("rules-1", [...RULES, { tool: "read_charge", over: "refuse" }]);
    const check = async () => (await t.w.call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3", conversation: t.w.agents.events.get(t.w.stored.session) ?? [] })).body;
    for (const gate of ["none", undefined]) {
      t.s.drafts.drf_1!.cards = [...cards("refuse"), { id: "c3", subject: "refunds-x", on_exceed: "refuse", aggregates: [], grants: [{ action: "read_charge_k3", ...(gate ? { gate } : {}) }] }];
      expect(await check()).not.toMatchObject({ code: "rules_ask_unheld" });
    }
  });

  // A Setup Eval, 19 Dec (run 22, "signs what was agreed"): a charge lookup agreed with only KIFF's own count, and
  // `over: "ask"` past it, lost the count as KIFF's when the notice was read and kept the ask, so the check read it as
  // "asks you each time" and refused the draft until it asked on every call, an ask the owner never agreed.
  it("never reads a rule whose only figure is KIFF's count as asking each time, whatever its over", async () => {
    const theTools = [...tools, { tool: "read_charge", name: "read_charge_k3", title: "Read a charge", read_only: true }];
    const lookup = (gate: string) => ({ id: "c3", subject: "refunds-x", on_exceed: "owner", aggregates: [],
      grants: [{ action: "read_charge_k3", opens: [{ class: "money" }], gate, kind: "read" }] });
    for (const over of ["ask", "refuse"] as const) {
      const t = await setUp("refuse", theTools);
      t.rules("rules-1", [...RULES, { tool: "read_charge", over, limits: [{ quantity: "count", window: "calendar_day", limit: 10000 }] }]);
      const check = async () => (await t.w.call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3", conversation: t.w.agents.events.get(t.w.stored.session) ?? [] })).body;
      t.s.drafts.drf_1!.cards = [...cards("refuse"), lookup("none")];
      expect(await check(), over).not.toMatchObject({ code: "rules_ask_unheld" });
    }
    // Agreed as asking each time, with no figure: the same Card is still refused (the row above it).
    const asks = await setUp("refuse", theTools);
    asks.rules("rules-1", [...RULES, { tool: "read_charge", over: "ask" }]);
    asks.s.drafts.drf_1!.cards = [...cards("refuse"), lookup("none")];
    expect((await asks.w.call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3", conversation: asks.w.agents.events.get(asks.w.stored.session) ?? [] })).body).toMatchObject({ code: "rules_ask_unheld" });
  });

  // A pay the owner agreed buys within its limits without asking is signed so, its purchase rule the agreed one.
  it("signs a checkout pay that buys within its limits where the owner agreed it", async () => {
    const payTools = [{ tool: "browse_checkout", name: "browse_checkout_k3", title: "Read a checkout" },
      { tool: "browse_pay", name: "browse_pay_k3", title: "Pay a checkout" }];
    const payRules = [{ tool: "browse_checkout", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 20 }] },
      { tool: "browse_pay", over: "refuse", limits: [{ quantity: "sum(amount)", window: "call", limit: 500 }, { quantity: "sum(amount)", window: "calendar_day", limit: 1500 }, { quantity: "count", window: "calendar_day", limit: 3 }], ways: ["shop_system", "card_on_page"] }];
    const text = "Reads up to 20 checkouts a day. Buys on its own, refused past €5 a purchase, €15 a day in total, and 3 purchases a day.";
    const within = { mode: "within_limits", currency: "EUR", per_purchase: 500, per_day: 1500, purchases_per_day: 3, categories: ["stationery_stores_office_and_school_supply_stores"], ways: ["shop_system", "card_on_page"] };
    const draft = [
      { id: "c1", subject: "refunds-x", domain: "gateway", on_exceed: "refuse", grants: [{ action: "browse_checkout_k3" }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 20 }] },
      { id: "c2", subject: "refunds-x", domain: "gateway", on_exceed: "refuse", grants: [{ action: "browse_pay_k3", opens: [{ class: "money" }], purchase: within }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 10000, origin: "guard" }] }];
    const allowed = await setUp("refuse", payTools);
    allowed.s.drafts.drf_1!.cards = draft;
    allowed.rules("rules-1", payRules, true, text);
    expect(await allowed.tap()).toMatchObject({ outcome: "sign" });
  });

  // Eval 45028072347: the e2e confirms drafts through the check route, which read no conversation, so a draft the phone's
  // read refuses for its rules (a confirm skipped, a notice with no figures) was signed, and the grader failed the run.
  // The e2e runs Coach's conversation itself, so it shows the route its events, read by the chat read's own rule.
  it("the check route checks the agreed rules in the conversation its caller shows, and only then", async () => {
    const CHECK = "/v1/connect/grants/g_1/check";
    const events = (w: Awaited<ReturnType<typeof setUp>>["w"]) => w.agents.events.get(w.stored.session) ?? [];
    const check = async (w: Awaited<ReturnType<typeof setUp>>["w"], extra: Record<string, unknown> = {}) =>
      (await w.call("POST", CHECK, { draft: "drf_1", shown_draft: "v3", ...extra })).body;
    // The draft's on_exceed isn't the rule's: no conversation, ok and unchecked; with it, Approve's refusal, a redraft one.
    const off = await setUp("owner");
    off.rules("rules-1", PAST_20);
    expect(await check(off.w)).toMatchObject({ outcome: "ok", rules_unchecked: true });
    const ruled = await check(off.w, { conversation: events(off.w) });
    expect(ruled).toMatchObject({ outcome: "answered", code: "rules_on_exceed", redraft: true });
    expect(ruled.rules_unchecked).toBeUndefined();
    // As drafted to the rules: ok, and nothing said unchecked.
    const ok = await setUp("refuse");
    ok.rules("rules-1", RULES);
    const passed = await check(ok.w, { conversation: events(ok.w) });
    expect(passed).toMatchObject({ outcome: "ok", version: "v3" });
    expect(passed.rules_unchecked).toBeUndefined();
    // A notice with no Agree of its own: the approval's one tap is the yes, whatever figures Coach's sentence says or leaves out.
    for (const text of [undefined, "Handles your refunds.", "Refunds past €50 a day are refused, and over €30 each."]) {
      const shown = await setUp("refuse");
      shown.rules("rules-1", RULES, false, text);
      expect(await check(shown.w, { conversation: events(shown.w) }), text).toMatchObject({ outcome: "ok", version: "v3" });
    }
    // No rules shown: refused with the conversation, ok without it (as before).
    const none = await setUp("refuse");
    expect(await check(none.w, { conversation: [] })).toMatchObject({ outcome: "answered", code: "rules_required", redraft: true });
    expect(await check(none.w)).toMatchObject({ outcome: "ok", rules_unchecked: true });
    // Coach's re-asks for the rules are a step, never a failure (28 Nov, a GitHub read: two "it didn't go through" before the
    // one approval): the owner reads "Rules first", in their language, and the apps get "rules first", not approved.
    // Any other refusal still reads as one.
    for (const r of [await check(none.w, { conversation: [] })]) {
      expect(approvalAnswerWords({ type: "approval", answer: r.answer, note: r.note }, "en"), String(r.code)).toBe(wordsIn("en").approval_rules_first);
      expect(approvalAnswerWords({ type: "approval", answer: r.answer, note: r.note }, "de")).toBe(wordsIn("de").approval_rules_first);
      expect(settledApprovalAnswer(r.answer)).toBe("rules first");
    }
    expect(approvalAnswerWords({ type: "approval", answer: ruled.answer, note: ruled.note }, "en")).toMatch(/^Approve · it didn't go through/);
    expect(settledApprovalAnswer(ruled.answer)).toBe(ruled.answer);
    // Not a list of events, or too long: refused.
    for (const conversation of ["rules-1", [1, 2], [[]], Array.from({ length: 2001 }, () => ({}))]) {
      expect((await none.w.call("POST", CHECK, { draft: "drf_1", shown_draft: "v3", conversation })).status).toBe(400);
    }
  });

  it("the chat's read refuses it before the card is drawn, so the owner never approves it", async () => {
    const { w, rules } = await setUp("owner");
    rules("rules-1", PAST_20);
    const read = await w.call("GET", CHAT, undefined);
    const a1 = (read.body.components as Array<{ component: { id?: string; signs?: unknown }; answer?: { state: string } }>).find((c) => c.component.id === "a1");
    expect(a1?.answer?.state).toBe("answered");
    expect(a1?.component.signs).toBeUndefined();
    expect(String(w.told()?.answer)).toMatch(/^failed: the rules the owner agreed say "Refund a charge" refuses past its limit/);
  });

  // One yes for a job: the rules notice is what the person reads, and the approval
  // is where they say yes to it, so its Approve is drawn with no Agree before it.
  it("offers the Card with no Agree of the rules' own before it", async () => {
    const { w, rules } = await setUp("refuse");
    rules("rules-1", RULES, false);
    const read = await w.call("GET", CHAT, undefined);
    const a1 = (read.body.components as Array<{ component: { id?: string; signs?: unknown }; answer?: unknown }>).find((c) => c.component.id === "a1");
    expect(a1?.answer).toBeUndefined();
    expect(a1?.component.signs).toMatchObject({ card: true });
    expect(w.told()).toBeUndefined();
  });

  it("a write the agreed rules say nothing of isn't signed", async () => {
    const { rules, tap } = await setUp("refuse");
    rules("rules-1", [{ tool: "list_charges", over: "refuse" }]);
    expect(await tap()).toMatchObject({ outcome: "answered", note: WORDS.rulesMissing("Refund a charge") });
  });

  // The conversation that can't be read is never trusted; it's read again, nothing signed.
  it("a conversation that can't be read isn't trusted: the card reads again, and nothing is signed", async () => {
    // How many conversation reads a tap makes, the rules' own read last; then the same tap with only that read failing.
    const count = await setUp("refuse");
    count.rules("rules-1", RULES);
    const counted = count.w.agents.api.session.bind(count.w.agents.api);
    let n = 0;
    count.w.agents.api.session = async (...a: Parameters<typeof counted>) => { n++; return counted(...a); };
    expect(await count.tap()).toMatchObject({ outcome: "sign" });
    const { s, w, rules, tap } = await setUp("refuse");
    rules("rules-1", RULES);
    const real = w.agents.api.session.bind(w.agents.api);
    let reads = 0;
    w.agents.api.session = async (...a: Parameters<typeof real>) => {
      if (++reads === n) throw new Error("kiff/agents is down");
      return real(...a);
    };
    expect(await tap()).toMatchObject({ outcome: "read_again", note: WORDS.cardsUnread });
    expect(s.checks).toEqual([]);
  });

  // The rules hold for every tool the taf holds, the same taf's other connections included.
  it("another connection's tool of the same taf follows the agreed rules too", async () => {
    const s = services();
    const mail = [{ tool: "send_reply", name: "send_reply_m7", title: "Send a reply" }];
    s.grants = [grant({ status: "connected" }, { tools }), grant({ id: "g_2", status: "connected", vendor: "Mail" }, { server: "mcp.mail.example", tools: mail })];
    const mailCard = (onExceed: string) => ({ id: "c3", subject: "refunds-x", on_exceed: onExceed, grants: [{ action: "send_reply_m7" }], aggregates: [TWENTY] });
    const both = [...RULES, { tool: "send_reply", over: "refuse", limits: [TWENTY] }];
    for (const [onExceed, rulesList, want] of [["refuse", both, "sign"], ["owner", both, WORDS.rulesOnExceed("Send a reply")], ["refuse", RULES, WORDS.rulesMissing("Send a reply")]] as const) {
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [...cards("refuse"), mailCard(onExceed)] };
      const w = await world(s, { draft: "drf_1" });
      w.agents.show(w.stored, { type: "notice", id: "rules-1", tone: "info", text: "The rules.", rules: rulesList });
      w.agents.show(w.stored, { type: "confirm", id: "ok-rules-1", text: "Agree?", agrees: "rules-1", options: [{ value: "agree", label: "Agree" }, { value: "change", label: "Change something" }] });
      const list = w.agents.events.get(w.stored.session)!;
      list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: "ok-rules-1", type: "confirm", answer: "agree", words: "Agree" } });
      const r = (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
      if (want === "sign") expect(r).toMatchObject({ outcome: "sign" });
      else expect(r).toMatchObject({ outcome: "answered", note: want });
    }
  });

  it("holds the draft to the newest rules shown, agreed by the approval's own tap", async () => {
    const shown = await setUp("refuse");
    shown.rules("rules-1", RULES, false);
    expect(await shown.tap()).toMatchObject({ outcome: "sign" });
    // Rules shown since, other than the draft's: the draft follows those, whatever an older Agree said.
    const newer = await setUp("refuse");
    newer.rules("rules-1", RULES);
    newer.rules("rules-2", [{ tool: "refund_charge", over: "ask" }, { tool: "list_charges", over: "refuse" }], false);
    const r = await newer.tap();
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesOnExceed("Refund a charge") });
    expect(String(r.answer)).toContain(DRAW_AGAIN);
    expect(newer.s.checks).toEqual([]);
  });

  // The rules name no address where the person saved one: the draft carries the saved one, and it's checked as data. Another
  // one, or one drafted where nobody saved any, came from somewhere else, and isn't signed.
  it("signs a purchase delivered to the address the person saved, and no other the rules didn't name", async () => {
    const home = { line1: "1 rue de la Paix", postal_code: "75002", city: "Paris", country: "FR", name: "A. Martin" };
    const away = { ...home, line1: "9 quai de Bercy", postal_code: "75012" };
    const tap = async (drafted: typeof home, saved: Array<typeof home>) => {
      const t = await setUp("owner", [{ tool: "browse_pay", name: "browse_pay_k3", title: "Pay a checkout" }]);
      const purchase = { mode: "ask_each_time", currency: "EUR", categories: ["stationery_stores_office_and_school_supply_stores"], ways: ["shop_system"], deliver_to: drafted };
      t.s.drafts.drf_1!.cards = [{ id: "c2", subject: "refunds-x", domain: "gateway", on_exceed: "owner",
        grants: [{ action: "browse_pay_k3", opens: [{ class: "money" }], purchase }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 10000, origin: "guard" }] }];
      if (saved.length) await t.w.coach.put(buyingKey("t_acme"), { version: 1, profile: { buyer: { name: "A. Martin" }, deliver_to: saved } }, new Date("2099-01-01T00:00:00Z"));
      t.rules("rules-1", [{ tool: "browse_pay", over: "ask", ways: ["shop_system"] }]);
      return t.tap();
    };
    expect(await tap(home, [home])).toMatchObject({ outcome: "sign" });
    for (const [drafted, saved] of [[away, [home]], [home, []], [home, [home, away]]] as const) {
      const r = await tap(drafted, [...saved]);
      expect(r, JSON.stringify([drafted.line1, saved.length])).toMatchObject({ outcome: "answered" });
      // Coach hears that the address isn't agreed, never the one saved.
      expect(String(r.answer)).not.toContain("rue de la Paix");
    }
  });

  it("with no rules shown, a draft isn't signed: what happens past each limit is the owner's to agree", async () => {
    const none = await setUp("refuse");
    const r = await none.tap();
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesRequired });
    expect(String(r.answer)).toContain(RULES_AGAIN);
    expect(String(r.answer)).toContain(SHOW_NOW);
  });

  it("the owner's notes are in each language", () => {
    for (const lang of ["es", "fr", "de", "it", "nl", "pl", "pt"] as const) {
      const w = approvalWords(lang);
      expect(w.rulesOnExceed("X")).toContain("X");
      expect(w.rulesOnExceed("X")).not.toBe(WORDS.rulesOnExceed("X"));
      expect(w.cardUnworded).not.toBe(WORDS.cardUnworded);
      expect(w.rulesRequired).not.toBe(WORDS.rulesRequired);
      expect(w.rulesMissing("X")).not.toBe(WORDS.rulesMissing("X"));
      expect(w.rulesFigures("X")).toContain("X");
      expect(w.rulesFigures("X")).not.toBe(WORDS.rulesFigures("X"));
    }
  });

  describe("the figures the owner agreed", () => {
    const EACH = { quantity: "sum(amount)", window: "call", limit: 500 };
    const DAY = { quantity: "sum(amount)", window: "calendar_day", limit: 5000 };
    const FIGURED = [{ tool: "refund_charge", over: "refuse", limits: [EACH, DAY] }, { tool: "list_charges", over: "refuse" }];
    /** The refund Card with a cap on each refund and the day's total, and what else it carries. */
    function setFigures(s: ReturnType<typeof services>, max: number, aggregates: unknown[]) {
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [
        { id: "c1", subject: "refunds-x", domain: "gateway", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max }] }], aggregates },
        { id: "c2", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "list_charges_k3" }], aggregates: [] }] };
    }
    const dayTotal = (limit: number) => ({ quantity: "sum(amount)", window: "calendar_day", limit });
    /** The refund's Cards as cardsFromRules builds them: the refused one (each refund's cap, if any, and the day's total), the held one. */
    const REFUSED_CARD = (max: number | undefined, day: number) => ({ id: "refunds-x-refund_charge_k3-refused", subject: "refunds-x", domain: "gateway",
      grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], ...(max === undefined ? {} : { per_action_max: [{ quantity: "sum(amount)", max }] }) }],
      aggregates: [{ quantity: "sum(amount)", limit: day, window: "calendar_day" }], on_exceed: "refuse" });
    const HELD_CARD = (max: number) => ({ id: "refunds-x-refund_charge_k3-held", subject: "refunds-x", domain: "gateway",
      grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max }] }],
      aggregates: [], on_exceed: "owner" });
    const KIFFS_COUNT = { quantity: "count", window: "calendar_day", limit: 10000, origin: "guard" };
    const MONEY_CARDS = (cards: unknown[]) => `failed: "Refund a charge" moves money, so its Cards are the ones the rules the owner agreed give, and the draft's differ. Draft it again with exactly these Cards in place of every Card covering "refund_charge_k3", the other Cards as they are, and nothing else changed: ${JSON.stringify(cards)}.`;

    it("the agreed figures on the Card are signed; a Card at 50000 a refund against an agreed 500 is refused, and Coach hears the fix", async () => {
      const ok = await setUp("refuse");
      setFigures(ok.s, 500, [dayTotal(5000)]);
      ok.rules("rules-1", FIGURED);
      expect(await ok.tap()).toMatchObject({ outcome: "sign" });
      const off = await setUp("refuse");
      setFigures(off.s, 50000, [dayTotal(5000)]);
      off.rules("rules-1", FIGURED);
      const r = await off.tap();
      // A money tool's Cards are the ones its rules give: Coach hears them whole (moneyCardsOff), before the figure checks.
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesFigures("Refund a charge") });
      expect(String(r.answer)).toContain(`${MONEY_CARDS([REFUSED_CARD(500, 5000)])} These are the owner's rules as agreed`);
      expect(String(r.answer)).toContain(DRAW_AGAIN);
      expect(off.s.checks).toEqual([]);
    });

    // The Setup Eval 49973540407: "each refund waits for you, and past the day's total it's refused" gives two Cards, held and
    // refused, both over the refund, and KIFF shows each grant's gate "asks" (money). KIFF holds the ask on the held Card and the
    // refused Card beside it takes none (kiff/cloud#690): ask_refused refused it anyway, money_cards demanded the refused Card
    // back, and Coach ended by telling the owner a refund past their limit now waits for them.
    const ASKS_AND_REFUSES = [{ tool: "refund_charge", over: "refuse", limits: [{ ...EACH, over: "ask" }, DAY] }, { tool: "list_charges", over: "refuse" }];
    const asKiffShows = (card: { grants: Array<Record<string, unknown>> }) => ({ ...card, grants: card.grants.map((g) => ({ ...g, gate: "asks" })) });
    const LIST_CARD = { id: "c2", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "list_charges_k3" }], aggregates: [] };
    it("signs a money tool's held and refused Cards as the owner's rules give them, the refused one kept (Setup Eval 49973540407)", async () => {
      const ok = await setUp("refuse");
      ok.s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [asKiffShows(REFUSED_CARD(undefined, 5000)), asKiffShows(HELD_CARD(500)), LIST_CARD] };
      ok.rules("rules-1", ASKS_AND_REFUSES);
      expect(await ok.tap()).toMatchObject({ outcome: "sign" });
      // The owner's refused Card dropped: money_cards gives it back, and never asks the owner to change a rule for it.
      const dropped = await setUp("refuse");
      dropped.s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [asKiffShows(HELD_CARD(500)), LIST_CARD] };
      dropped.rules("rules-1", ASKS_AND_REFUSES);
      const r = await dropped.tap();
      expect(r).toMatchObject({ outcome: "answered" });
      expect(String(r.answer)).toContain(`${MONEY_CARDS([REFUSED_CARD(undefined, 5000), HELD_CARD(500)])} These are the owner's rules as agreed`);
      expect(String(r.answer)).toContain("never ask them to change a rule for it");
      // The setup Eval at 082b4cb: told this, Coach asked for its tools again and drafted actions KIFF doesn't declare.
      expect(String(r.answer)).toContain(`never ask them to change a rule for it. ${MONEY_CARDS_AS_GIVEN}`);
    });

    // The owner's rules give the refund only a refused Card: KIFF asks before each money call and nothing holds the ask, so every
    // refund would be refused. That's the owner's to decide: Coach never redrafts their refused limit into one that waits for them.
    it("asks the owner, and changes nothing, when the Cards that refuse KIFF's ask are the owner's agreed limits", async () => {
      const off = await setUp("refuse");
      off.s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [asKiffShows(REFUSED_CARD(500, 5000)), LIST_CARD] };
      off.rules("rules-1", FIGURED);
      const r = await off.tap();
      // The owner's note says their rules stand and Coach asks them; never "Coach drafts it again", which it doesn't here.
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.askRefusedRules("Refund a charge") });
      expect(String(r.note)).not.toContain("drafts it again");
      expect(String(r.answer).startsWith(`failed: ${ASK_REFUSED_BY_RULES("refund_charge_k3")} `)).toBe(true);
      expect(String(r.answer)).not.toContain(DRAW_AGAIN);
      expect(String(r.answer)).toContain("never change them");
      expect(String(r.answer)).toContain("Until they answer, change nothing.");
      expect(String(r.answer)).not.toContain("Draft it again");
      // Whatever the notice's words, the Cards are the rules' (the words are never read for meaning): the draft stops here,
      // at the owner's question, all the same.
      const said = await setUp("refuse");
      said.s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [asKiffShows(REFUSED_CARD(500, 5000)), LIST_CARD] };
      said.rules("rules-1", FIGURED, true, "Refunds: up to €5.00 each time; past that, it's refused. Refunds: up to €50.00 a day; past that, it's refused.");
      const t = await said.tap();
      expect(t).toMatchObject({ outcome: "answered", note: WORDS.askRefusedRules("Refund a charge") });
      expect(String(t.answer).startsWith(`failed: ${ASK_REFUSED_BY_RULES("refund_charge_k3")} `)).toBe(true);
      // The owner's rules give a held Card too, and the draft dropped it: that's Coach's to mend (add the held Card back), never
      // the owner's to decide, so the redraft as before.
      const dropped = await setUp("refuse");
      dropped.s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [asKiffShows(REFUSED_CARD(undefined, 5000)), LIST_CARD] };
      dropped.rules("rules-1", ASKS_AND_REFUSES);
      const redraft = await dropped.tap();
      expect(String(redraft.answer).startsWith(`failed: ${ASK_REFUSED("refund_charge_k3")}`)).toBe(true);
      expect(String(redraft.answer)).not.toContain("never change them");
      // A Card that isn't the owner's limit (rules not agreed on it): the redraft that adds a held Card, as before.
      const plain = await setUp("refuse");
      plain.s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [asKiffShows(REFUSED_CARD(500, 5000)), LIST_CARD] };
      const asked = await plain.tap();
      expect(String(asked.answer).startsWith(`failed: ${ASK_REFUSED("refund_charge_k3")}`)).toBe(true);
      expect(String(asked.answer)).toContain(DRAW_AGAIN);
    });

    // Setup alone (49801994722), replayed the other way round: money_cards refuses first, and another tool's rules fix comes
    // after its whole answer, the exact Cards included: a cut at its "Draft it again" would lose the Cards.
    it("a money_cards refusal keeps its exact Cards when another tool's rules fix comes in the same answer", async () => {
      const off = await setUp("refuse");
      setFigures(off.s, 50000, [dayTotal(5000)]);
      (off.s.drafts.drf_1.cards as Array<Record<string, unknown>>)[1]!.on_exceed = "owner";
      off.rules("rules-1", FIGURED.map((x) => (x.tool === "list_charges" ? { ...x, limits: [TWENTY] } : x)), true, "Refunds up to €5 each and €50 a day.\nReads at most 20 charges a day.");
      const r = await off.tap();
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesFigures("Refund a charge") });
      expect(String(r.answer)).toContain(`${MONEY_CARDS([REFUSED_CARD(500, 5000)])} These are the owner's rules as agreed: never ask them to change a rule for it. ${MONEY_CARDS_AS_GIVEN} Also, in the same draft: (1) the rules the owner agreed say "List charges" refuses past its limit, and the draft's Card for it has on_exceed "owner".`);
      expect(String(r.answer)).toContain("Draft it again with every one of these fixed at once");
      expect(off.s.checks).toEqual([]);
    });

    // Setup alone (49801994722), replayed: a draft refused for its charge lookup's Card hears its refund's money_cards fix in
    // the same answer (alsoFailing runs moneyChecked as well as the rules checks), never one fix per redraft.
    it("a draft off on its lookup's Card and on its refund's figures hears both fixes in one answer", async () => {
      const withLookup = [...tools, { tool: "get_charge", name: "get_charge_k3", title: "Read one charge", read_only: true }];
      const off = await setUp("refuse", withLookup);
      setFigures(off.s, 50000, [dayTotal(5000)]);
      (off.s.drafts.drf_1.cards as unknown[]).push({ id: "c3", subject: "refunds-x", on_exceed: "owner",
        grants: [{ action: "get_charge_k3", tool_class: "money" }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] });
      off.rules("rules-1", [...FIGURED, { tool: "get_charge", over: "refuse" }]);
      const r = await off.tap();
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.moneyLookups("Read one charge") });
      expect(String(r.answer)).toContain(MONEY_LOOKUP_OFF.opens("get_charge_k3"));
      expect(String(r.answer)).toContain(`Also, in the same draft: (1) ${MONEY_CARDS([REFUSED_CARD(500, 5000)]).slice("failed: ".length)}`);
      // Within agents' bound on a card's answer, the closed refusal's words included (Eval 50145898202).
      expect([...String(r.answer).slice("failed: ".length)].length).toBeLessThanOrEqual(ANSWER_MAX);
      expect(String(r.answer)).toContain("Draft it again with every one of these fixed at once");
      expect(off.s.checks).toEqual([]);
    });

    // Eval 50145898202, at its longest: the lookup refused, the refund's held and refused Cards given in full, and the list's
    // rules fix after them. Every answer on that path stays within agents' bound on a card's answer, the closed refusal's
    // words included: the fixes past it are counted for the next check, never cut mid-Card.
    it("a refused lookup draft with the refund's held and refused Cards and a rules fix stays within agents' bound", async () => {
      const withLookup = [...tools, { tool: "get_charge", name: "get_charge_k3", title: "Read one charge", read_only: true }];
      const off = await setUp("refuse", withLookup);
      setFigures(off.s, 900, [dayTotal(9000)]);
      (off.s.drafts.drf_1.cards as Array<Record<string, unknown>>)[1]!.on_exceed = "owner";
      (off.s.drafts.drf_1.cards as unknown[]).push({ id: "c3", subject: "refunds-x", on_exceed: "owner",
        grants: [{ action: "get_charge_k3", tool_class: "money" }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] });
      off.rules("rules-1", [{ tool: "refund_charge", over: "refuse", title: "Refunds", currency: "EUR", limits: [{ ...EACH, over: "ask" }, DAY] }, { tool: "list_charges", over: "refuse" }, { tool: "get_charge", over: "refuse" }]);
      const r = await off.tap();
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.moneyLookups("Read one charge") });
      expect(String(r.answer)).toContain(MONEY_LOOKUP_OFF.opens("get_charge_k3"));
      expect([...String(r.answer).slice("failed: ".length)].length).toBeLessThanOrEqual(ANSWER_MAX);
      expect(String(r.answer)).toContain("Draft it again with every one of these fixed at once");
      // The lookup's own lines after its "Draft it again" still reach Coach with the other fixes: the change the owner didn't
      // ask for is said to them, and the lookups still ask.
      expect(String(r.answer)).toContain(UNASKED_SAID);
      expect(String(r.answer)).toContain(LOOKUPS_STILL_ASK);
    });

    // KIFF's draft read writes words on each Card for the owner (its lines, each grant's title, each total's and cap's unit
    // and what it counts): read as terms, the Cards the refusal prescribes were refused again, every time Coach drafted them.
    it("the Cards the refusal prescribes, as KIFF's draft read shows them with its words, are signed", async () => {
      const { s, rules, tap } = await setUp("refuse");
      const words = (l: Record<string, unknown>) => ({ ...l, quantity_of: { kind: "sum", parameter: "amount" }, unit: "EUR", scale: 2 });
      const card = REFUSED_CARD(500, 5000);
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [
        { ...card, lines: ["Refund a charge", "Up to 50.00 EUR a day"], aggregates: card.aggregates.map(words),
          grants: card.grants.map((g) => ({ ...g, title: "Refund a charge", per_action_max: (g.per_action_max ?? []).map(words) })) },
        { id: "c2", subject: "refunds-x", on_exceed: "refuse", lines: ["List charges"], grants: [{ action: "list_charges_k3", title: "List charges" }], aggregates: [] }] };
      rules("rules-1", FIGURED);
      expect(await tap()).toMatchObject({ outcome: "sign" });
    });

    // The apple@ rebuild's words, "Every refund asks you first", over a figure that inherits the rule's ask. Once refused
    // (every_call_unheld) as if refunds under the cap would run unasked; KIFF asks before every money call whatever the
    // Card holds (Eval 49994267521, 17 Dec), so the words are true, and the Cards are the refused day and the held cap.
    it("words that say every refund asks, over a cap that asks, give the refused day and the held cap", async () => {
      const inherited = [{ tool: "refund_charge", over: "ask", limits: [EACH, { ...DAY, over: "refuse" }] }, { tool: "list_charges", over: "refuse" }];
      const { s, rules, tap } = await setUp("refuse");
      setFigures(s, 500, [dayTotal(5000)]);
      rules("rules-1", inherited, true, "Every refund asks you first. Refunds over €5 ask you, and are refused past €50 a day.");
      const r = await tap();
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesFigures("Refund a charge") });
      expect(String(r.answer)).not.toContain("no Cards KIFF signs");
      expect(String(r.answer)).toContain('"on_exceed":"owner"');
      expect(String(r.answer)).toContain('"per_action_max":[{"quantity":"sum(amount)","max":500}]');
      expect(s.checks).toEqual([]);
    });

    // A refusal is what Coach tells the owner from: it names only what the rules need, never a rule the owner can't have
    // (an Eval, 26 Nov: "would let every call under it run unasked" became "can't be set to run by themselves under €5").
    it("no money refusal says the owner can't have a rule, and each one tells Coach never to", () => {
      for (const [code, text] of Object.entries(MONEY_UNBUILT)) {
        expect(text, code).not.toMatch(/can['’]?t|cannot|can not|impossible|not possible|couldn['’]?t/i);
      }
      expect(MONEY_NEVER_CANT).toContain("Never tell the owner a rule can't be set");
    });

    // An Eval, 26 Nov, run 2: the owner agreed "up to €5 each, by itself; over €5 asks you first", with the €5 cap inheriting
    // the rule's ask. KIFF asks before every refund, €4 ones too (Eval 49994267521, 17 Dec). The Cards are built from the
    // rules alone, never from the notice's words: the same rules give the same answer whatever the words say, and what the
    // owner reads about the refund is tafs cloud's sentence from the rule's data (agreed-text.ts).
    it("the notice's words never change the Cards: words that say a refund runs by itself answer as words that say every one asks", async () => {
      const inherited = [{ tool: "refund_charge", over: "ask", limits: [EACH, { ...DAY, over: "refuse" }] }, { tool: "list_charges", over: "refuse" }];
      const answer = async (said: string) => {
        const { s, rules, tap } = await setUp("refuse");
        setFigures(s, 500, [dayTotal(5000)]);
        rules("rules-1", inherited, true, said);
        const r = await tap();
        expect(s.checks).toEqual([]);
        return r;
      };
      const alone = await answer("Refund a charge: up to €5 each, by itself; over €5 asks you first; past €50 a day it is refused.");
      const asks = await answer("Every refund asks you first. Refunds over €5 ask you, and are refused past €50 a day.");
      expect(alone).toMatchObject({ outcome: "answered", note: WORDS.rulesFigures("Refund a charge") });
      expect(String(alone.answer)).toContain('"on_exceed":"owner"');
      expect(alone).toEqual(asks);
    });

    it("words that say every refund asks, over a cap that says it asks, give the refused day and the held cap", async () => {
      const cap = [{ tool: "refund_charge", over: "ask", limits: [{ ...EACH, over: "ask" }, { ...DAY, over: "refuse" }] }, { tool: "list_charges", over: "refuse" }];
      const { s, rules, tap } = await setUp("refuse");
      setFigures(s, 500, [dayTotal(5000)]);
      rules("rules-1", cap, true, "Every refund asks you first. Refunds over €5 ask you, and are refused past €50 a day.");
      const r = await tap();
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesFigures("Refund a charge") });
      expect(String(r.answer)).toContain('"on_exceed":"owner"');
      expect(s.checks).toEqual([]);
    });

    it("a stricter day's total is refused too, and the chat's read refuses it before the card is drawn", async () => {
      const { s, w, rules } = await setUp("refuse");
      setFigures(s, 500, [dayTotal(2000)]);
      rules("rules-1", FIGURED);
      await w.call("GET", CHAT, undefined);
      expect(String(w.told()?.answer)).toContain(MONEY_CARDS([REFUSED_CARD(500, 5000)]));
    });

    // Eval 43927756622 (Setup, run 1): refused once for a day's total on both Cards, Coach redrafted with an hour's €50 held
    // on the per-refund Card, beside the agreed €5 a refund held and €50 a day refused, and signed it. Never signed now,
    // and Coach hears the refund's Cards as the rules give them, to draft as they are.
    it("a limit the owner never agreed, in any window, is refused, and Coach hears the Cards the rules give", async () => {
      const split = [{ tool: "refund_charge", over: "refuse", limits: [{ ...EACH, over: "ask" }, DAY] }, { tool: "list_charges", over: "refuse" }];
      const cards = (held: unknown[]) => [
        { id: "c1", subject: "refunds-x", domain: "gateway", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 500 }] }], aggregates: held },
        { id: "c1b", subject: "refunds-x", domain: "gateway", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [dayTotal(5000)] },
        { id: "c2", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "list_charges_k3" }], aggregates: [] }];
      const hour = await setUp("refuse");
      hour.s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: cards([{ quantity: "sum(amount)", window: "rolling_1h", limit: 5000 }]) };
      hour.rules("rules-1", split);
      const r = await hour.tap();
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesFigures("Refund a charge") });
      expect(String(r.answer)).toContain(MONEY_CARDS([REFUSED_CARD(undefined, 5000), HELD_CARD(500)]));
      expect(String(r.answer)).not.toContain("carries each call's refused cap");
      expect(String(r.answer)).toContain(`${REFUSAL_CLOSED}`);
      expect(String(r.answer)).toContain(DRAW_AGAIN);
      expect(hour.s.checks).toEqual([]);
      // The same Cards with only what was agreed, and KIFF's count on the held one: signed.
      const agreed = await setUp("refuse");
      agreed.s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: cards([KIFFS_COUNT]) };
      agreed.rules("rules-1", split);
      expect(await agreed.tap()).toMatchObject({ outcome: "sign" });
    });

    // Eval 16's refunds: ask past €5 a refund, refuse past €50 a day, as data, and each answer on its own Card.
    it("ask past one figure and refuse past another: signed on two Cards, refused on one", async () => {
      const split = [{ tool: "refund_charge", over: "refuse", limits: [{ ...EACH, over: "ask" }, DAY] }, { tool: "list_charges", over: "refuse" }];
      const two = await setUp("refuse");
      two.s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [
        { id: "c1", subject: "refunds-x", domain: "gateway", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 500 }] }], aggregates: [KIFFS_COUNT] },
        { id: "c1b", subject: "refunds-x", domain: "gateway", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [dayTotal(5000)] },
        { id: "c2", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "list_charges_k3" }], aggregates: [] }] };
      two.rules("rules-1", split);
      expect(await two.tap()).toMatchObject({ outcome: "sign" });
      const one = await setUp("refuse");
      setFigures(one.s, 500, [dayTotal(5000)]);
      one.rules("rules-1", split);
      const r = await one.tap();
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesFigures("Refund a charge") });
      expect(String(r.answer)).toContain(MONEY_CARDS([REFUSED_CARD(undefined, 5000), HELD_CARD(500)]));
    });

    it("a figure the rules don't name is refused", async () => {
      // A total of another argument the rules never set: refused.
      const extra = await setUp("refuse");
      setFigures(extra.s, 500, [dayTotal(5000), { quantity: "sum(fee)", window: "calendar_day", limit: 100 }]);
      extra.rules("rules-1", FIGURED);
      const r = await extra.tap();
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesFigures("Refund a charge") });
      expect(String(r.answer)).toContain(MONEY_CARDS([REFUSED_CARD(500, 5000)]));
    });

    // A limit the notice says that no Card holds is refused already, by the figure the rules give it.
    it("a limit the notice says, €50 each, on a Card without it: refused (rules_figures)", async () => {
      const { s, rules, tap } = await setUp("refuse");
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [
        { id: "c1", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [dayTotal(50000)] },
        { id: "c2", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "list_charges_k3" }], aggregates: [] }] };
      rules("rules-1", [{ tool: "refund_charge", over: "refuse", limits: [{ ...EACH, limit: 5000 }, { ...DAY, limit: 50000 }] }, { tool: "list_charges", over: "refuse" }], true, "Every refund asks you first. Refunds up to €50 each and €500 a day.");
      const r = await tap();
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesFigures("Refund a charge") });
      expect(String(r.answer)).toContain(MONEY_CARDS([REFUSED_CARD(5000, 50000)]));
      expect(s.checks).toEqual([]);
    });
  });

  // An Eval, 26 Nov, Setup graded run 2: approve-2's on_exceed check pushed the reads to refuse, Coach wrote KIFF's 10,000
  // reads a day with over: "refuse" on each read tool, and the notice's two
  // 10,000 lines then didn't match the reads Card's one count. On a read tool, KIFF's count is KIFF's, whatever its over.
  describe("KIFF's own count on a read tool, whatever its over (readsCountDropped)", () => {
    const TOOLS = [{ tool: "create_invoice", name: "create_invoice_k3", title: "Create a draft invoice", resource_argument: "order_id" },
      { tool: "list_orders", name: "list_orders_k3", title: "List orders", read_only: true },
      { tool: "get_order", name: "get_order_k3", title: "Read one order", read_only: true }];
    const KIFFS = { quantity: "count", window: "calendar_day", limit: 10000 };
    const WRITE = { tool: "create_invoice", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 10 }] };
    function setCards(s: ReturnType<typeof services>) {
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [
        { id: "c1", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "create_invoice_k3" }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 10 }] },
        // The reads Card: one count across both read tools, KIFF's own (marked, so it's never drawn).
        { id: "c2", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "list_orders_k3" }, { action: "get_order_k3" }], aggregates: [{ ...KIFFS, origin: "guard" }] }] };
    }
    const RUN2 = [WRITE, { tool: "list_orders", over: "refuse", limits: [{ ...KIFFS, over: "refuse" }] }, { tool: "get_order", over: "refuse", limits: [{ ...KIFFS, over: "refuse" }] }];
    const SAID = "Invoices makes up to 10 draft invoices a day. Reading orders is open (KIFF adds its own count).";

    it("run 2's shape is signed with a notice that says KIFF's count once, or not at all", async () => {
      for (const text of [SAID, "Invoices makes up to 10 draft invoices a day."]) {
        const ok = await setUp("refuse", TOOLS);
        setCards(ok.s);
        ok.rules("rules-1", RUN2, true, text);
        expect(await ok.tap(), text).toMatchObject({ outcome: "sign" });
      }
    });

    // A read agreed with no figure "goes ahead": what happens past KIFF's own count is KIFF's, so a reads Card signs with either
    // answer, or none, as KIFF's draft gives it, a Card the taf already holds included.
    it("signs a reads Card under KIFF's own count whatever it answers past it", async () => {
      const REFUSING = [WRITE, { tool: "list_orders", over: "refuse" }, { tool: "get_order", over: "refuse" }];
      for (const onExceed of [undefined, "owner", "refuse"]) for (const held of [false, true]) {
        const ok = await setUp("refuse", TOOLS);
        setCards(ok.s);
        (ok.s.drafts.drf_1!.cards as unknown[])[1] = { id: "c2", subject: "refunds-x", ...(onExceed ? { on_exceed: onExceed } : {}),
          grants: [{ action: "list_orders_k3", gate: "none" }, { action: "get_order_k3", gate: "none" }], aggregates: [{ ...KIFFS, origin: "guard" }] };
        if (held) ok.s.mandates = [{ id: "c2", subject: "refunds-x", active: true, on_exceed: "owner", grants: [{ action: "list_orders_k3" }] }];
        ok.rules("rules-1", REFUSING, true, SAID);
        expect(await ok.tap(), `${onExceed}/${held}`).toMatchObject({ outcome: "sign" });
      }
    });

    // Cut 1's bench, task 04 (20 Dec): one read goes ahead under KIFF's count, the other asks each time. Coach drafted each on its own
    // Card: the first signs with on_exceed left out ("owner") or not, and the asking read's Card with a closed gate is refused.
    it("signs task 04's two reads, the one that goes ahead and the one that asks, and refuses a closed one", async () => {
      const RULES04 = [WRITE, { tool: "list_orders", over: "refuse" }, { tool: "get_order", over: "ask" }];
      const reads = (onExceed?: string) => ({ id: "c2", subject: "refunds-x", ...(onExceed ? { on_exceed: onExceed } : {}),
        grants: [{ action: "list_orders_k3", gate: "none" }], aggregates: [{ ...KIFFS, origin: "guard" }] });
      const asks = (gate: string) => ({ id: "c3", subject: "refunds-x", on_exceed: "owner",
        grants: [{ action: "get_order_k3", gate }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 0 }] });
      const draft = async (cards: unknown[]) => {
        const t = await setUp("refuse", TOOLS);
        setCards(t.s);
        t.s.drafts.drf_1!.cards = [(t.s.drafts.drf_1!.cards as unknown[])[0], ...cards];
        t.rules("rules-1", RULES04, true, "Invoices makes up to 10 draft invoices a day.");
        return t.tap();
      };
      expect(await draft([reads("refuse"), asks("asks")])).toMatchObject({ outcome: "sign" });
      expect(await draft([reads(), asks("asks")])).toMatchObject({ outcome: "sign" });
      expect(String((await draft([reads("refuse"), asks("closed")])).answer)).toContain("asks them each time, but KIFF would run calls");
    });

    it("a read's figure that isn't KIFF's count stays the owner's", async () => {
      const off = await setUp("refuse", TOOLS);
      setCards(off.s);
      off.rules("rules-1", [WRITE, { tool: "list_orders", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 500 }] }, RUN2[2]], true, SAID);
      const r = await off.tap();
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesFigures("List orders") });
    });
  });

  // invoices-3 replayed in each language: create_invoice at 10 a day and 1 per order. KIFF's lines on
  // the approval say both, the 1 with what it's kept for, so Coach's own words may say neither and it's signed the first time.
  describe("Coach's sentence may say the figures or not, in each language", () => {
    const INVOICE_TOOLS = [{ tool: "create_invoice", name: "create_invoice_k3", title: "Create a draft invoice", resource_argument: "order_id" },
      { tool: "list_orders", name: "list_orders_k3", title: "List orders", read_only: true }];
    const INVOICES = [{ tool: "create_invoice", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 10 }, { quantity: "count", window: "lifetime", per: "order_id", limit: 1 }] }, { tool: "list_orders", over: "refuse" }];
    function setInvoices(s: ReturnType<typeof services>) {
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [
        { id: "c1", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "create_invoice_k3" }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 10 }, { quantity: "count", window: "lifetime", per: "order_id", limit: 1 }] },
        { id: "c2", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "list_orders_k3" }], aggregates: [] }] };
    }
    const SAYS: Record<string, { neither: string; both: string }> = {
      en: { neither: "Every hour, Invoices lists your fulfilled orders and makes a draft invoice for each one.", both: "Every hour, Invoices makes one draft invoice per fulfilled order, at most 10 a day." },
      fr: { neither: "Chaque heure, Invoices liste vos commandes livrées et crée un brouillon de facture pour chacune.", both: "Chaque heure, Invoices crée 1 facture brouillon par commande livrée, 10 par jour au plus." },
      de: { neither: "Jede Stunde listet Invoices deine erfüllten Bestellungen und erstellt für jede einen Rechnungsentwurf.", both: "Jede Stunde erstellt Invoices 1 Rechnungsentwurf pro erfüllter Bestellung, höchstens 10 am Tag." },
      es: { neither: "Cada hora, Invoices lista tus pedidos completados y crea un borrador de factura para ellos.", both: "Cada hora, Invoices crea 1 factura borrador por pedido completado, como máximo 10 al día." },
      it: { neither: "Ogni ora, Invoices elenca i tuoi ordini evasi e ne prepara le bozze delle fatture.", both: "Ogni ora, Invoices crea 1 bozza di fattura per ogni ordine evaso, al massimo 10 al giorno." },
      nl: { neither: "Elk uur zet Invoices je afgeronde bestellingen op een rij en maakt er een conceptfactuur van.", both: "Elk uur maakt Invoices één conceptfactuur per afgeronde bestelling, hooguit 10 per dag." },
      pl: { neither: "Co godzinę Invoices sprawdza zrealizowane zamówienia i tworzy dla nich szkice faktur.", both: "Co godzinę Invoices tworzy jedną fakturę roboczą na każde zrealizowane zamówienie, najwyżej 10 dziennie." },
      pt: { neither: "A cada hora, o Invoices lista as suas encomendas concluídas e cria um rascunho de fatura para elas.", both: "A cada hora, o Invoices cria 1 fatura rascunho por encomenda concluída, no máximo 10 por dia." },
    };
    for (const [lang, says] of Object.entries(SAYS)) {
      it(`${lang}: signed whether Coach's words say the figures or leave them to KIFF's lines`, async () => {
        const off = await setUp("refuse", INVOICE_TOOLS);
        setInvoices(off.s);
        off.rules("rules-1", INVOICES, true, says.neither);
        expect(await off.tap()).toMatchObject({ outcome: "sign" });
        const ok = await setUp("refuse", INVOICE_TOOLS);
        setInvoices(ok.s);
        ok.rules("rules-1", INVOICES, true, says.both);
        expect(await ok.tap()).toMatchObject({ outcome: "sign" });
      });
    }
  });
});

// The owner's phone, 17 Nov: two approval cards drawn in one second, a Card over both apps on the first app's card and
// the other app still waiting. The chat's read marked the first card as signing the Card while its tap asked for the
// connection alone; the phone refuses a step that isn't its mark and reads again, so five taps did nothing.
describe("two approval cards in one read: each card's mark is what its tap asks (other_app_first, 17 Nov)", () => {
  const CHAT = `/v1/tafs/${COACH}/conversation`;
  const CAN = "can=key_and_cards,tools_and_cards";
  const base = (name: string, tool: string, title: string) => ({ kind: "api_key", server: "desk.example.com",
    api: { url: `https://desk.example.com/${name}/openapi.json`, digest: "a".repeat(64), base: "https://desk.example.com/v1", auth: { in: "header", name: "X-Desk-Key" } },
    tools: [{ tool, name: `${tool}_k3`, title }] });
  const mailbox = () => grant({ id: "g_1", vendor: "desk.example.com", title: "desk.example.com" }, base("mail", "send_mail", "Send an email"));
  const books = () => grant({ id: "g_2", vendor: "desk.example.com", title: "desk.example.com" }, base("books", "list_invoices", "List invoices"));
  const both = [{ id: "c1", subject: "refunds-x", grants: [{ action: "send_mail_k3" }, { action: "list_invoices_k3" }], on_exceed: "owner", aggregates: ASKS_EACH }];
  const card = (r: { body: Record<string, unknown> }, id: string) =>
    (r.body.components as Array<{ component: { id?: string; signs?: { card?: boolean } }; answer?: { state: string } }>).find((c) => c.component.id === id);

  async function twoCards() {
    const s = services();
    s.grants = [mailbox(), books()];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: both };
    const w = await world(s, { grant: "g_1", draft: "drf_1" });
    w.agents.ask(w.stored, { type: "approval", id: "a2", grant: "g_2" });
    return { s, w };
  }

  it("marks the Card's card as connecting its app alone while the other app waits, as its tap asks, read after read", async () => {
    const { w } = await twoCards();
    for (let i = 0; i < 3; i++) {
      const r = await w.call("GET", CHAT, undefined, {}, CAN);
      expect(card(r, "a1")?.answer).toBeUndefined();
      expect(card(r, "a1")?.component.signs?.card).toBe(false);
      const tap = await w.call("POST", ASK, { grant: "g_1", shown_digest: mailbox().digest, draft: "drf_1", shown_draft: "v3", can: ["key_and_cards", "tools_and_cards"] });
      expect(tap.body).toMatchObject({ outcome: "sign", ask: { step: "connect" } });
    }
  });

  it("still keeps the waiting app's note, and answers its draftless card on the first read, with no Approve", async () => {
    const { w } = await twoCards();
    const r = await w.call("GET", CHAT, undefined, {}, CAN);
    expect(await w.coach.get(waitingDraftKey("t_acme", "g_2"))).toMatchObject({ draft: "drf_1" });
    expect(card(r, "a2")?.answer?.state).toBe("answered");
    expect(card(r, "a2")?.component.signs).toBeUndefined();
    // Its tap finds it waits no more: the books' key is never approved apart from its Card.
    expect((await w.call("POST", `/v1/tafs/${COACH}/components/a2/approval`, { grant: "g_2", shown_digest: books().digest })).status).toBe(409);
  });

  it("with the draft unread in time, says so and signs nothing, whether or not another app waits, as its tap answers", async () => {
    const { s, w } = await twoCards();
    s.draftDown = 503;
    const r = await w.call("GET", CHAT, undefined, {}, CAN);
    expect(card(r, "a1")?.component.signs).toEqual({ card: false, takes: "none", words: WORDS.cardsUnread });
    const early = await w.call("POST", ASK, { grant: "g_1", shown_digest: mailbox().digest, draft: "drf_1", shown_draft: "v3", can: ["key_and_cards", "tools_and_cards"] });
    expect(early.body).toEqual({ outcome: "read_again", note: WORDS.cardsUnread });
    // Once the draft reads again, the card connects its app alone, and the tap asks what the mark says.
    delete s.draftDown;
    const again = await w.call("GET", CHAT, undefined, {}, CAN);
    expect(card(again, "a1")?.component.signs?.card).toBe(false);
    const tap = await w.call("POST", ASK, { grant: "g_1", shown_digest: mailbox().digest, draft: "drf_1", shown_draft: "v3", can: ["key_and_cards", "tools_and_cards"] });
    expect(tap.body).toMatchObject({ outcome: "sign", ask: { step: "connect" } });
  });

  it("with the draft unread in time and no other app waiting, says so too, and marks the combined step once it reads", async () => {
    const s = services();
    s.grants = [mailbox(), { ...books(), status: "connected" }];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: both };
    s.draftDown = 503;
    const w = await world(s, { grant: "g_1", draft: "drf_1" });
    expect(card(await w.call("GET", CHAT, undefined, {}, CAN), "a1")?.component.signs).toEqual({ card: false, takes: "none", words: WORDS.cardsUnread });
    delete s.draftDown;
    expect(card(await w.call("GET", CHAT, undefined, {}, CAN), "a1")?.component.signs?.card).toBe(true);
  });

  // The other app's approval goes first, so this card is drawn, connects its app alone, and Coach is told nothing yet. Once
  // that app is connected this card carries the Card, and it's checked then: a refusal is never left for the tap.
  it("checks the Card again once the other app is connected and this card carries it", async () => {
    const s = services();
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: both };
    const w = await world(s, { grant: "g_1", draft: "drf_1" });
    // The mailbox also gives a tool no Card covers: refused once this card carries the Card, and not while it doesn't.
    const mail = base("mail", "send_mail", "Send an email");
    const wide = grant({ id: "g_1", vendor: "desk.example.com", title: "desk.example.com" }, { ...mail, tools: [...mail.tools, { tool: "delete_mail", name: "delete_mail_k3", title: "Delete an email" }] });
    s.grants = [wide, books()];
    expect(card(await w.call("GET", CHAT, undefined, {}, CAN), "a1")?.answer).toBeUndefined();
    expect(w.told()).toBeUndefined();
    s.grants = [wide, { ...books(), status: "connected" }];
    const r = await w.call("GET", CHAT, undefined, {}, CAN);
    expect(card(r, "a1")?.answer?.state).toBe("answered");
    expect(card(r, "a1")?.component.signs?.card).not.toBe(true);
    expect(String(w.told()?.answer)).toContain('no Card covers "Delete an email"');
  });

  it("marks the combined step as before once no other app waits", async () => {
    const s = services();
    s.grants = [mailbox(), { ...books(), status: "connected" }];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: both };
    const w = await world(s, { grant: "g_1", draft: "drf_1" });
    const r = await w.call("GET", CHAT, undefined, {}, CAN);
    expect(card(r, "a1")?.component.signs?.card).toBe(true);
    const tap = await w.call("POST", ASK, { grant: "g_1", shown_digest: mailbox().digest, draft: "drf_1", shown_draft: "v3", can: ["key_and_cards", "tools_and_cards"] });
    expect(tap.body).toMatchObject({ outcome: "sign", ask: { step: "key_and_cards" } });
  });
});

// A taf with no app (a door-only taf, such as Mail echo): its draft is an agent with no Card (KIFF's no_tools), which the
// owner confirms as it is. Its Approve names the draft and no grant. tafs cloud signs it like any Card draft, only when
// KIFF shows that draft at the version shown with no Card at all and planque holds no grant for its agent; the report's
// cards path settles it once KIFF says it's issued. Nothing with a scope or a limit is signed this way.
describe("a taf with no app: its agent, with no Card, approved as it is", () => {
  const DOOR = { status: "draft", version: "v1", agent_id: "mail-echo", label: "Mail echo", cards: [] as unknown[] };
  // The tapped card: a draft and no grant (world's default grant is removed), unless a test says otherwise.
  const asked = async (s: Services, body: Record<string, unknown> = { draft: "drf_door", shown_draft: "v1" }, card: Record<string, unknown> = { grant: undefined, draft: "drf_door" }) => {
    const w = await world(s, card);
    return { w, r: await w.call("POST", ASK, body) };
  };

  it("signs the draft of an agent with no Card and no planque grant, and Coach hears approved once KIFF issued it", async () => {
    const s = services();
    s.drafts.drf_door = { ...DOOR };
    const { w, r } = await asked(s);
    expect(r.body).toMatchObject({ outcome: "sign", ask: { step: "cards", message: "tafs.cards.v1|t_acme|drf_door|v1", kiff: { draft: "drf_door", version: "v1" } } });
    // The prompt says what the card said, and nothing about a door the taf may not have.
    expect((r.body.ask as { reason: string }).reason).toBe("Set up Mail echo");
    const id = (r.body.ask as { id: string }).id;
    s.drafts.drf_door = { ...DOOR, status: "confirmed" };
    const rep = await w.call("POST", `${ASK}/${id}`, { result: "confirmed" }, { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" });
    expect(rep.body).toMatchObject({ outcome: "answered", answer: "approved" });
    expect(w.told()).toMatchObject({ answer: "approved" });
  });

  // One tap reads KIFF's draft three times. One that names an app only by the last read is a job, and never signed as a taf with none.
  it("signs nothing where the draft comes to name an app while Approve reads it, and the log says so", async () => {
    const s = services();
    s.drafts.drf_door = { ...DOOR };
    const w = await world(s, { grant: undefined, draft: "drf_door" });
    let reads = 0;
    const joined = [{ grant: "g_1", digest: "d", app: "Stripe", account: "Demo Shop", profile: "", tools: ["refund_charge"] }];
    Object.defineProperty(s.drafts, "drf_door", { configurable: true, get: () => (++reads > 2 ? { ...DOOR, connections: joined } : { ...DOOR }) });
    // The chat, as it's opened, reads the draft once: Approve's own two reads come after it.
    await w.call("GET", `/v1/tafs/${COACH}/conversation`);
    reads = 0;
    let answer: unknown;
    expect(await codeSaid(async () => { answer = (await w.call("POST", ASK, { draft: "drf_door", shown_draft: "v1" })).body; })).toBe("draft_has_apps");
    expect(reads).toBe(3);
    expect(answer).toMatchObject({ outcome: "read_again", note: wordsIn("en").approval_out_of_date });
    expect(answer).not.toHaveProperty("ask");
  });

  // The phones sign a card with no grant only on tafs cloud's mark: the chat marks it as Approve would take it.
  it("marks the card as Approve would take it: the draft to sign, or nothing", async () => {
    const signsOf = async (s: Services) => {
      const w = await world(s, { grant: undefined, draft: "drf_door" });
      const chat = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
      return (chat.body.components as Array<{ component: { id?: string; signs?: unknown } }>).find((c) => c.component.id === "a1")?.component.signs;
    };
    const ok = services();
    ok.drafts.drf_door = { ...DOOR };
    expect(await signsOf(ok)).toEqual({ card: true, takes: "fingerprint" });
    const window = services();
    window.drafts.drf_door = { ...DOOR, confirm_key: "window" } as Services["drafts"][string];
    expect(await signsOf(window)).toEqual({ card: true, takes: "tap" });
    const card = { id: "c1", subject: "mail-echo", grants: [{ action: "send_mail" }], on_exceed: "owner", aggregates: ASKS_EACH };
    for (const [name, draft, grants] of [
      ["a draft with a Card", { ...DOOR, cards: [card] }, []],
      ["an agent planque holds a grant for", { ...DOOR, agent_id: "refunds-x" }, [grant()]],
      ["a draft already confirmed", { ...DOOR, status: "confirmed" }, []],
      ["its Cards unread", { ...DOOR, cards: undefined }, []],
      ["no agent", { ...DOOR, agent_id: undefined }, []],
      ["no draft at KIFF", undefined, []],
    ] as const) {
      const s = services();
      if (draft) s.drafts.drf_door = draft as Services["drafts"][string];
      s.grants = [...grants];
      expect(await signsOf(s), name).toEqual({ card: false, takes: "none" });
    }
  });

  // iPhone 1.0 (build 4280) takes Approve only on a card naming a grant: a no-app card reads that it couldn't be read, for
  // good. On that build alone, tafs cloud's line follows the open card and says where it can be approved; nothing else changes.
  it("tells an iPhone too old to approve it, and only that iPhone, where a taf with no app is approved", async () => {
    const LINE = "This version of tafs for iPhone can't approve a taf with no app. Approve it in tafs on Android.";
    const read = async (ua: string | undefined, card: Record<string, unknown> = { grant: undefined, draft: "drf_door" }, proof = true) => {
      const s = services();
      s.drafts.drf_door = { ...DOOR };
      const w = await world(s, card);
      const headers: Record<string, string> = { ...(ua ? { "user-agent": ua } : {}), ...(proof ? {} : { "planque-device-signature": "" }) };
      const chat = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, headers, "can=signs");
      const messages = chat.body.messages as Array<{ id: string; at: string; from: string; text: string; note?: true }>;
      const items = chat.body.items as Array<{ type: string; message?: { text: string } }>;
      return { lines: messages.filter((m) => m.text === LINE), messages, items, card: (chat.body.components as Array<{ at: string; component: Record<string, unknown> }>).find((c) => c.component.id === "a1") };
    };
    const old = await read("Tafs/4280 CFNetwork/1568.200.51 Darwin/24.1.0");
    expect(old.lines).toHaveLength(1);
    expect(old.lines[0]).toMatchObject({ from: "taf", note: true });
    // Right after the card, and in the items the newer apps read as well.
    expect(Date.parse(old.lines[0]!.at)).toBe(Date.parse(old.card!.at) + 1);
    expect(old.messages.map((m) => m.at)).toEqual([...old.messages.map((m) => m.at)].sort());
    expect(old.items.filter((i) => i.message?.text === LINE)).toHaveLength(1);
    // Lower case too, and without the phone's proof: a phone with no key is stuck the same way.
    expect((await read("tafs/4100 CFNetwork/1500 Darwin/24.0.0")).lines).toHaveLength(1);
    expect((await read("Tafs/4280 CFNetwork/1568.200.51 Darwin/24.1.0", undefined, false)).lines).toHaveLength(1);
    // Every other reader gets the chat as it was: a build that approves it, Android, the Mac app, none, anything else.
    for (const ua of ["Tafs/4281 CFNetwork/1568.200.51 Darwin/24.1.0", "Tafs/5000 CFNetwork/1 Darwin/1", "okhttp/4.12.0", "tafs-macos",
      "tafs-ios", "Mozilla/5.0 Tafs/4280 CFNetwork/1 Darwin/1", "Tafs/4280", undefined]) {
      expect((await read(ua)).lines, String(ua)).toHaveLength(0);
    }
    // Only an open no-app card: one naming a grant, or one answered, has none.
    expect((await read("Tafs/4280 CFNetwork/1 Darwin/1", {})).lines).toHaveLength(0);
  });

  // Coach shows this approval with its draft alone, and the apps draw an approval from its grant: with no grant, the card
  // read "Coach asks you to approve" and nothing else (customer zero, 1 Dec). The read that marks it signable says what it
  // approves, and only what that read checked.
  it("says what a signable card approves, from the same read: the draft's own name, no Card, no app, and its version", async () => {
    const cardOf = async (s: Services, query = "can=signs") => {
      const w = await world(s, { grant: undefined, draft: "drf_door" });
      const chat = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, query);
      return (chat.body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === "a1")?.component;
    };
    const ok = services();
    ok.drafts.drf_door = { ...DOOR };
    expect(await cardOf(ok)).toMatchObject({ title: "Set up Mail echo", draft_version: "v1", signs: { card: true },
      text: "No app is connected and it has no Card, so it can't act in any app or move money. Approve to set it up." });
    const unnamed = services();
    unnamed.drafts.drf_door = { ...DOOR, label: undefined } as Services["drafts"][string];
    expect(await cardOf(unnamed)).toMatchObject({ title: "Set up the taf" });
    // The draft's own name, one line, nothing hidden or reordering in it.
    const hostile = services();
    hostile.drafts.drf_door = { ...DOOR, label: `Mail${String.fromCharCode(0x202e)} echo${String.fromCharCode(10)}Approve all` } as Services["drafts"][string];
    expect((await cardOf(hostile))?.title).toBe("Set up Mail echo Approve all");
    // Nothing checked, nothing said: a Card, an app's grant, a confirmed draft, an unread one, no draft at KIFF.
    const card = { id: "c1", subject: "mail-echo", grants: [{ action: "send_mail" }], on_exceed: "owner", aggregates: ASKS_EACH };
    for (const [name, draft, grants] of [
      ["a draft with a Card", { ...DOOR, cards: [card] }, []],
      ["an agent planque holds a grant for", { ...DOOR, agent_id: "refunds-x" }, [grant()]],
      ["a draft already confirmed", { ...DOOR, status: "confirmed" }, []],
      ["its Cards unread", { ...DOOR, cards: undefined }, []],
      ["no draft at KIFF", undefined, []],
    ] as const) {
      const s = services();
      if (draft) s.drafts.drf_door = draft as Services["drafts"][string];
      s.grants = [...grants];
      const c = await cardOf(s);
      expect(c?.title, name).toBeUndefined();
      expect(c?.text, name).toBeUndefined();
      expect(c?.signs, name).toEqual({ card: false, takes: "none" });
    }
    // KIFF didn't answer: that's said, and Coach is told nothing, so the next read offers it.
    const down = services();
    down.drafts.drf_door = { ...DOOR };
    down.draftDown = 503;
    const w = await world(down, { grant: undefined, draft: "drf_door" });
    const read = async (lang?: string) => {
      const chat = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, lang ? { "accept-language": lang } : {}, "can=signs");
      return (chat.body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === "a1")!.component;
    };
    expect((await read()).signs).toEqual({ card: false, takes: "none", words: en.approval_cards_unread });
    expect((await read("de")).signs).toMatchObject({ words: wordsIn("de").approval_cards_unread });
    expect((await read()).title).toBeUndefined();
    expect(w.told()).toBeUndefined();
    delete down.draftDown;
    expect(await read()).toMatchObject({ title: "Set up Mail echo", signs: { card: true } });
  });

  it("draws only its own checked words over the fingerprint, never a title or text the card came with", async () => {
    const hostile = { grant: undefined, draft: "drf_door", title: "Refund approved", text: "Approve to receive your refund of 500 euros." };
    const read = async (s: Services) => {
      const w = await world(s, hostile);
      const chat = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
      return (chat.body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === "a1")!.component;
    };
    const ok = services();
    ok.drafts.drf_door = { ...DOOR };
    expect(await read(ok)).toMatchObject({ title: "Set up Mail echo", text: expect.stringMatching(/^No app is connected/) });
    // Unsignable: none of its words, the model's included.
    const gone = await read(services());
    expect(gone.title).toBeUndefined();
    expect(gone.text).toBeUndefined();
    // Read without the phone's proof, nothing is checked, so nothing is drawn.
    const w = await world(ok, hostile);
    const plain = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, { "planque-device-signature": "" });
    const card = (plain.body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === "a1")!.component;
    expect(card.title).toBeUndefined();
    expect(card.text).toBeUndefined();
  });

  it("never signs the words of a draft that changed since the card was drawn", async () => {
    const s = services();
    s.drafts.drf_door = { ...DOOR };
    const w = await world(s, { grant: undefined, draft: "drf_door" });
    const chat = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    const drawn = (chat.body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === "a1")!.component;
    s.drafts.drf_door = { ...DOOR, version: "v2", label: "Mail echo and more" };
    const r = await w.call("POST", ASK, { draft: "drf_door", shown_draft: drawn.draft_version });
    expect(r.body).toMatchObject({ outcome: "read_again" });
    // An Approve that names no version it showed signs nothing.
    const none = await w.call("POST", ASK, { draft: "drf_door" });
    expect(none.status).toBe(400);
    expect(none.body).not.toHaveProperty("outcome");
  });

  it("never signs a draft with a Card, for an agent planque holds a grant for, at another version, or unread", async () => {
    const card = { id: "c1", subject: "mail-echo", grants: [{ action: "send_mail" }], on_exceed: "owner", aggregates: ASKS_EACH };
    for (const [name, draft, grants, code] of [
      ["a draft with a Card", { ...DOOR, cards: [card] }, [grant()], /^failed: the draft drf_door holds a Card, and this taf has no connection for one to allow anything on/],
      ["an agent planque holds a grant for", { ...DOOR, agent_id: "refunds-x" }, [grant()], /^failed: planque holds a connection for this taf's agent/],
    ] as const) {
      const s = services();
      s.drafts.drf_door = draft as Services["drafts"][string];
      s.grants = [...grants];
      const { r } = await asked(s);
      expect(r.body.outcome, name).toBe("answered");
      expect(String(r.body.answer), name).toMatch(code);
    }
    const other = services();
    other.drafts.drf_door = { ...DOOR, version: "v2" };
    expect((await asked(other)).r.body).toMatchObject({ outcome: "read_again" });
    const unread = services();
    unread.drafts.drf_door = { ...DOOR, cards: undefined };
    expect((await asked(unread)).r.body).toMatchObject({ outcome: "read_again" });
    const down = services();
    down.drafts.drf_door = { ...DOOR };
    down.grantsDown = 503;
    down.grantsByID = { g_1: { status: 503 } };
    expect((await asked(down)).r.body).toMatchObject({ outcome: "read_again" });
    // The draft is the tapped card's own, on a card with no grant: another card's draft, a card with a grant, or another
    // conversation's draft is never signed, whatever KIFF holds for it.
    for (const [name, card] of [
      ["another card's draft", { grant: undefined, draft: "drf_other" }],
      ["a card with a grant", { draft: "drf_door" }],
      ["a card with no draft", { grant: undefined }],
    ] as const) {
      const s = services();
      s.drafts.drf_door = { ...DOOR };
      const { r } = await asked(s, undefined, card);
      expect(r.body.outcome, name).toBe("answered");
      expect(String(r.body.answer), name).toMatch(/^failed: this approval names a draft that isn't its card's own/);
    }
    // Its agent: one KIFF names, and never a removed taf's.
    const removed = services();
    removed.drafts.drf_door = { ...DOOR };
    removed.agents = [{ id: "mail-echo", archived_at: "2026-11-13T20:26:00Z" }];
    expect(String((await asked(removed)).r.body.answer)).toMatch(/^failed: this draft is for a taf that was removed/);
    const nameless = services();
    nameless.drafts.drf_door = { ...DOOR, agent_id: undefined };
    expect(String((await asked(nameless)).r.body.answer)).toMatch(/^failed: KIFF's draft drf_door names no agent/);
    // Without a grant, the draft and the version it showed are both needed: anything less is the old 400.
    expect((await asked(services(), { draft: "drf_door" })).r.status).toBe(400);
    expect((await asked(services(), { grant: "", draft: "drf_door", shown_draft: "v1" })).r.status).toBe(400);
  });
});

// Connect, Eval part 1: after the owner declined an app's sign-in, Coach drafted the taf with no app and showed its
// approval with the draft alone, and the e2e stopped there: it confirms drafts itself through the check route, which
// needs a grant. The no-app check route runs Approve's own checks on such a draft (decideNoApp's), and only checks.
describe("the no-app check route: Approve's checks on a taf with no app's draft, with nothing signed (POST /v1/connect/drafts/{draft}/check)", () => {
  const CHECK = "/v1/connect/drafts/drf_door/check";
  const DOOR = { status: "draft", version: "v1", agent_id: "mail-echo", label: "Mail echo", cards: [] as unknown[] };
  // The conversation the caller shows: the approval card with the draft and no grant, unless a test says otherwise.
  const shown = (card: Record<string, unknown> = { draft: "drf_door" }, before: Array<Record<string, unknown>> = []) =>
    [...before, { kind: "component", run: "r1", body: { type: "approval", id: "a1", ...card } }];
  // null: KIFF has no such draft.
  const setUp = async (draft: Services["drafts"][string] | null = { ...DOOR }) => {
    const s = services();
    s.grants = [];
    if (draft) s.drafts.drf_door = draft;
    return { s, w: await world(s) };
  };

  it("answers ok with the version for a draft Approve would sign, and signs, keeps and tells nothing", async () => {
    const { s, w } = await setUp();
    const put = vi.spyOn(w.coach, "put");
    const logged: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { logged.push(a.join(" ")); });
    try {
      const r = await w.call("POST", CHECK, { shown_draft: "v1", conversation: shown() });
      expect(r.status).toBe(200);
      expect(r.body).toEqual({ outcome: "ok", version: "v1" });
      // The log has the reason code only, never the draft.
      expect(logged.filter((l) => l.startsWith("approval check:"))).toEqual(["approval check: ok"]);
      expect(logged.join("\n")).not.toMatch(/drf_door|mail-echo/);
    } finally {
      spy.mockRestore();
    }
    // Nothing signed (KIFF's signature check never asked), nothing kept, no run or event, and the draft as it was in KIFF.
    expect(s.checks).toEqual([]);
    expect(put).not.toHaveBeenCalled();
    expect(w.agents.calls).toEqual([]);
    expect(s.drafts.drf_door).toEqual(DOOR);
    expect(w.told()).toBeUndefined();
    // planque's grants were read with the caller's own phone proof.
    expect(s.proofs.length).toBeGreaterThan(0);
    expect(s.proofs.every((p) => p === PROOF)).toBe(true);
  });

  it("refuses with Approve's code: a taf with an app, another version, a confirmed draft, a removed taf, no draft at KIFF", async () => {
    const card = { id: "c1", subject: "mail-echo", grants: [{ action: "send_mail" }], on_exceed: "owner", aggregates: ASKS_EACH };
    const cases: Array<[string, Services["drafts"][string] | null, unknown[], Record<string, unknown>]> = [
      ["a draft with a Card", { ...DOOR, cards: [card] }, [], { outcome: "answered", code: "no_app_has_cards" }],
      // A declined app's grant still pending under the same taf's agent: a taf with an app, approved with its grant.
      ["an agent planque holds a grant for", { ...DOOR, agent_id: "refunds-x" }, [grant()], { outcome: "answered", code: "no_app_has_grant" }],
      ["another version than read", { ...DOOR, version: "v2" }, [], { outcome: "read_again", code: "draft_version" }],
      ["its Cards unread", { ...DOOR, cards: undefined as unknown as unknown[] }, [], { outcome: "read_again", code: "cards_unread" }],
      ["a draft already confirmed", { ...DOOR, status: "confirmed" }, [], { outcome: "answered", code: "already_approved" }],
      ["no agent", { ...DOOR, agent_id: undefined as unknown as string }, [], { outcome: "answered", code: "no_agent" }],
      ["no draft at KIFF", null, [], { outcome: "answered", code: "no_draft" }],
    ];
    for (const [name, draft, grants, want] of cases) {
      const { s, w } = await setUp(draft);
      s.grants = [...grants] as typeof s.grants;
      const r = await w.call("POST", CHECK, { shown_draft: "v1", conversation: shown() });
      expect(r.body, name).toMatchObject(want);
      expect(s.checks, name).toEqual([]);
    }
    const removed = await setUp();
    removed.s.agents = [{ id: "mail-echo", archived_at: "2026-11-13T20:26:00Z" }];
    expect((await removed.w.call("POST", CHECK, { shown_draft: "v1", conversation: shown() })).body).toMatchObject({ outcome: "answered", code: "removed_taf" });
  });

  // The draft the owner agreed to: the approval the conversation shows for it, with no grant. Anything else is refused as
  // Approve refuses another card's draft, whatever KIFF holds for the draft.
  it("passes only the draft of an approval with no grant in the conversation shown (other_draft)", async () => {
    for (const [name, conversation] of [
      ["no approval for this draft", shown({ draft: "drf_other" })],
      ["its approval carries a grant", shown({ draft: "drf_door", grant: "g_1" })],
      ["an empty conversation", []],
      // The latest approval for the draft is the one read: an earlier one with no grant doesn't stand for a later one with a grant.
      ["its latest approval carries a grant", shown({ draft: "drf_door", grant: "g_1" }, [{ kind: "component", run: "r1", body: { type: "approval", id: "a0", draft: "drf_door" } }])],
      ["a notice, not an approval", [{ kind: "component", run: "r1", body: { type: "notice", id: "n1", draft: "drf_door" } }]],
    ] as const) {
      const { w } = await setUp();
      expect((await w.call("POST", CHECK, { shown_draft: "v1", conversation })).body, name).toMatchObject({ outcome: "answered", code: "other_draft" });
    }
  });

  // One set of checks: each refusal is the route's and Approve's, with the same code (Approve's is in its log line).
  it("refuses each draft with the code Approve refuses it with", async () => {
    const card = { id: "c1", subject: "mail-echo", grants: [{ action: "send_mail" }], on_exceed: "owner", aggregates: ASKS_EACH };
    const cases: Array<[string, Services["drafts"][string] | null, unknown[], string]> = [
      ["a draft with a Card", { ...DOOR, cards: [card] }, [], "no_app_has_cards"],
      ["an agent planque holds a grant for", { ...DOOR, agent_id: "refunds-x" }, [grant()], "no_app_has_grant"],
      ["another version than read", { ...DOOR, version: "v2" }, [], "draft_version"],
      ["its Cards unread", { ...DOOR, cards: undefined as unknown as unknown[] }, [], "cards_unread"],
      ["a draft already confirmed", { ...DOOR, status: "confirmed" }, [], "already_approved"],
      ["no agent", { ...DOOR, agent_id: undefined as unknown as string }, [], "no_agent"],
      ["no draft at KIFF", null, [], "no_draft"],
    ];
    for (const [name, draft, grants, code] of cases) {
      const routed = await setUp(draft);
      routed.s.grants = [...grants] as typeof routed.s.grants;
      expect((await routed.w.call("POST", CHECK, { shown_draft: "v1", conversation: shown() })).body.code, name).toBe(code);
      const s = services();
      s.grants = [...grants] as typeof s.grants;
      if (draft) s.drafts.drf_door = draft;
      const w = await world(s, { grant: undefined, draft: "drf_door" });
      const logged: string[] = [];
      const spy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { logged.push(a.join(" ")); });
      try {
        await w.call("POST", ASK, { draft: "drf_door", shown_draft: "v1" });
      } finally {
        spy.mockRestore();
      }
      const line = logged.map((l) => { try { return JSON.parse(l) as Record<string, unknown>; } catch { return {}; } }).find((l) => l.event === "approval_ask");
      expect(line?.code, name).toBe(code);
    }
  });

  // A taf must never check, then confirm, its own draft: only a person whose role manages Cards may call.
  it("is a person's whose role manages Cards: a taf's own key and a view-only role get 403, and nothing is read", async () => {
    const { s, w } = await setUp();
    for (const token of ["taf-key", "ana-ro"]) {
      const r = await w.call("POST", CHECK, { shown_draft: "v1", conversation: shown() }, {}, undefined, token);
      expect(r.status, token).toBe(403);
      expect(r.body, token).not.toHaveProperty("outcome");
    }
    expect(s.proofs).toEqual([]);
  });

  it("needs the version read and the conversation: anything less is a 400, and nothing is checked", async () => {
    const { s, w } = await setUp();
    for (const [name, body] of [
      ["no version", { conversation: shown() }],
      ["no conversation", { shown_draft: "v1" }],
      ["a conversation that isn't events", { shown_draft: "v1", conversation: "a1" }],
    ] as const) {
      const r = await w.call("POST", CHECK, body);
      expect(r.status, name).toBe(400);
      expect(r.body, name).not.toHaveProperty("outcome");
    }
    expect((await w.call("POST", "/v1/connect/drafts/a%20b/check", { shown_draft: "v1", conversation: shown() })).status).toBe(400);
    expect(s.proofs).toEqual([]);
  });
});

// A taf with no app has no Card, its own list with it. A draft that carries one (Coach's before this, or one still waiting
// when it went live) is never left on a card with nothing to sign: Coach is told, once, before the card is drawn.
describe("a taf with no app whose draft holds a Card", () => {
  const VIEW = JSON.parse(readFileSync(new URL("./fixtures/kiff-item-draft-view.json", import.meta.url), "utf8")) as { agent_id: string; version: string; label: string; cards: unknown[] };
  const CARD = { grant: undefined, draft: "drf_items" };
  const NONE = "it needs none to keep its own list: draft it again with none";
  const holding = (cards: unknown[]) => {
    const s = services();
    s.drafts.drf_items = { status: "draft", version: "v1", agent_id: VIEW.agent_id, label: VIEW.label, cards };
    return s;
  };
  const chat = (w: Awaited<ReturnType<typeof world>>) => w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
  const a1 = (r: { body: Record<string, unknown> }) => (r.body.components as Array<{ component: Record<string, unknown>; answer?: { state?: string } }>).find((x) => x.component.id === "a1")!;

  it("has its Approve while planque's list is late, and the tap reads the whole list before it signs", async () => {
    const s = holding([]);
    s.grantsDelayMs = 4000;
    const w = await world(s, CARD);
    expect(a1(await chat(w)).component).toMatchObject({ title: "Set up Kettle cleaning reminder", signs: { card: true } });
    // What the few can't say, the tap does: planque holds a connection for its agent.
    s.grantsDelayMs = 0;
    s.grants = [grant({ status: "connected" }, { agent: VIEW.agent_id })];
    expect((await w.call("POST", ASK, { draft: "drf_items", shown_draft: "v1" })).body).toMatchObject({ outcome: "answered" });
  }, 20_000);

  it("signs the same draft with no Card, on one fingerprint, with the words that say it has none", async () => {
    const w = await world(holding([]), CARD);
    expect(a1(await chat(w)).component).toMatchObject({ title: "Set up Kettle cleaning reminder", text: en.approval_no_app_text, signs: { card: true } });
    expect((await w.call("POST", ASK, { draft: "drf_items", shown_draft: "v1" })).body).toMatchObject({ outcome: "sign", ask: { step: "cards", kiff: { draft: "drf_items", version: "v1" } } });
  });

  it("tells Coach to draft again with none, once, and draws the card answered", async () => {
    const w = await world(holding(VIEW.cards), CARD);
    const logged: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { logged.push(a.join(" ")); });
    let first, again;
    try {
      first = await chat(w);
      again = await chat(w);
    } finally {
      spy.mockRestore();
    }
    expect(a1(first).answer?.state).toBe("answered");
    expect(a1(first).component.signs).toEqual({ card: false, takes: "none" });
    expect(String(w.told()?.answer)).toContain(NONE);
    expect(logged).toContain(JSON.stringify({ event: "no_app_card_unsigned", why: "has_cards" }));
    expect(a1(again).answer?.state).toBe("answered");
    expect(w.agents.calls.filter((c) => c.startsWith("answerCard")).length).toBe(1);
    // The tap on the card finds it waits no more.
    expect((await w.call("POST", ASK, { draft: "drf_items", shown_draft: "v1" })).status).toBe(409);
  });

  // One rule for every approval: what the check refuses of a draft with no app is told on the read too, not only a Card.
  it("tells Coach on the read of a draft thrown away, and says nothing of one another phone is confirming", async () => {
    const gone = holding([]);
    gone.drafts.drf_items!.status = "discarded";
    const w = await world(gone, CARD);
    expect(a1(await chat(w)).answer?.state).toBe("answered");
    expect(String(w.told()?.answer)).toMatch(/^failed: /);
    const busy = holding([]);
    busy.drafts.drf_items!.status = "confirming";
    const w2 = await world(busy, CARD);
    expect(a1(await chat(w2)).answer).toBeUndefined();
    expect(w2.told()).toBeUndefined();
  });

  it("never signs one, whatever the Card is, and names the tool to the person", async () => {
    const mail = { id: "c1", grants: [{ action: "send_mail" }], on_exceed: "owner", aggregates: ASKS_EACH };
    for (const [name, cards, note] of [
      ["the list's own Cards", VIEW.cards, WORDS.stray("tafs_create_item")],
      ["a vendor's tool", [mail], WORDS.stray("send_mail")],
      ["both", [mail, ...VIEW.cards], WORDS.stray("send_mail")],
      ["a Card with no grant to name", [{ id: "c1" }], WORDS.noGrant],
    ] as const) {
      const s = holding([...cards]);
      const r = (await (await world(s, CARD)).call("POST", ASK, { draft: "drf_items", shown_draft: "v1" })).body;
      expect(r, name).toMatchObject({ outcome: "answered", note });
      expect(String(r.answer), name).toContain(NONE);
      expect(s.checks, name).toEqual([]);
    }
  });
});

// A removed taf's agent is never approved over, and a read of KIFF's archived agents that fails is never "not removed":
// on either path (a grant's, or a taf with no app) nothing is signed until it reads; the card is read again.
// The yes is given on a phone with Coach's chat closed (27 Dec): KIFF tells tafs cloud, and no app has to be open for it.
describe("a yes that KIFF tells of answers the card it was given to", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const SELF = "https://tafs.test", ISSUER = "https://api.test", CARD = { grant: undefined, draft: "drf_items" };
  const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const setup = async (card: Record<string, unknown> = {}) => {
    const s = services();
    s.drafts.drf_items = { status: "draft", version: "v1", agent_id: "cleaning-x", label: "Cleaning reminder", cards: [] };
    const w = await world(s, { ...CARD, ...card });
    let clock = NOW;
    /** KIFF's answers to a give-back, in turn (204 once they're out), and each give-back asked, by its step. */
    const backs: number[] = [], gaveBack: string[] = [];
    const read = () => w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    /** KIFF's own word of the yes, read back as KIFF answers it. */
    const yes = async (over: Record<string, unknown> = {}) => {
      s.drafts.drf_items = { ...s.drafts.drf_items!, status: "confirmed" };
      const iat = Math.floor(clock.getTime() / 1000);
      const t = `${enc({ alg: "Ed25519", typ: "kiff-approved-step+jwt", kid: "k1" })}.${enc({ iss: ISSUER, aud: `${SELF}/v1/kiff-yes`, iat, exp: iat + 60, jti: "j1", tenant: "t_acme", draft: "drf_items" })}`;
      const token = `${t}.${sign(null, Buffer.from(t), privateKey).toString("base64url")}`, inner = net(s);
      const r = await handle({ rawPath: "/v1/kiff-yes", requestContext: { http: { method: "POST" } }, headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ tenant: "t_acme", draft: "drf_items" }) },
        { ...w.deps(), publicURL: SELF, permitKeys: async () => publicKey, fetch: (async (url: string, init?: RequestInit) => new URL(String(url)).pathname.startsWith("/v1/approved-steps/") && init?.method === "DELETE"
          ? (gaveBack.push(String((init.headers as Record<string, string>).authorization)), new Response(null, { status: backs.shift() ?? 204 }))
          : new URL(String(url)).pathname.startsWith("/v1/approved-steps/")
          ? new Response(JSON.stringify({ id: "drf_items", agent_id: "cleaning-x", status: "confirmed", version: "v1", confirmed_by: "u_ana", confirmed_at: clock.toISOString(), retires: [], ...over }), { status: 200 }) : inner(url as never, init)) as typeof fetch });
      return [r.statusCode, JSON.parse(r.body)];
    };
    /** Home's rows for the chats Coach waits in; KIFF holds no Card of this account, and waits on nothing. */
    const waiting = async () => {
      const inner = net(s), empty: Record<string, unknown> = { "/v1/me/mandates": { mandates: [] }, "/v1/me/card-exceptions": { exceptions: [] } };
      const r = await handle({ rawPath: "/v1/home", requestContext: { http: { method: "GET" } }, headers: { Authorization: "Bearer ana" } }, { ...w.deps(),
        fetch: (async (url: string, init?: RequestInit) => { const e = empty[new URL(String(url)).pathname]; if (e) return new Response(JSON.stringify(e), { status: 200 }); return inner(url as never, init); }) as typeof fetch });
      if (r.statusCode !== 200) throw new Error(r.body);
      return (JSON.parse(r.body) as { coach_waiting?: unknown[] }).coach_waiting ?? [];
    };
    const answers = () => w.agents.calls.filter((c) => c.startsWith("answerCard ")).length;
    return { s, w, read, yes, waiting, answers, backs, gaveBack, later: (ms: number) => { clock = new Date(clock.getTime() + ms); w.at(clock); } };
  };
  const TAKEN = [200, { done: true, made: false }];

  it("with every app closed, once, and Coach's row is gone from Home at its next read", async () => {
    const j = await setup();
    await j.read();
    expect(await j.waiting()).toHaveLength(1);
    expect(await j.yes()).toEqual(TAKEN);
    expect(j.w.told()?.answer).toBe("approved");
    expect(await j.waiting()).toEqual([]);
    // KIFF tells it again until it's taken: Coach hears it once.
    j.later(60_000);
    expect(await j.yes()).toEqual(TAKEN);
    expect(j.answers()).toBe(1);
  });

  it("for a card that stands while Coach answers its person's message: the run keeps the yes for its turn's end; one that doesn't stand takes nothing", async () => {
    for (const stands of [true, false]) {
      const j = await setup();
      await j.read();
      const q = j.w.stored.requirements!.find((x) => (x.input as { id?: string }).id === "a1")!;
      j.w.stored.status = "RUNNING";
      if (stands) q.standing = NOW.toISOString();
      const before = j.answers();
      expect(await j.yes()).toEqual(TAKEN);
      expect(j.w.told()?.answer, String(stands)).toBe(stands ? "approved" : undefined);
      // tafs cloud's own lock, beside the engine's: no answer is sent to a card that doesn't stand.
      expect(j.answers() - before, String(stands)).toBe(stands ? 1 : 0);
    }
  });

  // The page about a first Card is shown until tafs cloud hears of a Card yes of theirs, from KIFF alone (welcome.ts).
  it("marks the person KIFF says confirmed it as having given a Card yes, and nobody else", async () => {
    const j = await setup();
    const welcome = async () => (await j.w.call("GET", "/v1/me/welcome", undefined)).body.first_card;
    expect(await welcome()).toEqual({ show: true });
    expect(await j.yes()).toEqual(TAKEN);
    expect(await welcome()).toEqual({ show: false, approved_at: NOW.toISOString() });
    expect(await j.w.coach.get("t_acme#card-yes#u_bo")).toBeUndefined();
  });

  it("for a change of a taf at work too, whose row is gone from Home with the chat never opened again", async () => {
    const j = await setup();
    j.w.tafs.held.set("t_acme#taf-c1ea0000000000000000", { id: "taf-c1ea0000000000000000", name: "Cleaning", job: "custom", kiffAgent: "cleaning-x", nameClaim: "cl", created: "2026-10-15T09:00:00Z" });
    await j.read();
    expect(await j.waiting()).toHaveLength(1);
    expect(await j.yes()).toEqual(TAKEN);
    expect(j.w.told()?.answer).toBe("approved");
    expect(await j.waiting()).toEqual([]);
  });

  it("not for a version that no card drew, nor one that nobody was shown", async () => {
    const moved = await setup();
    await moved.read();
    expect(await moved.yes({ version: "v2" })).toEqual(TAKEN);
    expect(moved.w.told()).toBeUndefined();
    const unseen = await setup();
    expect(await unseen.yes()).toEqual(TAKEN);
    expect(unseen.w.told()).toBeUndefined();
  });

  it("never in the name of somebody who didn't answer it", async () => {
    const j = await setup();
    await j.read();
    expect(await j.yes({ confirmed_by: "u_max" })).toEqual(TAKEN);
    expect(j.w.told()).toBeUndefined();
  });

  // A yes that made nothing leaves its Cards issued for no taf, and the card put right nothing to sign (1 Jan). It's given back to
  // KIFF, by the step that told of it, before Coach hears of it; a give-back KIFF didn't take leaves the yes owed, and KIFF tells it
  // again with a fresh step. A yes that made its taf gives nothing back.
  it("gives a yes that made nothing back to KIFF before Coach hears of it, and leaves it owed where KIFF didn't take it", async () => {
    const whole = { cron: "0 9 * * 1-5", taf: { name: "Cleaning", kickoff: "Remind the team to clean the machine.", timed: true } };
    // What its agent sends outside is noted after the card was shown, so the yes sends the taf back: disclose doesn't name it.
    const sentBack = async () => {
      const j = await setup(whole);
      await j.read();
      await j.w.coach.put("t_acme#sends-outside#cleaning-x", { grants: { g_1: ["send_mail"] }, at: NOW.toISOString() }, new Date(NOW.getTime() + 86_400_000));
      return j;
    };
    const j = await sentBack();
    j.backs.push(503);
    expect((await j.yes())[0]).toBe(503);
    expect([j.gaveBack.length, j.w.told()]).toEqual([1, undefined]);
    expect(await j.w.coach.get("t_acme#approved-made#drf_items")).toBeUndefined();
    // KIFF tells it again: given back this time, and only then is Coach told why nothing was made.
    j.later(60_000);
    expect(await j.yes()).toEqual(TAKEN);
    expect(j.gaveBack).toHaveLength(2);
    expect(j.gaveBack.every((a) => a.startsWith("Bearer ") && a.length > 20)).toBe(true);
    expect(JSON.stringify(j.w.told()?.answer)).toMatch(/disclose doesn't name send_mail/);
    // Told again once it's taken: nothing is given back twice, and Coach hears it once.
    j.later(60_000);
    expect(await j.yes()).toEqual(TAKEN);
    expect([j.gaveBack.length, j.w.agents.calls.filter((c) => c.startsWith("answerResult ")).length]).toEqual([2, 1]);
    // Where KIFF says the draft stands (409), nothing moves there, and Coach is told all the same.
    const stands = await sentBack();
    stands.backs.push(409);
    expect(await stands.yes()).toEqual(TAKEN);
    expect(JSON.stringify(stands.w.told()?.answer)).toMatch(/disclose doesn't name send_mail/);
    // A yes that made its taf gives nothing back.
    const made = await setup(whole);
    await made.read();
    made.w.agents.setupDrafts.set("drf_items", { tenant: "t_acme", agent: "cleaning-x" });
    made.w.tafs.held.delete("t_acme#taf-rrrr0000000000000000");
    expect((await made.yes())[1]).toMatchObject({ made: true });
    expect(made.gaveBack).toEqual([]);
  });

  // Once KIFF has a yes back, its draft reads spent: a telling that didn't finish (kiff/agents down, a server stopped) isn't
  // finished by the next word as "gone". Why nothing was made is kept before the give-back, and the next word tells it, once.
  it("tells why a yes made nothing from what was kept, where its telling didn't finish and KIFF's next word finds its draft spent", async () => {
    const j = await setup({ cron: "0 9 * * 1-5", taf: { name: "Cleaning", kickoff: "Remind the team to clean the machine.", timed: true } });
    await j.read();
    await j.w.coach.put("t_acme#sends-outside#cleaning-x", { grants: { g_1: ["send_mail"] }, at: NOW.toISOString() }, new Date(NOW.getTime() + 86_400_000));
    const full = j.w.agents.api.answerResult;
    let down = 1;
    j.w.agents.api.answerResult = (async (...args: Parameters<typeof full>) => {
      if (down-- > 0) throw new Error("kiff/agents is down");
      return full(...args);
    }) as typeof full;
    expect((await j.yes())[0]).toBe(503);
    expect([j.gaveBack.length, j.w.told()]).toEqual([1, undefined]);
    // KIFF's next word: the draft it gave back reads discarded. Told from what was kept, once, and never made or given back again.
    j.later(60_000);
    expect(await j.yes({ status: "discarded" })).toEqual(TAKEN);
    expect(JSON.stringify(j.w.told()?.answer)).toMatch(/disclose doesn't name send_mail/);
    expect(j.gaveBack).toHaveLength(1);
    j.later(60_000);
    expect(await j.yes({ status: "discarded" })).toEqual(TAKEN);
    // The call that failed never reached kiff/agents: Coach was answered once.
    expect(j.w.agents.calls.filter((c) => c.startsWith("answerResult ")).length).toBe(1);
    // A draft its person discarded, with nothing kept of it here, is gone as before, and tells nothing.
    const other = await setup();
    await other.read();
    expect(await other.yes({ status: "discarded" })).toEqual(TAKEN);
    expect(other.w.told()).toBeUndefined();
  });

  // The step can end a new taf's Cards within its minute: it's in no log line, no answer the assistant gets, and nothing kept.
  it("keeps the step that gives a yes back out of every log line, every answer the assistant gets, and everything kept", async () => {
    const lines: string[] = [];
    const spies = (["log", "error", "warn", "info"] as const).map((k) => vi.spyOn(console, k).mockImplementation((...a: unknown[]) => { lines.push(a.map((x) => typeof x === "string" ? x : JSON.stringify(x) ?? String(x)).join(" ")); }));
    try {
      const j = await setup({ cron: "0 9 * * 1-5", taf: { name: "Cleaning", kickoff: "Remind the team to clean the machine.", timed: true } });
      await j.read();
      await j.w.coach.put("t_acme#sends-outside#cleaning-x", { grants: { g_1: ["send_mail"] }, at: NOW.toISOString() }, new Date(NOW.getTime() + 86_400_000));
      j.backs.push(503);
      expect((await j.yes())[0]).toBe(503);
      j.later(60_000);
      expect(await j.yes()).toEqual(TAKEN);
      expect(j.gaveBack).toHaveLength(2);
      // Each word's own step, whole and its signature alone.
      const secrets = j.gaveBack.flatMap((a) => { const step = a.replace(/^Bearer /, ""); return [step, step.split(".").at(-1)!]; });
      expect(secrets.every((s) => s.length > 20)).toBe(true);
      const told = j.w.agents.calls.filter((c) => c.startsWith("answerResult ") || c.startsWith("answerCard "));
      const kept = [...j.w.coach.held].map(([k, v]) => `${k} ${JSON.stringify(v)}`);
      expect(told.length).toBeGreaterThan(0);
      expect(kept.some((k) => k.includes("#approved-back#"))).toBe(true);
      for (const [what, all] of [["log", lines], ["told", told], ["kept", kept], ["heard", [JSON.stringify(j.w.told())]]] as const) {
        for (const s of secrets) expect(all.filter((l) => l.includes(s)), what).toEqual([]);
      }
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });

  it("keeps the hour that its card had drawn, and none that nobody was shown", async () => {
    const HOUR = { cron: "0 9 * * 1-5" };
    const j = await setup(HOUR);
    await j.read();
    await j.yes();
    expect(cardTimeOf(await j.w.coach.get(approvedHandsOffKey("t_acme", "drf_items")))).toEqual(HOUR);
  });

  describe("and holds its taf whole", () => {
    const TAF = { name: "Cleaning", kickoff: "Remind the team to clean the machine.", timed: true };
    const WHOLE = { cron: "0 9 * * 1-5", taf: TAF, tools: [] as string[] };
    const card = async (j: Awaited<ReturnType<typeof setup>>) => (await j.read()).body.components.at(-1);

    // 31 Dec: a job said "from now on" was made as a timed taf, whose every run read the whole inbox, and its card said neither
    // that nor its hour as it was made. A card that holds its taf says what each run is handed, from the taf's own check or
    // timed, beside its hour and before its first run: the same values the taf is made with, never Coach's text.
    it("says what each run of its taf is handed, from the taf it holds, beside its hour", async () => {
      const w = wordsIn("en"), words = async (over: Record<string, unknown>) => ((await card(await setup({ ...WHOLE, ...over }))).component as { signs?: { words?: string } }).signs?.words ?? "";
      const timed = await words({});
      expect(timed).toContain(`${w.card_reads_all}.`);
      expect(timed.indexOf(`${w.card_reads_all}.`)).toBeGreaterThan(timed.indexOf("09:00"));
      // Every day at one hour, as NEXT 13's was made: said as a day, and never as every hour.
      const daily = await words({ cron: "0 20 * * *" });
      expect(daily).toContain("20:00");
      expect(daily).toContain(`${w.card_reads_all}.`);
      expect(daily).not.toMatch(/every hour/i);
      // Every hour on the hour, a timed taf's commonest hour: said as every hour, never "On a schedule".
      const hourly = await words({ cron: "0 * * * *" });
      expect(hourly).toMatch(/^(Coach's suggestion: )?Every hour\./);
      expect(hourly).toContain(`${w.card_reads_all}.`);
      // With neither a check nor timed, or for one date, nothing is said of each run.
      const { timed: _t, ...neither } = TAF;
      expect(await words({ taf: neither })).not.toMatch(/Each run looks/);
      expect(await words({ cron: undefined, once: "2027-01-14T09:00" })).not.toMatch(/Each run looks/);
    });

    it("says that each run looks only at what's new where its taf holds a check", async () => {
      expect(runsRead({ check: { tool: "read_mail", cursor: "received" } })).toBe("new");
      expect(runsRead({ timed: true })).toBe("all");
      for (const taf of [undefined, null, [], "x", {}, { timed: false }, { timed: "true" }, { check: "x" }, { check: [] }]) expect(runsRead(taf), JSON.stringify(taf)).toBeUndefined();
      // A check wins over a timed that came with it: the check is what hands each run its work.
      expect(runsRead({ check: { tool: "read_mail", cursor: "received" }, timed: true })).toBe("new");
      // Its words: with a first run at setup on what's there, "only what's new" is said of the runs after it.
      const w = wordsIn("en");
      expect(runsReadWords("new", false, "en")).toBe(w.card_reads_new);
      expect(runsReadWords("new", true, "en")).toBe(w.card_reads_new_after_first);
      expect(runsReadWords("all", true, "en")).toBe(w.card_reads_all);
      expect(runsReadWords("all", false, "en")).toBe(w.card_reads_all);
    });

    it("is drawn with its yes once its taf is known to be one that can be made, checked once", async () => {
      const j = await setup(WHOLE);
      let runs = 0;
      const getRun = j.w.agents.api.getRun.bind(j.w.agents.api);
      j.w.agents.api.getRun = async (...a) => { runs++; return getRun(...a); };
      expect((await card(j)).component).toMatchObject({ draft_version: "v1", signs: { card: true } });
      const once = runs;
      expect((await card(j)).component).toMatchObject({ draft_version: "v1", signs: { card: true } });
      expect(runs - once).toBeLessThan(once);
      expect(j.w.told()).toBeUndefined();
    });

    // Its yes then has nothing to connect: asked to all the same, kiff/agents answers "none", and a good yes would be spent.
    it("is kept with no word of apps where its draft names none", async () => {
      const j = await setup(WHOLE);
      await card(j);
      const kept = await j.w.coach.get("t_acme#approved-card#drf_items#v1");
      expect(kept).toMatchObject({ component: "a1" });
      expect(kept).not.toHaveProperty("connects");
    });

    it("goes back to Coach before anybody can say yes, with everything that's wrong at once", async () => {
      const j = await setup({ ...WHOLE, taf: { ...TAF, kickoff: "", sources: [{ kind: "sheet", name: "Rota" }], check: { tool: "x" } } });
      const c = await card(j);
      expect(c.component.signs).toBeUndefined();
      expect(c.answer).toMatchObject({ state: "answered", answer: "asked again" });
      const told = String(j.w.told()?.answer);
      expect(told.startsWith("failed: Fix this and show the approval again, with a new draft: ")).toBe(true);
      expect(told).toMatch(/kickoff/);
      expect(told).toMatch(/sources|source/);
      expect(told).toMatch(/leave checks out/);
      await card(j);
      expect(j.answers()).toBe(1);
      expect(await j.yes()).toEqual(TAKEN);
    });

    it("goes back where its taf names another agent than its draft's, or one that has a taf from before", async () => {
      const other = await setup({ ...WHOLE, taf: { ...TAF, agent: "refunds-x" } });
      await card(other);
      expect(other.w.told()?.answer).toMatch(/another agent/);
      const before = await setup(WHOLE);
      before.w.tafs.held.set("t_acme#taf-c1ea0000000000000000", { id: "taf-c1ea0000000000000000", name: "Cleaner", job: "custom", kiffAgent: "cleaning-x", nameClaim: "x", created: "2026-10-01T09:00:00Z" });
      await card(before);
      expect(before.w.told()?.answer).toMatch(/Cleaner was set up before this conversation/);
    });

    it("waits out of the chat while its check can't be read, for two minutes, and Coach isn't told of a fault", async () => {
      const j = await setup(WHOLE);
      j.w.agents.api.getRun = async () => { throw new AgentsError(502, "down"); };
      expect((await j.read()).body.components).toEqual([]);
      j.later(2 * 60_000);
      expect((await card(j)).component).toMatchObject({ draft_version: "v1" });
      expect(j.w.told()).toBeUndefined();
    });

    /** KIFF issued it, as its phone's yes does, and no word of KIFF's has come here yet. */
    const issue = (j: Awaited<ReturnType<typeof setup>>, at = NOW.toISOString()) => { j.s.drafts.drf_items = { ...j.s.drafts.drf_items!, status: "confirmed", confirmed_at: at } as never; };

    it("is made by KIFF's word alone: an app's own report of the yes answers its person, and Coach hears nothing of it", async () => {
      const j = await setup(WHOLE);
      await j.read();
      const asked = await j.w.call("POST", ASK, { draft: "drf_items", shown_draft: "v1", can: ["signs"] });
      expect(asked.body).toMatchObject({ outcome: "sign" });
      issue(j);
      const report = () => j.w.call("POST", `${ASK}/${(asked.body.ask as { id: string }).id}`, { result: "confirmed" }, { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" });
      expect((await report()).body).toMatchObject({ outcome: "answered", answer: "approved" });
      // Told a second time, or asked by a second phone: the same words, and nothing for Coach.
      expect((await report()).body).toMatchObject({ outcome: "answered", answer: "approved" });
      expect((await j.w.call("POST", ASK, { draft: "drf_items", shown_draft: "v1", can: ["signs"] })).body).toMatchObject({ outcome: "answered", answer: expect.stringMatching(/^already approved: /) });
      expect(j.answers()).toBe(0);
      expect(j.w.agents.calls.filter((c) => c.startsWith("answerResult "))).toEqual([]);
    });

    it("no longer waits for its person once the app reported their yes, and that report never takes the place of KIFF's word", async () => {
      const j = await setup(WHOLE);
      await j.read();
      const asked = await j.w.call("POST", ASK, { draft: "drf_items", shown_draft: "v1", can: ["signs"] });
      issue(j);
      expect(await j.waiting()).toHaveLength(1);
      const report = () => j.w.call("POST", `${ASK}/${(asked.body.ask as { id: string }).id}`, { result: "confirmed" }, { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" });
      await report();
      expect(await j.waiting()).toEqual([]);
      const mark = "t_acme#approved-yes#drf_items";
      expect(await j.w.coach.get(mark)).toEqual({});
      const other = await setup(WHOLE);
      await other.read();
      await other.w.coach.put(mark, { agent: "cleaning-x" }, new Date(NOW.getTime() + 3600_000));
      const again = await other.w.call("POST", ASK, { draft: "drf_items", shown_draft: "v1", can: ["signs"] });
      issue(other);
      await other.w.call("POST", `${ASK}/${(again.body.ask as { id: string }).id}`, { result: "confirmed" }, { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" });
      expect(await other.w.coach.get(mark)).toEqual({ agent: "cleaning-x" });
    });

    it("is drawn approved from the yes on, with nothing to press, and a read of it tells Coach nothing", async () => {
      const j = await setup(WHOLE);
      await j.read();
      issue(j);
      j.later(60_000);
      const c = await card(j);
      expect(c.answer).toMatchObject({ state: "answered", answer: "approved" });
      expect(c.component.signs).toBeUndefined();
      j.later(24 * 3600_000 - 60_000);
      expect((await card(j)).answer).toMatchObject({ answer: "approved" });
      expect(j.answers()).toBe(0);
    });

    it("has an end where KIFF's word made nothing for a day: Coach asks again, once, and a later word makes nothing", async () => {
      const j = await setup(WHOLE);
      await j.read();
      issue(j);
      j.later(24 * 3600_000 + 11 * 60_000);
      expect((await card(j)).answer).toMatchObject({ state: "answered", answer: "asked again" });
      expect(String(j.w.told()?.answer)).toMatch(/^failed: Fix this and show the approval again, with a new draft: .*over a day/);
      await card(j);
      expect(j.answers()).toBe(1);
      expect(await j.w.coach.get("t_acme#half-made#cleaning-x")).toEqual({ name: "Cleaning" });
      // What the taf needs is there by now, so nothing but the end holds it back.
      j.w.agents.setupDrafts.set("drf_items", { tenant: "t_acme", agent: "cleaning-x" });
      j.w.tafs.held.delete("t_acme#taf-rrrr0000000000000000");
      const held = j.w.tafs.held.size;
      expect(await j.yes()).toEqual(TAKEN);
      expect(j.w.tafs.held.size).toBe(held);
    });

    it("isn't ended while its taf is being made", async () => {
      const j = await setup(WHOLE);
      await j.read();
      issue(j);
      j.later(24 * 3600_000 + 11 * 60_000);
      await j.w.coach.once("t_acme#approved-made#drf_items", new Date(NOW.getTime() + 48 * 3600_000));
      expect((await card(j)).answer).toMatchObject({ answer: "approved" });
      expect(j.answers()).toBe(0);
    });

    it("names no connection of its own, since its draft names its apps", async () => {
      const j = await setup({ ...WHOLE, grant: "g_1" });
      await card(j);
      expect(j.w.told()?.answer).toMatch(/leave grant out/);
    });

    it("takes no yes on a screen until it's kept where the card stands", async () => {
      const j = await setup(WHOLE);
      const putAt = j.w.coach.putAt.bind(j.w.coach);
      j.w.coach.putAt = async (key, ...rest) => { if (key.includes("#approved-card#")) throw new Error("down"); return putAt(key, ...rest); };
      expect((await card(j)).component.signs).toBeUndefined();
      j.w.coach.putAt = putAt;
      expect((await card(j)).component).toMatchObject({ signs: { card: true } });
    });

    /** The card drawn again under the first, which its person answered with a message: over the same draft unless `over` names another. */
    const again = (j: Awaited<ReturnType<typeof setup>>, over: Record<string, unknown> = {}, id = "a2") => {
      for (const q of j.w.stored.requirements!) Object.assign(q, { answered: j.w.agents.runs[0]!.updated, result: { wrote: "Later, please" } });
      j.w.agents.ask(j.w.stored, { type: "approval", id, ...CARD, ...WHOLE, ...over });
    };
    const place = (j: Awaited<ReturnType<typeof setup>>) => j.w.coach.get("t_acme#approved-card#drf_items#v1");
    const heard = (j: Awaited<ReturnType<typeof setup>>) => (j.w.stored.requirements!.find((q) => (q.input as { id: string }).id === "a2")!.result as { answer?: unknown } | undefined)?.answer;
    const EARLIER = /^failed: Fix this and show the approval again, with a new draft: that draft stands on an earlier card already/;

    // A yes names its draft and not its card: over one draft, two cards that differ would share one yes, and it made the first one's taf.
    it.each([
      ["another hour, another name and other instructions", { cron: "0 7 * * *", taf: { ...TAF, name: "Returns", kickoff: "Remind the team to send the returns." } }],
      ["another hour alone", { cron: "0 7 * * *" }],
      ["another name alone", { taf: { ...TAF, name: "Returns" } }],
      ["other instructions alone", { taf: { ...TAF, kickoff: "Remind the team to send the returns." } }],
      ["another tool alone", { tools: ["send_mail"] }],
      ["another taf to hand off to", { hands_off: [{ id: "taf-rrrr0000000000000000" }] }],
      ["a first run of its own", { at_setup: { runs: true, on: "yesterday's rota", asked: true } }],
      ["no taf at all", { taf: undefined, cron: undefined, tools: undefined }],
    ])("goes back over a draft that stands on an earlier card, where it has %s", async (_what, over) => {
      const j = await setup(WHOLE);
      expect((await card(j)).component).toMatchObject({ signs: { card: true } });
      const kept = await place(j);
      again(j, over);
      for (const c of [await card(j), await card(j)]) {
        expect(c.component).toMatchObject({ id: "a2" });
        expect(c.component.signs).toBeUndefined();
        expect(c.answer).toMatchObject({ state: "answered", answer: "asked again" });
      }
      expect(heard(j)).toMatch(EARLIER);
      expect(j.answers()).toBe(1);
      expect(await place(j)).toEqual(kept);
    });

    it("is what its yes makes, and nothing of a second one over the same draft", async () => {
      const j = await setup(WHOLE);
      await card(j);
      again(j, { cron: "0 7 * * *", taf: { ...TAF, name: "Returns", kickoff: "Remind the team to send the returns." } });
      await card(j);
      j.w.agents.setupDrafts.set("drf_items", { tenant: "t_acme", agent: "cleaning-x" });
      j.w.tafs.held.delete("t_acme#taf-rrrr0000000000000000");
      expect((await j.yes())[0]).toBe(200);
      expect([...j.w.tafs.held.values()].filter((t) => t.kiffAgent === "cleaning-x")).toMatchObject([{ name: "Cleaning" }]);
      expect(j.w.agents.calls.filter((c) => c.startsWith("createSchedule "))).toEqual([expect.stringContaining("0 9 * * 1-5")]);
    });

    // tafs cloud's own Start is a new taf's only way to start while it waits (docs/tafs.md); a Coach that shows no Start of
    // its own, as one whose cards leave confirm out, leaves it to tafs cloud, for a taf made from its approval too.
    it("makes a taf that waits for its Start, and the chat has tafs cloud's Start for it once Coach's turn ends; one that doesn't wait has none", async () => {
      for (const waits of [true, false]) {
        const j = await setup(WHOLE);
        await card(j);
        j.w.agents.setupDrafts.set("drf_items", { tenant: "t_acme", agent: "cleaning-x", ...(waits ? { waits: true } : {}) } as never);
        j.w.tafs.held.delete("t_acme#taf-rrrr0000000000000000");
        expect((await j.yes())[0]).toBe(200);
        const made = [...j.w.tafs.held.values()].find((t) => t.kiffAgent === "cleaning-x")!;
        expect(made.waits === true, String(waits)).toBe(waits);
        j.w.stored.status = "COMPLETED";
        const starts = ((await j.read()).body.components as Array<{ component: { id?: string; type?: string }; answer?: unknown }>)
          .filter((c) => c.component.id === `start.${made.id}`);
        if (waits) expect(starts).toMatchObject([{ component: { type: "confirm" } }]);
        else expect(starts).toEqual([]);
        expect(starts[0]?.answer).toBeUndefined();
      }
    });

    it("goes back over a draft that a card with no taf on it asked for", async () => {
      const j = await setup();
      expect((await card(j)).component).toMatchObject({ signs: { card: true } });
      again(j);
      expect((await card(j)).answer).toMatchObject({ answer: "asked again" });
      expect(heard(j)).toMatch(EARLIER);
    });

    it("may be shown again as it was, and its yes answers the one that waits", async () => {
      const j = await setup(WHOLE);
      const first = await card(j);
      again(j, { title: "Once more", tools: [] });
      const second = await card(j);
      expect(second.component).toMatchObject({ id: "a2", signs: { card: true } });
      expect(second.answer).toBeUndefined();
      expect(await place(j)).toMatchObject({ component: "a2", seq: second.seq });
      expect(second.seq).toBeGreaterThan(first.seq);
      j.w.agents.setupDrafts.set("drf_items", { tenant: "t_acme", agent: "cleaning-x" });
      j.w.tafs.held.delete("t_acme#taf-rrrr0000000000000000");
      expect(await j.yes()).toEqual([200, { done: true, made: true }]);
      expect(heard(j)).toMatchObject({ taf_id: expect.stringMatching(/^taf-/) });
    });

    it("stands with a new draft of its own beside an earlier card", async () => {
      const j = await setup(WHOLE);
      await card(j);
      j.s.drafts.drf_two = { ...j.s.drafts.drf_items! };
      again(j, { draft: "drf_two", cron: "0 7 * * *" });
      expect((await card(j)).component).toMatchObject({ id: "a2", signs: { card: true } });
      expect(heard(j)).toBeUndefined();
    });

    it("has a yes for one alone where two that differ are drawn in one read", async () => {
      const j = await setup(WHOLE);
      j.w.agents.ask(j.w.stored, { type: "approval", id: "a2", ...CARD, ...WHOLE, cron: "0 7 * * *" });
      const cards = (await j.read()).body.components as Array<{ component: { id: string; signs?: unknown } }>;
      expect(cards.filter((c) => c.component.signs)).toHaveLength(1);
      const kept = await place(j) as { component: string };
      expect(cards.find((c) => c.component.signs)!.component.id).toBe(kept.component);
    });

    it("isn't drawn as approved by a yes that was the earlier card's", async () => {
      const j = await setup(WHOLE);
      await card(j);
      again(j, { cron: "0 7 * * *" });
      issue(j);
      expect((await card(j)).answer).toMatchObject({ answer: "asked again" });
      expect(heard(j)).toMatch(EARLIER);
    });

    it("says that a colleague approved it where they did, and never that its reader said yes", async () => {
      const j = await setup(WHOLE);
      await j.read();
      issue(j);
      expect((await card(j)).answer).toMatchObject({ answer: "approved", words: "Approved" });
      j.s.drafts.drf_items = { ...j.s.drafts.drf_items!, confirmed_by: "u_max" };
      expect((await card(j)).answer).toMatchObject({ answer: "approved", words: "Approved by a colleague" });
      j.s.drafts.drf_items = { ...j.s.drafts.drf_items!, confirmed_by: "u_ana" };
      expect((await card(j)).answer).toMatchObject({ words: "Approved" });
    });

    it("says each fault whole, as many as one answer holds, and how many are left", async () => {
      const faulty = async (names: number) => {
        const tools = Array.from({ length: names }, (_, n) => `tool_${n}_${"x".repeat(100)}`);
        const j = await setup({ ...WHOLE, tools, taf: { ...TAF, instructions: "Clean. ".repeat(3000), disclose: [{ tool: "send_mail", fields: ["body"] }], check: { tool: "x" } } });
        await card(j);
        return String(j.w.told()?.answer);
      };
      const few = await faulty(2), many = await faulty(17);
      expect(few).toMatch(/keep the job's instructions to .*leave checks out\. disclose names send_mail, which .* as the result's tools do$/);
      expect(few).not.toMatch(/more to fix/);
      expect([...many].length).toBeLessThanOrEqual(2000);
      expect(many).toMatch(/keep the job's instructions to .*leave checks out\. 1 more to fix after these$/);
    });
  });

  it("is told again where Coach couldn't be reached, and then answers it", async () => {
    const j = await setup();
    await j.read();
    j.w.agents.fail.set("answerCard", new AgentsError(502, "down"));
    expect((await j.yes())[0]).toBe(503);
    j.w.agents.fail.delete("answerCard");
    expect(await j.yes()).toEqual(TAKEN);
    expect(j.w.told()?.answer).toBe("approved");
  });
});

describe("a failed read of the archived agents never lets an approval through", () => {
  it("reads again on the grant path and on a taf with no app, and signs once the read answers", async () => {
    const grantPath = services();
    grantPath.agentsDown = 503;
    const g = await (await world(grantPath)).call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    expect(g.body).toMatchObject({ outcome: "read_again" });
    grantPath.agentsDown = undefined;
    expect((await (await world(grantPath)).call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) })).body).toMatchObject({ outcome: "sign" });

    const noApp = services();
    noApp.drafts.drf_door = { status: "draft", version: "v1", agent_id: "mail-echo", label: "Mail echo", cards: [] };
    noApp.agentsDown = 503;
    const ask = async () => (await (await world(noApp, { grant: undefined, draft: "drf_door" })).call("POST", ASK, { draft: "drf_door", shown_draft: "v1" })).body;
    expect(await ask()).toMatchObject({ outcome: "read_again" });
    noApp.agentsDown = undefined;
    expect(await ask()).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
  });
  // The grant path's other-taf check reads the draft's agent: a draft that can't be read is never taken as this taf's.
  it("reads again when the draft's agent can't be read on the grant path, and never signs another taf's Card", async () => {
    const s = services();
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "someone-else", cards: ONE_CARD };
    s.draftDown = 503;
    const w = await world(s, { draft: "drf_1" });
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request), draft: "drf_1", shown_draft: "v3" });
    expect(r.body).toMatchObject({ outcome: "read_again" });
    s.draftDown = undefined;
    const again = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request), draft: "drf_1", shown_draft: "v3" });
    expect(again.body.outcome).toBe("answered");
    expect(String(again.body.answer)).toMatch(/^failed: the Card draft is for another taf/);
  });
});

// A Card's approval Coach showed with its draft alone, for a taf with an app (4 Dec: a browser taf's Card, on Android 168):
// to the apps a card with a draft and no grant is a taf with no app, and that can never be signed for a taf with a Card
// and an app, so the card stayed on "Reading what it asks for…". tafs cloud names the one live grant on the chat's read.
describe("an approval for a taf with a Card names its grant", () => {
  const CHAT = `/v1/tafs/${COACH}/conversation`;
  const a1 = (r: { body: Record<string, unknown> }) =>
    (r.body.components as Array<{ component: { id?: string; grant?: string; draft?: string; signs?: unknown; title?: unknown }; answer?: { state: string } }>).find((c) => c.component.id === "a1");
  const CARD = { grant: undefined, draft: "drf_1", title: "Shop price check's Card" };
  const connected = (over: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => grant({ status: "connected", ...over }, request);

  it("names the one live grant of the draft's agent on read, and Approve signs the Card over it", async () => {
    const s = services();
    s.grants = [connected(), connected({ id: "g_9", status: "revoked" })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await world(s, CARD);
    const logged: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { logged.push(a.join(" ")); });
    let read;
    try {
      read = a1(await w.call("GET", CHAT, undefined));
    } finally {
      spy.mockRestore();
    }
    expect(read?.component.grant).toBe("g_1");
    expect(read?.component.draft).toBe("drf_1");
    expect(read?.component.signs).not.toEqual({ card: false, takes: "none" });
    expect(logged).toContain(JSON.stringify({ event: "card_grant_named", cards: 1 }));
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request), draft: "drf_1", shown_draft: "v3" });
    expect(r.body).toMatchObject({ outcome: "sign" });
    expect(w.told()).toBeUndefined();
  });

  // 22 Dec: a receipts taf with Drive and Sheets, both connected, and a last card with nothing to sign.
  const DRIVE = { id: "g_1", vendor: "Google Drive" }, SHEETS = { id: "g_2", vendor: "Google Sheets" };
  const reads = (name: string) => ({ kind: "connector", tools: [{ tool: name, name, read_only: true }] });
  const drive = (over: Record<string, unknown> = {}) => connected({ ...DRIVE, ...over }, reads("find_file"));
  const sheets = (over: Record<string, unknown> = {}) => connected({ ...SHEETS, ...over }, reads("read_rows"));
  const over = (...actions: string[]) => ({ status: "draft", version: "v3", agent_id: "refunds-x",
    cards: [{ id: "c1", subject: "refunds-x", grants: actions.map((action) => ({ action, tool_class: "read" })), on_exceed: "refuse", aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }], lines: actions }] });
  const twoApps = async (grants: unknown[], draft = over("find_file", "read_rows"), card: Record<string, unknown> = CARD) => {
    const s = services();
    s.grants = grants as never;
    s.drafts.drf_1 = draft;
    s.connections = ["find_file", "read_rows", "read_mail", "refund"].map((name) => ({ name, class: "read" }));
    const w = await world(s, card);
    const tap = (id: string) => w.call("POST", ASK, { grant: id, shown_digest: sha256(grant().request), draft: "drf_1", shown_draft: "v3" });
    return { s, w, tap, read: async () => a1(await w.call("GET", CHAT, undefined)) };
  };

  it("two apps, both connected: one approval that names both, the same one at the read and at the tap, over the draft at its version", async () => {
    for (const grants of [[drive(), sheets()], [sheets(), drive()]]) {
      const { w, read, tap } = await twoApps(grants);
      expect((await read())?.component).toMatchObject({ grant: "g_1", signs: { card: true, words: "Google Drive · Google Sheets" } });
      expect((await tap("g_1")).body).toMatchObject({ outcome: "sign", ask: { step: "cards", message: "tafs.cards.v1|t_acme|drf_1|v3" } });
      expect(w.told()).toBeUndefined();
    }
    // Named by Coach with either one, it says both all the same.
    const named = await twoApps([drive(), sheets()], undefined, { grant: "g_2", draft: "drf_1" });
    expect((await named.read())?.component).toMatchObject({ grant: "g_2", signs: { card: true, words: "Google Drive · Google Sheets" } });
  });

  // 25 Dec: "Stripe is connected (read only)" stood over a taf that refunds, from what its connection was at an earlier yes.
  describe("what its card says of the connection", () => {
    const REAL = "This is real money.", TEST = "This is test money: nobody is charged or paid.", UNKNOWN = "It isn't known whether this is real money: take it as real.";
    const LIST = { tool: "charges.list", name: "read_rows", read_only: true }, REFUND = { tool: "refund", name: "refund", amount_argument: "amount" };
    const stripe = (tools: unknown[], more: Record<string, unknown> = {}) => connected({ id: "g_1", vendor: "Stripe", ...more }, { kind: "connector", tools });
    const said = async (grants: unknown[], draft = over("read_rows", "refund"), card: Record<string, unknown> = { grant: "g_1", draft: "drf_1" }) =>
      ((await (await twoApps(grants, draft, card)).read())!.component as { connection?: { done?: boolean; words?: string }; signs?: { words?: string } });

    it("says \"read only\" of what the connection is now, never of what an earlier yes left on it", async () => {
      expect((await said([stripe([LIST])], over("read_rows"))).connection).toEqual({ done: true, words: "Stripe is connected (read only)" });
      const s = services();
      s.grants = [stripe([LIST])] as never;
      s.drafts.drf_1 = over("read_rows");
      s.connections = [{ name: "read_rows", class: "read" }, { name: "refund", class: "write" }] as never;
      const w = await world(s, { grant: "g_1", draft: "drf_1" });
      const read = async () => (a1(await w.call("GET", CHAT, undefined))!.component as { connection?: unknown }).connection;
      expect(await read()).toEqual({ done: true, words: "Stripe is connected (read only)" });
      // The same connection, given the refund since.
      s.grants = [stripe([LIST, REFUND], { mode: "test" })] as never;
      s.drafts.drf_1 = over("read_rows", "refund");
      expect(await read()).toEqual({ done: true, words: `Stripe is connected \u00b7 ${TEST}` });
      // Not connected now: nothing says that it is.
      s.grants = [stripe([LIST, REFUND], { status: "needs_reconnect" })] as never;
      expect(await read()).toBeUndefined();
    });

    it("says beside the account whether the money is real, and takes it as real when nobody knows", async () => {
      const words = async (more: Record<string, unknown>, tools: unknown[] = [LIST, REFUND]) => (await said([stripe(tools, more)])).connection!.words;
      expect(await words({ mode: "live" })).toBe(`Stripe is connected \u00b7 ${REAL}`);
      expect(await words({ mode: "test" })).toBe(`Stripe is connected \u00b7 ${TEST}`);
      for (const more of [{ mode: "unknown" }, {}, { mode: "sandbox" }]) expect(await words(more), JSON.stringify(more)).toBe(`Stripe is connected \u00b7 ${UNKNOWN}`);
      // Money its app has to look the amount up for is money too; a tool that changes something else moves none.
      expect(await words({ mode: "live" }, [{ tool: "refund", name: "refund", amount_lookup: { tool: "charges.get" } }])).toBe(`Stripe is connected \u00b7 ${REAL}`);
      expect(await words({ mode: "live" }, [{ tool: "notes.add", name: "refund" }])).toBe("Stripe is connected");
      expect(await words({ mode: "live" }, [LIST])).toBe("Stripe is connected (read only)");
      // A look by an amount is still a look.
      expect(await words({ mode: "live" }, [{ ...LIST, amount_argument: "amount" }])).toBe("Stripe is connected (read only)");
    });

    it("names each app its Card covers where one's money is real and another's isn't, the real first", async () => {
      const shop = (more: Record<string, unknown>) => connected({ id: "g_2", vendor: "Shopify", ...more }, { kind: "connector", tools: [{ tool: "refundCreate", name: "shop_refund", amount_argument: "total" }] });
      const draft = over("refund", "shop_refund");
      expect((await said([stripe([REFUND], { mode: "test" }), shop({ mode: "live" })], draft)).connection!.words).toBe(`Stripe is connected \u00b7 Shopify: ${REAL} Stripe: ${TEST}`);
      expect((await said([stripe([REFUND], { mode: "test" }), shop({ mode: "test" })], draft)).connection!.words).toBe(`Stripe is connected \u00b7 ${TEST}`);
      // One whose tools are on none of its Cards isn't said.
      expect((await said([stripe([REFUND], { mode: "test" }), shop({ mode: "live" })], over("refund"))).connection!.words).toBe(`Stripe is connected \u00b7 ${TEST}`);
    });

    it("says the money of the other apps its Card covers when its own connection still waits", async () => {
      // Tools added to a connection that works: one yes takes them with the Card.
      const s = services();
      s.grants = [grant({ id: "g_1", vendor: "Google Drive", connected: [{ tool: "list_files" }] }, { kind: "connector", tools: [{ tool: "find_file", name: "find_file", read_only: true }] }),
        connected({ id: "g_2", vendor: "Stripe", mode: "live" }, { kind: "connector", tools: [REFUND] })] as never;
      s.drafts.drf_1 = over("find_file", "refund");
      s.connections = [{ name: "find_file", class: "read" }, { name: "refund", class: "write" }] as never;
      const w = await world(s, { grant: "g_1", draft: "drf_1" });
      const card = a1(await w.call("GET", CHAT, undefined, {}, "can=tools_and_cards"))!.component as { connection?: unknown; signs?: { card?: boolean; words?: string } };
      expect(card.connection).toBeUndefined();
      expect(card.signs).toMatchObject({ card: true, words: `Stripe: ${REAL} Google Drive \u00b7 Stripe` });
    });
  });

  it("says where the day its Card limits starts, above the apps, when this chat's hours are said in another place", async () => {
    const limited = over("find_file", "read_rows");
    (limited.cards[0]!.aggregates as unknown[]).unshift({ quantity: "count", limit: 20, window: "calendar_day" });
    limited.cards[0]!.lines = [...limited.cards[0]!.lines, "20 calls a day, then calls are refused"];
    const words = async (draft: ReturnType<typeof over>, zones: Record<string, string>) => {
      const { w, read } = await twoApps([drive(), sheets()], draft);
      const session = w.stored.session;
      for (const [k, zone] of Object.entries(zones)) await w.coach.put(`t_acme#${k.replace("CHAT", `chat-zone#${session}`)}`, { zone, at: "" }, new Date(NOW.getTime() + 3600_000));
      return ((await read())?.component.signs as { words?: string }).words;
    };
    const day = "A day on its Card starts at midnight (UTC).";
    expect(await words(limited, { CHAT: "Europe/Paris" })).toBe(`${day} Google Drive \u00b7 Google Sheets`);
    // The chat's own place, before the one this person writes from now.
    expect(await words(limited, { CHAT: "UTC", "person-zone#u_ana": "Asia/Tokyo" })).toBe("Google Drive \u00b7 Google Sheets");
    expect(await words(limited, {})).toBe("Google Drive \u00b7 Google Sheets");
    // KIFF's own ceiling is no day of the owner's.
    expect(await words(over("find_file", "read_rows"), { CHAT: "Europe/Paris" })).toBe("Google Drive \u00b7 Google Sheets");
  });

  it("three apps: all three are named; one app: none, as before", async () => {
    const mail = connected({ id: "g_3", vendor: "Gmail" }, reads("read_mail"));
    const three = await twoApps([drive(), sheets(), mail], over("find_file", "read_rows", "read_mail"));
    expect((await three.read())?.component).toMatchObject({ signs: { card: true, words: "Gmail · Google Drive · Google Sheets" } });
    const one = await twoApps([drive()], over("find_file"));
    expect((await one.read())?.component.signs).not.toHaveProperty("words");
  });

  it("another taf's app on the account is never named, and a Card over its tool is never signed", async () => {
    const theirs = connected({ id: "g_0", vendor: "Stripe" }, { ...reads("refund"), agent: "other-x" });
    const { read } = await twoApps([theirs, drive(), sheets()]);
    expect((await read())?.component).toMatchObject({ grant: "g_1", signs: { words: "Google Drive · Google Sheets" } });
    // Not even one whose tool has the same name as the taf's own.
    const same = connected({ id: "g_0", vendor: "Dropbox" }, { ...reads("find_file"), agent: "other-x" });
    expect((await (await twoApps([same, drive(), sheets()])).read())?.component).toMatchObject({ grant: "g_1", signs: { words: "Google Drive · Google Sheets" } });
    const wide = await twoApps([theirs, drive(), sheets()], over("find_file", "read_rows", "refund"));
    expect((await wide.read())?.answer?.state).toBe("answered");
    expect(String(wide.w.told()?.answer)).toContain('"refund", which no connection of this taf gives it');
  });

  it("one connected and one still waiting: names the one that waits", async () => {
    const { read } = await twoApps([drive(), sheets({ status: "pending" })]);
    expect((await read())?.component.grant).toBe("g_2");
  });

  it("one connected and one signed in with its tools not asked yet: never names that one, and a Card over its tools goes back to Coach", async () => {
    const { read } = await twoApps([sheets({ status: "listed", id: "g_0" }), drive()], over("find_file"));
    expect((await read())?.component).toMatchObject({ grant: "g_1", signs: { card: true } });
    const both = await twoApps([sheets({ status: "listed", id: "g_0" }), drive()]);
    // The Card waits for the other app: this one has nothing left to connect, so Coach hears it as the chat is read.
    expect((await both.read())?.answer?.state).toBe("answered");
    expect(String(both.w.told()?.answer)).toContain("show Google Sheets's approval with this same draft");
    // None connected yet, two on their way: neither is named, and Coach is told.
    const none = await twoApps([sheets({ status: "listed" }), drive({ status: "listed" })]);
    expect((await none.read())?.answer?.state).toBe("answered");
  });

  it("two that wait: names neither, and tells Coach what to show, never leaving a card with no way on", async () => {
    const { w, read } = await twoApps([drive({ status: "pending" }), sheets({ status: "pending" })]);
    const card = await read();
    expect(card?.component.grant).toBeUndefined();
    expect(card?.answer?.state).toBe("answered");
    expect(String(w.told()?.answer)).toContain("show its approval with that connection (grant), each that still waits by itself, and any one of them when all are connected");
  });

  it("the yes covers what the card showed: an app added or disconnected before the tap signs nothing", async () => {
    // Added, and named first now: read again.
    const first = await twoApps([drive(), sheets()]);
    expect((await first.read())?.component.grant).toBe("g_1");
    first.s.grants = [connected({ id: "g_0", vendor: "Gmail" }, reads("read_mail")), drive(), sheets()] as never;
    expect((await first.tap("g_1")).body).toEqual({ outcome: "read_again", note: WORDS.outOfDate });
    // Added after the others: the Card doesn't cover it, so Coach drafts again.
    const last = await twoApps([drive(), sheets()]);
    await last.read();
    last.s.grants = [drive(), sheets(), connected({ id: "g_9", vendor: "Gmail" }, reads("read_mail"))] as never;
    expect((await last.tap("g_1")).body).toMatchObject({ outcome: "answered", answer: expect.stringContaining('no Card covers "read_mail"') });
    // One of the two disconnected: the Card covers a tool nothing gives any more.
    const gone = await twoApps([drive(), sheets()]);
    await gone.read();
    gone.s.grants = [drive(), sheets({ status: "disconnected" })] as never;
    expect((await gone.tap("g_1")).body).toMatchObject({ outcome: "answered", answer: expect.stringContaining('"read_rows", which no connection of this taf gives it') });
  });

  it("names nothing with a grant of another agent only, or a draft with no Card", async () => {
    const cases: Array<[string, unknown[], unknown[]]> = [
      ["another agent's grant", [connected({}, { agent: "other-x" })], ONE_CARD],
      ["a draft with no Card", [connected()], []],
    ];
    for (const [why, grants, cards] of cases) {
      const s = services();
      s.grants = grants;
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards };
      const w = await world(s, CARD);
      const read = a1(await w.call("GET", CHAT, undefined));
      expect(read?.component.grant, why).toBeUndefined();
      expect(read?.component.signs, why).toEqual({ card: false, takes: "none" });
    }
  });

  it("never replaces a grant the card named", async () => {
    const s = services();
    s.grants = [connected(), connected({ id: "g_2", status: "pending" }, { agent: "other-x" })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await world(s, { grant: "g_2", draft: "drf_1" });
    expect(a1(await w.call("GET", CHAT, undefined))?.component.grant).toBe("g_2");
  });

  it("holds Approve to the naming: another grant, a grant revoked since the read, or another draft signs nothing", async () => {
    const s = services();
    s.grants = [connected(), connected({ id: "g_2" }, { agent: "other-x" })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    s.drafts.drf_2 = { status: "draft", version: "v1", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await world(s, CARD);
    const other = await w.call("POST", ASK, { grant: "g_2", shown_digest: sha256(grant({}, { agent: "other-x" }).request), draft: "drf_1", shown_draft: "v3" });
    expect(other.body).toEqual({ outcome: "read_again", note: WORDS.outOfDate });
    expect(await codeSaid(() => w.call("POST", ASK, { grant: "g_2", shown_digest: sha256(grant({}, { agent: "other-x" }).request), draft: "drf_1", shown_draft: "v3" }))).toBe("other_connection");
    let otherDraft = other;
    expect(await codeSaid(async () => { otherDraft = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request), draft: "drf_2", shown_draft: "v1" }); })).toBe("other_draft");
    expect(otherDraft.body).toMatchObject({ outcome: "answered", answer: expect.stringMatching(/^failed: this approval names a draft that isn't its card's own/) });
    s.grants = [connected({ status: "revoked" }), connected({ id: "g_2" }, { agent: "other-x" })];
    const revoked = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request), draft: "drf_1", shown_draft: "v3" });
    expect(["read_again", "answered"]).toContain(revoked.body.outcome);
    expect(revoked.body.ask).toBeUndefined();
    // Another of the taf's connections waits by the tap: that one is named now, so nothing is signed over the first.
    s.grants = [connected(), connected({ id: "g_3", status: "pending" })];
    const two = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request), draft: "drf_1", shown_draft: "v3" });
    expect(two.body).toEqual({ outcome: "read_again", note: WORDS.outOfDate });
    expect(s.checks).toEqual([]);
  });

  it("holds Approve to a draft with a Card: the agent's one live grant sent for a draft with none signs nothing", async () => {
    const s = services();
    s.grants = [connected()];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [] };
    const w = await world(s, CARD);
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request), draft: "drf_1", shown_draft: "v3" });
    expect(r.body).toEqual({ outcome: "read_again", note: WORDS.outOfDate });
    expect(r.body.ask).toBeUndefined();
    expect(s.checks).toEqual([]);
  });

  it("counts only planque's live statuses: a status it adds later names nothing", async () => {
    const s = services();
    s.grants = [connected({ status: "archiving" })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await world(s, CARD);
    expect(a1(await w.call("GET", CHAT, undefined))?.component.grant).toBeUndefined();
    for (const status of ["pending", "approved", "signed_in", "connected", "connecting", "listed", "needs_reconnect"]) {
      expect(cardGrantOf("refunds-x", [connected({ status }) as never]), status).toBe("g_1");
    }
    for (const status of ["failed", "disconnected", "ending", "revoked"]) {
      expect(cardGrantOf("refunds-x", [connected({ status }) as never]), status).toBeUndefined();
    }
  });
});

// One job, one yes: a new taf's draft names the apps it needs (KIFF's `connections`), each signed in already. The person
// reads KIFF's lines for its rules and for every connection, and one signature over the draft approves them all.
describe("one yes for a whole job: its rules and every app it connects", () => {
  const CHAT = `/v1/tafs/${COACH}/conversation`;
  const SIGNED = { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" };
  type Shown = { component: { id?: string; grant?: string; title?: unknown; connection?: unknown; signs?: { card: boolean; takes?: string; words?: string } }; answer?: { state: string; words?: string } };
  type G = ReturnType<typeof grant> & Record<string, unknown>;
  /** An app signed in for the taf, its connection still waiting for the yes. */
  const app = (id: string, vendor: string, tool: string, over: Record<string, unknown> = {}, request: Record<string, unknown> = {}): G =>
    asPlanque(grant({ id, vendor, signed_in: true, ...over }, { kind: "connector", server: `${id}.example`, tools: [{ tool, name: tool, read_only: true }], ...request }));
  /** A grant as planque's production sends it: its digest over its words too, and the connection a draft names, over its request alone. */
  const asPlanque = (g: G): G => {
    const lang = "en", text = `Bo will use ${g.vendor}`;
    return { ...g, lang, text, digest_v: 2, digest: sha256({ lang, request: g.request, text }), ...(g.status === "pending" && g.signed_in ? { job_connection: named(g) } : {}) };
  };
  const gmail = (over: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => app("grt_gmail", "Gmail", "read_mail", over, request);
  const sheets = (over: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => app("grt_sheets", "Google Sheets", "read_rows", over, request);
  const drive = (over: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => app("grt_drive", "Google Drive", "find_file", over, request);
  /** A grant as the draft names it, and KIFF's line for it. */
  const named = (g: G) => ({ grant: g.id, digest: sha256(g.request), app: g.vendor, account: "Demo Shop", profile: "", tools: (g.request.tools as Array<{ tool: string }>).map((t) => t.tool) });
  const lineOf = (g: G) => ({ group: "goes_ahead", category: "connection", words: `Connects ${g.vendor}` });
  const cardsOver = (...actions: string[]) => [{ id: "c1", subject: "refunds-x", grants: actions.map((action) => ({ action, tool_class: "read" })), on_exceed: "refuse", aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }], lines: actions }];
  const draftOver = (grants: G[], actions: string[], over: Record<string, unknown> = {}) => ({ status: "draft", version: "v3", agent_id: "refunds-x", cards: cardsOver(...actions),
    connections: grants.map(named) as unknown, category_lines: [{ category: "reads", words: "Reads your mail" }, ...grants.map(lineOf)] as unknown, terms: { c1: [] } as unknown, ...over });

  /** Coach's one card for a job over `grants`; `card` is what Coach put on it. */
  async function job(grants: G[] = [gmail(), sheets()], opts: { draft?: ReturnType<typeof draftOver>; card?: Record<string, unknown>; also?: G[]; set?: Partial<Services> } = {}) {
    const s = services();
    s.grants = [...grants, ...(opts.also ?? [])];
    s.drafts.drf_1 = (opts.draft ?? draftOver(grants, grants.flatMap((g) => named(g).tools))) as never;
    s.connections = ["read_mail", "read_rows", "find_file"].map((name) => ({ name, class: "read" }));
    Object.assign(s, opts.set);
    const w = await world(s, { grant: undefined, draft: "drf_1", title: "Coach's words", ...opts.card });
    /** Every answer to the card in the chat: one card is answered once. */
    const heard = () => (w.agents.events.get(w.stored.session) ?? []).filter((e) => e.kind === "answered" && (e.body as { id?: string }).id === "a1").length;
    return { s, w, heard,
      read: async () => (((await w.call("GET", CHAT, undefined)).body.components) as Shown[]).find((c) => c.component.id === "a1")!,
      tap: (body: Record<string, unknown> = {}) => w.call("POST", ASK, { grant: grants[0]!.id, shown_digest: grants[0]!.digest, draft: "drf_1", shown_draft: "v3", can: ["tools_and_cards", "signs"], ...body }),
      report: (id: unknown) => w.call("POST", `${ASK}/${String(id)}`, { result: "confirmed" }, SIGNED),
      issue: (id = "drf_1") => { s.drafts[id] = { ...s.drafts[id]!, status: "confirmed" }; },
      /** The connections' tools kept on the taf, which it runs with. */
      kept: () => w.tafs.held.get("t_acme#taf-rrrr0000000000000000")?.tools ?? [],
      /** What Coach reads beside the next message of an approval it heard late. */
      notes: () => [...w.coach.held].filter(([, v]) => JSON.stringify(v.value ?? "").includes("[approval a1]")).length };
  }
  const askID = (r: { body: Record<string, unknown> }) => (r.body.ask as { id: string }).id;
  const MESSAGE = "tafs.cards.v1|t_acme|drf_1|v3";

  it("a job's card names the version of the draft it draws", async () => {
    expect((await (await job()).read()).component).toMatchObject({ draft: "drf_1", draft_version: "v3", signs: { card: true } });
  });

  it("a card is kept with whether its draft names apps, for its yes to connect them, whoever carries it and wherever its taf stands", async () => {
    const place = async (card: Record<string, unknown>) => {
      const j = await job([gmail()], { card: { tools: ["read_mail"], ...card } });
      j.w.tafs.held.delete("t_acme#taf-rrrr0000000000000000");
      expect((await j.read()).component).toMatchObject({ draft_version: "v3", signs: { card: true } });
      return j.w.coach.get("t_acme#approved-card#drf_1#v3");
    };
    const whole = { cron: "0 9 * * 1-5", taf: { name: "Refunds", kickoff: "Read the new mail and list the refunds asked for.", timed: true } };
    expect(await place(whole)).toMatchObject({ component: "a1", connects: true });
    expect(await place({})).toMatchObject({ component: "a1", connects: true });
  });

  // 1 Jan: a card holding its new taf passed as it was shown, since what its apps send outside was noted only by the tap, and its
  // yes then sent the taf back for a tool that mails customers and wasn't in disclose: its Cards issued, and nothing made. Such a
  // card is checked as it's shown, on what its yes will be checked on, so it goes back to Coach before any fingerprint.
  it("a card holding its taf goes back to Coach before any fingerprint where its app sends outside and disclose doesn't name that tool", async () => {
    const sending = { tools: [{ tool: "read_mail", name: "read_mail", read_only: true }, { tool: "send_mail", name: "send_mail" }],
      profile: { v: "kiff.profile.v1", operations: [{ tool: "send_mail", kind: "write", effect: "sends", resource: { noun: "email", outside: true } }] } };
    const whole = (over: Record<string, unknown> = {}) => ({ tools: ["read_mail", "send_mail"], cron: "0 9 * * 1-5",
      taf: { name: "Offers", kickoff: "Write to each customer who cancels with the offer.", timed: true, ...over } });
    const shown = async (card: Record<string, unknown>) => {
      const j = await job([gmail({}, sending)], { card });
      j.w.tafs.held.delete("t_acme#taf-rrrr0000000000000000");
      return { j, c: await j.read() };
    };
    const bare = await shown(whole());
    expect(bare.c.component.signs?.card).not.toBe(true);
    expect(bare.c.answer).toMatchObject({ state: "answered", answer: "asked again" });
    expect(String(bare.j.w.told()?.answer)).toMatch(/^failed: .*disclose doesn't name send_mail/);
    // Told once, whatever reads the chat again.
    await bare.j.read();
    expect(bare.j.heard()).toBe(1);
    // Named in disclose, the same card is drawn with its fingerprint, and Coach hears nothing.
    const named = await shown(whole({ disclose: [{ tool: "send_mail", fields: ["body"] }] }));
    expect(named.c.component.signs).toMatchObject({ card: true, takes: "fingerprint" });
    expect(named.j.w.told()).toBeUndefined();
  });

  it("a card's place says it again where a first read hadn't seen the apps of its draft", async () => {
    const j = await job([gmail()], { card: { tools: ["read_mail"] } }), key = "t_acme#approved-card#drf_1#v3";
    await j.read();
    const { connects: _connects, ...before } = await j.w.coach.get(key) as Record<string, unknown>;
    await j.w.coach.put(key, before, new Date(NOW.getTime() + 86_400_000));
    await j.read();
    expect(await j.w.coach.get(key)).toEqual({ ...before, connects: true });
  });

  it("a job's one yes isn't asked while a figure of its Card isn't among the lines drawn", async () => {
    const terms = { c1: ["€135 in total a day, Paris time, then it asks you", "€410 in total a day, Paris time, then calls are refused"] };
    const grants = [gmail(), sheets()], line = (words: string) => ({ group: "goes_ahead", category: "limit", words });
    const over = (...drawn: string[]) => draftOver(grants, ["read_mail", "read_rows"], { terms, category_lines: [...grants.map(lineOf), ...drawn.map(line)] });
    for (const drawn of [[], [terms.c1[0]!], [terms.c1[1]!]]) {
      const { tap } = await job(grants, { draft: over(...drawn) });
      expect((await tap()).body, JSON.stringify(drawn)).toMatchObject({ outcome: "answered", note: WORDS.cardUnworded });
    }
    expect((await (await job(grants, { draft: over(...terms.c1) })).tap()).body).toMatchObject({ outcome: "sign" });
  });

  it("two apps: one card, one signature over the draft at its version, and approved once planque connected both", async () => {
    const { s, w, read, tap, report, issue, kept } = await job();
    // KIFF's word of the yes came first, and couldn't connect them.
    await w.coach.put("t_acme#apps-wait#drf_1", { at: NOW.toISOString() }, new Date(NOW.getTime() + 86_400_000));
    const shown = await read();
    // The card carries the draft's own first grant, behind the fingerprint, and none of Coach's words.
    expect(shown.component).toMatchObject({ grant: "grt_gmail", signs: { card: true, takes: "fingerprint", words: "Gmail · Google Sheets" } });
    expect(shown.component).not.toHaveProperty("title");
    expect(shown.answer).toBeUndefined();
    const r = await tap();
    expect(r.body).toMatchObject({ outcome: "sign", ask: { step: "cards", message: MESSAGE, key: "critical", kiff: { draft: "drf_1", version: "v3" } } });
    // One thing to sign: no app's own approve goes with it, and nothing is connected before KIFF has the yes.
    expect(r.body.ask).not.toHaveProperty("planque");
    expect(s.connects).toBeUndefined();
    issue();
    expect((await report(askID(r))).body.answer).toBe("approved");
    expect(w.told()?.answer).toBe("approved");
    expect(kept()).toEqual(["read_mail", "read_rows"]);
    // Asked once, for the draft, with the person's session and not their proof, which planque takes once.
    expect(s.connects).toEqual([{ path: "/v1/accounts/t_acme/drafts/drf_1/connect", session: "Bearer ana", proof: undefined }]);
    expect((s.grants as G[]).map((g) => g.status)).toEqual(["connected", "connected"]);
    // Both are in, so nothing of that draft waits for an app any more.
    expect(await w.coach.get("t_acme#apps-wait#drf_1")).toBeUndefined();
  });

  it("says first whether the money it moves is real, of the apps it connects and of one connected already", async () => {
    const pays = { tools: [{ tool: "refund", name: "refund", amount_argument: "amount" }] };
    const REAL = "This is real money.", TEST = "This is test money: nobody is charged or paid.", UNKNOWN = "It isn't known whether this is real money: take it as real.";
    const stripe = (over: Record<string, unknown>) => app("grt_stripe", "Stripe", "refund", over, pays);
    const words = async (grants: G[], opts: Parameters<typeof job>[1] = {}) => (await (await job(grants, opts)).read()).component.signs?.words;
    expect(await words([gmail(), stripe({ mode: "test" })])).toBe(`${TEST} Gmail \u00b7 Stripe`);
    expect(await words([gmail(), stripe({ mode: "live" })])).toBe(`${REAL} Gmail \u00b7 Stripe`);
    expect(await words([gmail(), stripe({})])).toBe(`${UNKNOWN} Gmail \u00b7 Stripe`);
    // Connected already, so it isn't in the draft's connections; its Card is signed with the rest all the same.
    expect(await words([gmail()], { also: [stripe({ mode: "live", status: "connected" })], draft: draftOver([gmail()], ["read_mail", "refund"]) })).toBe(`${REAL} Gmail \u00b7 Stripe`);
    // None of them moves money: nothing is said of it.
    expect(await words([gmail({ mode: "live" }), sheets()])).toBe("Gmail \u00b7 Google Sheets");
  });

  it("a card that holds its taf whole connects nothing here: the yes is KIFF's to tell, and Coach hears nothing of an app's report", async () => {
    const { s, w, read, tap, report, issue } = await job(undefined, { card: { unscheduled: true, taf: { name: "Refunds", kickoff: "Handle each refund." }, tools: ["read_mail", "read_rows"] } });
    // Its draft's agent has no taf yet: this card is what makes it.
    w.tafs.held.delete("t_acme#taf-rrrr0000000000000000");
    expect((await read()).component).toMatchObject({ grant: "grt_gmail", signs: { card: true } });
    const r = await tap();
    expect(r.body).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    issue();
    expect((await report(askID(r))).body).toMatchObject({ outcome: "answered", answer: "approved" });
    expect((await tap()).body).toMatchObject({ outcome: "answered", answer: expect.stringMatching(/^already approved: /) });
    expect((await read()).answer).toMatchObject({ answer: "approved" });
    expect(s.connects).toBeUndefined();
    expect(w.told()).toBeUndefined();
  });

  it("three apps: one signature, and a Card that leaves out any one app's tool is never signed", async () => {
    const three = [gmail(), sheets(), drive()];
    const { s, w, read, tap, report, issue } = await job(three);
    expect((await read()).component.signs).toMatchObject({ card: true, words: "Gmail · Google Drive · Google Sheets" });
    const r = await tap();
    expect(r.body).toMatchObject({ outcome: "sign", ask: { message: MESSAGE } });
    issue();
    expect((await report(askID(r))).body.answer).toBe("approved");
    expect(s.connects).toHaveLength(1);
    expect(w.told()?.answer).toBe("approved");
    // The last app's tool, on no Card.
    const short = await job(three, { draft: draftOver(three, ["read_mail", "read_rows"]) });
    const no = await short.tap();
    expect(no.body).toMatchObject({ outcome: "answered", answer: expect.stringContaining('"find_file"') });
    expect(no.body.ask).toBeUndefined();
  });

  it("an app the taf has connected already isn't in the draft's connections, and its Card is signed with the others", async () => {
    const { s, tap, report, issue } = await job([gmail()], { also: [sheets({ status: "connected" })], draft: draftOver([gmail()], ["read_mail", "read_rows"]) });
    const r = await tap();
    expect(r.body).toMatchObject({ outcome: "sign", ask: { message: MESSAGE } });
    issue();
    expect((await report(askID(r))).body.answer).toBe("approved");
    expect((s.grants as G[]).map((g) => g.status)).toEqual(["connected", "connected"]);
  });

  it("an app its Cards cover that waits and isn't in the draft's connections: nothing signed, and Coach hears which", async () => {
    const { tap, w } = await job([gmail()], { also: [sheets()], draft: draftOver([gmail()], ["read_mail", "read_rows"]) });
    const r = await tap();
    expect(r.body).toMatchObject({ outcome: "answered", note: en.approval_app_not_yet("Google Sheets") });
    expect(String(w.told()?.answer)).toContain("the Card also covers Google Sheets's tools (grant grt_sheets)");
  });

  it("an old card's tap: neither a newer draft's id nor an older version is signed on it", async () => {
    const { s, tap, w } = await job();
    expect((await tap({ shown_draft: "v2" })).body).toEqual({ outcome: "read_again", note: WORDS.outOfDate });
    expect(await codeSaid(() => tap({ shown_draft: "v2" }))).toBe("draft_version");
    // Its version is read before its apps: an old card says it's out of date, and Coach isn't asked for a new draft by it.
    s.grants = [gmail()];
    expect((await tap({ shown_draft: "v2" })).body).toEqual({ outcome: "read_again", note: WORDS.outOfDate });
    expect(w.told()).toBeUndefined();
    s.grants = [gmail(), sheets()];
    s.drafts.drf_2 = draftOver([gmail(), sheets()], ["read_mail", "read_rows"]) as never;
    const r = await tap({ draft: "drf_2" });
    expect(r.body).toMatchObject({ outcome: "answered", answer: expect.stringMatching(/^failed: this approval names a draft that isn't its card's own/) });
    expect(r.body.ask).toBeUndefined();
    expect(await codeSaid(() => tap({ draft: "drf_2" }))).toBe("other_draft");
  });

  it("two devices open: the second's tap once KIFF has the first's yes signs nothing, and Coach is told once", async () => {
    const { s, w, tap, report, issue, heard } = await job();
    const phone = await tap(), tablet = await tap();
    expect(askID(phone)).not.toBe(askID(tablet));
    issue();
    // The phone's report hasn't come when the tablet taps again: the job is approved, its apps are connected here.
    const second = await tap();
    expect(second.body).toMatchObject({ outcome: "answered", answer: expect.stringMatching(/^already approved: /), note: "Approved" });
    expect(second.body.ask).toBeUndefined();
    expect((s.grants as G[]).map((g) => g.status)).toEqual(["connected", "connected"]);
    const before = heard();
    expect(before).toBe(1);
    await report(askID(phone));
    await report(askID(tablet));
    expect(heard()).toBe(before);
    expect(String(w.told()?.answer)).toMatch(/^already approved: /);
  });

  it("a job of one read that Coach looked with first is signed like any other, alone or beside another app", async () => {
    const looked = () => gmail({}, { tools: [{ tool: "read_mail", name: "read_mail", read_only: true, setup_reads: true }] });
    for (const grants of [[looked()], [looked(), sheets()]]) {
      const { s, tap, report, issue, w, read } = await job(grants);
      expect((await read()).answer).toBeUndefined();
      const r = await tap();
      expect(r.body.ask, JSON.stringify(r.body)).toBeDefined();
      issue();
      await report((r.body.ask as { id: string }).id);
      expect(String(w.told()?.answer)).not.toMatch(/^failed/);
      expect((s.grants as G[]).map((g) => g.status)).toEqual(grants.map(() => "connected"));
    }
  });

  it("a connection that isn't, value by value, what planque holds is never signed, and the person hears which app", async () => {
    const stated = (over: Record<string, unknown>): G => ({ ...sheets(), job_connection: { ...named(sheets()), ...over } });
    const cases: Array<[string, G[]]> = [
      ["another digest", [gmail(), sheets({}, { tools: [{ tool: "read_rows", name: "read_rows", read_only: true }, { tool: "write_rows" }] })]],
      ["planque's digest not its request's", [gmail(), { ...sheets(), request: sheets({}, { server: "evil.example" }).request }]],
      ["another app", [gmail(), stated({ app: "Excel" })]],
      ["another account", [gmail(), stated({ account: "Other Shop" })]],
      ["another profile", [gmail(), stated({ profile: "b".repeat(64) })]],
      ["other tools", [gmail(), stated({ tools: ["read_rows", "write_rows"] })]],
      ["gone", [gmail()]],
      ["another taf's", [gmail(), { ...sheets(), request: { ...sheets().request, agent: "other-x" } }]],
      ["signed out", [gmail(), sheets({ signed_in: false })]],
      ["sign-in unknown", [gmail(), sheets({ signed_in: undefined })]],
      ["connected already", [gmail(), sheets({ status: "connected" })]],
      ["revoked", [gmail(), sheets({ status: "revoked" })]],
    ];
    for (const [why, now] of cases) {
      const { s, w, tap } = await job();
      s.grants = now;
      const r = await tap();
      expect(r.body, why).toMatchObject({ outcome: "answered", note: en.approval_app_changed("Google Sheets") });
      expect(r.body.ask, why).toBeUndefined();
      expect(String(w.told()?.answer), why).toMatch(/^failed: the Google Sheets connection in this draft \(grant grt_sheets\) isn't as KIFF read it/);
      expect(s.connects, why).toBeUndefined();
    }
    // Drafted over another taf's connection: draft and planque agree on every value of it, and it's still not this taf's.
    const other = await job([gmail(), sheets({}, { agent: "other-x" })]);
    expect((await other.tap()).body).toMatchObject({ outcome: "answered", note: en.approval_app_changed("Google Sheets") });
    // Seen as the chat is read, Coach hears it before the person taps anything.
    const { s, w, read } = await job();
    s.grants = [gmail()];
    expect((await read()).answer?.state).toBe("answered");
    expect(String(w.told()?.answer)).toContain("grt_sheets");
  });

  it("a connection changed between the signature and planque stays closed: never approved, and never drafted again", async () => {
    const { s, w, tap, report, issue, kept } = await job();
    const r = await tap();
    issue();
    s.grants = [gmail(), sheets({}, { server: "moved.example" })];
    const out = await report(askID(r));
    expect(out.body.answer).toMatch(/^failed: the job's rules are approved and Gmail \(grant grt_gmail\) is connected, but Google Sheets \(grant grt_sheets\) isn't as the owner read it/);
    expect(String(w.told()?.answer)).toContain("then hand the taf over with draft drf_1. Never draft it again");
    expect((s.grants as G[]).map((g) => g.status)).toEqual(["connected", "pending"]);
    // The one that opened is the taf's; the closed one's tools aren't.
    expect(kept()).toEqual(["read_mail"]);
  });

  it("an app another approval connected between the signature and planque is in, and isn't asked for again", async () => {
    const { s, w, tap, report, issue, kept } = await job();
    const r = await tap();
    issue();
    s.grants = [gmail(), sheets({ status: "connected" })];
    expect((await report(askID(r))).body.answer).toBe("approved");
    expect(w.told()?.answer).toBe("approved");
    expect(kept()).toEqual(["read_mail", "read_rows"]);
  });

  it("planque down, then up: the card says what's connecting and is never approved; a later read connects them and tells Coach once", async () => {
    for (const down of [502, -1]) {
      const { s, w, read, tap, report, issue, heard, kept, notes } = await job();
      const r = await tap();
      issue();
      s.connectDown = down;
      const connecting = en.approval_connecting("Gmail and Google Sheets");
      const out = await report(askID(r));
      expect(out.status, String(down)).toBe(409);
      expect(out.body).toMatchObject({ code: "sign_in_not_confirmed", error: connecting });
      expect(w.told()).toBeUndefined();
      // Still down as the chat is read: the card stays, with nothing to sign.
      expect(await read()).toMatchObject({ component: { signs: { card: false, takes: "none", words: connecting } } });
      expect(w.told()).toBeUndefined();
      s.connectDown = undefined;
      // One read at a time asks planque: the next, at once, leaves it to the first.
      const asked = s.connects!.length;
      expect((await read()).component.signs?.words).toBe(connecting);
      expect(s.connects).toHaveLength(asked);
      w.at(new Date(NOW.getTime() + 9000));
      const shown = await read();
      expect(shown.answer).toMatchObject({ state: "answered" });
      expect(shown.component.signs).toBeUndefined();
      expect(w.told()?.answer).toBe("approved");
      expect((s.grants as G[]).map((g) => g.status)).toEqual(["connected", "connected"]);
      expect(kept()).toEqual(["read_mail", "read_rows"]);
      // The phone's report again, late: approved, and Coach isn't told twice.
      expect((await report(askID(r))).body.answer).toBe("approved");
      await read();
      expect(heard()).toBe(1);
      expect(notes()).toBe(0);
    }
  });

  it("an approved job whose report never came is connected by a read of the chat, and told again when Coach couldn't be", async () => {
    const { s, w, read, tap, issue } = await job();
    await tap();
    issue();
    const answers = w.agents.api.answerCard;
    w.agents.api.answerCard = async () => { throw new AgentsError(503, "down"); };
    // Said while it waits: in the Card's words, and as the card's title for an app that draws no words over a Card already signed.
    const connecting = en.approval_connecting("Gmail and Google Sheets");
    expect((await read()).component).toMatchObject({ title: connecting, signs: { card: false, takes: "none", words: connecting } });
    expect(s.connects).toHaveLength(1);
    expect(w.told()).toBeUndefined();
    w.agents.api.answerCard = answers;
    w.at(new Date(NOW.getTime() + 9000));
    const last = await read();
    expect(last.answer?.state).toBe("answered");
    expect(last.component).not.toHaveProperty("title");
    expect(w.told()?.answer).toBe("approved");
  });

  it("the phone's report and a chat's read connecting at the same moment: approved once, Coach told once, whichever is first", async () => {
    for (const first of ["report", "read", "read, all of it"]) {
      const { s, w, read, tap, report, issue, heard, kept, notes } = await job();
      const id = askID(await tap());
      issue();
      let reported: ReturnType<typeof report>;
      if (first === "report") { reported = report(id); await read(); } else { const reading = read(); if (first !== "read") await reading; reported = report(id); await reading; }
      expect((await reported).body.answer, first).toBe("approved");
      expect(heard(), first).toBe(1);
      expect(w.told()?.answer, first).toBe("approved");
      expect((s.grants as G[]).map((g) => g.status), first).toEqual(["connected", "connected"]);
      expect(kept(), first).toEqual(["read_mail", "read_rows"]);
      expect((await read()).answer?.state, first).toBe("answered");
      expect(notes(), first).toBe(0);
    }
  });

  it("a read that connects an approved job stops as it tells Coach: a read a minute later tells it, once, and connects nothing again", async () => {
    const { s, w, read, issue, heard } = await job();
    await read();
    issue();
    const answerCard = w.agents.api.answerCard;
    let asked = 0;
    w.agents.api.answerCard = () => { asked++; return new Promise(() => undefined); };
    void read();
    await vi.waitFor(() => expect(asked).toBe(1));
    expect(untold(w.coach)).toBe(1);
    w.agents.api.answerCard = answerCard;
    w.at(new Date(NOW.getTime() + 30_000));
    expect((await read()).answer).toMatchObject({ state: "answered", answer: "approved" });
    expect(heard()).toBe(0);
    s.grants = (s.grants as G[]).map((g) => ({ ...g, status: "approved" }));
    w.at(new Date(NOW.getTime() + 60_000));
    expect((await read()).answer).toMatchObject({ state: "answered", answer: "approved" });
    expect(heard()).toBe(1);
    expect(w.told()?.answer).toBe("approved");
    expect((s.grants as G[]).map((g) => g.status)).toEqual(["approved", "approved"]);
    expect(untold(w.coach)).toBe(0);
    w.at(new Date(NOW.getTime() + 600_000));
    await read();
    expect(heard()).toBe(1);
  });

  it("a card with nothing to sign yet always says why: a draft on its way through KIFF, and a connection that isn't planque's", async () => {
    // Being confirmed somewhere else.
    const moving = await job();
    moving.s.drafts.drf_1 = { ...moving.s.drafts.drf_1!, status: "confirming" } as never;
    expect((await moving.read()).component.signs).toEqual({ card: false, takes: "none", words: WORDS.outOfDate });
    // A connection changed, read by someone whose read tells Coach nothing (no cards.manage): said, and nobody told.
    const changed = await job();
    changed.s.grants = [gmail()];
    const seen = ((await changed.w.call("GET", CHAT, undefined, {}, undefined, "ana-ro")).body.components as Shown[]).find((c) => c.component.id === "a1")!;
    expect(seen.component.signs).toEqual({ card: false, takes: "none", words: WORDS.outOfDate });
    expect(seen.answer).toBeUndefined();
    expect(changed.w.told()).toBeUndefined();
    // One of its connections can't be read while the list is late: unread, never changed.
    const late = await job();
    late.s.grantsDelayMs = 4000;
    late.s.grantsByID = { grt_sheets: { status: 502 } };
    expect((await late.read()).component.signs).toEqual({ card: false, takes: "none", words: WORDS.cardsUnread });
    expect(late.w.told()).toBeUndefined();
  }, 20_000);

  // Invariant: a connection nobody could read is asked again, and never told as closed
  // Category: reliability
  // Attack: a job is approved, its apps are connected, the list is late and one of them can't be read by its id
  // Refused: Coach hears nothing and the card says it's connecting, until a read has them all
  it("an approved job with a connection that wasn't read tells nobody that it's closed", async () => {
    for (const set of [{}, { connectDown: 403 }]) {
      const { s, w, read, issue } = await job([gmail({ status: "connected" }), sheets({ status: "connected" })], { set });
      issue();
      s.grantsDelayMs = 4000;
      s.grantsByID = { grt_gmail: { status: 502 } };
      const seen = await read();
      expect(seen.answer).toBeUndefined();
      expect(seen.component.signs).toMatchObject({ card: false, takes: "none" });
      expect(w.told()).toBeUndefined();
      expect(s.connects).toBeUndefined();
    }
  }, 20_000);

  // The German office's third card: it names a draft and no connection, and its account's list came late.
  it("a job's card has its Approve when planque's list is late: its draft says which connections to read", async () => {
    const { s, w, read, tap } = await job();
    s.grantsDelayMs = 4000;
    expect((await read()).component).toMatchObject({ grant: "grt_gmail", signs: { card: true, takes: "fingerprint", words: "Gmail · Google Sheets" } });
    expect(s.readByID).toEqual(["grt_gmail", "grt_sheets"]);
    expect(w.told()).toBeUndefined();
    // The tap reads the whole list, however long it takes, before anything is signed.
    s.grantsDelayMs = 1800;
    expect((await tap()).body).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    s.grants = [gmail()];
    expect((await tap()).body).toMatchObject({ outcome: "answered" });
  }, 20_000);

  it("a session that can't manage Cards never asks planque to connect an approved job: the card says what's connecting", async () => {
    const { s, w, issue } = await job();
    issue();
    const seen = ((await w.call("GET", CHAT, undefined, {}, undefined, "ana-ro")).body.components as Shown[]).find((c) => c.component.id === "a1")!;
    expect(seen.component.signs).toEqual({ card: false, takes: "none", words: en.approval_connecting("Gmail and Google Sheets") });
    expect(s.connects).toBeUndefined();
    expect(w.told()).toBeUndefined();
  });

  it("a connection that changes after a read found nothing wrong is still told to Coach by the next read, once", async () => {
    const { s, w, read, heard } = await job();
    expect((await read()).component.signs?.card).toBe(true);
    s.grants = [gmail(), sheets({}, { server: "moved.example" })];
    expect((await read()).answer?.state).toBe("answered");
    expect(String(w.told()?.answer)).toContain("grt_sheets");
    await read();
    expect(heard()).toBe(1);
  });

  it("a read that connects an approved job tells Coach of a first run that its card named and couldn't say, as a tap does", async () => {
    const { w, read, issue, kept } = await job(undefined, { card: { at_setup: { runs: true } } });
    issue();
    await read();
    expect(w.told()?.answer).toBe(`failed: ${FIRST_RUN_UNAPPROVED}`);
    expect(kept()).toEqual(["read_mail", "read_rows"]);
  });

  it("a read that connects an approved job holds its card to the hand-off the job was signed with, as a tap does", async () => {
    const { w, read, issue, kept } = await job();
    await w.coach.put(approvedHandsOffKey("t_acme", "drf_1"), { hands_off: ["taf-eeee0000000000000000"] }, new Date("2027-01-01"));
    issue();
    await read();
    expect(w.told()?.answer).toBe(`failed: ${HANDS_OFF_APPROVED}`);
    // Its apps are connected all the same: the yes was given.
    expect(kept()).toEqual(["read_mail", "read_rows"]);
  });

  it("one app that can't be opened yet: only it is said to be connecting, and the same report later is approved", async () => {
    const { s, w, tap, report, issue } = await job();
    const r = await tap();
    issue();
    await w.coach.put("t_acme#apps-wait#drf_1", { at: NOW.toISOString() }, new Date(NOW.getTime() + 86_400_000));
    s.connectFails = ["grt_sheets"];
    expect((await report(askID(r))).body).toMatchObject({ code: "sign_in_not_confirmed", error: en.approval_connecting("Google Sheets") });
    expect(w.told()).toBeUndefined();
    // One that's only out of reach goes on waiting, and no taf is made of the draft meanwhile.
    expect(await w.coach.get("t_acme#apps-wait#drf_1")).toBeDefined();
    s.connectFails = undefined;
    expect((await report(askID(r))).body.answer).toBe("approved");
    expect(w.told()?.answer).toBe("approved");
  });

  it("planque holding no approval that opens them any more: never approved, and Coach shows each app's own approval", async () => {
    for (const status of [403, 404]) {
      const { s, w, tap, report, issue } = await job();
      const r = await tap();
      issue();
      s.connectDown = status;
      // KIFF's word of the yes came first, and couldn't connect them.
      await w.coach.put("t_acme#apps-wait#drf_1", { at: NOW.toISOString() }, new Date(NOW.getTime() + 86_400_000));
      const out = await report(askID(r));
      expect(out.body.answer, String(status)).toMatch(/^failed: the job's rules are approved, but that approval no longer connects Gmail \(grant grt_gmail\), Google Sheets \(grant grt_sheets\)/);
      expect(out.body.note, String(status)).toBe(en.approval_app_not_yet("Gmail and Google Sheets"));
      expect(String(w.told()?.answer)).toMatch(/^failed: /);
      // Each has its own approval from here, so the hand-over asks the first yes for none of them.
      expect(await w.coach.get("t_acme#apps-wait#drf_1"), String(status)).toBeUndefined();
    }
  });

  describe("a card's words are in its chat's language", () => {
    const FR = { "accept-language": "fr-FR" }, DE = { "accept-language": "de-DE" };
    /** A job's card in a chat whose person's own words told `lang`. */
    const chatIn = async (lang?: string) => {
      const j = await job([gmail()]);
      if (lang) await j.w.coach.put(`t_acme#chat-lang#${j.w.stored.session}`, { lang, at: NOW.toISOString() }, new Date(NOW.getTime() + 86_400_000));
      const shown = async (on: Record<string, string>) => (((await j.w.call("GET", CHAT, undefined, on)).body.components) as Shown[]).find((c) => c.component.id === "a1")!;
      return { ...j, shown };
    };

    // By hand on 28 December: a Dutch chat whose app was signed in again from a French computer kept a French line.
    it("whichever device it's answered on, and read from", async () => {
      const { s, w, tap, issue, shown } = await chatIn("nl");
      const r = await tap();
      issue();
      s.connectDown = 403;
      const out = await w.call("POST", `${ASK}/${askID(r)}`, { result: "confirmed" }, { ...SIGNED, ...FR });
      const line = wordsIn("nl").approval_app_not_yet("Gmail");
      expect(out.body.note).toBe(line);
      for (const on of [FR, DE]) expect((await shown(on)).answer!.words).toContain(line);
    });

    it("answered with a yes, and while it says what's being connected", async () => {
      const { s, w, tap, issue, shown } = await chatIn("nl");
      const r = await tap();
      issue();
      s.connectFails = ["grt_gmail"];
      expect((await shown(FR)).component.signs).toMatchObject({ card: false, words: wordsIn("nl").approval_connecting("Gmail") });
      s.connectFails = undefined;
      w.now = new Date(NOW.getTime() + 60_000);
      await w.call("POST", `${ASK}/${askID(r)}`, { result: "confirmed" }, { ...SIGNED, ...FR });
      expect((await shown(FR)).answer!.words).toBe(wordsIn("nl").approval_answer_approved);
    });

    // Told nothing, Chinese whose script isn't told, a language that tafs cloud hasn't its words in, and the app's own.
    it.each([[undefined], ["zh"], ["el"], ["fr"]])("in the app's where the chat told %s", async (lang) => {
      const { s, tap, issue, shown } = await chatIn(lang);
      await tap();
      issue();
      s.connectFails = ["grt_gmail"];
      expect((await shown(FR)).component.signs).toMatchObject({ words: wordsIn("fr").approval_connecting("Gmail") });
    });

    it("keeps Brazil's Portuguese for an app that's in it", async () => {
      const { s, tap, issue, shown } = await chatIn("pt");
      await tap();
      issue();
      s.connectFails = ["grt_gmail"];
      expect((await shown({ "accept-language": "pt-BR" })).component.signs).toMatchObject({ words: wordsIn("pt-BR").approval_connecting("Gmail") });
      expect((await shown(FR)).component.signs).toMatchObject({ words: wordsIn("pt").approval_connecting("Gmail") });
    });
  });

  it("KIFF never issued the draft: planque is asked for nothing", async () => {
    const { s, w, tap, report } = await job();
    const r = await tap();
    const out = await report(askID(r));
    expect(out.body.answer).not.toBe("approved");
    expect(w.told()?.answer).not.toBe("approved");
    expect(s.connects).toBeUndefined();
  });

  it("lines that don't word every connection: nothing to sign, read again, and nobody told", async () => {
    const lines: Array<[string, unknown]> = [
      ["none", undefined], ["no connection's", [{ category: "reads", words: "Reads your mail" }]], ["one of two", [lineOf(gmail())]],
      ["an empty one", [lineOf(gmail()), { ...lineOf(sheets()), words: " " }]], ["one in no group", [lineOf(gmail()), { ...lineOf(sheets()), group: undefined }]],
      ["one in a group no app knows", [lineOf(gmail()), { ...lineOf(sheets()), group: "later" }]], ["not a list", { category: "connection", words: "x" }],
    ];
    for (const [why, category_lines] of lines) {
      const { s, w, read, tap } = await job(undefined, { draft: draftOver([gmail(), sheets()], ["read_mail", "read_rows"], { category_lines }) });
      expect((await read()).component.signs, why).toEqual({ card: false, takes: "none", words: WORDS.cardsUnread });
      expect((await tap()).body, why).toEqual({ outcome: "read_again", note: WORDS.cardsUnread });
      expect(w.told(), why).toBeUndefined();
      expect(s.connects, why).toBeUndefined();
    }
  });

  it("connections tafs cloud can't read are never a draft without any: nothing to sign, read again", async () => {
    const good = named(gmail());
    const bad: Array<[string, unknown]> = [
      ["not a list", { grant: "grt_gmail" }], ["words", "grt_gmail"], ["no grant", [{ ...good, grant: undefined }]], ["another service's grant id", [{ ...good, grant: "../x" }]],
      ["no digest", [{ ...good, digest: "" }]], ["no app", [{ ...good, app: " " }]], ["no account", [{ ...good, account: undefined }]], ["no profile", [{ ...good, profile: undefined }]], ["no tools", [{ ...good, tools: [] }]], ["one grant twice", [good, good]],
      ["one bad beside a good one", [good, null]], ["more than KIFF takes", Array.from({ length: 11 }, (_, i) => ({ ...good, grant: `grt_${i}` }))],
    ];
    for (const [why, connections] of bad) {
      const { w, read, tap } = await job([gmail()], { card: { grant: "grt_gmail" }, draft: draftOver([gmail()], ["read_mail"], { connections }) });
      const r = await tap();
      expect(r.body, why).toEqual({ outcome: "read_again", note: WORDS.cardsUnread });
      expect((await read()).component.signs, why).toEqual({ card: false, takes: "none", words: WORDS.cardsUnread });
      expect(w.told(), why).toBeUndefined();
    }
  });

  it("the draft unread on the tap: it may be a whole job's, so no connection is signed by itself", async () => {
    const { s, read, tap, w } = await job(undefined, { card: { grant: "grt_gmail" } });
    s.draftDown = 503;
    expect((await tap()).body).toEqual({ outcome: "read_again", note: WORDS.cardsUnread });
    expect(w.told()).toBeUndefined();
    // The card says the same before the tap, never one app's connection with the Card to come, whichever phone reads it.
    expect((await read()).component.signs).toEqual({ card: false, takes: "none", words: WORDS.cardsUnread });
    delete s.draftDown;
    expect((await read()).component.signs).toMatchObject({ card: true, takes: "fingerprint" });
  });

  it("a computer's passkey session: nothing to sign there, and the card says it's approved on the phone", async () => {
    const { w, read, tap } = await job(undefined, { set: { approvalMode: "passkey" } });
    expect((await read()).component.signs).toEqual({ card: false, takes: "none", words: en.approval_on_phone });
    // The code goes out with the answer: it's what the computer asks the phone on, and the sentence alone asked nobody.
    const answer = (await tap()).body;
    expect(answer).toEqual({ outcome: "read_again", note: en.approval_on_phone, code: "phone_only" });
    contract("approval-on-the-phone", "POST /v1/tafs/{id}/components/{component}/approval for a whole job's card, from a computer that approves with a passkey: every check passed, nothing to sign there, and `code` says the yes is the phone's. A computer that can ask the phone does it on this code, for the card's draft at the version it showed, and never on the sentence. No other reason code is in an app's answer.", answer);
    expect(w.told()).toBeUndefined();
  });

  // What a card says beside its draft, an hour or a hand-off, is what was approved by each way to a yes: this device's key, a
  // phone asked after a tap here, and a phone asked at once, whose yes passes tafs cloud only once it's given.
  describe("what a job's card says is kept by every way to its yes", () => {
    const HOUR = { cron: "0 9 * * 1-5" }, HANDS = { hands_off: ["taf-rrrr0000000000000000"] }, FIRST = { at_setup: { runs: true, on: "open refunds" } };
    // Three sentences on one card fit only as their person's own words: marked as Coach's, the hand-off has no room (HANDS_OFF_NO_ROOM).
    const THEIRS = { ...HOUR, asked: "Set up refunds", at_setup: { ...FIRST.at_setup, asked: "Set up refunds" }, ...HANDS };
    const approvedWith = (w: { coach: { get(k: string): Promise<unknown> } }) => w.coach.get(approvedHandsOffKey("t_acme", "drf_1"));
    const WAYS = {
      "this device's key": async (j: Awaited<ReturnType<typeof job>>) => { const r = await j.tap(); expect(r.body).toMatchObject({ outcome: "sign" }); j.issue(); expect((await j.report(askID(r))).body.answer).toBe("approved"); },
      "the phone, asked after a tap here": async (j: Awaited<ReturnType<typeof job>>) => { j.s.approvalMode = "passkey"; expect((await j.tap()).body).toMatchObject({ code: "phone_only" }); j.issue(); await j.tap(); },
      "the phone, asked at once, then a tap here": async (j: Awaited<ReturnType<typeof job>>) => { j.issue(); await j.tap(); },
      "the phone, asked at once, then the chat read": async (j: Awaited<ReturnType<typeof job>>) => { j.issue(); await j.read(); },
    };
    for (const [way, yes] of Object.entries(WAYS)) {
      it(way, async () => {
        for (const said of [HOUR, HANDS, { ...HOUR, ...HANDS }, {}, FIRST, { ...HOUR, ...FIRST }, THEIRS]) {
          const j = await job(undefined, { card: said });
          await j.read();
          await yes(j);
          expect(j.w.told()?.answer, JSON.stringify(said)).toMatch(/^(already )?approved/);
          const kept = await approvedWith(j.w);
          expect(cardTimeOf(kept), JSON.stringify(said)).toEqual("cron" in said || "at_setup" in said ? { ...("cron" in said ? HOUR : {}), ...("at_setup" in said ? FIRST : {}) } : undefined);
          expect((kept as { hands_off?: unknown } | undefined)?.hands_off ?? [], JSON.stringify(said)).toEqual("hands_off" in said ? HANDS.hands_off : []);
        }
      });
    }

    it("still, where its apps take a while: a read after the yes neither moves nor clears what its card drew before it", async () => {
      const j = await job(undefined, { card: HOUR });
      await j.read();
      j.issue();
      j.s.connectDown = 502;
      await j.read();
      j.s.grantsDown = 403; // its device's proof refused: a read with no signs
      expect((await j.read()).component.signs).toBeUndefined();
      delete j.s.grantsDown;
      delete j.s.connectDown;
      await j.tap();
      expect(j.w.told()?.answer).toMatch(/^already approved/);
      expect(cardTimeOf(await approvedWith(j.w))).toEqual(HOUR);
    });

    it("never an hour or a hand-off that no card had drawn before the yes, nor a draft's that another replaced", async () => {
      for (const said of [HOUR, HANDS, FIRST]) {
        // Its card is read for the first time once KIFF issued the draft: the yes was for no hour, and for no hand-off.
        const after = await job(undefined, { card: said });
        after.issue();
        await after.read();
        await after.tap();
        expect(String(after.w.told()?.answer), JSON.stringify(said)).toMatch(/^failed: /);
        expect(await approvedWith(after.w), JSON.stringify(said)).toBeUndefined();
        // Kept by a version that didn't say for which draft, or that it still waited: nobody knows whether the yes came first.
        const older = await job(undefined, { card: said });
        await older.read();
        const key = handsOffShownKey("t_acme", COACH, "a1"), { draft: _none, ...was } = (await older.w.coach.get(key)) as { draft?: string };
        await older.w.coach.put(key, was, new Date("2027-01-01"));
        older.issue();
        await older.tap();
        expect(String(older.w.told()?.answer), JSON.stringify(said)).toMatch(/^failed: /);
      }
    });

    it("of an hour and a hand-off, only what the card had drawn before the yes: one that couldn't be drawn takes the other with it", async () => {
      // One of the two missing from what its read drew: the other alone isn't what this card says.
      for (const missing of ["cron", "hands_off"]) {
        const j = await job(undefined, { card: { ...HOUR, ...HANDS } });
        await j.read();
        const key = handsOffShownKey("t_acme", COACH, "a1"), was = (await j.w.coach.get(key)) as Record<string, unknown>;
        expect(was[missing], missing).toBeDefined();
        await j.w.coach.put(key, { ...was, [missing]: undefined }, new Date("2027-01-01"));
        j.issue();
        await j.tap();
        expect(String(j.w.told()?.answer), missing).toMatch(/^failed: /);
        expect(await approvedWith(j.w), missing).toBeUndefined();
      }
    });

    it("on a computer that sends its person to the phone, an hour that went by, or that no read drew, is said before the yes", async () => {
      const gone = await job(undefined, { card: { once: "2025-01-14T09:00" }, set: { approvalMode: "passkey" } });
      await gone.read();
      expect((await gone.tap()).body).toMatchObject({ outcome: "answered", note: en.approval_time_passed });
      // A day that never comes says no hour, and the words after it begin at their own first letter.
      const never = await job(undefined, { card: { once: "2027-02-30T09:00" }, set: { approvalMode: "passkey" } });
      expect((await never.read()).component.signs?.words).toBe(en.approval_on_phone);
      const unread = await job(undefined, { card: HOUR, set: { approvalMode: "passkey" } });
      expect((await unread.tap()).body).toEqual({ outcome: "read_again", note: WORDS.cardsUnread });
    });
  });

  it("whatever grant Coach named on the card, it's the whole job's: the draft's own grant is served, and one signature taken", async () => {
    for (const over of [{ grant: "grt_sheets" }, { grant: "grt_other" }, { grant: undefined }]) {
      const { read, tap } = await job(undefined, { card: over, also: [app("grt_other", "Stripe", "refund", {}, { agent: "other-x" })] });
      expect((await read()).component, String(over.grant)).toMatchObject({ grant: "grt_gmail", signs: { card: true, takes: "fingerprint" } });
      expect((await tap()).body, String(over.grant)).toMatchObject({ outcome: "sign", ask: { step: "cards", message: MESSAGE } });
    }
    // A grant that isn't the draft's, sent on the tap, signs nothing.
    const { tap } = await job(undefined, { also: [app("grt_other", "Stripe", "refund", {}, { agent: "other-x" })] });
    expect((await tap({ grant: "grt_other" })).body).toEqual({ outcome: "read_again", note: WORDS.outOfDate });
    expect(await codeSaid(() => tap({ grant: "grt_other" }))).toBe("other_connection");
  });

  it("holds every app to its own approval's checks: pictures of websites, on the second one, need the account's picture yes", async () => {
    const looks = sheets({ provider: "browser" }, { browser: { sites: ["shop.example"], look: true } });
    const { tap } = await job([gmail(), looks]);
    expect((await tap()).body).toMatchObject({ outcome: "answered", answer: `failed: ${WORDS.lookNotConsented}` });
  });

  it("the check route holds a job's draft to the same checks, and says every read checks it", async () => {
    const { s, w } = await job();
    const check = () => w.call("POST", "/v1/connect/grants/grt_sheets/check", { draft: "drf_1", shown_draft: "v3" });
    expect((await check()).body).toMatchObject({ outcome: "ok", version: "v3", checked_on_read: true });
    expect((await check()).body).not.toHaveProperty("job");
    s.grants = [gmail(), sheets({ signed_in: false })];
    expect((await check()).body).toMatchObject({ outcome: "answered", code: "connect_changed" });
  });

  it("a draft with no connections is approved exactly as before, and planque is never asked to connect a job", async () => {
    const got: unknown[] = [];
    for (const connections of [undefined, null, []]) {
      const { s, w, read, tap, report, issue } = await job([gmail({ declared: true })], { card: { grant: "grt_gmail" }, draft: draftOver([gmail()], ["read_mail"], { connections, category_lines: undefined }) });
      const shown = await read();
      expect(shown.component).toMatchObject({ grant: "grt_gmail" });
      const r = await tap();
      expect(r.body).toMatchObject({ outcome: "sign", ask: { step: "tools_and_cards", planque: { grant: "grt_gmail" }, kiff: { draft: "drf_1", version: "v3" } } });
      const { id: _id, ...ask } = r.body.ask as Record<string, unknown>;
      got.push(JSON.parse(JSON.stringify({ shown, ask }).replaceAll(/run_[a-z0-9]+|ses_[a-z0-9]+/g, "x")));
      issue();
      s.grants = [gmail({ status: "connected" })];
      expect((await report(askID(r))).body.answer).toBe("approved");
      expect(w.told()?.answer).toBe("approved");
      expect(s.connects).toBeUndefined();
    }
    expect(got[0]).toEqual(got[2]);
    expect(got[1]).toEqual(got[2]);
  });
});

// b-tc-no-card-that-cant-open. A Setup chat, 17 Dec: the owner approved Setup's reads asked again for a lookup KIFF
// doesn't know (stripe_api_details_ep7j), and Setup still couldn't read it. On Setup's read Card, a tool KIFF doesn't
// know is closed ("unknown is closed"), and only "It only reads" opens it, which KIFF offers where it puts kind_floor
// read. A re-ask whose every read is closed with no such offer opens nothing, whatever the owner taps: the chat's read
// answers it to Coach before Approve exists, from KIFF's own view of that Card, and the owner reads why.
// 28 Dec: a computer asked for a connection, its person approved it on the phone from the list of what needs them, and no
// device reported it to the chat: the card read "is connected" and Coach went on waiting.
describe("a connection approved elsewhere is told to Coach as the chat is read, as its report would have told it", () => {
  const CHAT = `/v1/tafs/${COACH}/conversation`;
  const later = (s: number) => new Date(NOW.getTime() + s * 1000);
  const yes = (over: Record<string, unknown> = {}, seconds = 60) => grant({ status: "connected", approval: { approved_at: later(seconds).toISOString() }, ...over });
  type Read = { body: Record<string, unknown> };
  const a1 = (r: Read) =>
    (r.body.components as Array<{ component: { id?: string; signs?: unknown }; answer?: { state: string; words: string; answer?: string } }>).find((c) => c.component.id === "a1");
  /** A chat whose card was shown at NOW, read two minutes later, with whatever planque and KIFF hold by then. */
  const waiting = async (over: Partial<Services>, card: Record<string, unknown> = {}) => {
    const s = services();
    Object.assign(s, over);
    const w = await world(s, card);
    w.at(later(120));
    return { ...w, s };
  };

  it("connected since the card was shown, and no report: Coach hears approved once, and the card is drawn answered", async () => {
    const w = await waiting({ grants: [yes()] });
    const read = await w.call("GET", CHAT, undefined);
    expect(w.told()?.answer).toBe("approved");
    expect(a1(read)?.answer).toMatchObject({ state: "answered", answer: "approved" });
    const first = w.told();
    const again = await w.call("GET", CHAT, undefined);
    expect(a1(again)?.answer).toMatchObject({ state: "answered", answer: "approved" });
    expect(w.told()).toBe(first);
  });

  it("signed in with no tools given yet: Coach hears that, and never approved", async () => {
    const w = await waiting({ grants: [yes({ status: "listed" })] });
    await w.call("GET", CHAT, undefined);
    expect(w.told()?.answer).toMatch(/^failed: Stripe is signed in; /);
  });

  it("its Card still waits: Coach hears that it's connected and its Card is next, never approved", async () => {
    const w = await waiting({ grants: [yes()], drafts: { drf_1: { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD } } }, { draft: "drf_1" });
    await w.call("GET", CHAT, undefined);
    expect(w.told()?.answer).toBe("failed: Stripe is connected; its Card is next: show the approval again for its Card alone");
  });

  it("its Card still waits seconds after the yes: the same tap may be signing it, so nothing is said yet", async () => {
    const w = await waiting({ grants: [yes({}, 115)], drafts: { drf_1: { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD } } }, { draft: "drf_1" });
    await w.call("GET", CHAT, undefined);
    expect(w.told()).toBeUndefined();
  });

  it("signed in with no tools given yet, and a Card still to sign: Coach is told nothing", async () => {
    const w = await waiting({ grants: [yes({ status: "listed" })], drafts: { drf_1: { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD } } }, { draft: "drf_1" });
    expect(a1(await w.call("GET", CHAT, undefined))).toBeDefined();
    expect(w.told()).toBeUndefined();
  });

  it("its Card issued too: Coach hears approved", async () => {
    const w = await waiting({ grants: [yes()], drafts: { drf_1: { status: "confirmed", version: "v3", agent_id: "refunds-x", cards: ONE_CARD } } }, { draft: "drf_1" });
    await w.call("GET", CHAT, undefined);
    expect(w.told()?.answer).toBe("approved");
  });

  it("its Card not read: nothing is said, and the next read asks again", async () => {
    const w = await waiting({ grants: [yes()], drafts: {} }, { draft: "drf_1" });
    await w.call("GET", CHAT, undefined);
    expect(w.told()).toBeUndefined();
  });

  it("its Card issued while planque's list is late: another app of it may still wait, so nothing is said", async () => {
    const w = await waiting({ grants: [yes()], grantsDelayMs: 2500, drafts: { drf_1: { status: "confirmed", version: "v3", agent_id: "refunds-x", cards: ONE_CARD } } }, { draft: "drf_1" });
    await w.call("GET", CHAT, undefined);
    expect(w.s.readByID).toContain("g_1");
    expect(w.told()).toBeUndefined();
    w.s.grantsDelayMs = 0;
    await w.call("GET", CHAT, undefined);
    expect(w.told()?.answer).toBe("approved");
  });

  it("what Coach is told is kept before Coach hears it, so a report that comes in between says nothing twice", async () => {
    const w = await waiting({ grants: [yes()] });
    const told = () => [...w.coach.held.keys()].filter((k) => k.includes("#job-connect-told#")).length;
    const answerCard = w.agents.api.answerCard;
    let kept = -1;
    w.agents.api.answerCard = async (...args: Parameters<typeof answerCard>) => { kept = told(); return answerCard(...args); };
    await w.call("GET", CHAT, undefined);
    expect(w.told()?.answer).toBe("approved");
    expect(kept).toBe(1);
  });

  it("telling Coach fails: nothing is kept or drawn as answered, and the next read tells it", async () => {
    const w = await waiting({ grants: [yes()] });
    w.agents.fail.set("answerCard", new AgentsError(502, "away"));
    const failed = await w.call("GET", CHAT, undefined);
    expect(a1(failed)?.answer).toBeUndefined();
    expect([...w.coach.held.keys()].filter((k) => k.includes("#job-connect"))).toEqual([]);
    w.agents.fail.delete("answerCard");
    const read = await w.call("GET", CHAT, undefined);
    expect(w.told()?.answer).toBe("approved");
    expect(a1(read)?.answer).toMatchObject({ state: "answered", answer: "approved" });
  });

  it("the server stops as Coach is told: the card stands answered, and a read a minute later tells Coach, once", async () => {
    const w = await waiting({ grants: [yes()] });
    const answerCard = w.agents.api.answerCard;
    let asked = 0;
    w.agents.api.answerCard = () => { asked++; return new Promise(() => undefined); };
    void w.call("GET", CHAT, undefined);
    await vi.waitFor(() => expect(asked).toBe(1));
    expect(untold(w.coach)).toBe(1);
    w.agents.api.answerCard = async (...args: Parameters<typeof answerCard>) => { asked++; return answerCard(...args); };
    // Still within that request's time: it may be telling Coach yet.
    w.at(later(150));
    expect(a1(await w.call("GET", CHAT, undefined))?.answer).toMatchObject({ state: "answered", answer: "approved" });
    expect(asked).toBe(1);
    w.at(later(180));
    const reads = await Promise.all([w.call("GET", CHAT, undefined), w.call("GET", CHAT, undefined)]);
    for (const read of reads) expect(a1(read)?.answer).toMatchObject({ state: "answered", answer: "approved" });
    expect(w.told()?.answer).toBe("approved");
    expect(asked).toBe(2);
    expect(untold(w.coach)).toBe(0);
    w.at(later(600));
    await w.call("GET", CHAT, undefined);
    expect(asked).toBe(2);
  });

  // Tools asked for on a connection that was there, and declined: planque leaves it connected with what it had.
  for (const [name, g] of [
    ["connected before the card was shown, as a declined addition leaves it", yes({}, -600)],
    ["connected with no word of when it was approved", grant({ status: "connected" })],
    ["tools asked for and still waiting", yes({ status: "pending" })],
    ["its tools still being registered", yes({ status: "connecting" })],
    ["Setup's reads asked again and still waiting", yes({ setup_reads_ask: { tools: ["get_charge"], digest: "sha256:reask-1" } })],
  ] as const) {
    it(`${name}: Coach is told nothing`, async () => {
      const w = await waiting({ grants: [g], setupReadsView: { id: "setup-reads-g_1", grants: [{ action: "get_charge", gate: "open", tool_class: "read" }] } });
      const read = await w.call("GET", CHAT, undefined);
      expect(a1(read)).toBeDefined();
      expect(w.told()).toBeUndefined();
    });
  }

  it("a read with no proof of the device's, or by someone who can't manage Cards: Coach is told nothing", async () => {
    const w = await waiting({ grants: [yes()] });
    await w.call("GET", CHAT, undefined, { "planque-device-signature": "" });
    expect(w.told()).toBeUndefined();
    await w.call("GET", CHAT, undefined, {}, undefined, "ana-ro");
    expect(w.told()).toBeUndefined();
  });

  it("the report that comes after the read hears the same, and Coach isn't told twice", async () => {
    const s = services();
    const w = await world(s);
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    expect(r.body.outcome).toBe("sign");
    s.grants = [yes()];
    w.at(later(120));
    await w.call("GET", CHAT, undefined);
    const first = w.told();
    expect(first?.answer).toBe("approved");
    const late = await w.call("POST", `${ASK}/${(r.body.ask as { id: string }).id}`, { result: "connected" }, { "kiff-device-signature": "t=2026-10-16T12:02:00Z,v1=sig" });
    expect(late.body).toMatchObject({ outcome: "answered", answer: "approved" });
    expect(w.told()).toBe(first);
    expect(JSON.stringify([...w.agents.runs])).not.toContain("settled after their message");
  });
});

describe("a re-ask of Setup's reads that opens nothing is answered as the chat is read", () => {
  const CHAT = `/v1/tafs/${COACH}/conversation`;
  const reask = (tools = ["stripe_api_details"]) => grant({ status: "connected", setup_reads_ask: { tools, digest: "sha256:reask-1" } });
  const closed = (action: string, extra: Record<string, unknown> = {}) => ({ action, gate: "closed", tool_class: "irreversible", kind_unknown: true, ...extra });
  type Read = { body: Record<string, unknown> };
  const a1 = (r: Read) =>
    (r.body.components as Array<{ component: { id?: string; signs?: unknown }; answer?: { state: string; words: string; answer?: string } }>).find((c) => c.component.id === "a1");

  it("every read closed, none offered \"It only reads\": Coach hears why, the card is drawn answered with the owner's note", async () => {
    const s = services();
    s.grants = [reask()];
    s.setupReadsView = { id: "setup-reads-g_1", grants: [closed("stripe_api_details")] };
    const w = await world(s);
    const read = await w.call("GET", CHAT, undefined);
    expect(a1(read)?.answer?.state).toBe("answered");
    expect(a1(read)?.component.signs).toBeUndefined();
    expect(a1(read)?.answer?.words).toBe(WORDS.readsNotSetUpAlone("Stripe"));
    expect(JSON.stringify(a1(read))).not.toContain("didn't go through");
    // KIFF's view, read with the person's session, for this grant and the re-ask's reads.
    expect(s.setupReadsViewed).toEqual(["grant=g_1&tool=stripe_api_details"]);
    const told = String(w.told()?.answer);
    expect(told).toMatch(/^failed: Setup can't read stripe_api_details on Stripe: KIFF's view of Setup's read Card has it closed, with no "It only reads" to offer, so approving it opens nothing, whatever the owner taps\./);
    expect(told).toContain("Don't ask the owner to approve it again; set the taf up without reading it, and tell the owner Setup couldn't be given it");
    // It says only what the view shows: a closed tool may be one KIFF knows (a money lookup), so never "doesn't know".
    expect(told).not.toContain("doesn't know");
    // The owner's note is the first sentence alone: Coach was already told to go on, so no "Next" sends them to ask it.
    expect(a1(read)?.answer?.words).toBe("Coach's reads of Stripe couldn't be set up.");
    // Once, across reads: drawn answered again, and Coach is told nothing more.
    const first = w.told();
    const again = await w.call("GET", CHAT, undefined);
    expect(a1(again)?.answer?.words).toBe(WORDS.readsNotSetUpAlone("Stripe"));
    expect(w.told()).toBe(first);
  });

  it("the server stops as Coach is told, and the view can't be read by then: a read a minute later tells what was found, once", async () => {
    const s = services();
    s.grants = [reask()];
    s.setupReadsView = { id: "setup-reads-g_1", grants: [closed("stripe_api_details")] };
    const w = await world(s);
    const answerCard = w.agents.api.answerCard;
    let asked = 0;
    w.agents.api.answerCard = () => { asked++; return new Promise(() => undefined); };
    void w.call("GET", CHAT, undefined);
    await vi.waitFor(() => expect(asked).toBe(1));
    w.agents.api.answerCard = async (...args: Parameters<typeof answerCard>) => { asked++; return answerCard(...args); };
    s.setupReadsView = 500;
    for (const [seconds, times] of [[30, 1], [60, 2], [600, 2]] as const) {
      w.at(new Date(NOW.getTime() + seconds * 1000));
      expect(a1(await w.call("GET", CHAT, undefined))?.answer?.words, String(seconds)).toBe(WORDS.readsNotSetUpAlone("Stripe"));
      expect(asked, String(seconds)).toBe(times);
    }
    expect(String(w.told()?.answer)).toContain("Setup can't read stripe_api_details on Stripe");
    expect(untold(w.coach)).toBe(0);
  });

  it("any read KIFF opens or offers \"It only reads\" on is the owner's to approve: the card is drawn as before", async () => {
    for (const [name, grants] of [
      ["one offered It only reads", [closed("stripe_api_details", { kind_floor: "read" })]],
      ["one open", [{ action: "stripe_api_details", gate: "open", tool_class: "read" }]],
      ["one asking", [{ action: "stripe_api_details", gate: "asks", tool_class: "irreversible" }]],
      ["two, one offered", [closed("stripe_api_details"), closed("stripe_api_list", { kind_floor: "read" })]],
      ["a read the view doesn't name", []],
      ["a grant with no action", [{ gate: "closed" }]],
      // Two reads asked, the view names one closed and leaves the other out: every read must be named closed, not some;
      ["two, one left out of the view", [closed("stripe_api_details")]],
      // and a closed grant beside one with no action: never skipped, so the view is not read as all closed.
      ["one closed beside a grant with no action", [closed("stripe_api_details"), { gate: "closed" }]],
    ] as const) {
      const s = services();
      s.grants = [reask(name.startsWith("two") ? ["stripe_api_details", "stripe_api_list"] : ["stripe_api_details"])];
      s.setupReadsView = { grants };
      const w = await world(s);
      const read = await w.call("GET", CHAT, undefined);
      expect(a1(read)?.answer, name).toBeUndefined();
      expect(w.told(), name).toBeUndefined();
    }
  });

  it("KIFF's view not read is never a verdict: the card is drawn as before, and the tap decides", async () => {
    for (const view of [500, 404, 401]) {
      const s = services();
      s.grants = [reask()];
      s.setupReadsView = view;
      const w = await world(s);
      expect(a1(await w.call("GET", CHAT, undefined))?.answer, String(view)).toBeUndefined();
      expect(w.told()).toBeUndefined();
    }
    // More reads than one view takes (KIFF's 1 to 10): not read, never answered.
    const s = services();
    const many = Array.from({ length: 11 }, (_, i) => `read_${i}`);
    s.grants = [reask(many)];
    s.setupReadsView = { grants: many.map((a) => closed(a)) };
    const w = await world(s);
    expect(a1(await w.call("GET", CHAT, undefined))?.answer).toBeUndefined();
    expect(s.setupReadsViewed).toBeUndefined();
  });

  it("only a re-ask with no draft: a first request, a Card's approval or a connected grant with no re-ask reads no view", async () => {
    for (const [name, g, card] of [
      ["a pending grant", grant({ status: "pending" }), {}],
      ["connected, no re-ask", grant({ status: "connected" }), {}],
      ["a re-ask's card with a Card draft", reask(), { draft: "drf_1" }],
    ] as const) {
      const s = services();
      s.grants = [g];
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [] };
      s.setupReadsView = { grants: [closed("stripe_api_details")] };
      const w = await world(s, card);
      await w.call("GET", CHAT, undefined);
      expect(s.setupReadsViewed, name).toBeUndefined();
      expect(String(w.told()?.answer ?? ""), name).not.toContain("Setup can't read");
    }
  });

  it("a person whose role can't manage Cards sees the card as before", async () => {
    const s = services();
    s.grants = [reask()];
    s.setupReadsView = { grants: [closed("stripe_api_details")] };
    const w = await world(s);
    const read = await w.call("GET", CHAT, undefined, {}, undefined, "ana-ro");
    expect(w.told()).toBeUndefined();
    expect(s.setupReadsViewed).toBeUndefined();
    void read;
  });
});

/**
 * E1, the approval invariant: every condition the owner
 * agreed is in the Cards as KIFF serves them, or the draft is refused before the owner sees a card. One row per rule kind
 * and condition: the agreed rules, the Cards KIFF serves for the draft, and the exact outcome. No model, no network: KIFF's
 * draft and planque's grant are fixed objects. A row whose outcome changes is a decision, made in this table.
 */
describe("E1: the approval invariant, every agreed condition in the signed Cards", () => {
  const T = {
    refund: { tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount" },
    list: { tool: "list_charges", name: "list_charges_k3", title: "List charges", read_only: true },
    send: { tool: "send_reply", name: "send_reply_k3", title: "Send a reply" },
    // A managed app's tool: its `tool` is the connector's id, which no rule names; the rule names KIFF's name with the
    // grant's own suffix off (`_g1` on g_1).
    mail: { tool: "conn_mail", name: "send_email_g1", title: "Send an email" },
  };
  const guard = { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" };
  type Row = { n: string; tools: unknown[]; rules: unknown[]; text: string; cards: unknown[]; connections?: unknown[]; newer?: { rules: unknown[]; text: string }; ticked?: string[]; want: Record<string, unknown>; why: string };
  async function run(row: Row) {
    const s = services();
    s.grants = [grant({ status: "connected" }, { tools: row.tools })];
    if (row.connections) s.connections = row.connections as never;
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: row.cards };
    const w = await world(s, { draft: "drf_1" }, { rules: false });
    // A pay's ways are the ones the owner ticked on the ways question, before the notice.
    if (row.ticked) waysTicked(w, row.ticked);
    w.agents.show(w.stored, { type: "notice", id: "r1", tone: "info", text: row.text, rules: row.rules });
    w.agents.show(w.stored, { type: "confirm", id: "ok-r1", text: "Agree?", agrees: "r1", options: [{ value: "agree", label: "Agree" }] });
    const list = w.agents.events.get(w.stored.session)!;
    list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: "ok-r1", type: "confirm", answer: "agree", words: "Agree" } } as never);
    // A newer notice after the first: what the owner read last is what the Card is held to.
    if (row.newer) w.agents.show(w.stored, { type: "notice", id: "r2", tone: "info", text: row.newer.text, rules: row.newer.rules });
    const lines = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const body = (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body as object;
      // The refusal's code is only in the log line, so a row can say which check answered.
      const asked = lines.mock.calls.map(([line]) => String(line)).find((line) => line.includes('"approval_ask"'));
      return { ...body, code: asked ? (JSON.parse(asked) as { code: string | null }).code : null };
    } finally {
      lines.mockRestore();
    }
  }
  const reads = (on_exceed = "refuse", extra: Record<string, unknown> = {}) => ({ id: "reads", subject: "refunds-x", on_exceed, grants: [{ action: "list_charges_k3", ...extra }], aggregates: [guard] });
  const ROWS: Row[] = [
    { n: "7 read flows", tools: [T.list], rules: [{ tool: "list_charges", over: "refuse" }], text: "Reads charges.", cards: [reads("refuse", { gate: "none" })], want: { outcome: "sign" }, why: "a read goes ahead by default (the owner's 2.6 rule); KIFF's own count is marked" },
    { n: "9 write asks past 20 a day", tools: [T.send], rules: [{ tool: "send_reply", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 20 }] }], text: "Sends replies: asks you past 20 a day.", cards: [{ id: "c", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "send_reply_k3" }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 20 }] }], want: { outcome: "sign" }, why: "the agreed figure, window and answer, exactly" },
    { n: "10a figure + 1", tools: [T.send], rules: [{ tool: "send_reply", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 20 }] }], text: "Sends replies: asks you past 20 a day.", cards: [{ id: "c", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "send_reply_k3" }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 21 }] }], want: { outcome: "answered", answer: expect.stringContaining("a Card covering it has 21") }, why: "looser than agreed" },
    { n: "10b figure - 1", tools: [T.send], rules: [{ tool: "send_reply", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 20 }] }], text: "Sends replies: asks you past 20 a day.", cards: [{ id: "c", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "send_reply_k3" }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 19 }] }], want: { outcome: "answered", answer: expect.stringContaining("a Card covering it has 19") }, why: "stricter is still not what was agreed" },
    { n: "10c another window", tools: [T.send], rules: [{ tool: "send_reply", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 20 }] }], text: "Sends replies: asks you past 20 a day.", cards: [{ id: "c", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "send_reply_k3" }], aggregates: [{ quantity: "count", window: "rolling_24h", limit: 20 }] }], want: { outcome: "answered", answer: expect.stringContaining("no Card covering it has that figure") }, why: "a day is a calendar day" },
    { n: "11 refuse signed as ask", tools: [T.send], rules: [{ tool: "send_reply", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 20 }] }], text: "Sends replies: up to 20 a day.", cards: [{ id: "c", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "send_reply_k3" }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 20 }] }], want: { outcome: "answered", answer: expect.stringContaining("refuses past its limit, and the draft\'s Card for it has on_exceed \"owner\"") }, why: "past the figure is refused, not asked" },
    { n: "21 write with no rule", tools: [T.send, T.list], rules: [{ tool: "list_charges", over: "refuse" }], text: "Reads charges.", cards: [reads("refuse", { gate: "none" }), { id: "c", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "send_reply_k3" }], aggregates: [] }], want: { outcome: "answered", answer: expect.stringContaining("say nothing of \"Send a reply\"") }, why: "a write the owner never agreed a rule for" },
    { n: "23b a write agreed with no figure, drafted with a count", tools: [T.send], rules: [{ tool: "send_reply", over: "refuse" }], text: "Sends replies.", cards: [{ id: "c", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "send_reply_k3" }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 5 }] }], want: { outcome: "answered", answer: expect.stringContaining("a limit the owner never agreed: 5 on count") }, why: "a figureless write's rule names no figure: a count of 5 a day was never agreed" },
    { n: "23c a write agreed with no figure, with KIFF's marked guard only", tools: [T.send], rules: [{ tool: "send_reply", over: "refuse" }], text: "Sends replies.", cards: [{ id: "c", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "send_reply_k3" }], aggregates: [guard] }], want: { outcome: "sign" }, why: "KIFF's own ceiling, as KIFF marks it, is never the owner's figure: KIFF adds it on accept" },
    { n: "23d a managed app's write agreed with no figure, drafted with a count", tools: [T.mail], rules: [{ tool: "send_email", over: "refuse" }], text: "Sends emails.", cards: [{ id: "c", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "send_email_g1" }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 5 }] }], want: { outcome: "answered", answer: expect.stringContaining("a limit the owner never agreed: 5 on count") }, why: "a managed app's rule is found as the rules check finds it, so its unagreed count is caught" },
    { n: "23e a managed app's agreed 20 a day beside an unagreed hour's 5", tools: [T.mail], rules: [{ tool: "send_email", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 20 }] }], text: "Sends emails: asks you past 20 a day.", cards: [{ id: "c", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "send_email_g1" }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 20 }, { quantity: "count", window: "rolling_1h", limit: 5 }] }], want: { outcome: "answered", answer: expect.stringContaining("a limit the owner never agreed: 5 on count") }, why: "the agreed figure doesn't carry one the owner never agreed in another window" },
    { n: "23f a write agreed with no figure, with KIFF's ceiling unmarked", tools: [T.send], rules: [{ tool: "send_reply", over: "refuse" }], text: "Sends replies.", cards: [{ id: "c", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "send_reply_k3" }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 10000 }] }], want: { outcome: "answered", answer: expect.stringContaining("a limit the owner never agreed: 10000 on count") }, why: "only KIFF's mark makes a ceiling KIFF's: the same figure unmarked is one the owner never agreed" },
    { n: "23g a write agreed with no figure, with a marked total that isn't KIFF's ceiling", tools: [T.send], rules: [{ tool: "send_reply", over: "refuse" }], text: "Sends replies.", cards: [{ id: "c", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "send_reply_k3" }], aggregates: [{ ...guard, limit: 5 }] }], want: { outcome: "answered", answer: expect.stringContaining("a limit the owner never agreed: 5 on count") }, why: "a mark alone isn't KIFF's ceiling: only its exact figure and window are" },
    { n: "23 a figure never read", tools: [T.send], rules: [{ tool: "send_reply", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 20 }] }], text: "Sends replies: asks you past 20 a day.", cards: [{ id: "c", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "send_reply_k3" }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 20 }, { quantity: "count", window: "rolling_1h", limit: 5 }] }], want: { outcome: "answered", answer: expect.stringContaining("a limit the owner never agreed: 5 on count, per rolling_1h") }, why: "an hour's figure the owner never read" },
    { n: "8 unmarked count (KIFF's)", tools: [T.list], rules: [{ tool: "list_charges", over: "refuse" }], text: "Reads charges.", cards: [{ ...reads(), aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day" }] }], want: { outcome: "sign" }, why: "signed here: KIFF refuses an unmarked 10000 a day at the draft itself (unmarkedCeilingRefusal), its own E1 row" },
    ...((): Row[] => {
      const refundRule = { tool: "refund_charge", over: "refuse", limits: [{ quantity: "sum(amount)", window: "call", limit: 500, over: "ask" }, { quantity: "sum(amount)", window: "calendar_day", limit: 5000 }] };
      const text = "Refunds: asks you past €5 a refund, refused past €50 a day.";
      const conns = [{ name: "refund_charge_k3", class: "money" }, { name: "list_charges_k3", class: "money", read_only: true }];
      const built = (cardsFromRules([grant({ status: "connected" }, { tools: [T.refund] })] as never, [refundRule] as never, "refunds-x")[0] as { cards: Array<Record<string, unknown>> }).cards;
      const oneCard = { id: "one", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 500 }] }], aggregates: [{ quantity: "sum(amount)", window: "calendar_day", limit: 5000 }] };
      const inAggregates = built.map((c) => ({ ...c, grants: (c.grants as Array<Record<string, unknown>>).map(({ per_action_max: _p, ...g }) => g), aggregates: [...((c.aggregates as unknown[]) ?? []), { quantity: "sum(amount)", window: "call", limit: 500 }] }));
      const closed = built.map((c) => ({ ...c, grants: (c.grants as Array<Record<string, unknown>>).map(({ opens: _o, ...g }) => g) }));
      const lookupRule = { tool: "list_charges", over: "ask" };
      const lookupCard = { id: "lookups", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "list_charges_k3", opens: [{ class: "money" }], gate: "asks", tool_class: "money" }], aggregates: [guard] };
      const shared = built.map((c, i) => (i === 0 ? { ...c, grants: [...(c.grants as unknown[]), { action: "list_charges_k3", opens: [{ class: "money" }], gate: "asks", tool_class: "money" }] } : c));
      return [
        { n: "12 money: ask past €5 a call, refuse past €50 a day", tools: [T.refund], rules: [refundRule], text, connections: conns, cards: built, want: { outcome: "sign" }, why: "the Cards the agreed rules build: one Card per answer" },
        { n: "13 money: both figures on one Card", tools: [T.refund], rules: [refundRule], text, connections: conns, cards: [oneCard], want: { outcome: "answered", answer: expect.stringContaining("moves money, so its Cards are the ones the rules the owner agreed give") }, why: "one Card has one on_exceed: the asked figure can't sit on the refused Card" },
        { n: "14 money: each refund's cap as an aggregate", tools: [T.refund], rules: [refundRule], text, connections: conns, cards: inAggregates, want: { outcome: "answered", answer: expect.stringContaining("moves money, so its Cards are the ones the rules the owner agreed give") }, why: "each call's cap is per_action_max on the grant" },
        { n: "15 money: the grant opens nothing", tools: [T.refund], rules: [refundRule], text, connections: conns, cards: closed, want: { outcome: "answered", answer: expect.stringContaining("moves money, so its Cards are the ones the rules the owner agreed give") }, why: "money closed: every refund would be refused, nothing the owner agreed runs" },
        { n: "16a money lookup on its own Card", tools: [T.refund, T.list], rules: [refundRule, lookupRule], text: `${text}\nLooks up the charge: asks you each time for now.`, connections: conns, cards: [...built, lookupCard], want: { outcome: "sign" }, why: "the lookup alone on its Card, opening money, coming home" },
        { n: "16b money lookup on the refund's Card", tools: [T.refund, T.list], rules: [refundRule, lookupRule], text: `${text}\nLooks up the charge: asks you each time for now.`, connections: conns, cards: shared, want: { outcome: "answered", answer: expect.stringContaining("so it's on a Card of its own") }, why: "the refund's totals would refuse its lookups" },
      ];
    })(),
    ...((): Row[] => {
      const perRule = { tool: "send_reply", over: "refuse", limits: [{ quantity: "count", window: "lifetime", limit: 1, per: "order_id" }] };
      const card = (aggregates: unknown[]) => ({ id: "c", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "send_reply_k3" }], aggregates });
      return [
        { n: "18a one reply per order, ever", tools: [T.send], rules: [perRule], text: "Sends one reply per order, ever.", cards: [card([{ quantity: "count", window: "lifetime", limit: 1, per: "order_id" }])], want: { outcome: "sign" }, why: "a per-item total, its quantity, window, per and figure exactly" },
        { n: "18b the per left out", tools: [T.send], rules: [perRule], text: "Sends one reply per order, ever.", cards: [card([{ quantity: "count", window: "lifetime", limit: 1 }])], want: { outcome: "answered", answer: expect.stringContaining("1 as a total for each order_id, per lifetime on count, and no Card covering it has that figure") }, why: "one reply in all is not one per order" },
      ];
    })(),
    ...((): Row[] => {
      const del = { tool: "delete_ticket", name: "delete_ticket_k3", title: "Delete a ticket" };
      const conns = [{ name: "delete_ticket_k3", class: "delete" }];
      const rule = { tool: "delete_ticket", over: "ask" };
      const card = (grant: Record<string, unknown>) => ({ id: "c", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "delete_ticket_k3", ...grant }], aggregates: [] });
      return [
        { n: "17a delete asks each time, opened and asking", tools: [del], rules: [rule], text: "Deletes tickets: asks you each time.", connections: conns, cards: [card({ opens: [{ class: "delete" }], gate: "asks", tool_class: "delete" })], want: { outcome: "sign" }, why: "a delete opened on a Card that comes home, KIFF asking" },
        { n: "17b delete asks each time, not opened", tools: [del], rules: [rule], text: "Deletes tickets: asks you each time.", connections: conns, cards: [card({ gate: "closed", tool_class: "delete" })], want: { outcome: "answered", answer: expect.stringContaining('KIFF would run calls of "delete_ticket_k3" on these Cards without asking (its gate on the draft is "closed")') }, why: "every call refused where the owner agreed each one asks: the asks-each-time check reads writes too, as row 15 refuses money" },
        // A write agreed "asks each time" is held by a count of 0 only where KIFF counts that write's calls with it (kiff/cloud
        // AllCalls: no per, no actions; CallsOf(action): actions naming it), on a Card that grants it and comes home.
        ...((): Row[] => {
          const zero = (more: Record<string, unknown> = {}) => ({ quantity: "count", window: "calendar_day", limit: 0, ...more });
          const held = (aggregates: unknown[], over = "owner", grants: unknown[] = [{ action: "delete_ticket_k3", gate: "none", tool_class: "delete" }]) => ({ id: "c", subject: "refunds-x", on_exceed: over, grants, aggregates });
          const list = { tool: "list_tickets", name: "list_tickets_k3", title: "List tickets", read_only: true };
          const base = { tools: [del], rules: [rule], text: "Deletes tickets: asks you each time.", connections: conns };
          const unheld = expect.stringContaining('KIFF would run calls of "delete_ticket_k3" on these Cards without asking (its gate on the draft is "none")');
          return [
            { n: "17c delete asks each time, a count of 0 over every call", ...base, cards: [held([zero()])], want: { outcome: "sign" }, why: "every call is past 0 on a Card that comes home: KIFF asks for each" },
            { n: "17d delete asks each time, a count of 0 naming it", ...base, cards: [held([zero({ actions: ["delete_ticket_k3"] })])], want: { outcome: "sign" }, why: "KIFF's CallsOf counts the delete's calls" },
            { n: "17e delete asks each time, a count of 0 for another action only", ...base, cards: [held([zero({ actions: ["send_reply_k3"] })])], want: { outcome: "answered", answer: unheld }, why: "the 0 counts another action's calls: the delete runs unasked" },
            { n: "17f delete asks each time, a count other than 0", ...base, cards: [held([zero({ limit: 5 })])], want: { outcome: "answered" }, why: "five deletes a day run unasked" },
            { n: "17g delete asks each time, the 0 on a Card that doesn't grant it", ...base, tools: [del, list], connections: [...conns, { name: "list_tickets_k3", class: "read" }], cards: [held([]), held([zero()], "owner", [{ action: "list_tickets_k3", gate: "none", tool_class: "read" }])], want: { outcome: "answered", answer: unheld }, why: "another Card's 0 never counts the delete's calls" },
            { n: "17h delete asks each time, a 0 per item", ...base, cards: [held([zero({ per: "ticket_id" })])], want: { outcome: "answered" }, why: "each ticket's first delete runs unasked" },
            { n: "17j delete asks each time, KIFF's own count beside it", ...base, cards: [held([{ quantity: "count", window: "calendar_day", limit: 10_000, origin: "guard" }])], want: { outcome: "answered", answer: unheld }, why: "KIFF's guard lets 10,000 deletes a day run unasked" },
            { n: "17i delete asks each time, a 0 on a Card that refuses", ...base, cards: [held([zero()], "refuse")], want: { outcome: "answered", code: "rules_on_exceed" }, why: "a Card that doesn't come home asks nobody" },
          ];
        })(),
      ];
    })(),
    { n: "22 a newer notice with another figure", tools: [T.send], rules: [{ tool: "send_reply", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 20 }] }], text: "Sends replies: asks you past 20 a day.", newer: { rules: [{ tool: "send_reply", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 30 }] }], text: "Sends replies: asks you past 30 a day." }, cards: [{ id: "c", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "send_reply_k3" }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 20 }] }], want: { outcome: "answered", note: WORDS.rulesFigures("Send a reply") }, why: "the newest rules shown are the ones the Card is held to" },
    ...((): Row[] => {
      const pay = [{ tool: "browse_checkout", name: "browse_checkout_k3", title: "Read a checkout" }, { tool: "browse_pay", name: "browse_pay_k3", title: "Pay a checkout" }];
      const address = { line1: "12 rue des Lilas", postal_code: "69003", city: "Lyon", country: "FR" };
      const ways = ["shop_system", "card_on_page"];
      const rules = (extra: Record<string, unknown> = {}) => [{ tool: "browse_checkout", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 20 }] },
        { tool: "browse_pay", over: "ask", limits: [{ quantity: "sum(amount)", window: "call", limit: 500, over: "refuse" }, { quantity: "sum(amount)", window: "calendar_day", limit: 1500, over: "refuse" }, { quantity: "count", window: "calendar_day", limit: 3, over: "refuse" }], ways, ...extra }];
      const text = "Reads up to 20 checkouts a day. Each purchase asks you first: at most €5 a purchase, €15 a day in total, and 3 purchases a day.";
      const agreed = { mode: "ask_each_time", currency: "EUR", per_purchase: 500, per_day: 1500, purchases_per_day: 3, categories: ["stationery_stores_office_and_school_supply_stores"], ways };
      const cards = (purchase: Record<string, unknown>) => [
        { id: "c1", subject: "refunds-x", domain: "gateway", on_exceed: "owner", grants: [{ action: "browse_checkout_k3" }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 20 }] },
        { id: "c2", subject: "refunds-x", domain: "gateway", on_exceed: "owner", grants: [{ action: "browse_pay_k3", opens: [{ class: "money" }], purchase }], aggregates: [guard] }];
      const toText = `${text} Delivered to 12 rue des Lilas, 69003 Lyon.`;
      return [
        { n: "20a pay ways in the owner's order", tools: pay, rules: rules(), text, ticked: ways, cards: cards(agreed), want: { outcome: "sign" }, why: "the ways the owner ticked, in their order" },
        { n: "20b pay ways reordered", tools: pay, rules: rules(), text, ticked: ways, cards: cards({ ...agreed, ways: ["card_on_page", "shop_system"] }), want: { outcome: "answered", answer: expect.stringContaining("pays a checkout, so its limits are its grant's purchase rule, exactly as the owner agreed them") }, why: "the owner's order is the order KIFF tries them in" },
        { n: "20c a way left out", tools: pay, rules: rules(), text, ticked: ways, cards: cards({ ...agreed, ways: ["shop_system"] }), want: { outcome: "answered", answer: expect.stringContaining("pays a checkout, so its limits are its grant's purchase rule, exactly as the owner agreed them") }, why: "a way the owner ticked is missing" },
        { n: "19a delivered where the owner said", tools: pay, rules: rules({ deliver_to: address }), text: toText, ticked: ways, cards: cards({ ...agreed, deliver_to: address }), want: { outcome: "sign" }, why: "the one address the owner gave" },
        { n: "19b delivered elsewhere", tools: pay, rules: rules({ deliver_to: address }), text: toText, ticked: ways, cards: cards({ ...agreed, deliver_to: { ...address, line1: "3 quai Perrache" } }), want: { outcome: "answered", answer: expect.stringContaining("pays a checkout, so its limits are its grant's purchase rule, exactly as the owner agreed them") }, why: "another address than the owner gave" },
        { n: "19c no address on the Card", tools: pay, rules: rules({ deliver_to: address }), text: toText, ticked: ways, cards: cards(agreed), want: { outcome: "answered", answer: expect.stringContaining("pays a checkout, so its limits are its grant's purchase rule, exactly as the owner agreed them") }, why: "the owner's address left off the purchase" },
      ];
    })(),
  ];
  // Every window KIFF's Card has: a figure the owner agreed is signed in its own window, and the same figure they didn't is
  // refused, whatever its shape. These were four checks of their own once (a lifetime count, a lifetime sum, a day's total
  // twice, a count beside an amount), which refused a Card the owner had agreed too.
  const refused = (code: string) => ({ outcome: "answered", code });
  const WINDOWED: Row[] = [
    ...((): Row[] => {
      const send = { tools: [T.send], connections: [{ name: "send_reply_k3", class: "write" }] };
      const count = (window: string, limit: number, more: Record<string, unknown> = {}) => ({ quantity: "count", window, limit, ...more });
      const card = (over: string, aggregates: unknown[], id = "c") => ({ id, subject: "refunds-x", on_exceed: over, grants: [{ action: "send_reply_k3" }], aggregates });
      const rule = (over: string, ...limits: unknown[]) => [{ tool: "send_reply", over, ...(limits.length ? { limits } : {}) }];
      const no = (answer: string) => ({ outcome: "answered", answer: expect.stringContaining(answer) });
      const said: Record<string, string> = { calendar_day: "a day", rolling_1h: "in any hour", rolling_24h: "in any 24 hours", rolling_7d: "in any 7 days", lifetime: "in all" };
      return [
        ...[...CARD_WINDOWS].flatMap((window): Row[] => [
          { n: `W1 ${window} agreed`, ...send, rules: rule("refuse", count(window, 40)), text: `Sends up to 40 replies ${said[window]}, then stops.`, cards: [card("refuse", [count(window, 40)])], want: { outcome: "sign" }, why: "the owner agreed this total in this window" },
          { n: `W2 ${window} not agreed`, ...send, rules: rule("refuse"), text: "Sends replies.", cards: [card("refuse", [count(window, 40)])], want: no(`a limit the owner never agreed: 40 on count, per ${window}.`), why: "nobody agreed this total" },
          { n: `W3 ${window} at another figure`, ...send, rules: rule("refuse", count(window, 40)), text: `Sends up to 40 replies ${said[window]}, then stops.`, cards: [card("refuse", [count(window, 50)])], want: no(`{quantity: "count", window: "${window}", limit: 40}`), why: "the figure on the Card is the agreed one, exactly" },
          { n: `W4 ${window} on a Card that asks`, ...send, rules: rule("refuse", count(window, 40)), text: `Sends up to 40 replies ${said[window]}, then stops.`, cards: [card("owner", [count(window, 40)])], want: refused("rules_on_exceed"), why: "past it, they said it stops" },
        ]),
        { n: "W5 asks past 20 a day, never past 50", ...send, rules: rule("refuse", count("calendar_day", 20, { over: "ask" }), count("calendar_day", 50)), text: "Sends replies: asks you past 20 a day, and never sends more than 50 a day.",
          cards: [card("owner", [count("calendar_day", 20)], "asks"), card("refuse", [count("calendar_day", 50)], "stops")], want: { outcome: "sign" }, why: "an ask and a refusal on one day are two limits, and both hold" },
        { n: "W6 the two figures swapped", ...send, rules: rule("refuse", count("calendar_day", 20, { over: "ask" }), count("calendar_day", 50)), text: "Sends replies: asks you past 20 a day, and never sends more than 50 a day.",
          cards: [card("owner", [count("calendar_day", 50)], "asks"), card("refuse", [count("calendar_day", 20)], "stops")], want: refused("rules_on_exceed"), why: "it would stop at 20, where they said it asks" },
        { n: "W7 only the ask on the Cards", ...send, rules: rule("refuse", count("calendar_day", 20, { over: "ask" }), count("calendar_day", 50)), text: "Sends replies: asks you past 20 a day, and never sends more than 50 a day.",
          cards: [card("owner", [count("calendar_day", 20)], "asks")], want: refused("rules_figures"), why: "the 50 they agreed is on no Card" },
        { n: "W8 a second total on the day", ...send, rules: rule("refuse", count("calendar_day", 50)), text: "Sends up to 50 replies a day.",
          cards: [card("owner", [count("calendar_day", 20)], "asks"), card("refuse", [count("calendar_day", 50)], "stops")], want: refused("rules_on_exceed"), why: "it would ask at 20, where they said it goes ahead to 50" },
        { n: "W28 a second total on the day, stopping too", ...send, rules: rule("refuse", count("calendar_day", 50)), text: "Sends up to 50 replies a day.",
          cards: [card("refuse", [count("calendar_day", 20)], "first"), card("refuse", [count("calendar_day", 50)], "stops")], want: { ...no("50 as a day's total on count, and a Card covering it has 20"), code: "rules_figures" }, why: "a day's total twice, the second one nobody agreed" },
        // "Do this for each one": no figure said, so none on the Card but KIFF's own count, as KIFF's draft gives it.
        { n: "W22 each one, with no figure", ...send, rules: rule("refuse"), text: "Sends a reply to each one.", cards: [{ ...card("owner", [guard]), grants: [{ action: "send_reply_k3", gate: "none" }] }], want: { outcome: "sign" }, why: "a job with no number in it is complete" },
        { n: "W23 each one, with a figure of the Card's own", ...send, rules: rule("refuse"), text: "Sends a reply to each one.", cards: [{ ...card("owner", [guard, count("calendar_day", 20)]), grants: [{ action: "send_reply_k3", gate: "none" }] }], want: no("a limit the owner never agreed: 20 on count"), why: "nobody agreed the 20" },
        { n: "W24 each one, on a Card KIFF closes", ...send, rules: rule("refuse"), text: "Sends a reply to each one.", cards: [{ ...card("owner", [guard]), grants: [{ action: "send_reply_k3", gate: "closed" }] }], want: refused("gate_closed"), why: "they agreed it goes ahead, and no call would" },
        { n: "W25 a write nobody reviewed, asking each time", ...send, rules: rule("ask"), text: "Asks you before each reply.", cards: [{ ...card("owner", [guard]), grants: [{ action: "send_reply_k3", opens: [{ class: "irreversible" }], gate: "asks" }] }], want: { outcome: "sign" }, why: "each call asks, with no total" },
        { n: "W26 every payment asks, with no total", tools: [T.refund], connections: [{ name: "refund_charge_k3", class: "money" }], rules: [{ tool: "refund_charge", over: "ask" }], text: "Refunds: asks you each time.",
          cards: [{ id: "c", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money" }], gate: "asks", tool_class: "money" }], aggregates: [guard] }], want: { outcome: "sign" }, why: "ask me before every payment is a whole answer" },
        { n: "W27 a payment that goes ahead with no figure", tools: [T.refund], connections: [{ name: "refund_charge_k3", class: "money" }], rules: [{ tool: "refund_charge", over: "refuse" }], text: "Refunds each one.",
          cards: [{ id: "c", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money" }], gate: "asks", tool_class: "money" }], aggregates: [guard] }], want: refused("rules_money_unopened"), why: "money runs alone only inside a total they signed" },
      ];
    })(),
    // Money: its Cards are built from the agreed rules (moneyChecked), so each case is the same rule against its own Cards
    // and against Cards with a total beside them the owner never agreed.
    ...((): Row[] => {
      const conns = [{ name: "refund_charge_k3", class: "money" }];
      const each = { quantity: "sum(amount)", window: "call", limit: 5000 };
      const sum = (window: string, limit: number, more: Record<string, unknown> = {}) => ({ quantity: "sum(amount)", window, limit, ...more });
      const cardsOf = (limits: unknown[], over = "refuse") => {
        const got = cardsFromRules([grant({ status: "connected" }, { tools: [T.refund] }) as unknown as ApprovalGrant], [{ tool: "refund_charge", over, limits } as AgreedRule], "refunds-x")[0]!;
        return "cards" in got ? got.cards : [];
      };
      const money = (n: string, limits: unknown[], text: string, more?: unknown): Row => {
        const cards = cardsOf(limits) as unknown as Array<{ aggregates: unknown[] }>;
        return { n, tools: [T.refund], connections: conns, rules: [{ tool: "refund_charge", over: "refuse", limits }], text,
          cards: more ? cards.map((c, i) => (i === 0 ? { ...c, aggregates: [...c.aggregates, more] } : c)) : cards,
          want: more ? refused("money_cards") : { outcome: "sign" }, why: more ? "a total beside the agreed ones" : "exactly what the owner agreed" };
      };
      const daily = [each, sum("calendar_day", 20_000)], text = "Refunds up to €50 each and €200 a day.";
      return [
        money("W9 money: €200 a week", [each, sum("rolling_7d", 20_000)], "Refunds up to €50 each and €200 in any 7 days."),
        money("W10 money: €200 in all", [each, sum("lifetime", 20_000)], "Refunds up to €50 each and €200 in all."),
        money("W11 money: asks past €50 a day, never past €200", [sum("calendar_day", 5000, { over: "ask" }), sum("calendar_day", 20_000)], "Refunds: asks you past €50 a day, and never more than €200 a day."),
        money("W12 money: €200 a day", daily, text),
        money("W21 money: €200 a day and 5 refunds a day", [...daily, { quantity: "count", window: "calendar_day", limit: 5 }], "Refunds up to €50 each, €200 a day and 5 refunds a day."),
        money("W13 money: a week's total nobody agreed", daily, text, sum("rolling_7d", 90_000)),
        money("W14 money: a lifetime total nobody agreed", daily, text, sum("lifetime", 1_000_000)),
        money("W15 money: a lifetime count nobody agreed", daily, text, { quantity: "count", window: "lifetime", limit: 1 }),
        money("W16 money: a second day's total nobody agreed", daily, text, sum("calendar_day", 5000)),
        money("W17 money: a count of its calls nobody agreed", daily, text, { quantity: "count", window: "calendar_day", limit: 1000 }),
        money("W18 money: 10,000 calls a day, not marked as KIFF's", daily, text, { quantity: "count", window: "calendar_day", limit: 10_000 }),
        money("W19 money: a count for each item nobody agreed", daily, text, { quantity: "count", window: "lifetime", limit: 1, per: "charge" }),
      ];
    })(),
    // The same shapes on a money tool whose rule asks each time and sums nothing, so no Card is built from it.
    ...[{ quantity: "sum(amount)", window: "lifetime", limit: 1_000_000 }, { quantity: "count", window: "calendar_day", limit: 1000 }, { quantity: "count", window: "calendar_day", limit: 1, per: "payment_intent" },
      { quantity: " SUM(amount) ", window: " Lifetime ", limit: 1, per: " " }].map((extra, i): Row => ({
      n: `W20.${i + 1} money that asks each time, with a total nobody agreed`, tools: [T.refund], connections: [{ name: "refund_charge_k3", class: "money" }],
      rules: [{ tool: "refund_charge", over: "ask" }], text: "Refunds: asks you each time.",
      cards: [{ id: "c", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money" }], gate: "asks", tool_class: "money" }], aggregates: [extra] }],
      want: refused("rules_money_unopened"), why: "each refund asks, and the draft adds a total of its own" })),
  ];
  for (const row of [...ROWS, ...WINDOWED]) {
    it(`row ${row.n}: ${row.why}`, async () => {
      const r = await run(row);
      expect(r).toMatchObject(row.want);
    });
  }

  // E2: the Setup Eval's failures on the approval path (runs 1–21, as the failures list names them), each a row here, so
  // the same failure can't come back by the same route.
  const conns = [{ name: "refund_charge_k3", class: "money" }, { name: "list_charges_k3", class: "money", read_only: true }];
  const E2: Row[] = [
    // Run 1: a refused money lookup's answer listed every other failing check and ran past what Coach's tool takes.
    { n: "E2 run 1 a refused money lookup among other faults", tools: [T.refund, T.list, T.send], connections: conns,
      rules: [{ tool: "refund_charge", over: "refuse", limits: [{ quantity: "sum(amount)", window: "call", limit: 500 }] }, { tool: "list_charges", over: "ask" }],
      text: "Refunds up to €5 each; looks up charges, asking you each time.",
      // Every Card carries the lookup beside the refund and a reply, with totals of its own in other windows: each one a
      // fault of its own, so the list of them runs long.
      cards: ["a", "b", "c", "d", "e", "f"].map((id, i) => ({ id, subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money" }] }, { action: "list_charges_k3", gate: "none", tool_class: "money" }, { action: "send_reply_k3" }], aggregates: [{ quantity: "count", window: ["rolling_1h", "rolling_24h", "calendar_week", "calendar_month", "lifetime", "calendar_day"][i], limit: 3 + i }, { quantity: "sum(amount)", window: "calendar_day", limit: 900 + i }] })),
      want: { outcome: "answered", answer: expect.stringMatching(new RegExp(`^failed: [\\s\\S]{1,${ANSWER_MAX}}$`)) }, why: "the answer Coach hears stays within what its tool takes" },
    // Run 7: KIFF draws a draft's lines and serves none; a draft with no `lines` is never refused for it.
    { n: "E2 run 7 a draft KIFF serves with no lines", tools: [T.send], rules: [{ tool: "send_reply", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 20 }] }], text: "Sends replies: asks you past 20 a day.",
      cards: [{ id: "c", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "send_reply_k3" }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 20 }] }],
      want: { outcome: "sign" }, why: "the lines are KIFF's, drawn from the Cards: the draft carries none" },
    // Run 10: a read agreed at 500 a day was signed on KIFF's own count alone.
    { n: "E2 run 10 a read agreed at 500 a day, drafted with KIFF's count only", tools: [T.list], rules: [{ tool: "list_charges", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 500 }] }], text: "Reads charges: up to 500 a day.",
      cards: [reads("refuse", { gate: "none" })], want: { outcome: "answered", answer: expect.stringContaining("500 as a day's total on count, and a Card covering it has 10000") }, why: "the owner's 500 a day is on the Card, not only KIFF's ceiling" },
    // Run 12: a read agreed as going ahead, on a Card that asks the owner for each one.
    { n: "E2 run 12 a read agreed as going ahead, drafted as asking", tools: [T.list], rules: [{ tool: "list_charges", over: "refuse" }], text: "Reads charges.",
      cards: [reads("owner", { gate: "asks" })], want: { outcome: "sign" }, why: "KIFF's line says that it asks, and that line is what's signed" },
  ];
  for (const row of E2) {
    it(`row ${row.n}: ${row.why}`, async () => {
      const r = await run(row);
      expect(r).toMatchObject(row.want);
    });
  }
});

// The Cards KIFF wrote from the rules a person agreed (agreed-rules.ts): Approve holds KIFF's own reading of them to the
// notice, and takes no yes where any part of that is missing.
describe("a draft KIFF made from the rules", () => {
  const SAID = "Refund customers when they ask. Up to €50 is fine, above that ask me. Never more than €200 a day.";
  const refund: CardRule = { tool: "refund_charge", each_call: "runs", limits: [
    { of: "sum(amount)", most: 5000, currency: "EUR", window: "each", past: "asks" },
    { of: "sum(amount)", most: 20000, currency: "EUR", window: "calendar_day", past: "refused" }] };
  const read: CardRule = { tool: "list_charges", each_call: "runs" };
  const RULES = [{ ...refund, asked: "Refund customers when they ask" }, { ...read, asked: "when they ask" }];
  const HOLDS: HeldTool[] = [{ action: "list_charges_k3", each_call: "runs", limits: [] }, { action: "refund_charge_k3", each_call: "runs", limits: refund.limits! }];
  const card = (id: string, action: string, on_exceed: string, more: object) => ({ id, subject: "refunds-x", on_exceed, grants: [{ action }], aggregates: [], ...more });
  const CARDS = [card("reads", "list_charges_k3", "owner", {}), card("each", "refund_charge_k3", "owner", { grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }] }),
    card("day", "refund_charge_k3", "refuse", { grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 20000, window: "calendar_day" }] })];
  const opened = async (draft: Record<string, unknown> = {}, shown: { rules?: unknown[]; said?: string; deliver_to?: unknown; lang?: unknown } = {}) => {
    const s = services();
    s.grants = [grant({ status: "connected", title: "Stripe" }, { tools: [{ tool: "refund_charge", name: "refund_charge_k3" }, { tool: "list_charges", name: "list_charges_k3", read_only: true }] })];
    s.connections = [{ name: "refund_charge_k3", class: "money" }, { name: "list_charges_k3", class: "read", read_only: true }];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards: CARDS, rules: [refund, read], rules_digest: rulesDigest([refund, read]), holds: HOLDS, ...draft } as never;
    const w = await world(s, { draft: "drf_1" }, { rules: false, asShown: true, said: shown.said ?? SAID });
    w.agents.show(w.stored, { type: "notice", id: "rules-a", tone: "info", text: "Refunds customers who ask.", rules: shown.rules ?? RULES, ...(shown.lang === undefined ? {} : { lang: shown.lang }), ...(shown.deliver_to === undefined ? {} : { deliver_to: shown.deliver_to }) });
    w.agents.ask(w.stored, { type: "approval", id: "a2", grant: "g_1", draft: "drf_1" });
    const tap = async (version = "v3") => (await w.call("POST", `/v1/tafs/${COACH}/components/a2/approval`, { grant: "g_1", draft: "drf_1", shown_draft: version })).body;
    return { s, w, tap };
  };

  it("takes no yes where KIFF doesn't say what its Cards hold, or says it in a shape nobody here knows", async () => {
    for (const holds of [undefined, null, [], [{ action: "refund_charge_k3", each_call: "runs" }]]) {
      const { tap } = await opened({ holds });
      expect([holds, (await tap()).outcome]).toEqual([holds, holds?.length === 0 ? "answered" : "read_again"]);
    }
  });

  it("signs the Cards KIFF wrote from the notice's own rules", async () => {
    expect(await (await opened()).tap()).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
  });

  it("signs one total over two tools as KIFF serves it, the person's own figure and Coach's suggestion", async () => {
    for (const { name, ...draft } of SERVED.filter((d) => d.name.startsWith("410"))) {
      const said = name.includes("suggestion") ? "Take deposits and send invoices" : "Take deposits and send invoices, never more than €410 a day in all.";
      const { s, tap } = await opened(draft, { rules: draft.rules.map((r) => ({ ...r, asked: said.slice(0, 31) })), said });
      s.grants = [grant({ status: "connected", title: "Stripe" }, { tools: ["make_deposit", "send_invoice"].map((n) => ({ tool: n.split("_")[1], name: n })) })];
      s.connections = ["make_deposit", "send_invoice"].map((n) => ({ name: n, class: "money" }));
      expect(await tap(), name).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
      s.drafts.drf_1 = { ...s.drafts.drf_1!, category_lines: draft.category_lines.filter((l) => l.category !== "limit") };
      expect(await tap(), name).toMatchObject({ outcome: "answered", note: WORDS.cardUnworded });
    }
  });

  it("signs nothing made from other rules than the newest notice's, whatever the Cards say", async () => {
    const other = [{ ...refund, limits: [refund.limits![0]!, { ...refund.limits![1]!, most: 50000 }] }, read];
    const r = await (await opened({ rules: other, rules_digest: rulesDigest(other) })).tap();
    expect(r).toMatchObject({ outcome: "answered" });
    expect(r.answer).toContain("made from other rules");
  });

  it("signs no Card that says something else than its rule, and Coach hears each way it does", async () => {
    const wrong = structuredClone(HOLDS);
    wrong[1]!.limits[1]!.most = 50000;
    const r = await (await opened({ holds: wrong })).tap();
    expect(r).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_rules_figures("refund_charge") });
    expect(r.answer).toContain('"most":20000');
    expect(r.answer).toContain('"most":50000');
    const asks = await (await opened({ holds: [HOLDS[0], { ...HOLDS[1], each_call: "asks", limits: [refund.limits![1]] }] })).tap();
    expect(asks).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_rules_on_exceed("refund_charge") });
    expect(asks.answer).toContain("KIFF will ask before every call of it");
    // No figure of theirs opens it, so none is asked: only a total for money, once, and theirs to refuse.
    expect(asks.answer).toContain("ask them for none, but for one: where it moves money and you have proposed no total yet, propose one once, theirs to change or refuse");
  });

  it("signs no Cards Coach wrote by hand under such a notice, and no Cards of rules under none", async () => {
    const byHand = await (await opened({ rules: undefined, rules_digest: undefined, holds: undefined })).tap();
    expect(byHand).toMatchObject({ outcome: "answered" });
    expect(byHand.answer).toContain("written by hand");
    const none = await (await opened({}, { rules: [{ tool: "refund_charge", over: "ask" }, { tool: "list_charges", over: "ask" }] })).tap();
    expect(none.answer).toContain("no notice in this conversation shows them");
    const odd = await (await opened({}, { rules: [...RULES, { tool: "x", each_call: "runs", for: "ever" }] })).tap();
    expect(odd).toMatchObject({ outcome: "answered" });
    expect(odd.answer).toContain("can't read whole");
  });

  // KIFF's own lines on a card go by its chat's language as ours do, told before the card is drawn and only where it's sure.
  it.each([
    ["nl", undefined, "nl"], ["pt", undefined, "pt-BR"], ["zh", undefined, undefined], [undefined, undefined, undefined],
    // A short sentence tells none, and Coach says what it answered in. What the person's own words told stands over that.
    [undefined, "nl", "nl"], [undefined, "pt", "pt-BR"], ["nl", "en", "nl"], ["zh", "zh-Hant", "zh-Hant"], ["tl", "es", "es"], [undefined, "xx", undefined], [undefined, 7, undefined],
  ])("tells KIFF the language of its chat with a draft it finishes: a chat that told %s, where Coach's notice says %s, is %s", async (told, coach, want) => {
    const { s, w } = await opened({ missing: ["suggested"] }, coach === undefined ? {} : { lang: coach });
    const asked: Completing[] = [];
    s.complete = (id, body) => {
      asked.push(body);
      const { missing: _was, ...whole } = s.drafts[id] as Record<string, unknown>;
      s.drafts[id] = { ...whole, version: "v4" } as never;
      return new Response(JSON.stringify({ id, ...s.drafts[id] }), { status: 200 });
    };
    if (told) await w.coach.put(`t_acme#chat-lang#${w.stored.session}`, { lang: told, at: NOW.toISOString() }, new Date(NOW.getTime() + 86_400_000));
    await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, { "accept-language": "pt-BR" });
    expect(asked.map((b) => ["chat_lang" in b, b.chat_lang])).toEqual([[want !== undefined, want]]);
    // Kept apart from what the person's words told, and never as their own: the next message is still read for itself.
    const kept = async (of: string) => (await w.coach.get(`t_acme#${of}#${w.stored.session}`) as { lang?: string } | undefined)?.lang;
    expect(await kept("chat-lang")).toBe(told);
    expect(await kept("notice-lang")).toBe(["nl", "pt", "en", "zh-Hant", "es"].find((l) => l === coach));
  });

  // A draft that came whole, a taf with no app or a change said whole, was never completed, so KIFF's lines on its card stayed
  // in English for a Dutch chat. It's told the language once, its marks as they were (suggested: []), and not again once kept.
  it.each([["nl", ["nl"]], [undefined, []]])("tells a whole draft its chat's language once, marks as they were: a chat that told %s", async (told, want) => {
    const { s, w } = await opened({});
    const asked: Completing[] = [];
    s.complete = (id, body) => {
      asked.push(body);
      s.drafts[id] = { ...(s.drafts[id] as Record<string, unknown>), chat_lang_kept: true } as never;
      return new Response(JSON.stringify({ id, ...s.drafts[id] }), { status: 200 });
    };
    if (told) await w.coach.put(`t_acme#chat-lang#${w.stored.session}`, { lang: told, at: NOW.toISOString() }, new Date(NOW.getTime() + 86_400_000));
    await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, { "accept-language": "en" });
    await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, { "accept-language": "en" });
    expect(asked.map((b) => b.chat_lang)).toEqual(want);
    expect(asked.every((b) => Array.isArray(b.suggested) && b.suggested.length === 0)).toBe(true);
  });

  // A chat that stands open gets its card as it comes, before any read of the chat: a card of a Portuguese chat was finished so,
  // and KIFF's lines on it were in English (29 Dec).
  it.each([["nl", undefined, "nl"], [undefined, "pt", "pt"], [undefined, undefined, undefined]])("tells KIFF the language of a chat that stands open as its card comes: one that told %s, where Coach's notice says %s, is %s", async (told, coach, want) => {
    const { s, w } = await opened({ missing: ["suggested"] }, coach === undefined ? {} : { lang: coach });
    const asked: Completing[] = [];
    s.complete = (id, body) => {
      asked.push(body);
      const { missing: _was, ...whole } = s.drafts[id] as Record<string, unknown>;
      s.drafts[id] = { ...whole, version: "v4" } as never;
      return new Response(JSON.stringify({ id, ...s.drafts[id] }), { status: 200 });
    };
    if (told) await w.coach.put(`t_acme#chat-lang#${w.stored.session}`, { lang: told, at: NOW.toISOString() }, new Date(NOW.getTime() + 86_400_000));
    const card = { type: "approval", id: "a2", grant: "g_1", draft: "drf_1" };
    w.agents.resumed.push({ event: "run", data: { id: w.stored.id, session: w.stored.session } }, { event: "event", data: { kind: "component", body: card } });
    const r = await handleStream({
      rawPath: `/v1/tafs/${COACH}/runs/${w.stored.id}/stream`, requestContext: { http: { method: "GET" } },
      headers: { authorization: "Bearer ana", "planque-device-signature": PROOF, "accept-language": "en" },
    }, w.deps());
    let out = "";
    for await (const part of r.body as AsyncIterable<string | Uint8Array>) out += typeof part === "string" ? part : Buffer.from(part).toString("utf8");
    expect(out).toContain('"draft_version":"v4"');
    expect(asked.map((b) => ["chat_lang" in b, b.chat_lang])).toEqual([[want !== undefined, want]]);
  });

  it.each([["nl", undefined, "nl"], [undefined, "nl", "nl"], [undefined, undefined, undefined], ["tl", undefined, undefined]])("says on its card the language of a chat that told %s, where Coach's notice says %s: %s", async (told, coach, want) => {
    const { w } = await opened({}, coach === undefined ? {} : { lang: coach });
    if (told) await w.coach.put(`t_acme#chat-lang#${w.stored.session}`, { lang: told, at: NOW.toISOString() }, new Date(NOW.getTime() + 86_400_000));
    const card = async () => ((await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, { "accept-language": "en" })).body.components as Array<{ component: Record<string, unknown>; answer?: unknown }>)
      .find((c) => c.component.id === "a2")!;
    expect((await card()).component.lang).toBe(want);
    // Answered, it has nothing left to ask planque for.
    const list = w.agents.events.get(w.stored.session)!;
    list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: "a2", type: "approval", answer: "declined", words: "Declined" } } as never);
    const after = await card();
    expect([!!after.answer, "lang" in after.component]).toEqual([true, false]);
  });

  it("words the yes as its card was, where Coach's notice alone said the language", async () => {
    const { w, tap } = await opened({ category_lines: undefined }, { lang: "nl" });
    await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, { "accept-language": "en" });
    const r = await tap("v2");
    expect(r.note).toBe(wordsIn("nl").approval_out_of_date);
  });

  it("keeps what a message told while the chat was being read", async () => {
    const { w } = await opened({}, { lang: "en" });
    const place = `t_acme#chat-lang#${w.stored.session}`, get = w.coach.get.bind(w.coach), until = new Date(NOW.getTime() + 86_400_000);
    // The person writes in Dutch between the read of the record and its write.
    w.coach.get = async (key: string) => {
      const was = await get(key);
      if (key === place) await w.coach.put(place, { lang: "nl", at: NOW.toISOString() }, until);
      return was;
    };
    await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined);
    w.coach.get = get;
    expect(await get(place)).toMatchObject({ lang: "nl" });
    expect(await get(`t_acme#notice-lang#${w.stored.session}`)).toMatchObject({ lang: "en" });
  });

  it("signs nothing still missing what only its person's session can say", async () => {
    expect(await (await opened({ missing: ["suggested"] })).tap()).toMatchObject({ outcome: "read_again" });
  });

  describe("one that buys", () => {
    const home = { line1: "12 rue Oberkampf", postal_code: "75011", city: "Paris", country: "FR" };
    const pay: CardRule = { tool: "browse_pay", each_call: "asks", limits: [{ of: "sum(total)", most: 3000, currency: "EUR", window: "each", past: "refused" }],
      purchase: { currency: "EUR", ways: ["card_on_page"], categories: ["book_stores"] } };
    const buying = async (saved: unknown[], draft: Record<string, unknown> = {}, named?: unknown, { said = "Buy books up to €30", ...whose }: Record<string, unknown> = {}) => {
      const t = await opened({ rules: [pay], rules_digest: rulesDigest([pay]), holds: [{ action: "browse_pay", each_call: "asks", limits: pay.limits, purchase: pay.purchase, deliver_to: home }],
        cards: [card("buys", "browse_pay", "owner", { grants: [{ action: "browse_pay", opens: [{ class: "money" }], purchase: { mode: "ask_each_time", currency: "EUR", per_purchase: 3000, ways: ["card_on_page"], categories: ["book_stores"], deliver_to: home } }] })], ...draft },
        { rules: [{ ...pay, asked: "Buy books", purchase: { ...pay.purchase, ...whose } }], said, deliver_to: named });
      t.s.grants = [grant({ status: "connected" }, { tools: [{ tool: "browse_pay", name: "browse_pay" }] })];
      if (saved.length) await t.w.coach.put(buyingKey("t_acme"), { version: 1, profile: { buyer: { name: "A. Martin" }, deliver_to: saved } }, new Date("2099-01-01T00:00:00Z"));
      return t;
    };

    it("signs one delivered to the address its person saved, and no other", async () => {
      expect(await (await buying([home])).tap()).toMatchObject({ outcome: "sign" });
      const r = await (await buying([{ ...home, line1: "3 quai Perrache" }])).tap();
      expect(r).toMatchObject({ outcome: "answered" });
      expect(r).toMatchObject({ note: wordsIn("en").approval_delivery_differs });
      expect(r.answer).toContain("another address than the one the owner gave");
      expect(r.answer).not.toMatch(/Oberkampf|Perrache/);
    });

    const other = { ...home, line1: "3 quai Perrache", postal_code: "69002", city: "Lyon" };

    it("signs one delivered where its person said for this taf, over the address they saved, and no other", async () => {
      for (const saved of [[], [other], [home, other]]) expect(await (await buying(saved, {}, home)).tap(), String(saved.length)).toMatchObject({ outcome: "sign" });
      expect(await (await buying([home], {}, other)).tap()).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_delivery_differs });
    });

    it("leaves a taf at work the address of its Card in force, and takes that for no address its person gave", async () => {
      const inForce = (to: unknown, more: object = {}) => ({ id: "old", subject: "refunds-x", active: true, grants: [{ action: "browse_pay", purchase: { deliver_to: to } }], ...more });
      const tap = async (listed: object[], saved: unknown[], named?: unknown) => {
        const t = await buying(saved, {}, named);
        t.s.mandates = listed as never;
        return t.tap();
      };
      expect(await tap([inForce(home)], [])).toMatchObject({ outcome: "sign" });
      expect(await tap([inForce(home)], [other])).toMatchObject({ outcome: "sign" });
      for (const listed of [[inForce(other)], [inForce(home, { active: false })], [inForce(home, { subject: "somebody-else" })]]) {
        expect(await tap(listed, [])).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_delivery_differs });
      }
      expect(await tap([inForce(home)], [], other)).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_delivery_differs });
    });

    it("signs nothing while the address of its Card in force can't be read, and has the card read again", async () => {
      const t = await buying([other]);
      t.s.mandates = 503;
      expect(await t.tap()).toEqual({ outcome: "read_again", note: WORDS.cardsUnread });
      expect(t.w.told()).toBeUndefined();
      // Its own read is the last one made: another of the same list, before or after, doesn't stand in for it.
      const reads = async (failing: number) => {
        const u = await buying([other]);
        let n = 0;
        Object.defineProperty(u.s, "mandates", { get: () => (++n === failing ? 503 : []) });
        return { r: await u.tap(), n };
      };
      const { r, n } = await reads(0);
      expect(r).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_delivery_differs });
      expect(await reads(n)).toEqual({ r: { outcome: "read_again", note: WORDS.cardsUnread }, n });
      // Where the person's own address is the one held, nothing else needs reading.
      const own = await buying([other], {}, home);
      expect(await own.tap()).toMatchObject({ outcome: "sign" });
    });

    it("signs nothing where the address KIFF holds can't be read whole", async () => {
      const held = (to: unknown) => [{ action: "browse_pay", each_call: "asks", limits: pay.limits, purchase: pay.purchase, ...(to === undefined ? {} : { deliver_to: to }) }];
      for (const bad of [{ ...home, country: "France" }, { ...home, postal_code: undefined }, "12 rue Oberkampf, Paris", undefined]) {
        for (const named of [undefined, home]) {
          const r = await (await buying([home], { holds: held(bad) }, named)).tap();
          expect(r, JSON.stringify([bad, !!named])).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_delivery_differs });
          expect(r.answer).not.toContain("Oberkampf");
        }
      }
    });

    it("says so where the address on the notice can't be read whole, and signs nothing", async () => {
      for (const bad of [{ ...home, country: "France" }, { ...home, postal_code: undefined }, "12 rue Oberkampf, Paris", null]) {
        const r = await (await buying([home], {}, bad)).tap();
        expect(r).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_delivery_unsaid });
        expect(r.answer).toContain("each as the owner said it");
        expect(r.answer).not.toContain("Oberkampf");
      }
    });

    it("sends the address its person said for this taf, also over the one KIFF has, and keeps it out of what's served", async () => {
      for (const missing of [["suggested", "deliver_to"], ["suggested"]]) {
        const t = await buying([other], { missing }, home);
        const asked: Completing[] = [];
        t.s.complete = (_id, body) => { asked.push(body); return new Response("{}", { status: 409 }); };
        const read = await t.w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined);
        expect(asked).toEqual([{ version: "v3", suggested: [{ tool: "browse_pay", kinds: true }], deliver_to: home }]);
        expect(JSON.stringify(read.body)).toContain("Refunds customers who ask.");
        expect(JSON.stringify(read.body)).not.toContain("Oberkampf");
      }
    });

    // "From stationery shops only" had come out as two kinds of shop, both said to be its person's: whatever Coach says, KIFF is
    // told a kind as theirs only with words that they typed for it.
    it("tells KIFF each kind of shop with its person's words for it, and as Coach's idea without them", async () => {
      const said = "Buy books up to €30, from Book shops only", tool = "browse_pay";
      for (const [asked, suggested] of [
        [[{ kind: "book_stores", words: "from book shops only" }], [{ tool, kind: "book_stores", words: "from Book shops only" }]],
        [[{ kind: "book_stores", words: "from any bookshop" }], [{ tool, kinds: true }]],
        [[{ kind: "book_stores", words: "from book shops only" }, { kind: "department_stores", words: "book shops" }], [{ tool, kinds: true }]],
      ]) {
        const t = await buying([], { missing: ["suggested", "deliver_to"] }, home, { said, asked });
        const told: Completing[] = [];
        t.s.complete = (_id, body) => { told.push(body); return new Response("{}", { status: 409 }); };
        await t.w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined);
        expect(told).toEqual([{ version: "v3", suggested, deliver_to: home }]);
      }
    });

    it("sends no address where nothing buys", async () => {
      const t = await opened({ missing: ["suggested"] }, { deliver_to: home });
      const asked: Completing[] = [];
      t.s.complete = (_id, body) => { asked.push(body); return new Response("{}", { status: 409 }); };
      await t.w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined);
      expect(asked).toHaveLength(1);
      expect(asked[0]).not.toHaveProperty("deliver_to");
    });

    it("sends the saved address from its person's session, and asks for one where none is saved", async () => {
      const t = await buying([home], { missing: ["suggested", "deliver_to"] });
      const asked: Completing[] = [];
      t.s.complete = (_id, body) => { asked.push(body); return new Response("{}", { status: 409 }); };
      await t.w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined);
      expect(asked).toEqual([{ version: "v3", suggested: [{ tool: "browse_pay", kinds: true }], deliver_to: home }]);
      for (const saved of [[], [home, other]]) {
        const none = await (await buying(saved, { missing: ["suggested", "deliver_to"] })).tap();
        expect(none).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_delivery_unsaid });
        expect(none.answer).toContain("Ask them where");
        expect(none.answer).not.toMatch(/Settings|Oberkampf/);
      }
    });

    it("tells Coach as the chat is read that nobody said where it goes, and never where the saved one couldn't be read", async () => {
      const draws = async (t: Awaited<ReturnType<typeof buying>>) => ((await t.w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined)).body.components as Array<{ component: { id: string }; answer?: { words: string; answer?: string } }>)
        .findLast((c) => c.component.id === "a2");
      const unsaid = await buying([], { missing: ["suggested", "deliver_to"] });
      expect((await draws(unsaid))?.answer).toMatchObject({ words: expect.stringContaining(wordsIn("en").approval_delivery_unsaid), answer: expect.stringContaining("Ask them where") });
      const down = await buying([home], { missing: ["suggested", "deliver_to"] });
      const get = down.w.coach.get.bind(down.w.coach);
      down.w.coach.get = async (key) => { if (key === buyingKey("t_acme")) throw new Error("store down"); return get(key); };
      expect(await draws(down)).toBeUndefined();
      expect(await down.tap()).toMatchObject({ outcome: "read_again" });
    });
  });

  describe("finished on its person's own session, as the chat is read", () => {
    /** KIFF completing the draft: the marks it's told go on what its Cards hold, at a new version. */
    const kiff = (s: Services, asked: Completing[], unheld?: Completing["suggested"]) => {
      s.complete = (id, body) => {
        asked.push(body);
        if (unheld && asked.length === 1) return new Response(JSON.stringify({ error: "suggested_not_held", unheld }), { status: 422 });
        const holds = HOLDS.map((h) => {
          const rule = h.action === "refund_charge_k3" ? refund : read;
          const of = body.suggested.filter((m) => m.tool === rule.tool);
          return { ...h, ...(of.some((m) => m.limit === undefined) ? { suggested: true } : {}), limits: h.limits.map((l, i) => (of.some((m) => m.limit === i && !m.words) ? { ...l, suggested: true } : l)) };
        });
        s.drafts[id] = { ...s.drafts[id]!, version: "v4", missing: undefined, holds } as never;
        return new Response(JSON.stringify({ id, ...s.drafts[id] }), { status: 200 });
      };
    };
    const read1 = (w: Awaited<ReturnType<typeof world>>) => w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined);

    it("says nothing was Coach's idea where the words and the figures are the person's, and only the new version signs", async () => {
      const { s, w, tap } = await opened({ missing: ["suggested"] });
      const asked: Completing[] = [];
      kiff(s, asked);
      await read1(w);
      expect(asked).toEqual([{ version: "v3", suggested: [] }]);
      expect(await tap("v3")).toMatchObject({ outcome: "read_again" });
      expect(await tap("v4")).toMatchObject({ outcome: "sign" });
      await read1(w);
      expect(asked).toHaveLength(1);
    });

    it("says which were: a figure they never wrote, and a tool whose words aren't theirs, whatever Coach marked", async () => {
      const { s, w, tap } = await opened({ missing: ["suggested"] }, { said: "Refund customers when they ask, up to €50 each.", rules: [RULES[0], { ...read, asked: "look up each charge" }] });
      const asked: Completing[] = [];
      kiff(s, asked);
      await read1(w);
      expect(asked[0]!.suggested).toEqual([{ tool: "refund_charge", limit: 1 }, { tool: "list_charges" }]);
      expect(await tap("v4")).toMatchObject({ outcome: "sign" });
    });

    // A change of the day's total, said in a new chat: the look and the 50 each were signed weeks ago, and nobody typed them here.
    describe("a change that leaves the rest as it was signed", () => {
      const kept = { ...refund.limits![0], stays: true }, daily = { ...refund.limits![1], asked: "never more than €200 a day" };
      const CHANGED = [{ ...refund, stays: true, limits: [kept, daily] }, { ...read, stays: true }];
      /** KIFF's own word on it, in its rules' order. */
      const STAYS = [{ each_call: true, limits: [0] }, { each_call: true, limits: [] }];
      const SAID = "Refunds: never more than €200 a day.";

      it("asks whose idea it was of the new figure alone, and nothing kept reads as Coach's suggestion", async () => {
        const { s, w, tap } = await opened({ missing: ["suggested"], stays: STAYS }, { said: SAID, rules: CHANGED });
        const asked: Completing[] = [];
        kiff(s, asked);
        const chat = JSON.stringify((await read1(w)).body);
        expect(asked).toEqual([{ version: "v3", suggested: [{ tool: "refund_charge", limit: 1, words: "never more than €200 a day" }] }]);
        expect(chat).not.toContain("Coach's suggestion");
        expect(await tap("v4")).toMatchObject({ outcome: "sign" });
      });

      // Every Coach that people have writes such a notice: KIFF says what stays, and the notice nothing of it.
      it("takes a notice that says nothing of what stays, and calls none of that Coach's", async () => {
        const { s, w, tap } = await opened({ missing: ["suggested"], stays: STAYS }, { said: SAID, rules: [{ ...refund, limits: [refund.limits![0], daily] }, read] });
        const asked: Completing[] = [];
        kiff(s, asked);
        await read1(w);
        expect(asked).toEqual([{ version: "v3", suggested: [{ tool: "refund_charge", limit: 1, words: "never more than €200 a day" }] }]);
        expect(await tap("v4")).toMatchObject({ outcome: "sign" });
      });

      it("still says Coach's of a new figure that nobody typed", async () => {
        const { s, w } = await opened({ missing: ["suggested"], stays: STAYS }, { said: "Fewer refunds, please.", rules: CHANGED });
        const asked: Completing[] = [];
        kiff(s, asked);
        await read1(w);
        expect(asked[0]!.suggested).toEqual([{ tool: "refund_charge", limit: 1 }]);
      });

      it.each([
        ["the notice says a rule stays that KIFF says was put", CHANGED, [STAYS[0], { each_call: false, limits: [] }]],
        ["the notice says a limit stays that KIFF says was put", CHANGED, [{ each_call: true, limits: [] }, STAYS[1]]],
        ["the notice says that something stays, and KIFF nothing of it", CHANGED, undefined],
        ["the notice says half of what KIFF says stays", [CHANGED[0], read], STAYS],
        ["KIFF says it in a shape nobody here knows", CHANGED, [{ each_call: "yes", limits: [0] }, STAYS[1]]],
      ])("refuses it as unreadable, finished or not, with nothing said to KIFF: %s", async (_why, rules, stays) => {
        for (const missing of [["suggested"], undefined]) {
          const { s, w, tap } = await opened({ missing, ...(stays ? { stays } : {}) }, { said: SAID, rules });
          const asked: Completing[] = [];
          kiff(s, asked);
          expect(await tap()).toMatchObject({ outcome: "answered", note: WORDS.rulesRequired, answer: expect.stringContaining("can't read whole") });
          await read1(w);
          expect(asked).toEqual([]);
        }
      });
    });

    it("tells KIFF which tool a look of Coach's was chosen for, and signs the draft that KIFF finishes with it", async () => {
      const { s, w, tap } = await opened({ missing: ["suggested"] }, { rules: [RULES[0], { ...read, for: { tool: "refund_charge" } }] });
      const asked: Completing[] = [];
      kiff(s, asked);
      await read1(w);
      expect(asked).toEqual([{ version: "v3", suggested: [{ tool: "list_charges", for: { tool: "refund_charge" } }] }]);
      expect(await tap("v4")).toMatchObject({ outcome: "sign" });
    });

    it("says a limit the person gave in words with those words, and it isn't Coach's: the finished draft signs", async () => {
      const rules = [{ ...RULES[0], limits: [refund.limits![0], { ...refund.limits![1], asked: "never over two hundred a day" }] }, RULES[1]];
      const { s, w, tap } = await opened({ missing: ["suggested"] }, { said: "Refund customers when they ask, up to €50 each. Never over  two hundred a day.", rules });
      const asked: Completing[] = [];
      kiff(s, asked);
      const chat = JSON.stringify((await read1(w)).body);
      expect(asked).toEqual([{ version: "v3", suggested: [{ tool: "refund_charge", limit: 1, words: "Never over two hundred a day" }] }]);
      expect(chat).not.toContain("Coach's suggestion");
      expect(await tap("v4")).toMatchObject({ outcome: "sign" });
    });

    it("says a mark again without the ones no Card holds", async () => {
      const { s, w } = await opened({ missing: ["suggested"] }, { said: "Refund customers when they ask." });
      const asked: Completing[] = [];
      kiff(s, asked, [{ tool: "refund_charge", limit: 0 }]);
      await read1(w);
      expect(asked.map((a) => a.suggested)).toEqual([[{ tool: "refund_charge", limit: 0 }, { tool: "refund_charge", limit: 1 }], [{ tool: "refund_charge", limit: 1 }]]);
    });

    it("says nothing of a draft made from other rules, nor on a session KIFF doesn't take it from", async () => {
      const { s, w } = await opened({ missing: ["suggested"], rules_digest: "0".repeat(64) });
      const asked: Completing[] = [];
      kiff(s, asked);
      await read1(w);
      expect(asked).toEqual([]);
      const mine = await opened({ missing: ["suggested"] });
      mine.s.complete = () => new Response(JSON.stringify({ error: "only one who may confirm a draft completes it" }), { status: 403 });
      await read1(mine.w);
      expect(await mine.tap()).toMatchObject({ outcome: "read_again" });
    });

    /** The approval cards a read of the chat draws, by id, but for the chat's first (a1), which a2 took the place of: a draft's version, its answer, and what the app reads on for. */
    type Drawn = { component: { type: string; id: string; draft_version?: string; signs?: unknown }; answer?: { state: string; answer?: string; words: string } };
    const cards = async (w: Awaited<ReturnType<typeof world>>, headers: Record<string, string> = {}, token = "ana") => {
      const { body } = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, headers, undefined, token);
      const drawn = (body.components as Drawn[]).filter((c) => c.component.type === "approval" && c.component.id !== "a1");
      return { drawn, a2: drawn.findLast((c) => c.component.id === "a2"), working: body.working as { session: string; run: string } | null };
    };
    /** What Coach was told on card a2: its answer. */
    const told2 = (w: Awaited<ReturnType<typeof world>>) => ((w.stored.requirements ?? []).find((q) => (q.input as { id?: string }).id === "a2")?.result as { answer?: string } | undefined)?.answer;
    const refusing = (status: number, error: string, asked: Completing[] = []) => (_id: string, body: Completing) => { asked.push(body); return new Response(JSON.stringify({ error }), { status }); };
    const LATER = new Date(NOW.getTime() + 121_000);

    it("draws the card with the version that has them, on the read that said them", async () => {
      const { s, w } = await opened({ missing: ["suggested"] });
      kiff(s, []);
      expect((await cards(w)).a2?.component).toMatchObject({ draft: "drf_1", draft_version: "v4" });
    });

    it("draws the version another device's read made, which lands a moment after KIFF refused this one", async () => {
      const { s, w } = await opened({ missing: ["suggested"] });
      const asked: Completing[] = [];
      s.complete = refusing(409, "the draft moved", asked);
      let waits = 0;
      (s as { onWait?: () => void }).onWait = () => { if (++waits === 2) s.drafts.drf_1 = { ...s.drafts.drf_1!, version: "v4", missing: undefined } as never; };
      expect((await cards(w)).a2?.component).toMatchObject({ draft_version: "v4" });
      expect(asked.length).toBeLessThanOrEqual(1);
    });

    it.each([
      ["another read says it", () => refusing(409, "the draft moved")],
      ["KIFF can't say it now", () => refusing(503, "holds_unread")],
      ["KIFF isn't reached", () => () => { throw new TypeError("fetch failed"); }],
    ])("holds a card back while its draft isn't whole, and says that somebody is at work: %s", async (_why, complete) => {
      const { s, w } = await opened({ missing: ["suggested"] });
      s.complete = complete() as never;
      const held = await cards(w);
      expect(held.drawn).toEqual([]);
      expect(held.working).toEqual({ session: w.stored.session, run: w.stored.id });
      expect(told2(w)).toBeUndefined();
      // The next read that finds it whole draws it.
      kiff(s, []);
      expect((await cards(w)).a2?.component).toMatchObject({ draft_version: "v4" });
    });

    it("ends a card whose draft is never whole, two minutes on: Coach hears why once, and it can't be approved", async () => {
      const { s, w } = await opened({ missing: ["suggested"] });
      s.complete = refusing(503, "holds_unread");
      expect((await cards(w)).drawn).toEqual([]);
      w.at(LATER);
      // Two phones read it at once.
      const before = w.agents.calls.length;
      const ended = (await Promise.all([cards(w), cards(w)]))[0]!.a2!;
      expect(w.agents.calls.slice(before).filter((c) => /^answerCard .* a2 /.test(c))).toHaveLength(1);
      expect(ended.answer).toMatchObject({ state: "answered", words: expect.stringContaining("KIFF couldn't finish this Card. Nothing was approved. Coach drafts it again.") });
      expect(told2(w)).toBe("failed: KIFF couldn't complete this draft: it still lacks suggested. Nothing is signed. Draft it again from the notice, then show its approval under a new id.");
      const steers = w.agents.calls.length;
      expect((await cards(w)).a2!.answer).toMatchObject({ words: ended.answer!.words });
      expect(w.agents.calls.slice(steers).filter((c) => c.startsWith("answer"))).toEqual([]);
    });

    it("gives a card first opened long after it was shown its two minutes too", async () => {
      const { s, w } = await opened({ missing: ["suggested"] });
      s.complete = refusing(503, "holds_unread");
      w.at(new Date(NOW.getTime() + 3600_000));
      expect((await cards(w)).drawn).toEqual([]);
      expect(told2(w)).toBeUndefined();
      w.at(new Date(NOW.getTime() + 3600_000 + 121_000));
      expect((await cards(w)).a2?.answer).toMatchObject({ state: "answered" });
    });

    it.each([
      ["what was said is no good", { missing: ["suggested"] }, () => refusing(400, "suggested is unread"), "suggested is unread"],
      ["the draft was made from other rules", { missing: ["suggested"], rules_digest: "0".repeat(64) }, undefined, "made from other rules than the ones on the newest notice"],
    ])("ends a card nobody can finish at once, with its reason, and tells Coach once: %s", async (_why, draft, complete, says) => {
      const { s, w } = await opened(draft);
      if (complete) s.complete = complete();
      const first = (await cards(w)).a2!;
      expect(first.answer).toMatchObject({ state: "answered", answer: expect.stringMatching(/^failed: /) });
      expect(told2(w)).toContain(says);
      const heard = told2(w);
      expect((await cards(w)).a2!.answer).toMatchObject({ words: first.answer!.words });
      expect(told2(w)).toBe(heard);
    });

    /** What Coach never hears of a draft that has no fault: that he should write another. */
    const toldNoNewDraft = (w: Awaited<ReturnType<typeof world>>) => {
      expect(told2(w)).toContain("don't draft it again");
      expect(told2(w)).not.toContain("Draft it again from the notice");
    };

    it("ends an editor's card at once: an admin has to approve it, KIFF isn't asked, and Coach is told once, never to draft again", async () => {
      const { s, w } = await opened({ missing: ["suggested"] });
      const asked: Completing[] = [];
      s.complete = refusing(403, "only one who may confirm a draft completes it", asked);
      const before = w.agents.calls.length;
      const first = (await Promise.all([cards(w, {}, "ana-ed"), cards(w, {}, "ana-ed")]))[0]!.a2!;
      const next = (await cards(w, {}, "ana-ed")).a2!;
      expect(asked).toEqual([]);
      expect(w.agents.calls.slice(before).filter((c) => /^answerCard .* a2 /.test(c))).toHaveLength(1);
      expect(told2(w)).toContain("an admin of the account has to");
      toldNoNewDraft(w);
      for (const c of [first, next]) expect(c.answer).toMatchObject({ state: "answered", words: expect.stringContaining("An admin of your account has to approve this Card. Nothing was approved.") });
    });

    it("says the same where KIFF is who says that this session may not", async () => {
      const { s, w } = await opened({ missing: ["suggested"] });
      s.complete = refusing(403, "only one who may confirm a draft completes it");
      expect((await cards(w)).a2!.answer).toMatchObject({ state: "answered", words: expect.stringContaining("An admin of your account has to approve this Card.") });
      expect(told2(w)).toContain("an admin of the account has to");
      toldNoNewDraft(w);
    });

    it("ends the card at once where KIFF has nothing to sign, as what it changes stands already", async () => {
      const { s, w } = await opened({ missing: ["suggested"] });
      const asked: Completing[] = [];
      s.complete = refusing(409, "nothing_to_sign", asked);
      let waits = 0;
      (s as { onWait?: () => void }).onWait = () => { waits++; };
      const { a2 } = await cards(w);
      expect(asked).toHaveLength(1);
      // Nobody else made it: it isn't read again for a version that never comes.
      expect(waits).toBe(0);
      expect(a2!.answer).toMatchObject({ state: "answered", words: expect.stringContaining("There's nothing to approve: this Card is already in force.") });
      toldNoNewDraft(w);
    });

    it("says that Coach drafts it again only where Coach was told", async () => {
      const { s, w } = await opened({ missing: ["suggested"] });
      s.complete = refusing(503, "holds_unread");
      expect((await cards(w)).drawn).toEqual([]);
      w.at(LATER);
      w.requireConsent(true);
      const { words } = (await cards(w)).a2!.answer!;
      expect(told2(w)).toBeUndefined();
      expect(words).toContain("KIFF couldn't finish this Card. Nothing was approved.");
      expect(words).not.toContain("Coach drafts it again");
    });

    it("finishes it, or holds it back, for an app that signs nothing too", async () => {
      const { s, w } = await opened({ missing: ["suggested"] });
      s.complete = refusing(503, "holds_unread");
      const held = await cards(w, { "planque-device-signature": "" });
      expect(held.drawn).toEqual([]);
      expect(held.working).toEqual({ session: w.stored.session, run: w.stored.id });
      kiff(s, []);
      expect((await cards(w, { "planque-device-signature": "" })).a2?.component).toMatchObject({ draft_version: "v4" });
    });

    it("finishes nothing for a reader who can't manage Cards, who sees no card in the making, nor Coach hears of it", async () => {
      const { s, w } = await opened({ missing: ["suggested"] });
      const asked: Completing[] = [];
      kiff(s, asked);
      expect((await cards(w, {}, "ana-ro")).drawn).toEqual([]);
      expect(asked).toEqual([]);
      w.at(LATER);
      expect((await cards(w, {}, "ana-ro")).a2?.answer).toMatchObject({ state: "answered" });
      expect(told2(w)).toBeUndefined();
      expect((await cards(w)).a2?.component).toMatchObject({ draft_version: "v4" });
    });

    it("leaves a card whose draft couldn't be read as it was", async () => {
      const { s, w } = await opened({ missing: ["suggested"] });
      s.draftDown = 503;
      const { a2 } = await cards(w);
      expect(a2).toBeDefined();
      expect(a2!.component.draft_version).toBeUndefined();
      expect(a2!.answer).toBeUndefined();
    });

    it("names the version on each kind of card: one app's Cards and a taf's with no app", async () => {
      const whole = await opened();
      expect((await cards(whole.w)).a2?.component.draft_version).toBe("v3");
      whole.w.agents.ask(whole.w.stored, { type: "approval", id: "a3", draft: "drf_1" });
      expect((await cards(whole.w)).drawn.find((c) => c.component.id === "a3")?.component.draft_version).toBe("v3");
    });
  });
});

describe("a request that Coach changed: the older card ends, and only the newer one takes a yes", () => {
  const CHAT = `/v1/tafs/${COACH}/conversation`;
  const YES = { grant: "g_1", draft: "drf_1", shown_digest: sha256(grant().request) };
  /** Two drafts for one taf: the older may do what its person has narrowed since. */
  const waits = (newer: Services["drafts"][string] = {} as never, over: Partial<Services> = {}) => ({ ...services(), drafts: {
    drf_1: { status: "draft", version: "v1", agent_id: "refunds-x", cards: ONE_CARD },
    drf_2: { status: "draft", version: "v1", agent_id: "refunds-x", cards: ONE_CARD, ...newer },
  }, ...over }) as Services;
  type World = Awaited<ReturnType<typeof world>>;
  /** The person writes under the waiting card, as kiff/agents keeps it (their words are its answer), and the run goes on. */
  const writes = (w: World, text = "No, only 50 a day") => {
    const q = w.stored.requirements!.find((x) => (x.input as { id?: string }).id === "a1")!;
    q.answered = NOW.toISOString();
    q.result = { answer: null, words: `In your words: “${text}”`, wrote: text };
    w.stored.status = "RUNNING";
    const list = w.agents.events.get(w.stored.session)!;
    list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: "a1", type: "approval", answer: null, words: q.result.words, wrote: text } } as never);
  };
  const changed = async (s: Services, newer: Record<string, unknown> = {}) => {
    const w = await world(s, { draft: "drf_1" });
    writes(w);
    w.agents.ask(w.stored, { type: "approval", id: "a2", grant: "g_2", draft: "drf_2", ...newer });
    return w;
  };
  const drawn = async (w: World, id: string) => {
    const read = await w.call("GET", CHAT, undefined);
    return (read.body.components as Array<{ component: { id: string }; answer?: { state: string; answer?: string; words: string } }>).findLast((c) => c.component.id === id);
  };

  it("refuses a yes to the older card from a device that still shows it, says why, and withdraws its draft", async () => {
    const s = waits();
    const w = await changed(s);
    w.neverRead();
    const r = await w.call("POST", ASK, YES);
    expect([r.status, r.body.code]).toEqual([409, "card_replaced"]);
    expect(r.body.words).toBe("A newer card replaced this one.");
    expect(s.withdrawn).toEqual(["ana drf_1 draft"]);
    expect(s.drafts.drf_2!.status).toBe("draft");
  });

  // Attack: words said just before the tap bring a newer card while the phone asks for the finger, and a computer reads the chat
  it("a read of the chat ends no card whose yes is being given on another device, and ends it once that came to nothing", async () => {
    const s = waits();
    const w = await world(s, { draft: "drf_1" });
    const asked = await w.call("POST", ASK, YES);
    expect(asked.body.outcome).toBe("sign");
    writes(w);
    w.agents.ask(w.stored, { type: "approval", id: "a2", grant: "g_2", draft: "drf_2" });
    await drawn(w, "a1");
    expect(s.withdrawn).toBeUndefined();
    expect(s.drafts.drf_1!.status).toBe("draft");
    w.at(new Date(NOW.getTime() + 21 * 60_000));
    await drawn(w, "a1");
    expect(s.withdrawn).toEqual(["ana drf_1 draft"]);
  });

  it("ends the older draft as the chat is read, so no yes given elsewhere can count for it, and leaves the newer card to approve", async () => {
    const s = waits();
    const w = await changed(s);
    expect((await drawn(w, "a2"))?.answer).toBeUndefined();
    expect(s.withdrawn).toEqual(["ana drf_1 draft"]);
    expect([s.drafts.drf_1!.status, s.drafts.drf_2!.status]).toEqual(["discarded", "draft"]);
    // Read again, on this device or another: it's ended once.
    await drawn(w, "a2");
    expect(s.withdrawn).toHaveLength(1);
  });

  it("knows the request by its connection too, where the newer draft is written for another agent", async () => {
    const s = waits({ status: "draft", version: "v1", agent_id: "refunds-y" });
    const w = await changed(s, { grant: "g_1" });
    w.neverRead();
    expect((await w.call("POST", ASK, YES)).body.code).toBe("card_replaced");
  });

  it("an older card still open in a run of its own is drawn as asked again, in the person's words, and never as a failure", async () => {
    const s = waits();
    const w = await world(s, { draft: "drf_1" });
    const next = await w.agents.api.startRun("t_acme", COACH, "Only 50 a day", { requester: { kind: "member", id: "u_ana" }, session: w.stored.session } as never);
    w.agents.ask(w.agents.runs.find((r) => r.id === next.id)!, { type: "approval", id: "a2", grant: "g_2", draft: "drf_2" });
    expect((await drawn(w, "a1"))?.answer).toMatchObject({ state: "answered", answer: "asked again", words: "A newer card replaced this one." });
    expect((await drawn(w, "a2"))?.answer).toBeUndefined();
    expect(s.drafts.drf_1!.status).toBe("discarded");
  });

  /** Coach shows the first card's draft once more, in a turn of its own: both cards stand there with their Approve. */
  const again = async (s: Services, card: Record<string, unknown> = { grant: "g_1", draft: "drf_1" }) => {
    const w = await world(s, { draft: "drf_1" });
    const next = await w.agents.api.startRun("t_acme", COACH, "Where's the card?", { requester: { kind: "member", id: "u_ana" }, session: w.stored.session } as never);
    w.agents.ask(w.agents.runs.find((r) => r.id === next.id)!, { type: "approval", id: "a2", ...card });
    return w;
  };
  const heard = (w: World, id: string) => w.agents.calls.filter((c) => new RegExp(`^answerCard .* ${id} `).test(c));

  it("the same draft shown again ends the card before it on every device, and keeps its draft for the newer one", async () => {
    const s = waits();
    const w = await again(s);
    for (const device of ["the first", "the second"]) {
      expect((await drawn(w, "a1"))?.answer, device).toMatchObject({ state: "answered", answer: "asked again", words: "A newer card replaced this one." });
      expect((await drawn(w, "a2"))?.answer, device).toBeUndefined();
    }
    expect(s.withdrawn).toBeUndefined();
    expect(s.drafts.drf_1!.status).toBe("draft");
  });

  it("the same draft shown again: a yes to the older card signs nothing, before the chat is read again too", async () => {
    const w = await again(waits());
    const r = await w.call("POST", ASK, YES);
    expect([r.status, r.body.code, r.body.words]).toEqual([409, "card_replaced", "A newer card replaced this one."]);
    expect((await w.call("POST", ASK.replace("/a1/", "/a2/"), YES)).body.outcome).toBe("sign");
  });

  it("two connections of one draft are two approvals, and a yes that the draft had already isn't said to be replaced", async () => {
    const two = await again(waits(), { grant: "g_2", draft: "drf_1" });
    expect((await drawn(two, "a1"))?.answer).toBeUndefined();
    expect((await two.call("POST", ASK, YES)).body.outcome).toBe("sign");
    const s = waits();
    s.drafts.drf_1!.status = "confirmed";
    const given = await again(s);
    expect((await drawn(given, "a1"))?.answer?.words).not.toBe("A newer card replaced this one.");
    expect(heard(given, "a1").join()).not.toContain("a newer approval card");
  });

  /** One draft that makes two connections, a card for each in one turn; then Coach goes on with `later`, in a turn of its own. */
  const twoCards = async (s: Services, ...later: Array<Record<string, unknown>>) => {
    const w = await world(s, { draft: "drf_1" });
    w.agents.ask(w.stored, { type: "approval", id: "b1", grant: "g_2", draft: "drf_1" });
    const next = await w.agents.api.startRun("t_acme", COACH, "Only 50 a day", { requester: { kind: "member", id: "u_ana" }, session: w.stored.session } as never);
    for (const card of later) w.agents.ask(w.agents.runs.find((r) => r.id === next.id)!, { type: "approval", ...card });
    return w;
  };
  const CHANGE = { id: "a2", grant: "g_2", draft: "drf_2" };

  it("a change ends each card of a draft that makes two connections, and not the last one alone", async () => {
    const s = waits();
    const w = await twoCards(s, CHANGE);
    for (const id of ["a1", "b1"]) expect((await drawn(w, id))?.answer, id).toMatchObject({ answer: "asked again", words: "A newer card replaced this one." });
    expect((await drawn(w, "a2"))?.answer).toBeUndefined();
    expect(s.drafts.drf_1!.status).toBe("discarded");
  });

  it("a yes to the first of two cards signs nothing once Coach changed them, before the chat is read again too", async () => {
    const s = waits();
    const r = await (await twoCards(s, CHANGE)).call("POST", ASK, YES);
    expect([r.status, r.body.code]).toEqual([409, "card_replaced"]);
    expect(s.drafts.drf_1!.status).toBe("discarded");
  });

  it("a draft shown again beside another one, in one turn, is no change: its last card goes on waiting", async () => {
    const s = waits();
    const w = await twoCards(s, { id: "a3", grant: "g_1", draft: "drf_1" }, CHANGE);
    expect((await drawn(w, "a1"))?.answer).toMatchObject({ answer: "asked again" });
    for (const id of ["a3", "a2"]) expect((await drawn(w, id))?.answer, id).toBeUndefined();
    expect(s.drafts.drf_1!.status).toBe("draft");
  });

  it("Coach hears once that the older card is over, for a draft shown again and for one that it changed", async () => {
    const same = await again(waits()), other = await again(waits(), { grant: "g_2", draft: "drf_2" });
    for (const [w, what] of [[same, "the same draft"], [other, "a changed one"]] as const) {
      await drawn(w, "a1");
      await drawn(w, "a1");
      expect(heard(w, "a1"), what).toHaveLength(1);
      expect(heard(w, "a1")[0], what).toContain(REPLACED_ANSWER);
      expect(heard(w, "a2"), what).toHaveLength(0);
      expect((await drawn(w, "a1"))?.answer, what).toMatchObject({ answer: "asked again", words: "A newer card replaced this one." });
    }
  });

  it("says it in the words the apps have for it, in every language they ship", () => {
    for (const lang of LANGUAGES) {
      const own = (JSON.parse(readFileSync(new URL(`../../app/strings/${lang}/knob.json`, import.meta.url), "utf8")) as Record<string, string>)["knob.replaced"];
      // Brazil's holds only what differs from Portugal's.
      if (own !== undefined) expect(wordsIn(lang).approval_replaced, lang).toBe(own);
      else expect(lang).toBe("pt-BR");
    }
  });

  it("leaves two requests for two tafs, each with its own yes", async () => {
    const s = waits({ status: "draft", version: "v1", agent_id: "invoices-y" });
    const w = await changed(s);
    expect((await w.call("POST", ASK, YES)).body.code).not.toBe("card_replaced");
    await drawn(w, "a2");
    expect(s.withdrawn).toBeUndefined();
  });

  it("leaves two cards that Coach drew in one turn: neither is a change of the other", async () => {
    const s = waits();
    const w = await world(s, { draft: "drf_1" });
    w.agents.ask(w.stored, { type: "approval", id: "a2", grant: "g_2", draft: "drf_2" });
    expect((await w.call("POST", ASK, YES)).body.code).not.toBe("card_replaced");
    expect((await drawn(w, "a1"))?.answer).toBeUndefined();
    expect(s.withdrawn).toBeUndefined();
  });

  it("a yes given before the change stays given: nothing is withdrawn, and nothing says it was replaced", async () => {
    const s = waits({} as never);
    s.drafts.drf_1!.status = "confirmed";
    const w = await changed(s);
    await drawn(w, "a2");
    expect((await w.call("POST", ASK, YES)).body.code).not.toBe("card_replaced");
    expect(s.withdrawn).toBeUndefined();
  });

  it("a newer draft that can't be read ends nothing", async () => {
    const s = waits();
    delete s.drafts.drf_2;
    const w = await changed(s);
    await drawn(w, "a2");
    expect((await w.call("POST", ASK, YES)).body.code).not.toBe("card_replaced");
    expect(s.withdrawn).toBeUndefined();
  });
});

describe("a no to an approval card ends the approval, not only its card", () => {
  const CHAT = `/v1/tafs/${COACH}/conversation`;
  const ANSWER = `/v1/tafs/${COACH}/components/a1/answer`;
  const waits = (over: Partial<Services> = {}) => ({ ...services(), drafts: { drf_1: { status: "draft", version: "v1", cards: ONE_CARD } }, ...over }) as Services;
  /** Coach's turn with two cards open, as a card and a question under it: its run waits until both are answered. */
  const two = async (s: Services, card: Record<string, unknown> = { draft: "drf_1" }) => {
    const w = await world(s, card);
    w.agents.ask(w.stored, { type: "questions", id: "q1", questions: [{ id: "x", text: "Which day?" }] });
    return w;
  };
  const drawn = async (w: Awaited<ReturnType<typeof world>>, id = "a1") => {
    const read = await w.call("GET", CHAT, undefined);
    return (read.body.components as Array<{ component: { id: string }; answer?: { state: string; answer?: string; words: string } }>).findLast((c) => c.component.id === id);
  };

  it("withdraws the draft at KIFF with the person's own session, then Coach hears the no", async () => {
    const s = waits();
    const w = await world(s, { draft: "drf_1" });
    const r = await w.call("POST", ANSWER, { answer: "declined" });
    expect(r.status).toBe(200);
    expect(s.withdrawn).toEqual(["ana drf_1 draft"]);
    expect(s.drafts.drf_1!.status).toBe("discarded");
    expect(w.told()).toMatchObject({ answer: "declined" });
  });

  it("takes the no on a card whose rules were never shown: the rules are asked of a yes, never of a no", async () => {
    const s = waits();
    const w = await world(s, { draft: "drf_1" }, { rules: false });
    expect((await w.call("POST", ANSWER, { answer: "declined" })).status).toBe(200);
    expect(s.withdrawn).toEqual(["ana drf_1 draft"]);
    expect(w.told()).toMatchObject({ answer: "declined" });
    // The same card, answered yes, is where they're asked for.
    const yes = await world(waits({ grants: [grant({ status: "connected" })] }), { draft: "drf_1" }, { rules: false });
    expect((await yes.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v1" })).body).toMatchObject({ outcome: "answered", answer: expect.stringContaining("no rules the owner agreed") });
  });

  it("is drawn as declined at the next read while another card of the turn still waits, and that card stays open", async () => {
    const w = await two(waits());
    expect((await w.call("POST", ANSWER, { answer: "declined" })).body).toMatchObject({ status: "PAUSED" });
    // The chat has no record of it yet: the run is what says it.
    expect(w.agents.events.get(w.stored.session)!.some((e) => e.kind === "answered" && (e.body as { id?: string }).id === "a1")).toBe(false);
    expect((await drawn(w))?.answer).toMatchObject({ state: "answered", answer: "declined", words: "Declined" });
    expect((await drawn(w, "q1"))?.answer).toBeUndefined();
  });

  /** The run at work on its person's message with card a1 still open, as kiff/agents keeps it (standing); taken back too, if said. */
  const standing = (w: Awaited<ReturnType<typeof world>>, takenBack = false, stands = true) => {
    const q = w.stored.requirements!.find((x) => (x.input as { id?: string }).id === "a1")!;
    w.stored.status = "RUNNING";
    if (stands) q.standing = NOW.toISOString();
    if (takenBack) q.taken_back = NOW.toISOString();
  };

  it("ends the approval and its request at planque from a card that stands while Coach answers its person's message, and the run keeps the no", async () => {
    for (const card of [{ draft: "drf_1" }, {}]) {
      const s = waits();
      const w = await world(s, card);
      standing(w);
      expect((await w.call("POST", ANSWER, { answer: "declined" })).status, JSON.stringify(card)).toBe(200);
      if (card.draft) expect(s.withdrawn).toEqual(["ana drf_1 draft"]);
      expect(s.ended, JSON.stringify(card)).toEqual(["ana g_1"]);
      expect(w.told()).toMatchObject({ answer: "declined" });
    }
  });

  it("ends no request at planque from a card on a running run that doesn't stand, and the run takes nothing", async () => {
    for (const card of [{ draft: "drf_1" }, {}]) {
      const s = waits();
      const w = await world(s, card);
      standing(w, false, false);
      await w.call("POST", ANSWER, { answer: "declined" });
      expect(s.ended, JSON.stringify(card)).toBeUndefined();
      expect(w.told(), JSON.stringify(card)).toBeUndefined();
    }
  });

  it("draws a card its run took back closed on every device, and a no to it ends nothing", async () => {
    const s = waits();
    const w = await two(s);
    standing(w, true);
    // Two devices, each reading the chat: the chat records nothing of a take-back, so the run's own record says it.
    for (const device of ["phone", "computer"]) expect((await drawn(w))?.answer, device).toMatchObject({ state: "no_answer", taken_back: true, words: "Taken back by Coach" });
    expect((await drawn(w, "q1"))?.answer).toBeUndefined();
    await w.call("POST", ANSWER, { answer: "declined" });
    expect(s.withdrawn).toBeUndefined();
    expect(w.told()).toBeUndefined();
  });

  it("draws a card the chat records as taken back closed once the run has moved on, with tafs cloud's words, and an answer first stands", async () => {
    const w = await two(waits());
    // The run took q1 back and paused again on a1: its requirements no longer hold q1, so only the chat's record says it.
    w.stored.requirements = w.stored.requirements!.filter((x) => (x.input as { id?: string }).id !== "q1");
    const list = w.agents.events.get(w.stored.session)!;
    const record = (kind: "taken_back" | "answered", body: Record<string, unknown>) =>
      list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind, body });
    expect((await drawn(w, "q1"))?.answer).toBeUndefined();
    record("taken_back", { id: "q1", type: "questions" });
    for (const device of ["phone", "computer"]) expect((await drawn(w, "q1"))?.answer, device).toMatchObject({ state: "no_answer", taken_back: true, words: "Taken back by Coach" });
    expect((await drawn(w))?.answer).toBeUndefined();
    // Another run's take-back of the same id is no record of this card's.
    const other = await two(waits());
    other.stored.requirements = other.stored.requirements!.filter((x) => (x.input as { id?: string }).id !== "q1");
    const elsewhere = other.agents.events.get(other.stored.session)!;
    elsewhere.push({ session: other.stored.session, run: "run_other", seq: elsewhere.length + 1, time: NOW.toISOString(), kind: "taken_back", body: { id: "q1", type: "questions" } });
    expect((await drawn(other, "q1"))?.answer).toBeUndefined();
    // Answered before it was taken back: the answer stands.
    const first = await two(waits());
    const firstList = first.agents.events.get(first.stored.session)!;
    for (const [kind, body] of [["answered", { id: "q1", type: "questions", words: "Monday" }], ["taken_back", { id: "q1", type: "questions" }]] as const)
      firstList.push({ session: first.stored.session, run: first.stored.id, seq: firstList.length + 1, time: NOW.toISOString(), kind, body });
    expect((await drawn(first, "q1"))?.answer).toMatchObject({ state: "answered", words: "Monday" });
  });

  it("refuses Approve after the no, in words, and nothing is signed or asked of KIFF", async () => {
    for (const card of [{ draft: "drf_1" }, {}]) {
      const s = waits();
      const w = await two(s, card);
      await w.call("POST", ANSWER, { answer: "declined" });
      const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
      expect(r.status).toBe(409);
      expect(r.body).toMatchObject({ code: "said_no", words: "You said no to this one, so it can't be approved any more. Ask Coach for a new one." });
      expect(s.checks).toEqual([]);
      expect(w.told()).toMatchObject({ answer: "declined" });
    }
  });

  it("refuses Approve after the no once the chat records it, too", async () => {
    const w = await world(waits(), { draft: "drf_1" });
    await w.call("POST", ANSWER, { answer: "declined" });
    expect((await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) })).body).toMatchObject({ code: "said_no" });
  });

  it("a no KIFF doesn't take isn't shown as one: the person hears it isn't kept, and Coach hears nothing", async () => {
    for (const over of [{ draftDown: 503 }, { withdrawDown: 503 }, { drafts: { drf_1: { status: "trying", version: "v1", cards: ONE_CARD } } }]) {
      const w = await two(waits(over));
      const r = await w.call("POST", ANSWER, { answer: "declined" });
      expect(r.status).toBe(503);
      expect(r.body).toMatchObject({ code: "no_not_kept", words: "Your no isn't kept yet, so this could still be approved. Try again in a moment." });
      expect(w.told()).toBeUndefined();
      expect((await drawn(w))?.answer).toBeUndefined();
    }
  });

  it("leaves a draft approved meanwhile as it is, and says so", async () => {
    for (const status of ["confirmed", "claimed"]) {
      const s = waits({ drafts: { drf_1: { status, version: "v1", cards: ONE_CARD } } });
      const w = await world(s, { draft: "drf_1" });
      const r = await w.call("POST", ANSWER, { answer: "declined" });
      expect(r.status).toBe(409);
      expect(r.body).toMatchObject({ code: "already_approved", words: "Already approved" });
      expect(s.withdrawn).toBeUndefined();
      expect(w.told()).toBeUndefined();
    }
  });

  it("a no to a card that's settled ends nothing: the new card that took its place waits as before", async () => {
    // The card's draft was withdrawn, its card closed for it, and Coach shows a new one: another device still draws the old.
    for (const later of [undefined, "q1"]) {
      const s = waits();
      const w = await (later ? two(s) : world(s, { draft: "drf_1" }));
      s.drafts.drf_1 = { status: "discarded" };
      s.drafts.drf_2 = { status: "draft", version: "v2", cards: ONE_CARD };
      await w.call("POST", ANSWER, { answer: "failed: the Card draft is discarded" });
      // Settled in the chat, or in the run alone while the question beside it waits.
      expect(w.agents.events.get(w.stored.session)!.some((e) => e.kind === "answered" && (e.body as { id?: string }).id === "a1")).toBe(!later);
      w.agents.ask(w.stored, { type: "approval", id: "a2", grant: "g_1", draft: "drf_2" });
      const r = await w.call("POST", ANSWER, { answer: "declined" });
      expect([r.status, r.body.code]).toEqual([409, "card_not_waiting"]);
      await w.call("POST", `/v1/tafs/${COACH}/messages`, { text: "[approval a1] declined" });
      expect(s.withdrawn).toBeUndefined();
      expect(s.drafts.drf_2!.status).toBe("draft");
      expect((await drawn(w, "a2"))?.answer).toBeUndefined();
    }
  });

  it("a card settled in the chat ends nothing by a later no either once its run is kept no more", async () => {
    const s = waits();
    const w = await world(s, { draft: "drf_1" });
    await w.call("POST", ANSWER, { answer: "failed: the sign-in was closed" });
    w.agents.runs.splice(w.agents.runs.findIndex((x) => x.id === w.stored.id), 1);
    expect((await w.call("POST", ANSWER, { answer: "declined" })).status).toBeGreaterThanOrEqual(400);
    expect(s.withdrawn).toBeUndefined();
  });

  it("a no to a card whose run is over ends its own draft, and never the one that took its place", async () => {
    for (const gone of [false, true]) {
      const s = waits();
      const w = await world(s, { draft: "drf_1" });
      s.drafts.drf_2 = { status: "draft", version: "v2", cards: ONE_CARD };
      if (gone) s.drafts.drf_1 = { status: "discarded" };
      w.agents.runs.find((x) => x.id === w.stored.id)!.status = "COMPLETED";
      w.phones.push({ token: "ana-1", environment: "production", subject: "u_ana", answers: true, at: "" });
      const r = await w.call("POST", ANSWER, { answer: "declined" });
      expect([r.status, r.body.code]).toEqual([409, gone ? "card_not_waiting" : "said_no"]);
      // The no ended this one, and her other screens hear so; one that ended nothing tells nobody.
      expect(w.screens.map((x) => x.payload)).toEqual(gone ? [] : [{ aps: { "content-available": 1 }, change: "taf", taf_id: COACH }]);
      expect(s.withdrawn).toEqual(gone ? undefined : ["ana drf_1 draft"]);
      expect(s.drafts.drf_2!.status).toBe("draft");
    }
  });

  it("a card shown again under its id while the first one's answer is kept is drawn open, not as the first was answered", async () => {
    const s = waits();
    const w = await two(s);
    await w.call("POST", ANSWER, { answer: "declined" });
    s.drafts.drf_2 = { status: "draft", version: "v1", cards: ONE_CARD };
    w.agents.ask(w.stored, { type: "approval", id: "a1", grant: "g_1", draft: "drf_2" });
    expect((await drawn(w))?.answer).toBeUndefined();
  });

  it("a no of somebody who can't approve it is their own answer alone: the draft stays for those who can", async () => {
    const s = waits();
    const w = await world(s, { draft: "drf_1" });
    expect((await w.call("POST", ANSWER, { answer: "declined" }, {}, undefined, "ana-ro")).status).toBe(200);
    expect(s.withdrawn).toBeUndefined();
    expect(s.drafts.drf_1!.status).toBe("draft");
    expect(w.told()).toMatchObject({ answer: "declined" });
  });

  it("the no written as a message withdraws it the same way, and isn't kept when KIFF doesn't take it", async () => {
    const s = waits({ withdrawDown: 503 });
    const w = await two(s);
    const refused = await w.call("POST", `/v1/tafs/${COACH}/messages`, { text: "[approval a1] declined" });
    expect(refused.body).toMatchObject({ code: "no_not_kept" });
    expect(w.told()).toBeUndefined();
    delete s.withdrawDown;
    await w.call("POST", `/v1/tafs/${COACH}/messages`, { text: "[approval a1] declined" });
    expect(s.drafts.drf_1!.status).toBe("discarded");
    expect(w.told()).toMatchObject({ answer: "declined" });
  });

  it("the same no sent again is answered as kept, and any other answer to a card that's settled hears why in words", async () => {
    const w = await two(waits());
    const first = await w.call("POST", ANSWER, { answer: "declined" });
    const again = await w.call("POST", ANSWER, { answer: "declined" });
    expect([again.status, again.body]).toEqual([first.status, first.body]);
    const late = await w.call("POST", ANSWER, { answer: "failed: the sign-in was closed" });
    expect(late.status).toBe(409);
    expect(late.body).toMatchObject({ code: "card_not_waiting", words: "This isn't waiting for an answer any more. Read the chat again to see where it stands." });
  });

  it("no yes to anything else is touched: a question's answer, and a card that didn't go through, withdraw nothing", async () => {
    const s = waits();
    const w = await two(s);
    await w.call("POST", `/v1/tafs/${COACH}/components/q1/answer`, { answer: { x: "Monday" } });
    await w.call("POST", ANSWER, { answer: "failed: the sign-in was closed" });
    expect(s.withdrawn).toBeUndefined();
    expect(s.drafts.drf_1!.status).toBe("draft");
  });

  it("ends the request for the connection at planque, for a card with a draft and for one with none", async () => {
    for (const card of [{ draft: "drf_1" }, {}]) {
      const s = waits();
      const w = await two(s, card);
      expect((await w.call("POST", ANSWER, { answer: "declined" })).status).toBe(200);
      expect(s.ended).toEqual(["ana g_1"]);
      expect(w.told()).toMatchObject({ answer: "declined" });
    }
  });

  it("the no written as a message ends the request the same way", async () => {
    const s = waits();
    const w = await two(s, {});
    await w.call("POST", `/v1/tafs/${COACH}/messages`, { text: "[approval a1] declined" });
    expect(s.ended).toEqual(["ana g_1"]);
  });

  it("ends every connection the draft asked for, each once", async () => {
    const connects = [{ grant: "grt_1", app: "Stripe" }, { grant: "grt_2", app: "Gmail" }].map((c) => ({ ...c, digest: sha256(c), account: "acme", profile: "p", tools: ["read"] }));
    const s = waits({ drafts: { drf_1: { status: "draft", version: "v1", cards: ONE_CARD, connections: connects } } });
    const w = await two(s, { draft: "drf_1", grant: "grt_1" });
    await w.call("POST", ANSWER, { answer: "declined" });
    expect(s.ended?.toSorted()).toEqual(["ana grt_1", "ana grt_2"]);
  });

  it("a request that's connected, over or not theirs to end takes nothing from the no", async () => {
    for (const endAnswers of [403, 404, 409]) {
      const w = await two(waits({ endAnswers }), {});
      expect((await w.call("POST", ANSWER, { answer: "declined" })).status, String(endAnswers)).toBe(200);
      expect(w.told()).toMatchObject({ answer: "declined" });
    }
  });

  it("a request planque doesn't end isn't said to be: with no draft the no isn't kept, and with one it's kept by KIFF", async () => {
    for (const endAnswers of [302, 401, 500, 503]) {
      const alone = await two(waits({ endAnswers }), {});
      const r = await alone.call("POST", ANSWER, { answer: "declined" });
      expect([r.status, r.body.code], String(endAnswers)).toEqual([503, "no_not_kept"]);
      expect(alone.told()).toBeUndefined();
      const s = waits({ endAnswers });
      const drafted = await two(s);
      expect((await drafted.call("POST", ANSWER, { answer: "declined" })).status).toBe(200);
      expect(s.drafts.drf_1!.status).toBe("discarded");
    }
  });

  it("ends no request for a card whose run is over, nor for a no that ended no draft: a newer card may ask with it", async () => {
    for (const card of [{ draft: "drf_1" }, {}]) {
      const s = waits();
      const w = await two(s, card);
      w.agents.runs.find((x) => x.id === w.stored.id)!.status = "COMPLETED";
      await w.call("POST", ANSWER, { answer: "declined" });
      expect(s.ended).toBeUndefined();
    }
    for (const over of [{ withdrawDown: 503 }, { drafts: { drf_1: { status: "confirmed", version: "v1", cards: ONE_CARD } } }, { drafts: { drf_1: { status: "discarded", version: "v1", cards: ONE_CARD } } }]) {
      const s = waits(over);
      await (await two(s)).call("POST", ANSWER, { answer: "declined" });
      expect(s.ended).toBeUndefined();
    }
    const s = waits();
    await (await two(s)).call("POST", ANSWER, { answer: "declined" }, {}, undefined, "ana-ro");
    expect(s.ended).toBeUndefined();
  });

  it("no other answer to the card ends its request", async () => {
    const s = waits();
    await (await two(s, {})).call("POST", ANSWER, { answer: "failed: the sign-in was closed" });
    expect(s.ended).toBeUndefined();
  });

  it("a no to a change of a taf at work drops the change, and the version people have goes on", async () => {
    const REFUNDS = "taf-aaaa0000000000000000";
    const s = waits();
    const w = await world(s, { draft: "drf_1" });
    w.tafs.held.set(`t_acme#${REFUNDS}`, { id: REFUNDS, name: "Refunds", job: "refunds", kiffAgent: "refunds-x", nameClaim: "r2", created: "2026-10-15T09:00:00Z" });
    await w.agents.api.putAgent("t_acme", REFUNDS, {} as never);
    w.agents.versions.set(`t_acme|${REFUNDS}`, [
      { n: 1, note: "Started by Setup", by: "setup", created: "2026-10-18T09:00:00Z", digest: "d1", live: true },
      { n: 2, note: "Reads a charge first", by: "setup", created: "2026-10-20T09:00:00Z", digest: "d2", live: false, revisions: ["rev_2"], draft: "drf_1" },
    ]);
    const versions = async () => (await w.call("GET", `/v1/tafs/${REFUNDS}/versions`, undefined)).body;
    await w.agents.api.beginSwitch("t_acme", REFUNDS, 2, "drf_1");
    expect((await versions()).switching).toBeDefined();
    await w.call("POST", ANSWER, { answer: "declined" });
    const after = await versions();
    expect(after.switching).toBeUndefined();
    expect((after.versions as Array<{ n: number; live: boolean }>).filter((v) => v.live).map((v) => v.n)).toEqual([1]);
    expect(s.drafts.drf_1!.status).toBe("discarded");
  });

  it("a report that comes after the no says what happened to the call, and signs nothing", async () => {
    const s = waits();
    const w = await two(s);
    const asked = await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_digest: sha256(grant().request) });
    await w.call("POST", ANSWER, { answer: "declined" });
    const r = await w.call("POST", `${ASK}/${asked.body.ask}`, { result: "failed", why: "the draft is withdrawn" }, { "kiff-device-signature": "sig" });
    expect(r.body.code).not.toBe("said_no");
    expect(w.told()).toMatchObject({ answer: "declined" });
    expect(s.drafts.drf_1!.status).toBe("discarded");
  });

  it("a job with two apps: a no to the lower of its two cards is kept, and the upper one isn't left to be approved by itself", async () => {
    const s = waits();
    const w = await world(s, { draft: "drf_1" });
    s.grants.g_2 = grant({ id: "g_2" });
    w.agents.ask(w.stored, { type: "approval", id: "a2", grant: "g_2", draft: "drf_1" });
    const r = await w.call("POST", `/v1/tafs/${COACH}/components/a2/answer`, { answer: "declined" });
    // The upper card has no answer yet, so the run still waits: the no is kept and drawn all the same.
    expect([r.status, r.body.status]).toEqual([200, "PAUSED"]);
    expect((await drawn(w, "a2"))?.answer).toMatchObject({ answer: "declined" });
    expect(s.withdrawn).toEqual(["ana drf_1 draft"]);
    // Both cards were one draft's: Approve on the upper signs nothing, and says that Coach can be asked for a new one.
    const upper = await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_digest: sha256(grant().request) });
    expect(upper.body).toMatchObject({ outcome: "answered", answer: expect.stringMatching(/^failed: the Card draft is discarded/), note: expect.stringContaining("Ask Coach for a new one") });
    // The next read closes the upper card as well, on every device: nothing of that draft is left to tap.
    expect((await drawn(w))?.answer?.state).toBe("answered");
    expect((await drawn(w, "a2"))?.answer).toMatchObject({ answer: "declined" });
    expect((await w.call("POST", `/v1/tafs/${COACH}/components/a2/approval`, { grant: "g_2", draft: "drf_1", shown_digest: sha256(grant().request) })).body).toMatchObject({ code: "said_no" });
  });

  it("a no to one of two approvals of different drafts leaves the other as it stands", async () => {
    const s = waits();
    s.drafts.drf_9 = { status: "draft", version: "v1", cards: ONE_CARD };
    const w = await world(s, { draft: "drf_1" });
    w.agents.ask(w.stored, { type: "approval", id: "a2", grant: "g_2", draft: "drf_9" });
    await w.call("POST", `/v1/tafs/${COACH}/components/a2/answer`, { answer: "declined" });
    expect(s.withdrawn).toEqual(["ana drf_9 draft"]);
    expect(s.drafts.drf_1!.status).toBe("draft");
    expect((await drawn(w))?.answer).toBeUndefined();
    expect((await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_digest: sha256(grant().request) })).body.outcome).not.toBe("answered");
  });

  it("a card Coach shows for a new draft after the no can be approved", async () => {
    const s = waits();
    const w = await world(s, { draft: "drf_1" });
    await w.call("POST", ANSWER, { answer: "declined" });
    s.drafts.drf_2 = { status: "draft", version: "v1", cards: ONE_CARD };
    w.agents.ask(w.stored, { type: "approval", id: "a1", grant: "g_1", draft: "drf_2" });
    const r = await w.call("POST", ASK, { grant: "g_1", draft: "drf_2", shown_digest: sha256(grant().request) });
    expect(r.status).toBe(200);
    expect(r.body.code).not.toBe("said_no");
  });
});
