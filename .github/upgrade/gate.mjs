// The Upgrade's questions, asked before anything is written: what changes, since when, was each change read, do both servers
// run it, did our five accounts get it first, did somebody look, and did the owner say yes to every account. GitHub, git and
// the servers are passed in (run.mjs), so the tests need no network. What can't be answered counts as missing.
import { eachRead } from "./read.mjs";
import { LOOKERS } from "./who.mjs";

/** upgrade.yml's jobs, by the names the next runs look for. */
export const FIVE = "our five accounts", LOOK = "a look", EVERY = "every account";
/** The environment that waits for a look. */
export const LOOK_FIRST = "a-look-first";
/** The last write of every account before the job had its name: read only until a run of this workflow has one. */
const FIRST = { run: 51118707723, sha: "349d88ac643d18763e9f474cbcc9675c77086f2d" };

const ASKED = {
  1: "What changes", 2: "Since when", 3: "Was each change read", 4: "Do the servers run it",
  5: "Did our five accounts get it first", 6: "Did somebody look", 7: "Did the owner say yes",
};
const short = (sha) => sha.slice(0, 12);

/** A run of this workflow itself, on main, started by its schedule or by hand. */
const ours = (r, flow) => r.workflow_id === flow && r.head_branch === "main" && ["schedule", "workflow_dispatch"].includes(r.event);
const jobGreen = (jobs, name) => jobs.some((j) => j.name === name && j.conclusion === "success");

/** The commit the last write of every account ran at, newest run first. One that failed half way has no green job, so it isn't one. */
export async function lastWritten(github) {
  const flow = await github.workflow();
  for (let page = 1; ; page++) {
    const runs = await github.runs(flow, page);
    for (const r of runs) {
      if (r.id <= FIRST.run) return FIRST;
      if (ours(r, flow) && jobGreen(await github.jobs(r.id), EVERY)) return { run: r.id, sha: r.head_sha };
    }
    if (!runs.length) return FIRST;
  }
}

/** A date and a time in Paris, as the instants it can be: none in the hour the clocks skip, two in the one they repeat. */
function inParis(day, time) {
  const paris = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" });
  return [2, 1].map((h) => Date.parse(`${day}T${time}:00Z`) - h * 3600e3).filter((t) => !Number.isNaN(t) && paris.format(t) === `${day} ${time}`);
}

