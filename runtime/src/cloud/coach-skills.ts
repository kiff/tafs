/**
 * Which of Coach's skills a conversation loads, decided by tafs cloud and never by the model (the Coach
 * skills design, 5 Nov 2026, with its v2 and v3 addenda). Coach's core instructions carry who it is, how it
 * talks, the rules that hold whatever is loaded, and the map of its skills; the skills' bodies reach the
 * model's context from kiff/agents, after the instructions, in the definition's order:
 *
 *   1. by the entry point, before the first turn (`startSkills`): how the conversation opened and the
 *      taf's state name the skills, from a table here, one test per entry point;
 *   2. by the tool, when it is used (`toolSkills`): a tool whose procedure is a skill adds it to the
 *      session in kiff/agents, read at the next turn, never in the tool's answer;
 *   3. `read_skill` stays as Coach's own fallback, by the names in the core's map.
 *
 * A free-text start loads `set-up-a-taf` alone, and the tools bring the rest (the owner's answer to Q1);
 * a classifier, if one comes, only ever adds. Nothing here reaches the apps.
 */

import { COACH_SKILLS } from "../coach-skills.js";
import { RECIPES } from "../recipes.js";

/** A skill by its stored version, as kiff/agents names it. */
export type SkillRef = `${string}@${string}`;

/** How a Coach conversation opened, as tafs cloud knows it from the first message and the account. */
export type CoachEntry = "improve" | "recipe" | "door" | "coach_lines" | "delivery" | "did_this_happen" | "free" | "watch";

/**
 * Skills stored with Setup's definition but held off until their go: named-only (below), and no start names
 * them, so no conversation has them. Taking a name off this list is its switch: it then joins Coach's map.
 * looks-ahead waits for two to be live first: the AI consent that names Coach's reads, and the Privacy page that says the same.
 */
export const HELD: readonly string[] = ["looks-ahead"];

/**
 * Skills only a conversation that names them at its start ever has (kiff/agents' `named_only`): never in
 * Coach's map, never read by read_skill elsewhere, never added by a tool. The watch's own set: only tafs
 * cloud's signed watch route opens a conversation with it (docs/watch-ask.md), and no text can. The held
 * skills too, which no start names.
 */
export const NAMED_ONLY: readonly string[] = ["ask-a-taf", ...HELD];

const SKILL_BY_NAME = new Map<string, (typeof COACH_SKILLS)[number]>(COACH_SKILLS.map((s) => [s.name, s]));

/** The stored reference of a skill by name; throws for a name no skill has, which a test catches. */
export function skillRef(name: string): SkillRef {
  const s = SKILL_BY_NAME.get(name);
  if (!s) throw new Error(`no Coach skill named ${name}`);
  return `${s.name}@${s.version}`;
}

/** Every skill's reference, in the definition's order. */
export function allSkillRefs(): SkillRef[] {
  return COACH_SKILLS.map((s) => `${s.name}@${s.version}` as SkillRef);
}

/**
 * The skills each entry point loads before the first turn. A new taf (a free start, a recipe, a door's
 * knock) sets one up; an improvement improves; a delivery note is the dial's; a "Did this happen?" tap
 * is its own flow; coach lines (a task's outcome before the owner's words) are the tafs'.
 */
const SETUP = ["the-job", "set-up-a-taf", "connect-an-app", "draft-the-card", "usage-and-plans"];
const ENTRY_SKILLS: Record<CoachEntry, string[]> = {
  // Setting up a taf connects an app, names its tools and drafts its Card; those tools (planque's, KIFF's)
  // go through KIFF's gateway and never reach tafs cloud, so their skills come with the start, and so does
  // what the owner asks on the way (usage and plans).
  free: SETUP,
  recipe: SETUP,
  door: SETUP,
  // An improvement often adds a tool and drafts its Card, through the same gateway tools.
  improve: ["the-job", "improve-a-taf", "connect-an-app", "draft-the-card"],
  coach_lines: ["the-tafs"],
  delivery: ["the-dial"],
  did_this_happen: ["did-this-happen", "cards-and-holds"],
  // The watch's request (docs/watch-ask.md): its own skill alone, never a phone set's connect or Card skills.
  watch: ["ask-a-taf"],
};

