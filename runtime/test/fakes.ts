import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { digest } from "../src/cloud/tafdef.js";
import { AgentsError, type AgentOverview, OVERVIEW_PARTS, type AIBound, type AttachmentRef, type DeliveredFile, type Notify, type AgentDefinition, type AgentVersion, type TafDraftClaim, type Fired, type Look, type Looked, type Note, type Requester, type Run, type RunAt, type Schedule, type Session, type SessionEvent, type Switching, type Trial, type TrialSummary, type TrialWrite } from "../src/cloud/agents.js";
import { claimItem, claimOf } from "../src/cloud/claim-item.js";
import type { CoachStore } from "../src/cloud/coach.js";

import type { DoorStore } from "../src/cloud/doors/model.js";
import type { Accounts, AgentsAPI, Archived, Claim, Claims, Keys, Names, Removal, Removals, Slots, Taf, Tafs } from "../src/cloud/handler.js";

/** kiff/agents' rules for a run start's source and dedup_key, as the shared vector says them. */
export const RUN_START = JSON.parse(readFileSync(new URL("../../vectors/agents-run-source.json", import.meta.url), "utf8")) as {
  max_source: number; source_chars: string; max_dedup_key: number; sources: { valid: string[]; invalid: string[] };
};

/** Whether kiff/agents takes this as a run's source (its sourceName). */
export function runSourceOK(source: string): boolean {
  return source.length >= 1 && source.length <= RUN_START.max_source && [...source].every((c) => RUN_START.source_chars.includes(c));
}

/** The answers kiff/agents takes to a card whose answer is a word (contracts/card-answers.json, the same file on its side). */
const CARD_ANSWERS = JSON.parse(readFileSync(new URL("../../contracts/card-answers.json", import.meta.url), "utf8")) as Record<string, { alone: string[]; with_why: string[] }> & { why_max: number };

/** Whether kiff/agents takes this answer to a card of this type. A type that isn't answered with a word has its own check. */
export function takesAnswer(type: string | undefined, answer: unknown): boolean {
  if (type !== "approval" && type !== "sign_in" && type !== "drive") return true;
  if (typeof answer !== "string") return false;
  const { alone, with_why } = CARD_ANSWERS[type]!;
  const why = with_why.filter((w) => answer.startsWith(w)).map((w) => [...answer.slice(w.length).trim()].length)[0];
  return alone.includes(answer) || (why !== undefined && why > 0 && why <= CARD_ANSWERS.why_max);
}

/**
 * kiff/agents in memory, per tenant, as its server behaves where tafs cloud
 * relies on it: a run starts in the session named or a new one (a chat for
 * the owner's runs, a run session for a schedule's), a requester's new session
 * is theirs and their live chat is their latest one active in the last 30
 * minutes and not archived, each requester has 10 messages in 10 minutes,
 * schedules start runs of
 * their agent, removing an agent removes everything kept for it, and
 * anything outside the tenant is 404. `fail` makes the next call of a
 * method throw.
 */
