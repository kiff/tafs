import { createHash, createHmac, type Hash, type Hmac } from "node:crypto";
import { SignatureV4 } from "@smithy/signature-v4";
import type { CardAddress } from "./rules.js";
import { type Check, listsOf } from "./triggers.js";

/**
 * kiff/agents, as tafs cloud calls it: the runtime that runs each taf
 * (kiff/agents ARCHITECTURE.md). Its server is a Lambda function URL with
 * AWS_IAM auth; tafs cloud's role is its one caller. Every request is signed
 * with that role and names the KIFF account in Kiff-Tenant, after tafs cloud
 * has verified the person: the server trusts the header only from that role.
 *
 * Only what tafs needs, in kiff/agents' own shapes. Runs start in the
 * background, and the app reads the conversation; the one exception is a
 * chat message sent to be streamed (kiff/tafs#60), whose run is held here
 * in the foreground so its words reach the phone as they are written.
 */

export interface Credentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

export interface AgentsConfig {
  /** The function URL, e.g. https://<id>.lambda-url.eu-west-1.on.aws */
  url: string;
  /** The function's region: what the signature is scoped to. */
  region: string;
  credentials: () => Promise<Credentials>;
  fetch?: typeof fetch;
  now?: () => Date;
}

export class AgentsError extends Error {
  /**
   * code is kiff/agents' typed code for the refusal (`halted`, `run_ended`, …): what to switch on, never the words.
   * running, beside `making_paused`: only other runs hold what's left of the day, so a short wait may be enough.
   */
  constructor(readonly status: number, message: string, readonly blocking?: BlockingRun[], readonly code?: string, readonly running?: boolean) {
    super(message);
  }
}

/**
 * Whether err is kiff/agents refusing with a 409 for one of codes. A refusal
 * from before typed codes carries none and counts as any of them, as every
 * 409 did then.
 */
export function refused(err: unknown, ...codes: string[]): err is AgentsError {
  return err instanceof AgentsError && err.status === 409 && (err.code === undefined || codes.includes(err.code));
}

/** The name tafs cloud answers a result in. */
export const ANSWERED_BY = "tafs cloud";

/** What came of handing the owner over to a taf: exactly one is set. */
/** A result's answer: the new taf (with `check`, why its first check couldn't read, `look`, what its first look's answer holds, or `waits_for_start`, when it works only from its person's Start), its new version, or why neither. */
/** The read a new taf makes once when it's set up: the one its job begins with. A check's read has the check's `items` and `cursor`: its answer has to hold the check's list. */
export interface Look { tool: string; arguments?: Record<string, unknown>; items?: string; cursor?: string }

/**
 * How a look went: the app answered; or not, with kiff/agents' reason, `refused` when the app's side answered with an error
 * and `vendor` which ("400 FAILED_PRECONDITION"). `check`: the app answered, and what its answer lacks for the taf's check, in
 * kiff/agents' own words. `connection`: the app's connection answered in the app's place, by its own code
 * ("waits_for_approval"), so nothing is known of the app. `checked: false`: the taf's tools couldn't be listed, so none was made.
 */
export interface Looked { looked?: boolean; holds?: string; reason?: string; refused?: true; vendor?: string; check?: string; connection?: string; checked?: false }

export type ResultOutcome = { taf_id: string; check?: string; look?: string; first_run?: string; waits_for_start?: true; by_colleague?: true } | { version: number; hours?: string } | { failed: string; by_colleague?: true };

/** A run that keeps a switch from beginning, as kiff/agents names it in the 409 (kiff/tafs#206). */
export interface BlockingRun {
  id: string;
  session: string;
  status: RunStatus;
  trigger: string;
}

/** A model's price, in millionths of a US dollar per million tokens of each kind. */
export interface Price {
  Input: number;
  Output: number;
  CacheRead: number;
  CacheWrite: number;
  /** An hour's cache write: set, kiff/agents keeps the shared prefix an hour (kiff/agents#171). */
  CacheWrite1h?: number;
}

/**
 * How long one kind of event is kept: never (0), until its run ends (1), kept (2) for Retention
 * nanoseconds (0: as long as the session), or, for what a chat read (kept_read), until the chat has
 * been idle for Retention and at most Max after the read (3, kiff/agents#172).
 */
export interface KeepRule {
  Keep: 0 | 1 | 2 | 3;
  Retention: number;
  Max?: number;
}

/**
 * `spoken_turn`: one turn of a voice call written in the person's chat as it was said, with no run (tafs cloud's
 * `POST /v1/voice/calls/{call}/turns`): `{by: "person" | "voice", text}`. Kept as messages are, and read by a later run
 * marked as spoken, never as typed.
 */