/**
 * The tools whose procedure is a skill: calling one loads it for the session (way 2). Only tafs cloud's own
 * tools reach it (`POST /v1/mcp`): planque's and KIFF's go through KIFF's gateway, so their skills load at
 * the start (ENTRY_SKILLS) or by `read_skill`.
 */
const TOOL_SKILLS: Record<string, string[]> = {
  tafs_state: ["the-tafs"], taf_run: ["the-tafs"], taf_check: ["the-tafs"], taf_task: ["the-tafs"], run_stop: ["the-tafs"], taf_pause: ["halting"], taf_resume: ["halting"],
  version_try: ["the-tafs"], version_install: ["the-tafs"],
  taf_results: ["the-dial"], taf_dial: ["the-dial"], taf_door_api: ["the-dial"], taf_phone_line: ["the-dial"],
  app_look: ["drive-the-app"], app_act: ["drive-the-app"],
  // A public page is read to connect an app by its published API description.
  web_read: ["connect-an-app"],
  // What's on sale is said as usage-and-plans says it.
  taf_offering: ["usage-and-plans"],
  taf_labels: ["the-tafs"], business_context: ["the-tafs"], mission: ["the-tafs"], mission_create: ["the-tafs"],
};

/** The state of the account the first turn starts from, as far as the skills care. */
export interface CoachState {
  /** The account has a taf of its own (not Setup), which can be held or halted. */
  hasTaf?: boolean;
  /** The account is halted, or a taf of it is. */
  halted?: boolean;
  /** A call waits for the owner (held) on one of its tafs. */
  heldCall?: boolean;
  /** The conversation improves a taf that works on websites (its `browse` is set): its setup's rules come with it. */
  browserTaf?: boolean;
  /** The account has a taf that works on websites (its `browse` is set), whichever the conversation opens on. */
  hasBrowserTaf?: boolean;
  /** planque offers the account its hosted browser (the Hosted browser line, connections.ts's browserLine). */
  hostedBrowser?: boolean;
}

/** The entry point of a conversation, from the first message as the app or tafs cloud wrote it. */
export function entryOf(text: string): CoachEntry {
  const t = text.trimStart();
  if (t.startsWith("[improve taf ")) return "improve";
  if (t.startsWith("[door knock ")) return "door";
  if (t.startsWith("[tafs coach lines]")) return "coach_lines";
  if (t.startsWith("[did this happen ")) return "did_this_happen";
  if (DELIVERY_NOTE.test(t)) return "delivery";
  const said = t.trim();
  // A recipe's words in any of its languages: the apps fill the message box with the person's own.
  const says = RECIPES.flatMap((r) => [r.say, ...Object.values(r.languages).map((l) => l.say)]);
  if (says.some((say) => said === say.trim() || said.startsWith(say.trim()))) return "recipe";
  return "free";
}

/** The words a delivery note opens Coach with (delivery.ts DELIVERY_WORDS.coach). */
const DELIVERY_NOTE = /^.{1,120} didn't deliver its result to .{1,200}Find out why and propose the fix as a version of its dial\./s;

/**
 * The skills a new conversation starts with, in the definition's order: the entry point's, and the
 * state's (a held call opens the holds, a halt the halting). Each is a stored version.
 *
 * An account with a taf of its own also starts with the holds and the halting, whatever its state: an
 * owner of a running taf asks why it did nothing, or to stop everything, in words that never name a skill,
 * and the model left to read_skill didn't (kiff/agents Eval 42788659962). An account with no taf yet
 * loads neither; once Setup has made its first taf, even mid-setup, both load.
 */