export function fakeAgents(now: () => Date = () => new Date("2026-10-16T12:00:00Z")) {
  /** What KIFF says each person may do now, for Coach's key: `{cards_manage}` or `{}` (it didn't say). */
  const access = new Map<string, { cards_manage?: boolean }>();
  const calls: string[] = [];
  /** AI fair use (kiff/tafs#193): each period's spend by `tenant period`, and the bound each chat came with. */
  const spent = new Map<string, number>();
  const aiSent: Array<AIBound | undefined> = [];
  /** Where each run asked to be announced (kiff/tafs#206), by run. */
  const notified = new Map<string, Notify>();
  /** The run each key started, by schedule. */
  const fired = new Map<string, Run>();
  /** The runs requests with a key started, by tenant, agent and key. */
  const requests = new Map<string, Run>();
  /** The runs keyed starts (stream or background) started, by tenant, agent and key, with the input each started with. */
  const byKey = new Map<string, { run: Run; input: string; requester?: string }>();
  /** Each keyed steer, by tenant, agent and key: its run and text, as kiff/agents dedupes a steer sent again. */
  const steeredKeys = new Map<string, { run: string; text: string }>();
  /** A streamed run that kiff/agents makes, then whose stream breaks before its first event, when set. */
  const breakFirst: { err?: Error } = {};
  /** What each run that read a page was sent with it (kiff/agents' aside and aside_tools), by run: never on the run. */
  const asides = new Map<string, { aside: string; tools: string[] }>();
  /** What each start and steer sent as the person's words (kiff/agents' `said`), in order: none when it sent none. */
  const saids: Array<{ how: "start" | "stream" | "steer"; run: string; text: string; said?: string }> = [];
  /**
   * A card of the person's waiting in the chat, when set: kiff/agents answers it with the next message's words and goes
   * on in its run (wroteInstead), returning that run, which reads no aside; then it's cleared.
   */
  const cardWaits: { run?: Run } = {};
  /** A steer kiff/agents takes, then whose answer is lost on the way back, when set. */
  const steerLost: { err?: Error } = {};
  /** Whether a member's run needs their run grant, as kiff/agents has it in production and on the test server. */
  const grants = { required: false };
  /** Each run started with no tool (kiff/agents' no_tools), by run. */
  const toolless = new Set<string>();
  /** Skills stored (name@version → SKILL.md), and each session's loaded skills in order (kiff/agents#101, the Coach skills design). */
  const skills = new Map<string, string>();
  const sessionSkills = new Map<string, string[]>();
  const fairUse = (tenant: string, ai: AIBound | undefined) => {
    aiSent.push(ai);
    if (ai && ai.bound_micro_usd > 0 && (spent.get(`${tenant} ${ai.period}`) ?? 0) >= ai.bound_micro_usd) {
      throw new AgentsError(409, "ai_fair_use: this period's AI use is past its bound; the owner says go on in KIFF to continue");
    }
  };
  const agents = new Map<string, AgentDefinition>();
  const schedules = new Map<string, Schedule>();
  // A schedule as kiff/agents answers it: it leaves an empty kind, cron or zone out (schedule/schedule.go, omitempty), so one for one date has no cron at all.
  const answered = (s: Schedule): Schedule => {
    const { kind, cron, time_zone, ...rest } = s;
    return { ...rest, ...(kind ? { kind } : {}), ...(cron ? { cron } : {}), ...(time_zone ? { time_zone } : {}) };
  };
  const runs: Array<Run & { tenant: string }> = [];
  const sessions: Array<Session & { tenant: string }> = [];
  const events = new Map<string, SessionEvent[]>();
  const notes = new Map<string, Note[]>();
  /** Drafts Setup submitted (kiff/agents#94): draft id → its agent, and where its key was claimed. */
  const setupDrafts = new Map<string, { tenant: string; agent: string; keyRef?: string; name?: string; requester?: Requester; waits?: boolean; connects?: Pick<TafDraftClaim, "connect" | "connections"> }>();
  const fail = new Map<string, AgentsError | Error>();
  /** Schedules whose check finds nothing new: firing one by hand starts no run, as a quiet firing in kiff/agents. */
  const quiet = new Set<string>();
  /**
   * What a checked schedule's by-hand firing comes to instead of a run, by schedule, as kiff/agents answers it:
   * an outcome (`skipped_halted`…), or `failed_check` with the read's reason (a 409).
   */
  const outcomes = new Map<string, { outcome: string; reason?: string }>();
  /** A kiff/agents from before a result's `check` and `waits_for_start`: it refuses the field, as its strict decoder does. */
  // refusesCards: kiff/agents before agents#465, which refused to cancel a run paused on a card (409 paused_run).
  const old = { rejectCheck: false, rejectLook: false, refusesCards: true };
  /** The paused list ended before its last page. */
  const cut = { paused: false };
  /** Accounts whose tafs wait for credits: every run they start is refused with this code, as kiff/agents does on KIFF's word. */
  const credits = new Map<string, string>();
  /** What a streamed run's agent does, in order: kiff/agents' stream events, or an Error that breaks it. */
  const streamed: Array<{ event: string; data: unknown } | Error> = [];
  /** What a resumed run's stream sends before its end: its recorded events (kiff/tafs#285). */
  const resumed: Array<{ event: string; data: unknown }> = [];
  let n = 0;

  const k = (t: string, id: string) => `${t}|${id}`;
  const gone = () => new AgentsError(404, "not found");
  const failing = (method: string) => {
    const err = fail.get(method);
    if (err) { fail.delete(method); throw err; }
  };
  /** A run start's source and dedup_key as kiff/agents takes them (vectors/agents-run-source.json): anything else is 400. */
  const startRules = (at: RunAt) => {
    // kiff/agents where a member's run needs their run grant (RequireGrant), read before anything else: a requester
    // tafs cloud only names is refused. A door's, and tafs cloud's own turn that names nobody, need none.
    if (grants.required && at.requester?.kind === "member" && !at.grant) {
      throw new AgentsError(403, "forbidden: a member's run needs the account's run grant", undefined, "no_access");
    }
    // A turn with no tool is the service's own, in a chat that exists (kiff/agents' no_tools).
    if (at.noTools && (!at.session || at.requester || at.grant || at.aside || at.only || at.live || at.attachments?.length)) {
      throw new AgentsError(400, "no_tools is a service turn in an existing session: a session_id and an input, as=service, and no aside, attachments, only or chat");
    }
    if (at.dedupKey !== undefined && (at.dedupKey === "" || Buffer.byteLength(at.dedupKey) > RUN_START.max_dedup_key)) {
      throw new AgentsError(400, `dedup_key is 1 to ${RUN_START.max_dedup_key} bytes`);
    }
    // tafs cloud's client sends a source only with a dedup_key (agents.ts runAt), so a source alone never reaches kiff/agents.
    if (at.dedupKey && at.source !== undefined && !runSourceOK(at.source)) {
      throw new AgentsError(400, `the source is 1 to ${RUN_START.max_source} of a-z, 0-9, '.', '_' and '-'`);
    }
  };
  /** As kiff/agents decides it: a session is its owner's; one with no owner is the taf's only when it's a job's or a trial's, never otherwise. */
  const ownedBy = (s: Session, owner: string) => s.owner === owner || (!s.owner && (s.kind === "run" || s.kind === "trial"));
  /** Going on in a session, as kiff/agents decides it (ContinuedBy): its owner exactly; one with no owner, only a caller naming no one. */
  const continuedBy = (s: Session, owner: string) => (s.owner ?? "") === owner;
  const openSession = (tenant: string, agent: string, kind: Session["kind"], owner?: string) => {
    const at = now().toISOString();
    const s: Session & { tenant: string } = { tenant, id: `sess${++n}`, agent, kind, started: at, updated: at, ...(owner ? { owner } : {}) };
    sessions.unshift(s);
    return s;
  };
  /** Where a requester's run goes, as kiff/agents decides it: the session, its owner's, and whether it opened it. */
  const place = (tenant: string, agent: string, at: RunAt): { session: string; opened: boolean; follows?: string } => {
    const owner = at.requester ? `${at.requester.kind}:${at.requester.id}` : "";
    // A door's senders have their door's own daily caps in tafs cloud; a person and an
    // agent asking on its own have the flood guard.
    if (at.requester && at.requester.kind !== "door") {
      const since = now().getTime() - 10 * 60_000;
      const sent = runs.filter((r) => r.tenant === tenant && r.agent === agent && r.requester && `${r.requester.kind}:${r.requester.id}` === owner && Date.parse(r.created) > since);
      if (sent.length >= 10) throw new AgentsError(429, "that's 10 messages in 10 minutes; wait a little before writing again");
    }
    if (at.session) {
      const found = sessions.find((x) => x.tenant === tenant && x.id === at.session);
      // The service's turn offered no tool (no_tools) alone may say a line in a person's chat, as kiff/agents allows it. A line
      // that answers a question waiting in a session nobody owns (a timetable's or an app event's) goes there, as kiff/agents'
      // answerNobodys takes it.
      if (!found || found.agent !== agent || !(continuedBy(found, owner) || (at.noTools && !owner) || (!!at.answersCard && !found.owner))) throw gone();
      return { session: found.id, opened: false };
    }
    if (at.live && owner) {
      const latest = sessions.filter((x) => x.tenant === tenant && x.agent === agent && x.owner === owner && x.kind === "chat" && !x.only)
        .sort((a, b) => b.updated.localeCompare(a.updated))[0];
      if (latest && !latest.archived && now().getTime() - Date.parse(latest.updated) < 30 * 60_000) return { session: latest.id, opened: false };
      // Quiet, not put away: the new chat follows on from it (kiff/agents#727).
      if (latest && !latest.archived) {
        const opened = openSession(tenant, agent, "chat");
        opened.owner = owner;
        return { session: opened.id, opened: true, follows: latest.id };
      }
    }
    const opened = openSession(tenant, agent, "chat");
    if (owner) opened.owner = owner;
    // A session held to what it was opened with (kiff/agents' `only`): a live message never goes on in it.
    if (at.only) opened.only = { ...at.only };
    return { session: opened.id, opened: true };
  };
  /** Files people attached (kiff/tafs#209), by id, with their owner and whether a message sent them. */
  const files = new Map<string, { tenant: string; agent: string; owner: string; sent: boolean; ref: AttachmentRef }>();
  /** Files tafs' runs delivered, oldest first: what a test's run handed its account (deliver). */
  const delivered: Array<{ tenant: string; file: DeliveredFile; content: string }> = [];
  /** A taf's run delivers a file, as kiff/agents keeps it after deliver_file. */
  const deliver = (tenant: string, file: Omit<DeliveredFile, "id" | "created" | "expires" | "size"> & { id?: string }, content: string): DeliveredFile => {
    const created = now();
    const f: DeliveredFile = { id: file.id ?? `fil_${String(delivered.length + 1).padStart(32, "0")}`, ...file, size: content.length,
      created: created.toISOString(), expires: new Date(created.getTime() + 30 * 86400_000).toISOString() };
    delivered.push({ tenant, file: f, content });
    return f;
  };
  /** The files a message names, as kiff/agents takes them: the requester's own, unsent, for this agent. */
  const take = (tenant: string, agent: string, at: RunAt): AttachmentRef[] => {
    const ids = at.attachments ?? [];
    if (ids.length && at.requester?.kind !== "member") throw new AgentsError(400, "only a person's own chat message carries attachments");
    return ids.map((id) => {
      const f = files.get(id);
      if (!f || f.tenant !== tenant || f.agent !== agent || f.owner !== `member:${at.requester?.id}`) throw gone();
      if (f.sent) throw new AgentsError(409, "a file was already sent with another message: attach it again");
      f.sent = true;
      return f.ref;
    });
  };
  /** The schedules whose first check has taken its cursor. */
  const noted = new Set<string>();
  const newRun = (tenant: string, agent: string, session: string, trigger: string, input: string, source?: string, attached: AttachmentRef[] = []): Run & { tenant: string } => {
    const at = now().toISOString();
    const r = { tenant, id: `run${++n}`, agent, session, trigger, ...(source ? { source } : {}), status: "PENDING" as const, cost_micro_usd: 0, turns: 0, created: at, updated: at };
    runs.unshift(r);
    const list = events.get(session) ?? [];
    list.push({ session, run: r.id, seq: list.length + 1, time: at, kind: "owner_message", body: { text: input, ...(attached.length ? { attachments: attached } : {}) } });
    events.set(session, list);
    const s = sessions.find((x) => x.id === session);
    if (s) s.updated = at;
    return r;
  };

  /** The keys whose start asked to join a run at work (kiff/agents' `joins`), in order. */
  const joins: string[] = [];
  /** Whose run it is, as kiff/agents compares it. */
  const whose = (r?: Requester) => (r ? `${r.kind}:${r.id}` : "");
  /**
   * A message that joins the run at work in its chat (kiff/agents' server/inchat.go): the same person's, with no file and
   * no page read beside it. It's the run's to read, and no run starts. Undefined when there's none to join.
   */
  const joining = (tenant: string, agent: string, session: string, input: string, at: RunAt): Run | undefined => {
    if (!at.joins || !at.dedupKey) return undefined;
    joins.push(at.dedupKey);
    if (at.requester?.kind !== "member" || at.attachments?.length || at.aside) return undefined;
    const r = runs.find((x) => x.tenant === tenant && x.agent === agent && x.session === session && ["PENDING", "RUNNING", "PAUSED"].includes(x.status) && whose(x.requester) === whose(at.requester));
    if (!r) return undefined;
    r.steering = [...(r.steering ?? []), { text: input, at: now().toISOString(), key: at.dedupKey, ...(at.said ? { said: at.said } : {}) }];
    saids.push({ how: "steer", run: r.id, text: input, ...(at.said ? { said: at.said } : {}) });
    steeredKeys.set(`${tenant}#${agent}#${at.dedupKey}`, { run: r.id, text: input });
    return { ...r, joined: true };
  };
  /** A joined message sent again with its key: into the same run, unless that one ended without reading it. */
  const joinedBefore = (tenant: string, agent: string, input: string, at: RunAt): Run | undefined => {
    const before = at.joins && at.dedupKey ? steeredKeys.get(`${tenant}#${agent}#${at.dedupKey}`) : undefined;
    const r = before ? runs.find((x) => x.id === before.run) : undefined;
    if (!before || !r) return undefined;
    if (["COMPLETED", "ERROR", "CANCELLED"].includes(r.status) && !r.steering?.some((m) => m.key === at.dedupKey && m.taken)) return undefined;
    if (before.text !== input) throw new AgentsError(409, "this dedup_key already joined a run with another message", undefined, "dedup_key_conflict");
    return { ...r, joined: true };
  };

  /** Each schedule's firings, newest first, as kiff/agents keeps them. */
  const firings = new Map<string, Fired[]>();
  /** Each agent's versions (kiff/tafs#107), and each trial's writes, by run. */
  const versions = new Map<string, AgentVersion[]>();
  const trialWrites = new Map<string, TrialWrite[]>();
  /** A switch under way, by agent, as kiff/agents keeps it (kiff/agents#137). */
  const switching = new Map<string, Switching>();
  /** Each version's definition, by agent and number. */
  const versionDefs = new Map<string, AgentDefinition>();
  /** Each agent's open trial (kiff/tafs#173), as kiff/agents keeps it. */
  const trials = new Map<string, Trial>();
  /** Halts by agent, "" for the account itself. */
  const halts = new Map<string, { on: boolean; at: string; last?: string }>();
  /** Reads an agent surely hasn't, as kiff/agents' check-tool answers them (no_tool), by agent; "*" for one it can't read. */
  const missingTools = new Map<string, Set<string>>();
  /** The first looks made, and how the next ones go: an answered look when there is none, and an error is thrown. */
  const looks: { made: Look[]; answers: Array<Looked | Error> } = { made: [], answers: [] };
  const halted = (tenant: string, agent?: string) => {
    const own = agent ? halts.get(k(tenant, agent)) : undefined;
    const all = halts.get(k(tenant, ""));
    const at = [own?.at, all?.at].filter(Boolean).sort().at(-1);
    return { ...(agent ? { agent } : {}), halted: Boolean(own?.on || all?.on), own: Boolean(own?.on), tenant: Boolean(all?.on), ...(at ? { halted_at: at } : {}),
      ...(own ? { own_last_halted_at: own.last ?? own.at } : {}), ...(all ? { tenant_last_halted_at: all.last ?? all.at } : {}) };
  };
  const api: AgentsAPI = {
    async versions(tenant, id) {
      calls.push(`versions ${id}`);
      if (!agents.has(k(tenant, id))) throw gone();
      const sw = switching.get(k(tenant, id));
      return { versions: (versions.get(k(tenant, id)) ?? []).map((v) => ({ ...v })), ...(sw ? { switching: { ...sw } } : {}) };
    },
    async checkTool(tenant, id, tool) {
      calls.push(`checkTool ${id} ${tool}`);
      const missing = missingTools.get(k(tenant, id));
      if (missing?.has("*")) return { tool, checked: false };
      // A kiff/agents from before check-tool: the route isn't there.
      if (missing?.has("404")) throw new AgentsError(404, "not found");
      if (missing?.has(tool)) throw new AgentsError(409, `the check reads ${tool}, which none of the agent's connections has now: name a read it has`, undefined, "no_tool");
      return { tool, has: true };
    },
    async look(tenant, id, look) {
      calls.push(`look ${id} ${look.tool}`);
      looks.made.push(look);
      const answer = looks.answers.shift() ?? { tool: look.tool, looked: true };
      if (answer instanceof Error) throw answer;
      return answer;
    },
    async switchVersion(tenant, id, n, cards) {
      calls.push(`switchVersion ${id} ${n}`);
      const list = versions.get(k(tenant, id)) ?? [];
      if (!list.some((v) => v.n === n)) throw gone();
      const sw = switching.get(k(tenant, id));
      if (sw && sw.n !== n) throw new AgentsError(409, "this agent is switching versions");
      for (const v of list) v.live = v.n === n;
      if (cards?.length) list.find((v) => v.n === n)!.cards = cards.map((c) => ({ ...c }));
      const def = versionDefs.get(`${k(tenant, id)}|${n}`);
      if (def) agents.set(k(tenant, id), { ...def });
      switching.delete(k(tenant, id));
    },
    async createVersion(tenant, id, v) {
      calls.push(`createVersion ${id}`);
      failing("createVersion");
      const live = agents.get(k(tenant, id));
      if (!live) throw gone();
      const list = versions.get(k(tenant, id)) ?? [];
      if (list.length === 0) { // stored before versions: what's live is version 1
        list.push({ n: 1, note: "As it was set up", by: "", created: now().toISOString(), digest: digest(live), live: true });
        versionDefs.set(`${k(tenant, id)}|1`, { ...live, version: 1 });
        agents.set(k(tenant, id), { ...live, version: 1 });
      }
      const n = list.length + 1;
      list.push({ n, note: v.note, by: v.by, created: now().toISOString(), digest: digest(v.definition), live: false, ...(v.draft ? { draft: v.draft } : {}) });
      versions.set(k(tenant, id), list);
      versionDefs.set(`${k(tenant, id)}|${n}`, { ...v.definition, tenant, id, version: n });
      return n;
    },
    async getVersion(tenant, id, n) {
      const version = (versions.get(k(tenant, id)) ?? []).find((v) => v.n === n);
      // As the engine: a version that's listed has a definition. One a test only put in the list has the taf's own.
      const definition = versionDefs.get(`${k(tenant, id)}|${n}`) ?? agents.get(k(tenant, id));
      if (!version || !definition) throw gone();
      return { version: { ...version }, definition: { ...definition } };
    },
    async beginSwitch(tenant, id, n, draft) {
      calls.push(`beginSwitch ${id} ${n}`);
      if (!(versions.get(k(tenant, id)) ?? []).some((v) => v.n === n)) throw gone();
      const was = switching.get(k(tenant, id));
      if (was) {
        if (was.n !== n) throw new AgentsError(409, "this agent is switching versions");
        return { ...was };
      }
      const blocking = runs.filter((r) => r.tenant === tenant && r.agent === id && r.trigger !== "trial" && !["COMPLETED", "ERROR", "CANCELLED"].includes(r.status));
      if (blocking.length) {
        throw new AgentsError(409, "a run of this agent is going or waiting on its owner: answer it, stop it or let it finish, then switch",
          blocking.map((r) => ({ id: r.id, session: r.session, status: r.status, trigger: r.trigger })));
      }
      // With no draft to wait for it's plain, and carries the one the version was made with.
      const made = draft ?? (versions.get(k(tenant, id)) ?? []).find((v) => v.n === n)?.draft;
      const sw: Switching = { n, ...(made ? { draft: made } : {}), ...(draft ? {} : { plain: true }), at: now().toISOString() };
      switching.set(k(tenant, id), sw);
      return { ...sw };
    },
    async replaceSwitchDraft(tenant, id, n, draft) {
      calls.push(`replaceSwitchDraft ${id} ${n}`);
      const was = switching.get(k(tenant, id));
      if (!was || was.n !== n) throw new AgentsError(409, "this agent isn't switching to that version: begin the switch first");
      const { plain: _was, ...rest } = was;
      const sw: Switching = { ...rest, draft };
      switching.set(k(tenant, id), sw);
      return { ...sw };
    },
    async cancelSwitch(tenant, id) {
      calls.push(`cancelSwitch ${id}`);
      return switching.delete(k(tenant, id));
    },
    async startTrial(tenant, id, n, input, notify, requester) {
      calls.push(`startTrial ${id} ${n}`);
      if (!(versions.get(k(tenant, id)) ?? []).some((v) => v.n === n)) throw gone();
      const s = openSession(tenant, id, "trial" as Session["kind"]).id;
      const run = newRun(tenant, id, s, "trial", input);
      // As kiff/agents keeps it: the trial is its requester's own.
      if (requester) Object.assign(run, { requester });
      trialWrites.set(run.id, []);
      if (notify) notified.set(run.id, notify);
      return run;
    },
    async openTrial(tenant, id, version, draft, requester) {
      calls.push(`openTrial ${id} ${version} ${draft}`);
      if (!(versions.get(k(tenant, id)) ?? []).some((v) => v.n === version)) throw gone();
      const open = trials.get(k(tenant, id));
      if (open && (open.n !== version || open.draft !== draft)) throw new AgentsError(409, `this agent is already trying version ${open.n}: end that trial first`);
      if (open) return { ...open };
      const at = now().toISOString();
      // kiff/agents chooses the trial's chat when it opens (kiff/agents#215).
      // A trial a person opens is theirs (kiff/agents' OpenOwned).
      const owner = requester ? `${requester.kind}:${requester.id}` : undefined;
      const t: Trial = { id: `tr${++n}`, n: version, draft, session: openSession(tenant, id, "trial", owner).id, started: at, used: at };
      trials.set(k(tenant, id), t);
      return { ...t };
    },
    async openedTrial(tenant, id) {
      const t = trials.get(k(tenant, id));
      return t && { ...t };
    },
    async trialMessage(tenant, id, input, requester) {
      calls.push(`trialMessage ${id}`);
      const t = trials.get(k(tenant, id));
      if (!t) throw new AgentsError(404, "this agent has no open trial");
      // Only its owner goes on in a trial's chat (kiff/agents' ContinuedBy).
      const s = sessions.find((x) => x.id === t.session);
      if (s?.owner && s.owner !== (requester ? `${requester.kind}:${requester.id}` : "")) throw gone();
      const run = newRun(tenant, id, t.session!, "trial", input);
      t.used = now().toISOString();
      return { run: { ...run }, trial: { ...t } };
    },
    async endTrial(tenant, id, why, counts) {
      failing("endTrial");
      calls.push(`endTrial ${id} ${why} ${counts.calls}/${counts.held}/${counts.refused}`);
      const t = trials.get(k(tenant, id));
      if (!t) throw new AgentsError(404, "this agent has no open trial");
      const ended: TrialSummary = { started: t.started, ended: now().toISOString(), why, ...counts };
      const v = (versions.get(k(tenant, id)) ?? []).find((x) => x.n === t.n);
      if (v) v.trials = [...(v.trials ?? []), ended];
      if (t.session) {
        const i = sessions.findIndex((x) => x.id === t.session);
        if (i >= 0) sessions.splice(i, 1);
        events.delete(t.session);
      }
      trials.delete(k(tenant, id));
      return ended;
    },
    async runs(tenant, agent, active = false, limit = 20) {
      failing("runs");
      if (!agents.has(k(tenant, agent))) throw gone();
      const ended = (st: string) => st === "COMPLETED" || st === "ERROR" || st === "CANCELLED";
      return runs.filter((r) => r.tenant === tenant && r.agent === agent && !(active && ended(r.status))).slice(0, limit).map((r) => ({ ...r }));
    },
    async pausedRuns(tenant, tool) {
      calls.push(`pausedRuns ${tenant}${tool ? ` ${tool}` : ""}`);
      failing("pausedRuns");
      return { whole: !cut.paused, runs: runs.filter((r) => r.tenant === tenant && r.status === "PAUSED" && (!tool || (r.requirements ?? []).some((q) => q.tool === tool))).map((r) => ({ ...r })) };
    },
    async trial(tenant, id, run) {
      const r = runs.find((x) => x.tenant === tenant && x.agent === id && x.id === run && x.trigger === "trial");
      if (!r) throw gone();
      return { run: { ...r }, writes: trialWrites.get(run) ?? [] };
    },
    async putSkill(tenant, name, version, skillMD) {
      calls.push(`putSkill ${name}@${version}`);
      failing("putSkill");
      const key = `${tenant}#${name}@${version}`;
      const had = skills.get(key);
      if (had !== undefined && had !== skillMD) throw new AgentsError(409, `${name}@${version} is stored with other content: a version never changes, so store a new one`);
      skills.set(key, skillMD);
      return { name, version };
    },
    async addSessionSkills(tenant, agent, session, add) {
      calls.push(`addSessionSkills ${agent} ${session} ${add.join(",")}`);
      failing("addSessionSkills");
      const def = agents.get(k(tenant, agent));
      if (!def) throw gone();
      const named = new Set((def.skills ?? []).map((s) => `${s.name}@${s.version}`));
      for (const ref of add) if (!named.has(ref)) throw new AgentsError(400, `the definition names no skill ${ref}`);
      const key = `${tenant}#${session}`;
      const have = sessionSkills.get(key) ?? [];
      for (const ref of add) if (!have.includes(ref)) have.push(ref);
      sessionSkills.set(key, have);
      return [...have];
    },
    async putAgent(tenant, id, def) {
      calls.push(`putAgent ${id}`);
      failing("putAgent");
      // As kiff/agents checks it (skill.CheckRefs): a definition names at most 32 skills (16 until the two domain skills).
      if ((def.skills?.length ?? 0) > 32) throw new AgentsError(400, "registry: skill: at most 32 skills an agent");
      // As the engine: with versions kept, a write is the next one, live at once; without, it leaves none. A list that a
      // test wrote by hand has no version 1 with a definition of its own, and stays as it was written.
      const list = versionDefs.has(`${k(tenant, id)}|1`) ? versions.get(k(tenant, id)) ?? [] : [], n = list.length + 1;
      agents.set(k(tenant, id), { ...def, tenant, id, ...(list.length ? { version: n } : {}) });
      if (list.length) {
        for (const v of list) v.live = false;
        list.push({ n, note: "Its rules were updated", by: "", created: now().toISOString(), digest: digest(def), live: true });
        versionDefs.set(`${k(tenant, id)}|${n}`, { ...def, tenant, id, version: n });
      }
      return { ...def, tenant, id };
    },
    async getAgent(tenant, id) {
      failing("getAgent");
      const d = agents.get(k(tenant, id));
      return d ? { ...d } : undefined;
    },
    async aiSpent(tenant, period) {
      calls.push(`aiSpent ${period}`);
      failing("aiSpent");
      return spent.get(`${tenant} ${period}`) ?? 0;
    },
    async eraseTenant(tenant) {
      calls.push("eraseTenant");
      failing("eraseTenant");
      for (const id of [...agents.keys()].filter((key) => key.startsWith(`${tenant}|`))) {
        agents.delete(id);
        schedules.delete(id);
        notes.delete(id);
      }
      for (const list of [runs, sessions] as Array<Array<{ tenant: string }>>) {
        for (let i = list.length - 1; i >= 0; i--) if (list[i]!.tenant === tenant) list.splice(i, 1);
      }
    },
    async deleteAgent(tenant, id) {
      calls.push(`deleteAgent ${id}`);
      failing("deleteAgent");
      agents.delete(k(tenant, id));
      schedules.delete(k(tenant, id));
      for (const list of [runs, sessions] as Array<Array<{ tenant: string; agent: string }>>) {
        for (let i = list.length - 1; i >= 0; i--) if (list[i]!.tenant === tenant && list[i]!.agent === id) list.splice(i, 1);
      }
      notes.delete(k(tenant, id));
    },
    /** A file the person will attach: kiff/agents' limits, kept short here. */
    async createAttachment(tenant, agent, owner, file) {
      calls.push(`createAttachment ${agent} ${owner}`);
      failing("createAttachment");
      if (!agents.has(k(tenant, agent))) throw gone();
      if (file.size > 10 * 1024 * 1024) throw new AgentsError(400, `${file.name} is over the most a file may weigh`);
      const id = `att_${String(++n).padStart(32, "0")}`;
      const kind = file.media_type.startsWith("image/") ? "image" as const : file.media_type === "application/pdf" ? "pdf" as const : "text" as const;
      const ref = { id, kind, media_type: file.media_type, name: file.name, size: file.size };
      files.set(id, { tenant, agent, owner, sent: false, ref });
      return { attachment: { ...ref, created: now().toISOString(), sent: false }, upload: { url: `https://s3.test/${id}`, method: "PUT", headers: { "Content-Type": file.media_type }, expires: now().toISOString() } };
    },
    async readAttachment(tenant, agent, owner, id) {
      calls.push(`readAttachment ${agent} ${owner} ${id}`);
      const f = files.get(id);
      if (!f || f.tenant !== tenant || f.agent !== agent || f.owner !== owner) throw gone();
      return { ...f.ref, created: now().toISOString(), sent: f.sent, url: `https://s3.test/${id}?signed`, url_expires: now().toISOString() };
    },
    /** Files a taf's run delivered (kiff/agents' deliver_file): by tenant, newest first, as kiff/agents answers them. */
    async listFiles(tenant, q) {
      calls.push(`listFiles ${JSON.stringify(q)}`);
      failing("listFiles");
      let list = delivered.filter((f) => f.tenant === tenant && (!q.taf || f.file.taf === q.taf) && (!q.run || f.file.run === q.run) && (!q.chat || f.file.chat === q.chat))
        .map((f) => f.file).reverse();
      if (q.after) {
        const i = list.findIndex((f) => f.id === q.after);
        if (i < 0) throw new AgentsError(400, "after names no file in this list");
        list = list.slice(i + 1);
      }
      return { files: list.slice(0, 100), ...(list.length > 100 ? { next: list[99]!.id } : {}) };
    },
    async readDeliveredFile(tenant, id, member) {
      calls.push(`readDeliveredFile ${id} ${member}`);
      const f = delivered.find((x) => x.tenant === tenant && x.file.id === id);
      if (!f) throw gone();
      return { ...f.file, preview: f.content.slice(0, 4096), preview_truncated: f.content.length > 4096 };
    },
    async downloadDeliveredFile(tenant, id, member) {
      calls.push(`downloadDeliveredFile ${id} ${member}`);
      const f = delivered.find((x) => x.tenant === tenant && x.file.id === id);
      if (!f) throw gone();
      return { ...f.file, url: `https://s3.test/delivered/${id}?signed`, url_expires: now().toISOString() };
    },
    async deleteDeliveredFile(tenant, id, member) {
      calls.push(`deleteDeliveredFile ${id} ${member}`);
      const i = delivered.findIndex((x) => x.tenant === tenant && x.file.id === id);
      if (i < 0) throw gone();
      delivered.splice(i, 1);
    },
    /**
     * A call's turns in the person's chat, as kiff/agents' turns route would write them: `spoken_turn` events with no run,
     * in the chat named or the person's live one, only a person's own; nothing else happens (no run, no card).
     */
    async appendTurns(tenant, agent, turns, at) {
      calls.push(`appendTurns ${agent} ${at.session ?? "live"} ${turns.length}`);
      failing("appendTurns");
      if (!agents.has(k(tenant, agent))) throw gone();
      if (at.grant) at = { ...at, requester: { kind: "member", id: at.grant.replace(/^krg_/, "") } };
      if (!at.requester) throw new AgentsError(400, "a call's turns go only to a person's chat");
      const { session } = place(tenant, agent, at.session ? { session: at.session, requester: at.requester } : { requester: at.requester, live: true });
      const list = events.get(session) ?? [];
      for (const t of turns) list.push({ session, run: "", seq: list.length + 1, time: t.at, kind: "spoken_turn", body: { by: t.by, text: t.text } });
      events.set(session, list);
      const s = sessions.find((x) => x.id === session);
      if (s) s.updated = now().toISOString();
      return { session };
    },
    async startRun(tenant, agent, input, at = {}, ai, notify) {
      calls.push(`startRun ${agent} ${at.session ?? (at.live ? "live" : "new")}${at.skills?.length ? ` skills=${at.skills.join(",")}` : ""}${at.only ? ` only=${JSON.stringify(at.only)}` : ""}`);
      failing("startRun");
      startRules(at);
      const waiting = credits.get(tenant);
      if (waiting) throw new AgentsError(409, `${waiting}: the account's tafs wait for credits`, undefined, waiting);
      // Halted, the agent or its whole account: nothing of it runs until it's resumed, as kiff/agents refuses it.
      if (halted(tenant, agent).halted) throw new AgentsError(409, "halted: this agent, or its whole account, is halted; nothing of it runs until it is resumed", undefined, "halted");
      if (!agents.has(k(tenant, agent))) throw gone();
      // A new session's skills are the definition's, by name and version, as kiff/agents checks them (skill_not_named).
      if (at.skills?.length && !at.session) {
        const named = new Set((agents.get(k(tenant, agent))!.skills ?? []).map((s) => `${s.name}@${s.version}`));
        for (const ref of at.skills) if (!named.has(ref)) throw new AgentsError(400, `registry: the definition doesn't name that skill: ${ref}`);
      }
      fairUse(tenant, ai);
      // A run grant names its person, as kiff/agents resolves it with KIFF: here "krg_<subject>".
      if (at.grant) at = { ...at, requester: { kind: "member", id: at.grant.replace(/^krg_/, "") } };
      // A request with a key, sent before: the run it started, as kiff/agents answers it.
      const keyed = at.dedupKey ? requests.get(`${tenant}#${agent}#${at.dedupKey}`) ?? byKey.get(`${tenant}#${agent}#${at.dedupKey}`)?.run : undefined;
      if (keyed) return keyed;
      const again = joinedBefore(tenant, agent, input, at);
      if (again) return again;
      // Only a message with a chat answers the card that waits there (kiff/agents' wroteInstead); one that opens a chat never does.
      if (cardWaits.run && !at.noTools && (at.live || at.session)) { const waiting = cardWaits.run; cardWaits.run = undefined; return waiting; }
      const attached = take(tenant, agent, at);
      const { session, opened, follows } = place(tenant, agent, at);
      const into = joining(tenant, agent, session, input, at);
      if (into) return into;
      const run = newRun(tenant, agent, session, "owner", input, undefined, attached);
      if (follows) run.follows = follows;
      if (at.noTools) toolless.add(run.id);
      if (at.requester) run.requester = { ...at.requester };
      // As the client sends it (agents.ts runAt): a source only with a dedup key.
      if (at.source && at.dedupKey) run.source = at.source;
      if (at.outcomes?.length) (run as { outcomes?: string[] }).outcomes = [...at.outcomes];
      if (at.aside) asides.set(run.id, { aside: at.aside, tools: [...(at.asideTools ?? [])] });
      saids.push({ how: "start", run: run.id, text: input, ...(at.said ? { said: at.said } : {}) });
      if (at.dedupKey) requests.set(`${tenant}#${agent}#${at.dedupKey}`, run);
      if (at.dedupKey) byKey.set(`${tenant}#${agent}#${at.dedupKey}`, { run, input, requester: at.requester ? `${at.requester.kind}:${at.requester.id}` : undefined });
      if (notify) notified.set(run.id, notify);
      // The run as stored, so a test that changes it changes kiff/agents' copy.
      return Object.assign(run, { new_session: opened });
    },
    /**
     * A foreground run's stream: the run, then `streamed` (what the test says the
     * agent does), then its end. `failing("streamRun")` refuses before it begins.
     */
    async *streamRun(tenant, agent, input, at = {}, ai, notify) {
      calls.push(`streamRun ${agent} ${at.session ?? (at.live ? "live" : "new")}${at.skills?.length ? ` skills=${at.skills.join(",")}` : ""}`);
      failing("streamRun");
      startRules(at);
      if (!agents.has(k(tenant, agent))) throw gone();
      // Streamed and sent before with the same key: the first run's stream, never a second run; another input is 409.
      const first = at.dedupKey ? byKey.get(`${tenant}#${agent}#${at.dedupKey}`) : undefined;
      if (first) {
        if (first.input !== input) throw new AgentsError(409, "this dedup_key already started a run with another message or requester", undefined, "dedup_key_conflict");
        yield { event: "run", data: { ...first.run } };
        yield { event: "end", data: { ...first.run } };
        return;
      }
      const again = joinedBefore(tenant, agent, input, at);
      if (again) { yield { event: "run", data: { ...again } }; return; }
      fairUse(tenant, ai);
      if (cardWaits.run) {
        const waiting = cardWaits.run;
        cardWaits.run = undefined;
        yield { event: "run", data: { ...waiting } };
        yield { event: "end", data: { ...waiting } };
        return;
      }
      const attached = take(tenant, agent, at);
      const { session, opened, follows } = place(tenant, agent, at);
      const into = joining(tenant, agent, session, input, at);
      if (into) {
        if (breakFirst.err) { const err = breakFirst.err; breakFirst.err = undefined; throw err; }
        yield { event: "run", data: { ...into } };
        // From here on, as kiff/agents follows it: what the run does next, then its end.
        for (const e of streamed) { if (e instanceof Error) throw e; yield e; }
        yield { event: "end", data: { ...into, status: "COMPLETED", stop: "answered" } };
        return;
      }
      const r = newRun(tenant, agent, session, "owner", input, undefined, attached);
      if (follows) r.follows = follows;
      if (at.requester) r.requester = { ...at.requester };
      if (at.source && at.dedupKey) r.source = at.source;
      if (at.aside) asides.set(r.id, { aside: at.aside, tools: [...(at.asideTools ?? [])] });
      saids.push({ how: "stream", run: r.id, text: input, ...(at.said ? { said: at.said } : {}) });
      if (at.dedupKey) byKey.set(`${tenant}#${agent}#${at.dedupKey}`, { run: r, input, requester: at.requester ? `${at.requester.kind}:${at.requester.id}` : undefined });
      if (notify) notified.set(r.id, notify);
      if (breakFirst.err) { const err = breakFirst.err; breakFirst.err = undefined; throw err; }
      yield { event: "run", data: { ...r, new_session: opened } };
      for (const e of streamed) {
        if (e instanceof Error) throw e;
        yield e;
      }
      (r as { status: string }).status = "COMPLETED";
      yield { event: "end", data: { ...r, stop: "answered" } };
    },
    /** A run's stream picked back up: only the requester's own run; `resumed`, then its end. */
    async *resumeRun(tenant, agent, run, after, requester) {
      calls.push(`resumeRun ${agent} ${run} ${after}`);
      failing("resumeRun");
      const r = runs.find((x) => x.tenant === tenant && x.agent === agent && x.id === run);
      if (!r || `${r.requester?.kind}:${r.requester?.id}` !== requester) throw gone();
      for (const e of resumed) yield e;
      yield { event: "end", data: { ...r } };
    },
    async sessions(tenant, agent, limit = 20, owner, ownOnly = false) {
      failing("sessions");
      return sessions.filter((s) => s.tenant === tenant && s.agent === agent && (!owner || ownedBy(s, owner)) && (!ownOnly || s.owner === owner))
        .sort((a, b) => b.updated.localeCompare(a.updated)).slice(0, limit);
    },
    async session(tenant, id, owner) {
      const s = sessions.find((x) => x.tenant === tenant && x.id === id);
      if (!s || (owner && !ownedBy(s, owner))) throw gone();
      return { session: s, events: events.get(id) ?? [] };
    },
    async archive(tenant, id, archived, owner) {
      calls.push(`${archived ? "archive" : "unarchive"} ${id}`);
      failing("archive");
      const s = sessions.find((x) => x.tenant === tenant && x.id === id);
      if (!s || (owner && s.owner !== owner)) throw gone();
      s.archived = archived;
      return { ...s };
    },
    /** As kiff/agents: only a thread its owner continued, its events with it; runs stay. */
    async deleteSession(tenant, id, owner) {
      calls.push(`deleteSession ${id} ${owner}`);
      failing("deleteSession");
      const i = sessions.findIndex((x) => x.tenant === tenant && x.id === id);
      if (i < 0 || !continuedBy(sessions[i]!, owner)) throw gone();
      sessions.splice(i, 1);
      events.delete(id);
    },
    async memories(tenant, agent, owner) {
      if (!agents.has(k(tenant, agent))) throw gone();
      return (notes.get(k(tenant, agent)) ?? []).filter((x) => !owner || !x.scope || x.scope === owner);
    },
    async forget(tenant, agent, name, scope) {
      calls.push(`forget ${agent} ${scope ? `${scope} ` : ""}${name}`);
      if (!agents.has(k(tenant, agent))) throw gone();
      notes.set(k(tenant, agent), (notes.get(k(tenant, agent)) ?? []).filter((x) => !(x.name === name && (x.scope ?? "") === (scope ?? ""))));
    },
    async createSchedule(tenant, sc) {
      calls.push(`createSchedule ${sc.id} ${sc.cron} ${sc.time_zone ?? ""}`);
      failing("createSchedule");
      if (schedules.has(k(tenant, sc.id))) throw new AgentsError(409, "the schedule exists");
      const s = { ...sc, tenant, ...(sc.enabled ? { next: "2026-10-16T12:30:00Z" } : {}) };
      schedules.set(k(tenant, sc.id), s);
      return answered(s);
    },
    async getSchedule(tenant, id) {
      const s = schedules.get(k(tenant, id));
      return s && answered(s);
    },
    async listSchedules(tenant, agent) {
      return [...schedules.values()].filter((s) => s.tenant === tenant && (!agent || s.agent === agent)).map(answered);
    },
    async deleteSchedule(tenant, id) {
      calls.push(`deleteSchedule ${id}`);
      if (!schedules.delete(k(tenant, id))) throw gone();
    },
    async updateSchedule(tenant, sc) {
      calls.push(`updateSchedule ${sc.id} ${sc.kind ?? "cron"} ${sc.cron} ${sc.busy ?? ""}`);
      if (!schedules.has(k(tenant, sc.id))) throw gone();
      const s = { ...sc, tenant, ...(sc.enabled ? { next: "2026-10-16T12:30:00Z" } : {}) };
      schedules.set(k(tenant, sc.id), s);
      return answered(s);
    },
    // Halts, as kiff/agents keeps them: by agent, "" for the account.
    async halt(tenant, agent) {
      calls.push(`halt ${agent ?? "all"}`);
      failing("halt");
      if (agent && !agents.has(k(tenant, agent))) throw gone();
      const was = halts.get(k(tenant, agent ?? ""));
      // Halting what's halted keeps its first hour, and moves the latest press alone.
      halts.set(k(tenant, agent ?? ""), { on: true, at: was?.on ? was.at : now().toISOString(), last: now().toISOString() });
      const active = runs.filter((r) => r.tenant === tenant && (!agent || r.agent === agent) && ["PENDING", "RUNNING", "PAUSED"].includes(r.status));
      for (const r of active) if (r.status === "PENDING") r.status = "CANCELLED";
      return { ...halted(tenant, agent), stopped: active.length };
    },
    async resume(tenant, agent, before) {
      calls.push(`resume ${agent ?? "all"}`);
      failing("resume");
      if (agent && !agents.has(k(tenant, agent))) throw gone();
      const h = halts.get(k(tenant, agent ?? ""));
      const lifted = h !== undefined && h.on && (!before || Date.parse(h.last ?? h.at) < Date.parse(before));
      if (lifted) h.on = false;
      return { ...halted(tenant, agent), lifted };
    },
    async halted(tenant, agent) {
      if (agent && !agents.has(k(tenant, agent))) throw gone();
      return halted(tenant, agent);
    },
    async switchSchedule(tenant, id, on) {
      calls.push(`switchSchedule ${id} ${on ? "on" : "off"}`);
      const s = schedules.get(k(tenant, id));
      if (!s) throw gone();
      const { next: _next, ...rest } = s;
      const out = { ...rest, enabled: on, ...(on ? { next: "2026-10-16T12:30:00Z" } : {}) };
      schedules.set(k(tenant, id), out);
      return answered(out);
    },
    async trigger(tenant, id, how) {
      calls.push(`trigger ${id}`);
      failing("trigger");
      const s = schedules.get(k(tenant, id));
      if (!s) throw gone();
      if (s.check && quiet.has(id)) return { outcome: "quiet" };
      const o = s.check ? outcomes.get(id) : undefined;
      if (o?.outcome === "failed_check") throw new AgentsError(409, o.reason ?? "the check couldn't read", undefined, "failed_check");
      if (o) return { outcome: o.outcome };
      // A check whose first look only takes the cursor starts no run at its first firing, as in kiff/agents.
      if (s.check?.first === "new" && !noted.has(k(tenant, id))) {
        noted.add(k(tenant, id));
        return { outcome: "quiet" };
      }
      // One key, one run: asked again with it, the answer is the run it started, as kiff/agents answers it.
      const again = how?.key ? fired.get(`${k(tenant, id)}|${how.key}`) : undefined;
      if (again) return again;
      const run = newRun(tenant, s.agent, openSession(tenant, s.agent, "run").id, "schedule", s.input, id);
      if (how?.key) fired.set(`${k(tenant, id)}|${how.key}`, run);
      if (how?.notify) notified.set(run.id, how.notify);
      return run;
    },
    async unclaimedDrafts(tenant) {
      calls.push("unclaimedDrafts");
      failing("unclaimedDrafts");
      return [...setupDrafts].filter(([, d]) => d.tenant === tenant && !d.keyRef)
        .map(([id, d]) => ({ draft_id: id, agent_id: d.agent, ...(d.name ? { name: d.name } : {}), ...(d.requester ? { requester: d.requester } : {}) }));
    },
    async tafDraft(tenant, draftID) {
      calls.push(`tafDraft ${draftID}`);
      failing("tafDraft");
      const d = setupDrafts.get(draftID);
      if (!d || d.tenant !== tenant) throw gone();
      return { agent_id: d.agent, claimed: !!d.keyRef };
    },
    async claimTafDraft(tenant, draftID, keyRef, connect) {
      calls.push(`claimTafDraft ${draftID} ${keyRef}${connect ? " connect" : ""}`);
      failing("claimTafDraft");
      const d = setupDrafts.get(draftID);
      if (!d || d.tenant !== tenant) throw gone();
      if (d.keyRef && d.keyRef !== keyRef) throw new AgentsError(409, "this draft's key was already claimed into another key_ref", undefined, "draft_claimed");
      d.keyRef = keyRef;
      return { agent_id: d.agent, ...(d.waits ? { waits_for_start: true } : {}), ...(connect ? d.connects ?? { connect: "none" } : {}) };
    },
    async getRun(tenant, agent, id) {
      failing("getRun");
      const r = runs.find((x) => x.tenant === tenant && x.agent === agent && x.id === id);
      if (!r) throw gone();
      return r;
    },
    /** GET …/runs/by-key, as kiff/agents answers it: the run a key started, or the run a steer under it went into. */
    async runByKey(tenant, agent, key, requester) {
      calls.push(`runByKey ${agent} ${key}`);
      failing("runByKey");
      const digest = (t: string) => createHash("sha256").update(t, "utf8").digest("hex");
      const started = byKey.get(`${tenant}#${agent}#${key}`);
      if (started && (!started.requester || started.requester === requester)) {
        return { id: started.run.id, status: started.run.status, session_id: started.run.session, input_sha256: digest(started.input), steered: false };
      }
      const steer = steeredKeys.get(`${tenant}#${agent}#${key}`);
      const r = steer ? runs.find((x) => x.tenant === tenant && x.agent === agent && x.id === steer.run) : undefined;
      if (steer && r && (!r.requester || `${r.requester.kind}:${r.requester.id}` === requester)) {
        return { id: r.id, status: r.status, session_id: r.session, input_sha256: digest(steer.text), steered: true };
      }
      return undefined;
    },
    async steerRun(tenant, agent, id, text, requester, dedupKey, said) {
      calls.push(`steerRun ${agent} ${id}`);
      failing("steerRun");
      const r = runs.find((x) => x.tenant === tenant && x.agent === agent && x.id === id);
      // Another person's run is not found; tafs cloud itself (no requester) may write to any.
      if (!r || (requester && r.requester && (r.requester.kind !== requester.kind || r.requester.id !== requester.id))) throw gone();
      // A steer sent again with its key is taken once; another text under the same key is 409.
      if (dedupKey) {
        const said = steeredKeys.get(`${tenant}#${agent}#${dedupKey}`)?.text;
        if (said !== undefined && said !== text) throw new AgentsError(409, "this dedup_key already steered the run with another message", undefined, "dedup_key_conflict");
        if (said !== undefined) return r;
      }
      if (r.status !== "PENDING" && r.status !== "RUNNING" && r.status !== "PAUSED") throw new AgentsError(409, "the run has ended, or was asked to stop");
      r.steering = [...(r.steering ?? []), { text, at: now().toISOString(), ...(dedupKey ? { key: dedupKey } : {}) }];
      saids.push({ how: "steer", run: id, text, ...(said ? { said } : {}) });
      if (dedupKey) steeredKeys.set(`${tenant}#${agent}#${dedupKey}`, { run: id, text });
      if (steerLost.err) { const err = steerLost.err; steerLost.err = undefined; throw err; }
      return r;
    },
    /**
     * A card's answer, as kiff/agents takes it: only the person whose run it is (else 404),
     * only a card of the paused run that still waits (else 409), a confirm's answer one of
     * its options (else 400). Recorded as an `answered` event, and the run goes on.
     */
    async answerWait(tenant, agent, id, call, payload) {
      calls.push(`answerWait ${agent} ${id} ${call} ${JSON.stringify(payload)}`);
      failing("answerWait");
      const r = runs.find((x) => x.tenant === tenant && x.agent === agent && x.id === id);
      if (!r) throw gone();
      const q = r.status === "PAUSED" ? (r.requirements ?? []).find((x) => x.kind === "event" && !x.answered && x.call_id === call && Date.parse(x.expires) > now().getTime()) : undefined;
      if (!q) throw new AgentsError(409, "wait_not_open");
      q.answered = now().toISOString();
      q.result = payload;
      return { ...r };
    },
    async answerCard(tenant, agent, id, card, answer, requester, session) {
      calls.push(`answerCard ${agent} ${id} ${card} ${JSON.stringify(answer)}${session ? ` session=${session}` : ""}`);
      failing("answerCard");
      const r = runs.find((x) => x.tenant === tenant && x.agent === agent && x.id === id);
      if (!r || !r.requester || r.requester.kind !== requester.kind || r.requester.id !== requester.id) throw gone();
      // As kiff/agents takes it: a card its paused run waits on, or one that stands while the run is at work on its person's
      // message; never one answered or taken back.
      const q = (r.requirements ?? []).find((x) => x.kind === "card" && !x.answered && !x.taken_back && (x.input as { id?: string })?.id === card &&
        (r.status === "PAUSED" || (r.status === "RUNNING" && !!x.standing)));
      if (!q) throw new AgentsError(409, "no card of this run waits for an answer by that id", undefined, "card_not_waiting");
      const shown = q.input as { type?: string; options?: Array<{ value: string; label: string }> };
      // A taf's question is answered only from its run's own chat, as kiff/agents checks it (other_session).
      if (shown.type === "ask_owner" && session !== r.session) throw new AgentsError(409, "a question is answered from its own chat", undefined, "other_session");
      const option = shown.options?.find((o) => o.value === answer);
      if (shown.type === "confirm" && !option) throw new AgentsError(400, `${JSON.stringify(answer)} isn't one of the card's options`);
      if (!takesAnswer(shown.type, answer)) throw new AgentsError(400, `kiff/agents takes no such answer to a ${shown.type}: ${JSON.stringify(answer)}`);
      const words = option?.label ?? (typeof answer === "string" ? answer : JSON.stringify(answer));
      q.answered = now().toISOString();
      q.result = { answer, words };
      // A card that stands is kept now, and the run reads it once the turn it's at work on ends.
      if (r.status === "RUNNING") return r;
      // As kiff/agents keeps it: the run goes on once every card of the turn is answered, and the chat hears the answers then.
      if (r.requirements!.some((x) => !x.answered)) return r;
      const list = events.get(r.session) ?? [];
      const heard = (id: unknown) => list.some((e) => e.kind === "answered" && e.run === r.id && (e.body as { id?: unknown }).id === id && e.seq > (list.findLast((x) => x.kind === "component" && x.run === r.id && (x.body as { id?: unknown }).id === id)?.seq ?? -1));
      for (const x of r.requirements!) {
        const { id, type } = x.input as { id?: unknown; type?: unknown };
        if (x.kind !== "card" || heard(id)) continue;
        list.push({ session: r.session, run: r.id, seq: list.length + 1, time: now().toISOString(), kind: "answered", body: { id, type, ...(x.result as object) } });
      }
      events.set(r.session, list);
      r.status = "RUNNING";
      return r;
    },
    /** A card answered in tafs cloud's name, as kiff/agents takes it: only a result, or an approval that holds its taf whole, of the paused run that still waits (else 409). */
    async answerResult(tenant, agent, id, card, outcome) {
      calls.push(`answerResult ${agent} ${id} ${card} ${JSON.stringify(outcome)}`);
      failing("answerResult");
      if ("taf_id" in outcome && ((old.rejectCheck && ("check" in outcome || "waits_for_start" in outcome)) || ((old.rejectCheck || old.rejectLook) && "look" in outcome))) throw new AgentsError(400, "a result's answer is {\"taf_id\": \"…\"}, {\"version\": n} or {\"failed\": \"<why>\"}");
      const r = runs.find((x) => x.tenant === tenant && x.agent === agent && x.id === id);
      const q = r?.status === "PAUSED" ? (r.requirements ?? []).find((x) => x.kind === "card" && !x.answered && (x.input as { id?: string; type?: string })?.id === card && ((x.input as { type?: string }).type === "result" || ((x.input as { type?: string }).type === "approval" && !!(x.input as { taf?: unknown }).taf))) : undefined;
      if (!r || !q) throw new AgentsError(409, "no card of this run waits for an answer by that id", undefined, "card_not_waiting");
      q.answered = now().toISOString();
      q.result = { answer: outcome, answered_by: "tafs cloud" };
      const words = "taf_id" in outcome ? (outcome.check ? `Refunds is set up, but its first check couldn't read its work: ${outcome.check}` : "Refunds is set up") : "version" in outcome ? `Version ${outcome.version} is ready to try` : `It didn't go through: ${outcome.failed}`;
      const list = events.get(r.session) ?? [];
      list.push({ session: r.session, run: r.id, seq: list.length + 1, time: now().toISOString(), kind: "answered", body: { id: card, type: (q.input as { type?: string }).type, answer: outcome, words, answered_by: "tafs cloud" } });
      events.set(r.session, list);
      return r;
    },
    /** What the run's requester may do now: `access` by subject, as KIFF would answer Coach's key; a subject missing from it is KIFF not answering. */
    async requesterAccess(tenant, agent, id) {
      calls.push(`requesterAccess ${agent} ${id}`);
      failing("requesterAccess");
      const r = runs.find((x) => x.tenant === tenant && x.agent === agent && x.id === id);
      if (!r) throw gone();
      if (r.requester?.kind !== "member") throw new AgentsError(409, "no person asked for this run", undefined, "no_requester");
      const a = access.get(r.requester.id);
      if (!a) throw new AgentsError(502, "KIFF didn't say what this person may do now", undefined, "kiff_unanswered");
      return { requester: r.requester, use: true, ...a };
    },
    async continueHeld(tenant, agent, exception) {
      calls.push(`continueHeld ${agent} ${exception}`);
      failing("continueHeld");
      const r = runs.find((x) => x.tenant === tenant && x.agent === agent && (x.requirements ?? []).some((q) => q.exception === exception));
      if (!r) throw gone();
      if (r.status !== "PAUSED") throw new AgentsError(409, "the run isn't paused: read it");
      return r;
    },
    async cancelRun(tenant, agent, id, requester) {
      calls.push(`cancelRun ${agent} ${id}`);
      failing("cancelRun");
      const r = runs.find((x) => x.tenant === tenant && x.agent === agent && x.id === id);
      // Another person's run is not found; tafs cloud itself (no requester) may stop any.
      if (!r || (requester && r.requester && (r.requester.kind !== requester.kind || r.requester.id !== requester.id))) throw gone();
      if (r.status !== "PENDING" && r.status !== "RUNNING" && r.status !== "PAUSED") throw new AgentsError(409, "the run is over", undefined, "run_ended");
      // As kiff/agents' cancelPaused: a run paused on a call KIFF gave no exception to withdraw by (a card) isn't cancelled.
      if (old.refusesCards && r.status === "PAUSED" && (r.requirements ?? []).some((q) => !q.exception && !q.answered)) {
        throw new AgentsError(409, "a paused run can't be cancelled: KIFF holds a call it gave no ID to withdraw it by", undefined, "paused_run");
      }
      r.status = "CANCELLED";
      return r;
    },
    async scheduleRuns(tenant, id, limit = 20) {
      if (!schedules.has(k(tenant, id))) throw gone();
      return runs.filter((r) => r.tenant === tenant && r.source === id).slice(0, limit);
    },
    async scheduleFirings(tenant, id, limit = 20) {
      if (!schedules.has(k(tenant, id))) throw gone();
      return (firings.get(k(tenant, id)) ?? []).slice(0, limit);
    },
    // Each part as its own route answers it, so a test that breaks one route has that part unread here too (kiff/agents'
    // server/overview.go): no schedule is no schedule and no firings, never something unread.
    async overview(tenant, ids, limits) {
      const none = (err: unknown) => { if (err instanceof AgentsError && err.status === 404) return undefined; throw err; };
      return new Map(await Promise.all(ids.map(async (id): Promise<[string, AgentOverview]> => {
        const out: AgentOverview = {}, unread: NonNullable<AgentOverview["unread"]> = [];
        const part = async (name: (typeof OVERVIEW_PARTS)[number], one: () => Promise<void>) => { try { await one(); } catch { unread.push(name); } };
        await Promise.all([
          part("runs", async () => { out.runs = await api.runs(tenant, id, false, limits.runs); }),
          part("versions", async () => { out.versions = (await api.versions(tenant, id)).versions; }),
          part("trial", async () => { out.trial = await api.openedTrial(tenant, id); }),
          part("halt", async () => { out.halt = await api.halted(tenant, id); }),
          part("schedule", async () => { out.schedule = await api.getSchedule(tenant, id).catch(none); }),
          part("firings", async () => { out.firings = (await api.scheduleFirings(tenant, id, limits.firings).catch(none)) ?? []; }),
        ]);
        const hidden = out.runs && out.runs.length >= limits.runs && !out.runs.some((r) => r.trigger === "schedule" && r.source === id);
        // Whether it has a job isn't known where its schedule wasn't read.
        if (hidden && unread.includes("schedule")) unread.push("last_job");
        else if (hidden && out.schedule) {
          await part("last_job", async () => {
            const own = await api.scheduleRuns(tenant, id, limits.runs);
            out.last_job = own.find((r) => r.session) ?? own[0];
          });
        }
        return [id, { ...out, ...(unread.length ? { unread } : {}) }];
      })));
    },
  };

  /** What the agent said in a run, as kiff/agents records it: a job run's last answer is its report. */
  const say = (run: Run, text: string, at?: string) => {
    const s = sessions.find((x) => x.id === run.session)!;
    const list = events.get(run.session) ?? [];
    const time = at ?? now().toISOString();
    list.push({ session: run.session, run: run.id, seq: list.length + 1, time, kind: s.kind === "run" ? "report" : "agent_message", body: { text } });
    events.set(run.session, list);
    s.updated = time;
  };
  /** A component the agent showed in a run (kiff/agents#91), as kiff/agents records it. */
  const show = (run: Run, component: object, at?: string) => {
    const s = sessions.find((x) => x.id === run.session)!;
    const list = events.get(run.session) ?? [];
    const time = at ?? now().toISOString();
    list.push({ session: run.session, run: run.id, seq: list.length + 1, time, kind: "component", body: component });
    events.set(run.session, list);
    s.updated = time;
  };
  /** A card the run shows and waits on for the owner's answer (kiff/agents' cards wait for their answer). */
  const ask = (run: Run, component: { id: string; type: string } & Record<string, unknown>, at?: string) => {
    show(run, component, at);
    run.status = "PAUSED";
    run.requirements = [...(run.requirements ?? []), { call_id: `call_${component.id}`, tool: "show", input: component, operation: "", expires: "2026-10-23T12:00:00Z", kind: "card" }];
  };
  return { api, calls, grants, toolless, joins, deliver, delivered, breakFirst, asides, saids, cardWaits, steerLost, byKey, steeredKeys, spent, aiSent, notified, agents, schedules, runs, sessions, events, notes, fail, quiet, outcomes, old, cut, credits, say, show, ask, setupDrafts, access, streamed, resumed, versions, trialWrites, switching, versionDefs, halts, trials, firings, skills, sessionSkills, missingTools, looks };
}

