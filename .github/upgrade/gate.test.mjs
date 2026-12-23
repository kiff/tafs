import assert from "node:assert/strict";
import { test } from "node:test";
import { ask, decide, EVERY, FIVE, lastWritten, line, LOOK, LOOK_FIRST, ownersWords } from "./gate.mjs";
import { LOOKERS, READER } from "./who.mjs";

const [ONE, TWO] = LOOKERS;

const sha = (c) => c.repeat(40);
/** main, oldest first: OLD wrote every account last, then CHANGE touched a definition, LOOKED and HEAD didn't. SIDE is on a branch. */
const OLD = sha("1"), CHANGE = sha("2"), LOOKED = sha("3"), HEAD = sha("4"), SIDE = sha("9");
const MAIN = [OLD, CHANGE, LOOKED, HEAD];
const MERGED = sha("a"), FLOW = 77;
const NOW = Date.parse("2026-12-23T12:00:00Z");
const WORDS = 'The owner, 2026-12-23 12:31: "yes, every account"'; // 11:31Z
const LINK = "Tried Coach: it asked what it should. https://example.com/picture.png";

const run = (id, over = {}) => ({ id, workflow_id: FLOW, head_branch: "main", event: "workflow_dispatch", head_sha: OLD, run_attempt: 1, status: "completed", conclusion: "success", actor: { login: "starter" }, triggering_actor: { login: "starter" }, ...over });
const job = (name, conclusion = "success", over = {}) => ({ name, conclusion, started_at: "2026-12-23T11:00:00Z", ...over });
const approval = (login, over = {}) => ({ state: "approved", comment: LINK, environments: [{ name: LOOK_FIRST }], user: { login }, ...over });
const FIRST_RUN = 60000000002, LAST_WRITE = 60000000001;

/** Everything as it should be, for a run that writes every account. Each test breaks one thing. */
function world() {
  const w = {
    run: { id: 60000000009, sha: HEAD, actor: "sender", presser: "sender", every: true, words: WORDS, wordsCommit: LOOKED, lookRun: String(FIRST_RUN), goActors: "sender, another" },
    sources: { [HEAD]: { files: ["runtime/skills", "a.ts"], reads: [] }, [OLD]: { files: ["runtime/skills", "a.ts"], reads: [] } },
    // The files each commit touched; what differs between two commits is what those after the first one touched.
    touched: { [CHANGE]: ["a.ts"], [LOOKED]: ["docs.md"], [HEAD]: ["docs.md"] },
    runs: [run(FIRST_RUN, { head_sha: LOOKED }), run(LAST_WRITE)],
    jobs: { [FIRST_RUN]: [job("check"), job(FIVE), job(LOOK), job(EVERY, "skipped")], [LAST_WRITE]: [job("check"), job(FIVE, "skipped"), job(LOOK, "skipped"), job(EVERY)] },
    approvals: { [FIRST_RUN]: [approval(ONE)] },
    pulls: { [CHANGE]: [{ number: 7, head: { sha: MERGED }, base: { ref: "main" }, user: { login: "writer" }, merged_at: "2026-12-22T20:00:00Z", merge_commit_sha: CHANGE }] },
    reviews: { 7: [{ user: { login: READER }, body: `Security ✅ on ${MERGED}`, state: "APPROVED", commit_id: MERGED, submitted_at: "2026-12-22T19:00:00Z" }] },
    comments: {},
    production: async () => HEAD.slice(0, 12), test: async () => LOOKED.slice(0, 12),
  };
  const full = (c) => [...MAIN, SIDE].find((s) => s.startsWith(c));
  const between = (a, b) => MAIN.slice(MAIN.indexOf(full(a)) + 1, MAIN.indexOf(full(b)) + 1);
  w.deps = {
    now: NOW,
    git: {
      holds: (c) => full(c) !== undefined,
      within: (a, b) => MAIN.includes(a) && MAIN.indexOf(a) <= MAIN.indexOf(b),
      changed: (a, b, files) => [...new Set(between(a, b).flatMap((c) => w.touched[c]))].filter((f) => files.includes(f)),
      touching: (a, b, files) => between(a, b).filter((c) => w.touched[c].some((f) => files.includes(f))).reverse(),
    },
    github: {
      workflow: async () => FLOW,
      runs: async (_flow, page) => (page === 1 ? w.runs : []),
      run: async (id) => { const r = w.runs.find((x) => String(x.id) === id); if (!r) throw new Error("GitHub answered 404"); return r; },
      jobs: async (id) => w.jobs[id], approvals: async (id) => w.approvals[id] ?? [],
      pullsOf: async (c) => w.pulls[c] ?? [], reviewsOf: async (n) => w.reviews[n] ?? [],
      commentsOf: async (n) => w.comments[n] ?? [],
    },
    servers: { production: () => w.production(), test: () => w.test() },
    sourcesAt: async (c) => { if (!w.sources[c]) throw new Error("the build failed"); return w.sources[c]; },
  };
  return w;
}
const first = (w) => { Object.assign(w.run, { every: false, words: "", wordsCommit: "", lookRun: "" }); return w; };
const asked = async (w) => (await ask(w.run, w.deps)).missing;
/** Exactly these are missing: `[question, words of why]`. */
async function lacks(w, ...want) {
  const got = await asked(w);
  assert.deepEqual(got.map((m) => m.question), want.map(([q]) => q), got.map(line).join("\n"));
  want.forEach(([, why], i) => assert.match(got[i].why, why));
  return got;
}

