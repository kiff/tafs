// Whether a change to what a definition is made from had its Security read, on the pull request, at the head that was merged.
// Only reviews count, never a comment: a review can be tied to a head, and GitHub says who wrote it.

import { READER } from "./who.mjs";

const first = (body) => (body ?? "").split("\n")[0].trim();
const live = (reviews) => reviews.filter((r) => r.state !== "DISMISSED" && r.state !== "PENDING")
  .sort((a, b) => a.submitted_at.localeCompare(b.submitted_at));

/**
 * Why a merged pull request can't be written to anybody yet, or undefined when it can. `pull` is GitHub's: its head is the
 * merged one. The read's line is exact, since two kinds of read are written under that login and only this one is Security's.
 */
export function unread(pull, reviews) {
  const head = pull.head.sha;
  // The reader writes "at" on a review of a pull request and "on" on a comment of its own: either names the head whole.
  const lines = [`Security ✅ on ${head}`, `Security ✅ at ${head}`];
  let read = false;
  for (const r of live(reviews).filter((r) => r.user?.login === READER)) {
    const says = first(r.body);
    if (lines.includes(says) && r.state !== "CHANGES_REQUESTED") read = true;
    // Later words of the same reader take it back: asked for changes, a "not yet" or a hold, or Security said of anything else.
    else if (r.state === "CHANGES_REQUESTED" || /\b(not yet|hold)\b/i.test(says) || /^Security\b/i.test(says)) read = false;
  }
  if (!read) return `no Security read of its merged head ${head.slice(0, 12)}`;
  if (pull.user?.login !== READER) return undefined;
  // The reader's own change: two more logins approved that same head, each by its last word.
  const last = new Map();
  for (const r of live(reviews)) if (r.state !== "COMMENTED" && r.user?.login && r.user.login !== READER) last.set(r.user.login, r);
  const approved = [...last.values()].filter((r) => r.state === "APPROVED" && r.commit_id === head).length;
  return approved >= 2 ? undefined : `written by ${READER}, so two others approve its merged head ${head.slice(0, 12)}: ${approved} did`;
}

/**
 * Each commit with its pull request, and why it can't be written yet when it can't. `pullsOf` and `reviewsOf` read GitHub. A
 * commit with no pull request merged as it is a change nobody read.
 */
export async function eachRead(commits, { pullsOf, reviewsOf }) {
  const out = [];
  for (const sha of commits) {
    const pull = (await pullsOf(sha)).find((p) => p.merged_at && p.base.ref === "main" && p.merge_commit_sha === sha);
    const why = pull ? unread(pull, await reviewsOf(pull.number)) : "a commit with no pull request: nobody read it";
    out.push({ sha, ...(pull ? { pull: pull.number } : {}), ...(why ? { why } : {}) });
  }
  return out;
}