/** Names claimed atomically for an owner; released only by that owner, or by anyone for a claim without one. */
export function memoryNames(): Names & { held: Map<string, string> } {
  const held = new Map<string, string>();
  return {
    held,
    async claim(t, n, owner) {
      if (held.has(`${t}#${n}`)) return false;
      held.set(`${t}#${n}`, owner);
      return true;
    },
    async release(t, n, owner) {
      const o = held.get(`${t}#${n}`);
      if (o === undefined || o === owner) held.delete(`${t}#${n}`);
    },
  };
}

export function memoryClaims(): Claims & { held: Map<string, Claim> } {
  const held = new Map<string, Claim>();
  return {
    held,
    // Kept and read as the table does (claim-item.ts).
    async get(t, d) { const c = held.get(`${t}#${d}`); return c && claimOf(claimItem(c)); },
    async put(t, d, c) { held.set(`${t}#${d}`, c); },
    async remove(t, d) { held.delete(`${t}#${d}`); },
  };
}

export function memoryRemovals(): Removals & { held: Map<string, Removal> } {
  const held = new Map<string, Removal>();
  return {
    held,
    async list(t) { return [...held.entries()].filter(([k]) => k.startsWith(`${t}#`)).map(([, r]) => r); },
    async add(t, r) { held.set(`${t}#${r.id}`, r); },
    async done(t, id) { held.delete(`${t}#${id}`); },
  };
}

