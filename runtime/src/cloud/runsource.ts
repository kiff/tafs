import { createHash } from "node:crypto";

/**
 * A run's source as kiff/agents takes it on a run start (server/runs.go startRun and sourceName): 1 to 64 of a-z, 0-9,
 * '.', '_' and '-', and only with a dedup_key. Anything else is 400 and the run never starts, so a source tafs cloud builds
 * from an id (a proposal's, a run's) is never the id itself, which may hold an upper-case letter, a ':' or be long. The
 * rule is vectors/agents-run-source.json, which the tests check these against and the fake kiff/agents enforces.
 */
export const RUN_SOURCE = { maxLength: 64, chars: "abcdefghijklmnopqrstuvwxyz0123456789._-", maxDedupKey: 256 } as const;

/** Whether kiff/agents takes this as a run's source. */
export function isRunSource(source: string): boolean {
  return source.length >= 1 && source.length <= RUN_SOURCE.maxLength && [...source].every((c) => RUN_SOURCE.chars.includes(c));
}

/**
 * A source for one thing by its id: `{kind}.` and 32 hex of the id's sha256, so it fits kiff/agents' rule whatever the id
 * is, and the same id always gives the same source. `kind` is a-z only.
 */
export function idSource(kind: string, id: string): string {
  return `${kind}.${createHash("sha256").update(id).digest("hex").slice(0, 32)}`;
}

const hash = (text: string, hex: number) => createHash("sha256").update(text).digest("hex").slice(0, hex);

/**
 * A hand-off's source (delivery.ts): `handoff.{taf}.` and 24 hex of the hand-off's dedup key, so each hand-off, and each
 * Send again, has its own. The taf that handed the work on stays readable ("Handed by Rae"); which of its runs did is kept in
 * tafs cloud's store under this source (delivery.ts handoffLink), since a taf's and a run's ids don't both fit in 64. A taf
 * id that doesn't fit (it never happens: `taf-` and 20 hex) is left out, and the hand-off reads as from another taf.
 */
export function handoffSource(taf: string, dedupKey: string): string {
  const name = /^[a-z0-9-]{1,31}$/.test(taf) ? `${taf}.` : "";
  return `handoff.${name}${hash(dedupKey, 24)}`;
}

/** The taf a hand-off's source names, or undefined. */
export function handoffTaf(source: string | undefined): string | undefined {
  return /^handoff\.([a-z0-9-]{1,31})\.[0-9a-f]{24}$/.exec(source ?? "")?.[1];
}

/** Whether a run's source is a hand-off's. */
export function isHandoffSource(source: string | undefined): boolean {
  return /^handoff\.(?:[a-z0-9-]{1,31}\.)?[0-9a-f]{24}$/.test(source ?? "");
}

/**
 * A delivery retry's source (delivery.ts): `delivery.` and 32 hex of the run it retries and the place, so every retry of one
 * place shares it. Which run and place is kept in tafs cloud's store under this source (delivery.ts retryLink).
 */
export function retrySource(run: string, key: string): string {
  return `delivery.${hash(`${run}\n${key}`, 32)}`;
}

/** Whether a run's source is a delivery retry's. */
export function isRetrySource(source: string | undefined): boolean {
  return /^delivery\.[0-9a-f]{32}$/.test(source ?? "");
}

/** Whether a run's source is a pay's turn (payoutcome.ts paySource): `pay.` and 32 hex. */
export function isPaySource(source: string | undefined): boolean {
  return /^pay\.[0-9a-f]{32}$/.test(source ?? "");
}