export function startSkills(entry: CoachEntry, state: CoachState = {}): SkillRef[] {
  const names = new Set(ENTRY_SKILLS[entry]);
  // A watch request routes and reports: the holds and the halting stay the phone's.
  if (entry === "watch") return ordered(names);
  if (state.heldCall || state.hasTaf) names.add("cards-and-holds");
  if (state.halted || state.hasTaf) names.add("halting");
  // An account with a taf of its own may open on one it has: its procedure (read a taf's last run before asking the
  // owner to look) is there from the first turn, not only once a tafs tool is used (the Coach testing's run 3, 8 Dec).
  if (state.hasTaf) names.add("the-tafs");
  // Changing a browser taf's sites, start pages or driver keeps the rules it was set up with (Limited, the blocked kinds).
  // An account with a browser taf may ask, from a new conversation as well as from the taf's own improve, to add one of the
  // hosted browser's tools: the skill that lists them comes with the start, so Coach never says one doesn't exist (a new
  // conversation, 13 Dec: "The hosted browser has no tool called browse_product", which a-browser-taf names). Only where a
  // tool is added, a free start and an improvement, so the other entries stay light.
  if ((entry === "improve" && state.browserTaf) || ((entry === "free" || entry === "improve") && state.hasBrowserTaf)) names.add("a-browser-taf");
  // A setup on an account the hosted browser is offered to may make its first browser taf: the skill that names the
  // browser's tools (browse_product among them) comes with the start, so a first shopping taf is drafted with the product
  // reads, not only Open a page and Read a page (b-tc-typed-activity, the desk account's draft, 15 Dec). Without the hosted
  // browser it isn't loaded, so a start that can't use it stays as light as before.
  if ((entry === "free" || entry === "recipe" || entry === "door") && state.hostedBrowser) names.add("a-browser-taf");
  return ordered(names);
}

/** The skills a tool call loads for its session (way 2); none for a tool with no procedure of its own. */
export function toolSkills(tool: string): SkillRef[] {
  return ordered(new Set(TOOL_SKILLS[tool] ?? []));
}

/** Names as references, in the definition's order (the Coach skills design, v3 §1: a fixed order keeps the cache). */
function ordered(names: Set<string>): SkillRef[] {
  return COACH_SKILLS.filter((s) => names.has(s.name as string)).map((s) => `${s.name}@${s.version}` as SkillRef);
}

/**
 * refs at the versions the live definition names, the only ones kiff/agents loads ("name@version", both): a
 * definition changes with the Upgrade, while this module's versions change with each deploy, so a deploy
 * ahead of the Upgrade asked for versions kiff/agents refused, and every new chat was refused with them
 * (kiff/tafs#572). A skill the definition doesn't name is left out: Coach reads what it has with read_skill.
 */
export function asNamed(refs: SkillRef[], named: ReadonlyArray<{ name: string; version: string }> | undefined): SkillRef[] {
  const live = new Map((named ?? []).map((s) => [s.name, s.version]));
  return refs.flatMap((ref) => {
    const name = ref.slice(0, ref.lastIndexOf("@"));
    const version = live.get(name);
    return version ? [`${name}@${version}` as SkillRef] : [];
  });
}

/** The SKILL.md of each skill, to store in kiff/agents with Setup's definition. */
export function skillFiles(): Array<{ name: string; version: string; skillMD: string }> {
  return COACH_SKILLS.map((s) => ({ name: s.name, version: s.version, skillMD: s.skill_md }));
}

/** The key a session's loaded skill is remembered under in the coach store, so a tool loads it once. */
export function loadedKey(tenant: string, session: string, ref: SkillRef): string {
  return `${tenant}#skill-loaded#${session}#${ref}`;
}

/** How long a session's mark is kept: a conversation's life, and no longer. */
export const LOADED_KEPT_MS = 7 * 24 * 60 * 60 * 1000;

/** An approximate token count, as a budget test reads it: four characters a token, the usual for English prose. */
export function approxTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