export function memoryTafs(): Tafs & { held: Map<string, Taf> } {
  const held = new Map<string, Taf>();
  return {
    held,
    async list(t) { return [...held.entries()].filter(([k]) => k.startsWith(`${t}#`)).map(([, x]) => x); },
    async get(t, id) { return held.get(`${t}#${id}`); },
    async put(t, taf) { held.set(`${t}#${taf.id}`, { ...taf }); },
    async putIf(t, taf, read) {
      const now = held.get(`${t}#${taf.id}`);
      if (!now || JSON.stringify(now) !== JSON.stringify(read)) return false;
      held.set(`${t}#${taf.id}`, { ...taf });
      return true;
    },
    async remove(t, id) { held.delete(`${t}#${id}`); },
    async tenants() { return [...new Set([...held.keys()].map((k) => k.slice(0, k.indexOf("#"))))]; },
  };
}

/** Kept keys, by tenant and taf. `fail` makes the next put or remove throw. */
export function memoryKeys(): Keys & { held: Map<string, string>; fail: Set<"put" | "remove"> } {
  const held = new Map<string, string>();
  const fail = new Set<"put" | "remove">();
  return {
    held,
    fail,
    async put(t, id, key) {
      if (fail.delete("put")) throw new Error("Secrets Manager is down");
      held.set(`${t}#${id}`, key);
    },
    async remove(t, id) {
      if (fail.delete("remove")) throw new Error("Secrets Manager is down");
      held.delete(`${t}#${id}`);
    },
  };
}