export const EVENT_KINDS = ["owner_message", "agent_message", "tool_call", "tool_result", "report", "memory_note", "usage", "error", "spoken_turn"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const KEEP = { never: 0, untilEnd: 1, kept: 2, untilIdle: 3 } as const;

/** The effort levels kiff/agents takes, lowest first. */
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/** An agent as stored in kiff/agents' registry. The tenant and id come from the caller and the path. */
export interface AgentDefinition {
  tenant?: string;
  id?: string;
  /** Which of the agent's versions this is, as kiff/agents says it: none where its versions aren't kept yet. */
  version?: number;
  instructions: string;
  /**
   * What the taf's person wrote themselves at the set-up of this version, as data beside its instructions, and whose they
   * are (own-words.ts ownWordsField): kiff/agents counts a value a browser act types as theirs when it's whole in one of
   * them, on that person's runs and the schedule's. Both or neither.
   */
  own_words?: Array<{ said: string } | { asked: string; answered: string }>;
  own_words_by?: string;
  /**
   * A line saying an AI agent wrote it, put by kiff/agents at the top of each call of `in`'s tools,
   * in each of their free-text fields the call carries words in, whatever the model wrote (kiff/agents#352), in one of
   * `fallback` (a mail's subject) only when it carries none of those,
   * and in the message's language when `lines` has it (kiff/agents#363).
   */
  disclose?: { line: string; lines?: Record<string, string>; in: Array<{ tool: string; fields: string[]; fallback?: string[] }> };
  model: string;
  price: Price;
  max_tokens: number;
  /** How hard the model works on each turn ("low" to "max"); absent is the provider's default. */
  effort?: Effort;
  /**
   * "summarized": a summary of the model's thinking streams as the run goes (kiff/tafs#285);
   * "updates": only its short progress notes between tool calls, each whole, as `update` deltas.
   */
  thinking?: "summarized" | "updates";
  /**
   * "fast": the turns run at the provider's fast output, at price_fast, when someone waits on the
   * run (kiff/agents#197); a conversation keeps one speed. Absent: standard.
   */
  speed?: "standard" | "fast";
  price_fast?: Price;
  gateway: string;
  /** Names the agent's KIFF key in the tenant's secrets; never the key. */
  key_ref: string;
  keep: Record<EventKind, KeepRule> & { kept_read?: KeepRule; call_trace?: KeepRule };
  /**
   * What each call's kept trace holds (kiff/agents' `call_trace`, kept only under its keep rule): the tools whose input
   * and result are kept as they were, and those whose input alone is; any other keeps its field names and its result's
   * size. kiff/agents masks addresses, numbers and secret shapes in whatever is kept.
   */
  trace?: { whole?: string[]; inputs?: string[] };
  max_cost_micro_usd: number;
  max_turns?: number;
  history: number;
  /** What those runs' messages may take, in tokens; in a chat, what no longer fits is summarised (kiff/agents#172). */
  history_tokens?: number;
  /** The show tool: UI components in the owner's chat (kiff/agents#91). Off unless set. */
  show?: boolean;
  /** The cards the agent shows instead of Coach's: a taf's own, ask_coach (kiff/agents' show_types, kiff/tafs#476 gap 15). */
  show_types?: string[];
  /** Coach's cards, by type, where only those are offered (kiff/agents' coach_types): the fresh Coach's. Every type unless set. */
  coach_types?: string[];
  /** planque's operations the agent is given, where only those are (kiff/agents' planque_actions): the fresh Coach's. Every one unless set. */
  planque_actions?: string[];
  /** kiff/agents' deliver_file: a file the run made, kept 30 days in Files for everyone on the account. Off unless set. */
  files?: boolean;
  /** kiff/agents' your_step tool: the agent hands its owner a step it may never take ("Your step"). Off unless set. */
  your_step?: boolean;
  /** The planque the agent asks for vendor access through (kiff/agents#91). Off unless set. */
  planque?: string;
  /** The draft tool: Setup submits a taf's KIFF draft, its claim secret kept from the model (kiff/agents#94). */
  drafts?: boolean;
  /** Tool name prefixes kept out of the prompt until the model searches for them (kiff/tafs#206). */
  deferred_tools?: string[];
  /**
   * Skills the agent may read (kiff/agents#101), each a stored version: the context carries their names
   * and descriptions, read_skill their text, and a run's `skills` (RunAt) loads bodies for its session.
   */
  skills?: { name: string; version: string; named_only?: boolean }[];
  /**
   * Every gateway tool that isn't KIFF's own (kiff_*) kept out of the prompt until the model searches
   * for it, so a Card that adds a vendor's tools mid-conversation keeps the cache (kiff/agents#197).
   */
  defer_vendor_tools?: boolean;
  /** A run that would end on its tool results with no text gets one more turn, once, for its closing message. */
  close_in_text?: boolean;
  /** What the agent's cards may not say (kiff/agents' show.Wording); needs show. */
  wording?: Array<{ patterns: string[]; unless_next?: string[]; unless_done?: string[]; instead?: string; fix: string }>;
  /** The endings show writes after each line of a rules notice, by language then where it's kept (kiff/agents' show.KeptWords); needs show. */
  kept_words?: Record<string, Record<string, string>>;
}

/** The period a chat counts toward for AI fair use, and its bound in micro US dollars (0: none). */
export interface AIBound {
  period: string;
  bound_micro_usd: number;
}

/** Where kiff/agents announces a run when it pauses and when it ends (kiff/tafs#206). */
export interface Notify {
  url: string;
  /** tafs cloud's own value for the task: a note with a ref it doesn't hold is dropped. */
  ref: string;
}

/** How a schedule is fired by hand: `key` names the firing, so one asked twice starts one run; `notify` hears its end. */
export interface Firing {
  key?: string;
  notify?: Notify;
}

export type RunStatus = "PENDING" | "RUNNING" | "PAUSED" | "COMPLETED" | "ERROR" | "CANCELLED";

/** One call KIFF holds for the owner: what a paused run waits for. */
export interface Requirement {
  call_id: string;
  tool: string;
  input: unknown;
  operation: string;
  exception?: string;
  expires: string;
  answered?: string;
  answer?: string;
  /** "card" for a card shown to the owner that waits for their answer; none for a call KIFF holds. */
  kind?: string;
  /** A card's answer as the run reads it, once answered; an event's payload, for an event's requirement. */
  result?: unknown;
  /**
   * What a sent call whose outcome comes later waits for (`kind: "event"`, the slow-tools
   * design): the vendor's event, on that connection, carrying that key. The event is matched
   * to the run by (tenant, grant, event, key); `words` are the connection's, for the owner.
   */
  wait?: { grant?: string; event: string; key: string; words?: string };
  /**
   * When the run went on for its person's message with this card still open (kiff/agents' `standing`): it stays
   * answerable while the run is at work, and the run reads the answer once that turn ends.
   */
  standing?: string;
  /** When the run took this card back, as no longer fitting (kiff/agents' `taken_back`): it can't be answered any more. */
  taken_back?: string;
  /** A card that is the taf's own question (kiff/agents' `reply`): what its person writes while it waits is its answer. */
  reply?: boolean;
}

/** Whether a requirement is settled: answered, or a card its run took back. Neither waits for anybody. */
export function isSettled(q: Pick<Requirement, "answered" | "taken_back">): boolean {
  return !!q.answered || !!q.taken_back;
}

/**
 * Whether a card of r's waits on its run for an answer: not settled, and its run either paused on it or at work on its
 * person's message with it standing. A card on a running run that doesn't stand takes nothing. The one rule every answer
 * tafs cloud sends a card goes by (KIFF's yes, a no that ends its draft, a Start): its end, where a path reads one, is that
 * path's own.
 */
export function cardWaits(r: { status: RunStatus }, q: Requirement): boolean {
  return !isSettled(q) && (r.status === "PAUSED" || (r.status === "RUNNING" && !!q.standing));
}

/**
 * One firing of a schedule, as its history keeps it (kiff/agents
 * schedule.Fired): when it was due and came, and what came of it.
 */
export interface Fired {
  due: string;
  at: string;
  /**
   * What came of it (kiff/agents' docs/schedules.md): `run`, `quiet`, `skipped_missed`, `skipped_busy`,
   * `skipped_switching`, `skipped_halted`, `skipped_credits`, `failed_unworked`, `failed_check`,
   * `failed_retrying`, `failed_unfinished`, and others a newer kiff/agents may add. One this code doesn't
   * know is neither a failure nor a run.
   */
  outcome: string;
  run?: string;
  /**
   * A `failed_check`'s cause, from kiff/agents: `reason`, why the read couldn't be used, and `vendor`, how the app answered a
   * read it refused, its HTTP status and canonical code only ("400 FAILED_PRECONDITION"), never its words.
   * A `failed_unworked`'s `reason` is `key_refused` where KIFF no longer takes the taf's key: no run was made.
   */
  reason?: string;
  vendor?: string;
  /** A `held_sign_in`'s connection and site: the saved sign-in kiff/agents found stopped before the run (kiff/agents#712). */
  grant?: string;
  site?: string;
}

/** An account's paused runs, newest first, and whether that's all of them: what isn't in a list that isn't whole may still wait. */
export interface PausedRuns { runs: Run[]; whole: boolean }

/** The most pages of the paused list one read takes. Past them the older runs are left out, and the answer says so. */
const PAUSED_PAGES = 20;

export interface Run {
  id: string;
  agent: string;
  session: string;
  trigger: string;
  source?: string;
  status: RunStatus;
  stop?: string;
  output?: string;
  error?: string;
  /**
   * Why an ERROR run stopped, as a code, when kiff/agents has one with words for people in `error`: `ai_unavailable`,
   * the AI provider not serving us (our side; none of the person's credits used); `ai_limit_account`, this account's
   * share of the day's AI spent; `ai_limit_service`, the whole day's AI capacity spent. Absent on any other run.
   */
  code?: string;
  /** With `ai_limit_account` and `ai_limit_service`: when the day's limit starts again (RFC 3339). */
  resets_at?: string;
  cost_micro_usd: number;
  turns: number;
  /**
   * The calls that acted and went through, as kiff/agents keeps them from the calls' results, never the
   * model's words: only a write KIFF allowed and the vendor didn't fail. Absent when there are none.
   */
  done?: Array<{ call_id?: string; tool?: string; resource?: string; input?: unknown; invocation?: string; status?: string }>;
  /**
   * The calls the run kept until it ended and didn't send (kiff/agents' kept calls, Run.Withheld): a run whose record had a
   * call that didn't go through, or that stopped, sends none of them. Each as the call was, the AI line already in its post's
   * text. Read only for the owner's reason a reply waits (doors.ts withheldConcerns), never sent. Absent when there are none.
   */
  withheld?: Array<{ call_id?: string; tool?: string; input?: unknown }>;
  /** The outcome the run answered its request with, as request_outcome accepted it (RunAt.outcomes); absent when none. */
  outcome?: string;
  /**
   * How many writes the run sent, a write whose outcome isn't known included. Absent on a kiff/agents
   * that doesn't count them: then an empty `done` doesn't prove that nothing was done.
   */
  sent?: number;
  /**
   * The run's count of its calls, by tool, from their record (kiff/agents#421): those that act and those KIFF refused,
   * reads included, each count left out at 0. What the owner reads as the count beside the taf's words, never the
   * model's numbers. Absent when the run counted nothing, or on a kiff/agents from before it.
   */
  tally?: Record<string, { sent?: number; held?: number; refused?: number; failed?: number; unknown?: number }>;
  requirements?: Requirement[];
  /** How many times kiff/agents resumed the run after it stopped while it worked (its sweeper's crash-resume); absent before any. */
  resumes?: number;
  cancel_requested?: boolean;
  /** This answer's message went into the run, which was at work already (RunAt.joins). */
  joined?: boolean;
  /** What the owner wrote to the run while it went (kiff/agents#102), each marked once the run took it. */
  /**
   * `key`: the dedup key it was written with, if any (kiff/agents keeps it), so tafs cloud can tell its own message
   * apart. `said`: the words the person typed in it, as RunAt.said has them.
   */
  steering?: Array<{ text: string; at: string; taken?: boolean; key?: string; said?: string }>;
  /** Who asked for it; none for a job's run. */
  requester?: Requester;
  /** The run opened its session: a requester's live chat had gone quiet, or none was asked for. */
  new_session?: boolean;
  /** The quiet chat a live message's new session follows on from (kiff/agents#727): its runs read that chat's last turns. */
  follows?: string;
  /**
   * Where its work stands when its status alone doesn't say (docs/reliability.md): "retrying", a run that stopped
   * while it worked and waits for restart `try` of `of` at `next_at`; "needs_you", one past its last, with `reason`.
   */
  state?: "retrying" | "needs_you";
  reason?: string;
  try?: number;
  of?: number;
  next_at?: string;
  created: string;
  updated: string;
}

/** One version of an agent's definition (kiff/tafs#107): any one can be live. */
export interface AgentVersion {
  n: number;
  /** What changed, in plain words. */
  note: string;
  /** Who made it: the owner's subject, or "setup". */
  by: string;
  /** Which kind of author that is: a person or an agent (Coach). */
  by_kind?: "person" | "agent";
  created: string;
  digest: string;
  live: boolean;
  /** The KIFF Card revisions this version needs live; empty: the agent's current Cards. */
  revisions?: string[];
  /** The KIFF draft whose confirmation brings those revisions, while it isn't confirmed. */
  draft?: string;
  /** The KIFF Cards it ran under, each at its revision when it went live (kiff/agents#142). */
  cards?: CardRevision[];
  /** Its trials that ended, oldest first (kiff/tafs#173). */
  trials?: TrialSummary[];
}

/** An agent's open trial of version n (kiff/tafs#173). */
export interface Trial {
  id: string;
  n: number;
  /** The KIFF draft trying as its Card. */
  draft: string;
  /** Its chat, which kiff/agents opens with the trial (kiff/agents#215). */
  session?: string;
  started: string;
  /** When the owner last wrote in it: unused for idle_days, it ends. */
  used: string;
  /** How many days unused end it, and when it ends if it stays unused: kiff/agents' own. */
  idle_days?: number;
  ends?: string;
}

/** What a version keeps of an ended trial. */
export interface TrialSummary {
  started: string;
  ended: string;
  why: "installed" | "back" | "idle";
  calls: number;
  held: number;
  refused: number;
}

/** One KIFF Card at one revision. */
export interface CardRevision {
  id: string;
  revision: number;
}

/** A switch to version n under way (kiff/agents#137): nothing of the agent runs until it ends. */
export interface Switching {
  n: number;
  /** The KIFF draft the switch waits for; on a plain one, only the one the version was made with. */
  draft?: string;
  /** Nothing has to be confirmed first, so it waits for nobody and ends by itself when left halfway. */
  plain?: boolean;
  at: string;
  /** Why it hasn't ended, in the reader's words: tafs cloud's, on the read of the versions. */
  words?: string;
}

/** The KIFF draft a switch still waits for, if any. */
export const waitsForDraft = (sw: Switching): string | undefined => (sw.plain ? undefined : sw.draft);

/** A switch as the apps are served it: each takes `draft` for a Card to confirm, so it's there only while one waits. */
export function servedSwitch(sw: Switching): Switching {
  const { draft: _made, ...rest } = sw;
  const waits = waitsForDraft(sw);
  return waits ? { ...rest, draft: waits } : rest;
}

/**
 * An agent's halt, or its account's, as kiff/agents keeps it: while
 * halted nothing of it runs, and nothing from before the halt ever does. `own` and `tenant` say
 * which halt holds. A halt answers how many runs it cancelled.
 */
export interface AgentsHalt {
  agent?: string;
  halted: boolean;
  own: boolean;
  tenant: boolean;
  halted_at?: string;
  /** When the agent's own halt and the account's were each last pressed: what a resume's hour is held against. */
  own_last_halted_at?: string;
  tenant_last_halted_at?: string;
  /** On a resume: whether that call ended the halt it names. */
  lifted?: boolean;
  stopped?: number;
  unstopped?: number;
}

/** An agent's versions, and the switch under way. */
export interface VersionState {
  versions: AgentVersion[];
  switching?: Switching;
}

/** What an overview says of an agent, by the names its `unread` gives them. */
export const OVERVIEW_PARTS = ["runs", "versions", "trial", "halt", "schedule", "firings", "last_job"] as const;

/**
 * One agent of an overview: what a list of agents is drawn from, each part as its own route answers it. A part that
 * couldn't be read isn't there and is named in `unread`. One that's missing and not named isn't there to read: no open
 * trial, no schedule with the agent's id, or no `last_job`, which is its schedule's newest run, said where `runs` is
 * full and holds none of the schedule's.
 */
export interface AgentOverview {
  runs?: Run[];
  versions?: AgentVersion[];
  trial?: Trial;
  halt?: AgentsHalt;
  schedule?: Schedule;
  firings?: Fired[];
  last_job?: Run;
  unread?: (typeof OVERVIEW_PARTS)[number][];
}

/** A trial write: what KIFF would decide, nothing sent (kiff/tafs#107). */
export interface TrialWrite {
  tool: string;
  title?: string;
  arguments: unknown;
  decision: "allowed" | "held" | "refused";
  reason?: string;
}

export interface Session {
  id: string;
  agent: string;
  /** A trial's is "trial" (kiff/tafs#107, #173), apart from the taf's runs and chats. */
  kind: "run" | "chat" | "trial";
  started: string;
  updated: string;
  expires?: string;
  /** Whose thread it is, as "member:<subject>" or "door:<id>"; none for a job's, or one from before owners. */
  owner?: string;
  /** Its owner put it away: it leaves their list, and a live message starts a new chat. */
  archived?: boolean;
  /** Held to what it was opened with (RunAt.only): a watch request's conversation, never one of the phone's chats. */
  only?: { skills?: boolean; tools?: string[] };
}

/** What claiming a draft's key answers. `connect` and `connections` are there only where its apps were to be connected: "answered" says what became of each. */
export interface TafDraftClaim {
  agent_id: string; waits_for_start?: boolean;
  connect?: "answered" | "none" | "refused" | "unread";
  connections?: Array<{ grant: string; app: string; status: "connected" | "changed" | "failed" }>;
}

/** Who asks for a run: a member of the account, by their KIFF subject, a door's sender, or an agent asking on its own. */
/** A draft the account's setup submitted, not claimed by a taf yet (`GET /drafts?claimed=false`). */
export interface UnclaimedDraft { draft_id: string; agent_id: string; name?: string; requester?: Requester }

export interface Requester {
  kind: "member" | "door" | "agent";
  id: string;
}

/**
 * Where a run goes: the named session, else the requester's live chat when `live`
 * (kiff/agents picks it), else a new session, the requester's.
 */
export interface RunAt {
  session?: string;
  /**
   * Skills loaded for a new session, "name@version" each, from the definition's own: kiff/agents keeps
   * them on the session and every turn's context carries their bodies after the instructions, in the
   * definition's order (the Coach skills design, §4). Ignored on a session that exists.
   */
  skills?: string[];
  /**
   * A new session held to what it was opened with (kiff/agents' session `only`): with `skills`, read_skill
   * reads only the session's own skills and none is added later; with `tools`, the model is offered only
   * those. The watch's request (docs/watch-ask.md). Ignored on a session that exists, as `skills` is.
   */
  only?: { skills?: boolean; tools?: string[] };
  requester?: Requester;
  live?: boolean;
  /** The account's run grant for a member's run: kiff/agents takes the requester from it. */
  grant?: string;
  /**
   * Files the person attached to this message, by id (kiff/tafs#209): theirs, uploaded and
   * not sent before. Only a person's own chat message carries any.
   */
  attachments?: string[];
  /**
   * The page the person had open as they wrote this message (kiff/agents' `aside`): the run reads it after their words,
   * fenced as data, for this message only, and kiff/agents keeps it on the run only until the run ends. Only a person's
   * own chat message carries one. `asideTools` are the only tools the run is offered while it reads it (`aside_tools`,
   * required with it: none is a turn that only answers).
   */
  aside?: string;
  asideTools?: readonly string[];
  /**
   * The person is the only one on the account, counted from KIFF's list (kiff/agents' `one_person`): their chat with a taf then hears what a
   * run nobody asked for held (a schedule's, a mail's). On a shared account, or where it can't be counted, it hears that it was done.
   */
  onePerson?: true;
  /**
   * The call id of a taf's own question that this message answers in the person's words (kiff/agents' `answers`):
   * the card the person's app drew above the line they typed, checked by tafs cloud as still waiting in the run this
   * message is sent to. kiff/agents takes the words as that card's answer only while it's the card that waits, and
   * otherwise refuses with 409 `card_not_waiting`, starting nothing.
   */
  answersCard?: string;
  /**
   * The words the person typed in this message, as the shared masker leaves them (kiff/agents' `said`): only a member's
   * own chat message carries them, never what tafs cloud adds to the input around them (Coach's lines, the reply's
   * language, skills, the page marker). kiff/agents counts a value a browser act types as the person's only when it's
   * in these words (the protect-the-job design, the provenance mark), so a message with none has no words that count.
   */
  said?: string;
  /**
   * The one address the person keeps for what they buy (approval.ts savedAddress), with their message to Coach alone
   * (kiff/agents' `deliver_to`): its draft tool writes it on a purchase drafted with none, and the model never reads it.
   */
  deliverTo?: CardAddress;
  /**
   * The request's name at its origin (a door message's id) and where it came from (docs/reliability.md): one key
   * starts one run, however often it's sent, and a second send gets the first run.
   */
  dedupKey?: string;
  source?: string;
  /**
   * The person's own message goes into their run at work in the chat, when there is one, instead of starting another
   * beside it (kiff/agents' `joins`). Sent only with a key: what the run did with the message is found by it.
   */
  joins?: true;
  /**
   * What the run may answer its request with (a door from another application's outcomes): kiff/agents gives the run
   * request_outcome, which accepts only these, and keeps the one it answered as the run's `outcome`.
   */
  outcomes?: string[];
  /**
   * A service turn in an existing session offered no tool at all, this run only (kiff/agents' `no_tools`): the turn
   * that says a pay's outcome in the chat the pay was made in, so it can never buy (payoutcome.ts).
   */
  noTools?: boolean;
}

/** KIFF's word on one of a run's checkout pays (AgentsAPI.payOf): no amount and no shop. */
export interface PayView {
  proposal: string;
  status: "sending" | "done" | "refused_by_tool" | "unknown";
  asked: boolean;
  /** A done pay's money: captured, only authorized, or not the payment approved (differs); absent for none of these. */
  money?: "captured" | "authorized" | "differs";
  /**
   * For a pay its case ended not bought, the step planque's pay task ended it at (a step's name from PAY_ENDED, never a
   * page's words); absent for none. payViewOf keeps it only on a refused pay and only from the list.
   */
  ended?: string;
  /**
   * What was paid, beside a captured pay (KIFF's word, passed on whole or not at all by kiff/agents): the amount in the
   * currency's smallest unit, its decimals, the currency and the shop's name as its order was drawn. payViewOf keeps it
   * only beside `money: "captured"`; paidLine says it, in the chat alone.
   */
  paid?: { amount: number; scale: number; currency: string; shop: string };
}

/** What a dedup key named in kiff/agents (runByKey). */
export interface KeyedRun {
  id: string;
  status: RunStatus;
  session_id: string;
  input_sha256: string;
  steered: boolean;
}

/** A file as a message records it (kiff/tafs#209): never its bytes. */
export interface AttachmentRef {
  id: string;
  kind: "image" | "pdf" | "text" | "word" | "excel";
  media_type: string;
  name: string;
  size: number;
}

/** A file the person attached, as kiff/agents shows it to them. */
export interface Attachment extends AttachmentRef {
  created: string;
  sent: boolean;
}

/** A file a taf's run delivered, as kiff/agents answers it: never its bytes. */
export interface DeliveredFile {
  id: string;
  /** The taf whose run delivered it, that run, and its chat when it had one. */
  taf: string;
  run: string;
  chat?: string;
  /** Set when a trial made it: nothing in it was done for real. */
  trial?: true;
  name: string;
  media_type: string;
  size: number;
  created: string;
  expires: string;
}

/** What a files list is narrowed to, and where its page starts (the last id of the page before). */
export interface FileQuery {
  taf?: string;
  run?: string;
  chat?: string;
  after?: string;
}

/**
 * Where kiff/agents runs new turns: `source` ("anthropic" or "bedrock"), `fallback` when a run may go elsewhere
 * instead, and `geo` when the source keeps to one place ("eu").
 */
export interface AISource { source: string; fallback?: string; geo?: string }

/** Where the app uploads a file's bytes: a PUT to url with headers, sent as given, until expires. */
export interface Upload {
  url: string;
  method: string;
  headers: Record<string, string>;
  expires: string;
}

/** What the app declares of a file before uploading it. */
export interface DeclaredFile {
  media_type: string;
  name: string;
  size: number;
  sha256: string;
}

/**
 * How tafs cloud reads or writes a person's content in kiff/agents: with the person named,
 * or, for what no person asked (a door's chat, Coach's checks, a job), as the service itself,
 * by name. kiff/agents refuses a call that says neither, so a missing person never means everyone.
 */
const AS_SERVICE = { as: "service" } as const;

/** How many agents one overview may name: kiff/agents' own bound. */
const OVERVIEW_AGENTS = 50;
/** How long that ask may take in all: kiff/agents ends its own reads after 5 seconds, and says what it couldn't read. */
const OVERVIEW_MS = 8_000;

/** The query that names the person, or says the service acts. */
function as(owner?: string): Record<string, string> {
  return owner ? { owner } : { ...AS_SERVICE };
}

/** A run's start body for where it goes. */
function runAt(at: RunAt): Record<string, unknown> {
  return {
    ...(at.session ? { session_id: at.session } : {}),
    ...(at.requester ? { requester: at.requester } : {}),
    ...(at.live && !at.session ? { chat: "live" } : {}),
    ...(at.grant ? { run_grant: at.grant } : {}),
    ...(at.attachments?.length ? { attachments: at.attachments } : {}),
    ...(at.aside ? { aside: at.aside, aside_tools: [...(at.asideTools ?? [])] } : {}),
    ...(at.said ? { said: at.said } : {}),
    ...(at.onePerson ? { one_person: true } : {}),
    ...(at.answersCard ? { answers: at.answersCard } : {}),
    ...(at.deliverTo ? { deliver_to: at.deliverTo } : {}),
    ...(at.dedupKey ? { dedup_key: at.dedupKey, ...(at.source ? { source: at.source } : {}), ...(at.joins ? { joins: true } : {}) } : {}),
    ...(at.outcomes?.length ? { outcomes: at.outcomes } : {}),
    // A new session's skills (the Coach skills design, way 1); a session that exists keeps its own.
    ...(at.skills?.length && !at.session ? { skills: at.skills } : {}),
    ...(at.only && !at.session ? { only: at.only } : {}),
    ...(at.noTools && at.session ? { no_tools: true } : {}),
  };
}

export interface SessionEvent {
  session: string;
  run: string;
  seq: number;
  time: string;
  /**
   * A kind the keep rules name, a `component` the agent showed (kiff/agents#91), or
   * a `call_ref`: what a call through KIFF acted on, kept like messages (kiff/tafs#167), or
   * `answered`: the owner's answer to a card, as data ({id, type, answer?, words?, wrote?, unanswered?}), or a
   * `called`: a call to a tool outside the agent and what came of it ({tool, input?, outcome, reason?}), kept
   * like messages after the run drops its results; reason is the result's words when it wasn't done, or
   * `taken_back`: a card the run took back ({id, type}), kept like an answer and never as one.
   */
  kind: EventKind | "component" | "call_ref" | "answered" | "called" | "taken_back";
  body: unknown;
}

export interface Note {
  agent: string;
  /** Whose note it is: none for a shared one, read by every run; else a requester's, as "member:<subject>". */
  scope?: string;
  name: string;
  text: string;
  updated: string;
}

export interface Schedule {
  tenant?: string;
  id: string;
  agent: string;
  /** Five-field cron, read in time_zone (IANA; empty is UTC). A schedule for one date has none, and kiff/agents leaves the field out. */
  cron?: string;
  time_zone?: string;
  input: string;
  enabled: boolean;
  /** The next firing, in UTC; absent when it's off. */
  next?: string;
  /** How it fires: cron (the default), once (at `at`) or monthly_last_day (at its cron's time). */
  kind?: "cron" | "once" | "monthly_last_day";
  /** When a once schedule fires, RFC 3339. */
  at?: string;
  /** A firing while the taf works: skipped (the default), or the latest kept waiting. */
  busy?: "skip" | "latest";
  /** Coming firings the owner skipped, by their due time. */
  skip?: string[];
  /**
   * The lists a firing reads first, each a check of a connected app, and one run only for what's new in any of them
   * (kiff/agents' docs/schedules.md). kiff/agents answers `checks`, and `check` beside it while there's exactly one.
   */
  checks?: Check[];
  /** The one list of a schedule that has one, as kiff/agents writes it beside `checks`, and as a schedule from before has it. */
  check?: Check;
  /** A one-off follow-up the taf set itself (its id starts "fu-"): once, within seven days, at most three waiting. */
  follow_up?: boolean;
  /**
   * Its firings in a row whose runs failed before doing any work (kiff/agents#363), whose check couldn't
   * read the app, or whose run stopped partway with what it was handed dropped: since the first's due
   * time, how many, and the last one's run and outcome (`failed_unworked`, `failed_check`,
   * `failed_unfinished`; absent from an older kiff/agents). kiff/agents keeps it, and ends it once a run
   * works.
   */
  failing?: { since: string; firings: number; run?: string; outcome?: string; last?: string };
  /**
   * The last firing that started no run because the account's tafs wait for credits (kiff/agents'
   * skipped_credits): its due time and KIFF's why. Unset once one of its runs starts.
   */
  waited?: { due: string; why: string };
  /**
   * The taf's hosted-browser connection (browser batch 2, kiff/agents#712): before a firing starts a run, kiff/agents asks
   * planque whether its saved sign-in still works, and a site that stopped holds the firing as `held_sign_in`. Set by tafs
   * cloud from the taf's connection, never by the taf.
   */
  sign_in?: { grant: string };
}

/** The ids kiff/agents takes: 1 to 128 letters, digits, '-', '_' or '.', never "." or "..". */
const ID = /^[A-Za-z0-9._-]{1,128}$/;

export class Agents {
  private readonly signer: SignatureV4;
  private readonly base: URL;

  constructor(private readonly cfg: AgentsConfig) {
    this.base = new URL(cfg.url);
    if (this.base.protocol !== "https:") throw new Error("kiff/agents is called over https");
    this.signer = new SignatureV4({ service: "lambda", region: cfg.region, credentials: cfg.credentials, sha256: Sha256 });
  }

  // Agents.

  putAgent(tenant: string, id: string, def: AgentDefinition): Promise<AgentDefinition> {
    return this.call("PUT", tenant, ["agents", id], def);
  }

  // Skills (kiff/agents#101).

  /**
   * Stores one version of a skill for the tenant: its SKILL.md as written. A version never changes: the
   * same content again is 200, other content 409 (the caller bumps the version).
   */
  putSkill(tenant: string, name: string, version: string, skillMD: string): Promise<unknown> {
    return this.call("PUT", tenant, ["skills", name, version], { skill_md: skillMD });
  }

  /**
   * Adds skills to a session mid-conversation (the Coach skills design, way 2): "name@version" each, from
   * the definition's own; they reach the context at the next turn, never a tool's answer. Adding one
   * twice changes nothing. Answers the session's skills in the order they hold.
   */
  async addSessionSkills(tenant: string, agent: string, session: string, add: string[]): Promise<string[]> {
    const r = await this.call<{ skills?: string[] }>("PUT", tenant, ["agents", agent, "sessions", session, "skills"], { add }, AS_SERVICE);
    return r.skills ?? [];
  }

  // Versions (kiff/tafs#107).

  /** The agent's versions, oldest first, and the switch under way, if any. */
  async versions(tenant: string, id: string): Promise<VersionState> {
    const r = await this.call<{ versions: AgentVersion[]; switching?: Switching }>("GET", tenant, ["agents", id, "versions"]);
    return { versions: r.versions, ...(r.switching ? { switching: r.switching } : {}) };
  }


  /**
   * Begins the switch to version n, waiting for `draft`'s confirmation: from
   * then on nothing of the agent runs (kiff/agents#137). 409 while a run of it
   * is going or waiting, or another switch is under way.
   */
  async beginSwitch(tenant: string, id: string, n: number, draft?: string): Promise<Switching> {
    return (await this.call<{ switching: Switching }>("POST", tenant, ["agents", id, "versions", String(n), "pending"], draft ? { draft } : {})).switching;
  }

  /**
   * Puts `draft` in place of the one the switch to version n under way waits
   * for, keeping its mark, so nothing of the agent runs in between (the
   * version's Cards drafted again, kiff/agents#150). 409 when it isn't
   * switching to n.
   */
  async replaceSwitchDraft(tenant: string, id: string, n: number, draft: string): Promise<Switching> {
    return (await this.call<{ switching: Switching }>("POST", tenant, ["agents", id, "versions", String(n), "pending"], { draft, replace: true })).switching;
  }

  /** Drops the switch under way; the live version stays. True when there was one. */
  async cancelSwitch(tenant: string, id: string): Promise<boolean> {
    return (await this.call<{ cancelled: boolean }>("DELETE", tenant, ["agents", id, "switching"])).cancelled;
  }

  /**
   * Stores the agent's next version (kiff/tafs#107): its definition, what
   * changed, who made it, and the KIFF draft revising its Cards, if any.
   * What's live doesn't change. Returns its number.
   */
  async createVersion(tenant: string, id: string, v: { definition: AgentDefinition; note: string; by: string; by_kind?: "person" | "agent"; draft?: string }): Promise<number> {
    return (await this.call<{ n: number }>("POST", tenant, ["agents", id, "versions"], v)).n;
  }

  /** One version, with its definition (kiff/agents#141). */
  async getVersion(tenant: string, id: string, n: number): Promise<{ version: AgentVersion; definition: AgentDefinition }> {
    return this.call("GET", tenant, ["agents", id, "versions", String(n)]);
  }

  /**
   * Whether the agent has a read named tool for a schedule's check, from the list a firing reads with (kiff/agents'
   * check-tool), without making the read: {has: true}, or {checked: false} when the list couldn't be read. A read it surely
   * hasn't is a 409 AgentsError whose code is no_tool or not_a_read.
   */
  async checkTool(tenant: string, id: string, tool: string): Promise<{ tool: string; has?: true; checked?: false }> {
    return this.call("POST", tenant, ["agents", id, "check-tool"], { tool });
  }

  /**
   * Makes one read of the agent's now, through its own Card and without the model (check-tool with `look`): whether its app
   * answers, never what. The same 409 as checkTool for a read it surely hasn't.
   */
  async look(tenant: string, id: string, look: Look): Promise<Looked> {
    return this.call("POST", tenant, ["agents", id, "check-tool"], { tool: look.tool, look: true, ...(look.arguments ? { arguments: look.arguments } : {}),
      ...(look.cursor ? { cursor: look.cursor, ...(look.items ? { items: look.items } : {}) } : {}) });
  }

  /** Makes version n live, forward or back, recording the KIFF Cards it runs under, if given. */
  async switchVersion(tenant: string, id: string, n: number, cards?: CardRevision[]): Promise<void> {
    await this.call("POST", tenant, ["agents", id, "versions", String(n), "live"], cards?.length ? { cards } : {});
  }

  /**
   * Starts a trial of version n: a run whose writes KIFF decides without sending, `requester`'s own, so who may read it
   * follows them. A person's trial takes their run grant (`grant`), as their run does: kiff/agents names the requester from it.
   */
  async startTrial(tenant: string, id: string, n: number, input: string, notify?: Notify, requester?: Requester, grant?: string): Promise<Run> {
    return (await this.call<{ run: Run }>("POST", tenant, ["agents", id, "versions", String(n), "trial"], { input, ...(notify ? { notify } : {}), ...(requester ? { requester } : {}), ...(grant ? { run_grant: grant } : {}) })).run;
  }

  /** A trial so far: the run, and what KIFF decided for each write. */
  async trial(tenant: string, id: string, run: string): Promise<{ run: Run; writes: TrialWrite[] }> {
    return this.call("GET", tenant, ["agents", id, "trials", run], undefined, { ...AS_SERVICE });
  }

  // The open trial (kiff/tafs#173): one chat with a version, under its trial Card.

  /** Opens the trial of version n under `draft`, the KIFF draft trying as its Card, as `requester`'s own. 409 while another is open. */
  async openTrial(tenant: string, id: string, n: number, draft: string, requester?: Requester): Promise<Trial> {
    return (await this.call<{ trial: Trial }>("PUT", tenant, ["agents", id, "trial"], { n, draft, ...(requester ? { requester } : {}) })).trial;
  }

  /** The agent's open trial; undefined when it has none. */
  async openedTrial(tenant: string, id: string): Promise<Trial | undefined> {
    return (await this.call<{ trial: Trial }>("GET", tenant, ["agents", id, "trial"]).catch(notFound))?.trial;
  }

  /** One message to the trial, from `requester` with their run grant: a turn of version n in the trial's chat, in the background. */
  async trialMessage(tenant: string, id: string, input: string, requester?: Requester, grant?: string): Promise<{ run: Run; trial: Trial }> {
    return this.call("POST", tenant, ["agents", id, "trial", "messages"], { input, ...(requester ? { requester } : {}), ...(grant ? { run_grant: grant } : {}) });
  }

  /** Ends the trial with KIFF's counts: its chat is deleted, and its version keeps one line. */
  async endTrial(tenant: string, id: string, why: "installed" | "back", counts: { calls: number; held: number; refused: number }): Promise<TrialSummary> {
    // Only the counts: KIFF's trial also carries its status, which kiff/agents refuses.
    const { calls, held, refused } = counts;
    return (await this.call<{ ended: TrialSummary }>("DELETE", tenant, ["agents", id, "trial"], { why, calls, held, refused })).ended;
  }

  /** The agent's definition; undefined when the tenant has none of that id. */
  async getAgent(tenant: string, id: string): Promise<AgentDefinition | undefined> {
    return this.call<AgentDefinition>("GET", tenant, ["agents", id]).catch(notFound);
  }

  /** Removes the agent and everything kept for it, its held calls withdrawn first. Already gone counts as done. */
  async deleteAgent(tenant: string, id: string): Promise<void> {
    await this.call("DELETE", tenant, ["agents", id]).catch(notFound);
  }

  /**
   * Erases everything kiff/agents keeps for the account, when its owner
   * deletes it (kiff/tafs#185): every agent as deleteAgent removes it, the
   * account's own halt and skills, its sealing key and its drafts' records.
   * Safe to repeat.
   */
  async eraseTenant(tenant: string): Promise<void> {
    await this.call("DELETE", tenant, ["tenant"]);
  }

  // The tafs' KIFF keys, once kiff/agents keeps them (sealed in its own store).

  /**
   * Keeps the taf's KIFF key with kiff/agents, replacing one kept before (PUT
   * /tenant/keys/kiff/<taf>, the key alone in the body). false: kiff/agents
   * keeps no keys yet (404), and the caller keeps it as before.
   */
  async putKey(tenant: string, tafID: string, key: string): Promise<boolean> {
    return keptByAgents(this.call("PUT", tenant, ["tenant", "keys", "kiff", tafID], { key }));
  }

  /**
   * Removes the taf's KIFF key for good, wherever kiff/agents keeps it
   * (DELETE /tenant/keys/kiff/<taf>). false: kiff/agents keeps no keys yet
   * (404), and the caller removes it as before.
   */
  async removeKey(tenant: string, tafID: string): Promise<boolean> {
    return keptByAgents(this.call("DELETE", tenant, ["tenant", "keys", "kiff", tafID]));
  }

  // Each tenant's KIFF alert secret, once kiff/agents keeps it (sealed in its own table).

  /**
   * Keeps the tenant's alert secret with kiff/agents, replacing one kept before (PUT /tenant/alert-secret, the secret
   * alone in the body). false: kiff/agents keeps none yet (404), and the caller keeps it as before. The account's
   * erase (DELETE /tenant) removes it.
   */
  async putAlertSecret(tenant: string, secret: string): Promise<boolean> {
    return keptByAgents(this.call("PUT", tenant, ["tenant", "alert-secret"], { secret }));
  }

  // A person's data download (kiff/agents' exports, work#554): one per person, readable only by them, kept 24 hours.

  /** An export's upload, presigned for exactly this zip's size and SHA-256; a new one removes the person's earlier one. */
  createExport(tenant: string, subject: string, file: { size: number; sha256: string; asked: string }): Promise<{ export: { id: string }; upload: { url: string; method?: string; headers?: Record<string, string> } }> {
    return this.call("POST", tenant, ["exports"], file, { by: `member:${subject}` });
  }

  /** A minute's URL to the person's own export (`url_expires`, when it ends); kiff/agents answers no one else, and 409 not_ready before its bytes. */
  exportDownload(tenant: string, subject: string, id: string): Promise<{ url: string; url_expires?: string }> {
    return this.call("GET", tenant, ["exports", id, "download"], undefined, { by: `member:${subject}` });
  }

  // Attachments (kiff/tafs#209).

  /**
   * A file the person will attach to a message in their chat with the agent: kiff/agents
   * checks its type and size and answers an upload for exactly it. Over a limit is 400,
   * saying which.
   */
  async createAttachment(tenant: string, agent: string, owner: string, file: DeclaredFile): Promise<{ attachment: Attachment; upload: Upload }> {
    return this.call("POST", tenant, ["agents", agent, "attachments"], file, { owner });
  }

  /** A file the person attached, with a download URL for a minute: only theirs; another's is 404. */
  async readAttachment(tenant: string, agent: string, owner: string, id: string): Promise<Attachment & { url: string; url_expires: string }> {
    return this.call("GET", tenant, ["agents", agent, "attachments", id], undefined, { owner });
  }

  // Files tafs' runs deliver (kiff/agents' deliver_file): the account's, kept 30 days.

  /** The account's delivered files, newest first, 100 a page, narrowed to one taf, run or chat. */
  async listFiles(tenant: string, q: FileQuery): Promise<{ files: DeliveredFile[]; next?: string }> {
    const query: Record<string, string> = {};
    for (const [k, v] of Object.entries(q)) if (v) query[k] = v;
    return this.call("GET", tenant, ["files"], undefined, query);
  }

  /** One file and its preview, as plain text, for member (logged by kiff/agents); another account's is 404. */
  async readDeliveredFile(tenant: string, id: string, member: string): Promise<DeliveredFile & { preview: string; preview_truncated: boolean }> {
    return this.call("GET", tenant, ["files", id], undefined, { by: member });
  }

  /** A URL to one file's bytes for a minute, served as an attachment of its checked type. */
  async downloadDeliveredFile(tenant: string, id: string, member: string): Promise<DeliveredFile & { url: string; url_expires: string }> {
    return this.call("GET", tenant, ["files", id, "download"], undefined, { by: member });
  }

  /** Removes one file for everyone on the account, its bytes at once; kiff/agents logs who. */
  async deleteDeliveredFile(tenant: string, id: string, member: string): Promise<void> {
    return this.call("DELETE", tenant, ["files", id], undefined, { by: member });
  }

  // Runs.

  /**
   * Starts a run of the agent in the background, where `at` says.
   * With `ai`, a chat counted toward the period's AI fair use, refused (409) past its bound.
   * A requester past their flood guard is 429.
   */
  startRun(tenant: string, agent: string, input: string, at: RunAt = {}, ai?: AIBound, notify?: Notify): Promise<Run> {
    return this.call("POST", tenant, ["agents", agent, "runs"], {
      input, ...runAt(at), ...(ai ? { ai } : {}), ...(notify ? { notify } : {}), background: true,
    }, at.requester || at.grant ? undefined : { ...AS_SERVICE });
  }

  /**
   * Writes a voice call's turns in the person's chat as `spoken_turn` events, and starts no run: in the chat `at.session`
   * names, else the person's live chat as a run would take it (a new one when none is live). Answers the chat written to.
   * Only the person's own chat, with their run grant when KIFF gave one, as a run's start.
   */
  appendTurns(tenant: string, agent: string, turns: ReadonlyArray<{ by: "person" | "voice"; text: string; at: string }>, at: RunAt): Promise<{ session: string }> {
    return this.call("POST", tenant, ["agents", agent, "turns"], {
      turns, ...(at.session ? { session_id: at.session } : { chat: "live" }),
      ...(at.requester ? { requester: at.requester } : {}), ...(at.grant ? { run_grant: at.grant } : {}),
    });
  }

  /**
   * The agent's runs, newest first, without their paused turn; `active`, only
   * the ones not ended: what it is doing and waiting on (kiff/tafs#206).
   */
  async runs(tenant: string, agent: string, active = false, limit = 20): Promise<Run[]> {
    const out = await this.call<{ runs: Run[] }>("GET", tenant, ["agents", agent, "runs"], undefined, { limit: String(limit), ...(active ? { active: "true" } : {}), ...AS_SERVICE });
    return out.runs;
  }

  /**
   * What a list of agents is drawn from, for all of them in one ask (GET /overview), by agent: each one's last `runs`, its
   * versions, open trial, halt, schedule and last `firings`. kiff/agents takes OVERVIEW_AGENTS at a time and names those
   * that didn't fit in an answer (`rest`), which are asked for again. Each agent named has its entry: one that no answer
   * held, or whose ask failed or came later than OVERVIEW_MS, has every part unread, so it's never drawn as an agent with
   * nothing.
   */
  async overview(tenant: string, agents: string[], limits: { runs: number; firings: number; ms?: number }): Promise<Map<string, AgentOverview>> {
    const found = new Map<string, AgentOverview>();
    let over = false;
    const ask = async (asked: string[]): Promise<void> => {
      while (asked.length && !over) {
        const out: { agents: (AgentOverview & { agent: string })[]; rest?: string[] } = await this.call("GET", tenant, ["overview"], undefined,
          { agents: asked.join(","), runs: String(limits.runs), firings: String(limits.firings), ...AS_SERVICE });
        if (over) return;
        for (const { agent, ...said } of out.agents) found.set(agent, said);
        const rest = out.rest ?? [];
        // An answer always holds one agent more, so what's left gets shorter: one that doesn't would be asked for ever.
        if (rest.length >= asked.length) throw new AgentsError(502, "an overview that holds nobody");
        asked = rest;
      }
    };
    const batches: string[][] = [];
    for (let i = 0; i < agents.length; i += OVERVIEW_AGENTS) batches.push(agents.slice(i, i + OVERVIEW_AGENTS));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new AgentsError(504, "an overview that came late")), limits.ms ?? OVERVIEW_MS); });
    await Promise.all(batches.map((b) => Promise.race([ask(b), late]).catch((err: unknown) => {
      console.error(JSON.stringify({ event: "overview_not_read", tenant, agents: b.length, status: err instanceof AgentsError ? err.status : 0 }));
    })));
    clearTimeout(timer);
    over = true;
    for (const a of agents) if (!found.has(a)) found.set(a, { unread: [...OVERVIEW_PARTS] });
    return found;
  }

  /**
   * The account's PAUSED runs across its agents, newest first, from kiff/agents' per-tenant paused list (GET
   * /runs/paused), read to its end: one read for nearly every account, and one more while an answer says `next`. `tool`
   * keeps the runs waiting on a call of that tool. A read that fails fails the whole list, never a part of it.
   */
  async pausedRuns(tenant: string, tool?: string): Promise<PausedRuns> {
    const runs: Run[] = [];
    let after: string | undefined;
    for (let page = 0; page < PAUSED_PAGES; page++) {
      const out: { runs: Run[]; next?: string } = await this.call("GET", tenant, ["runs", "paused"], undefined, { limit: "100", ...(tool ? { tool } : {}), ...(after ? { after } : {}), ...AS_SERVICE });
      runs.push(...out.runs);
      if (!out.next) return { runs, whole: true };
      after = out.next;
    }
    console.warn(JSON.stringify({ event: "paused_runs_cut", tenant, read: runs.length }));
    return { runs, whole: false };
  }

  /**
   * Starts a run in the foreground and reads its stream (server-sent events):
   * the run first, what the agent does as it does it, then where it stopped.
   * A refusal before the stream begins throws, as `startRun` does. The run is
   * kiff/agents' invocation's, not this reader's: stopping reading stops none of it.
   */
  async *streamRun(tenant: string, agent: string, input: string, at: RunAt = {}, ai?: AIBound, notify?: Notify): AsyncGenerator<RunStreamEvent> {
    const res = await this.send("POST", tenant, ["agents", agent, "runs"], { input, ...runAt(at), ...(ai ? { ai } : {}), ...(notify ? { notify } : {}) },
      at.requester || at.grant ? undefined : { ...AS_SERVICE }, "text/event-stream");
    if (!res.ok) throw await failure(res);
    if (!res.body) throw new AgentsError(502, "kiff/agents answered with no stream");
    yield* readEvents(res.body);
  }

  /**
   * Picks a run's stream back up (kiff/tafs#285): its recorded events after `after`, then the
   * rest as the run goes, until it stops. Only the requester's own run: another's is 404.
   */
  async *resumeRun(tenant: string, agent: string, run: string, after: number, requester: string): AsyncGenerator<RunStreamEvent> {
    const res = await this.send("POST", tenant, ["agents", agent, "runs", run, "resume"], undefined,
      { after: String(after), requester }, "text/event-stream");
    if (!res.ok) throw await failure(res);
    if (!res.body) throw new AgentsError(502, "kiff/agents answered with no stream");
    yield* readEvents(res.body);
  }

  /** What the account's counted chats cost the model in the period, in micro US dollars (kiff/tafs#193). */
  async aiSpent(tenant: string, period: string): Promise<number> {
    const p = await this.call<{ spent_micro_usd?: number }>("GET", tenant, ["usage", "ai"], undefined, { period });
    return p.spent_micro_usd ?? 0;
  }

  /**
   * What a dedup key already named (GET /agents/{id}/runs/by-key): the run it started, or the run a message
   * under it was steered into (`steered`), with the hex SHA-256 of the message under it (`input_sha256`: the
   * run's input, or the steered text). Undefined when the key named nothing for this reader (404); any other
   * failure throws, and is never taken as a key unused.
   */
  async runByKey(tenant: string, agent: string, key: string, requester: string): Promise<KeyedRun | undefined> {
    try {
      return await this.call<KeyedRun>("GET", tenant, ["agents", agent, "runs", "by-key"], undefined, { dedup_key: key, requester });
    } catch (err) {
      if (err instanceof AgentsError && err.status === 404) return undefined;
      throw err;
    }
  }

  /** A run, read as the service: tafs cloud checks whose it is before showing what it said. */
  getRun(tenant: string, agent: string, run: string): Promise<Run> {
    return this.call("GET", tenant, ["agents", agent, "runs", run], undefined, { ...AS_SERVICE });
  }

  /**
   * KIFF's word on a checkout pay the run made (kiff/agents' GET …/runs/{run}/pays/{proposal}), read with the agent's
   * own key: its status as KIFF's purchase case reads it, whether KIFF asked the owner, and a done pay's money. Undefined
   * when it's none of the run's pays, or KIFF has no such pay (a 404); any other failure throws.
   */
  async payOf(tenant: string, agent: string, run: string, proposal: string): Promise<PayView | undefined> {
    try {
      return await this.call<PayView>("GET", tenant, ["agents", agent, "runs", run, "pays", proposal], undefined, { ...AS_SERVICE });
    } catch (err) {
      if (err instanceof AgentsError && err.status === 404) return undefined;
      throw err;
    }
  }

  /**
   * Steers a run that hasn't ended (kiff/agents#102): the owner's message, taken at
   * the run's next checkpoint. A run that ended, or was asked to stop, is 409.
   * With `requester`, only their own run, counted toward their flood guard (429);
   * without, tafs cloud itself writes. With `dedupKey`, the app's one message: sent again,
   * kiff/agents takes it once, and another text under the same key is 409 `dedup_key_conflict`. With `said`, the words
   * the person typed in it as the masker leaves them (RunAt's `said`): sent only with a requester.
   */
  steerRun(tenant: string, agent: string, run: string, text: string, requester?: Requester, dedupKey?: string, said?: string): Promise<Run> {
    return this.call("POST", tenant, ["agents", agent, "runs", run, "messages"], {
      text, ...(requester ? { requester } : {}), ...(dedupKey ? { dedup_key: dedupKey } : {}), ...(said && requester ? { said } : {}),
    }, requester ? undefined : { ...AS_SERVICE });
  }

  /**
   * Answers a card the run waits on, as data (kiff/agents' cards wait for their answer):
   * checked against the card there, and the run goes on in the background once nothing
   * else holds it. Only the person whose run it is answers: 404 for another's, 409 for a
   * card that doesn't wait (answered, stopped waiting, or the run went on), 400 for an
   * answer the card doesn't take. A taf's question (`ask_owner`) names the chat it's answered from (`session`): 409
   * `other_session` from any chat but its run's.
   */
  answerCard(tenant: string, agent: string, run: string, card: string, answer: unknown, requester: Requester, session?: string): Promise<Run> {
    return this.call("POST", tenant, ["agents", agent, "runs", run, "cards", card, "answer"], { answer, requester, background: true, ...(session ? { session_id: session } : {}) });
  }

  /**
   * Answers a `result` card in tafs cloud's own name (`answered_by`), never the
   * person's: what came of handing the owner over to the taf, `{taf_id}`,
   * `{version}` or `{failed}`. A result takes it, and so does an approval that holds
   * its taf whole, whose yes made it: there `by_colleague` says that somebody other
   * than the run's own person gave that yes. Only tafs cloud sends it; a person's
   * answer never carries it. The run goes on in the background.
   */
  answerResult(tenant: string, agent: string, run: string, card: string, outcome: ResultOutcome): Promise<Run> {
    return this.call("POST", tenant, ["agents", agent, "runs", run, "cards", card, "answer"], { answer: outcome, answered_by: ANSWERED_BY, background: true });
  }

  /**
   * Answers, with the vendor's event, a sent call the paused run waits on because its
   * outcome comes later (`requirements[].kind: "event"`): the event's payload is the call's
   * result, and the run goes on in the background. tafs cloud matched the event to the run
   * by (tenant, grant, event, key); no person answers it. 409 `wait_not_open` once the wait
   * is answered, ran out, or the run went on.
   */
  answerWait(tenant: string, agent: string, run: string, call: string, payload: unknown): Promise<Run> {
    return this.call("POST", tenant, ["agents", agent, "runs", run, "waits", call, "answer"], { payload, background: true });
  }

  /**
   * What the person who asked for the run may do now, as KIFF says, asked afresh with
   * the run's agent key: `cards_manage` only when KIFF said it. 409 `no_requester` for
   * a run no person asked for, 502 `kiff_unanswered` when KIFF didn't answer.
   */
  requesterAccess(tenant: string, agent: string, run: string): Promise<{ requester: Requester; use: boolean; cards_manage?: boolean }> {
    return this.call("GET", tenant, ["agents", agent, "runs", run, "requester", "access"]);
  }

  /**
   * Continues a paused run whose held calls KIFF has resolved, in the background
   * (202). One that isn't paused, or still waits for KIFF, is 409: the sweep or
   * another continue has it.
   */
  continueRun(tenant: string, agent: string, run: string): Promise<Run> {
    return this.call("POST", tenant, ["agents", agent, "runs", run, "continue"], { background: true }, { ...AS_SERVICE });
  }

  /**
   * Continues, in the background, the run that paused on the held call KIFF
   * names `exception`, once KIFF has answered it (kiff/tafs#206): kiff/agents
   * asks KIFF itself, so this only has the run go on sooner. 409 while KIFF
   * still holds a call of the run, or once it went on; 404 when no run of the
   * agent paused on that call.
   */
  continueHeld(tenant: string, agent: string, exception: string): Promise<Run> {
    return this.call("POST", tenant, ["agents", agent, "holds", exception, "continue"], { background: true }, { ...AS_SERVICE });
  }

  /**
   * Cancels a run; a paused one has its held calls withdrawn in KIFF first. With
   * `requester`, only their own run; without, tafs cloud itself stops it.
   */
  cancelRun(tenant: string, agent: string, run: string, requester?: Requester): Promise<Run> {
    return this.call("POST", tenant, ["agents", agent, "runs", run, "cancel"], requester ? { requester } : undefined, requester ? undefined : { ...AS_SERVICE });
  }

  /**
   * Claims the key of a taf's draft that the setup agent submitted (kiff/agents#94):
   * kiff/agents takes it from KIFF with the claim secret it keeps sealed, and writes it
   * under keyRef, where the taf's definition will name it. The key never comes here.
   * The same keyRef again answers the same; another is 409. `waits_for_start` is the mark the person signed on the
   * draft (kiff/cloud): the taf is made, and does no real work until their Start. A kiff/agents from before it says none.
   *
   * With `connect`, the apps that the draft's one approval names are connected too, by the key just claimed, and the answer says
   * what became of each. The claim stands whatever came of them: sent again under the same key, it asks for them again.
   */
  claimTafDraft(tenant: string, draftID: string, keyRef: string, connect?: boolean): Promise<TafDraftClaim> {
    return this.call("POST", tenant, ["drafts", draftID, "claim"], { key_ref: keyRef, ...(connect ? { connect: true } : {}) });
  }

  /**
   * The drafts the account's setup submitted whose key no taf has claimed yet, each with its agent, the name Coach gave
   * it and who the setup ran for. A Card approved for one of them acts with no taf made, so Home lists it as being set up
   * even when the chat never showed its result. A kiff/agents without this route answers none (404), as before.
   */
  async unclaimedDrafts(tenant: string): Promise<UnclaimedDraft[]> {
    try {
      const out = await this.call<{ drafts?: Array<UnclaimedDraft & { claimed?: unknown }> }>("GET", tenant, ["drafts"], undefined, { claimed: "false" });
      // A draft the answer marks claimed is a taf already made, whatever kiff/agents did with the query: never listed.
      return (out.drafts ?? []).filter((d) => typeof d?.draft_id === "string" && typeof d?.agent_id === "string" && d.claimed !== true)
        .map(({ claimed: _claimed, ...d }) => d);
    } catch (err) {
      if (err instanceof AgentsError && err.status === 404) return [];
      throw err;
    }
  }

  /** The agent a draft submitted by the account's setup names, and whether its key is claimed, claiming nothing (404: none). */
  tafDraft(tenant: string, draftID: string): Promise<{ agent_id: string; claimed: boolean }> {
    return this.call("GET", tenant, ["drafts", draftID]);
  }

  // Sessions and memory.

  /** The agent's sessions, newest first: with `owner`, theirs and the taf's jobs'; without, as the service. */
  /** With `ownOnly`, the owner's sessions alone, not the taf's jobs' too: what a person's export reads. */
  async sessions(tenant: string, agent: string, limit = 20, owner?: string, ownOnly = false): Promise<Session[]> {
    const out = await this.call<{ sessions: Session[] }>("GET", tenant, ["sessions"], undefined,
      { agent_id: agent, limit: String(limit), ...as(owner), ...(ownOnly ? { own_only: "true" } : {}) });
    return out.sessions;
  }

  /** A session and its events still kept, in order: read as `owner`, or as the service. */
  session(tenant: string, id: string, owner?: string): Promise<{ session: Session; events: SessionEvent[] }> {
    return this.call("GET", tenant, ["sessions", id], undefined, as(owner));
  }

  /** Archives a session, or puts it back: with `owner`, only one that is theirs. */
  async archive(tenant: string, id: string, archived: boolean, owner?: string): Promise<Session> {
    const out = await this.call<{ session: Session }>("POST", tenant, ["sessions", id, archived ? "archive" : "unarchive"], undefined, as(owner));
    return out.session;
  }

  /**
   * Deletes a session for good, its files first, then its events and the session itself: with `owner`, only one that is
   * exactly theirs (a job's thread, or another person's, answers 404). Its runs' records and the usage they counted stay.
   */
  async deleteSession(tenant: string, id: string, owner: string): Promise<void> {
    await this.call("DELETE", tenant, ["sessions", id], undefined, as(owner));
  }

  /** The agent's notes: with `owner`, the shared ones and that person's own; without, every note, as the service. */
  async memories(tenant: string, agent: string, owner?: string): Promise<Note[]> {
    return (await this.call<{ memories: Note[] }>("GET", tenant, ["agents", agent, "memories"], undefined, as(owner))).memories;
  }

  /** Forgets a note: with `scope`, that requester's own, as them; without, the shared one of that name, as the service. Already gone counts as done. */
  async forget(tenant: string, agent: string, name: string, scope?: string): Promise<void> {
    if (!name || name === "." || name === "..") throw new AgentsError(404, "no such note");
    await this.call("DELETE", tenant, ["agents", agent, "memories", { text: name }], undefined, scope ? { scope, owner: scope } : { ...AS_SERVICE }).catch(notFound);
  }

  // Halts. No agent is the account itself.

  /** Halts the agent, or with none the whole account; its active runs are cancelled. */
  halt(tenant: string, agent?: string): Promise<AgentsHalt> {
    return this.call("POST", tenant, agent ? ["agents", agent, "halt"] : ["halt"]);
  }

  /**
   * Ends the agent's halt, or the account's; what came before it still never runs. With `before`, only one last pressed
   * earlier than that hour, checked as it's lifted: a halt pressed since stands.
   */
  resume(tenant: string, agent?: string, before?: string): Promise<AgentsHalt> {
    return this.call("POST", tenant, agent ? ["agents", agent, "resume"] : ["resume"], before ? { before } : undefined);
  }

  /** The agent's halt over its account's, or the account's own. */
  halted(tenant: string, agent?: string): Promise<AgentsHalt> {
    return this.call("GET", tenant, agent ? ["agents", agent, "halt"] : ["halt"]);
  }

  /** Where new runs' turns go, as kiff/agents is configured (its `GET /ai/source`): for the AI consent's "Right now" line. */
  aiSource(tenant: string): Promise<AISource> {
    return this.call("GET", tenant, ["ai", "source"]);
  }

  // Schedules.

  createSchedule(tenant: string, s: Schedule): Promise<Schedule> {
    return this.call("POST", tenant, ["schedules"], writable(s));
  }

  /** The schedule; undefined when the tenant has none of that id. */
  async getSchedule(tenant: string, id: string): Promise<Schedule | undefined> {
    return this.call<Schedule>("GET", tenant, ["schedules", id]).catch(notFound);
  }

  /** Replaces the schedule; a schedule as read (with its `next`) can be sent back as it is. */
  updateSchedule(tenant: string, s: Schedule): Promise<Schedule> {
    return this.call("PUT", tenant, ["schedules", s.id], writable(s));
  }

  /** The agent's schedules, its follow-ups among them. */
  /** The account's schedules: one taf's, or every one when no agent is named. */
  async listSchedules(tenant: string, agent?: string): Promise<Schedule[]> {
    return (await this.call<{ schedules: Schedule[] }>("GET", tenant, ["schedules"], undefined, agent ? { agent_id: agent } : undefined)).schedules;
  }

  deleteSchedule(tenant: string, id: string): Promise<void> {
    return this.call("DELETE", tenant, ["schedules", id]);
  }

  switchSchedule(tenant: string, id: string, on: boolean): Promise<Schedule> {
    return this.call("POST", tenant, ["schedules", id, on ? "enable" : "disable"]);
  }

  /**
   * Fires the schedule now, by hand (`POST /schedules/{id}/trigger`): a background run of its agent. A schedule
   * with a check reads the app first, and one that finds nothing (`quiet`) starts no run: the answer then has no
   * session. `key` names the firing: asked again with it, the answer is the run it started. `notify` has the run's end
   * told to tafs cloud (`/v1/runs/ended`), as a run started with it. A kiff/agents from before them reads no body.
   */
  trigger(tenant: string, id: string, how?: Firing): Promise<Partial<Run> & { outcome?: string }> {
    return this.call("POST", tenant, ["schedules", id, "trigger"], how);
  }

  /** The runs the schedule started, newest first. */
  async scheduleRuns(tenant: string, id: string, limit = 20): Promise<Run[]> {
    return (await this.call<{ runs: Run[] }>("GET", tenant, ["schedules", id, "runs"], undefined, { limit: String(limit), ...AS_SERVICE })).runs;
  }

  /** The schedule's firings, newest first: each one run, or skipped as missed or busy. */
  async scheduleFirings(tenant: string, id: string, limit = 20): Promise<Fired[]> {
    return (await this.call<{ firings: Fired[] | null }>("GET", tenant, ["schedules", id, "firings"], undefined, { limit: String(limit), ...AS_SERVICE })).firings ?? [];
  }

  /**
   * One signed request. Each path segment is an id, checked, so a value from
   * a route (a taf's id) can't reach another path; or free text (a note's
   * name), escaped into one segment.
   */
  private async call<T>(method: string, tenant: string, segments: Array<string | { text: string }>, body?: unknown, query?: Record<string, string>,
    extra?: Record<string, string>): Promise<T> {
    const res = await this.send(method, tenant, segments, body, query, "application/json", extra);
    if (res.status === 204) return undefined as T;
    if (!res.ok) throw await failure(res);
    const text = await res.text();
    try { return (text ? JSON.parse(text) : undefined) as T; } catch { return undefined as T; }
  }

  /** One request, signed with this function's role. */
  private async send(method: string, tenant: string, segments: Array<string | { text: string }>, body?: unknown, query?: Record<string, string>,
    accept = "application/json", extra?: Record<string, string>): Promise<Response> {
    if (!tenant) throw new AgentsError(401, "no KIFF account to call kiff/agents for");
    const path: string[] = [];
    for (const seg of segments) {
      if (typeof seg !== "string") { path.push(encodeURIComponent(seg.text)); continue; }
      if (!ID.test(seg) || seg === "." || seg === "..") throw new AgentsError(404, "not found");
      path.push(seg);
    }
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const headers: Record<string, string> = { ...extra, host: this.base.host, accept, "kiff-tenant": tenant };
    if (payload !== undefined) headers["content-type"] = "application/json";
    const signed = await this.signer.sign(
      {
        method,
        protocol: "https:",
        hostname: this.base.hostname,
        // The signer escapes it once more: a function URL's canonical path is escaped twice.
        path: "/" + path.join("/"),
        headers,
        ...(query ? { query } : {}),
        ...(payload !== undefined ? { body: payload } : {}),
      },
      { signingDate: this.cfg.now?.() ?? new Date() },
    );
    const url = new URL("/" + path.join("/"), this.base);
    for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v);
    // fetch sets Host itself, from the URL; it is signed with the same value.
    const { host: _host, ...signedHeaders } = signed.headers;
    return (this.cfg.fetch ?? fetch)(url, { method, headers: signedHeaders, ...(payload !== undefined ? { body: payload } : {}) });
  }
}

