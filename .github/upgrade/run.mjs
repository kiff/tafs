// The gate as upgrade.yml runs it: gate.mjs's questions, with GitHub, git and the servers behind them. It says every answer
// in the run's summary, gives the step's `go` (five, every or none), and exits 1 when the run ends there.
import { appendFileSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ask, decide, line } from "./gate.mjs";
import { carryAt } from "./carry.mjs";
import { gitAt } from "./git.mjs";
import { sourcesOf } from "./sources.mjs";

const env = process.env;
const root = fileURLToPath(new URL("../..", import.meta.url));
const git = gitAt(root);

async function api(path) {
  const r = await fetch(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/${path}`, {
    headers: { accept: "application/vnd.github+json", authorization: `Bearer ${env.GH_TOKEN}`, "x-github-api-version": "2022-11-28" },
    signal: AbortSignal.timeout(30_000),
  }).catch(() => { throw new Error(`GitHub didn't answer (${path})`); });
  if (!r.ok) throw new Error(`GitHub answered ${r.status} (${path})`);
  return r.json();
}
async function every(path) {
  const out = [];
  for (let page = 1; ; page++) {
    const got = await api(`${path}?per_page=100&page=${page}`);
    out.push(...got);
    if (got.length < 100) return out;
  }
}
const github = {
  workflow: async () => (await api("actions/workflows/upgrade.yml")).id,
  runs: async (flow, page) => (await api(`actions/workflows/${flow}/runs?branch=main&per_page=100&page=${page}`)).workflow_runs,
  run: (id) => api(`actions/runs/${id}`),
  jobs: async (id) => (await api(`actions/runs/${id}/jobs?per_page=100`)).jobs,
  approvals: (id) => api(`actions/runs/${id}/approvals`),
  pullsOf: (sha) => every(`commits/${sha}/pulls`),
  reviewsOf: (number) => every(`pulls/${number}/reviews`),
  // A read at an earlier head carries to the merged head by merge.sh's own test, on the pull request's own commits.
  carries: async (pull, at) => {
    git.fetchPull(pull.number);
    return carryAt(root).carries(at, pull.head.sha, env.GITHUB_SHA);
  },
};

/** The commit a server says it runs, on any answer of its own. */
const commitOf = (url, name) => async () => {
  if (!url) throw new Error(`${name}'s address isn't set`);
  const r = await fetch(`${url.replace(/\/$/, "")}/v1/recipes`, { redirect: "manual", signal: AbortSignal.timeout(20_000) })
    .catch(() => { throw new Error(`${name} didn't answer`); });
  await r.body?.cancel();
  return r.headers.get("tafs-commit") ?? "";
};

/** This checkout's sources, or an earlier commit's, unpacked beside the packages installed here. */
async function sourcesAt(sha) {
  if (sha === env.GITHUB_SHA) return sourcesOf(root);
  const dir = mkdtempSync(join(tmpdir(), "upgrade-"));
  try {
    git.unpack(sha, ["runtime", "contracts"], dir);
    symlinkSync(join(root, "runtime/node_modules"), join(dir, "runtime/node_modules"));
    return await sourcesOf(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// A run writes only when it's told to: anything but "false" is a dry one.
const how = { dry: env.DRY_RUN !== "false", every: env.TEST_ONLY !== "true" };
const run = {
  id: Number(env.GITHUB_RUN_ID), sha: env.GITHUB_SHA, actor: env.GITHUB_ACTOR, presser: env.GITHUB_TRIGGERING_ACTOR, every: how.every,
  words: env.OWNER_GO?.trim(), wordsCommit: env.OWNER_GO_COMMIT?.trim(), lookRun: env.LOOK_RUN?.trim(), goActors: env.OWNER_GO_ACTORS,
};
const servers = { production: commitOf(env.PRODUCTION_URL, "production"), test: commitOf(env.TEST_URL, "the test server") };

const { missing, says } = await ask(run, { git, github, servers, sourcesAt, now: Date.now() });
const { go, red } = decide(how, missing);
for (const m of missing) console.log(`::${red ? "error" : "warning"}::${line(m)}`);
const whole = [...says, ...(missing.length ? ["", "Missing:", ...missing.map((m) => `- ${line(m)}`)] : []), "",
  go !== "none" ? `Nothing is missing: ${go === "every" ? "every account" : "our five accounts"} can be written.`
    : missing.length ? "Nothing is written." : "A dry run: nothing is missing, and nothing is written."].join("\n");
console.log(whole);
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${whole}\n`);
if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `go=${go}\n`);
process.exitCode = red ? 1 : 0;