test("with every answer there, every account is written, and the first run writes our five", async () => {
  const { missing, says } = await ask(world().run, world().deps);
  assert.deepEqual(missing, []);
  assert.ok(says.some((s) => /#7 .*: read/.test(s)) && says.some((s) => s.includes(WORDS)) && says.some((s) => s.includes(`${ONE} looked`)));
  await lacks(first(world()));
  assert.deepEqual(decide({ every: true }, []), { go: "every", red: false });
  assert.deepEqual(decide({ every: false }, []), { go: "five", red: false });
  assert.deepEqual(decide({ every: true, dry: true }, []), { go: "none", red: false });
});

// 1. What changes.
test("a file nobody had listed is asked about once the build uses it", async () => {
  const w = first(world());
  w.touched[LOOKED] = ["doors/new.ts"];
  await lacks(w);
  w.sources[HEAD].files.push("doors/new.ts");
  await lacks(w, [3, /333333333333: a commit with no pull request/]);
});
test("a file that left the build is asked about, since the last write's build used it", async () => {
  const w = first(world());
  w.touched[LOOKED] = ["left.ts"];
  w.sources[OLD].files.push("left.ts");
  await lacks(w, [3, /a commit with no pull request/]);
});
test("the file that prepares a record is asked about, though the last write's commit has no such file", async () => {
  const w = first(world());
  w.touched[LOOKED] = ["upgrade.ts"];
  w.sources[HEAD].files.push("upgrade.ts");
  w.production = async () => CHANGE;
  await lacks(w, [3, /^333333333333: a commit with no pull request/], [4, /^production runs 2{12}/]);
});
test("a definition that reads the disk, or a setting nobody named, is refused by name, at this commit alone", async () => {
  const w = first(world());
  w.sources[OLD].reads = ["process.env.BEFORE"];
  await lacks(w);
  w.sources[HEAD].reads = ["node:fs (import-statement)", "process.env.SOMETHING"];
  await lacks(w, [1, /node:fs/], [1, /process\.env\.SOMETHING/]);
});
test("a build that fails leaves nothing known", async () => {
  const w = first(world());
  delete w.sources[HEAD];
  assert.ok((await lacks(w, [1, /the build failed/], [3, /isn't known/], [4, /isn't known/], [4, /isn't known/])).every((m) => m.unknown));
});

// 2. Since when.
test("the count starts at the newest write of every account by this workflow, on main", async () => {
  const at = async (w) => (await lastWritten(w.deps.github)).run;
  const w = world();
  assert.equal(await at(w), LAST_WRITE);
  const id = 60000000008;
  w.jobs[id] = [job(EVERY)];
  for (const other of [{ workflow_id: 5 }, { head_branch: "side" }, { event: "pull_request" }]) {
    w.runs.unshift(run(id, other));
    assert.equal(await at(w), LAST_WRITE, JSON.stringify(other));
    w.runs.shift();
  }
  w.runs.unshift(run(id));
  assert.equal(await at(w), id);
});
test("a write that failed half way, was skipped or is still going leaves the count at the older one", async () => {
  for (const conclusion of ["failure", "cancelled", "skipped", null]) {
    const w = world();
    w.runs.unshift(run(60000000008, { head_sha: HEAD }));
    w.jobs[60000000008] = [job(EVERY, conclusion)];
    assert.equal((await lastWritten(w.deps.github)).run, LAST_WRITE, String(conclusion));
    w.reviews = {};
    await lacks(first(w), [3, /#7/]);
  }
});
test("the first commit is used until a run has the job, and never once one has", async () => {
  const w = world();
  w.runs = [run(FIRST_RUN), run(51118707723), run(51118707000)];
  w.jobs[51118707000] = [job(EVERY)];
  assert.match((await lastWritten(w.deps.github)).sha, /^349d88a/);
  w.runs = [];
  assert.match((await lastWritten(w.deps.github)).sha, /^349d88a/);
});
test("a last write that isn't in this commit's history, or a GitHub that doesn't answer, writes nothing", async () => {
  const w = first(world());
  w.runs[1].head_sha = SIDE;
  await lacks(w, [2, /isn't in this commit's history/], [3, /isn't known/]);
  const down = first(world());
  down.deps.github.runs = async () => { throw new Error("GitHub didn't answer"); };
  assert.ok((await lacks(down, [2, /GitHub didn't answer/], [3, /isn't known/])).every((m) => m.unknown));
});

// 3. Was each change read. read.test.mjs has the reads one by one.
test("a change with no read, one read at an older head and one taken back are each named", async () => {
  for (const reviews of [[], [{ ...world().reviews[7][0], body: `Security ✅ on ${sha("b")}` }],
    [...world().reviews[7], { ...world().reviews[7][0], body: "Security: not yet", submitted_at: "2026-12-22T19:30:00Z" }]]) {
    const w = first(world());
    w.reviews[7] = reviews;
    await lacks(w, [3, /^#7 \(222222222222\): no Security read/]);
  }
});
test("a read written as a comment on the pull request, or a carry written as one, isn't a read", async () => {
  for (const body of [`Security ✅ on ${MERGED}`, `Security ✅ on ${MERGED}\n\ncarried from an older head`]) {
    const w = first(world());
    w.reviews = {};
    w.comments = { 7: [{ user: { login: READER }, body, submitted_at: "2026-12-22T19:00:00Z" }] };
    await lacks(w, [3, /no Security read/]);
  }
});
test("a change landed again asks for a read of its own, whatever the first one had", async () => {
  const w = first(world());
  w.touched[LOOKED] = ["a.ts"]; w.touched[HEAD] = ["a.ts"]; // taken back, then landed again
  w.test = async () => HEAD;
  w.pulls[LOOKED] = [{ ...w.pulls[CHANGE][0], number: 8, head: { sha: sha("c") }, merge_commit_sha: LOOKED }];
  w.pulls[HEAD] = [{ ...w.pulls[CHANGE][0], number: 9, head: { sha: sha("d") }, merge_commit_sha: HEAD }];
  w.reviews[9] = w.reviews[7];
  await lacks(w, [3, /#9/], [3, /#8/]);
});
test("a GitHub that doesn't answer about a read writes nothing", async () => {
  const w = first(world());
  w.deps.github.reviewsOf = async () => { throw new Error("GitHub answered 502"); };
  assert.ok((await lacks(w, [3, /502/]))[0].unknown);
  // And the other changes are still asked about.
  const two = first(world());
  two.touched[LOOKED] = ["a.ts"];
  two.reviews = {};
  const pullsOf = two.deps.github.pullsOf;
  two.deps.github.pullsOf = async (c) => { if (c === LOOKED) throw new Error("GitHub answered 502"); return pullsOf(c); };
  two.test = async () => HEAD;
  await lacks(two, [3, /502/], [3, /#7/]);
});

// 4. Do the servers run it.
test("production behind, and the test server behind, each write nothing", async () => {
  for (const [server, why] of [["production", /^production runs 1{12}/], ["test", /^the test server runs 1{12}/]]) {
    const w = first(world());
    w[server] = async () => OLD.slice(0, 12);
    assert.equal((await lacks(w, [4, why]))[0].behind, server);
  }
});
test("a server that names no commit, one nobody holds, or doesn't answer writes nothing", async () => {
  for (const server of ["production", "test"]) {
    for (const [says, why] of [[async () => "", /names no commit/], [async () => undefined, /names no commit/], [async () => "--output=x", /names no commit/],
      [async () => "f".repeat(12), /doesn't hold/], [async () => { throw new Error("it didn't answer"); }, /didn't answer/]]) {
      const w = first(world());
      w[server] = says;
      assert.ok((await lacks(w, [4, why]))[0].unknown);
    }
  }
});

// 5 and 6. The five, and the look.
test("a run that didn't write our five accounts isn't the one to name", async () => {
  for (const five of ["failure", "skipped"]) {
    const w = world();
    w.jobs[FIRST_RUN][1] = job(FIVE, five);
    await lacks(w, [5, /didn't write our five accounts/]);
  }
});
test("a run of another workflow, on a branch, run again, unknown, unnamed, or this run itself is no look", async () => {
  const gone = [[6, /no run whose look/], [7, /no look for the owner's words/]];
  for (const [over, why] of [[{ workflow_id: 5 }, /isn't one of this workflow/], [{ head_branch: "side" }, /isn't one of this workflow/], [{ run_attempt: 2 }, /run again/]]) {
    const w = world();
    Object.assign(w.runs[0], over);
    await lacks(w, [5, why], ...gone);
  }
  for (const [lookRun, why] of [["", /isn't named/], ["1; ls", /isn't named/], ["60000000009", /can't name itself/]]) {
    const w = world();
    w.run.lookRun = lookRun;
    await lacks(w, [5, why], ...gone);
  }
  const w = world();
  w.run.lookRun = "123";
  await lacks(w, [5, /404/], gone[1]);
});
test("a look that isn't approved yet, or was refused, holds every account", async () => {
  const waiting = world();
  waiting.approvals = {};
  waiting.jobs[FIRST_RUN][2] = job(LOOK, null, { started_at: "2026-12-23T10:00:00Z" });
  await lacks(waiting, [6, /isn't approved yet/], [7, /no look/]);
  const refused = world();
  refused.approvals[FIRST_RUN] = [approval(ONE, { state: "rejected" })];
  refused.jobs[FIRST_RUN][2] = job(LOOK, "failure");
  await lacks(refused, [6, /isn't approved yet/], [6, new RegExp(`${ONE} rejected it`)], [7, /no look/]);
  // An environment that asks nobody lets the job through with no approval at all.
  const open = world();
  open.approvals = {};
  await lacks(open, [6, /isn't approved yet/], [7, /no look/]);
  const elsewhere = world();
  elsewhere.approvals[FIRST_RUN] = [approval(ONE, { environments: [{ name: "upgrade" }] })];
  await lacks(elsewhere, [6, /isn't approved yet/], [7, /no look/]);
});
test("a look by the starter of either run, by another login, or with no picture doesn't count", async () => {
  const at = (w, login) => { w.approvals[FIRST_RUN] = [approval(login)]; return w; };
  for (const who of ["actor", "triggering_actor"]) {
    const w = at(world(), TWO);
    w.runs[0][who] = { login: TWO };
    await lacks(w, [6, new RegExp(`${TWO} started one of the two`)], [7, /no look/]);
  }
  for (const who of ["actor", "presser"]) {
    const w = at(world(), TWO);
    w.run[who] = TWO; w.run.goActors += `,${TWO}`;
    await lacks(w, [6, new RegExp(`${TWO} started one of the two`)], [7, /no look/]);
  }
  await lacks(at(world(), READER), [6, new RegExp(`${READER} isn't one whose look counts`)], [7, /no look/]);
  const w = world();
  w.approvals[FIRST_RUN] = [approval(ONE, { comment: "fine" })];
  await lacks(w, [6, /links no picture/], [7, /no look/]);
});
test("a look at other definitions doesn't count", async () => {
  const w = world();
  w.runs[0].head_sha = OLD;
  await lacks(w, [6, /look was at 1{12}, and its definitions aren't/]);
});

// 7. The owner's words.
test("the owner's words given in the run that waits for the look are refused", async () => {
  for (const over of [{ words: WORDS }, { wordsCommit: HEAD }, { lookRun: String(FIRST_RUN) }]) {
    const w = first(world());
    Object.assign(w.run, over);
    await lacks(w, [7, /come after the look/]);
  }
});
test("the owner's words from before the look's approval are refused", async () => {
  for (const said of ["2026-12-23 11:59", "2026-12-22 12:31"]) { // the look: 12:00 in Paris
    const w = world();
    w.run.words = WORDS.replace("2026-12-23 12:31", said);
    await lacks(w, [7, /before the look was approved/]);
  }
});
test("the owner's words about another commit, one not on main, or none are refused", async () => {
  for (const [commit, why] of [[OLD, /about 1{12}, and its definitions aren't/], [SIDE, /9{12}, which isn't on main/], [sha("f"), /isn't on main/], ["", /isn't given/], [HEAD.slice(0, 12), /in full/]]) {
    const w = world();
    w.run.wordsCommit = commit;
    await lacks(w, [7, why]);
  }
});
test("only a login named for it sends them, whoever pressed the run again included", async () => {
  for (const over of [{ actor: "someone" }, { presser: "someone" }, { goActors: "" }, { goActors: undefined }, { goActors: "senders" }]) {
    const w = world();
    Object.assign(w.run, over);
    await lacks(w, [7, /OWNER_GO_ACTORS/]);
  }
});
test("the words are quoted, short, and come with one day and time that has passed", () => {
  assert.equal(ownersWords(WORDS, NOW).at, Date.parse("2026-12-23T11:31:00Z"));
  assert.equal(ownersWords('2026-07-01 12:31 "yes, every account"', NOW).at, Date.parse("2026-07-01T10:31:00Z"));
  assert.equal(ownersWords('2026-10-25 02:30 "yes, every account"', NOW).at, Date.parse("2026-10-25T00:30:00Z"), "the hour that comes twice is the earlier one");
  for (const [text, why] of [["2026-12-23 12:31 yes, every account", /double quotes/], ['2026-12-23 12:31 "yes"', /double quotes/], ['12:31 "yes, every account"', /one day and time/],
    ['"yes, every account at 2026-12-23 12:31"', /one day and time/], ['2026-12-23 12:31 2026-12-23 12:32 "yes, every account"', /one day and time/], ['2026-12-23 25:31 "yes, every account"', /one day and time/],
    ['2026-03-29 02:30 "yes, every account"', /one day and time/], ['2026-12-23 13:01 "yes, every account"', /hasn't come/], [`${WORDS} ${"x".repeat(300)}`, /300 characters/]]) assert.throws(() => ownersWords(text, NOW), why, text);
});

// What the run does with it.
test("a dry run lists everything that's missing at once", async () => {
  const w = world();
  Object.assign(w.run, { words: "", wordsCommit: "", lookRun: "", actor: "someone" });
  w.sources[HEAD].reads = ["node:fs (import-statement)"];
  w.reviews = {};
  w.production = w.test = async () => OLD;
  const got = await asked(w);
  assert.deepEqual([...new Set(got.map((m) => m.question))], [1, 3, 4, 5, 6, 7]);
  assert.deepEqual(decide({ dry: true, every: true }, got), { go: "none", red: false });
  assert.deepEqual(decide({ dry: true, every: true }, [...got, { question: 2, why: "x", unknown: true }]), { go: "none", red: true });
});
test("the daily run ends green only when production isn't deployed yet and nothing else is missing", () => {
  const production = { question: 4, behind: "production" }, behind = { question: 4, behind: "test" }, unread = { question: 3 }, unnamed = { question: 4, unknown: true };
  const day = (...missing) => decide({ scheduled: true }, missing);
  assert.deepEqual(day(), { go: "five", red: false });
  assert.deepEqual(day(production), { go: "none", red: false });
  assert.deepEqual(day(production, behind), { go: "none", red: false });
  for (const missing of [[behind], [unread], [production, unread], [unnamed], [production, unnamed]]) assert.deepEqual(day(...missing), { go: "none", red: true });
  assert.deepEqual(decide({}, [production]), { go: "none", red: true }, "by hand it's red");
});