/** true once the call is done; false when kiff/agents has no such route (404): it keeps no keys yet. */
async function keptByAgents(call: Promise<unknown>): Promise<boolean> {
  try {
    await call;
    return true;
  } catch (err) {
    if (err instanceof AgentsError && err.status === 404) return false;
    throw err;
  }
}

/** kiff/agents' refusal, as an error with its status and words. */
async function failure(res: Response): Promise<AgentsError> {
  const text = await res.text().catch(() => "");
  let code: unknown;
  let msg: unknown;
  let blocking: unknown;
  let running: unknown;
  try { ({ error: code, message: msg, blocking, running } = JSON.parse(text) as { error?: unknown; message?: unknown; blocking?: unknown; running?: unknown }); } catch { code = undefined; }
  // Before typed codes, `error` was the words.
  if (typeof msg !== "string" || !msg) [msg, code] = [code, undefined];
  const runs = Array.isArray(blocking)
    ? blocking.filter((b): b is BlockingRun => typeof b?.id === "string" && typeof b?.session === "string")
      .map(({ id, session, status, trigger }) => ({ id, session, status, trigger }))
    : undefined;
  return new AgentsError(res.status, typeof msg === "string" && msg ? msg : `kiff/agents answered ${res.status}`, runs, typeof code === "string" && code ? code : undefined, running === true);
}