export function memoryAccounts(): Accounts & { held: Map<string, { tenant: string; secret: string }> } {
  const held = new Map<string, { tenant: string; secret: string }>();
  return { held, async put(account, tenant, secret) { held.set(account, { tenant, secret }); } };
}

/** Slots claimed atomically, like the DynamoDB conditional write. */
export function memorySlots(): Slots & { taken: Set<string> } {
  const taken = new Set<string>();
  return {
    taken,
    async claim(key) { if (taken.has(key)) return false; taken.add(key); return true; },
    async release(key) { taken.delete(key); },
    async keep(key) { taken.add(key); },
    async held(key) { return taken.has(key); },
  };
}

/** Archived chats, by tenant and taf (kiff/tafs#82). */
/** Archives tafs cloud kept before kiff/agents did; `add` is a test's, for one kept then. */
export function memoryArchived(): Archived & { held: Map<string, Set<string>>; add(t: string, taf: string, session: string): Promise<void> } {
  const held = new Map<string, Set<string>>();
  return {
    held,
    async list(t, taf) { return [...(held.get(`${t}#${taf}`) ?? [])]; },
    async add(t, taf, session) { held.set(`${t}#${taf}`, new Set([...(held.get(`${t}#${taf}`) ?? []), session])); },
    async remove(t, taf) { held.delete(`${t}#${taf}`); },
  };
}

