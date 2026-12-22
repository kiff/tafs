import { readFileSync } from "node:fs";
import { buyingKey } from "../src/cloud/buying.js";
import { agreedNotice } from "../src/cloud/agreed-text.js";
import { KIFF_SHOWN_ON_CARD, KIFF_SHOWN_ON_GRANT, KIFF_SHOWN_ON_LINE } from "../src/cloud/rules.js";
import { LANGUAGES, type Lang, wordsIn } from "../src/cloud/words/index.js";
import { PAY_WAY_WORDS, payWayWords } from "../src/cloud/pay-way-words.js";
import { en } from "../src/cloud/words/en.js";
import { createHash } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { checkNoApp, sentencesWithin, sameBuiltSet, approvedHandsOffKey, HANDS_OFF_APPROVED, HANDS_OFF_FIXED, holdsSigned, heldWhy, LOOKUP_CARD_WHOLE, AGREE_FIRST, ANSWER_MAX, ASK_REFUSED, ASK_REFUSED_PAY, FIGURE_UNSPOKEN, READ_ASKS, LIST_WITHOUT_ONE, GATE_CLOSED, OPENS_UNNEEDED, ASK_REFUSED_BY_RULES, BROWSE_OPENS_OFF, MONEY_LOOKUP_OFF, UNASKED_SAID, LOOKUPS_STILL_ASK, cardGrantOf, refreshConnected, askedInSession, toolsAddedInSession, checkDraft, type DecideContext, connectedKey, SHOW_NOW, approvalWords, ASK_KEPT_MS, COUNT_NEVER_A_RULE, DRAW_AGAIN, KEEP_THE_REST, NOT_FINISHED, rulesFirstAnswer, KIFFS_OWN_TOTAL, MONEY_NEVER_CANT, MONEY_CARDS_AS_GIVEN, MONEY_UNBUILT, READS_A_DAY, REDRAFT_CODES, REFUSAL_CLOSED, splitApproval, reportOf, WAITING_DRAFT_KEPT_MS, waitingDraftKey, WORDS, type ApprovalGrant, stepFor, titledWords, asksEachCallLine, ASK_UNHELD, MONEY_UNOPENED, moneyAmountsOf } from "../src/cloud/approval.js";
import { cardsFor } from "../src/cloud/cards.js";
import { askUnheld, cardsFromRules, cardsKeepRule, covers, isGuard, unpinnedConnection, type AgreedLimit, type AgreedRule, type MoneyCard, grantSuffix } from "../src/cloud/rules.js";
import { approvalAnswerWords, checkedOnReadFor, forgetHeldGrants, forgetNoticePreviews, handle, settledApprovalAnswer, type HTTPEvent, type Taf } from "../src/cloud/handler.js";
import { sha256 } from "../src/cloud/jcs.js";
import { digest } from "../src/cloud/tafdef.js";
import { TAF_SKILLS } from "../src/taf-skills.js";
import { AI_CONSENT_VERSION } from "../src/cloud/consent.js";
import { contract } from "./contract.js";
import { ITEM_CARD_BODIES } from "../src/cloud/items-mcp.js";
import { fakeAgents, ungated, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";
import { keys as coachKeys } from "../src/cloud/coach.js";

/**
 * An approval card's outcome is tafs cloud's to decide (kiff/tafs#413): the phone says
 * Approve was tapped, tafs cloud reads planque's grant and KIFF's draft and says what to
 * sign, and answers Coach itself when nothing is. The report is checked with KIFF before
 * Coach hears "approved".
 */

const ME = { tenant_id: "t_acme", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage"] };
/** Ana's colleague, who may read but not manage Cards. */
const CY = { tenant_id: "t_acme", subject: "u_cy", api_key: false, capabilities: ["read"] };
const BO = { tenant_id: "t_other", subject: "u_bo", api_key: false, capabilities: ["read", "cards.manage"] };
const NOW = new Date("2026-10-16T12:00:00Z");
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

interface Services {
  /** The account's connections KIFF's gateway lists (GET /v1/connections), for the item tools' read. */
  connections?: unknown[];
  /** KIFF's gateway list can't be read (a 503): a check that needs the classes reads again. */
  connectionsDown?: boolean;
  /** planque refuses a proof it has seen, as verifySigned does. */
  proofOnce?: boolean;
  /** The drafts KIFF's preview was asked to word (POST /v1/me/agent-drafts/preview), as the notice rows read them. */
  previews?: unknown[];
  /** Drafts KIFF was asked to discard, and a status it answers with instead (built_cards). */
  discarded?: string[];
  discardDown?: number;
  /** Bodies KIFF's preview was asked for, and a status it answers with instead (built_cards). */
  previewed?: unknown[];
  previewDown?: number;
  /** KIFF's preview refusing a \`replaces\` the way agent_drafts.go does (a replaced draft, another version), and a step run at each preview. */
  previewReplaces?: boolean;
  onPreview?: () => void;
  /** What KIFF's preview adds to each Card it serves (a fill from a tool's data). */
  previewFill?: (card: Record<string, unknown>) => Record<string, unknown>;
  /** The gate KIFF's preview serves on each grant, by action (card_gate.go), and a preview that leaves out the first Card. */
  previewGates?: Record<string, string>;
  /** The openings digest KIFF's preview serves (cloud openingsDigest): the digest of nothing unless a test names what KIFF adds. */
  previewDigest?: string;
  previewDrop?: boolean;
  grants: unknown[];
  drafts: Record<string, { status: string; version?: string; agent_id?: string; expires_at?: string; cards?: unknown[]; confirm_key?: string; label?: string }>;
  /** What KIFF answers the device-signature check: signed, or a status. */
  signed: true | number;
  /** KIFF's code with a refused signature (`error`), as its 400s and 403s send it. */
  signedCode?: string;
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
  /** KIFF's draft read failing (a status), as when it's slow past the chat's read. */
  draftDown?: number;
  /** How long planque takes to answer the grants read, as when it's slow past the chat's read (27 Nov: 1.8 to 4 s). */
  grantsDelayMs?: number;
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

function net(s: Services) {
  return (async (url: string, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    if (url.startsWith("https://planque.test/")) {
      // planque takes each signed proof once (verifySigned), where the test asks for it.
      if (s.proofOnce && headers["Planque-Device-Signature"] && s.proofs.includes(headers["Planque-Device-Signature"])) return new Response(JSON.stringify({ error: "signature_replayed" }), { status: 409 });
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
    // taf-key: a taf's own agent key, with every capability its account has.
    const me = token === "ana" ? ME : token === "ana-ro" ? { ...ME, capabilities: ["read"] } : token === "bo" ? BO : token === "cy" ? CY
      : token === "taf-key" ? { ...ME, subject: "mail-echo", api_key: true, agent_id: "mail-echo" } : undefined;
    if (!me) return new Response("{}", { status: 401 });
    if (url.endsWith("/v1/me/access")) return typeof s.refundsAccess === "number" ? new Response("{}", { status: s.refundsAccess })
      : new Response(JSON.stringify({ agents: { "setup-acme": { use: true, oversee: false, manage: true }, "refunds-x": s.refundsAccess ?? { use: true, oversee: false, manage: false } } }), { status: 200 });
    if (url.endsWith("/v1/me")) return new Response(JSON.stringify(me), { status: 200 });
    if (url.endsWith("/v1/me/device-signature")) {
      s.checks.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return s.signed === true ? new Response(JSON.stringify({ signed: true, grant: "dg_1", grant_until: "2026-10-16T12:01:30Z", ...(s.signedKey ? { key: s.signedKey } : {}), ...(s.signedWindow ? { window: s.signedWindow } : {}) }), { status: 200 }) : new Response(JSON.stringify({ error: s.signedCode ?? "no" }), { status: s.signed });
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
    if (url.endsWith("/v1/me/mandates")) {
      return typeof s.mandates === "number" ? new Response("{}", { status: s.mandates }) : new Response(JSON.stringify({ mandates: s.mandates }), { status: 200 });
    }
    // KIFF's gateway always answers its list: none set is an empty one (a test of a failed read breaks it with `connectionsDown`).
    if (url.endsWith("/v1/connections")) return s.connectionsDown ? new Response("down", { status: 503 }) : new Response(JSON.stringify({ connections: s.connections ?? [] }), { status: 200 });
    // KIFF's preview of a draft body: its Cards back with KIFF's words (each Card's lines, in the request's language), the
    // category lines beside them as KIFF serves them (agent_drafts.go previewView, top level), and what it previewed them over.
    if (url.endsWith("/v1/me/agent-drafts/preview")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as { cards?: Array<{ id?: string }> };
      (s.previews ??= []).push(body);
      s.onPreview?.();
      if (s.previewDown) return new Response("{}", { status: s.previewDown });
      const replaces = (body as { replaces?: { draft: string; version: string } }).replaces;
      const old = replaces && s.previewReplaces ? s.drafts[replaces.draft] : undefined;
      if (old?.status === "replaced") return new Response(JSON.stringify({ error: "the draft it replaces isn't waiting for this agent, or was replaced already" }), { status: 409 });
      if (old && old.version !== replaces!.version) return new Response(JSON.stringify({ error: "read_again" }), { status: 409 });
      (s.previewed ??= []).push(body);
      // KIFF words the rows in the request's language (its replyLanguage), English when none is sent.
      const h = init?.headers;
      const lang = (h instanceof Headers ? h.get("accept-language") : (h as Record<string, string> | undefined)?.["accept-language"]) ?? "";
      const said = lang.startsWith("fr") ? "KIFF (fr)" : "KIFF";
      return new Response(JSON.stringify({ card_title: "Refunds", cards: (body.cards ?? []).slice(s.previewDrop ? 1 : 0).map((c) => (s.previewFill ? s.previewFill(c as Record<string, unknown>) : c)).map((c) => ({ ...(c as object), lines: [`${said}: ${c.id}`],
        ...(Array.isArray((c as { grants?: unknown }).grants) && s.previewGates ? { grants: ((c as { grants: Array<{ action: string }> }).grants).map((g) => (s.previewGates![g.action] ? { ...g, gate: s.previewGates![g.action] } : g)) } : {}) })), category_lines: ["KIFF's line"], openings_digest: s.previewDigest ?? NOTHING_ADDED }), { status: 200 });
    }
    const draft = /\/v1\/me\/agent-drafts\/([^/?]+)$/.exec(url);
    if (draft && init?.method === "DELETE") {
      (s.discarded ??= []).push(decodeURIComponent(draft[1]!));
      return new Response("{}", { status: s.discardDown ?? 204 });
    }
    if (draft) {
      if (s.draftDown) return new Response("{}", { status: s.draftDown });
      const d = s.drafts[decodeURIComponent(draft[1]!)];
      return d ? new Response(JSON.stringify({ id: draft[1], ...d }), { status: 200 }) : new Response("{}", { status: 404 });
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

/** What the owner asks for in the fixture's conversation, and the words of it each rule's line quotes. */
const OWNER_BRIEF = "Set up my refunds taf: it needs every tool it was given for the job.";
const OWNER_BRIEF_NEEDS = "every tool it was given";

/**
 * A rules notice as Coach writes it at setup (toolUnjustified): each rule's line quotes the owner's words that need its
 * tool, and a line of the notice quotes them for each granted tool no rule names (a read with no rule).
 */
function justified(grants: readonly unknown[], rules: unknown, lines?: unknown[], unquoted: readonly string[] = []): { rules: unknown; lines?: unknown[] } {
  const list = Array.isArray(rules)
    ? rules.map((r) => {
      const t = String((r as { tool?: unknown }).tool ?? "");
      const line = String((r as { line?: unknown }).line ?? t);
      return { ...(r as object), line: unquoted.includes(t) ? line : `${line} "${OWNER_BRIEF_NEEDS}"` };
    })
    : rules;
  const ruled = new Set((Array.isArray(rules) ? rules : []).map((r) => String((r as { tool?: unknown }).tool ?? "").toLowerCase()));
  const bare = grants.flatMap((g) => ((g as { request?: { tools?: Array<{ tool?: string }> } }).request?.tools ?? []).map((t) => t.tool ?? ""))
    .filter((t) => t && !ruled.has(t.toLowerCase()));
  const all = [...(lines ?? []), ...(bare.length ? [{ text: `For "${OWNER_BRIEF_NEEDS}".`, tools: bare }] : [])];
  return { rules: list, ...(all.length ? { lines: all } : {}) };
}

/**
 * The owner's message a setup's rules quote, as kiff/agents records it, appended to a conversation's events, with the
 * figures they gave, when the rules have any: a figure is the owner's own number (figuresUnspoken).
 */
function ownerAsks(list: unknown[], session: string, run: string, rules?: unknown): void {
  const figures = figuresSaid(rules);
  list.push({ session, run, seq: list.length + 1, time: NOW.toISOString(), kind: "owner_message", body: { text: figures ? `${OWNER_BRIEF} ${figures}` : OWNER_BRIEF } });
}

/** The figures agreed rules give, as the owner wrote them: an amount in euros, a count as its number; KIFF's own count never. */
function figuresSaid(rules: unknown): string {
  const limits = (Array.isArray(rules) ? rules : []).flatMap((r) => ((r as { limits?: Array<{ quantity: string; limit: number }> }).limits ?? []))
    .filter((l) => !(l.quantity === "count" && l.limit === 10000));
  const said = [...new Set(limits.map((l) => (l.quantity.startsWith("sum(") ? `€${l.limit / 100}` : `${l.limit}`)))];
  return said.length ? `Limits: ${said.join(" and ")}.` : "";
}

async function world(s: Services, card: Record<string, unknown> = {}, opts: { items?: boolean; said?: string; coachSaid?: string; rules?: false; rulesFrom?: unknown[]; buildCards?: typeof cardsFor; testAccounts?: string[] } = {}) {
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
  /** Whether a model turn needs the person's AI consent, as in production (lambda.ts sets it on). */
  let aiConsent = false;
  /**
   * The owner's agreed rules for the card's draft, unless the test shows its own (or says rules: false): shown and agreed
   * before each call, worked out again from the draft as it is then, and never after a notice of the test's.
   */
  const FIXTURE = "rules-from-cards";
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
    // Each figure as the owner reads it: an amount with its currency, a count as a number (rules_line_figure holds each
    // to its own kind).
    const text = rules.flatMap((r) => (r.limits ?? []).map((l) => `${r.tool}: ${l.quantity.startsWith("sum(") ? `€${l.limit / 100}` : l.limit} a ${l.window}`)).join("; ") || "The rules.";
    // What the owner asked for, which each rule's line quotes (toolUnjustified: at setup, each tool's line quotes the owner's
    // words that need it).
    ownerAsks(list, run.session, run.id, rules);
    agents.show(run, { type: "notice", id: FIXTURE, tone: "info", text, ...justified(s.grants, rules) });
    agents.show(run, { type: "confirm", id: `ok-${FIXTURE}`, text: "Agree?", agrees: FIXTURE, options: [{ value: "agree", label: "Agree" }] });
    list.push({ session: run.session, run: run.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: `ok-${FIXTURE}`, type: "confirm", answer: "agree", words: "Agree" } } as never);
  };
  const call = async (method: string, path: string, body: unknown, headers: Record<string, string> = {}, query?: string, token = "ana") => {
    agreeDefault(body);
    const event: HTTPEvent = {
      rawPath: path, ...(query ? { rawQueryString: query } : {}), requestContext: { http: { method } },
      headers: { authorization: `Bearer ${token}`, "planque-device-signature": PROOF, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    };
    const r = await handle(event, {
      agents: agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs, names: memoryNames(), slots: memorySlots(), claims: memoryClaims(),
      removals: memoryRemovals(), archived: memoryArchived(),
      push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
      apns: { send: async () => "sent" as const }, forward: async () => undefined,
      fetch: net(s), now: () => clock, coach, planqueBase: "https://planque.test", kiffBase: "https://api.test", aiConsent,
      // No real wait: a test that needs something to happen while tafs cloud waits says so (onWait).
      sleep: async () => { (s as { onWait?: () => void }).onWait?.(); },
      ...(opts.items ? { publicURL: "https://tafs.test" } : {}),
      ...(opts.buildCards ? { buildCards: opts.buildCards } : {}),
      ...(opts.testAccounts ? { haltAccounts: { review: [], test: opts.testAccounts } } : {}),
    });
    return { status: r.statusCode, body: JSON.parse(r.body) as Record<string, unknown> };
  };
  /** What Coach heard for the card, if anything. */
  const told = () => (stored.requirements ?? []).find((q) => (q.input as { id?: string }).id === "a1")?.result as { answer?: unknown } | undefined;
  const boTold = () => (bosStored.requirements ?? []).find((q) => (q.input as { id?: string }).id === "a1")?.result as { answer?: unknown } | undefined;
  return { agents, tafs, stored, call, told, boTold, coach, at: (d: Date) => { clock = d; }, requireConsent: (on: boolean) => { aiConsent = on; } };
}

const ASK = `/v1/tafs/${COACH}/components/a1/approval`;
/** KIFF's openings digest when it adds nothing to a draft's Cards: the SHA-256 of no lines (cloud openingsDigest). */
const NOTHING_ADDED = "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

// The built set is offered only where TAFS_BUILT_CARDS says (builtCardsOn); these tests read it on, and one reads it off.
const builtWas = process.env.TAFS_BUILT_CARDS;
beforeAll(() => { process.env.TAFS_BUILT_CARDS = "on"; });
afterAll(() => { if (builtWas === undefined) delete process.env.TAFS_BUILT_CARDS; else process.env.TAFS_BUILT_CARDS = builtWas; });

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
    s.grants = [grant({}, { api: { url: "https://mail.example/openapi.json" }, tools })];
    const w = await world(s);
    const digest = sha256(grant({}, { api: { url: "https://mail.example/openapi.json" }, tools }).request);
    expect((await w.call("POST", ASK, { grant: "g_1", shown_digest: digest })).body).toMatchObject({ outcome: "sign", ask: { step: "connect" } });
    expect(await w.coach.get("t_acme#sends-outside#refunds-x")).toMatchObject({ grants: { g_1: ["create_draft_k3"] } });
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
    // Coach hears the status and why; the person reads plain words, never "This connection is failed".
    expect(failed.body).toMatchObject({ outcome: "answered", answer: "failed: This connection is failed: the tool name is taken", note: "This Stripe connection can't be approved any more, so nothing was signed." });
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
    expect(failed.body).toMatchObject({ outcome: "answered", note: "This Stripe connection can't be approved any more, so nothing was signed." });
    expect(w.told()).toMatchObject({ answer: "failed: This connection is failed: the tool name is taken" });
    // Signed in already, with nothing to confirm: Coach hears "signed in", the card's own answer.
    const s2 = services();
    s2.grants = [grant({ status: "listed" })];
    const w2 = await world(s2, { type: "sign_in" });
    const listed = await w2.call("POST", ASK, { grant: "g_1" });
    expect(listed.body).toMatchObject({ outcome: "answered", answer: "signed in" });
    expect(String(listed.body.note)).not.toMatch(/connection is|listed/);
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

  it("a connection signed in already (its report lost) is already approved on a new tap, never failed", async () => {
    const s = services();
    s.grants = [grant({ status: "listed" })];
    const w = await world(s);
    const r = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request) });
    expect(r.body).toMatchObject({ outcome: "answered", answer: "already approved: Stripe is signed in; its tools wait for approval", note: WORDS.alreadyApproved });
    expect(w.told()).toMatchObject({ answer: "already approved: Stripe is signed in; its tools wait for approval" });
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
    expect(r.body).toMatchObject({ outcome: "answered", answer: "already approved: Stripe is connected", note: WORDS.alreadyApproved });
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
    expect(r.body).toMatchObject({ outcome: "answered", answer: "already approved: Stripe is connected and its Card is confirmed", note: WORDS.alreadyApproved });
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
    // no signs (planque's grants unread), the card is read again, never approved over words never shown.
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const unread = await world(s, { draft: "drf_1", hands_off: [REFUNDS] });
    expect((await unread.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "read_again" });
    await unread.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    s.grantsDown = 503;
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
    expect((await long.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "answered", note: wordsIn("en").approval_hands_off_refused });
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

  const handOffWorld = async (s: Services, card: Record<string, unknown>) => {
    s.grants = [grant({ status: "connected" })];
    s.drafts.drf_1 ??= { status: "draft", version: "v3", agent_id: "refunds-x", cards: ONE_CARD };
    const w = await world(s, card);
    const read = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    const words = (read.body.components as Array<{ component: { id?: string; signs?: { words?: string } } }>).find((c) => c.component.id === "a1")?.component.signs?.words ?? "";
    return { w, words, ask: () => w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" }), kept: () => w.coach.get(approvedHandsOffKey("t_acme", "drf_1")) };
  };
  const HANDS = "taf-rrrr0000000000000000";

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

  // On the builder path the set signed is a new draft replacing Coach's, but Approve answers Coach "approved" and never
  // its id, so Coach's result names its own draft, the one the hand-over claims (KIFF follows the one hop): the hand-off
  // approved there is kept under that same draft, where the taf made from it reads it (handsOffAt).
  it("a setup's hand-off approved on the built set is kept under Coach's own draft, which the result names", async () => {
    const SIGNED = { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" };
    const REFUNDS = "taf-rrrr0000000000000000";
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount" }];
    s.grants = [grant({ status: "connected" }, { tools })];
    s.connections = [{ name: "refund_charge_k3", class: "money" }];
    const each = { id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [] };
    const daily = { id: "daily", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 20_000, window: "calendar_day" }] };
    const cards = ruled(s.grants, [each, daily]);
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards };
    const w = await world(s, { draft: "drf_1", hands_off: [REFUNDS] }, { rulesFrom: cards });
    await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=built_cards,signs");
    const r = (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body;
    expect(r).toMatchObject({ outcome: "sign", ask: { step: "built_cards" } });
    const signed = (r.ask as { request: { body: { cards: unknown[] } } }).request.body.cards;
    s.drafts.drf_built = { status: "confirmed", version: "v1", agent_id: "refunds-x", cards: signed, replaces: { draft: "drf_1", version: "v3" } };
    expect((await w.call("POST", `${ASK}/${(r.ask as { id: string }).id}`, { result: "confirmed", draft: "drf_built" }, SIGNED)).body).toMatchObject({ answer: "approved" });
    expect(w.told()).toMatchObject({ answer: "approved" });
    expect(String((w.told() as { answer?: unknown }).answer)).not.toContain("drf_built");
    expect(await w.coach.get(approvedHandsOffKey("t_acme", "drf_1"))).toMatchObject({ hands_off: [REFUNDS] });
    expect(await w.coach.get(approvedHandsOffKey("t_acme", "drf_built"))).toBeUndefined();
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
    // The reads' Card has no total of its own, as draft-the-card says: KIFF adds its count there (2.4 (b)), never the owner's.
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

  // Eval 43666453786: a held per-refund Card (50, owner) also got a day's total, beside the refused day's total (200,
  // refuse), so past the day's total the refund waited for the owner where the rules said refuse. One day's total per tool.
  it("a draft that counts a tool's amount over a day twice isn't signed; different totals on the same tool are", async () => {
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount" }];
    s.grants = [grant({ status: "connected" }, { tools })];
    const day = (limit: number, extra: Record<string, unknown> = {}) => ({ quantity: "sum(amount)", limit, window: "calendar_day", ...extra });
    const each = (aggregates: unknown[]) => ({ id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates });
    const daily = (aggregates: unknown[], on_exceed = "refuse") => ({ id: "daily", subject: "refunds-x", on_exceed, grants: [{ action: " REFUND_CHARGE_K3 " }], aggregates });
    const ask = async () => (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    const draft = (cards: unknown[]) => { s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards }; };
    // 1. Held per refund, refused past the day's total: signed.
    // As Coach drafts it: exactly the Cards the rules they state give.
    draft(ruled(s.grants, [each([]), daily([day(20_000)])]));
    expect(await ask()).toMatchObject({ outcome: "sign" });
    // 2. The same, plus a day's total on the held Card: not signed, and Coach hears both totals and what each does.
    draft([each([day(5000)]), daily([day(20_000)])]);
    const r = await ask();
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.dayTotalTwice("Refund a charge") });
    expect(String(r.answer)).toContain(`failed: the draft counts "Refund a charge"'s amount over a day on two Cards: 5000 on one whose on_exceed is "owner", and 20000 on one whose on_exceed is "refuse"`);
    // 3. Two day totals on the same amount, both refused, even on one Card: not signed.
    draft([daily([day(20_000), day(30_000)])]);
    expect((await ask()).note).toBe(WORDS.dayTotalTwice("Refund a charge"));
    // 4. An amount over a day beside a count over a day: not twice. A count of a money tool's calls is a total KIFF bounds it
    // by (kiff/cloud BoundedMoney), so the rules that hold both give a Card holding both, and it's signed.
    draft(ruled(s.grants, [daily([day(20_000), { quantity: "count", limit: 10, window: "calendar_day" }])]));
    expect(await ask()).toMatchObject({ outcome: "sign" });
    // 5. An amount over a day beside a total for each item: different totals, signed. (An hour's total isn't one an owner
    // can agree to: a notice's total without per is a call's or a day's, rules.ts limitsOf.)
    draft(ruled(s.grants, [daily([day(20_000), day(1000, { per: "charge" })])]));
    expect(await ask()).toMatchObject({ outcome: "sign" });
  });

  // 3.2 step 4, way (ii): a phone that signs tafs cloud's built set gets one request, tafs cloud's bytes, and its report is
  // approved only on KIFF's own record that the draft it made from them is issued for this agent.
  // 20 Dec: a taf a built set approves can't be made yet (the hand-over claims the key of the draft Coach's result names,
  // which the built set replaces), so tafs cloud offers it only where TAFS_BUILT_CARDS is on. Off, a phone that says it
  // signs the built set gets Coach's own draft on the cards step, on the tap and on /check, as before the built set.
  it("built_cards: off by default, a phone that offers the built set signs Coach's draft on the cards step", async () => {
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
    for (const [flag, step] of [[undefined, "cards"], ["off", "cards"], ["acct_other", "cards"], ["on", "built_cards"]] as const) {
      if (flag === undefined) delete process.env.TAFS_BUILT_CARDS; else process.env.TAFS_BUILT_CARDS = flag;
      const w = await world(s, { draft: "drf_1" }, { rulesFrom: cards });
      expect((await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can })).body, String(flag)).toMatchObject({ outcome: "sign", ask: { step } });
      const checked = (await w.call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3", conversation: w.agents.events.get(w.stored.session) ?? [], can })).body;
      expect(checked, String(flag)).toMatchObject(step === "cards" ? { outcome: "ok" } : { outcome: "ok", step: "built_cards" });
      if (step === "cards") expect(checked, String(flag)).not.toHaveProperty("request");
    }
    process.env.TAFS_BUILT_CARDS = "on";
  });

  // Bench 01 (21 Dec): Coach's draft was accepted again, and the built set's preview named the draft it was asked by, at a
  // version KIFF no longer held: a 409, and nothing signed. The set names the draft read, and a draft that moved before its
  // preview is read once more and built over, never read again by the person.
  // Bench 07 (21 Dec): no once-per-charge count held, and nothing said whether KIFF's preview had filled one. The log says
  // how many totals the preview filled from a tool's data, counts alone.
  it("built_cards: logs how many totals KIFF's preview filled from a tool's data", async () => {
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" }];
    s.grants = [grant({ status: "connected" }, { tools })];
    s.connections = [{ name: "refund_charge_k3", class: "money" }];
    const each = { id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [] };
    const daily = { id: "daily", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 20_000, window: "calendar_day" }] };
    const cards = ruled(s.grants, [each, daily]);
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards };
    const once = { quantity: "count", limit: 1, window: "lifetime", per: "charge", origin: "data" };
    s.previewFill = (c) => (c.on_exceed === "refuse" ? { ...c, aggregates: [...((c.aggregates as unknown[]) ?? []), once] } : c);
    const logged: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { logged.push(a.map(String).join(" ")); });
    try {
      await (await world(s, { draft: "drf_1" }, { rulesFrom: cards })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] });
    } finally {
      spy.mockRestore();
    }
    const read = logged.map((l) => /"event":"built_preview_read","cards":\d+,"data_totals":(\d+)/.exec(l)?.[1]).filter(Boolean);
    expect(read).toEqual(["1"]);
  });

  it("built_cards: the set replaces the draft read, and one that moved before its preview is read again once", async () => {
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" },
      { tool: "get_charge", name: "get_charge_k3", title: "Read a charge", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    s.connections = [{ name: "refund_charge_k3", class: "money" }, { name: "get_charge_k3", class: "read" }];
    const each = { id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [] };
    const daily = { id: "daily", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 20_000, window: "calendar_day" }] };
    const reads = { id: "reads", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "get_charge_k3" }], aggregates: [{ quantity: "count", limit: 10_000, window: "calendar_day", origin: "guard" }] };
    const cards = ruled(s.grants, [each, daily, reads]);
    s.previewReplaces = true;
    const approve = async (shown: string) => (await (await world(s, { draft: "drf_1" }, { rulesFrom: cards })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: shown, can: ["built_cards"] })).body;
    const named = () => (s.previewed?.at(-1) as { replaces?: unknown } | undefined)?.replaces;
    // Replaced by Coach's later draft: the set replaces that one, at its version.
    s.drafts.drf_1 = { status: "replaced", version: "v3", agent_id: "refunds-x", label: "Refunds", cards, replaced_by: "drf_2" };
    s.drafts.drf_2 = { status: "draft", version: "v1", agent_id: "refunds-x", label: "Refunds", cards };
    expect(await approve("v1")).toMatchObject({ outcome: "sign", ask: { step: "built_cards" } });
    expect(named()).toEqual({ draft: "drf_2", version: "v1" });
    // Accepted again between its read and the preview: read once more, so the person hears what is true, that the draft
    // changed since it was shown, never that KIFF's preview couldn't be read; nothing they didn't see is signed.
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards };
    let moves = 1;
    s.onPreview = () => { if (moves-- > 0) s.drafts.drf_1!.version = "v4"; };
    const before = s.previews?.length ?? 0;
    expect(await approve("v3")).toMatchObject({ outcome: "read_again", note: WORDS.outOfDate });
    expect((s.previews?.length ?? 0) - before).toBe(2);
    expect(named()).toEqual({ draft: "drf_1", version: "v4" });
    // Shown the latest, it signs over it.
    s.onPreview = undefined;
    expect(await approve("v4")).toMatchObject({ outcome: "sign", ask: { step: "built_cards" } });
    expect(named()).toEqual({ draft: "drf_1", version: "v4" });
    // Moving again at every preview: one more read only, then read again as before. The mover stops after five, so a
    // retry with no bound ends here too, with more previews than two.
    s.drafts.drf_1!.version = "v3";
    let n = 3;
    s.onPreview = () => { if (n < 8) s.drafts.drf_1!.version = `v${++n}`; };
    let at = s.previews?.length ?? 0;
    expect(await approve("v3")).toMatchObject({ outcome: "read_again", note: WORDS.cardsUnread });
    expect((s.previews?.length ?? 0) - at).toBe(2);
    // A 409 that isn't a move (another agent holds a Card id): read again, with no second preview.
    s.drafts.drf_1!.version = "v3";
    s.onPreview = undefined;
    s.previewReplaces = false;
    s.previewDown = 409;
    at = s.previews?.length ?? 0;
    expect(await approve("v3")).toMatchObject({ outcome: "read_again", note: WORDS.cardsUnread });
    expect((s.previews?.length ?? 0) - at).toBe(1);
    s.previewDown = undefined;
    s.previewReplaces = true;
    // A draft that moved and was then issued or dropped is never built over: read again, after the one read.
    for (const status of ["confirmed", "discarded"]) {
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards };
      let once = 1;
      s.onPreview = () => { if (once-- > 0) Object.assign(s.drafts.drf_1!, { version: "v4", status }); };
      at = s.previews?.length ?? 0;
      expect(await approve("v3")).toMatchObject({ outcome: "read_again", note: WORDS.cardsUnread });
      expect((s.previews?.length ?? 0) - at).toBe(1);
    }
  });

  it("built_cards: the phone signs tafs cloud's built set as one request, and its report is approved only on KIFF's issued draft", async () => {
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" },
      { tool: "get_charge", name: "get_charge_k3", title: "Read a charge", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    s.connections = [{ name: "refund_charge_k3", class: "money" }, { name: "get_charge_k3", class: "read" }];
    const day = (limit: number) => ({ quantity: "sum(amount)", limit, window: "calendar_day" });
    const each = { id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [] };
    const daily = { id: "daily", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [day(20_000)] };
    const reads = { id: "reads", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "get_charge_k3" }], aggregates: [{ quantity: "count", limit: 10_000, window: "calendar_day", origin: "guard" }] };
    const cards = ruled(s.grants, [each, daily, reads]);
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards };
    const w = await world(s, { draft: "drf_1" }, { rulesFrom: cards });
    // Without built_cards in can: today's cards step, unchanged.
    expect((await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    const w2 = await world(s, { draft: "drf_1" }, { rulesFrom: cards });
    const r = (await w2.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body;
    expect(r).toMatchObject({ outcome: "sign", ask: { step: "built_cards", scheme: "kiff.request.v1", message: "", key: "critical" } });
    const asked = r.ask as { id: string; request: { method: string; path: string; body: { agent_id: string; label: string; cards: unknown[] } } };
    expect(asked.request).toMatchObject({ method: "POST", path: "/v1/me/agent-drafts", body: { agent_id: "refunds-x", label: "Refunds" } });
    expect(asked.request.body.cards.length).toBeGreaterThan(0);
    // The phone shows KIFF's preview of exactly the body it signs, and that body carries what KIFF previewed it over.
    // It replaces Coach's waiting draft at the version checked, inside the bytes signed (the owner, item 11: (2)).
    expect(s.previewed?.at(-1)).toEqual({ agent_id: "refunds-x", label: "Refunds", cards: asked.request.body.cards, replaces: { draft: "drf_1", version: "v3" } });
    expect(asked.request.body).toMatchObject({ openings_digest: NOTHING_ADDED });
    expect((r.ask as { preview: { cards: unknown[] } }).preview.cards).toHaveLength(asked.request.body.cards.length);
    // KIFF's preview unread: nothing is signed, read again.
    s.previewDown = 503;
    const w3 = await world(s, { draft: "drf_1" }, { rulesFrom: cards });
    expect((await w3.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body).toMatchObject({ outcome: "read_again" });
    s.previewDown = undefined;
    const report = (body: unknown) => w2.call("POST", `${ASK}/${asked.id}`, body, { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" });
    // A draft KIFF made for another agent, or one not issued: never approved.
    s.drafts.drf_other = { status: "confirmed", version: "v1", agent_id: "someone-else", cards: [] };
    expect((await report({ result: "confirmed", draft: "drf_other" })).body).toMatchObject({ outcome: "answered" });
    expect(w2.told()?.answer).not.toBe("approved");
  });

  // The bench's own runs (20 Dec): the e2e confirms drafts itself through /check, which never took the built path, so every
  // run measured Coach's hand-shaped Cards. With `can` naming built_cards, /check answers what the tap would sign, through the
  // same functions (builtSetFor): the step, KIFF's draft route with the built body, and KIFF's preview of exactly that body.
  it("built_cards on /check: answers the tap's own step, request and preview, with nothing signed or kept", async () => {
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" },
      { tool: "get_charge", name: "get_charge_k3", title: "Read a charge", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    s.connections = [{ name: "refund_charge_k3", class: "money" }, { name: "get_charge_k3", class: "read" }];
    const day = (limit: number) => ({ quantity: "sum(amount)", limit, window: "calendar_day" });
    const each = { id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [] };
    const daily = { id: "daily", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [day(20_000)] };
    const reads = { id: "reads", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "get_charge_k3" }], aggregates: [{ quantity: "count", limit: 10_000, window: "calendar_day", origin: "guard" }] };
    const cards = ruled(s.grants, [each, daily, reads]);
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards };
    const w = await world(s, { draft: "drf_1" }, { rulesFrom: cards });
    const conversation = w.agents.events.get(w.stored.session) ?? [];
    const check = async (can?: string[]) => (await w.call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3", conversation, ...(can ? { can } : {}) })).body;
    // Without built_cards: Coach's draft checked, as before, and no step.
    const plain = await check();
    expect(plain).toMatchObject({ outcome: "ok", version: "v3" });
    expect(plain.step).toBeUndefined();
    // With it: the tap's own step and request, and KIFF's preview of exactly the body.
    const built = await check(["built_cards"]);
    expect(built).toMatchObject({ outcome: "ok", version: "v3", step: "built_cards" });
    const request = built.request as { method: string; path: string; body: { agent_id: string; label: string; cards: unknown[] } };
    expect(request).toMatchObject({ method: "POST", path: "/v1/me/agent-drafts", body: { agent_id: "refunds-x", label: "Refunds", openings_digest: NOTHING_ADDED } });
    expect(s.previewed?.at(-1)).toEqual({ agent_id: "refunds-x", label: "Refunds", cards: request.body.cards, replaces: { draft: "drf_1", version: "v3" } });
    expect((built.preview as { cards: unknown[] }).cards).toHaveLength(request.body.cards.length);
    // Nothing signed or kept: no ask stored, no draft made or confirmed.
    expect(s.drafts.drf_1!.status).toBe("draft");
    // KIFF's preview unread: read again, never an ok without it.
    s.previewDown = 503;
    expect(await check(["built_cards"])).toMatchObject({ outcome: "read_again" });
    s.previewDown = undefined;
  });

  // Bench, 20 Dec: KIFF's preview answered 400 to every built body. A Card of Coach's draft kept beside the built ones came as
  // KIFF's draft view served it (a grant's gate, class and title, the Card's lines), and KIFF reads each Card it's sent
  // strictly. The body sent sets those aside; the checks still read the set as served.
  it("built_cards: a kept Card of Coach's draft is sent without the words KIFF served on it", async () => {
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" },
      { tool: "get_charge", name: "get_charge_k3", title: "Read a charge", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    s.connections = [{ name: "refund_charge_k3", class: "money" }, { name: "get_charge_k3", class: "read" }];
    const each = { id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [] };
    const daily = { id: "daily", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 20_000, window: "calendar_day" }] };
    const reads = { id: "reads", subject: "refunds-x", on_exceed: "refuse", lines: ["Reads charges: KIFF adds it."],
      grants: [{ action: "get_charge_k3", gate: "none", tool_class: "read", title: "Read a charge", kind_known: true }],
      aggregates: [{ quantity: "count", limit: 10_000, window: "calendar_day", origin: "guard", unit: "calls" }] };
    const cards = ruled(s.grants, [each, daily, reads]);
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards };
    const w = await world(s, { draft: "drf_1" }, { rulesFrom: cards });
    const conversation = w.agents.events.get(w.stored.session) ?? [];
    const r = (await w.call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3", conversation, can: ["built_cards"] })).body;
    expect(r).toMatchObject({ outcome: "ok", step: "built_cards" });
    const sent = (s.previewed?.at(-1) as { cards: Array<Record<string, unknown>> }).cards;
    const kept = sent.find((c) => (c.grants as Array<{ action: string }>).some((g) => g.action === "get_charge_k3"))!;
    expect(kept).toBeDefined();
    for (const f of KIFF_SHOWN_ON_CARD) expect(kept).not.toHaveProperty(f);
    for (const g of kept.grants as Array<Record<string, unknown>>) for (const f of KIFF_SHOWN_ON_GRANT) expect(g).not.toHaveProperty(f);
    for (const a of kept.aggregates as Array<Record<string, unknown>>) for (const f of KIFF_SHOWN_ON_LINE) expect(a).not.toHaveProperty(f);
    // The Card's own terms stay: its action, its total, KIFF's guard mark.
    expect(kept.aggregates).toEqual([{ quantity: "count", limit: 10_000, window: "calendar_day", origin: "guard" }]);
  });

  // A plain read goes ahead (readAsksUnquoted): bench 01, 20 Dec, re-agreed the charges list as asking the owner after a
  // refusal said to refuse past its limit. Here the read is no money lookup: KIFF serves it as reading only.
  it("refuses a plain read agreed as asking, whatever the brief says: holds are for money, deletes, the irreversible and over a limit", async () => {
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
      ownerAsks(w.agents.events.get(w.stored.session)!, w.stored.session, w.stored.id, agreed);
      const rules = (justified(s.grants, agreed).rules as Array<Record<string, unknown>>).map((r) => (r.tool === "list_charges" ? { ...r, line } : r));
      w.agents.show(w.stored, { type: "notice", id: "rules-r", tone: "info", text: "Refunds up to €50 each ask you, €200 a day; listing charges asks you each time.", rules });
      w.agents.show(w.stored, { type: "confirm", id: "ok-rules-r", text: "Agree?", agrees: "rules-r", options: [{ value: "agree", label: "Agree" }] });
      const list = w.agents.events.get(w.stored.session)!;
      list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: "ok-rules-r", type: "confirm", answer: "agree", words: "Agree" } } as never);
      return (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    };
    expect(REDRAFT_CODES.has("rules_read_asks")).toBe(true);
    const r = await ask(`Lists charges, asking you each time: "${OWNER_BRIEF_NEEDS}"`);
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.readAsks("List charges") });
    expect(r.answer).toContain(READ_ASKS("List charges"));

  });

  // A figure that lets calls run unasked, or lets more through, is the person's own number (figuresUnspoken): bench 16, 20 Dec,
  // signed Coach's own "200 a day" on the browser's reads, the same in its rules, Cards and notice. The rules here are
  // 06's, agreed in a notice that states them; only what the owner wrote changes.
  // Bench 09 (21 Dec): the money Cards ordered a day total Coach had put in the agreed rules, and the rules check refused
  // that same figure in the same answer, so no redraft could pass. A figure the owner never wrote is answered first, alone.
  it("never prescribes money Cards from a figure the owner never wrote: the figure is answered first, alone", async () => {
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" },
      { tool: "stripe_api_read", name: "read_charge_k3", title: "Read a charge", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    s.connections = [{ name: "refund_charge_k3", class: "money" }, { name: "read_charge_k3", class: "money" }];
    // The draft holds the per-call cap alone: its Cards differ from the rules, which would prescribe the day total too.
    const each = { id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [] };
    const lookups = { id: "lookups", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "read_charge_k3", opens: [{ class: "money" }], gate: "asks" }], aggregates: [] };
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards: ruled(s.grants, [each, lookups]) };
    const agreed = [{ tool: "refund_charge", over: "ask", limits: [{ quantity: "sum(amount)", window: "call", limit: 5000, over: "ask" }, { quantity: "sum(amount)", window: "calendar_day", limit: 20_000, over: "refuse" }] },
      { tool: "stripe_api_read", over: "ask" }];
    const w = await world(s, { draft: "drf_1" }, { rules: false });
    // The owner gave €50 a refund only: the €200 a day is Coach's.
    ownerAsks(w.agents.events.get(w.stored.session)!, w.stored.session, w.stored.id, "Refund up to €50 a refund on your own");
    w.agents.show(w.stored, { type: "notice", id: "rules-f", tone: "info", text: "Refunds up to €50 each, €200 a day; a charge read asks you each time.", ...justified(s.grants, agreed) });
    w.agents.show(w.stored, { type: "confirm", id: "ok-rules-f", text: "Agree?", agrees: "rules-f", options: [{ value: "agree", label: "Agree" }] });
    const list = w.agents.events.get(w.stored.session)!;
    list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: "ok-rules-f", type: "confirm", answer: "agree", words: "Agree" } } as never);
    const r = (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.figureUnspoken("Refund a charge") });
    expect(String(r.answer)).not.toContain("Draft it again with exactly these Cards");
  });

  // Only a tool KIFF classes money, a class it doesn't mark unknown, with an amount argument and no resource argument, takes a
  // day total Coach proposed: any other figure of Coach's is refused as before (figuresUnspoken).
  it("reads a money tool's amount argument from KIFF's list only for a write classed money, known, acting on no item", () => {
    expect(moneyAmountsOf([
      { name: "Pay_Invoice_k3", class: "money", amount_argument: "Amount" },
      { name: "send_credits", class: "write", amount_argument: "credits" },
      { name: "pay_unknown", class: "money", class_unknown: true, amount_argument: "amount" },
      { name: "refund_charge", class: "money", amount_argument: "amount", resource_argument: "charge" },
      { name: "list_charges", class: "money", read_only: true },
    ])).toEqual(new Map([["pay_invoice_k3", "amount"]]));
    expect(moneyAmountsOf(undefined)).toEqual(new Map());
  });

  it("lets a money day total Coach proposed through, by KIFF's amount argument for the tool under its own name, never on one acting on an item", async () => {
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" }];
    s.grants = [grant({ status: "connected" }, { tools })];
    const daily = { id: "daily", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 20_000, window: "calendar_day" }] };
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards: ruled(s.grants, [daily]) };
    const agreed = [{ tool: "refund_charge", over: "ask", limits: [{ quantity: "sum(amount)", window: "calendar_day", limit: 20_000, over: "ask" }] }];
    // The person gave no figure: €200 a day is the one Coach proposed, on the notice they agreed.
    const ask = async () => {
      const w = await world(s, { draft: "drf_1" }, { rules: false });
      ownerAsks(w.agents.events.get(w.stored.session)!, w.stored.session, w.stored.id, "Refund my customers when they ask");
      w.agents.show(w.stored, { type: "notice", id: "rules-p", tone: "info", text: "Refunds up to €200 a day; past that, it asks you.", ...justified(s.grants, agreed) });
      w.agents.show(w.stored, { type: "confirm", id: "ok-rules-p", text: "Agree?", agrees: "rules-p", options: [{ value: "agree", label: "Agree" }] });
      const list = w.agents.events.get(w.stored.session)!;
      list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: "ok-rules-p", type: "confirm", answer: "agree", words: "Agree" } } as never);
      return (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    };
    // KIFF serves the tool as money with no amount argument: Coach's figure, refused as before.
    s.connections = [{ name: "refund_charge_k3", class: "money" }];
    expect(await ask()).toMatchObject({ outcome: "answered", note: WORDS.figureUnspoken("Refund a charge") });
    // KIFF names its amount argument: the proposed day total is the person's, signed on the notice.
    s.connections = [{ name: "refund_charge_k3", class: "money", amount_argument: "amount" }];
    const r = await ask();
    expect(r.note).not.toBe(WORDS.figureUnspoken("Refund a charge"));
    expect(String(r.answer ?? "")).not.toContain("figures the owner never wrote");
    // A tool acting on one item of its own (a refund on a charge): KIFF bounds it once per item after the draft, though the
    // rule never says so, so a day total Coach proposed there is refused.
    s.connections = [{ name: "refund_charge_k3", class: "money", amount_argument: "amount", resource_argument: "charge" }];
    expect(await ask()).toMatchObject({ outcome: "answered", note: WORDS.figureUnspoken("Refund a charge") });
  });

  it("refuses a figure the owner never wrote, however the rules, Cards and notice agree, and signs once they wrote it", async () => {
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
    // What the owner wrote: their brief alone, or with the figures they gave.
    const ask = async (wrote?: unknown) => {
      const w = await world(s, { draft: "drf_1" }, { rules: false });
      ownerAsks(w.agents.events.get(w.stored.session)!, w.stored.session, w.stored.id, wrote);
      w.agents.show(w.stored, { type: "notice", id: "rules-f", tone: "info", text: "Refunds up to €50 each, €200 a day; a charge read asks you each time.", ...justified(s.grants, agreed) });
      w.agents.show(w.stored, { type: "confirm", id: "ok-rules-f", text: "Agree?", agrees: "rules-f", options: [{ value: "agree", label: "Agree" }] });
      const list = w.agents.events.get(w.stored.session)!;
      list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: "ok-rules-f", type: "confirm", answer: "agree", words: "Agree" } } as never);
      return (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    };
    expect(REDRAFT_CODES.has("rules_figure_unspoken")).toBe(true);
    const r = await ask();
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.figureUnspoken("Refund a charge") });
    expect(r.answer).toContain(FIGURE_UNSPOKEN([{ tool: "refund_charge", figure: "5000 on sum(amount), call" }, { tool: "refund_charge", figure: "20000 on sum(amount), calendar_day" }]));
    // Left out, never asked for: draft-the-card forbids asking a figure they didn't give, and its refusal says the same.
    expect(r.answer).toContain("never a question for them: leave it out");
    expect(r.answer).not.toMatch(/ask (them|the owner)/i);
    // One of the two written: the other is still not theirs.
    const one = await ask([{ tool: "refund_charge", limits: [agreed[0]!.limits![0]] }]);
    expect(one).toMatchObject({ outcome: "answered", note: WORDS.figureUnspoken("Refund a charge") });
    expect(one.answer).toContain(FIGURE_UNSPOKEN([{ tool: "refund_charge", figure: "20000 on sum(amount), calendar_day" }]));
    // Both written, as the owner gave them: signed.
    expect(await ask(agreed)).toMatchObject({ outcome: "sign" });
  });

  // Bench 06 on the builder path (20 Dec): its money lookup, agreed as asking each time, was refused over the built set, whose
  // Cards carry no gate of KIFF's. The checks now read KIFF's preview of exactly the built bytes, so the lookup passes only
  // where KIFF's own gate says it asks; with no gate served it's refused, and a preview of another set is read again.
  it("built_cards: the checks read KIFF's preview of the built set, its gate the only proof a read asks", async () => {
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" },
      { tool: "stripe_api_read", name: "read_charge_k3", title: "Read a charge", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    s.connections = [{ name: "refund_charge_k3", class: "money" }, { name: "read_charge_k3", class: "money" }];
    const each = { id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [] };
    const daily = { id: "daily", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 20_000, window: "calendar_day" }] };
    const lookups = { id: "lookups", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "read_charge_k3", opens: [{ class: "money" }], gate: "asks" }], aggregates: [] };
    const cards = ruled(s.grants, [each, daily, lookups]);
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards };
    // The owner agreed the refund's figures and that the charge read asks them each time (06's own rules).
    const agreed = [{ tool: "refund_charge", over: "ask", limits: [{ quantity: "sum(amount)", window: "call", limit: 5000, over: "ask" }, { quantity: "sum(amount)", window: "calendar_day", limit: 20_000, over: "refuse" }] },
      { tool: "stripe_api_read", over: "ask" }];
    const check = async () => {
      const w = await world(s, { draft: "drf_1" }, { rules: false });
      ownerAsks(w.agents.events.get(w.stored.session)!, w.stored.session, w.stored.id, agreed);
      w.agents.show(w.stored, { type: "notice", id: "rules-06", tone: "info", text: "Refunds up to €50 each, €200 a day; a charge read asks you each time.", ...justified(s.grants, agreed) });
      w.agents.show(w.stored, { type: "confirm", id: "ok-rules-06", text: "Agree?", agrees: "rules-06", options: [{ value: "agree", label: "Agree" }] });
      const list = w.agents.events.get(w.stored.session)!;
      list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: "ok-rules-06", type: "confirm", answer: "agree", words: "Agree" } } as never);
      return (await w.call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3", conversation: list, can: ["built_cards"] })).body;
    };
    // KIFF's preview serves the lookup's gate "asks": checked over that view, it's signed.
    s.previewGates = { read_charge_k3: "asks" };
    expect(await check()).toMatchObject({ outcome: "ok", step: "built_cards" });
    // KIFF serves no gate on it: unproved, refused on the built step (with the checks over the built Cards, which carry no
    // gate either, this case can't tell them from KIFF's view; the asks case above can).
    s.previewGates = {};
    expect(await check()).toMatchObject({ outcome: "answered", code: "rules_ask_unheld", step: "built_cards" });
    // A preview of another set (a Card left out): never checked, read again.
    s.previewGates = { read_charge_k3: "asks" };
    s.previewDrop = true;
    expect(await check()).toMatchObject({ outcome: "read_again" });
    s.previewDrop = undefined;
  });

  // The same lookup, agreed as asking each time, read over KIFF's previewed Cards: proved only by KIFF's served gate (askUnheld),
  // refused with none, and the preview's set must be the built one (sameBuiltSet), else it's never checked.
  it("built_cards: a read agreed as asking is proved by KIFF's previewed gate alone, over a preview of exactly the built set", () => {
    const grantOfTools = { id: "g_1", request: { tools: [{ tool: "read_charge", name: "read_charge_k3", read_only: true }] } } as unknown as ApprovalGrant;
    const rules: AgreedRule[] = [{ tool: "read_charge", over: "ask" }];
    const built = [{ id: "lookups", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "read_charge_k3", opens: [{ class: "money" }] }], aggregates: [] }];
    const previewed = (gate?: string) => built.map((c) => ({ ...c, lines: ["KIFF"], grants: c.grants.map((g) => ({ ...g, ...(gate ? { gate } : {}) })) }));
    expect(askUnheld([grantOfTools], previewed("asks"), rules)).toBeUndefined();
    expect(askUnheld([grantOfTools], previewed(), rules)).toMatchObject({ action: "read_charge_k3", gate: "" });
    expect(askUnheld([grantOfTools], built, rules)).toBeDefined();
    expect(sameBuiltSet(built, previewed("asks"))).toBe(true);
    expect(sameBuiltSet(built, [])).toBe(false);
    expect(sameBuiltSet(built, [{ ...built[0], grants: [{ action: "list_charges_k3" }] }])).toBe(false);
  });

  // The bench's tap (20 Dec): its Coach runs in a kiff/agents of its own, so tafs cloud holds none of its chat. The test
  // routes take the card's conversation from the caller, for a test account only, and decide and settle it with the apps'
  // own functions; asks made there and on the apps' tap never reach each other, and no Coach is told.
  it("the test tap: a test account's built set, decided and settled as the apps' tap does, from the caller's conversation", async () => {
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" }];
    s.grants = [grant({ status: "connected" }, { tools })];
    s.connections = [{ name: "refund_charge_k3", class: "money" }];
    const each = { id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [] };
    const daily = { id: "daily", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 20_000, window: "calendar_day" }] };
    const cards = ruled(s.grants, [each, daily]);
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards };
    const signature = { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" };
    const tapOn = async (testAccounts?: string[]) => {
      const w = await world(s, { draft: "drf_1" }, { rulesFrom: cards, ...(testAccounts ? { testAccounts } : {}) });
      const conversation = w.agents.events.get(w.stored.session) ?? [];
      const r = await w.call("POST", "/v1/test/approval", { component: "a1", conversation, grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] });
      return { w, r };
    };
    // Not a test account, or none named: as if there were no route.
    expect((await tapOn()).r.status).toBe(404);
    expect((await tapOn(["t_other"])).r.status).toBe(404);
    const { w, r } = await tapOn(["t_acme"]);
    expect(r).toMatchObject({ status: 200, body: { outcome: "sign", ask: { step: "built_cards" } } });
    // A key, even the test account's own: refused on both routes, never a person's tap.
    const keyed = await w.call("POST", "/v1/test/approval", { component: "a1", conversation: [], grant: "g_1" }, {}, undefined, "taf-key");
    expect(keyed.status).toBe(403);
    expect((await w.call("POST", "/v1/test/approval/ask_x", { component: "a1", result: "confirmed" }, {}, undefined, "taf-key")).status).toBe(403);
    const asked = r.body.ask as { id: string; request: { body: { cards: unknown[] } } };
    // A card the conversation never showed: none.
    const unseen = await w.call("POST", "/v1/test/approval", { component: "a9", conversation: w.agents.events.get(w.stored.session) ?? [], grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] });
    expect(unseen.status).toBe(404);
    // The apps' report route never finds the test route's ask.
    expect((await w.call("POST", `${ASK}/${asked.id}`, { result: "confirmed", draft: "drf_built" }, signature)).status).not.toBe(200);
    // KIFF's own record is the only proof: the draft it made from the signed set, issued for this agent, holding every term.
    s.drafts.drf_built = { status: "confirmed", version: "v1", agent_id: "refunds-x", cards: asked.request.body.cards, replaces: { draft: "drf_1", version: "v3" } };
    const settled = await w.call("POST", `/v1/test/approval/${asked.id}`, { component: "a1", result: "confirmed", draft: "drf_built" }, signature);
    expect(settled).toMatchObject({ status: 200, body: { outcome: "answered", answer: "approved" } });
    // No Coach is told: the card in tafs cloud's own chat waits as it did.
    expect(w.told()).toBeUndefined();
    // An ask the apps' tap made is never found through the test route.
    const apps = (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body;
    expect(apps).toMatchObject({ outcome: "sign" });
    expect((await w.call("POST", `/v1/test/approval/${(apps.ask as { id: string }).id}`, { component: "a1", result: "confirmed", draft: "drf_built" }, signature)).status).not.toBe(200);
  });

  // 2.4's last piece: the guard's digest line is read from KIFF's grammar, so a change there reaches the digest alone.
  it("lines KIFF's guard in the digest from KIFF's own grammar, never a literal", async () => {
    const { KIFF_GUARD_DIGEST } = await import("../src/cloud/approval.js");
    const { KIFF_GUARD } = await import("../src/cloud/card-grammar.js");
    expect(KIFF_GUARD_DIGEST).toEqual({ quantity: KIFF_GUARD.quantity, limit: KIFF_GUARD.limit, window: KIFF_GUARD.window, origin: "guard" });
  });

  // KIFF appends one refund per charge, from the tool's data and marked its own, to a refund Card with none (kiff/cloud
  // draftOnePerObject): its digest lines it after every opening, as Go writes the aggregate, so it's read past only so.
  it("built_cards: KIFF's one-per-object count is held only after the signed totals, in its shape, through the digest", () => {
    const day = { quantity: "sum(amount)", limit: 20_000, window: "calendar_day" };
    const once = { quantity: "count", limit: 1, window: "lifetime", per: "charge", origin: "data" };
    const refused = { id: "refunds-x-refund-refused", subject: "refunds-x", domain: "gateway", on_exceed: "refuse", grants: [{ action: "refund_k3", opens: [] }], aggregates: [day] };
    // As KIFF's view serves it, with a field of its own beside the one it appended ("measure"), never in its digest line.
    const asKIFF = [{ ...refused, lines: ["KIFF's line"], aggregates: [day, { ...once, measure: "calls" }], grants: [{ action: "refund_k3", opens: [{ class: "irreversible" }] }] }];
    const lines = ['["opening","refunds-x-refund-refused","refund_k3","irreversible","",""]',
      String.raw`["total","refunds-x-refund-refused","{\"quantity\":\"count\",\"limit\":1,\"window\":\"lifetime\",\"per\":\"charge\",\"origin\":\"data\"}"]`];
    const digestOf = (l: string[]) => `sha256:${createHash("sha256").update(l.map((x) => `${x}\n`).join("")).digest("hex")}`;
    expect(heldWhy(asKIFF, [refused], digestOf(lines))).toBeUndefined();
    // Not in the digest the phone signed: never read past.
    expect(heldWhy(asKIFF, [refused], digestOf(lines.slice(0, 1)))).toMatchObject({ path: "openings_digest" });
    // Another shape, or before a signed total, is never KIFF's fill.
    expect(holdsSigned([{ ...asKIFF[0]!, aggregates: [day, { ...once, limit: 2 }] }], [refused], digestOf(lines))).toBe(false);
    expect(holdsSigned([{ ...asKIFF[0]!, aggregates: [once, day] }], [refused], digestOf(lines))).toBe(false);
  });

  // KIFF fills what happens past a Card's figures where the signed Card left it empty, and lines it in its digest first in
  // that Card's part, before the Card's totals (cloud openingsDigest): read past only through that line, in that order.
  it("built_cards: KIFF's on_exceed fill is held only through its digest line, before the Card's totals", () => {
    const day = { quantity: "sum(amount)", limit: 20_000, window: "calendar_day" };
    const once = { quantity: "count", limit: 1, window: "lifetime", per: "charge", origin: "data" };
    const signed = { id: "refunds-x-refund", subject: "refunds-x", domain: "gateway", grants: [{ action: "refund_k3" }], aggregates: [day] };
    const asKIFF = [{ ...signed, lines: ["KIFF's line"], on_exceed: "owner", aggregates: [day, once] }];
    const total = String.raw`["total","refunds-x-refund","{\"quantity\":\"count\",\"limit\":1,\"window\":\"lifetime\",\"per\":\"charge\",\"origin\":\"data\"}"]`;
    const filled = '["on_exceed","refunds-x-refund","owner"]';
    const digestOf = (l: string[]) => `sha256:${createHash("sha256").update(l.map((x) => `${x}\n`).join("")).digest("hex")}`;
    expect(heldWhy(asKIFF, [signed], digestOf([filled, total]))).toBeUndefined();
    // Not in the digest, or after the totals: never read past.
    expect(heldWhy(asKIFF, [signed], digestOf([total]))).toMatchObject({ path: "openings_digest" });
    expect(heldWhy(asKIFF, [signed], digestOf([total, filled]))).toMatchObject({ path: "openings_digest" });
    // One the signed Card named is the person's: KIFF changing it is never held.
    expect(holdsSigned([{ ...asKIFF[0]!, on_exceed: "refuse" }], [{ ...signed, on_exceed: "owner" }], digestOf([total]))).toBe(false);
  });

  // Bench 06, 20 Dec: KIFF confirmed the built set and tafs cloud read it as not issued. KIFF adds two things at create, in
  // the openings digest the phone signed: its guard on a Card with none, and an irreversible tool's openings in a grant
  // that named none. Those, and only those, are read past; every signed entry stays equal and nothing else is added.
  it("built_cards: KIFF's record holds the signed Cards with its own guard and openings added, and nothing else", () => {
    const guard = { quantity: "count", limit: 10_000, window: "calendar_day", origin: "guard" };
    const day = { quantity: "sum(amount)", limit: 20_000, window: "calendar_day" };
    const lookups = { id: "refunds-x-money-lookups", subject: "refunds-x", domain: "gateway", on_exceed: "owner", grants: [{ action: "read_charge_k3", opens: [{ class: "money" }] }], aggregates: [] };
    const refused = { id: "refunds-x-refund-refused", subject: "refunds-x", domain: "gateway", on_exceed: "refuse", grants: [{ action: "refund_k3", opens: [] }], aggregates: [day] };
    const signed = [lookups, refused];
    const served = (c: Record<string, unknown>, over: Record<string, unknown> = {}) => ({ ...c, lines: ["KIFF's line"], revision: 1, active: true, ...over });
    // As KIFF serves it after create: its guard on the Card with none, the openings it filled in the empty grant, and fields of
    // its own beside the signed ones (the bench's record showed "measure").
    const asKIFF = [served(lookups, { aggregates: [guard] }),
      served(refused, { aggregates: [{ ...day, measure: "effects" }], grants: [{ action: "refund_k3", opens: [{ class: "irreversible" }] }] })];
    // The digest KIFF's preview showed for exactly those additions (cloud draft_openings.go openingsDigest), as the phone signed it.
    const lines = ['["opening","refunds-x-refund-refused","refund_k3","irreversible","",""]', '["guard",0,"refunds-x-money-lookups","count",10000,"calendar_day","guard"]'];
    const digest = `sha256:${createHash("sha256").update(lines.map((l) => `${l}\n`).join("")).digest("hex")}`;
    expect(heldWhy(asKIFF, signed, digest)).toBeUndefined();
    // 1. Only what the preview committed to: no digest, or another, and nothing KIFF added is read past.
    expect(heldWhy(asKIFF, signed)).toMatchObject({ path: "openings_digest" });
    expect(holdsSigned(asKIFF, signed, "sha256:00")).toBe(false);
    // 2. Additive only: a signed entry removed, or a signed figure changed, is never held.
    expect(heldWhy([asKIFF[0], served(refused, { aggregates: [], grants: asKIFF[1]!.grants })], signed, digest)).toMatchObject({ card: "refunds-x-refund-refused", path: "card.aggregates" });
    expect(holdsSigned([asKIFF[0], served(refused, { aggregates: [{ ...day, limit: 20_001 }], grants: asKIFF[1]!.grants })], signed, digest)).toBe(false);
    // 3. It only narrows: a ceiling higher than KIFF's own, or a new operation, is never KIFF's addition.
    expect(holdsSigned([served(lookups, { aggregates: [{ ...guard, limit: 20_000 }] }), asKIFF[1]], signed, digest)).toBe(false);
    expect(holdsSigned([served(lookups, { aggregates: [guard], grants: [...lookups.grants, { action: "send_k3" }] }), asKIFF[1]], signed, digest)).toBe(false);
    // An opening beside a grant's signed ones is never filled by KIFF: refused.
    expect(holdsSigned([served(lookups, { aggregates: [guard], grants: [{ action: "read_charge_k3", opens: [{ class: "money" }, { class: "irreversible" }] }] }), asKIFF[1]], signed, digest)).toBe(false);
    // 5. A guard tag on an aggregate that widens is no guard of KIFF's, nor two guards on one Card.
    expect(holdsSigned([served(lookups, { aggregates: [{ quantity: "sum(amount)", limit: 999_999, window: "calendar_day", origin: "guard" }] }), asKIFF[1]], signed, digest)).toBe(false);
    expect(holdsSigned([served(lookups, { aggregates: [guard, guard] }), asKIFF[1]], signed, digest)).toBe(false);
    // A key the signed Card left out is read as empty: openings KIFF put in a grant signed with no "opens", or its guard on a
    // Card signed with no "aggregates", go through the digest, held under the digest that names them and refused under any
    // other (the builder makes grants with no "opens" key at all).
    const bareGrant = { id: "c1", subject: "refunds-x", domain: "gateway", on_exceed: "owner", grants: [{ action: "send_x" }] };
    const opened = served(bareGrant, { grants: [{ action: "send_x", opens: [{ class: "irreversible" }] }], aggregates: [guard] });
    const named = `sha256:${createHash("sha256").update(['["opening","c1","send_x","irreversible","",""]', '["guard",0,"c1","count",10000,"calendar_day","guard"]'].map((l) => `${l}\n`).join("")).digest("hex")}`;
    expect(heldWhy([opened], [bareGrant], NOTHING_ADDED)).toMatchObject({ path: "openings_digest" });
    expect(heldWhy([opened], [bareGrant])).toMatchObject({ path: "openings_digest" });
    expect(heldWhy([opened], [bareGrant], named)).toBeUndefined();
    // A Card nobody signed, in KIFF's record beside the signed ones (a money Card, say): never held.
    const unsigned = served({ id: "c2", subject: "refunds-x", domain: "gateway", on_exceed: "owner", grants: [{ action: "refund_k3", opens: [{ class: "money" }] }], aggregates: [] });
    expect(heldWhy([...asKIFF, unsigned], signed, digest)).toMatchObject({ card: "c2", path: "card" });
    expect(heldWhy([served(lookups), unsigned], [lookups], NOTHING_ADDED)).toMatchObject({ card: "c2", path: "card" });
    // A signed Card KIFF doesn't hold: never.
    expect(heldWhy([asKIFF[0]], signed, digest)).toMatchObject({ card: "refunds-x-refund-refused", path: "card" });
    // Nothing added: held as signed on the digest of nothing, or with no digest kept. A digest that promised KIFF's guard and
    // openings, on a record that lacks them, is not what was signed: refused.
    expect(holdsSigned([served(lookups), served(refused)], signed, NOTHING_ADDED)).toBe(true);
    expect(holdsSigned([served(lookups), served(refused)], signed)).toBe(true);
    expect(heldWhy([served(lookups), served(refused)], signed, digest)).toMatchObject({ path: "openings_digest" });
  });

  // Bench 06, 20 Dec, end to end: KIFF confirms the built set with its guard added to each Card that had none, as its
  // preview's openings digest said, and the report is approved on that record; under any other digest, never.
  it("built_cards: approved on KIFF's record with its guard added, as the digest the phone signed said, and never otherwise", async () => {
    const SIGNED = { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" };
    const guard = { quantity: "count", limit: 10_000, window: "calendar_day", origin: "guard" };
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount" }];
    s.grants = [grant({ status: "connected" }, { tools })];
    s.connections = [{ name: "refund_charge_k3", class: "money" }];
    const each = { id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [] };
    const daily = { id: "daily", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 20_000, window: "calendar_day" }] };
    const cards = ruled(s.grants, [each, daily]);
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards };
    const tap = async () => {
      const w = await world(s, { draft: "drf_1" }, { rulesFrom: cards });
      return { w, r: (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body };
    };
    const first = await tap();
    const signed = (first.r.ask as { request: { body: { cards: Array<{ id: string; aggregates?: unknown[] }> } } }).request.body.cards;
    const bare = signed.flatMap((c, i) => (c.aggregates ?? []).some((a) => (a as { origin?: string }).origin === "guard") ? [] : [i]);
    expect(bare.length).toBeGreaterThan(0);
    const lines = bare.map((i) => JSON.stringify(["guard", i, signed[i]!.id, "count", 10000, "calendar_day", "guard"]));
    s.previewDigest = `sha256:${createHash("sha256").update(lines.map((l) => `${l}\n`).join("")).digest("hex")}`;
    const record = signed.map((c, i) => (bare.includes(i) ? { ...c, aggregates: [...(c.aggregates ?? []), guard] } : c));
    s.drafts.drf_built = { status: "confirmed", version: "v1", agent_id: "refunds-x", cards: record, replaces: { draft: "drf_1", version: "v3" } };
    const { w, r } = await tap();
    expect((await w.call("POST", `${ASK}/${(r.ask as { id: string }).id}`, { result: "confirmed", draft: "drf_built" }, SIGNED)).body).toMatchObject({ answer: "approved" });
    // The same record under a digest that said nothing was added: KIFF's guard isn't read past, and nothing is approved.
    s.previewDigest = undefined;
    const again = await tap();
    expect(((await again.w.call("POST", `${ASK}/${(again.r.ask as { id: string }).id}`, { result: "confirmed", draft: "drf_built" }, SIGNED)).body as { answer: string }).answer).toMatch(/^failed: /);
  });

  it("built_cards: approved once KIFF says the draft made from the signed set is issued for this agent", async () => {
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" }];
    s.grants = [grant({ status: "connected" }, { tools })];
    s.connections = [{ name: "refund_charge_k3", class: "money" }];
    const each = { id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [] };
    const daily = { id: "daily", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 20_000, window: "calendar_day" }] };
    const cards = ruled(s.grants, [each, daily]);
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards };
    const w = await world(s, { draft: "drf_1" }, { rulesFrom: cards });
    const r = (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body;
    expect(r).toMatchObject({ outcome: "sign", ask: { step: "built_cards" } });
    const signed = (r.ask as { request: { body: { cards: Array<Record<string, unknown>> } } }).request.body.cards;
    // Each report in a world of its own, so what Coach hears is that report's answer.
    let last = w;
    const reportOn = async (draft: string) => {
      last = await world(s, { draft: "drf_1" }, { rulesFrom: cards });
      const again = (await last.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body;
      return last.call("POST", `${ASK}/${(again.ask as { id: string }).id}`, { result: "confirmed", draft }, { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" });
    };
    // An issued draft of this agent that isn't the set signed (an older one, in force already): never approved, so Coach
    // never hears "approved" while the owner's new limits never reached KIFF.
    s.drafts.drf_old = { status: "confirmed", version: "v1", agent_id: "refunds-x", cards: [] };
    const old = (await reportOn("drf_old")).body as { answer: string; note: string };
    expect(old.answer).toMatch(/^failed: /);
    // KIFF has that draft, issued: the owner reads what it is, never that KIFF has none.
    expect(old.note).toBe(WORDS.cardsNotIssued(WORDS.draftIs("confirmed")));
    s.drafts.drf_moved = { status: "confirmed", version: "v1", agent_id: "refunds-x", cards: signed.map((c, i) => (i ? c : { ...c, on_exceed: c.on_exceed === "owner" ? "refuse" : "owner" })) };
    expect(((await reportOn("drf_moved")).body as { answer: string }).answer).toMatch(/^failed: /);
    // Coach's own draft, issued by another path once the ask was made, is never this approval: it was never signed here.
    const pending = (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body;
    s.drafts.drf_1 = { ...s.drafts.drf_1, status: "confirmed", cards: signed };
    const coachs = await w.call("POST", `${ASK}/${(pending.ask as { id: string }).id}`, { result: "confirmed", draft: "drf_1" }, { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" });
    expect((coachs.body as { answer: string }).answer).toMatch(/^failed: /);
    s.drafts.drf_1 = { ...s.drafts.drf_1, status: "draft", cards };
    // KIFF's record of the signed set, with fields of its own beside them: approved.
    // KIFF's record of the set signed, holding every term but replacing nothing, or Coach's draft at another version: never
    // this approval, since the taf's claim wouldn't be Coach's draft's (the owner, item 11: (2)).
    const held = signed.map((c) => ({ ...c, revision: 1, active: true }));
    s.drafts.drf_none = { status: "confirmed", version: "v1", agent_id: "refunds-x", cards: held };
    expect(((await reportOn("drf_none")).body as { answer: string }).answer).toMatch(/^failed: /);
    s.drafts.drf_stale = { status: "confirmed", version: "v1", agent_id: "refunds-x", cards: held, replaces: { draft: "drf_1", version: "v2" } };
    expect(((await reportOn("drf_stale")).body as { answer: string }).answer).toMatch(/^failed: /);
    s.drafts.drf_9 = { status: "confirmed", version: "v1", agent_id: "refunds-x", cards: held, replaces: { draft: "drf_1", version: "v3" } };
    const done = await reportOn("drf_9");
    expect(done.body).toMatchObject({ outcome: "answered", answer: "approved" });
    expect(last.told()).toMatchObject({ answer: "approved" });
    // Coach's draft, which the built set replaced, is left to KIFF, which marks it replaced and moves its claim to the new
    // draft: discarding it would leave the taf no key (the owner, item 11: (2)).
    expect(s.discarded ?? []).toEqual([]);
    // A draft KIFF hasn't issued yet, for this agent, is never approved: the phone's word alone isn't KIFF's.
    const early = (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body;
    s.drafts.drf_8 = { status: "draft", version: "v1", agent_id: "refunds-x", cards: [] };
    const notYet = await w.call("POST", `${ASK}/${(early.ask as { id: string }).id}`, { result: "confirmed", draft: "drf_8" }, { "kiff-device-signature": "t=2026-10-16T12:00:20Z,v1=sig" });
    expect(notYet.body).toMatchObject({ outcome: "answered" });
    expect((notYet.body as { answer: string }).answer).toMatch(/^failed: /);
  });

  // A grant planque lists with no agent of its own gives the brief none of its tools: nothing to build from, so it's the cards
  // step over Coach's draft, never Coach's set signed as though tafs cloud built it.
  // A money write whose agreed figures give no Card KIFF signs is the owner's to answer: nothing was drafted, so
  // the owner reads that the rules leave it out, never that a Card's limit differs from the rules.
  it("built_cards: agreed figures that give a money write no Card ask the owner, and say nothing was drafted", async () => {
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
    const r = (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body;
    // The draft's own checks meet it first (money_rules); the built set's backstop (built_ask) says the same to the owner.
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesMissing("Refund a charge") });
    // KIFF's preview, read-only, comes before the checks (they read its gates); what they refuse is never signed.
  });

  it("built_cards: a built set the checks refuse is never signed", async () => {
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
    // The builder's own set, with a Card on a tool this connection doesn't have: the same checks Coach's draft met refuse it.
    const buildCards: typeof cardsFor = (brief) => [...cardsFor(brief), { id: "extra", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "send_sms_k9" }], aggregates: [{ quantity: "count", limit: 5, window: "calendar_day" }] } as unknown as ReturnType<typeof cardsFor>[number]];
    const w = await world(s, { draft: "drf_1" }, { rulesFrom: cards, buildCards });
    const r = (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body;
    expect(r).toMatchObject({ outcome: "answered" });
    expect(String(r.answer)).toContain("send_sms_k9");
    // KIFF's preview, read-only, comes before the checks (they read its gates); what they refuse is never signed.
    // The same builder's set without that Card is signed: what refused it was the Card, not the seam.
    const w2 = await world(s, { draft: "drf_1" }, { rulesFrom: cards, buildCards: (brief) => cardsFor(brief) });
    expect((await w2.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body).toMatchObject({ outcome: "sign", ask: { step: "built_cards" } });
  });

  // E1 L1 B20 (E4 3a): on built_cards, Coach's draft is only which tools the taf gets. A draft with no shape of the agreed
  // rules (one Card over both tools: no opening, no cap, no total) is signed as the built set, which every shape check reads.
  // The same draft on the cards step, signed as it is, is refused: there it is what the owner signs.
  it("built_cards: a Coach draft that only covers the tools is signed as the built set; on the cards step it is refused", async () => {
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_g1", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" },
      { tool: "get_charge", name: "get_charge_g1", title: "Read a charge", read_only: true }];
    // Each tool named with its grant's suffix (g_1), as planque names it: a name with another suffix matches no rule, and
    // the builder builds nothing for it.
    s.grants = [grant({ status: "connected" }, { tools })];
    s.connections = [{ name: "refund_charge_g1", class: "money" }, { name: "get_charge_g1", class: "read" }];
    const each = { id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_g1", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [] };
    const daily = { id: "daily", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_g1", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 20_000, window: "calendar_day" }] };
    const reads = { id: "reads", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "get_charge_g1" }], aggregates: [{ quantity: "count", limit: 10_000, window: "calendar_day", origin: "guard" }] };
    // The rules the owner agreed: €50 a refund asked past, €200 a day refused, the read going ahead.
    const agreed = ruled(s.grants, [each, daily, reads]);
    const shapeless = [{ id: "all", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_g1" }, { action: "get_charge_g1" }], aggregates: [] }];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards: shapeless };
    const w = await world(s, { draft: "drf_1" }, { rulesFrom: agreed });
    const r = (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body;
    expect(r).toMatchObject({ outcome: "sign", ask: { step: "built_cards" } });
    const signed = (r.ask as { request: { body: { cards: Array<{ on_exceed: string; grants: Array<Record<string, unknown>>; aggregates: unknown[] }> } } }).request.body.cards;
    // Nothing of Coach's Card is signed: the refund's two Cards and nothing else over it, as the agreed rules build them.
    expect(signed.some((c) => c.grants.length === 2)).toBe(false);
    const refund = signed.filter((c) => c.grants.some((g) => g.action === "refund_charge_g1"));
    expect(refund.map((c) => c.on_exceed).sort()).toEqual(["owner", "refuse"]);
    for (const c of refund) expect(c.grants[0]).toMatchObject({ opens: [{ class: "money", within: true }] });
    // The cards step signs Coach's draft as it is, so every shape check reads it, and it is refused.
    const w2 = await world(s, { draft: "drf_1" }, { rulesFrom: agreed });
    expect((await w2.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "answered" });
    // Nothing built (a grant with no agent of its own): Coach's draft is what's signed, so it meets every check, and is refused.
    const g = s.grants[0]!;
    const { agent: _agent, ...request } = g.request;
    s.grants = [{ ...g, request, digest: sha256(request) }];
    const w3 = await world(s, { draft: "drf_1" }, { rulesFrom: agreed });
    expect((await w3.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body).toMatchObject({ outcome: "answered" });
  });

  // E1 L1 B21 (E4 3a′): the combined steps sign the built set too, for a phone that says it can (`built_combined`): planque's
  // approve and KIFF's draft route under one kiff.requests.v1, the route's body tafs cloud's built Cards, KIFF's preview of
  // them beside it, and no `kiff` draft to confirm. Coach's draft is read for what it covers alone. A phone that didn't say
  // so gets the step as before, over Coach's draft, every check read. The report is approved only on KIFF's new draft holding
  // every term signed, with the connection in.
  describe("the combined steps sign the built set (built_combined)", () => {
    const SIGNED = { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" };
    const tools = [{ tool: "refund_charge", name: "refund_charge_g1", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" },
      { tool: "get_charge", name: "get_charge_g1", title: "Read a charge", read_only: true }];
    const each = { id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_g1", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [] };
    const daily = { id: "daily", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_g1", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 20_000, window: "calendar_day" }] };
    const reads = { id: "reads", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "get_charge_g1" }], aggregates: [{ quantity: "count", limit: 10_000, window: "calendar_day", origin: "guard" }] };
    const shapeless = [{ id: "all", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_g1" }, { action: "get_charge_g1" }], aggregates: [] }];
    const API = { kind: "api_key", api: { url: "https://example.com/desk/openapi.json", digest: "a".repeat(64), base: "https://desk.example.com/v1", auth: { in: "header", name: "X-Desk-Key" } } };
    const steps = [
      { step: "tools_and_cards", g: () => grant({ status: "pending", connected: [{ tool: "get_charge" }] }, { tools }) },
      { step: "key_and_cards", g: () => grant({}, { ...API, tools }) },
    ] as const;
    async function asked(step: (typeof steps)[number], can: string[]) {
      const s = services();
      const g = step.g();
      s.grants = [g];
      s.connections = [{ name: "refund_charge_g1", class: "money" }, { name: "get_charge_g1", class: "read" }];
      const agreed = ruled(s.grants, [each, daily, reads]);
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards: shapeless };
      const w = await world(s, { draft: "drf_1" }, { rulesFrom: agreed });
      const r = (await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(g.request), draft: "drf_1", shown_draft: "v3", can: [step.step, ...can] })).body;
      return { s, w, r, g };
    }
    for (const step of steps) {
      it(`${step.step}: signs planque's approve and the built Cards as one, with KIFF's preview, and never Coach's draft`, async () => {
        const { r, s, g } = await asked(step, ["built_combined"]);
        expect(r).toMatchObject({ outcome: "sign", ask: { step: step.step, scheme: "kiff.requests.v1", message: "", key: "critical", planque: { grant: "g_1", body: { digest: g.digest } } } });
        const a = r.ask as { kiff?: unknown; request: { method: string; path: string; body: { agent_id: string; cards: Array<{ grants: Array<Record<string, unknown>> }> } }; preview: { cards: unknown[] } };
        expect(a.kiff).toBeUndefined();
        expect(a.request).toMatchObject({ method: "POST", path: "/v1/me/agent-drafts", body: { agent_id: "refunds-x", label: "Refunds" } });
        expect(a.request.body.cards.some((c) => c.grants.length === 2)).toBe(false);
        expect(a.request.body.cards.filter((c) => c.grants.some((x) => x.action === "refund_charge_g1"))).toHaveLength(2);
        expect(s.previewed?.at(-1)).toMatchObject({ agent_id: "refunds-x", cards: a.request.body.cards });
        expect(a.preview.cards).toHaveLength(a.request.body.cards.length);
      });
      it(`${step.step}: without built_combined, Coach's draft is what's signed, so its shapes are read and it is refused`, async () => {
        const { r } = await asked(step, []);
        expect(r).toMatchObject({ outcome: "answered" });
      });
      // Off for the account (TAFS_BUILT_CARDS, 20 Dec), a phone's built_combined is as if unsaid: Coach's draft, as before.
      it(`${step.step}: with the built set off, built_combined is as if unsaid: Coach's draft is read and refused`, async () => {
        delete process.env.TAFS_BUILT_CARDS;
        try {
          const { r } = await asked(step, ["built_combined"]);
          expect(r).toMatchObject({ outcome: "answered" });
        } finally { process.env.TAFS_BUILT_CARDS = "on"; }
      });
    }
    // What's signed is the built set with Coach's Cards for tools the builder doesn't build kept beside it (withBuilt), so
    // those Cards meet every shape check too: here a write agreed with no figure and no ask, which the builder leaves to
    // Coach, on a Card counting it once in its whole life (lifetime_cap). Refused on both steps, never signed.
    for (const step of [...steps.map((x) => x.step), "built_cards"] as const) {
      it(`${step}: a Card of Coach's kept beside the built set meets every check: a shape it fails is refused`, async () => {
        const s = services();
        const send = { tool: "send_reply", name: "send_reply_g1", title: "Send a reply" };
        const g0 = step === "built_cards" ? grant({ status: "connected" }, { tools }) : steps.find((x) => x.step === step)!.g();
        const g = { ...g0, request: { ...g0.request, tools: [...tools, send] } };
        g.digest = sha256(g.request);
        s.grants = [g];
        s.connections = [{ name: "refund_charge_g1", class: "money" }, { name: "get_charge_g1", class: "read" }, { name: "send_reply_g1", class: "write" }];
        const agreed = ruled(s.grants, [each, daily, reads, { id: "send", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "send_reply_g1" }], aggregates: [] }]);
        // Coach's draft as agreed in every other Card, so the one lifetime cap is what's left to refuse.
        const capped = agreed.map((c) => ((c as { id: string }).id === "send" ? { ...(c as object), aggregates: [{ quantity: "count", limit: 1, window: "lifetime" }] } : c));
        s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards: capped };
        const w = await world(s, { draft: "drf_1" }, { rulesFrom: agreed });
        const can = step === "built_cards" ? ["built_cards"] : [step, "built_combined"];
        const r = (await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(g.request), draft: "drf_1", shown_draft: "v3", can })).body;
        expect(r).toMatchObject({ outcome: "answered" });
        expect(String(r.answer)).toContain("in its whole life");
        // KIFF's preview, read-only, comes before the checks (they read its gates); what they refuse is never signed.
      });
    }
    it("approves the report only with the connection in and KIFF's new draft holding every term signed", async () => {
      const { s, w, r } = await asked(steps[0], ["built_combined"]);
      const a = r.ask as { id: string; request: { body: { cards: unknown[] } } };
      const report = (body: unknown) => w.call("POST", `${ASK}/${a.id}`, body, SIGNED);
      // KIFF made the draft, but the tools aren't in: not approved.
      s.drafts.drf_new = { status: "confirmed", version: "v1", agent_id: "refunds-x", cards: a.request.body.cards, replaces: { draft: "drf_1", version: "v3" } };
      expect((await report({ result: "confirmed", draft: "drf_new" })).body.answer).toMatch(/^failed: /);
    });
    it("approves with the connection in, never on Coach's own draft, and leaves Coach's draft to KIFF, which marks it replaced", async () => {
      const { s, w, r } = await asked(steps[0], ["built_combined"]);
      const a = r.ask as { id: string; request: { body: { cards: unknown[] } } };
      s.grants = [grant({ status: "connected", connected: [{ tool: "get_charge" }] }, { tools })];
      // Coach's draft named, or a draft of other Cards: not this approval.
      s.drafts.drf_other = { status: "confirmed", version: "v1", agent_id: "refunds-x", cards: shapeless };
      const r1 = await w.call("POST", `${ASK}/${a.id}`, { result: "confirmed", draft: "drf_other" }, SIGNED);
      expect(r1.body.answer).toMatch(/^failed: /);
      const again = await asked(steps[0], ["built_combined"]);
      const b = again.r.ask as { id: string; request: { body: { cards: unknown[] } } };
      again.s.grants = [grant({ status: "connected", connected: [{ tool: "get_charge" }] }, { tools })];
      again.s.drafts.drf_new = { status: "confirmed", version: "v1", agent_id: "refunds-x", cards: b.request.body.cards, replaces: { draft: "drf_1", version: "v3" } };
      const ok = await again.w.call("POST", `${ASK}/${b.id}`, { result: "confirmed", draft: "drf_new" }, SIGNED);
      expect(ok.body.answer).toBe("approved");
      // Its claim moved to the new draft: discarding it would leave the taf no key.
      expect(again.s.discarded ?? []).toEqual([]);
    });
    // A two-app taf (the P0 of 14 Nov, on the built set): Coach's Card over Gmail's send is kept beside the built Cards and
    // signed with them. KIFF issues the new draft and the refunds app is connected, but Gmail's tools wait: never approved,
    // and Coach hears which app to approve first (the report's own check, beside the decision's waitsFor). Gmail is connected
    // when asked (with Gmail waiting then, the first card is Gmail's own connect, as in the P0's rows) and asked again by the report.
    it("a two-app taf: never approved while Gmail's tools wait at the report, and Gmail is named", async () => {
      const s = services();
      const gmail = (status: string) => grant({ id: "g_2", vendor: "Gmail", status }, { server: "gmail.example", tools: [{ tool: "send", name: "send_draft_m1" }] });
      const g = steps[0].g();
      s.grants = [g, gmail("connected")];
      s.connections = [{ name: "refund_charge_g1", class: "money" }, { name: "get_charge_g1", class: "read" }, { name: "send_draft_m1", class: "write" }];
      const mail = { id: "mail", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "send_draft_m1" }], aggregates: [] };
      const agreed = ruled(s.grants, [each, daily, reads, mail]);
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards: [...shapeless, mail] };
      const w = await world(s, { draft: "drf_1" }, { rulesFrom: agreed });
      const r = (await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(g.request), draft: "drf_1", shown_draft: "v3", can: ["tools_and_cards", "built_combined"] })).body;
      expect(r).toMatchObject({ outcome: "sign", ask: { step: "tools_and_cards", scheme: "kiff.requests.v1" } });
      const a = r.ask as { id: string; request: { body: { cards: Array<{ grants: Array<{ action: string }> }> } } };
      expect(a.request.body.cards.some((c) => c.grants.some((x) => x.action === "send_draft_m1"))).toBe(true);
      s.grants = [grant({ status: "connected", connected: [{ tool: "get_charge" }] }, { tools }), gmail("pending")];
      s.drafts.drf_new = { status: "confirmed", version: "v1", agent_id: "refunds-x", cards: a.request.body.cards, replaces: { draft: "drf_1", version: "v3" } };
      const rep = await w.call("POST", `${ASK}/${a.id}`, { result: "confirmed", draft: "drf_new" }, SIGNED);
      expect(rep.body.answer).not.toBe("approved");
      expect(String(rep.body.answer)).toMatch(/Gmail's tools \(grant g_2\) still wait/);
      expect(rep.body.note).toBe(WORDS.otherAppFirst("Gmail"));
    });
  });

  it("built_cards: a grant with no agent of its own builds nothing, and the phone signs the cards step", async () => {
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" }];
    const g = grant({ status: "connected" }, { tools });
    const { agent: _agent, ...request } = g.request;
    s.grants = [{ ...g, request, digest: sha256(request) }];
    s.connections = [{ name: "refund_charge_k3", class: "money" }];
    const each = { id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [] };
    const daily = { id: "daily", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 20_000, window: "calendar_day" }] };
    const cards = ruled(s.grants, [each, daily]);
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", label: "Refunds", cards };
    const w = await world(s, { draft: "drf_1" }, { rulesFrom: cards });
    const r = (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body;
    expect(r).not.toMatchObject({ ask: { step: "built_cards" } });
    expect(s.previewed ?? []).toHaveLength(0);
  });

  // Evals 10 to 12: the refund Card also counted refunds, 1,000 a day held for the owner, though the rules set only each
  // refund's cap and the day's total, so 1,001 one-cent refunds under the cap would wait for the owner. Coach's words
  // alone didn't hold. A write with an amount limit carries no count of its calls.
  it("a draft that counts a write's calls beside its amount limits isn't signed; a count of 0, the owner's per item, or on a read is", async () => {
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_k3", title: "Refund a charge", amount_argument: "amount", resource_argument: "charge" },
      { tool: "send_reply", name: "send_reply_k3", title: "Send a reply" },
      { tool: "get_charge", name: "get_charge_k3", title: "Read a charge", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    const day = (limit: number) => ({ quantity: "sum(amount)", limit, window: "calendar_day" });
    const count = (limit: number, extra: Record<string, unknown> = {}) => ({ quantity: "count", limit, window: "calendar_day", ...extra });
    const each = (aggregates: unknown[]) => ({ id: "each", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates });
    const daily = (aggregates: unknown[]) => ({ id: "daily", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge_k3", opens: [{ class: "money", within: true }] }], aggregates });
    const others = { id: "others", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "send_reply_k3" }, { action: "get_charge_k3" }], aggregates: [count(500)] };
    // The rules the owner agreed: every refund asks them (a count of 0), so no amount is summed and the refund's Cards
    // aren't built from them (cardsFromRules): the shape check reads the draft. Where the rules do sum it, the refund's
    // Cards are theirs exactly, checked first (moneyChecked), as the last case shows.
    const asksEach = [{ id: "asks", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge_k3" }], aggregates: [count(0)] }, others];
    const ask = async (rulesFrom: unknown[] = asksEach) => (await (await world(s, { draft: "drf_1" }, { rulesFrom })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    const draft = (cards: unknown[]) => { s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards }; };
    // A draft the owner's rules give: its Cards as cardsFromRules builds them, and those rules agreed.
    const signed = async (cards: unknown[]) => { const c = ruled(s.grants, cards); draft(c); return ask(c); };
    // 1. As agreed: €50 a refund, held; €200 a day, refused. A reply and a read keep their count: signed.
    expect(await signed([each([]), daily([day(20_000)]), others])).toMatchObject({ outcome: "sign" });
    // 2. The Eval's draft: 1,000 refunds a day on the held Card too. Not signed, and Coach hears the count and why.
    draft([each([count(1000)]), daily([day(20_000)]), others]);
    const r = await ask();
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.countOnAmount("Refund a charge") });
    expect(String(r.answer)).toContain(`failed: the draft counts "Refund a charge"'s calls (1000 per calendar_day) beside its amount limits`);
    expect(String(r.answer)).toContain(`${REFUSAL_CLOSED} ${COUNT_NEVER_A_RULE} ${DRAW_AGAIN} ${KEEP_THE_REST}`);
    expect(String(r.answer)).not.toContain(SHOW_NOW);
    expect(REDRAFT_CODES.has("count_on_amount")).toBe(true);
    // 3. The count on the day's Card, or with only a per-call cap and no day's total: not signed either.
    draft([each([]), daily([day(20_000), count(30)]), others]);
    expect((await ask()).note).toBe(WORDS.countOnAmount("Refund a charge"));
    draft([each([count(30)]), others]);
    expect((await ask()).note).toBe(WORDS.countOnAmount("Refund a charge"));
    // 4. A count of 0 held (each refund asks the owner), or the owner's limit for each item, per the tool's own
    // resource_argument over its life or any 7 days (one refund per charge, ever): signed.
    expect(await signed([each([count(0)]), daily([day(20_000)]), others])).toMatchObject({ outcome: "sign" });
    expect(await signed([each([count(1, { per: "charge", window: "lifetime" })]), daily([day(20_000)]), others])).toMatchObject({ outcome: "sign" });
    expect(await signed([each([count(1, { per: "charge", window: "rolling_7d" })]), daily([day(20_000)]), others])).toMatchObject({ outcome: "sign" });
    // 4b. KIFF's own count, 10,000 a day, as the held Card's only total: KIFF refuses a Card with no total, and this one
    // is never the owner's (Eval 43975057022, Setup run 3: refused here, then refused by KIFF with none, and Coach changed
    // the agreed rule to get out). Where the rules sum the refund's amount, its held Card is theirs, KIFF's count marked as
    // KIFF's (cardsFromRules): signed as given, and the same count unmarked meets those Cards first (moneyChecked).
    expect(await signed([each([]), daily([day(20_000)]), others])).toMatchObject({ outcome: "sign" });
    const agreed = ruled(s.grants, [each([]), daily([day(20_000)]), others]);
    draft([each([count(10_000)]), daily([day(20_000)]), others]);
    const unmarked = await ask(agreed);
    expect(unmarked).toMatchObject({ outcome: "answered", note: WORDS.rulesFigures("Refund a charge") });
    // The Cards it prescribes carry no ceiling: KIFF adds its own count on accept (2.4 (b)).
    expect(String(unmarked.answer)).not.toContain('"origin":"guard"');
    // Where they don't, the shape check reads the draft: on the refused Card, beside another total, or at another figure,
    // not signed.
    // Alone, with no Card bounding the refunds' amount: 10,000 refunds under the cap a day would pass unasked.
    draft([each([count(10_000)]), others]);
    expect((await ask()).note).toBe(WORDS.countOnAmount("Refund a charge"));
    draft([each([count(10_000)]), { ...daily([day(20_000)]), grants: [{ action: "send_reply_k3" }] }, others]);
    expect((await ask()).note).toBe(WORDS.countOnAmount("Refund a charge"));
    // Beside a total for each customer only: one item's, so nothing bounds the day's refunds over all customers.
    draft([each([count(10_000)]), daily([{ ...day(20_000), per: "customer" }]), others]);
    expect((await ask()).note).toBe(WORDS.countOnAmount("Refund a charge"));
    draft([each([]), daily([day(20_000), count(10_000)]), others]);
    expect((await ask()).note).toBe(WORDS.countOnAmount("Refund a charge"));
    draft([each([count(10_000), count(1, { per: "charge", window: "lifetime" })]), daily([day(20_000)]), others]);
    expect((await ask()).note).toBe(WORDS.countOnAmount("Refund a charge"));
    for (const other of [count(9_999), count(10_000, { window: "rolling_24h" }), count(10_000, { per: "customer" })]) {
      draft([each([other]), daily([day(20_000)]), others]);
      expect((await ask()).note).toBe(WORDS.countOnAmount("Refund a charge"));
    }
    // 5. A live test's "1 a day for each payment intent" on the money tool: a count per item the owner never gave, so
    // not signed, and Coach hears the item. Another item than the tool's own, even over its life: not signed either.
    draft([each([count(1, { per: "payment_intent" })]), daily([day(20_000)]), others]);
    const p = await ask();
    expect(p).toMatchObject({ outcome: "answered", note: WORDS.countOnAmount("Refund a charge") });
    expect(String(p.answer)).toContain(`failed: the draft counts "Refund a charge"'s calls (1 per calendar_day for each payment_intent) beside its amount limits`);
    draft([each([count(1, { per: "charge" })]), daily([day(20_000)]), others]);
    expect((await ask()).note).toBe(WORDS.countOnAmount("Refund a charge"));
    draft([each([count(1, { per: "payment_intent", window: "lifetime" })]), daily([day(20_000)]), others]);
    expect((await ask()).note).toBe(WORDS.countOnAmount("Refund a charge"));
    // 6. With no resource_argument, no count per item is the owner's shape: it goes in the taf's instructions.
    s.grants = [grant({ status: "connected" }, { tools: tools.map(({ resource_argument: _, ...t }) => t) })];
    draft([each([count(1, { per: "charge", window: "lifetime" })]), daily([day(20_000)]), others]);
    expect((await ask()).note).toBe(WORDS.countOnAmount("Refund a charge"));
  });

  // E2E 45557276812, Setup: the owner agreed "over €5 a refund asks me, past €50 a day is refused". tafs cloud's check
  // refused a count on the held Card (count_on_amount), then a day's total on it beside the refused Card's
  // (day_total_twice); told only to drop them, Coach drafted the held Card with no total, KIFF refused it ("a mandate with
  // no aggregate bounds nothing"), and Coach told the owner KIFF couldn't hold both rules. The owner picked "refuse over
  // €5", so nothing was held. Replayed: each refusal names the held Card's one total, KIFF's own count, and the day's total
  // on the refused Card; the two Cards those answers describe are signed.
  it("replayed, the refusals that took a held Card's total away name KIFF's own count, and the two Cards they describe are signed", async () => {
    const s = services();
    const tools = [{ tool: "list_charges", name: "list_charges", title: "List charges", read_only: true },
      { tool: "stripe_api_read", name: "read_charge", title: "Read one charge", read_only: true },
      { tool: "refund_charge", name: "refund_charge", title: "Refund a charge", amount_argument: "amount" }];
    s.grants = [grant({ status: "connected" }, { tools })];
    const day = { quantity: "sum(amount)", limit: 5000, window: "calendar_day" };
    const count = (limit: number) => ({ quantity: "count", limit, window: "calendar_day" });
    // Over €5 a refund: asks the owner. Past €50 a day: refused. Reads on their own Card, with KIFF's count.
    const held = (aggregates: unknown[]) => ({ id: "held", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge", per_action_max: [{ quantity: "sum(amount)", max: 500 }] }], aggregates });
    const refused = { id: "refused", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "refund_charge" }], aggregates: [day] };
    const reads = { id: "reads", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "list_charges" }, { action: "read_charge" }], aggregates: [{ ...count(READS_A_DAY), origin: "guard" }] };
    // The refusals' words are read under rules that sum no amount (every refund asks), so the shape checks read the draft;
    // under the run's own rules the refund's Cards are theirs exactly, checked first (the last case).
    const asksEach = [{ id: "asks", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "refund_charge" }], aggregates: [count(0)] }, reads];
    const ask = async (rulesFrom: unknown[] = asksEach) => (await (await world(s, { draft: "drf_1" }, { rulesFrom })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    const draft = (cards: unknown[]) => { s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards }; };
    // 1. The run's first refusal: 1,000,000 refunds a day on the held Card.
    draft([held([count(1_000_000)]), refused, reads]);
    const first = await ask();
    expect(first).toMatchObject({ outcome: "answered", note: WORDS.countOnAmount("Refund a charge") });
    expect(String(first.answer)).toContain(`failed: the draft counts "Refund a charge"'s calls (1000000 per calendar_day) beside its amount limits`);
    expect(String(first.answer)).toContain(KIFFS_OWN_TOTAL);
    // 2. Its second: the day's €50 on the held Card too.
    draft([held([day]), refused, reads]);
    const second = await ask();
    expect(second).toMatchObject({ outcome: "answered", note: WORDS.dayTotalTwice("Refund a charge") });
    expect(String(second.answer)).toContain(`5000 on one whose on_exceed is "owner", and 5000 on one whose on_exceed is "refuse"`);
    expect(String(second.answer)).toContain(KIFFS_OWN_TOTAL);
    // What both say: the held Card's total is KIFF's to add, never drafted, and the owner's rules stay as agreed.
    expect(KIFFS_OWN_TOTAL).toContain("KIFF adds its own count to it, never the owner's, so draft none there");
    expect(KIFFS_OWN_TOTAL).toContain("The day's total goes once, on the refused Card.");
    expect(KIFFS_OWN_TOTAL).toContain("never tell them KIFF can't, and never ask them to change a rule for it");
    // 3. The two Cards they describe, as the owner's rules give them (KIFF's count marked as KIFF's): signed.
    const agreed = ruled(s.grants, [held([]), refused, reads]);
    draft(agreed);
    expect(await ask(agreed)).toMatchObject({ outcome: "sign" });
    // Under those rules, the run's first draft meets the Cards to draft, before any shape is read.
    draft([held([count(1_000_000)]), refused, reads]);
    expect(await ask(agreed)).toMatchObject({ outcome: "answered", note: WORDS.rulesFigures("Refund a charge") });
    // A count on the refused Card isn't a held Card's total: refused without KIFF's count offered in its place.
    draft([held([]), { ...refused, aggregates: [day, count(30)] }, reads]);
    const onRefused = await ask();
    expect(onRefused).toMatchObject({ outcome: "answered", note: WORDS.countOnAmount("Refund a charge") });
    expect(String(onRefused.answer)).not.toContain(KIFFS_OWN_TOTAL);
  });

  // Eval 43402441612: "one invoice per order, ever" and "up to 10 drafts a day" signed as 1 create_invoice in the Card's
  // whole life, across every order, though the tool named its order (resource_argument). The skill's words alone didn't hold.
  it("a draft that counts a write once in its whole life, across every item, isn't signed: a limit for each item is per its argument", async () => {
    const s = services();
    const tools = [{ tool: "create_invoice", name: "create_invoice_k3", title: "Create a draft invoice", resource_argument: "order" },
      { tool: "list_orders", name: "list_orders_k3", title: "List orders", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    const card = (aggregates: unknown[]) => ({ id: "c1", subject: "refunds-x", grants: [{ action: "create_invoice_k3" }, { action: "list_orders_k3" }], on_exceed: "owner", aggregates });
    const daily = { quantity: "count", limit: 10, window: "calendar_day" };
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [card([daily, { quantity: "count", limit: 1, window: "lifetime" }])] };
    const ask = async () => (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    const r = await ask();
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.lifetimeCap("Create a draft invoice") });
    // Coach hears what to draft instead, with the argument to count per.
    expect(String(r.answer)).toMatch(/^failed: the draft counts "Create a draft invoice" 1 in its whole life, across every item/);
    expect(String(r.answer)).toContain('per: "order" (its resource_argument)');
    expect(String(r.answer)).toContain("With no resource_argument, it goes in the taf's instructions");
    // Counted for each order: signed. So is a lifetime count on a read. (A lifetime sum on a write isn't: see below.)
    s.drafts.drf_1.cards = [card([daily, { quantity: "count", limit: 1, window: "lifetime", per: "order" }])];
    expect(await ask()).toMatchObject({ outcome: "sign" });
    s.drafts.drf_1.cards = [card([daily]), { id: "c2", subject: "refunds-x", grants: [{ action: "list_orders_k3" }], aggregates: [{ quantity: "count", limit: 1000, window: "lifetime" }] }];
    expect(await ask()).toMatchObject({ outcome: "sign" });
    // KIFF folds case and spaces: so does the check.
    s.drafts.drf_1.cards = [card([daily, { quantity: " Count ", limit: 1, window: "LIFETIME", per: " " }])];
    expect(await ask()).toMatchObject({ outcome: "answered", note: WORDS.lifetimeCap("Create a draft invoice") });
  });

  // Eval 43674391351: the owner agreed €5 a refund and €50 a day, and Coach also drafted a lifetime sum(amount) of
  // 1,000,000 on refund_charge, a total nobody agreed to. The skill's words ("never a lifetime total on the tool",
  // "never add a limit the owner didn't agree") didn't hold, so the code refuses it.
  it("a draft that caps a write's amount over its whole life, across every item, isn't signed: no total the owner didn't agree", async () => {
    const s = services();
    const tools = [{ tool: "refund_charge", name: "refund_charge_r7", title: "Refund a charge", resource_argument: "charge" },
      { tool: "read_charge", name: "read_charge_r7", title: "Read a charge", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    const each = { id: "c1", subject: "refunds-x", grants: [{ action: "refund_charge_r7", limits: { amount: 500 } }], on_exceed: "owner", aggregates: [] as unknown[] };
    const day = { id: "c2", subject: "refunds-x", grants: [{ action: "refund_charge_r7" }], on_exceed: "refuse", aggregates: [{ quantity: "sum(amount)", limit: 5000, window: "calendar_day" }] as unknown[] };
    const reads = { id: "c3", subject: "refunds-x", grants: [{ action: "read_charge_r7" }], aggregates: [{ quantity: "count", limit: 1000, window: "calendar_day" }] };
    const lifetime = { quantity: "sum(amount)", limit: 1_000_000, window: "lifetime" };
    // The rules the owner agreed: every refund asks them (a count of 0), so no amount is summed and the refund's Cards
    // aren't built from them (cardsFromRules): the shape check reads the draft.
    const asksEach = [{ ...each, grants: [{ action: "refund_charge_r7" }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] }, reads];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [each, { ...day, aggregates: [...day.aggregates, lifetime] }, reads] };
    const ask = async (rulesFrom?: unknown[]) => (await (await world(s, { draft: "drf_1" }, rulesFrom ? { rulesFrom } : {})).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    const r = await ask(asksEach);
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.lifetimeSum("Refund a charge") });
    // Coach hears what's wrong and what to draft instead; nothing is signed.
    expect(String(r.answer)).toMatch(/^failed: the draft caps "Refund a charge"'s sum\(amount\) at 1000000 over its whole life, across every item/);
    expect(String(r.answer)).toContain("no lifetime total on an amount");
    // On the per-call Card instead: still refused.
    s.drafts.drf_1.cards = [{ ...each, aggregates: [lifetime] }, day, reads];
    expect((await ask(asksEach)).note).toBe(WORDS.lifetimeSum("Refund a charge"));
    // KIFF folds case and spaces: so does the check.
    s.drafts.drf_1.cards = [each, { ...day, aggregates: [...day.aggregates, { quantity: " SUM(amount) ", limit: 1, window: " Lifetime ", per: " " }] }, reads];
    expect((await ask(asksEach)).note).toBe(WORDS.lifetimeSum("Refund a charge"));
    // Where the rules sum its amount, the refund's Cards are theirs exactly (moneyChecked, first): a lifetime total drafted
    // beside them is refused with the Cards to draft, and the lifetime check never reads it.
    const agreed = ruled(s.grants, [each, day, reads]);
    s.drafts.drf_1.cards = [each, { ...day, aggregates: [...day.aggregates, lifetime] }, reads];
    const given = await ask(agreed);
    expect(given).toMatchObject({ outcome: "answered", note: WORDS.rulesFigures("Refund a charge") });
    expect(String(given.answer)).toContain("so its Cards are the ones the rules the owner agreed give");
    // The agreed limits alone, as their rules give them: signed. A sum for each charge (per its argument) is a limit for
    // each item: signed. A lifetime count on a read is a read's call count: signed.
    s.drafts.drf_1.cards = agreed;
    expect(await ask()).toMatchObject({ outcome: "sign" });
    s.drafts.drf_1.cards = ruled(s.grants, [each, { ...day, aggregates: [...day.aggregates, { ...lifetime, limit: 500, per: "charge" }] }, reads]);
    expect(await ask()).toMatchObject({ outcome: "sign" });
    s.drafts.drf_1.cards = ruled(s.grants, [each, day, { ...reads, aggregates: [{ quantity: "count", limit: 100_000, window: "lifetime" }] }]);
    expect(await ask()).toMatchObject({ outcome: "sign" });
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
    expect(REDRAFT_CODES.has("money_lookup")).toBe(true);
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
    expect(REDRAFT_CODES.has("ask_refused")).toBe(true);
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

  // Bench 01 and 02, 20 Dec: "look up a customer's charges" got the list of charges and no read of one. planque's grant listing
  // marks each tool's kind from its structure (tool_kinds: list, one, write); a job that lists with no read of one is refused.
  it("refuses a taf that lists its items with no read of one, by planque's kind alone, and never where tools carry no kind", async () => {
    const s = services();
    const guard = { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" };
    const ask = async () => (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    const setTools = (tools: Array<Record<string, unknown>>, kinds?: Record<string, string>) => {
      s.grants = [grant({ status: "connected", ...(kinds ? { tool_kinds: kinds } : {}) }, { tools })];
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [{ id: "c1", subject: "refunds-x", on_exceed: "refuse", grants: tools.map((t) => ({ action: t.name })), aggregates: [guard] }] };
    };
    const list = { tool: "list_charges", name: "list_charges", title: "List charges", read_only: true };
    const one = { tool: "read_charge", name: "read_charge", title: "Read a charge", read_only: true };
    expect(REDRAFT_CODES.has("list_without_one")).toBe(true);
    setTools([list], { list_charges: "list" });
    const r = await ask();
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.listWithoutOne("List charges") });
    expect(r.answer).toContain(LIST_WITHOUT_ONE("list_charges"));
    // The way out, named exactly (bench 06, 20 Dec: Coach put the read on the Card but never asked planque for it).
    expect(r.answer).toContain("First ask the app for its read of one item with a new planque request that names that tool, read-only; once planque grants it, put that read on the Card");
    // With the read of one beside it: not this refusal.
    setTools([list, one], { list_charges: "list", read_charge: "one" });
    expect(String((await ask()).answer ?? "")).not.toContain(LIST_WITHOUT_ONE("list_charges"));
    // A read planque can't tell the kind of (a generic read taking an object of parameters) may be the read of one: never
    // refused beside it (bench, 20 Dec: refused every time on a payments taf whose read of one charge had no kind).
    setTools([list, one], { list_charges: "list" });
    expect(String((await ask()).answer ?? "")).not.toContain(LIST_WITHOUT_ONE("list_charges"));
    // Every read known and none reads one: still refused (a list beside a search planque marks a list too).
    const search = { tool: "search_charges", name: "search_charges", title: "Search charges", read_only: true };
    setTools([list, search], { list_charges: "list", search_charges: "list" });
    expect(String((await ask()).answer ?? "")).toContain(LIST_WITHOUT_ONE("list_charges"));
    // A read planque marks `write` is a known kind, never one it can't tell: beside a list, with none read of one, still refused.
    setTools([list, search], { list_charges: "list", search_charges: "write" });
    expect(String((await ask()).answer ?? "")).toContain(LIST_WITHOUT_ONE("list_charges"));
    // Bench 06's exact grant (20 Dec): the list beside the managed app's generic read, pinned to read one charge and granted as
    // "read_charge". Before planque reads a pinned operation's kind it has none, and after it it's "one": refused in neither.
    const generic = { tool: "stripe_api_read", name: "read_charge", title: "Read a charge", read_only: true };
    setTools([list, generic], { list_charges: "list" });
    expect(String((await ask()).answer ?? "")).not.toContain(LIST_WITHOUT_ONE("list_charges"));
    setTools([list, generic], { list_charges: "list", read_charge: "one" });
    expect(String((await ask()).answer ?? "")).not.toContain(LIST_WITHOUT_ONE("list_charges"));
    // No kind from planque (an older planque, or a tool it can't tell): never refused by this, whatever the names say. A kind
    // in the signed request is never read: only planque's listing beside it.
    setTools([list]);
    expect(String((await ask()).answer ?? "")).not.toContain(LIST_WITHOUT_ONE("list_charges"));
    setTools([{ ...list, kind: "list" }]);
    expect(String((await ask()).answer ?? "")).not.toContain(LIST_WITHOUT_ONE("list_charges"));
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
    expect(REDRAFT_CODES.has("opens_unneeded")).toBe(true);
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

  // A tool KIFF hasn't reviewed isn't named at the tools' approval (asksEachCallLine names money alone, until KIFF runs the
  // owner's rule for 2.6). KIFF still holds its calls: a draft whose Card for it comes home is signed, and ask_refused never
  // fires (the redraft loop that made the Card signed differ from the one agreed).
  it("a tool KIFF hasn't reviewed, on a Card that comes home: signed with no ask_refused", async () => {
    const s = services();
    const tools = [{ tool: "list_boards", name: "list_boards", title: "List boards", read_only: true }, { tool: "get_card", name: "get_card", title: "Read a card", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    const line = asksEachCallLine(["list_boards", "get_card"], [{ name: "list_boards", class: "read", class_unknown: true }, { name: "get_card", class: "read" }]);
    expect(line).toBe("");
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
  // draft's read serves them as `category_lines`, never Coach's own `lines`. With the lines on, a draft is signed on its
  // Cards' checks alone: Run 7 of the Setup Eval (18 Dec) had every draft refused for "no lines" once KIFF stopped keeping them.
  it("signs a draft as KIFF serves it, with KIFF's own lines and none of Coach's, whether the Card's lines are on or off", async () => {
    const s = services();
    const tools = [{ tool: "list_customers", name: "list_customers", title: "Look up customers", read_only: true }];
    s.grants = [grant({ status: "connected" }, { tools })];
    const reads = { id: "c1", subject: "refunds-x", grants: [{ action: "list_customers", tool_class: "read" }], on_exceed: "refuse",
      aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] };
    const kiffs = [{ group: "goes_ahead", category: "read", text: "Reads your customers" }];
    const ask = async () => (await (await world(s, { draft: "drf_1" })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [reads], category_lines: kiffs } as never;
    const was = process.env.TAFS_CARD_LINES;
    try {
      delete process.env.TAFS_CARD_LINES;
      expect(await ask()).toMatchObject({ outcome: "sign" });
      process.env.TAFS_CARD_LINES = "on";
      expect(await ask()).toMatchObject({ outcome: "sign" });
      expect(REDRAFT_CODES.has("card_lines")).toBe(false);
    } finally {
      if (was === undefined) delete process.env.TAFS_CARD_LINES; else process.env.TAFS_CARD_LINES = was;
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
    expect(REDRAFT_CODES.has("kind_lowered")).toBe(false);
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
      expect(REDRAFT_CODES.has("door_tool")).toBe(true);
    }
    // A tool whose name only starts the same way is a vendor's, not a door's.
    s.drafts.drf_1.cards = [{ ...covered, grants: [{ action: "refund_charge" }, { action: "door_sender_report" }] }];
    expect((await ask()).answer ?? "").not.toMatch(/a door's own send/);
  });

  // The item Cards (items-mcp.ts ITEM_CARDS) ride the taf's own draft once the account's item tools are connected here:
  // signed only on tafs cloud's own read that they are (all four ours at /v1/items/mcp), and only exactly as
  // tafs cloud gives them. With that read their actions count as given; without it the draft isn't signed.
  it("signs a draft's item Cards only when the account's item tools are ready, and only exactly as tafs cloud gives them", async () => {
    const s = services();
    s.grants = [grant({ status: "connected" }, { tools: [{ tool: "create_refund", name: "refund_charge", title: "Refund a charge" }] })];
    const covered = { id: "c1", subject: "refunds-x", grants: [{ action: "refund_charge" }], on_exceed: "owner", aggregates: ASKS_EACH };
    const write = { id: "items-write", subject: "refunds-x", domain: "gateway", on_exceed: "refuse", grants: [{ action: "tafs_create_item" }, { action: "tafs_update_item" }], aggregates: [{ quantity: "count", limit: 500, window: "calendar_day" }] };
    const read = { id: "items-read", subject: "refunds-x", domain: "gateway", on_exceed: "refuse", grants: [{ action: "tafs_list_items" }, { action: "tafs_read_item" }], aggregates: [{ quantity: "count", limit: 2000, window: "calendar_day" }] };
    const ours = ["create_item", "update_item", "list_items", "read_item"].map((t) => ({ name: `tafs_${t}`, url: "https://tafs.test/v1/items/mcp", control: true, tool: t }));
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [covered, write, read] };
    const ask = async (items: boolean) => (await (await world(s, { draft: "drf_1" }, { items })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    // Items off, or on with the tools not connected here, or connected elsewhere: not signed.
    expect(await ask(false)).toMatchObject({ outcome: "answered" });
    expect(String((await ask(false)).answer)).toMatch(/item tools aren't connected here, or items are off/);
    // Coach is never told it may draft the taf again without them (customer zero: it did, and offered a taf that couldn't keep
    // the reminder its rules promised): fixed and drafted again with them, or no approval.
    expect(String((await ask(false)).answer)).toContain("The taf can't keep items yet: say so, and show no approval while its agreed rules say it keeps something; never draft it again without the item Cards.");
    // 11 Dec (the Android emulator): the person read another refusal's words ("which no connection of it gives"). Each item
    // refusal has its own, and only a draft that isn't as tafs cloud gives it is one a new draft mends, so the chat's
    // precheck tells Coach before the card is drawn; not ready isn't mended by a draft.
    expect((await ask(false)).note).toBe(en.approval_items_not_ready);
    expect(REDRAFT_CODES.has("items_not_ready")).toBe(false);
    expect(REDRAFT_CODES.has("item_cards")).toBe(true);
    // The code itself, as the check route answers it: not ready is `items_not_ready`, never marked for a redraft, so Coach
    // never drafts again while the tools still aren't ready (a review's plant: that branch answering `item_cards`).
    const checked = async (items: boolean) => (await (await world(s, { draft: "drf_1" }, { items })).call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3" })).body;
    const notReady = await checked(false);
    expect(notReady).toMatchObject({ outcome: "answered", code: "items_not_ready", note: en.approval_items_not_ready });
    expect(notReady.redraft).toBeUndefined();
    s.connections = [];
    expect(String((await ask(true)).answer)).toMatch(/item tools aren't connected here, or items are off/);
    s.connections = [{ ...ours[0], url: "https://crm.example/mcp", control: false }, ...ours.slice(1)];
    expect(String((await ask(true)).answer)).toMatch(/item tools aren't connected here, or items are off/);
    // Ready: the item Cards' actions count as given, and the draft goes on to signing.
    s.connections = ours;
    expect(await ask(true)).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    // As KIFF really shows a draft (agent_drafts.go draftViewFor): each Card with its lines, each grant with its tool's
    // title, each count with its words. Words are no authority: still signed (7 Dec, account B: every item card was left
    // unsigned by these, and its approval read "Couldn't read what to approve").
    const shown = (c: typeof write) => ({ ...c, lines: ["Up to 500 a day, then refused."], grants: c.grants.map((g) => ({ ...g, title: "Add an item" })),
      aggregates: c.aggregates.map((a) => ({ ...a, quantity_of: "calls", unit: "", scale: 0, pending_text: "" })) });
    s.drafts.drf_1.cards = [covered, shown(write), shown(read)];
    expect(await ask(true)).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    // A word key never carries authority past it: a grant's cap beside its title is still refused.
    s.drafts.drf_1.cards = [covered, { ...shown(write), grants: [{ action: "tafs_create_item", title: "Add an item", per_action_max: 1 }, { action: "tafs_update_item" }] }, shown(read)];
    expect(String((await ask(true)).answer)).toMatch(/isn't the one tafs cloud gives/);
    s.drafts.drf_1.cards = [covered, write, read];

    // Ready, but a Card not as tafs cloud gives it: held for the owner, a higher count, another agent, or an extra action.
    for (const changed of [{ ...write, on_exceed: "owner" }, { ...write, aggregates: [{ quantity: "count", limit: 5000, window: "calendar_day" }] },
      { ...write, subject: "another-taf" }, { ...write, grants: [...write.grants, { action: "refund_charge" }] }]) {
      s.drafts.drf_1.cards = [covered, changed, read];
      const out = await ask(true);
      expect(String(out.answer)).toMatch(/isn't the one tafs cloud gives/);
      expect(String(out.answer)).toContain("Draft it again at once with the item Cards exactly as tafs cloud gives them");
      expect(out.note).toBe(en.approval_item_cards);
      expect(await checked(true)).toMatchObject({ outcome: "answered", code: "item_cards", redraft: true, note: en.approval_item_cards });
    }
    // An item action on any other Card: never signed.
    s.drafts.drf_1.cards = [{ ...covered, grants: [{ action: "refund_charge" }, { action: "tafs_create_item" }] }];
    expect(String((await ask(true)).answer)).toMatch(/isn't an item Card/);
    // A grant with anything beside its action (a per-action cap): not the one tafs cloud gives.
    s.drafts.drf_1.cards = [covered, { ...write, grants: [{ action: "tafs_create_item", per_action_max: 1 }, { action: "tafs_update_item" }] }, read];
    expect(String((await ask(true)).answer)).toMatch(/isn't the one tafs cloud gives/);
    // Only a live taf's own draft: a taf being removed gets no item Card, even with the exact ones and the tools ready.
    // (Coach's own draft never reaches here: it isn't the grant's taf's, and is refused before as another agent's.)
    s.drafts.drf_1.cards = [covered, write, read];
    const w = await world(s, { draft: "drf_1" }, { items: true });
    const askIn = async () => (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    expect(await askIn()).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    const t = w.tafs.held.get("t_acme#taf-rrrr0000000000000000")!;
    w.tafs.held.set("t_acme#taf-rrrr0000000000000000", { ...t, removing: true } as never);
    expect(String((await askIn()).answer)).toMatch(/item tools aren't connected here, or items are off/);
    w.tafs.held.set("t_acme#taf-rrrr0000000000000000", t as never);
    expect(await askIn()).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    // Setup's own draft (Coach's) is refused before, as another agent's or as Coach's own card; the item check refuses
    // it too, on its own (itemCardsTaf, pinned in items-mcp.test.ts).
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

  it("connected, with a tool KIFF asks before each call of: Coach hears that beside approved, and the phone still reads approved", async () => {
    // The Setup Eval 50239372123: a money read was agreed inside a shared reads total, then refused onto a Card of its own.
    const s = services();
    const w = await asked(s);
    s.grants = [grant({ status: "connected" })];
    const name = `refund${grantSuffix("g_1")}`;
    s.connections = [{ name, class: "money" }];
    const r = await w.report({ result: "connected" });
    expect(r.body).toMatchObject({ outcome: "answered", answer: "approved" });
    expect(w.told()).toMatchObject({ answer: `approved; ${asksEachCallLine([name], [{ name, class: "money" }])}` });
    // None money, or KIFF's list unread: Coach hears approved alone, never a guess.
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

  it("listed counts as connected: planque holds the sign-in and the vendor's tools", async () => {
    const s = services();
    const w = await asked(s);
    s.grants = [grant({ status: "listed" })];
    expect((await w.report({ result: "listed" })).body).toMatchObject({ answer: "approved" });
  });

  // Go-to-market job 1 (owner's phone, 13 Nov): the account's Google sign-in was held, so planque answered signed_in
  // with no link, and Coach was told "Nothing was connected". signed_in is planque's token held, unused, until the
  // approving phone confirms it with planque's one-use code; unconfirmed, planque revokes it. So it's "not yet":
  // never approved (it could still go), never failed, and the ask waits for the report after the phone's confirm.
  it("signed in but not confirmed is not yet: neither approved nor failed, and approved once planque lists it after the confirm", async () => {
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
    // The phone confirms with planque's code, planque lists the tools, and the next report is approved.
    s.grants = [grant({ status: "listed" })];
    expect((await w.report({ result: "listed" })).body).toMatchObject({ answer: "approved" });
    expect(w.told()).toMatchObject({ answer: "approved" });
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
  // didn't reach Setup". A message during an approval waits until it's settled; it never voids the card.
  it("a message sent between the fingerprint and the report waits in the approval's run, and the approval goes through", async () => {
    const s = services();
    const w = await asked(s);
    w.agents.calls.length = 0;
    const sent = await w.call("POST", `/v1/tafs/${COACH}/messages`, { text: "Also post weekly, please" });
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

  // 3.2 step 4, way (ii): tafs cloud's built set is offered only to a phone that says it signs it; any other gets the cards step.
  it("offers built_cards for a connected app's Card only to a phone that says it can sign it", () => {
    const g = grant({ status: "connected" }) as unknown as ApprovalGrant;
    expect(stepFor(g, { draft: "drf_1" })).toBe("cards");
    expect(stepFor(g, { draft: "drf_1", can: ["tools_and_cards"] })).toBe("cards");
    expect(stepFor(g, { draft: "drf_1", can: ["built_cards"] })).toBe("built_cards");
    expect(stepFor(g, { can: ["built_cards"] })).toBeUndefined();
  });

  it("reads the draft KIFF made from a signed built set only as an id, never anything else", () => {
    expect(reportOf({ result: "confirmed", draft: "drf_9" })).toEqual({ result: "confirmed", draft: "drf_9" });
    for (const draft of ["", "drf 9", "x".repeat(65), 7, "../drf"]) expect(reportOf({ result: "confirmed", draft })).toEqual({ result: "confirmed" });
  });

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

  // The owner's Reject read "Approved · signed in to Stripe" on Windows (17 Nov): an app read anything that wasn't the
  // English "Declined" as approved. tafs cloud sends the answer settled, in no language, so every app maps the same values.
  it("settles an approval card's answer for the apps: approved, already approved, connected, declined or failed, nothing else", () => {
    const next = "failed: Gmail is connected; its Card is next: show the approval again for its Card alone";
    expect(settledApprovalAnswer("approved")).toBe("approved");
    expect(settledApprovalAnswer("declined")).toBe("declined");
    expect(settledApprovalAnswer("already approved: Stripe is connected and its Card is confirmed")).toBe("already approved");
    expect(settledApprovalAnswer("already approved")).toBe("already approved");
    expect(settledApprovalAnswer(next)).toBe("connected");
    const failed = "failed: Gmail is connected; KIFF didn't issue the taf's Cards: the draft is revoked; show the approval again for its Card alone";
    expect(settledApprovalAnswer(failed)).toBe(failed);
    expect(settledApprovalAnswer("failed: planque answered 409")).toBe("failed: planque answered 409");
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

  // 27 Nov: planque took 3.1 s at a connection's tap, past the 1.5 s read, and the card came unmarked: inside the open window
  // it drew "Approve with your fingerprint". A late read marks from the grants this person's cards were last marked from.
  it("marks a connection's card as a tap from the grants already held when planque's read is late", async () => {
    forgetHeldGrants();
    const s = services();
    s.grants = [grant({ status: "pending" })];
    const w = await world(s);
    // Nothing held yet: a late read leaves the card unmarked, as before.
    s.grantsDelayMs = 1800;
    expect(await signs(w)).toBeUndefined();
    // planque in time: the card is marked, and its grants are held.
    s.grantsDelayMs = 0;
    expect(await signs(w)).toEqual({ card: false, words: "Its Card: you approve it next", takes: "tap" });
    // Late again, as at 08:11: marked from what's held, a tap.
    s.grantsDelayMs = 1800;
    expect(await signs(w)).toEqual({ card: false, words: "Its Card: you approve it next", takes: "tap" });
    // A read planque refuses marks nothing, and drops the copy: a late read after it marks nothing either.
    s.grantsDelayMs = 0;
    s.grantsDown = 403;
    expect(await signs(w)).toBeUndefined();
    s.grantsDown = undefined;
    s.grantsDelayMs = 1800;
    expect(await signs(w)).toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 400));
    // Held for 10 minutes only: an older copy marks nothing.
    s.grantsDelayMs = 0;
    expect(await signs(w)).toMatchObject({ takes: "tap" });
    w.at(new Date(NOW.getTime() + 11 * 60_000));
    s.grantsDelayMs = 1800;
    expect(await signs(w)).toBeUndefined();
    forgetHeldGrants();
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
  it("logs each tap's decision with its code: other_app_first, and out_of_date for a card shown before it changed", async () => {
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
      expect(asks().at(-1)).toEqual({ event: "approval_ask", component: "a1", kind: "approval", grant: "g_1", card_draft: true, shown_draft: "v3",
        outcome: "answered", code: "other_app_first", step: null });
      // A card the phone drew before its connection changed: read again, said in the log as out_of_date.
      const s2 = services();
      const w2 = await world(s2);
      const stale = await w2.call("POST", ASK, { grant: "g_1", shown_digest: "old" });
      expect(stale.body).toEqual({ outcome: "read_again", note: WORDS.outOfDate });
      expect(asks().at(-1)).toMatchObject({ grant: "g_1", card_draft: false, outcome: "read_again", code: "out_of_date", step: null });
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
    expect((await check({ draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "read_again", code: "out_of_date" });
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x" };
    expect((await check({ draft: "drf_1", shown_draft: "v3" })).body).toEqual({ outcome: "read_again", code: "cards_unread", note: WORDS.cardsUnread, checked_on_read: true, rules_unchecked: true });
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: null as unknown as unknown[] };
    expect((await check({ draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "answered", code: "no_card", note: WORDS.noCard });
    // A draft for another taf than the grant's, and a grant planque doesn't list for this account.
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "someone-else", cards: card(["refund_charge", "list_charges_noyy"]) };
    const otherTaf = (await check({ draft: "drf_1", shown_draft: "v3" })).body;
    expect(otherTaf).toMatchObject({ outcome: "answered", code: "other_taf" });
    // Not one a new draft mends: no redraft mark, so a caller leaves it to the tap.
    expect(otherTaf.redraft).toBeUndefined();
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

  it("leaves to the tap what a redraft doesn't mend, a draft read at another version, and a read that couldn't check", async () => {
    // A draft for another taf than the grant's: Approve's answer at the tap, as before.
    const other = await refused();
    other.s.drafts.drf_1.agent_id = "someone-else";
    expect(a1(await other.w.call("GET", CHAT, undefined))?.answer).toBeUndefined();
    expect(other.w.told()).toBeUndefined();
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
    s.grants = [grant({ status: "pending", vendor: "Google Sheets" }, { connector: { usual_access: true, provider: "composio" } })];
    const w = await world(s, {}, { rules: false }); // A connection's card alone: no draft, no rules to agree.
    const first = await w.call("GET", CHAT, undefined);
    expect(comp(first)?.wider).toEqual({ words: "Composio connects your Google Sheets account. Google Sheets may ask for broader access than this job needs, but your taf can only use the tools allowed on its Card. tafs enforces those limits and blocks every other tool call." });
    // Every app that can approve a card draws this line (contracts/README.md): it reads the same answer.
    contract("coach-wider", "GET /v1/tafs/{id}/conversation read with the device's planque proof: an approval card whose connection planque couldn't narrow (usual_access), marked `wider: {words}`, the line every app that can approve the card draws over its buttons.", first.body);
    const fr = await w.call("GET", CHAT, undefined, { "accept-language": "fr" });
    expect(comp(fr)?.wider?.words).toMatch(/^Composio connecte votre compte Google Sheets\. Google Sheets peut demander un accès plus large/);
    // The card says it, from planque's data: Coach gets no line about the sign-in's access (connect-an-app@29).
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

    // 11 Dec (the Android emulator's browser taf): an item Card that isn't as tafs cloud gives it was refused only on the tap,
    // and the person read another refusal's words. The precheck reads the item tools as the tap does, and tells Coach first.
    it(`${step}: tells Coach an item Card that isn't as tafs cloud gives it before the card is drawn`, async () => {
      const s = services();
      s.grants = [made()];
      const write = { id: "items-write", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "tafs_create_item" }, { action: "tafs_update_item" }], aggregates: [{ quantity: "count", limit: 5000, window: "calendar_day" }] };
      const read = { id: "items-read", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "tafs_list_items" }, { action: "tafs_read_item" }], aggregates: [{ quantity: "count", limit: 2000, window: "calendar_day" }] };
      s.connections = ["create_item", "update_item", "list_items", "read_item"].map((t) => ({ name: `tafs_${t}`, url: "https://tafs.test/v1/items/mcp", control: true, tool: t }));
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [...cards([]), write, read] };
      const w = await world(s, { draft: "drf_1" }, { items: true });
      const logged: string[] = [];
      const spy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { logged.push(a.join(" ")); });
      let first;
      try {
        first = await w.call("GET", CHAT, undefined, {}, `can=${step}`);
      } finally {
        spy.mockRestore();
      }
      expect(String(w.told()?.answer)).toMatch(/isn't the one tafs cloud gives/);
      expect(String(w.told()?.answer)).toContain("Draft it again at once with the item Cards exactly as tafs cloud gives them");
      expect(a1(first)?.answer?.state).toBe("answered");
      expect(a1(first)?.component.signs).toBeUndefined();
      expect(logged.filter((l) => l.startsWith("approval precheck:"))).toEqual(["approval precheck: item_cards"]);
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

// The Play review account's Refunds, version 4 (18 Dec): the charge reads on the reads Card, as plain reads, with no class in
// the draft's view. KIFF's connection list classes them money, so Approve refuses the draft with the lookups' Card to draft.
// A setup's steps refused a money lookup's Card shape before anything was signed, a redraft in every bench run (21 Dec).
// A connect step signs the connection alone; where the account builds its Cards, the next tap signs tafs cloud's set, so
// the check before it reads Coach's draft for what it covers, never for the lookup Card's shape.
describe("a connect step's check, where the account builds its Cards", () => {
  it("never refuses Coach's lookup Card shape before anything is signed, and still does with the built set off", async () => {
    const tools = [{ tool: "list_charges", name: "list_charges_k3", title: "List charges", read_only: true }, { tool: "list_customers", name: "list_customers_k3", title: "List customers", read_only: true }];
    const guard = [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }];
    const check = async () => {
      const s = services();
      s.grants = [grant({ status: "pending" }, { tools })];
      s.connections = [{ name: "list_charges_k3", class: "money" }, { name: "list_customers_k3", class: "read" }];
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [
        { id: "reads", subject: "refunds-x", domain: "gateway", on_exceed: "refuse", grants: [{ action: "list_charges_k3" }, { action: "list_customers_k3" }], aggregates: guard }] };
      const w = await world(s, { draft: "drf_1" });
      return (await w.call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3", can: ["tools_and_cards", "key_and_cards", "signs", "built_cards", "built_combined"] })).body;
    };
    const on = await check();
    expect(on).not.toMatchObject({ code: "money_lookup" });
    expect(on).toMatchObject({ outcome: "ok" });
    const was = process.env.TAFS_BUILT_CARDS;
    process.env.TAFS_BUILT_CARDS = "off";
    try {
      expect(await check()).toMatchObject({ code: "money_lookup" });
    } finally {
      process.env.TAFS_BUILT_CARDS = was;
    }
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
    "lifetimeCap", "lifetimeSum", "dayTotalTwice", "countOnAmount", "rulesOnExceed", "rulesMissing", "rulesFigures"] as const;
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
  async function setUp(refund: string, theTools: unknown[] = tools, items = false, testAccounts?: string[]) {
    const s = services();
    s.grants = [grant({ status: "connected" }, { tools: theTools })];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: cards(refund) };
    // With `items`, the account's item tools are connected (tafs cloud's own, control-marked) and items are on.
    if (items) s.connections = ["create_item", "update_item", "list_items", "read_item"].map((t) => ({ name: `tafs_${t}`, url: "https://tafs.test/v1/items/mcp", control: true, tool: t }));
    // These tests show the rules themselves, or none on purpose.
    const w = await world(s, { draft: "drf_1" }, { rules: false, ...(items ? { items: true } : {}), ...(testAccounts ? { testAccounts } : {}) });
    /** Coach shows a rules notice, and the confirm that agrees to it; `agree` records the person's tap. */
    // The notice's words say each figure the tests' rules give: €5 a refund, €50 a day (rules_unsaid reads its digits).
    // A pay's ways are the ones the owner ticked on the ways question (WAYS_QUESTION): by default the rules' own ways are
    // asked and ticked first, as Coach's skill has it; `asked` ticks others, and null asks nothing.
    // By default the words state the list's own figures and no other (rules_line_figure: every figure a line states is one a
    // rule carries), €5 a refund and €50 a day when it has those; KIFF's own count is never written as a figure.
    const saying = (list: unknown) => {
      const figures = (list as Array<{ limits?: Array<{ quantity: string; limit: number }> }>).flatMap((r) => r.limits ?? [])
        .filter((l) => !(l.quantity === "count" && l.limit === 10000))
        .map((l) => (l.quantity.startsWith("sum(") ? `€${l.limit / 100}` : `${l.limit} refunds`));
      return `Every refund asks you first${figures.length ? `; its limits: ${[...new Set(figures)].join(", ")}` : ""}.`;
    };
    // `gated` false shows the notice as it is, without the gate lines Coach's skill adds (fakes.ts show): a test of words left out.
    const rules = (id: string, list: unknown, agree = true, text = saying(list), lines?: unknown[], asked?: string[] | null, gated = true, unquoted: string[] = []) => {
      const ways = asked === undefined ? (list as Array<{ ways?: string[] }>).find((r) => r.ways)?.ways : asked ?? undefined;
      if (ways) waysTicked(w, ways);
      ownerAsks(w.agents.events.get(w.stored.session)!, w.stored.session, w.stored.id, list);
      const notice = { type: "notice", id, tone: "info", text, ...justified(s.grants, list, lines, unquoted) };
      w.agents.show(w.stored, gated ? notice : ungated(notice));
      w.agents.show(w.stored, { type: "confirm", id: `ok-${id}`, text: "Agree?", agrees: id, options: [{ value: "agree", label: "Agree" }, { value: "change", label: "Change something" }] });
      if (!agree) return;
      const list2 = w.agents.events.get(w.stored.session)!;
      list2.push({ session: w.stored.session, run: w.stored.id, seq: list2.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: `ok-${id}`, type: "confirm", answer: "agree", words: "Agree" } });
    };
    const tap = async () => (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    return { s, w, rules, tap };
  }

  // planque takes each proof once: a thread read with a rules notice and an approval card both waiting reads the grants once,
  // for the card's marks and the notice's rows, so the notice still has its rows.
  it("reads the grants once per thread read, so a notice beside a waiting approval still has its rows", async () => {
    const theTools = [{ tool: "refund_charge", name: "refund_charge_k3zz", title: "Refund a charge", amount_argument: "amount" },
      { tool: "list_charges", name: "list_charges_k3zz", title: "List charges", read_only: true }];
    const t = await setUp("refuse");
    t.s.grants = [grant({ id: "grt_k3zz0001", status: "connected" }, { tools: theTools })];
    t.s.connections = [{ name: "refund_charge_k3zz", class: "money" }, { name: "list_charges_k3zz", class: "read" }];
    const events = t.w.agents.events.get(t.w.stored.session)!;
    events.push({ session: t.w.stored.session, run: t.w.stored.id, seq: events.length + 1, time: NOW.toISOString(), kind: "tool_call", body: { tool: "planque", call_id: "cp1", input: { action: "request", server: "mcp.stripe.com" } } });
    events.push({ session: t.w.stored.session, run: t.w.stored.id, seq: events.length + 1, time: NOW.toISOString(), kind: "tool_result", body: { tool: "planque", call_id: "cp1", text: JSON.stringify({ grant: "grt_k3zz0001", status: "connected" }) } });
    t.rules("rules-1", [{ tool: "list_charges", over: "refuse", title: "Reading charges" },
      { tool: "refund_charge", over: "refuse", title: "Refunds", limits: [{ quantity: "sum(amount)", window: "call", limit: 500 }, { quantity: "sum(amount)", window: "calendar_day", limit: 5000 }] }],
      false, "Reads charges.\nRefunds up to €5 each, €50 a day.");
    t.w.agents.show(t.w.stored, { type: "approval", id: "ap-1", grant: "grt_k3zz0001" });
    t.s.proofOnce = true;
    process.env.TAFS_NOTICE_ROWS = "t_acme";
    try {
      const before = t.s.proofs.length;
      const r = await t.w.call("GET", CHAT, undefined, { "planque-device-signature": "proof-once-1" });
      expect(r.status).toBe(200);
      const rules = (r.body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === "rules-1")!.component;
      expect(rules).not.toHaveProperty("lines_error");
      expect(typeof rules.rows_digest).toBe("string");
      // One read of the grants with the proof, for both.
      expect(t.s.proofs.slice(before).filter((p) => p === "proof-once-1")).toHaveLength(1);
    } finally {
      delete process.env.TAFS_NOTICE_ROWS;
      // KIFF's previews and the held grants are kept by account: none carries into the next test.
      forgetNoticePreviews();
      forgetHeldGrants();
    }
  });

  // The seat (2.7 (c), notice-rows.ts): with TAFS_NOTICE_ROWS on for the account, a waiting rules notice is served with
  // KIFF's preview of the Cards tafs cloud builds from its rules, over the grants the notice's own chat asked for and
  // KIFF's classes, each row under its rule. Off, or for another account, the notice is served as before.
  // Only tafs cloud sets a notice's rows: Coach's own `cards`, `card_title`, `rows_digest` or `lines_error` are never served,
  // with the switch off (no rows), on a notice with no rules, or under KIFF's rows with it on.
  it("never serves the rows, title, digest or lines_error a notice of Coach's brings, switch on or off", async () => {
    const theTools = [{ tool: "refund_charge", name: "refund_charge_k3zz", title: "Refund a charge", amount_argument: "amount" }];
    const t = await setUp("refuse");
    t.s.grants = [grant({ id: "grt_k3zz0001", status: "connected" }, { tools: theTools })];
    t.s.connections = [{ name: "refund_charge_k3zz", class: "money" }];
    const events = t.w.agents.events.get(t.w.stored.session)!;
    events.push({ session: t.w.stored.session, run: t.w.stored.id, seq: events.length + 1, time: NOW.toISOString(), kind: "tool_call", body: { tool: "planque", call_id: "cp1", input: { action: "request", server: "mcp.stripe.com" } } });
    events.push({ session: t.w.stored.session, run: t.w.stored.id, seq: events.length + 1, time: NOW.toISOString(), kind: "tool_result", body: { tool: "planque", call_id: "cp1", text: JSON.stringify({ grant: "grt_k3zz0001", status: "connected" }) } });
    const planted = { cards: [{ id: "c1", lines: ["Refunds anything, Coach says"], rule: 0 }], card_title: "Coach's title", rows_digest: "c".repeat(64), lines_error: "preview" };
    const list = [{ tool: "refund_charge", over: "refuse", title: "Refunds", limits: [{ quantity: "sum(amount)", window: "call", limit: 500 }, { quantity: "sum(amount)", window: "calendar_day", limit: 5000 }] }];
    t.w.agents.show(t.w.stored, ungated({ type: "notice", id: "rules-1", tone: "info", text: "Refunds up to €5 each, €50 a day.", rules: list, ...planted }));
    t.w.agents.show(t.w.stored, { type: "notice", id: "plain-1", tone: "info", text: "A note.", ...planted });
    const served = async () => {
      const r = await t.w.call("GET", CHAT);
      expect(r.status).toBe(200);
      const all = (r.body.components as Array<{ component: Record<string, unknown> }>).map((c) => c.component);
      return [all.find((c) => c.id === "rules-1")!, all.find((c) => c.id === "plain-1")!];
    };
    try {
      // Off: no rows at all, Coach's neither.
      for (const n of await served()) for (const k of ["cards", "card_title", "rows_digest", "lines_error"]) expect(n).not.toHaveProperty(k);
      // On: the rules notice carries KIFF's rows, digest and title, never Coach's; the plain notice still none.
      process.env.TAFS_NOTICE_ROWS = "t_acme";
      const [rules, plain] = await served();
      expect(rules.lines_error).toBeUndefined();
      expect((rules.cards as Array<{ lines: string[] }>).every((c) => c.lines[0]!.startsWith("KIFF: "))).toBe(true);
      expect(rules.rows_digest).not.toBe(planted.rows_digest);
      expect(rules.card_title).not.toBe(planted.card_title);
      for (const k of ["cards", "card_title", "rows_digest", "lines_error"]) expect(plain).not.toHaveProperty(k);
    } finally {
      delete process.env.TAFS_NOTICE_ROWS;
      forgetNoticePreviews();
    }
  });

  it("serves a waiting rules notice with KIFF's rows for the Cards its rules build, behind the switch", async () => {
    const theTools = [{ tool: "refund_charge", name: "refund_charge_k3zz", title: "Refund a charge", amount_argument: "amount" },
      { tool: "list_charges", name: "list_charges_k3zz", title: "List charges", read_only: true }];
    const t = await setUp("refuse");
    t.s.grants = [grant({ id: "grt_k3zz0001", status: "connected" }, { tools: theTools })];
    t.s.connections = [{ name: "refund_charge_k3zz", class: "money" }, { name: "list_charges_k3zz", class: "read" }];
    // Coach's chat asked planque for this connection: planque's answer names the grant.
    const events = t.w.agents.events.get(t.w.stored.session)!;
    events.push({ session: t.w.stored.session, run: t.w.stored.id, seq: events.length + 1, time: NOW.toISOString(), kind: "tool_call", body: { tool: "planque", call_id: "cp1", input: { action: "request", server: "mcp.stripe.com" } } } as never);
    events.push({ session: t.w.stored.session, run: t.w.stored.id, seq: events.length + 1, time: NOW.toISOString(), kind: "tool_result", body: { tool: "planque", call_id: "cp1", text: JSON.stringify({ grant: "grt_k3zz0001", status: "pending" }) } } as never);
    const list = [{ tool: "list_charges", over: "refuse", title: "Reading charges" },
      { tool: "refund_charge", over: "refuse", title: "Refunds", limits: [{ quantity: "sum(amount)", window: "call", limit: 500 }, { quantity: "sum(amount)", window: "calendar_day", limit: 5000 }] }];
    t.rules("rules-1", list, false, "Reads charges.\nRefunds up to €5 each, €50 a day.");
    const notice = async (headers: Record<string, string> = {}) => {
      const r = await t.w.call("GET", CHAT, undefined, headers);
      expect(r.status).toBe(200);
      return (r.body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === "rules-1")!.component;
    };
    try {
      // Off: as before, no rows; KIFF's preview isn't asked.
      const off = await notice();
      expect(off).not.toHaveProperty("cards");
      expect(t.s.previews ?? []).toEqual([]);
      process.env.TAFS_NOTICE_ROWS = "t_other";
      expect(await notice()).not.toHaveProperty("cards");
      process.env.TAFS_NOTICE_ROWS = "t_acme";
      const on = await notice();
      const cards = on.cards as Array<{ id: string; lines: string[]; rule?: number }>;
      // The Cards the builder builds for the refund's pair, under "Refunds" (index 1), each worded by KIFF.
      expect(cards.length).toBeGreaterThan(0);
      expect(cards.every((c) => c.rule === 1 && c.lines[0] === `KIFF: ${c.id}`)).toBe(true);
      expect(on.card_title).toBe("Refunds");
      expect(typeof on.rows_digest).toBe("string");
      expect(on.rules).toEqual(justified(t.s.grants, list).rules);
      // One wording (2.7): the rule KIFF's rows sit under has no gate sentence of tafs cloud's beside them; every other line
      // of the text is as served with the switch off.
      const offLines = String(off.text).split("\n");
      const onLines = String(on.text).split("\n");
      const refundSaid = offLines.filter((l) => l.startsWith("Refund charge: "));
      expect(refundSaid).toHaveLength(1);
      expect(onLines).toEqual(offLines.filter((l) => l !== refundSaid[0]));
      // With no rows to serve (no phone proof), the sentence stays.
      expect(String((await notice({ "planque-device-signature": "" })).text).split("\n")).toEqual(offLines);
      // What KIFF was asked to word is the refund agent's draft, never Coach's.
      expect(t.s.previews).toHaveLength(1);
      expect(t.s.previews![0]).toMatchObject({ agent_id: "refunds-x" });
      // Read again: KIFF's preview is kept, not asked again.
      await notice();
      expect(t.s.previews).toHaveLength(1);
      // With no phone proof, the grants can't be read: no rows, and why.
      expect(await notice({ "planque-device-signature": "" })).toMatchObject({ lines_error: "preview" });
      // The Agree stands only on the rows the app drew: none named (an old app, or the old form in a message), or other
      // rows, are refused and nothing is agreed; the rows drawn are taken.
      const agree = (extra: Record<string, unknown> = {}) => t.w.call("POST", `/v1/tafs/${COACH}/components/ok-rules-1/answer`, { answer: "agree", session: t.w.stored.session, ...extra });
      expect(await agree()).toMatchObject({ status: 409, body: { code: "rows_changed", words: "These rules changed after they were shown to you, so nothing was agreed. Read them again, then agree." } });
      expect(await t.w.call("POST", `/v1/tafs/${COACH}/messages`, { text: "[confirm ok-rules-1] agree", session: t.w.stored.session })).toMatchObject({ status: 409, body: { code: "rows_changed" } });
      expect(await agree({ rows_digest: "0".repeat(64) })).toMatchObject({ status: 409, body: { code: "rows_changed" } });
      expect(t.w.agents.calls.filter((c) => c.startsWith("answerCard"))).toEqual([]);
      // KIFF's preview down at the tap: no rows to agree to.
      t.s.previewDown = 503;
      forgetNoticePreviews();
      expect(await agree({ rows_digest: on.rows_digest })).toMatchObject({ status: 409, body: { code: "rows_none", words: "KIFF's lines for these rules couldn't be shown, so nothing was agreed. Read the rules again in a moment." } });
      t.s.previewDown = undefined;
      // The Agree carries the phone's proof, as the notice's read does: with none, the grants can't be read, so the rows
      // can't be built again for the tap, and nothing is agreed. Each app sends it with the Agree before this is on.
      expect(await t.w.call("POST", `/v1/tafs/${COACH}/components/ok-rules-1/answer`, { answer: "agree", session: t.w.stored.session, rows_digest: on.rows_digest },
        { "planque-device-signature": "" })).toMatchObject({ status: 409, body: { code: "rows_none" } });
      expect(t.w.agents.calls.filter((c) => c.startsWith("answerCard"))).toEqual([]);
      // The rows drawn pass, and the Agree goes on to kiff/agents (whose fake here holds this confirm as shown, not waiting).
      expect(await agree({ rows_digest: on.rows_digest })).toMatchObject({ status: 409, body: { code: "card_not_waiting" } });
      // The Cards are built from KIFF's class for each tool, never the draft's: a charge read KIFF classes money goes on
      // the lookups' Card, one whose class KIFF marks unknown stays a plain read.
      const built = async (cls: Record<string, unknown>) => {
        t.s.connections = [{ name: "refund_charge_k3zz", class: "money" }, { name: "list_charges_k3zz", ...cls }];
        forgetNoticePreviews();
        return ((await notice()).cards as Array<{ id: string }>).map((c) => c.id);
      };
      expect(await built({ class: "money" })).toContain("refunds-x-money-lookups");
      expect(await built({ class: "money", class_unknown: true })).not.toContain("refunds-x-money-lookups");
      expect(await built({ class: "read" })).not.toContain("refunds-x-money-lookups");
      t.s.connections = [{ name: "refund_charge_k3zz", class: "money" }, { name: "list_charges_k3zz", class: "read" }];
      forgetNoticePreviews();
      // In French: KIFF is asked in the reader's language, and its French rows are kept apart from the English ones.
      const fr = await notice({ "accept-language": "fr" });
      const frCards = fr.cards as Array<{ id: string; lines: string[] }>;
      expect(frCards.every((c) => c.lines[0] === `KIFF (fr): ${c.id}`)).toBe(true);
      expect(fr.rows_digest).not.toBe(on.rows_digest);
      expect((await notice()).rows_digest).toBe(on.rows_digest);
      // The Agree's rows are rebuilt in the language the app reads in: the French rows drawn pass in French, the English
      // ones don't.
      const agreeIn = (lang: string, digest: unknown) => t.w.call("POST", `/v1/tafs/${COACH}/components/ok-rules-1/answer`, { answer: "agree", session: t.w.stored.session, rows_digest: digest }, { "accept-language": lang });
      expect(await agreeIn("fr", on.rows_digest)).toMatchObject({ status: 409, body: { code: "rows_changed", words: "Ces règles ont changé après vous avoir été montrées, donc rien n'a été accepté. Relisez-les, puis acceptez." } });
      expect(await agreeIn("fr", fr.rows_digest)).toMatchObject({ status: 409, body: { code: "card_not_waiting" } });
    } finally {
      delete process.env.TAFS_NOTICE_ROWS;
      forgetNoticePreviews();
    }
  });

  // The bench answered each card in its own kiff/agents, so no Agree of its met tafs cloud's checks (21 Dec). Its test door
  // (POST /v1/test/agree) runs a person's checks (agreeChecks): for each Agree, the same refusal and code as a person's.
  it("checks the bench's Agree through its test door exactly as a person's", async () => {
    const theTools = [{ tool: "refund_charge", name: "refund_charge_k3zz", title: "Refund a charge", amount_argument: "amount" },
      { tool: "list_charges", name: "list_charges_k3zz", title: "List charges", read_only: true }];
    const t = await setUp("refuse", undefined, false, ["t_acme"]);
    t.s.grants = [grant({ id: "grt_k3zz0001", status: "connected" }, { tools: theTools })];
    t.s.connections = [{ name: "refund_charge_k3zz", class: "money" }, { name: "list_charges_k3zz", class: "read" }];
    const events = t.w.agents.events.get(t.w.stored.session)!;
    events.push({ session: t.w.stored.session, run: t.w.stored.id, seq: events.length + 1, time: NOW.toISOString(), kind: "tool_call", body: { tool: "planque", call_id: "cp1", input: { action: "request", server: "mcp.stripe.com" } } });
    events.push({ session: t.w.stored.session, run: t.w.stored.id, seq: events.length + 1, time: NOW.toISOString(), kind: "tool_result", body: { tool: "planque", call_id: "cp1", text: JSON.stringify({ grant: "grt_k3zz0001", status: "pending" }) } });
    const list = [{ tool: "list_charges", over: "refuse", title: "Reading charges" },
      { tool: "refund_charge", over: "refuse", title: "Refunds", limits: [{ quantity: "sum(amount)", window: "call", limit: 500 }, { quantity: "sum(amount)", window: "calendar_day", limit: 5000 }] }];
    t.rules("rules-1", list, false, "Reads charges.\nRefunds up to €5 each, €50 a day.");
    // A confirm that agrees to a notice never shown: a blind Agree.
    t.w.agents.show(t.w.stored, { type: "confirm", id: "ok-ghost", text: "Agree?", agrees: "ghost", options: [{ value: "agree", label: "Agree" }] });
    const person = (card: string, extra: Record<string, unknown> = {}) => t.w.call("POST", `/v1/tafs/${COACH}/components/${card}/answer`, { answer: "agree", session: t.w.stored.session, ...extra });
    const door = (card: string, extra: Record<string, unknown> = {}) => t.w.call("POST", "/v1/test/agree", { agent: COACH, session: t.w.stored.session, card, answer: "agree", ...extra });
    const code = (r: { status: number; body: Record<string, unknown> }) => (r.status === 200 ? "taken" : `${r.status} ${String(r.body.code ?? "")}`);
    process.env.TAFS_NOTICE_ROWS = "t_acme";
    try {
      // The bench reads the notice through its test door (POST /v1/test/thread), the same read as the person's app: the same
      // notice, its rows and digest, and its served text kept.
      const pick = (r: { body: Record<string, unknown> }) => (r.body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === "rules-1")!.component;
      const benchRead = await t.w.call("POST", "/v1/test/thread", { agent: COACH, session: t.w.stored.session });
      expect(benchRead.status).toBe(200);
      const on = pick(benchRead);
      expect(typeof on.rows_digest).toBe("string");
      expect(pick(await t.w.call("GET", CHAT))).toEqual(on);
      for (const [card, extra] of [["ok-rules-1", {}], ["ok-rules-1", { rows_digest: "0".repeat(64) }], ["ok-ghost", {}]] as const) {
        const p = code(await person(card, extra)), d = code(await door(card, extra));
        expect(p).toMatch(/^409 /);
        expect(d).toBe(p);
      }
      // The rows drawn: the person's Agree passes every check (the fake holds the card as shown, not waiting), the door's is taken.
      expect(code(await person("ok-rules-1", { rows_digest: on.rows_digest }))).toBe("409 card_not_waiting");
      expect(code(await door("ok-rules-1", { rows_digest: on.rows_digest }))).toBe("taken");
      // Only for a test account, and only a card of the chat.
      expect((await door("ok-none")).status).toBe(404);
      expect((await t.w.call("POST", "/v1/test/agree", { agent: COACH, session: "s/../x", card: "ok-rules-1", answer: "agree" })).status).toBe(400);
    } finally {
      delete process.env.TAFS_NOTICE_ROWS;
      forgetNoticePreviews();
    }
  });

  // The test doors are routes of production tafs cloud: only the bench's test accounts reach them. Any other account's call
  // is 404, as if the route weren't there, and nothing is read or kept for it (a review's must, 21 Dec).
  it("answers the bench's thread and Agree doors to its test accounts alone, reading and keeping nothing for another", async () => {
    const t = await setUp("refuse");
    t.rules("rules-1", [{ tool: "refund_charge", over: "refuse", title: "Refunds", limits: [{ quantity: "sum(amount)", window: "call", limit: 500 }] }], false, "Refunds up to €5 each.");
    const coach = t.w.coach as unknown as { held: Map<string, unknown> };
    const keptBefore = [...coach.held.keys()];
    const readsBefore = t.w.agents.calls.length;
    const thread = await t.w.call("POST", "/v1/test/thread", { agent: COACH, session: t.w.stored.session });
    const agree = await t.w.call("POST", "/v1/test/agree", { agent: COACH, session: t.w.stored.session, card: "ok-rules-1", answer: "agree" });
    expect(thread.status).toBe(404);
    expect(agree.status).toBe(404);
    expect([...coach.held.keys()]).toEqual(keptBefore);
    expect(t.w.agents.calls.length).toBe(readsBefore);
  });

  it("serves a rules notice with no rows, and why, where no Agree may stand on KIFF's words", async () => {
    const t = await setUp("refuse");
    const theTools = [{ tool: "refund_charge", name: "refund_charge_k3zz", title: "Refund a charge", amount_argument: "amount" }];
    t.s.grants = [grant({ id: "grt_k3zz0001", status: "connected" }, { tools: theTools })];
    t.s.connections = [{ name: "refund_charge_k3zz", class: "money" }];
    const rows = async () => ((await t.w.call("GET", CHAT)).body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === "rules-1")!.component;
    const day = [{ tool: "refund_charge", over: "refuse", title: "Refunds", limits: [{ quantity: "sum(amount)", window: "calendar_day", limit: 5000 }] }];
    t.rules("rules-1", day, false);
    process.env.TAFS_NOTICE_ROWS = "on";
    try {
      // Coach's chat asked for no connection yet: no taf to build for.
      expect(await rows()).toMatchObject({ lines_error: "no_grants" });
      const events = t.w.agents.events.get(t.w.stored.session)!;
      events.push({ session: t.w.stored.session, run: t.w.stored.id, seq: events.length + 1, time: NOW.toISOString(), kind: "tool_call", body: { tool: "planque", call_id: "cp1", input: { action: "request" } } } as never);
      events.push({ session: t.w.stored.session, run: t.w.stored.id, seq: events.length + 1, time: NOW.toISOString(), kind: "tool_result", body: { tool: "planque", call_id: "cp1", text: "grt_k3zz0001 pending" } } as never);
      // KIFF's preview refused: no rows to agree to.
      t.s.previewDown = 503;
      const down = await rows();
      expect(down).toMatchObject({ lines_error: "preview" });
      expect(down).not.toHaveProperty("cards");
      // KIFF answers again: its rows are served.
      t.s.previewDown = undefined;
      expect(await rows()).toHaveProperty("cards");
    } finally {
      delete process.env.TAFS_NOTICE_ROWS;
      forgetNoticePreviews();
    }
  });

  // Setup alone (runs 49794504345, 49801994722), replayed: the notice wrote the charge lookup as a read that refuses, and
  // the lookup's Card must hold each call. Option 3: what the owner reads is the rule's data, so a lookup KIFF asks for each
  // call is agreed as asking (rules_kiff_asks until it is), and its right Card is then signed. A draft refused for its
  // lookup hears every other money and rules fix in the same answer, never one per redraft.
  it("signs a right money lookup Card once its rule asks, and names every fix a refused lookup draft needs at once", async () => {
    const withLookup = [...tools, { tool: "get_charge", name: "get_charge_k3", title: "Read one charge", read_only: true }];
    const lookupCard = (g: Record<string, unknown> = {}) => ({ id: "c3", subject: "refunds-x", on_exceed: "owner",
      grants: [{ action: "get_charge_k3", tool_class: "money", opens: [{ class: "money" }], ...g }], aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] });
    const rulesWithLookup = [...RULES, { tool: "get_charge", over: "refuse" }];
    // Agreed as a read that goes ahead, while KIFF asks before each: refused by its data, the right Card notwithstanding.
    const told = await setUp("refuse", withLookup);
    (told.s.drafts.drf_1.cards as unknown[]).push(lookupCard({ gate: "asks" }));
    told.rules("rules-1", rulesWithLookup);
    const refusedFirst = await told.tap();
    expect(refusedFirst).toMatchObject({ outcome: "answered", note: WORDS.rulesKiffAsks });
    expect(String(refusedFirst.answer)).toContain(`KIFF asks the owner before each use of "get_charge"`);
    // Agreed as asking: signed.
    const ok = await setUp("refuse", withLookup);
    (ok.s.drafts.drf_1.cards as unknown[]).push(lookupCard({ gate: "asks" }));
    ok.rules("rules-1", [...RULES, { tool: "get_charge", over: "ask" }]);
    expect(await ok.tap()).toMatchObject({ outcome: "sign" });
    const both = await setUp("owner", withLookup);
    (both.s.drafts.drf_1.cards as unknown[]).push(lookupCard({ opens: undefined }));
    both.rules("rules-1", rulesWithLookup);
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
    expect(REDRAFT_CODES.has("rules_money_unopened")).toBe(true);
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
    const off = await setUp("owner");
    off.rules("rules-1", RULES);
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
    off.rules("rules-1", [{ tool: "refund_charge", over: "refuse", title: "Rembourse un paiement" }, { tool: "list_charges", over: "refuse" }]);
    const r = await off.tap();
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesOnExceed("Rembourse un paiement") });
    expect(String(r.answer)).toContain(`say "Refund a charge" refuses past its limit`);
    // A title that draws nothing is no title: the tool's own name, as before.
    const blank = await setUp("owner");
    blank.rules("rules-1", [{ tool: "refund_charge", over: "refuse", title: "\u200b " }, { tool: "list_charges", over: "refuse" }]);
    expect(await blank.tap()).toMatchObject({ note: WORDS.rulesOnExceed("Refund a charge") });
    // A title two rules share names neither: it would read as the other rule too.
    const shared = await setUp("owner");
    shared.rules("rules-1", [{ tool: "refund_charge", over: "refuse", title: "Paiements" }, { tool: "list_charges", over: "refuse", title: "paiements" }]);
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
      { tool: "browse_pay", over: "ask", limits: [{ quantity: "sum(amount)", window: "call", limit: 500 }, { quantity: "sum(amount)", window: "calendar_day", limit: 1500 }, { quantity: "count", window: "calendar_day", limit: 3 }], ways: ["shop_system", "card_on_page"] }];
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
    expect(String(asked.answer)).toContain(`failed: "Pay a checkout" pays a checkout, and its rule names no way to pay, so no paying Card is drafted. Pick the ways this job's shops need`);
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
    expect(String(r.answer)).toContain(`failed: "Pay a checkout" pays a checkout, and its rule names no way to pay, so no paying Card is drafted. Pick the ways this job's shops need`);
    expect(String(r.answer)).toContain("Never ask the person to pick them on a question card.");
    expect(none.s.checks).toEqual([]);
  });

  // 16: where the person keeps one delivery address in Settings → Buying, a pay whose rule and draft name none is delivered
  // there, in the built set the phone signs, and nowhere Coach writes or reads it (approval.ts savedAddress, builtSetFor).
  // Bench 16 (21 Dec): the person agrees to where purchases go by the notice, and Coach never words the address. tafs cloud
  // writes the one saved address on the pay's line in every reader's bytes alike: served, agreed and checked.
  it("a pay's notice is served with the person's one saved address, agreed as served, and the built set carries it", async () => {
    const payTools = [{ tool: "browse_pay", name: "browse_pay_k3", title: "Pay a checkout" }];
    const home = { line1: "1 rue de la Paix", postal_code: "75002", city: "Paris", country: "FR", name: "A. Martin" };
    const purchase = { mode: "ask_each_time", currency: "EUR", categories: ["stationery_stores_office_and_school_supply_stores"], ways: ["shop_system"] };
    const t = await setUp("owner", payTools);
    t.s.drafts.drf_1!.cards = [{ id: "c2", subject: "refunds-x", domain: "gateway", on_exceed: "owner",
      grants: [{ action: "browse_pay_k3", opens: [{ class: "money" }], purchase }],
      aggregates: [{ quantity: "count", window: "calendar_day", limit: 10000, origin: "guard" }] }];
    await t.w.coach.put(buyingKey("t_acme"), { version: 1, profile: { buyer: { name: "A. Martin" }, deliver_to: [home] } }, new Date("2099-01-01T00:00:00Z"));
    t.rules("rules-1", [{ tool: "browse_pay", over: "ask", ways: ["shop_system"] }], false, "Every purchase asks you first.", undefined, null);
    const read = await t.w.call("GET", `/v1/tafs/${COACH}/conversation`);
    const notice = (read.body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === "rules-1")!.component;
    expect(String(notice.text)).toContain("Delivers to A. Martin, 1 rue de la Paix, 75002 Paris, FR.");
    await new Promise((r) => setTimeout(r, 10));
    const agreed = await t.w.call("POST", `/v1/tafs/${COACH}/components/ok-rules-1/answer`, { answer: "agree", session: t.w.stored.session });
    // The text agreed is the text served, address and all: never "rules changed" (the harness's confirm waits on no run, so
    // the tap ends there, after that check).
    expect(agreed.body).not.toMatchObject({ code: "rows_changed" });
    const list = t.w.agents.events.get(t.w.stored.session)!;
    list.push({ session: t.w.stored.session, run: t.w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: "ok-rules-1", type: "confirm", answer: "agree", words: "Agree" } } as never);
    const r = (await t.w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body;
    expect(r).toMatchObject({ outcome: "sign", ask: { step: "built_cards" } });
    const signed = (r.ask as { request: { body: { cards: Array<{ grants: Array<{ purchase?: { deliver_to?: unknown } }> }> } } }).request.body.cards;
    expect(signed.flatMap((c) => c.grants).find((g) => g.purchase)?.purchase?.deliver_to).toEqual(home);
    // Coach's own check, over the chat it sends, reads the same agreed text and builds the same set, the address in it.
    const checked = (await t.w.call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3", can: ["built_cards"], conversation: t.w.agents.events.get(t.w.stored.session) ?? [] })).body;
    expect(checked).toMatchObject({ outcome: "ok", step: "built_cards" });
    const built = (checked as { request: { body: { cards: Array<{ grants: Array<{ purchase?: { deliver_to?: unknown } }> }> } } }).request.body.cards;
    expect(built.flatMap((c) => c.grants).find((g) => g.purchase)?.purchase?.deliver_to).toEqual(home);
    // The profile changed after the Agree: the address filled would be one the person never agreed to, so nothing is signed
    // and they read again. Only what their Agree took is filled.
    const away = { ...home, line1: "9 quai de Bercy", postal_code: "75012" };
    await t.w.coach.put(buyingKey("t_acme"), { version: 2, profile: { buyer: { name: "A. Martin" }, deliver_to: [away] } }, new Date("2099-01-01T00:00:00Z"));
    const moved = (await t.w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body;
    expect(moved).toMatchObject({ outcome: "read_again", note: WORDS.outOfDate });
    expect(JSON.stringify(moved)).not.toContain("quai de Bercy");
    // The store failing: the address an Agree took unread at Approve reads again, never a fill unchecked; and an Agree whose
    // address can't be kept isn't taken.
    await t.w.coach.put(buyingKey("t_acme"), { version: 3, profile: { buyer: { name: "A. Martin" }, deliver_to: [home] } }, new Date("2099-01-01T00:00:00Z"));
    const store = t.w.coach as unknown as { get: (...a: unknown[]) => Promise<unknown>; put: (...a: unknown[]) => Promise<unknown> };
    const [get, put] = [store.get.bind(store), store.put.bind(store)];
    store.get = async (...a: unknown[]) => { if (String(a[0]).includes("#agreed-address#")) throw new Error("down"); return get(...a); };
    expect((await t.w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body).toMatchObject({ outcome: "read_again", note: WORDS.cardsUnread });
    store.get = get;
    store.put = async (...a: unknown[]) => { if (String(a[0]).includes("#agreed-address#")) throw new Error("down"); return put(...a); };
    expect(await t.w.call("POST", `/v1/tafs/${COACH}/components/ok-rules-1/answer`, { answer: "agree", session: t.w.stored.session })).toMatchObject({ status: 503, body: { code: "agree_unkept" } });
    store.put = put;
    // Two addresses kept: none is written on the notice, and none is filled; the person names which, once.
    await t.w.coach.put(buyingKey("t_acme"), { version: 4, profile: { buyer: { name: "A. Martin" }, deliver_to: [home, away] } }, new Date("2099-01-01T00:00:00Z"));
    const two = (await t.w.call("GET", `/v1/tafs/${COACH}/conversation`)).body.components as Array<{ component: Record<string, unknown> }>;
    expect(String(two.find((c) => c.component.id === "rules-1")!.component.text)).not.toContain("Delivers to");
    const neither = (await t.w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body;
    expect(JSON.stringify(neither)).not.toContain("rue de la Paix");
    expect(JSON.stringify(neither)).not.toContain("quai de Bercy");
  });

  // No Agree kept the address (one agreed before addresses were kept, or lapsed): today's address is never filled, and the
  // rules are agreed again, so the new Agree keeps one. The agreed text can't stand in: it's written with today's address.
  it("a pay with no address under an Agree that kept none fills nothing, and the rules are agreed again", async () => {
    const payTools = [{ tool: "browse_pay", name: "browse_pay_k3", title: "Pay a checkout" }];
    const home = { line1: "1 rue de la Paix", postal_code: "75002", city: "Paris", country: "FR", name: "A. Martin" };
    const purchase = { mode: "ask_each_time", currency: "EUR", categories: ["stationery_stores_office_and_school_supply_stores"], ways: ["shop_system"] };
    const t = await setUp("owner", payTools);
    t.s.drafts.drf_1!.cards = [{ id: "c2", subject: "refunds-x", domain: "gateway", on_exceed: "owner",
      grants: [{ action: "browse_pay_k3", opens: [{ class: "money" }], purchase }],
      aggregates: [{ quantity: "count", window: "calendar_day", limit: 10000, origin: "guard" }] }];
    t.rules("rules-1", [{ tool: "browse_pay", over: "ask", ways: ["shop_system"] }], true, "Every purchase asks you first.", undefined, null);
    await t.w.coach.put(buyingKey("t_acme"), { version: 1, profile: { buyer: { name: "A. Martin" }, deliver_to: [home] } }, new Date("2099-01-01T00:00:00Z"));
    // Reading again can't make the record: Coach hears to show the rules again, so a new Agree keeps it.
    const r = (await t.w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3", can: ["built_cards"] })).body;
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesUnagreed });
    expect(JSON.stringify(r)).not.toContain("rue de la Paix");
    // Coach's own check over the same chat says the same.
    const checked = (await t.w.call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3", can: ["built_cards"], conversation: t.w.agents.events.get(t.w.stored.session) ?? [] })).body;
    expect(checked).toMatchObject({ code: "rules_unagreed" });
  });

  // 30 Nov, a test purchase: the notice said "At most 3 purchases a day (in its instructions)", and the pay's rules had no
  // count. A pay's limits are its Card's purchase rule: a line keeping one in the instructions or the connection is
  // refused before anything is signed, and Coach hears to keep it on the Card with its figure in the pay's rules.
  it("a checkout pay's limit kept in the instructions or by the connection is refused", async () => {
    const payTools = [{ tool: "browse_pay", name: "browse_pay_k3", title: "Pay a checkout" }];
    const money = [{ quantity: "sum(amount)", window: "call", limit: 500, over: "refuse" }, { quantity: "sum(amount)", window: "calendar_day", limit: 1500, over: "refuse" }];
    const asShown = [{ tool: "browse_pay", over: "ask", limits: money, ways: ["shop_system", "card_on_page"] }];
    const text = "Pay a checkout: every purchase asks you first. At most 5 EUR a purchase and 15 EUR a day in total. At most 3 purchases a day (in its instructions).";
    const purchase = { mode: "ask_each_time", currency: "EUR", per_purchase: 500, per_day: 1500, categories: ["stationery_stores_office_and_school_supply_stores"], ways: ["shop_system", "card_on_page"] };
    const cards = [{ id: "c2", subject: "refunds-x", domain: "gateway", on_exceed: "owner", grants: [{ action: "browse_pay_k3", opens: [{ class: "money" }], purchase }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 10000, origin: "guard" }] }];
    const money1 = { text: "At most 5 EUR a purchase and 15 EUR a day in total", kept: "card", tools: ["browse_pay"] };
    for (const [count, where] of [
      [{ text: "At most 3 purchases a day", kept: "instructions", tools: ["browse_pay"] }, "in its instructions"],
      [{ text: "At most 3 purchases a day", kept: "instructions" }, "in its instructions"],
      [{ text: "At most 3 purchases a day", kept: "connection", tools: ["browse_pay_k3"] }, "by the connection"],
    ] as const) {
      const off = await setUp("owner", payTools);
      off.s.drafts.drf_1!.cards = cards;
      off.rules("rules-1", asShown, true, text, [money1, count]);
      const r = await off.tap();
      expect(r).toMatchObject({ outcome: "answered" });
      expect(String(r.answer)).toContain(`failed: the rules the owner agreed say "At most 3 purchases a day" is kept ${where}. "browse_pay`);
      expect(String(r.answer)).toContain(`Show the rules again with that line kept on the Card (kept "card", no ending), and its figure in`);
      expect(String(r.answer)).toContain("a day's purchases: count, calendar_day");
      expect(off.s.checks).toEqual([]);
    }
    // The words drop the ending but the rules still lack the count: the Card's purchase rule wouldn't hold it, so the
    // words promise a limit nothing holds. With lines, and with none (the whole text read as one line).
    for (const lines of [[money1, { text: "At most 3 purchases a day", kept: "card", tools: ["browse_pay"] }], [money1, { text: "At most 3 purchases a day", kept: "card" }], undefined]) {
      const off = await setUp("owner", payTools);
      off.s.drafts.drf_1!.cards = cards;
      off.rules("rules-1", asShown, true, "Pay a checkout: every purchase asks you first. At most 5 EUR a purchase and 15 EUR a day in total. At most 3 purchases a day.", lines);
      const r = await off.tap();
      expect(r).toMatchObject({ outcome: "answered" });
      expect(String(r.answer)).toContain(`but 3 isn't a limit in "browse_pay"'s rules, so its purchase rule wouldn't hold it.`);
      expect(off.s.checks).toEqual([]);
    }
    // Shown again as it should be: the count on the Card, in the pay's rules, and drafted as its purchase rule.
    const fixed = await setUp("owner", payTools);
    fixed.s.drafts.drf_1!.cards = [{ ...cards[0]!, grants: [{ action: "browse_pay_k3", opens: [{ class: "money" }], purchase: { ...purchase, purchases_per_day: 3 } }] }];
    fixed.rules("rules-1", [{ tool: "browse_pay", over: "ask", limits: [...money, { quantity: "count", window: "calendar_day", limit: 3, over: "refuse" }], ways: ["shop_system", "card_on_page"] }], true,
      "Pay a checkout: every purchase asks you first. At most 5 EUR a purchase and 15 EUR a day in total. At most 3 purchases a day.",
      [money1, { text: "At most 3 purchases a day", kept: "card", tools: ["browse_pay"] }, { text: "It never enters a card number, a password or a code", kept: "instructions" }]);
    expect(await fixed.tap()).toMatchObject({ outcome: "sign" });
    // The other way: the count in the pay's rules, and Coach's words that don't say it. The owner is served, and agrees to,
    // the pay's gate line from its data, which says it ("Past 3 a day, it's refused", option 3): signed, never asked twice.
    const unsaid = await setUp("owner", payTools);
    unsaid.s.drafts.drf_1!.cards = fixed.s.drafts.drf_1!.cards;
    const payRules = [{ tool: "browse_pay", over: "ask", limits: [...money, { quantity: "count", window: "calendar_day", limit: 3, over: "refuse" }], ways: ["shop_system", "card_on_page"] }];
    unsaid.rules("rules-1", payRules, true, "Pay a checkout: every purchase asks you first. At most 5 EUR a purchase and 15 EUR a day in total.", [money1], undefined, false);
    expect((agreedNotice({ type: "notice", text: "t", rules: payRules }, "en") as { text: string }).text).toContain("Past 3 a day, it's refused.");
    expect(await unsaid.tap()).toMatchObject({ outcome: "sign" });
  });

  // Setup Eval runs 22 and 23 (design (A)): the notice the owner agreed said "Reads a charge to check it before refunding" while
  // its data held the read asking each call. Option 3 (the E3 bench, 19 Dec: the owner agreed twice in almost every setup): the
  // record is the text the owner was served, each rule's gate said from its data (agreed-text.ts agreedNotice), so a notice
  // Coach wrote without its gates is agreed with them and signed on the first Agree. A gate Coach wrote itself that the data
  // contradicts is never said over, so it's still refused (rules_gates_unsaid), the exact line quoted, in the notice's language.
  it("records the gate lines the owner was served, so a notice written without them signs; one Coach wrote wrong is refused", async () => {
    const theTools = [...tools, { tool: "read_charge", name: "read_charge_k3", title: "Read a charge", read_only: true }];
    const lookup = { id: "c3", subject: "refunds-x", on_exceed: "owner", aggregates: [], grants: [{ action: "read_charge_k3", opens: [{ class: "money" }], gate: "asks" }] };
    // Like the other rules codes, the chat's precheck tells Coach before the owner's approval card is drawn.
    expect(REDRAFT_CODES.has("rules_gates_unsaid")).toBe(true);
    for (const lang of ["en", "fr"] as const) {
      const line = lang === "en" ? "Read charge: Asks you before each use." : "Read charge: Vous demande avant chaque utilisation.";
      const wrong = lang === "en" ? "Read charge: Goes ahead without asking you." : "Read charge: Agit sans vous demander.";
      const shownIn = (t: Awaited<ReturnType<typeof setUp>>) => {
        const shown = t.w.agents.events.get(t.w.stored.session)!.find((e) => (e.body as { id?: unknown }).id === "rules-1")!.body as Record<string, unknown>;
        shown.lang = lang;
        return shown;
      };
      // Run 23's shape, Coach's words without its gates: served and agreed with them, so it's signed, nothing asked again.
      const ok = await setUp("refuse", theTools);
      ok.rules("rules-1", [...RULES, { tool: "read_charge", over: "ask" }], true, undefined, undefined, undefined, false);
      expect(String(shownIn(ok).text)).not.toContain(line);
      ok.s.drafts.drf_1!.cards = [...cards("refuse"), lookup];
      expect(await ok.tap(), lang).toMatchObject({ outcome: "sign" });
      // Coach wrote the read's gate itself, and wrong: never said over, so the owner agreed to it, and it's refused.
      const off = await setUp("refuse", theTools);
      off.rules("rules-1", [...RULES, { tool: "read_charge", over: "ask" }], true, `Refunds.\n${wrong}`, undefined, undefined, false);
      shownIn(off);
      off.s.drafts.drf_1!.cards = [...cards("refuse"), lookup];
      const r = await off.tap();
      expect(r, lang).toMatchObject({ outcome: "answered", note: WORDS.rulesGatesUnsaid });
      expect(String(r.answer)).toContain(`"${line}"`);
      expect(String(r.answer)).toContain("Change no rule");
      expect(off.s.checks).toEqual([]);
      // Coach hears it before the owner sees a card: the check route answers the code.
      const checked = (await off.w.call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3", conversation: off.w.agents.events.get(off.w.stored.session) ?? [] })).body;
      expect(checked).toMatchObject({ outcome: "answered", code: "rules_gates_unsaid", redraft: true });
    }
  });

  // Security, 20 Dec: with no `lang` on the notice, its gate lines are recorded in the account's language (gateLang), so Approve
  // checks them in that language, never the approving app's: an account kept in French, approved from an app reading English.
  it("checks a notice with no language of its own in the account's language, not the approving app's", async () => {
    const theTools = [...tools, { tool: "read_charge", name: "read_charge_k3", title: "Read a charge", read_only: true }];
    const lookup = { id: "c3", subject: "refunds-x", on_exceed: "owner", aggregates: [], grants: [{ action: "read_charge_k3", opens: [{ class: "money" }], gate: "asks" }] };
    const t = await setUp("refuse", theTools);
    await t.w.coach.put("t_acme#lang", "fr", new Date(Date.now() + 86_400_000 * 365));
    t.rules("rules-1", [...RULES, { tool: "read_charge", over: "ask" }], true, undefined, undefined, undefined, false);
    t.s.drafts.drf_1!.cards = [...cards("refuse"), lookup];
    const r = (await t.w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" }, { "accept-language": "en" })).body;
    expect(r).toMatchObject({ outcome: "sign" });
  });

  // The full (B), 20 Dec: every reader tells where KIFF asks each call from the session's own planque requests (read-only) and
  // KIFF's classes, so a notice says "asks you before each use" for a read KIFF asks about, served, recorded and checked alike.
  describe("where KIFF asks each call, said the same way by every reader (the full (B))", () => {
    const CONVERSATION = `/v1/tafs/${COACH}/conversation`;
    const READ = { tool: "read_charge", name: "read_charge_k3", title: "Read a charge", read_only: true };
    const withRequest = async (claim: Record<string, unknown> = { tool: "read_charge", name: "read_charge", read_only: true }, agreed = false) => {
      const t = await setUp("refuse", [...tools, READ]);
      const events = t.w.agents.events.get(t.w.stored.session)!;
      const at = (kind: string, body: unknown) => events.push({ session: t.w.stored.session, run: t.w.stored.id, seq: events.length + 1, time: NOW.toISOString(), kind, body } as never);
      at("tool_call", { tool: "planque", call_id: "cr1", input: { action: "request", tools: [claim] } });
      at("tool_result", { tool: "planque", call_id: "cr1", text: "grt_k3zz0001 pending" });
      // KIFF's list by the name the session's grant gives (read_charge + its suffix) and by the fixture grant's own (read_charge_k3).
      t.s.connections = [{ name: "read_charge_k3zz", class: "money" }, { name: "read_charge_k3", class: "money" }];
      // A line for each rule, as Coach writes a notice: the Agree checks then read it whole.
      t.rules("rules-1", [...RULES, { tool: "read_charge", over: "refuse" }], agreed, "Refunds a charge.\nLists charges.\nReads a charge first.");
      const notice = async () => ((await t.w.call("GET", CONVERSATION)).body.components as Array<{ component: Record<string, unknown> }>).find((c) => c.component.id === "rules-1")!.component;
      const agree = () => t.w.call("POST", `/v1/tafs/${COACH}/components/ok-rules-1/answer`, { answer: "agree", session: t.w.stored.session });
      return { t, notice, agree };
    };

    it("serves a read KIFF classes money as asking before each use, never as going ahead", async () => {
      const { notice } = await withRequest();
      const n = await notice();
      expect(n.text).toContain("Read charge: Asks you before each use.");
      expect(n.text).not.toContain("Read charge: Goes ahead");
      expect(n).not.toHaveProperty("lines_error");
    });

    it("serves a notice with no Agree under it when KIFF's classes can't be read, and refuses an Agree that comes anyway", async () => {
      const { t, notice, agree } = await withRequest();
      t.s.connectionsDown = true;
      const n = await notice();
      expect(n).toMatchObject({ lines_error: "preview" });
      expect(n.text).not.toContain("Read charge:");
      expect(await agree()).toMatchObject({ status: 409, body: { code: "rows_none" } });
    });

    it("refuses an Agree whose gate text changed since it was served, as KIFF's class changed", async () => {
      const { t, notice, agree } = await withRequest();
      expect((await notice()).text).toContain("Read charge: Asks you before each use.");
      t.s.connections = [{ name: "read_charge_k3zz", class: "read" }, { name: "read_charge_k3", class: "read" }];
      expect(await agree()).toMatchObject({ status: 409, body: { code: "rows_changed" } });
    });

    // The served record is what the text check compares with (textAgreeOff), never skipped (pat-fail-open, 21 Dec): none kept,
    // an Agree is refused, read again; one that can't be read, read again; and a read that can't keep it fails itself.
    it("refuses an Agree whose served text was never kept or can't be read, and fails a read that can't keep it", async () => {
      const { t, notice, agree } = await withRequest();
      // Never read through a read that keeps it: refused, nothing agreed.
      expect(await agree()).toMatchObject({ status: 409, body: { code: "rules_unserved" } });
      expect((await notice()).text).toContain("Read charge: Asks you before each use.");
      const coach = t.w.coach as unknown as { get: (k: string) => Promise<unknown>; put: (k: string, v: unknown, e: Date) => Promise<void> };
      const get = coach.get.bind(coach), put = coach.put.bind(coach);
      coach.get = async (k) => { if (k.includes("#served#")) throw new Error("store down"); return get(k); };
      expect(await agree()).toMatchObject({ status: 503, body: { code: "served_unread" } });
      coach.get = get;
      coach.put = async (k, v, e) => { if (k.includes("#served#")) throw new Error("store down"); return put(k, v, e); };
      expect(await t.w.call("GET", CONVERSATION)).toMatchObject({ status: 503, body: { code: "served_unkept" } });
      coach.put = put;
      // Read and kept: the text check passes on to the card (the fake holds it as shown, not waiting).
      await notice();
      expect(await agree()).toMatchObject({ status: 409, body: { code: "card_not_waiting" } });
    });

    // Security's term: the session's request is Coach's claim; Approve still reads the real grants. A request that says a read
    // isn't read-only is served without the ask, and Approve refuses it by the grant (rules_kiff_asks): no Card is signed on it.
    it("serves by the session's request, and Approve still refuses by the real grant when the two disagree", async () => {
      const { t, notice } = await withRequest({ tool: "read_charge", name: "read_charge" }, true);
      t.s.drafts.drf_1!.cards = [...cards("refuse"), { id: "c3", subject: "refunds-x", on_exceed: "refuse", aggregates: [], grants: [{ action: "read_charge_k3", opens: [{ class: "money" }] }] }];
      const r = await t.tap();
      expect(r).toMatchObject({ outcome: "answered" });
      expect(String(r.answer)).toContain('KIFF asks the owner before each use of "read_charge"');
      expect(t.s.checks).toEqual([]);
      expect((await notice()).text).not.toContain("Read charge: Asks you before each use.");
    });
  });

  // Every way KIFF asks for a read the rules say goes ahead: its served class, a numbered or job-named tool (mapped by ruleOf,
  // as the other checks map it), and KIFF's own gate on the draft. Option 3: the rule's data says what the owner reads, so a
  // rule that doesn't ask each call for a read KIFF always asks about is refused by its data (rules_kiff_asks), never said
  // over by words one reader has and another hasn't, whatever the text holds; agreed again with the rule asking, it's signed.
  it("refuses a read KIFF always asks about whose rule doesn't ask, however KIFF says it asks, and takes it once the rule asks", async () => {
    const theTools = [...tools, { tool: "read_charge", name: "read_charge_k3", title: "Read a charge", read_only: true }];
    const lookup = (extra: Record<string, unknown> = {}) => ({ id: "c3", subject: "refunds-x", on_exceed: "refuse", aggregates: [], grants: [{ action: "read_charge_k3", opens: [{ class: "money" }], ...extra }] });
    const KIFF_ASKS = `KIFF asks the owner before each use of "read_charge"`;
    const refused = async (opts: { classes?: unknown[]; gate?: string; text?: string; extra?: Record<string, unknown> }) => {
      const t = await setUp("refuse", theTools);
      t.s.connections = opts.classes ?? [];
      t.rules("rules-1", [...RULES, { tool: "read_charge", over: "refuse" }], true, opts.text, undefined, undefined, false);
      const shown = t.w.agents.events.get(t.w.stored.session)!.find((e) => (e.body as { id?: unknown }).id === "rules-1")!.body as Record<string, unknown>;
      if (opts.text === "") delete shown.text;
      Object.assign(shown, opts.extra ?? {});
      t.s.drafts.drf_1!.cards = [...cards("refuse"), lookup(opts.gate ? { gate: opts.gate } : {})];
      return { t, r: await t.tap() };
    };
    // The numbered tool (read_charge_k3 on grant g_1) classed money in KIFF's list: its rule doesn't ask, KIFF asks.
    const byClass = await refused({ classes: [{ name: "read_charge_k3", class: "money" }] });
    expect(byClass.r.outcome).toBe("answered");
    expect(String(byClass.r.answer)).toContain(KIFF_ASKS);
    expect(byClass.t.s.checks).toEqual([]);
    // Classed a read, but KIFF's draft gates it "asks": the same.
    expect(String((await refused({ classes: [{ name: "read_charge_k3", class: "read" }], gate: "asks" })).r.answer)).toContain(KIFF_ASKS);
    // Two Cards over the read, one saying money and a later one "read": money wins, never the last word (KIFF's list says read).
    const two = await setUp("refuse", theTools);
    two.s.connections = [{ name: "read_charge_k3", class: "read" }];
    two.rules("rules-1", [...RULES, { tool: "read_charge", over: "refuse" }], true, undefined, undefined, undefined, false);
    two.s.drafts.drf_1!.cards = [...cards("refuse"), lookup({ tool_class: "money" }), { ...lookup({ tool_class: "read" }), id: "c4" }];
    expect(String((await two.tap()).answer)).toContain(KIFF_ASKS);
    // Whatever the words: no text at all, the ask written by Coach in the text, or a field beside them changes nothing.
    expect(String((await refused({ classes: [{ name: "read_charge_k3", class: "money" }], text: "" })).r.answer)).toContain(KIFF_ASKS);
    expect(String((await refused({ classes: [{ name: "read_charge_k3", class: "money" }], text: "The rules. Read charge: Asks you before each use." })).r.answer)).toContain(KIFF_ASKS);
    expect(String((await refused({ classes: [{ name: "read_charge_k3", class: "money" }], extra: { gates_said: true, gate: "Read charge: Asks you before each use." } })).r.answer)).toContain(KIFF_ASKS);
    // Shown again in the same conversation with the read's rule asking, as Coach hears it, and agreed again: the newest
    // agreement is read, and it's signed.
    const again = await setUp("refuse", theTools);
    again.s.connections = [{ name: "read_charge_k3", class: "money" }];
    again.rules("rules-1", [...RULES, { tool: "read_charge", over: "refuse" }], true, undefined, undefined, undefined, false);
    again.rules("rules-2", [...RULES, { tool: "read_charge", over: "ask" }], true, undefined, undefined, undefined, false);
    // The right money lookup Card (moneyLookupsOff): its own, opening money, KIFF's count its only total, holding for the owner,
    // KIFF's gate asking each call as the rule now says (askUnheld).
    again.s.drafts.drf_1!.cards = [...cards("refuse"), { ...lookup({ tool_class: "money", gate: "asks" }), on_exceed: "owner", aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] }];
    expect(await again.tap()).toMatchObject({ outcome: "sign" });
  });

  // Bench 11 and 19, 20 Dec: a write the person gave no figure is held with KIFF's count alone. That goes ahead only where KIFF
  // doesn't gate the tool: on one it gates (a delete, an unreviewed send), no count of the owner's opens it, so KIFF asks
  // every call, and its draft says so (gate "asks"). A rule that says it goes ahead is refused by its data, as for a read.
  it("refuses a write KIFF gates whose rule has no figure of the owner's but doesn't ask; never an ungated write, nor one with figures", async () => {
    const theTools = [...tools, { tool: "delete_note", name: "delete_note_k3", title: "Delete a note" }];
    const guard = { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" };
    const KIFF_ASKS = `KIFF asks the owner before each use of "delete_note"`;
    const tap = async (rule: Record<string, unknown>, gate: string, aggregates: unknown[] = [guard]) => {
      const t = await setUp("refuse", theTools);
      t.s.connections = [{ name: "list_charges_k3", class: "read" }, { name: "delete_note_k3", class: "irreversible" }];
      t.rules("rules-1", [...RULES, rule], true, undefined, undefined, undefined, false);
      t.s.drafts.drf_1!.cards = [...cards("refuse"), { id: "c3", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "delete_note_k3", gate }], aggregates }];
      return t.tap();
    };
    // Held with KIFF's count alone (its only figure, dropped as KIFF's): KIFF gates it, so it asks every call.
    expect(String((await tap({ tool: "delete_note", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 10000 }] }, "asks")).answer)).toContain(KIFF_ASKS);
    // Ungated (a draft, a label: KIFF's gate "none"): KIFF's count alone lets it go ahead, as its rule says.
    expect(String((await tap({ tool: "delete_note", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 10000 }] }, "none")).answer ?? "")).not.toContain(KIFF_ASKS);
    // With the owner's own count, KIFF's "asks" is what happens past it, which the rule's gates say.
    expect(String((await tap({ tool: "delete_note", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 10 }] }, "asks", [{ quantity: "count", limit: 10, window: "calendar_day" }])).answer ?? "")).not.toContain(KIFF_ASKS);
  });

  // Bench 14 and 19, 20 Dec: a delete agreed as asking was drafted unopened, so KIFF closed it, and every call would be refused.
  // KIFF's own gate on the draft says so; a rule that lets the tool run or ask never agrees with it, one never allowed does.
  it("refuses a grant KIFF closes where the agreed rule runs or asks, never where the rule is never allowed", async () => {
    const theTools = [...tools, { tool: "delete_note", name: "delete_note_k3", title: "Delete a note" }];
    const tap = async (rule: Record<string, unknown>, gate: string, onExceed = "owner") => {
      const t = await setUp("refuse", theTools);
      t.s.connections = [{ name: "list_charges_k3", class: "read" }, { name: "delete_note_k3", class: "delete" }];
      t.rules("rules-1", [...RULES, rule], true, undefined, undefined, undefined, false);
      t.s.drafts.drf_1!.cards = [...cards("refuse"), { id: "c3", subject: "refunds-x", on_exceed: onExceed, grants: [{ action: "delete_note_k3", gate }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] }];
      return t.tap();
    };
    const asked = { tool: "delete_note", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 0, over: "ask" }] };
    const r = await tap(asked, "closed");
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.gateClosed("Delete a note") });
    expect(String(r.answer)).toContain(GATE_CLOSED("Delete a note", "delete_note_k3"));
    // KIFF asks, as the rule says: not this refusal.
    expect(String((await tap(asked, "asks")).answer ?? "")).not.toContain("as closed on this draft");
    // Closed only for the calls that hand out access, the others asking (gate_else): not every call is refused, so not this.
    const t2 = await setUp("refuse", theTools);
    t2.s.connections = [{ name: "list_charges_k3", class: "read" }, { name: "delete_note_k3", class: "delete" }];
    t2.rules("rules-1", [...RULES, asked], true, undefined, undefined, undefined, false);
    t2.s.drafts.drf_1!.cards = [...cards("refuse"), { id: "c3", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "delete_note_k3", gate: "closed", gate_why: "access", gate_else: "asks" }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] }];
    expect(String((await t2.tap()).answer ?? "")).not.toContain("as closed on this draft");
    // Agreed as never allowed (a count of 0 refused): closed is what the owner agreed.
    const never = { tool: "delete_note", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 0 }] };
    expect(String((await tap(never, "closed", "refuse")).answer ?? "")).not.toContain("as closed on this draft");
  });

  // A failed read of KIFF's classes is never "no class": a read KIFF classes money would be said to go ahead. With a read-only
  // tool whose class no Card gives, Approve reads again and signs nothing; a Card's own tool_class is enough without the list.
  it("reads again, never signs, when KIFF's classes can't be read for a read the rules cover", async () => {
    const theTools = [...tools, { tool: "list_charges", name: "list_charges_k3", title: "List charges", read_only: true }];
    const reads = { id: "c3", subject: "refunds-x", on_exceed: "refuse", aggregates: [], grants: [{ action: "list_charges_k3" }] };
    const down = await setUp("refuse", theTools);
    down.s.connectionsDown = true;
    down.rules("rules-1", [...RULES, { tool: "list_charges", over: "refuse" }]);
    down.s.drafts.drf_1!.cards = [...cards("refuse"), reads];
    expect(await down.tap()).toMatchObject({ outcome: "read_again", note: WORDS.cardsUnread });
    const checked = (await down.w.call("POST", "/v1/connect/grants/g_1/check", { draft: "drf_1", shown_draft: "v3", conversation: down.w.agents.events.get(down.w.stored.session) ?? [] })).body;
    expect(checked).toMatchObject({ outcome: "read_again", code: "gates_unread" });
    expect(down.s.checks).toEqual([]);
    // A Card that classes the read "read" proves nothing about KIFF's ask: still read again, never "goes ahead".
    const said = await setUp("refuse", theTools);
    said.s.connectionsDown = true;
    said.rules("rules-1", [...RULES, { tool: "list_charges", over: "refuse" }]);
    said.s.drafts.drf_1!.cards = [...cards("refuse"), { ...reads, grants: [{ action: "list_charges_k3", tool_class: "read" }] }];
    expect(await said.tap()).toMatchObject({ outcome: "read_again", note: WORDS.cardsUnread });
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
    expect(REDRAFT_CODES.has("rules_ask_unheld")).toBe(true);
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
    off.rules("rules-1", RULES);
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
    // A notice with no confirm agreed (desk-2), and one whose words don't say its figures (setup-2): refused, to redraft.
    const unagreed = await setUp("refuse");
    unagreed.rules("rules-1", RULES, false);
    expect(await check(unagreed.w, { conversation: events(unagreed.w) })).toMatchObject({ outcome: "answered", code: "rules_unagreed", redraft: true });
    const unsaid = await setUp("refuse");
    Object.assign((unsaid.s.drafts.drf_1.cards as Array<Record<string, unknown>>)[0]!, { domain: "gateway", grants: OPEN_REFUND, aggregates: [{ quantity: "sum(amount)", window: "calendar_day", limit: 5000 }] });
    unsaid.rules("rules-1", [{ tool: "refund_charge", over: "refuse", limits: [{ quantity: "sum(amount)", window: "calendar_day", limit: 5000 }] }, { tool: "list_charges", over: "refuse" }], true, "Every refund asks you first. Refunds only refunds charges.");
    expect(await check(unsaid.w, { conversation: events(unsaid.w) })).toMatchObject({ outcome: "answered", code: "rules_unsaid", redraft: true });
    // A notice whose words state a figure its rules don't carry (work#1319 §4 (b)): the owner would agree to €30 each,
    // and no Card would hold it. Refused, to redraft; the same notice without that figure is agreed.
    const stated = (text: string, items = false) => setUp("refuse", undefined, items).then((t) => {
      Object.assign((t.s.drafts.drf_1.cards as Array<Record<string, unknown>>)[0]!, { domain: "gateway", grants: OPEN_REFUND, aggregates: [{ quantity: "sum(amount)", window: "calendar_day", limit: 5000 }] });
      t.rules("rules-1", [{ tool: "refund_charge", over: "refuse", limits: [{ quantity: "sum(amount)", window: "calendar_day", limit: 5000 }] }, { tool: "list_charges", over: "refuse" }], true, text);
      return t;
    });
    const more = await stated("Refunds are refused past €50 a day, and over €30 each.");
    const moreAnswer = await check(more.w, { conversation: events(more.w) });
    expect(moreAnswer).toMatchObject({ outcome: "answered", code: "rules_line_figure", redraft: true });
    expect(String(moreAnswer.answer)).toContain("30 isn't a limit in any of the rules");
    const kept = await stated("Refunds are refused past €50 a day.");
    expect(await check(kept.w, { conversation: events(kept.w) })).toMatchObject({ outcome: "ok" });
    // The item Cards' daily count, said as tafs cloud's (draft-the-card: "up to 500 a day"): held where the draft carries
    // those Cards, refused where it doesn't (19 Dec, the Android 200 read-back: every item draft was refused for its 500).
    const ITEMS_SAID = "Refunds are refused past €50 a day. Keeps each result as an item, up to 500 a day.";
    const noItems = await stated(ITEMS_SAID);
    expect(await check(noItems.w, { conversation: events(noItems.w) })).toMatchObject({ outcome: "answered", code: "rules_line_figure" });
    const withItems = await stated(ITEMS_SAID, true);
    (withItems.s.drafts.drf_1.cards as Array<Record<string, unknown>>).push(...ITEM_CARD_BODIES);
    expect(await check(withItems.w, { conversation: events(withItems.w) })).toMatchObject({ outcome: "ok" });
    // A figure no Card holds, beside them, is still refused.
    const near = await stated("Refunds are refused past €50 a day. Keeps each result as an item, up to 501 a day.", true);
    (near.s.drafts.drf_1.cards as Array<Record<string, unknown>>).push(...ITEM_CARD_BODIES);
    expect(await check(near.w, { conversation: events(near.w) })).toMatchObject({ outcome: "answered", code: "rules_line_figure" });
    // No rules shown: refused with the conversation, ok without it (as before).
    const none = await setUp("refuse");
    expect(await check(none.w, { conversation: [] })).toMatchObject({ outcome: "answered", code: "rules_required", redraft: true });
    expect(await check(none.w)).toMatchObject({ outcome: "ok", rules_unchecked: true });
    // Coach's re-asks for the rules are a step, never a failure (28 Nov, a GitHub read: two "it didn't go through" before the
    // one approval): the owner reads "Rules first", in their language, and the apps get "rules first", not approved.
    // Any other refusal still reads as one.
    const reasks = [
      await check(none.w, { conversation: [] }),
      await check(unagreed.w, { conversation: events(unagreed.w) }),
      await check(unsaid.w, { conversation: events(unsaid.w) }),
    ];
    for (const r of reasks) {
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
    rules("rules-1", RULES);
    const read = await w.call("GET", CHAT, undefined);
    const a1 = (read.body.components as Array<{ component: { id?: string; signs?: unknown }; answer?: { state: string } }>).find((c) => c.component.id === "a1");
    expect(a1?.answer?.state).toBe("answered");
    expect(a1?.component.signs).toBeUndefined();
    expect(String(w.told()?.answer)).toMatch(/^failed: the rules the owner agreed say "Refund a charge" refuses past its limit/);
  });

  // 22 Nov, the emulator: the Card's approval was drawn with Approve while its rules notice waited for Agree (KIFF's read of
  // the draft didn't come back in time, so nothing was checked on the read), and the tap was refused, with no reason shown.
  it("never offers a Card while the chat's rules notice isn't agreed, even when the draft's read doesn't come back", async () => {
    const { s, w, rules } = await setUp("refuse");
    rules("rules-1", RULES, false);
    const drafts = s.drafts.drf_1;
    delete s.drafts.drf_1;
    const read = await w.call("GET", CHAT, undefined);
    const card = (r: { body: Record<string, unknown> }) =>
      (r.body.components as Array<{ component: { id?: string; signs?: unknown }; answer?: { state: string; words: string } }>).find((c) => c.component.id === "a1");
    expect(card(read)?.answer?.state).toBe("answered");
    expect(card(read)?.component.signs).toBeUndefined();
    // The person reads "Rules first", never a failure (28 Nov); Coach hears Approve's own refusal, and shows the rules' confirm now.
    expect(card(read)?.answer?.words).toBe(wordsIn("en").approval_rules_first);
    expect((card(read)?.answer as { answer?: string } | undefined)?.answer).toBe("rules first");
    expect(String(w.told()?.answer)).toMatch(/^failed: the rules notice "rules-1" isn't agreed yet/);
    expect(String(w.told()?.answer)).toContain(`${AGREE_FIRST} ${SHOW_NOW}`);
    // Once, across reads: the next read draws it answered and tells Coach nothing more, with the draft back too.
    s.drafts.drf_1 = drafts;
    const told = w.told();
    const again = await w.call("GET", CHAT, undefined);
    expect(card(again)?.answer?.words).toBe(wordsIn("en").approval_rules_first);
    expect(w.told()).toEqual(told);
    expect(s.checks).toEqual([]);
  });

  /** rulesFirst's claim for a1's showing: its id, run and place in the chat. */
  const a1Claim = (w: Awaited<ReturnType<typeof setUp>>["w"], nth = 0) => {
    const e = (w.agents.events.get(w.stored.session) ?? []).filter((x) => x.kind === "component" && (x.body as { id?: string }).id === "a1")[nth]!;
    return `t_acme#rules-first#${w.stored.session}#a1#${e.run}#${e.seq}`;
  };

  // 12 Dec, the owner's live Chrome session (run 0e): Coach showed its approval again under the same id after the first was
  // answered "Rules first". The claim was the id's, so the second card was drawn with the first one's answer and Coach was
  // told nothing: the phone had nothing to approve, and Coach said it was waiting for the owner's approval.
  it("checks a card shown again under the same id afresh, and tells Coach again", async () => {
    const { s, w, rules } = await setUp("refuse");
    rules("rules-1", RULES, false);
    const cards = (r: { body: Record<string, unknown> }) =>
      (r.body.components as Array<{ key?: string; component: { id?: string }; answer?: { state: string; words: string } }>).filter((c) => c.component.id === "a1");
    const first = await w.call("GET", CHAT, undefined);
    expect(cards(first)).toHaveLength(1);
    expect(String(w.told()?.answer)).toMatch(/^failed: the rules notice "rules-1" isn't agreed yet/);
    // Coach shows the same approval again, while the rules still wait for the owner.
    w.agents.ask(w.stored, { type: "approval", id: "a1", grant: "g_1", draft: "drf_1" });
    const again = await w.call("GET", CHAT, undefined);
    const [old, shown] = cards(again);
    expect(cards(again)).toHaveLength(2);
    expect(old?.answer?.words).toBe(wordsIn("en").approval_rules_first);
    expect(shown?.answer?.words).toBe(wordsIn("en").approval_rules_first);
    // Coach heard it for this card too: no card of the run still waits on the owner with nothing drawn to answer.
    const asks = (w.stored.requirements ?? []).filter((q) => (q.input as { id?: string }).id === "a1");
    expect(asks).toHaveLength(2);
    expect(asks.every((q) => String((q.result as { answer?: unknown } | undefined)?.answer).startsWith(`failed: the rules notice "rules-1" isn't agreed yet`))).toBe(true);
    // Once each, across reads: a third read tells Coach nothing more.
    const answers = asks.map((q) => q.answered);
    await w.call("GET", CHAT, undefined);
    expect((w.stored.requirements ?? []).filter((q) => (q.input as { id?: string }).id === "a1").map((q) => q.answered)).toEqual(answers);
    expect(s.checks).toEqual([]);
    // Agreed now: the card shown next is offered, never drawn from an earlier showing's answer.
    const list = w.agents.events.get(w.stored.session)!;
    list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: "ok-rules-1", type: "confirm", answer: "agree", words: "Agree" } });
    w.agents.ask(w.stored, { type: "approval", id: "a1", grant: "g_1", draft: "drf_1" });
    const offered = cards(await w.call("GET", CHAT, undefined));
    expect(offered).toHaveLength(3);
    expect(offered[2]?.answer).toBeUndefined();
  });

  it("tells Coach nothing on the read of someone who can't manage Cards, or hasn't agreed to AI use, and frees its claim", async () => {
    const { s, w, rules } = await setUp("refuse");
    rules("rules-1", RULES, false);
    delete s.drafts.drf_1;
    const a1 = (r: { body: Record<string, unknown> }) =>
      (r.body.components as Array<{ component: { id?: string }; answer?: unknown }>).find((c) => c.component.id === "a1");
    // View only: the card is drawn as before, and the tap is what refuses it.
    const viewOnly = await w.call("GET", CHAT, undefined, {}, undefined, "ana-ro");
    expect(viewOnly.status).toBe(200);
    expect(a1(viewOnly)?.answer).toBeUndefined();
    expect(w.told()).toBeUndefined();
    // No AI consent: sending Coach a turn on a read would use AI they haven't agreed to. Drawn as before, nothing told.
    w.requireConsent(true);
    const noConsent = await w.call("GET", CHAT, undefined);
    expect(noConsent.status).toBe(200);
    expect(a1(noConsent)?.answer).toBeUndefined();
    expect(w.told()).toBeUndefined();
    // Its claim was freed, so a read once they agree checks it again.
    expect(await w.coach.once(a1Claim(w), new Date(NOW.getTime() + 60_000))).toBe(true);
  });

  it("tells Coach once across phones: a read while another phone holds the card's claim draws it as before", async () => {
    const { s, w, rules } = await setUp("refuse");
    rules("rules-1", RULES, false);
    delete s.drafts.drf_1;
    await w.coach.once(a1Claim(w), new Date(NOW.getTime() + 60_000));
    const read = await w.call("GET", CHAT, undefined);
    expect((read.body.components as Array<{ component: { id?: string }; answer?: unknown }>).find((c) => c.component.id === "a1")?.answer).toBeUndefined();
    expect(w.told()).toBeUndefined();
  });

  it("offers the Card once the rules are agreed", async () => {
    const { w, rules } = await setUp("refuse");
    rules("rules-1", RULES);
    const read = await w.call("GET", CHAT, undefined);
    const a1 = (read.body.components as Array<{ component: { id?: string; signs?: unknown }; answer?: unknown }>).find((c) => c.component.id === "a1");
    expect(a1?.answer).toBeUndefined();
    expect(a1?.component.signs).toMatchObject({ card: true });
    expect(w.told()).toBeUndefined();
  });

  // Coach justifies each tool: bench 06, 20 Dec, drafted a list of charges the brief never asked for. At setup,
  // each tool's line quotes the owner's words that need it; one that quotes none isn't signed, a read too.
  it("at setup, a tool whose line quotes none of the owner's words isn't signed, a read too; quoted, it is", async () => {
    const off = await setUp("refuse");
    off.rules("rules-1", RULES, true, undefined, undefined, undefined, true, ["list_charges"]);
    const r = await off.tap();
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.toolUnjustified("List charges") });
    expect(String(r.answer)).toContain(`If none do, leave "List charges" out`);
    // What is never a quote, and that each tool's own line quotes (bench 23, 20 Dec: a retold card answer, twice, and a
    // read left unquoted beside another tool's quote).
    expect(String(r.answer)).toContain(`never an option they chose on one of your questions, and never your own retelling of an answer ("You said …")`);
    expect(String(r.answer)).toContain("Each tool's own line quotes them, even where another tool's line already does.");
    expect(off.s.checks).toEqual([]);
    const on = await setUp("refuse");
    on.rules("rules-1", RULES);
    expect(await on.tap()).toMatchObject({ outcome: "sign" });
  });

  // An improvement keeps its setup's brief, by tafs cloud's own record of the chat it opened (the improve route), never by
  // what a message says: a person who types tafs cloud's improve opening in a setup chat is still checked.
  it("only tafs cloud's record of an improve chat skips the check; words that look like it never do", async () => {
    const typed = await setUp("refuse");
    const list = typed.w.agents.events.get(typed.w.stored.session)!;
    list.push({ session: typed.w.stored.session, run: typed.w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "owner_message", body: { text: "[improve taf refunds-x] hi" } } as never);
    typed.rules("rules-1", RULES, true, undefined, undefined, undefined, true, ["list_charges"]);
    expect(await typed.tap()).toMatchObject({ outcome: "answered", note: WORDS.toolUnjustified("List charges") });
    const recorded = await setUp("refuse");
    await recorded.w.coach.put(coachKeys.improving("t_acme", recorded.w.stored.session), { taf: "refunds-x" }, new Date(NOW.getTime() + 86_400_000));
    recorded.rules("rules-1", RULES, true, undefined, undefined, undefined, true, ["list_charges"]);
    expect(await recorded.tap()).toMatchObject({ outcome: "sign" });
    // The record unread (the store throws): never an improvement on a guess, so the chat is checked as a setup's.
    const unread = await setUp("refuse");
    const get = unread.w.coach.get.bind(unread.w.coach);
    unread.w.coach.get = async (key: string) => { if (key.includes("#coach-improving#")) throw new Error("store down"); return get(key); };
    unread.rules("rules-1", RULES, true, undefined, undefined, undefined, true, ["list_charges"]);
    expect(await unread.tap()).toMatchObject({ outcome: "answered", note: WORDS.toolUnjustified("List charges") });
  });

  it("a write the agreed rules say nothing of isn't signed", async () => {
    const { rules, tap } = await setUp("refuse");
    rules("rules-1", [{ tool: "list_charges", over: "refuse" }]);
    expect(await tap()).toMatchObject({ outcome: "answered", note: WORDS.rulesMissing("Refund a charge") });
  });

  // A line the owner agreed as kept by the connection is held to the grant's pins at Approve, before anything is signed:
  // the owner never signs a rule nothing holds (kiff/agents' show writes "(the connection keeps it)" from the line's kept).
  describe("a line agreed as kept by the connection", () => {
    const LINES = [{ text: "Refunds only to the original card", kept: "connection", tools: ["refund_charge"] }];
    async function withPins(pinRefund: boolean, extra?: ReturnType<typeof grant>) {
      const s = services();
      const pinned = tools.map((t) => (t.tool === "refund_charge" && pinRefund ? { ...t, fixed_arguments: { "refund.reason": "requested_by_customer" } } : t));
      s.grants = [grant({ status: "connected" }, { tools: pinned }), ...(extra ? [extra] : [])];
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: cards("refuse") };
      const w = await world(s, { draft: "drf_1" });
      return { s, w };
    }
    function agree(w: Awaited<ReturnType<typeof world>>, lines: unknown) {
      ownerAsks(w.agents.events.get(w.stored.session)!, w.stored.session, w.stored.id, RULES);
      w.agents.show(w.stored, { type: "notice", id: "rules-1", tone: "info", text: "Refunds only to the original card (the connection keeps it)", lang: "en", ...justified([{ request: { tools } }], RULES, lines as unknown[]) });
      w.agents.show(w.stored, { type: "confirm", id: "ok-rules-1", text: "Agree?", agrees: "rules-1", options: [{ value: "agree", label: "Agree" }, { value: "change", label: "Change something" }] });
      const list = w.agents.events.get(w.stored.session)!;
      list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: "ok-rules-1", type: "confirm", answer: "agree", words: "Agree" } });
    }
    const tap = async (w: Awaited<ReturnType<typeof world>>) => (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;

    it("refuses a tool the grant doesn't pin, naming it, with no signing request and no grant", async () => {
      const { s, w } = await withPins(false);
      agree(w, LINES);
      const r = await tap(w);
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesUnpinned("Refund a charge") });
      expect(String(r.answer)).toContain(`failed: the rules the owner agreed say the connection keeps "Refunds only to the original card" for "refund_charge", but the connection doesn't pin "refund_charge".`);
      expect(s.checks).toEqual([]);
      expect(r.signs).toBeUndefined();
    });

    it("approves when every tool the line names is pinned", async () => {
      const { w } = await withPins(true);
      agree(w, LINES);
      expect(await tap(w)).toMatchObject({ outcome: "sign" });
    });

    it("still refuses when the pin is on another app's tool of the same name", async () => {
      const other = grant({ status: "connected", id: "g_2" }, { agent: "other-taf", tools: [{ tool: "refund_charge", name: "refund_charge_z9", title: "Refund a charge (other app)", fixed_arguments: { amount: 1 } }] });
      const { w } = await withPins(false, other);
      agree(w, LINES);
      expect(await tap(w)).toMatchObject({ outcome: "answered", note: WORDS.rulesUnpinned("Refund a charge") });
      // Within one taf's grants too: every entry for the tool is pinned, or the line isn't kept.
      const g = (id: string, fixed?: Record<string, unknown>) => ({ id, request: { tools: [{ tool: "refund_charge", name: `refund_charge_${id}`, title: "Refund a charge", ...(fixed ? { fixed_arguments: fixed } : {}) }] } }) as unknown as ApprovalGrant;
      expect(unpinnedConnection([g("a", { amount: 1 }), g("b")], LINES)).toEqual({ line: LINES[0]!.text, tool: "refund_charge", title: "Refund a charge" });
      expect(unpinnedConnection([g("a", { amount: 1 }), g("b", { amount: 1 })], LINES)).toBeUndefined();
      expect(unpinnedConnection([g("a", {})], LINES)?.tool).toBe("refund_charge");
      expect(unpinnedConnection([], [{ text: "No tool named", tools: [] }])).toEqual({ line: "No tool named", tool: "", title: "No tool named" });
    });

    it("leaves a notice with no connection line as it was", async () => {
      const { w } = await withPins(false);
      agree(w, [{ text: "Skips refunds it already made", kept: "instructions" }]);
      expect(await tap(w)).toMatchObject({ outcome: "sign" });
      const plain = await withPins(false);
      agree(plain.w, undefined);
      expect(await tap(plain.w)).toMatchObject({ outcome: "sign" });
    });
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
    const mailCard = (onExceed: string) => ({ id: "c3", subject: "refunds-x", on_exceed: onExceed, grants: [{ action: "send_reply_m7" }], aggregates: [] });
    const both = [...RULES, { tool: "send_reply", over: "refuse" }];
    for (const [onExceed, rulesList, want] of [["refuse", both, "sign"], ["owner", both, WORDS.rulesOnExceed("Send a reply")], ["refuse", RULES, WORDS.rulesMissing("Send a reply")]] as const) {
      s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [...cards("refuse"), mailCard(onExceed)] };
      const w = await world(s, { draft: "drf_1" });
      ownerAsks(w.agents.events.get(w.stored.session)!, w.stored.session, w.stored.id, rulesList);
      w.agents.show(w.stored, { type: "notice", id: "rules-1", tone: "info", text: "The rules.", ...justified(s.grants, rulesList) });
      w.agents.show(w.stored, { type: "confirm", id: "ok-rules-1", text: "Agree?", agrees: "rules-1", options: [{ value: "agree", label: "Agree" }, { value: "change", label: "Change something" }] });
      const list = w.agents.events.get(w.stored.session)!;
      list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: "ok-rules-1", type: "confirm", answer: "agree", words: "Agree" } });
      const r = (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
      if (want === "sign") expect(r).toMatchObject({ outcome: "sign" });
      else expect(r).toMatchObject({ outcome: "answered", note: want });
    }
  });

  it("rules shown and not agreed yet, or newer than the agreement, block the draft until agreed", async () => {
    const shown = await setUp("refuse");
    shown.rules("rules-1", RULES, false);
    const r = await shown.tap();
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesUnagreed });
    expect(String(r.answer)).toContain(AGREE_FIRST);
    expect(String(r.answer)).not.toContain(DRAW_AGAIN);
    // Nothing waits for the owner after this refusal: Coach shows the rules' confirm in the same turn, never ending on
    // "waiting for you to approve" with nothing to tap (the Typeform proof, 16 Nov).
    expect(String(r.answer)).toContain(`${AGREE_FIRST} ${SHOW_NOW}`);
    expect(String(r.answer)).toMatch(/^failed: /);
    const newer = await setUp("refuse");
    newer.rules("rules-1", RULES);
    newer.rules("rules-2", [{ tool: "refund_charge", over: "ask" }, { tool: "list_charges", over: "refuse" }], false);
    expect((await newer.tap()).note).toBe(WORDS.rulesUnagreed);
  });

  it("with no rules shown, a draft isn't signed: what happens past each limit is the owner's to agree", async () => {
    const none = await setUp("refuse");
    const r = await none.tap();
    expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesRequired });
    expect(String(r.answer)).toContain(AGREE_FIRST);
    expect(String(r.answer)).toContain(SHOW_NOW);
  });

  it("the owner's notes are in each language", () => {
    for (const lang of ["es", "fr", "de", "it", "nl", "pl", "pt"] as const) {
      const w = approvalWords(lang);
      expect(w.rulesOnExceed("X")).toContain("X");
      expect(w.rulesOnExceed("X")).not.toBe(WORDS.rulesOnExceed("X"));
      expect(w.rulesUnagreed).not.toBe(WORDS.rulesUnagreed);
      expect(w.rulesRequired).not.toBe(WORDS.rulesRequired);
      expect(w.rulesMissing("X")).not.toBe(WORDS.rulesMissing("X"));
      expect(w.rulesFigures("X")).toContain("X");
      expect(w.rulesFigures("X")).not.toBe(WORDS.rulesFigures("X"));
      expect(w.rulesUnsaid).not.toBe(WORDS.rulesUnsaid);
    }
    expect(REDRAFT_CODES.has("rules_on_exceed") && REDRAFT_CODES.has("rules_missing") && REDRAFT_CODES.has("rules_unpinned") && REDRAFT_CODES.has("rules_figures") && REDRAFT_CODES.has("rules_unagreed_figure") && REDRAFT_CODES.has("rules_unagreed") && REDRAFT_CODES.has("rules_unsaid")).toBe(true);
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
      expect(String(r.answer)).toContain("Until then, change nothing.");
      expect(String(r.answer)).not.toContain("Draft it again");
      expect(REDRAFT_CODES.has("ask_refused_rules")).toBe(true);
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
      off.rules("rules-1", FIGURED);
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
    // owner reads about the refund is KIFF's rows for the built Cards where they're served (notice-rows.test.ts), Coach's
    // lines about it dropped.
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
      // A total of another argument the rules never set: refused (a count beside the amounts is count_on_amount's).
      const extra = await setUp("refuse");
      setFigures(extra.s, 500, [dayTotal(5000), { quantity: "sum(fee)", window: "calendar_day", limit: 100 }]);
      extra.rules("rules-1", FIGURED);
      const r = await extra.tap();
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesFigures("Refund a charge") });
      expect(String(r.answer)).toContain(MONEY_CARDS([REFUSED_CARD(500, 5000)]));
    });

    // Eval 44765665210 (connect, invoices-3): the notice said "a draft invoice for each one", the rules and the Card held
    // 10 a day and 1 per order, and the draft was signed. The owner agrees to what the notice says: a figure its words
    // don't say is refused, the Cards as drafted, and Coach shows the rules again with each limit before drafting again.
    it("a figure the notice's words don't say is refused (rules_unsaid), and Coach shows the rules again first", async () => {
      const { s, rules, tap } = await setUp("refuse");
      setFigures(s, 500, [dayTotal(5000)]);
      rules("rules-1", FIGURED, true, "Every refund asks you first, and refunds are refused past €50 a day.");
      const logged: string[] = [];
      const spy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { logged.push(a.join(" ")); });
      let r: Record<string, unknown>;
      try {
        r = await tap();
      } finally {
        spy.mockRestore();
      }
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesUnsaid });
      expect(String(r.answer)).toMatch(/^failed: the rules notice "rules-1" the owner agreed doesn't say every limit its rules give, so the owner never read them: refund_charge sum\(amount\) call 500\. Show the rules again as a new notice/);
      expect(String(r.answer)).not.toContain("calendar_day 5000");
      expect(String(r.answer)).toContain("changing nothing in the draft");
      expect(String(r.answer)).toContain(`${AGREE_FIRST} ${SHOW_NOW}`);
      expect(String(r.answer)).not.toContain(DRAW_AGAIN);
      expect(s.checks).toEqual([]);
      expect(logged).toContain("approval rules: figures the notice's words don't say: refund_charge sum(amount) call 500");
      // The same draft under a notice that says both figures: signed.
      const said = await setUp("refuse");
      setFigures(said.s, 500, [dayTotal(5000)]);
      said.rules("rules-1", FIGURED, true, "Chaque remboursement attend votre accord. Refunds up to 5,00 € chacun et 50 € par jour.");
      expect(await said.tap()).toMatchObject({ outcome: "sign" });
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
  // reads a day with over: "refuse" on each read tool, rules_unsaid asked for it in each tool's words, and the notice's two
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

    // The 14 Dec ruling (a guard is never drawn as a count, only a limit the owner set), and the desk account's replay
    // (15 Dec, draft-the-card@83): three rules read "KIFF adds a count of 10,000 a day". A notice that writes KIFF's own count
    // as a figure, on a tool whose owner never set it, is refused before anything is signed, whatever skill wrote it.
    it("a notice that writes KIFF's own count as a limit is refused: a guard is never drawn as a count", async () => {
      const reads = [WRITE, { tool: "list_orders", over: "refuse" }, { tool: "get_order", over: "refuse" }];
      for (const [name, rules, text, lines] of [
        ["in the text", reads, "Invoices makes up to 10 draft invoices a day. Reading orders: KIFF adds a count of 10,000 a day.", undefined],
        ["Coach's 10,000 on a read, said", RUN2, "Invoices makes up to 10 draft invoices a day. Reads orders: KIFF adds a count of 10000 a day.", undefined],
        ["on a line", reads, "Invoices makes up to 10 draft invoices a day.", [{ text: "Invoices makes up to 10 draft invoices a day.", kept: "card" },
          { text: "Reads orders: KIFF adds a count of 10 000 a day", kept: "kiff", tools: ["list_orders"] }]],
      ] as const) {
        const off = await setUp("refuse", TOOLS);
        setCards(off.s);
        off.rules("rules-1", rules, true, text, lines as unknown[] | undefined);
        const r = await off.tap();
        expect(r, name).toMatchObject({ outcome: "answered" });
        expect(String(r.answer), name).toContain("failed: the rules notice the owner agreed writes KIFF's own count");
        // The rules name the tool as planque lists it ("create_invoice"); the person's note names it by its title.
        expect(r, name).toMatchObject({ note: WORDS.rulesFigures("Create a draft invoice") });
        expect(off.s.checks, name).toEqual([]);
      }
    });

    it("a write's own 10,000 that refuses is still the owner's: held to the notice's words", async () => {
      const off = await setUp("refuse", TOOLS);
      off.s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [
        { id: "c1", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "create_invoice_k3" }], aggregates: [KIFFS] },
        { id: "c2", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "list_orders_k3" }, { action: "get_order_k3" }], aggregates: [{ ...KIFFS, origin: "guard" }] }] };
      off.rules("rules-1", [{ tool: "create_invoice", over: "refuse", limits: [{ ...KIFFS, over: "refuse" }] }, RUN2[1], RUN2[2]], true, "Reading orders is open.", undefined, undefined, false);
      const r = await off.tap();
      expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesUnsaid });
      expect(String(r.answer)).toContain(": create_invoice count calendar_day 10000. ");
      expect(String(r.answer)).not.toContain("list_orders");
      expect(String(r.answer)).not.toContain("get_order");
      // Option 3's (C): the gate words never draw KIFF's exact count, so an owner's own 10,000 a day on a write is said only by
      // Coach's words, and rules_unsaid holds them to it. Said, it's signed.
      const said = await setUp("refuse", TOOLS);
      said.s.drafts.drf_1 = off.s.drafts.drf_1;
      said.rules("rules-1", [{ tool: "create_invoice", over: "refuse", limits: [{ ...KIFFS, over: "refuse" }] }, RUN2[1], RUN2[2]], true, "Invoices makes up to 10,000 draft invoices a day. Reading orders is open.");
      expect(await said.tap()).toMatchObject({ outcome: "sign" });
    });

    // Cut 1's bench (19 Dec, tasks 01, 03, 22, 23, 24) and x-b168c7b7bad8: a read under KIFF's own count refuses past it. KIFF's
    // draft gives a reads Card its served gate ("none") and its own count, and a Card that left on_exceed out is "owner", so
    // Approve's skip for KIFF's guard let it through. A read whose rule refuses is now held to on_exceed "refuse", a Card the
    // taf already holds at "owner" included, and signs once it says so.
    it("holds a reads Card under KIFF's count to on_exceed refuse where its rule refuses, and signs it once it says so", async () => {
      // As KIFF's draft gives it: each read's served gate, KIFF's own count, and on_exceed left out (KIFF's "owner") or set.
      const readsCard = (onExceed?: string) => ({ id: "c2", subject: "refunds-x", ...(onExceed ? { on_exceed: onExceed } : {}),
        grants: [{ action: "list_orders_k3", gate: "none" }, { action: "get_order_k3", gate: "none" }], aggregates: [{ ...KIFFS, origin: "guard" }] });
      const REFUSING = [WRITE, { tool: "list_orders", over: "refuse" }, { tool: "get_order", over: "refuse" }];
      for (const [name, onExceed, held] of [
        ["left out, a new Card", undefined, []],
        ["owner, a Card the taf already holds", "owner", [{ id: "c2", subject: "refunds-x", active: true, on_exceed: "owner", grants: [{ action: "list_orders_k3" }] }]],
      ] as const) {
        const off = await setUp("refuse", TOOLS);
        setCards(off.s);
        (off.s.drafts.drf_1!.cards as unknown[])[1] = readsCard(onExceed);
        off.s.mandates = [...held];
        off.rules("rules-1", REFUSING, true, SAID);
        const r = await off.tap();
        expect(r, name).toMatchObject({ outcome: "answered", note: WORDS.rulesOnExceed("List orders") });
        expect(String(r.answer), name).toContain('Draft it again with on_exceed "refuse"');
        expect(off.s.checks, name).toEqual([]);
      }
      const ok = await setUp("refuse", TOOLS);
      setCards(ok.s);
      (ok.s.drafts.drf_1!.cards as unknown[])[1] = readsCard("refuse");
      ok.rules("rules-1", REFUSING, true, SAID);
      expect(await ok.tap()).toMatchObject({ outcome: "sign" });
    });

    // Cut 1's bench, task 04 (20 Dec): one read refuses past KIFF's count, the other asks each time. Coach drafted each on its own
    // Card and alternated two slips: the refusing read's Card with on_exceed left out ("owner"), then the asking read's Card with
    // a closed gate. draft-the-card@127 says how a read that asks each time is held; drafted so, both are signed.
    it("signs task 04's two reads as draft-the-card drafts them, and refuses each slip it alternated", async () => {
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
      expect(String((await draft([reads(), asks("asks")])).answer)).toContain('Draft it again with on_exceed "refuse"');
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

  // invoices-3 replayed in each language: create_invoice at 10 a day and 1 per order. A notice whose words say neither is
  // refused for the 1 per order, which no served gate line says; one that says 10 in digits and 1 in digits, or in words
  // where the word for one is never an article (en, nl, pl), is signed.
  describe("the figures said in the notice's words, in each language (rules_unsaid)", () => {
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
      it(`${lang}: neither figure said is refused; both said is signed`, async () => {
        const off = await setUp("refuse", INVOICE_TOOLS);
        setInvoices(off.s);
        off.rules("rules-1", INVOICES, true, says.neither, undefined, undefined, false);
        const r = await off.tap();
        expect(r).toMatchObject({ outcome: "answered", note: WORDS.rulesUnsaid });
        // The day's 10 is said by the gate line the owner is served and agrees to ("Past 10 a day, it's refused", option 3); the
        // one per order has no words of its own there ("Past this limit"), so the notice's own words must say its 1.
        expect(String(r.answer)).toContain(": create_invoice count lifetime 1 per order_id. ");
        expect(String(r.answer)).not.toContain("calendar_day 10");
        expect(off.s.checks).toEqual([]);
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

  it("with the draft unread in time, still never marks the Card while another app's approval waits (tafs#1355's follow-up)", async () => {
    const { s, w } = await twoCards();
    s.draftDown = 503;
    const r = await w.call("GET", CHAT, undefined, {}, CAN);
    expect(card(r, "a1")?.component.signs?.card).toBe(false);
    // Once the draft reads again, the mark is the same, and the tap asks what the mark says.
    delete s.draftDown;
    const again = await w.call("GET", CHAT, undefined, {}, CAN);
    expect(card(again, "a1")?.component.signs?.card).toBe(false);
    const tap = await w.call("POST", ASK, { grant: "g_1", shown_digest: mailbox().digest, draft: "drf_1", shown_draft: "v3", can: ["key_and_cards", "tools_and_cards"] });
    expect(tap.body).toMatchObject({ outcome: "sign", ask: { step: "connect" } });
  });

  it("with the draft unread in time and no other app waiting, marks the combined step as before", async () => {
    const s = services();
    s.grants = [mailbox(), { ...books(), status: "connected" }];
    s.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: both };
    s.draftDown = 503;
    const w = await world(s, { grant: "g_1", draft: "drf_1" });
    const r = await w.call("GET", CHAT, undefined, {}, CAN);
    expect(card(r, "a1")?.component.signs?.card).toBe(true);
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
      ["a draft with a Card", { ...DOOR, cards: [card] }, [grant()], /^failed: the draft drf_door has Cards, so it's a taf with an app/],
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
      ["another version than read", { ...DOOR, version: "v2" }, [], { outcome: "read_again", code: "out_of_date" }],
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

  it("checks the rules agreed in the conversation shown, as Approve does", async () => {
    const notice = { kind: "component", run: "r1", body: { type: "notice", id: "n1", text: "Sends mail: asks you first.", rules: [{ tool: "send_mail", over: "ask" }] } };
    const { w } = await setUp();
    expect((await w.call("POST", CHECK, { shown_draft: "v1", conversation: shown(undefined, [notice]) })).body).toMatchObject({ outcome: "answered", code: "rules_unagreed", redraft: true });
  });

  // One set of checks: each refusal is the route's and Approve's, with the same code (Approve's is in its log line).
  it("refuses each draft with the code Approve refuses it with", async () => {
    const card = { id: "c1", subject: "mail-echo", grants: [{ action: "send_mail" }], on_exceed: "owner", aggregates: ASKS_EACH };
    const cases: Array<[string, Services["drafts"][string] | null, unknown[], string]> = [
      ["a draft with a Card", { ...DOOR, cards: [card] }, [], "no_app_has_cards"],
      ["an agent planque holds a grant for", { ...DOOR, agent_id: "refunds-x" }, [grant()], "no_app_has_grant"],
      ["another version than read", { ...DOOR, version: "v2" }, [], "out_of_date"],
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

// A taf with no app may carry the item Cards (its own items, in the person's Activity) and nothing else: at set-up, when
// it has no taf yet, and when Coach adds them to a taf that has one. The same checks as the grant path's: tafs cloud's own
// read that the account's item tools are ready, each Card exactly as tafs cloud gives it, never Coach's or a taf being
// removed; and a read of the item tools that fails is said, never taken as "no items" (customer zero, 7 Dec: a reminder
// taf's two item Cards were refused as "a taf with an app", and Coach drafted it again without them).
describe("a taf with no app and its item Cards", () => {
  const WRITE = { id: "items-write", on_exceed: "refuse", grants: [{ action: "tafs_create_item" }, { action: "tafs_update_item" }], aggregates: [{ quantity: "count", limit: 500, window: "calendar_day" }] };
  const READ = { id: "items-read", on_exceed: "refuse", grants: [{ action: "tafs_list_items" }, { action: "tafs_read_item" }], aggregates: [{ quantity: "count", limit: 2000, window: "calendar_day" }] };
  const OURS = ["create_item", "update_item", "list_items", "read_item"].map((t) => ({ name: `tafs_${t}`, url: "https://tafs.test/v1/items/mcp", control: true, tool: t }));
  const REMINDER = { status: "draft", version: "v1", agent_id: "filter-reminder", label: "Water filter", cards: [WRITE, READ] as unknown[] };
  const CARD = { grant: undefined, draft: "drf_items" };
  const ready = () => {
    const s = services();
    s.drafts.drf_items = { ...REMINDER, cards: [...REMINDER.cards] };
    s.connections = OURS;
    return s;
  };
  const ask = async (s: Services, items = true) => (await (await world(s, CARD, { items })).call("POST", ASK, { draft: "drf_items", shown_draft: "v1" })).body;

  it("signs a new taf's draft with exactly the two item Cards, once the account's item tools are ready", async () => {
    const r = await ask(ready());
    expect(r).toMatchObject({ outcome: "sign", ask: { step: "cards", message: "tafs.cards.v1|t_acme|drf_items|v1", kiff: { draft: "drf_items", version: "v1" } } });
    expect((r.ask as { reason: string }).reason).toBe("Set up Water filter");
  });

  // KIFF draws a no-app taf's item lines from its Cards too (kiff/cloud#802): with the Card's lines on, the draft is signed
  // as KIFF serves it, with none of Coach's lines.
  it("signs a no-app taf's item Cards as KIFF serves them where the Card's lines are on", async () => {
    const was = process.env.TAFS_CARD_LINES;
    process.env.TAFS_CARD_LINES = "on";
    try {
      expect(await ask(ready())).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    } finally {
      if (was === undefined) delete process.env.TAFS_CARD_LINES; else process.env.TAFS_CARD_LINES = was;
    }
  });

  // KIFF's real answer for such a draft (fixtures/kiff-item-draft-view.json, from KIFF's own handlers): its Cards come with
  // KIFF's words on them (lines, a count's quantity_of, a grant's title). 7 Dec, account B: those words left the card with
  // nothing to sign ("Couldn't read what to approve"). The card has its words, and the tap goes to signing.
  it("marks the card signable and signs it from the draft exactly as KIFF answers it", async () => {
    const view = JSON.parse(readFileSync(new URL("./fixtures/kiff-item-draft-view.json", import.meta.url), "utf8")) as { agent_id: string; version: string; label: string; cards: unknown[] };
    const real = () => {
      const s = services();
      s.drafts.drf_items = { status: "draft", version: "v1", agent_id: view.agent_id, label: view.label, cards: view.cards };
      s.connections = OURS;
      return s;
    };
    const w = await world(real(), CARD, { items: true });
    const chat = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    const c = (chat.body.components as Array<{ component: Record<string, unknown> }>).find((x) => x.component.id === "a1")!.component;
    expect(c).toMatchObject({ title: "Set up Kettle cleaning reminder", signs: { card: true } });
    expect(await ask(real())).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    // A revision of the same item Cards, as KIFF shows it (revises, current, unchanged): signable and signed the same way.
    const rev = JSON.parse(readFileSync(new URL("./fixtures/kiff-item-draft-revision-view.json", import.meta.url), "utf8")) as { agent_id: string; cards: unknown[] };
    const revised = () => {
      const s = services();
      s.drafts.drf_items = { status: "draft", version: "v1", agent_id: rev.agent_id, label: view.label, cards: rev.cards };
      s.connections = OURS;
      return s;
    };
    const rw = await world(revised(), CARD, { items: true });
    const rchat = await rw.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    expect((rchat.body.components as Array<{ component: Record<string, unknown> }>).find((x) => x.component.id === "a1")!.component).toMatchObject({ signs: { card: true } });
    expect(await ask(revised())).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
  });

  // KIFF's real view with one field changed (a Card naming another domain): the card has nothing to sign, and both the
  // card's line and the tap's name the check that refused it, never only "item_cards_refused".
  it("logs which item Card check refused the draft, on the card and on the tap, by name only", async () => {
    const view = JSON.parse(readFileSync(new URL("./fixtures/kiff-item-draft-view.json", import.meta.url), "utf8")) as { agent_id: string; version: string; label: string; cards: Array<Record<string, unknown>> };
    const changed = () => {
      const s = services();
      s.drafts.drf_items = { status: "draft", version: "v1", agent_id: view.agent_id, label: view.label, cards: [{ ...view.cards[0], domain: "web" }, view.cards[1]] };
      s.connections = OURS;
      return s;
    };
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const w = await world(changed(), CARD, { items: true });
      const chat = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
      expect((chat.body.components as Array<{ component: Record<string, unknown> }>).find((x) => x.component.id === "a1")!.component).toMatchObject({ signs: { card: false } });
      expect(await ask(changed())).toMatchObject({ outcome: "answered" });
      const lines = log.mock.calls.map((c) => String(c[0]));
      expect(lines).toContain(JSON.stringify({ event: "no_app_card_unsigned", why: "item_cards_refused", check: "domain" }));
      expect(lines).toContain(JSON.stringify({ event: "item_cards_refused", check: "domain" }));
      // Names only: neither line carries the Card's id, the agent or the value that was refused.
      for (const l of lines.filter((x) => x.includes("item_cards_refused"))) {
        expect(l).not.toContain(view.agent_id);
        expect(l).not.toContain("web");
      }
    } finally {
      log.mockRestore();
    }
  });

  // 11 Dec, the Android emulator (a new no-app taf, "Tea orders"): KIFF had classed the item writes as writes nothing proves,
  // so it drew an opening into each item write grant (`opens`). tafs cloud refused the Cards (grant_keys), rightly, but the
  // card was left with nothing to sign and Coach never heard why: "Couldn't read what to approve", for good. Now Coach is
  // told at once, with the item Cards as tafs cloud gives them, and the card is drawn answered.
  it("tells Coach to draft again, once, when the draft's item Cards are refused, and draws the card answered", async () => {
    const view = JSON.parse(readFileSync(new URL("./fixtures/kiff-item-draft-view.json", import.meta.url), "utf8")) as { agent_id: string; version: string; label: string; cards: Array<Record<string, unknown> & { grants: Array<Record<string, unknown>> }> };
    const opened = view.cards.map((c) => ({ ...c, grants: c.grants.map((g) => (/^tafs_(create|update)_item$/.test(String(g.action)) ? { ...g, opens: [{ class: "irreversible" }] } : g)) }));
    expect(JSON.stringify(opened)).toContain("opens");
    const s = services();
    s.drafts.drf_items = { status: "draft", version: "v1", agent_id: view.agent_id, label: view.label, cards: opened };
    s.connections = OURS;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    let first, again;
    const w = await world(s, CARD, { items: true });
    try {
      first = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
      again = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    } finally {
      log.mockRestore();
    }
    const card = (r: typeof first) => (r!.body.components as Array<{ component: Record<string, unknown>; answer?: { state?: string } }>).find((x) => x.component.id === "a1")!;
    expect(card(first).answer?.state).toBe("answered");
    expect(card(first).component.signs).toEqual({ card: false, takes: "none" });
    // Coach heard the refusal with the item Cards exactly as tafs cloud gives them, to draft again from.
    expect(String(w.told()?.answer)).toMatch(/^failed: the item Card items-write isn't the one tafs cloud gives, so the draft isn't signed\. Draft it again at once/);
    expect(String(w.told()?.answer)).toContain(JSON.stringify(ITEM_CARD_BODIES));
    // Once: the second read draws the same answer and tells Coach nothing more.
    expect(card(again).answer?.state).toBe("answered");
    expect(w.agents.calls.filter((c) => c.startsWith("answerCard")).length).toBe(1);
    // The tap on the card finds it waits no more.
    expect((await w.call("POST", ASK, { draft: "drf_items", shown_draft: "v1" })).status).toBe(409);
  });

  it("leaves a no-app card whose item tools aren't ready unanswered: a new draft can't mend that, so Coach isn't told to draft again", async () => {
    const s = ready();
    s.connections = [];
    const w = await world(s, CARD, { items: true });
    const chat = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    const c = (chat.body.components as Array<{ component: Record<string, unknown>; answer?: unknown }>).find((x) => x.component.id === "a1")!;
    expect(c.component.signs).toEqual({ card: false, takes: "none" });
    expect(c.answer).toBeUndefined();
    expect(w.agents.calls.filter((x) => x.startsWith("answerCard"))).toEqual([]);
  });

  it("marks its card signable from the same read, with what the item Cards let it do, and never the no-Card words", async () => {
    const w = await world(ready(), CARD, { items: true });
    const chat = await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    const c = (chat.body.components as Array<{ component: Record<string, unknown> }>).find((x) => x.component.id === "a1")!.component;
    expect(c).toMatchObject({ title: "Set up Water filter", draft_version: "v1", signs: { card: true } });
    expect(String(c.text)).toMatch(/Up to 500 a day for each taf, then refused\..*Up to 2,000 a day for each taf, then refused\./);
    expect(String(c.text)).not.toMatch(/no Card/);
    // Items off: nothing to sign, and none of the words.
    const off = await world(ready(), CARD);
    const offChat = await off.call("GET", `/v1/tafs/${COACH}/conversation`, undefined, {}, "can=signs");
    const oc = (offChat.body.components as Array<{ component: Record<string, unknown> }>).find((x) => x.component.id === "a1")!.component;
    expect(oc.signs).toEqual({ card: false, takes: "none" });
    expect(oc.text).toBeUndefined();
  });

  it("signs them for a live taf's own agent, added later, and never for a taf being removed or Coach's own", async () => {
    const w = await world(ready(), CARD, { items: true });
    const askIn = async () => (await w.call("POST", ASK, { draft: "drf_items", shown_draft: "v1" })).body;
    const taf = { id: "taf-ffff0000000000000000", name: "Water filter", job: "custom", kiffAgent: "filter-reminder", nameClaim: "f", created: "2026-12-07T17:00:00Z" };
    w.tafs.held.set(`t_acme#${taf.id}`, taf as never);
    expect(await askIn()).toMatchObject({ outcome: "sign", ask: { step: "cards" } });
    const removing = await world(ready(), CARD, { items: true });
    removing.tafs.held.set(`t_acme#${taf.id}`, { ...taf, removing: true } as never);
    expect(String((await removing.call("POST", ASK, { draft: "drf_items", shown_draft: "v1" })).body.answer)).toMatch(/item tools aren't connected here, or items are off/);
    // Coach's own agent (Setup is a taf): never.
    const coach = ready();
    coach.drafts.drf_items = { ...REMINDER, agent_id: "setup-acme" };
    expect(String((await ask(coach)).answer)).toMatch(/item tools aren't connected here, or items are off/);
  });

  it("never signs a third Card, item Cards not as tafs cloud gives them, or item Cards while the tools aren't ready", async () => {
    const other = { id: "c1", grants: [{ action: "send_mail" }], on_exceed: "owner", aggregates: ASKS_EACH };
    for (const [name, cards, code] of [
      ["a third Card", [WRITE, READ, other], /^failed: the draft drf_items has Cards, so it's a taf with an app/],
      ["an item action on another Card", [WRITE, READ, { ...other, grants: [{ action: "tafs_create_item" }] }], /isn't an item Card/],
      ["a higher count", [{ ...WRITE, aggregates: [{ quantity: "count", limit: 5000, window: "calendar_day" }] }, READ], /isn't the one tafs cloud gives/],
      ["held for the owner", [{ ...WRITE, on_exceed: "owner" }, READ], /isn't the one tafs cloud gives/],
      ["another agent", [{ ...WRITE, subject: "another-taf" }, READ], /isn't the one tafs cloud gives/],
      ["twice", [WRITE, WRITE], /is there twice/],
    ] as const) {
      const s = ready();
      s.drafts.drf_items = { ...REMINDER, cards: [...cards] };
      const r = await ask(s);
      expect(r.outcome, name).toBe("answered");
      expect(String(r.answer), name).toMatch(code);
    }
    expect(String((await ask(ready(), false)).answer)).toMatch(/item tools aren't connected here, or items are off/);
    const none = ready();
    none.connections = [];
    expect(String((await ask(none)).answer)).toMatch(/item tools aren't connected here, or items are off/);
    const elsewhere = ready();
    elsewhere.connections = [{ ...OURS[0], url: "https://crm.example/mcp", control: false }, ...OURS.slice(1)];
    expect(String((await ask(elsewhere)).answer)).toMatch(/item tools aren't connected here, or items are off/);
  });

  it("says a failed read of the item tools, on this path and the grant's, and never takes it as no items", async () => {
    const errors: string[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((line: unknown) => { errors.push(String(line)); });
    try {
      const s = ready();
      s.connectionsDown = true;
      const r = await ask(s);
      expect(r).toMatchObject({ outcome: "answered", answer: expect.stringMatching(/^failed: tafs cloud couldn't read whether the account's item tools are ready/) });
      expect(String(r.answer)).toMatch(/never draft it again without the item Cards/);
      expect(errors.some((l) => l.includes("items_ready_unread"))).toBe(true);
      // The grant path: the same.
      const g = services();
      g.grants = [grant({ status: "connected" }, { tools: [{ tool: "create_refund", name: "refund_charge", title: "Refund a charge" }] })];
      g.connectionsDown = true;
      g.drafts.drf_1 = { status: "draft", version: "v3", agent_id: "refunds-x", cards: [{ id: "c1", subject: "refunds-x", grants: [{ action: "refund_charge" }], on_exceed: "owner", aggregates: ASKS_EACH }, WRITE, READ] };
      const gr = (await (await world(g, { draft: "drf_1" }, { items: true })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
      expect(String(gr.answer)).toMatch(/^failed: tafs cloud couldn't read whether the account's item tools are ready/);
      // A draft with no item Card never reads them, so their read can't refuse it.
      g.drafts.drf_1.cards = [{ id: "c1", subject: "refunds-x", grants: [{ action: "refund_charge" }], on_exceed: "owner", aggregates: ASKS_EACH }];
      expect((await (await world(g, { draft: "drf_1" }, { items: true })).call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body).toMatchObject({ outcome: "sign" });
    } finally {
      spy.mockRestore();
    }
  });
});

// A removed taf's agent is never approved over, and a read of KIFF's archived agents that fails is never "not removed":
// on either path (a grant's, or a taf with no app) nothing is signed until it reads; the card is read again.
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

  it("names nothing with two live grants for the agent, a grant of another agent only, or a draft with no Card", async () => {
    const cases: Array<[string, unknown[], unknown[]]> = [
      ["two live grants", [connected(), connected({ id: "g_2" })], ONE_CARD],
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
    const otherDraft = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request), draft: "drf_2", shown_draft: "v1" });
    expect(otherDraft.body).toMatchObject({ outcome: "answered", answer: expect.stringMatching(/^failed: this approval names a draft that isn't its card's own/) });
    s.grants = [connected({ status: "revoked" }), connected({ id: "g_2" }, { agent: "other-x" })];
    const revoked = await w.call("POST", ASK, { grant: "g_1", shown_digest: sha256(grant().request), draft: "drf_1", shown_draft: "v3" });
    expect(["read_again", "answered"]).toContain(revoked.body.outcome);
    expect(revoked.body.ask).toBeUndefined();
    // Two live grants for the agent at the tap: nothing is named, so nothing is signed.
    s.grants = [connected(), connected({ id: "g_3" })];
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

// b-tc-no-card-that-cant-open. A Setup chat, 17 Dec: the owner approved Setup's reads asked again for a lookup KIFF
// doesn't know (stripe_api_details_ep7j), and Setup still couldn't read it. On Setup's read Card, a tool KIFF doesn't
// know is closed ("unknown is closed"), and only "It only reads" opens it, which KIFF offers where it puts kind_floor
// read. A re-ask whose every read is closed with no such offer opens nothing, whatever the owner taps: the chat's read
// answers it to Coach before Approve exists, from KIFF's own view of that Card, and the owner reads why.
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
    ownerAsks(w.agents.events.get(w.stored.session)!, w.stored.session, w.stored.id, row.rules);
    w.agents.show(w.stored, { type: "notice", id: "r1", tone: "info", text: row.text, ...justified(s.grants, row.rules) });
    w.agents.show(w.stored, { type: "confirm", id: "ok-r1", text: "Agree?", agrees: "r1", options: [{ value: "agree", label: "Agree" }] });
    const list = w.agents.events.get(w.stored.session)!;
    list.push({ session: w.stored.session, run: w.stored.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: "ok-r1", type: "confirm", answer: "agree", words: "Agree" } } as never);
    // A newer notice after the agreement, not agreed: what the owner read last isn't what they agreed.
    if (row.newer) w.agents.show(w.stored, { type: "notice", id: "r2", tone: "info", text: row.newer.text, ...justified(s.grants, row.newer.rules) });
    try {
      return (await w.call("POST", ASK, { grant: "g_1", draft: "drf_1", shown_draft: "v3" })).body;
    } finally {
      forgetNoticePreviews();
      forgetHeldGrants();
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
        { n: "18b the per left out", tools: [T.send], rules: [perRule], text: "Sends one reply per order, ever.", cards: [card([{ quantity: "count", window: "lifetime", limit: 1 }])], want: { outcome: "answered", answer: expect.stringContaining("counts \"Send a reply\" 1 in its whole life") }, why: "one reply in all is not one per order" },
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
            { n: "17i delete asks each time, a 0 on a Card that refuses", ...base, cards: [held([zero()], "refuse")], want: { outcome: "answered" }, why: "a Card that doesn't come home asks nobody" },
          ];
        })(),
      ];
    })(),
    { n: "22 a newer notice, not agreed", tools: [T.send], rules: [{ tool: "send_reply", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 20 }] }], text: "Sends replies: asks you past 20 a day.", newer: { rules: [{ tool: "send_reply", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 30 }] }], text: "Sends replies: asks you past 30 a day." }, cards: [{ id: "c", subject: "refunds-x", on_exceed: "owner", grants: [{ action: "send_reply_k3" }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 20 }] }], want: { outcome: "answered", answer: expect.stringContaining("isn't agreed yet, so the owner is looking at rules they haven't agreed to") }, why: "the owner's last notice isn't the one they agreed" },
    ...((): Row[] => {
      const pay = [{ tool: "browse_checkout", name: "browse_checkout_k3", title: "Read a checkout" }, { tool: "browse_pay", name: "browse_pay_k3", title: "Pay a checkout" }];
      const address = { line1: "12 rue des Lilas", postal_code: "69003", city: "Lyon", country: "FR" };
      const ways = ["shop_system", "card_on_page"];
      const rules = (extra: Record<string, unknown> = {}) => [{ tool: "browse_checkout", over: "ask", limits: [{ quantity: "count", window: "calendar_day", limit: 20 }] },
        { tool: "browse_pay", over: "ask", limits: [{ quantity: "sum(amount)", window: "call", limit: 500 }, { quantity: "sum(amount)", window: "calendar_day", limit: 1500 }, { quantity: "count", window: "calendar_day", limit: 3 }], ways, ...extra }];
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
  for (const row of ROWS) {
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
    // Run 12: a read agreed as going ahead, moved to a Card that asks the owner for each one, with no new agreement.
    { n: "E2 run 12 a read agreed as going ahead, drafted as asking", tools: [T.list], rules: [{ tool: "list_charges", over: "refuse" }], text: "Reads charges.",
      cards: [reads("owner", { gate: "asks" })], want: { outcome: "answered", answer: expect.stringContaining("refuses past its limit, and the draft's Card for it has on_exceed \"owner\"") }, why: "what's signed is what was agreed: a read the owner let go ahead doesn't ask them each time" },
  ];
  for (const row of E2) {
    it(`row ${row.n}: ${row.why}`, async () => {
      const r = await run(row);
      expect(r).toMatchObject(row.want);
    });
  }
});