/**
 * One event of a run's stream (kiff/agents server/runs.go): `run` (the run,
 * first), `event` (a recorded session event), `delta` (what the agent does as
 * it does it: text, thinking, tool_call, tool_result, component) and `end` (the
 * run at its stop).
 */
export interface RunStreamEvent {
  event: string;
  data: unknown;
}

/** Reads server-sent events from a stream: each block's event name and its one line of JSON. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<RunStreamEvent> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true });
    let cut: number;
    while ((cut = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      const parsed = parseBlock(block);
      if (parsed) yield parsed;
    }
  }
  const last = parseBlock(buffer + decoder.decode());
  if (last) yield last;
}

function parseBlock(block: string): RunStreamEvent | undefined {
  let event = "message";
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
  }
  if (!data.length) return undefined;
  try { return { event, data: JSON.parse(data.join("\n")) }; } catch { return undefined; }
}

/**
 * The fields of a schedule kiff/agents takes. It refuses unknown fields, and
 * `next` is only ever its answer; the tenant comes from the caller.
 */
function writable(s: Schedule): Omit<Schedule, "next" | "tenant"> {
  return {
    id: s.id, agent: s.agent, cron: s.cron, ...(s.time_zone ? { time_zone: s.time_zone } : {}), input: s.input, enabled: s.enabled,
    ...(s.kind && s.kind !== "cron" ? { kind: s.kind } : {}), ...(s.at ? { at: s.at } : {}), ...(s.busy ? { busy: s.busy } : {}),
    ...(s.skip?.length ? { skip: s.skip } : {}), ...checksFor(listsOf(s)),
    ...(s.sign_in ? { sign_in: { grant: s.sign_in.grant } } : {}),
  };
}

