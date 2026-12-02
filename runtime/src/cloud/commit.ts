import { readFileSync } from "node:fs";

/**
 * The commit this code was built from, as the deploy wrote it beside the bundle (`commit`, runtime.yml): its first 12
 * hex characters, or "" when there's none (a local build, a test). Read once, at load.
 */
export function commitOf(read: () => string = () => readFileSync(new URL("./commit", import.meta.url), "utf8")): string {
  try {
    const sha = read().trim().toLowerCase();
    return /^[0-9a-f]{12,40}$/.test(sha) ? sha.slice(0, 12) : "";
  } catch {
    return "";
  }
}

const COMMIT = commitOf();

/**
 * Every answer says which commit answered it (`tafs-commit`), so a deploy reads back by header as KIFF's does
 * (`kiff-commit`). Nothing when the commit isn't known.
 */
export function withCommit<T extends { headers: Record<string, string> }>(r: T, commit = COMMIT): T {
  return commit ? { ...r, headers: { ...r.headers, "tafs-commit": commit } } : r;
}