/** Coach's store in memory (kiff/tafs#206), ttls by the given clock. */
export function memoryCoach(now: () => Date = () => new Date("2026-10-16T12:00:00Z")): CoachStore & { held: Map<string, { value: unknown; until: number }> } {
  const held = new Map<string, { value: unknown; until: number }>();
  const live = (key: string) => {
    const it = held.get(key);
    return it && it.until > now().getTime() ? it : undefined;
  };
  return {
    held,
    async once(key, expiresAt) {
      if (live(key)) return false;
      held.set(key, { value: true, until: expiresAt.getTime() });
      return true;
    },
    async get(key) { return structuredClone(live(key)?.value); },
    async put(key, value, expiresAt) { held.set(key, { value: structuredClone(value), until: expiresAt.getTime() }); },
    async putAt(key, value, expiresAt, from) {
      const kept = live(key);
      if ((kept ? (kept as { ver?: number }).ver ?? -1 : 0) !== from) return false;
      held.set(key, { value: structuredClone(value), until: expiresAt.getTime(), ver: from + 1 } as { value: unknown; until: number });
      return true;
    },
    async extend(key, expiresAt, from) {
      const kept = live(key) as { until: number; ver?: number } | undefined;
      if (!kept || kept.ver !== from || kept.until >= expiresAt.getTime()) return false;
      kept.until = expiresAt.getTime();
      return true;
    },
    async append(key, item, expiresAt) {
      const list = (live(key)?.value as unknown[] | undefined) ?? [];
      held.set(key, { value: [...list, structuredClone(item)], until: expiresAt.getTime() });
    },
    async appendKept(key, item, expiresAt) {
      const kept = live(key);
      const list = (kept?.value as unknown[] | undefined) ?? [];
      held.set(key, { value: [...list, structuredClone(item)], until: kept ? kept.until : expiresAt.getTime() });
    },
    async take(key) {
      const list = (live(key)?.value as unknown[] | undefined) ?? [];
      held.delete(key);
      return list;
    },
    async remove(key) { held.delete(key); },
  };
}