/**
 * A schedule's lists as kiff/agents takes them: one as `check`, as a schedule has always been written, and several as `checks`,
 * which only an engine that reads a few lists takes. None, neither.
 */
function checksFor(lists: Check[]): { check?: Check; checks?: Check[] } {
  if (!lists.length) return {};
  return lists.length === 1 ? { check: checkFor(lists[0]!) } : { checks: lists.map(checkFor) };
}

/** A check as kiff/agents takes it: the connection it reads on is tafs cloud's alone, and kiff/agents refuses a field it doesn't know. */
function checkFor(c: NonNullable<Schedule["check"]>): NonNullable<Schedule["check"]> {
  const { grant: _grant, ...rest } = c;
  return rest;
}

function notFound(err: unknown): undefined {
  if (err instanceof AgentsError && err.status === 404) return undefined;
  throw err;
}

type SourceData = string | ArrayBuffer | ArrayBufferView;

function bytes(d: SourceData): string | Uint8Array {
  if (typeof d === "string") return d;
  if (d instanceof ArrayBuffer) return new Uint8Array(d);
  return new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
}

/** SHA-256 and its HMAC on node:crypto, in the shape the signer takes. */
class Sha256 {
  private h: Hash | Hmac;
  private readonly secret: string | Uint8Array | undefined;
  constructor(secret?: SourceData) {
    this.secret = secret === undefined ? undefined : bytes(secret);
    this.h = this.fresh();
  }
  private fresh(): Hash | Hmac {
    return this.secret === undefined ? createHash("sha256") : createHmac("sha256", this.secret);
  }
  update(data: SourceData): void {
    this.h.update(bytes(data));
  }
  async digest(): Promise<Uint8Array> {
    return new Uint8Array(this.h.digest());
  }
  reset(): void {
    this.h = this.fresh();
  }
}

/** Credentials from the environment: what Lambda gives a function's role. */
export async function envCredentials(): Promise<Credentials> {
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID ?? "";
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY ?? "";
  if (!accessKeyId || !secretAccessKey) throw new Error("no AWS credentials in the environment to sign kiff/agents requests with");
  const sessionToken = process.env.AWS_SESSION_TOKEN;
  return { accessKeyId, secretAccessKey, ...(sessionToken ? { sessionToken } : {}) };
}