/** The owner's words as they were sent: quoted, with the day and time they were said. Throws with what's missing. */
export function ownersWords(text, now) {
  const words = text.replace(/\s+/g, " ").trim();
  if (words.length > 300) throw new Error("the owner's words are 300 characters at most");
  if (!/"[^"]{8,}"/.test(words)) throw new Error("the owner's words go between double quotes");
  const times = [...words.replace(/"[^"]*"/g, " ").matchAll(/(?<!\d)(\d{4}-\d\d-\d\d) (\d\d:\d\d)(?!\d)/g)];
  const at = times.length === 1 ? inParis(times[0][1], times[0][2])[0] : undefined;
  if (at === undefined) throw new Error("the owner's words come with one day and time, in Paris: 2026-12-31 09:30");
  if (at > now) throw new Error("the owner's words have a time that hasn't come yet");
  return { words, at };
}

/**
 * Every question of a run, and everything that's missing at once. `run`: {id, sha, actor, presser, every, words, wordsCommit,
 * lookRun, goActors}, where `presser` is who pressed this attempt. `sourcesAt` is sources.mjs's, at a commit.
 */
export async function ask(run, { git, github, servers, sourcesAt, now }) {
  const missing = [], says = [];
  const miss = (question, why, more = {}) => missing.push({ question, why, ...more });
  const tried = async (question, f) => {
    try { return await f(); } catch (err) { miss(question, err.message, { unknown: true }); return undefined; }
  };

  // 1 and 2. A file can have left the build since, so both ends name theirs.
  const here = await tried(1, () => sourcesAt(run.sha));
  for (const r of here?.reads ?? []) miss(1, `a definition reads ${r} while it's built, and its files don't say what's there`);
  const since = await tried(2, async () => {
    const last = await lastWritten(github);
    if (!git.within(last.sha, run.sha)) throw new Error(`the last write of every account ran at ${short(last.sha)}, which isn't in this commit's history`);
    return last;
  });
  const before = since && await tried(1, () => sourcesAt(since.sha));
  const files = here && [...new Set([...here.files, ...(before?.files ?? [])])].sort();
  if (files && before) {
    const changed = git.changed(since.sha, run.sha, files);
    says.push(`Every account was last written at ${short(since.sha)} (run ${since.run}). A definition is made from ${files.length} paths; files changed in them since: ${changed.length}.`, ...changed.map((f) => `- ${f}`));
  }

  // 3. Each change, as it merged.
  if (files && before) {
    // One at a time, so an answer GitHub doesn't give for one hides none of the others.
    for (const commit of await tried(3, () => git.touching(since.sha, run.sha, files)) ?? []) await tried(3, async () => {
      const [{ sha, pull, why }] = await eachRead([commit], github);
      const name = pull ? `#${pull} (${short(sha)})` : short(sha);
      if (why) miss(3, `${name}: ${why}`); else says.push(`${name}: read.`);
    });
  } else miss(3, "which changes to ask about isn't known", { unknown: true });

  // 4. What's written is built by the code production runs, and the test server ran it first.
  for (const [server, name] of [["production", "production"], ["test", "the test server"]]) {
    await tried(4, async () => {
      if (!files) throw new Error(`what to compare with ${name} isn't known`);
      const runs = await servers[server]();
      if (!/^[0-9a-f]{7,40}$/.test(runs ?? "")) throw new Error(`${name} names no commit`);
      if (!git.holds(runs)) throw new Error(`${name} runs ${short(runs)}, which this checkout doesn't hold`);
      const differs = git.changed(runs, run.sha, files);
      if (differs.length) miss(4, `${name} runs ${short(runs)}, and its definitions aren't this commit's (${differs.length} files differ)`, { behind: server });
      else says.push(`${name} runs ${short(runs)}: this commit's definitions.`);
    });
  }

  if (!run.every) {
    if (run.words || run.wordsCommit || run.lookRun) miss(7, "the owner's words come after the look: they go to the run that writes every account, never to the one that waits");
    return { missing, says };
  }

  // 5 and 6. The look is read from GitHub, never from what this run's starter typed.
  const looked = await tried(5, () => lookOf(run, { git, github, files, miss, says }));

  // 7. The owner's words, after that look, on these definitions.
  const senders = (run.goActors ?? "").split(/[\s,]+/).filter(Boolean);
  if (![run.actor, run.presser].every((a) => a && senders.includes(a))) miss(7, "only a login in the OWNER_GO_ACTORS repository variable sends the owner's words");
  if (!run.words) miss(7, "the owner's words aren't given");
  else {
    try {
      const { words, at } = ownersWords(run.words, now);
      if (looked === undefined) miss(7, "there's no look for the owner's words to come after");
      else if (at < looked) miss(7, "the owner's words are from before the look was approved");
      says.push(`The owner's words, sent by ${run.actor}: ${words}`);
    } catch (err) { miss(7, err.message); }
  }
  await tried(7, async () => {
    const said = run.wordsCommit ?? "";
    if (!/^[0-9a-f]{40}$/.test(said)) miss(7, "the commit the owner's words were said about isn't given, in full");
    else if (!git.holds(said) || !git.within(said, run.sha)) miss(7, `the owner's words are about ${short(said)}, which isn't on main`);
    else if (!files) throw new Error("what to compare with the owner's commit isn't known");
    else if (git.changed(said, run.sha, files).length) miss(7, `the owner's words are about ${short(said)}, and its definitions aren't this commit's`);
  });
  return { missing, says };
}

/** When the look at the run named was approved, or undefined with what it lacks said. */
async function lookOf(run, { git, github, files, miss, says }) {
  const none = (why) => { miss(5, why); miss(6, "there's no run whose look to read"); };
  if (!/^\d+$/.test(run.lookRun ?? "")) return none("the run that wrote our five accounts isn't named");
  if (Number(run.lookRun) === run.id) return none("a run can't name itself: the look is an earlier one's");
  const first = await github.run(run.lookRun);
  if (!ours(first, await github.workflow())) return none(`run ${run.lookRun} isn't one of this workflow on main`);
  // GitHub keeps a run's approvals together, and doesn't say which attempt each was for.
  if (first.run_attempt !== 1) return none(`run ${first.id} was run again, so its look can't be told from an earlier attempt's: start a new one`);
  const jobs = await github.jobs(first.id);
  if (!jobGreen(jobs, FIVE)) miss(5, `run ${first.id} didn't write our five accounts`);

  const held = (await github.approvals(first.id)).filter((a) => a.environments.some((e) => e.name === LOOK_FIRST));
  const starters = [first.actor?.login, first.triggering_actor?.login, run.actor, run.presser];
  const why = (a) => {
    const by = a.user?.login ?? "nobody";
    if (a.state !== "approved") return `${by} ${a.state} it`;
    if (!LOOKERS.includes(by)) return `${by} isn't one whose look counts`;
    if (starters.includes(by)) return `${by} started one of the two runs`;
    return /https:\/\/\S/.test(a.comment ?? "") ? undefined : `${by}'s approval links no picture`;
  };
  // The job behind the environment starts once it's approved, and GitHub gives an approval no time of its own.
  const look = jobs.find((j) => j.name === LOOK && j.conclusion === "success");
  const looked = Date.parse(look?.started_at ?? "");
  const good = held.find((a) => !why(a));
  if (!held.length || Number.isNaN(looked)) miss(6, `the look at run ${first.id} isn't approved yet`);
  for (const w of good ? [] : held.map(why)) miss(6, `run ${first.id}: ${w}`);
  let same = false;
  if (!files) miss(6, "what to compare with the look isn't known", { unknown: true });
  else if (!git.holds(first.head_sha)) miss(6, `the look was at ${short(first.head_sha)}, which this checkout doesn't hold`, { unknown: true });
  else if (git.changed(first.head_sha, run.sha, files).length) miss(6, `the look was at ${short(first.head_sha)}, and its definitions aren't this commit's`);
  else same = true;
  if (!good || Number.isNaN(looked)) return undefined;
  if (same) says.push(`Run ${first.id} wrote our five accounts, and ${good.user.login} looked.`);
  return looked;
}

/**
 * What the run does with its answers: `go` is "five", "every" or "none", and `red` when it ends there as a failure. A dry run
 * writes nothing and is red only when a question had no answer. A day's run that finds production not deployed yet is green.
 */
export function decide({ dry, every, scheduled }, missing) {
  if (!missing.length) return { go: dry ? "none" : every ? "every" : "five", red: false };
  if (dry) return { go: "none", red: missing.some((m) => m.unknown) };
  const deploying = missing.every((m) => m.behind) && missing.some((m) => m.behind === "production");
  return { go: "none", red: !(scheduled && deploying) };
}

/** One missing thing, as the log says it. */
export const line = (m) => `${m.question}. ${ASKED[m.question]}? ${m.unknown ? "Not known: " : ""}${m.why}`;