/**
 * A KIFF fake that also answers GET /v1/me/access, sharing each named agent with the person to use and manage, as a
 * test that isn't about access needs: every route under /v1/tafs/{id} reads it (the taf's page access).
 */
export function withAccess(f: typeof fetch, agents: readonly string[]): typeof fetch {
  const body = JSON.stringify({ agents: Object.fromEntries(agents.map((a) => [a, { use: true, oversee: false, manage: true }])) });
  return (async (url: RequestInfo | URL, init?: RequestInit) =>
    String(url).endsWith("/v1/me/access") ? new Response(body, { status: 200 }) : f(url as never, init)) as typeof fetch;
}

/** A door store in memory, with expiries against `now`. */
export function memoryDoorStore(now: () => Date): DoorStore & { held: Map<string, { value: unknown; until?: number }> } {
  const held = new Map<string, { value: unknown; until?: number }>();
  const live = (k: string) => {
    const v = held.get(k);
    return v && (v.until === undefined || v.until > now().getTime()) ? v : undefined;
  };
  return {
    held,
    async get(k) { return structuredClone(live(k)?.value); },
    async put(k, value, at) { held.set(k, { value: structuredClone(value), ...(at ? { until: at.getTime() } : {}) }); },
    async create(k, value, at) {
      if (live(k)) return false;
      held.set(k, { value: structuredClone(value), ...(at ? { until: at.getTime() } : {}) });
      return true;
    },
    async remove(k) { held.delete(k); },
    async swap(k, prev, next, at) {
      const now = live(k);
      if (prev === undefined ? now !== undefined : JSON.stringify(now?.value) !== JSON.stringify(prev)) return false;
      held.set(k, { value: structuredClone(next), ...(at ? { until: at.getTime() } : {}) });
      return true;
    },
    async bump(k, max, at) {
      const n = (live(k)?.value as number | undefined) ?? 0;
      if (n >= max) return false;
      held.set(k, { value: n + 1, until: at.getTime() });
      return true;
    },
  };
}

