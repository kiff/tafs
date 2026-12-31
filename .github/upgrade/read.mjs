// Whether a change to what a definition is made from had its Security read, on the pull request, at the head that was merged.
// Only reviews count, never a comment: a review can be tied to a head, and GitHub says who wrote it.

import { READER } from "./who.mjs";

const first = (body) => (body ?? "").split("\n")[0].trim();
const live = (reviews) => reviews.filter((r) => r.state !== "DISMISSED" && r.state !== "PENDING")
  .sort((a, b) => a.submitted_at.localeCompare(b.submitted_at));

/**
 * The head the reader's standing Security read names, or undefined. Its line is exact, since two kinds of read are written
 * under that login and only this one is Security's: "Security ✅ at <head>" on a review, "on" on a comment of its own, the
 * head whole. Later words of the same reader take it back: asked for changes, a "not yet" or a hold, or Security said of
 * anything else.
 */
export function readHead(reviews) {
  let at;
  for (const r of live(reviews).filter((r) => r.user?.login === READER)) {
    const says = first(r.body);
    const named = /^Security ✅ (?:on|at) ([0-9a-f]{40})$/.exec(says)?.[1];
    if (named && r.state !== "CHANGES_REQUESTED") at = named;
    else if (r.state === "CHANGES_REQUESTED" || /\b(not yet|hold)\b/i.test(says) || /^Security\b/i.test(says)) at = undefined;
  }
  return at;
}

/**
 * Why a merged pull request can't be written to anybody yet, or undefined when it can. `pull` is GitHub's: its head is the
 * merged one. A read at an earlier head counts only where `carried` says it carries to that head, by merge.sh's own test
 * (carry.mjs): the pull request's own diff the same, and every commit after it a merge of main that git made by itself.
 */
export function unread(pull, reviews, carried = false) {
  const head = pull.head.sha;
  const at = readHead(reviews);
  if (!(at === head || (at && carried))) return `no Security read of its merged head ${head.slice(0, 12)}`;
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
export async function eachRead(commits, { pullsOf, reviewsOf, carries = async () => false }) {
  const out = [];
  for (const sha of commits) {
    const pull = (await pullsOf(sha)).find((p) => p.merged_at && p.base.ref === "main" && p.merge_commit_sha === sha);
    const reviews = pull ? await reviewsOf(pull.number) : [];
    const at = pull ? readHead(reviews) : undefined;
    // A read at an earlier head is asked whether it carries; one that can't be told carries nothing.
    const carried = !!(pull && at && at !== pull.head.sha && await carries(pull, at).catch(() => false));
    const why = pull ? unread(pull, reviews, carried) : "a commit with no pull request: nobody read it";
    out.push({ sha, ...(pull ? { pull: pull.number } : {}), ...(why ? { why } : {}) });
  }
  return out;
}