/** The approving phone's signature on a taf's removal, as the apps send it (handler.ts removalSigned). */
export const REMOVAL_SIG: Readonly<Record<string, string>> = { "kiff-device-signature": "t=2026-10-16T12:00:30Z,v1=sig" };

/** REMOVAL_SIG for a DELETE of a taf, nothing for any other request. */
export function removalSig(method: string, path: string): Record<string, string> {
  return method === "DELETE" && /^\/v1\/tafs\/[^/]+$/.test(path) ? { ...REMOVAL_SIG } : {};
}

/** A KIFF fake that also says the person's approval key, behind the screen lock, signed each request it's asked about. */
export function signsRemovals(f: typeof fetch): typeof fetch {
  return (async (url: string, init?: RequestInit) => String(url).endsWith("/v1/me/device-signature")
    ? new Response(JSON.stringify({ signed: true, key: "critical" }), { status: 200 })
    : f(url as never, init)) as typeof fetch;
}

/**
 * A draft with the lines KIFF draws on every read of one (kiff/cloud card_lines.go and card_terms.go): on each Card a line for
 * each tool and one for each term, and `category_lines`, which the apps draw in their place, with what each kind of call does
 * and every term once in the Card's own words. `terms` says which of those are each Card's. A test that sets a Card's `lines`,
 * the draft's `category_lines` or its `terms` has its own: `[]` for a draft KIFF drew none for, and a Card whose `lines` say nothing is one KIFF has no words for.
 */
export function asKIFFDraws<D extends { cards?: unknown; category_lines?: unknown; terms?: unknown }>(draft: D): D {
  if (!Array.isArray(draft.cards) || !draft.cards.length) return draft;
  type Rec = Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v : []) as Rec[];
  const limits = new Set<string>(), terms: Record<string, string[]> = {};
  const cards = (draft.cards as Rec[]).map((c) => {
    if ("lines" in c) {
      const own = (Array.isArray(c.lines) ? c.lines : []).filter((l): l is string => typeof l === "string" && l.trim() !== "");
      for (const l of own) limits.add(l);
      if (own.length) terms[String(c.id ?? "")] = own;
      return c;
    }
    // As kiff/cloud cardwords.Say has them: a term is drawn, and a bare tool, what it opens and a count of 0 are said by kind.
    const lines: string[] = [], its: string[] = (terms[String(c.id ?? "")] = []), term = (l: string) => { lines.push(l); its.push(l); limits.add(l); };
    for (const g of list(c.grants)) {
      if (list(g.per_action_max).length || g.resources) term(`${String(g.action)}: ${JSON.stringify([g.per_action_max, g.resources])}`);
      else lines.push(String(g.action));
      for (const o of list(g.opens)) if (o.argument) term(`opens ${JSON.stringify(o)}`); else lines.push(`opens ${String(o.class)}`);
      if (g.purchase) term(`buys: ${JSON.stringify(g.purchase)}`);
    }
    for (const a of list(c.aggregates)) {
      if (a.origin === "guard") term("KIFF's own stop");
      else if (a.quantity === "count" && a.limit === 0 && !a.per) lines.push("each call asks");
      else term(`in total: ${JSON.stringify([a.quantity, a.limit, a.window, a.per, a.actions])}`);
    }
    if (c.on_exceed === "owner") term(`a question waits ${String(c.hold_expiry ?? "as KIFF has it")}`);
    return { lines, ...c };
  });
  const category_lines = [{ group: "goes_ahead", category: "read", words: "Reads: goes ahead" }, ...[...limits].map((words) => ({ group: "asks_first", category: "limit", words })),
    { group: "cant", category: "closed", words: "Everything else: can't" }];
  return { ...draft, category_lines: draft.category_lines ?? category_lines, terms: draft.terms ?? terms, cards };
}
