/**
 * A halt that nobody sees (b-tc-review-halt-alarm): a store review account halted by a person's Halt all and left so for
 * days, while the stores' reviewers could run nothing. Two lines in tafs cloud's log, each with no account or taf id:
 *
 * - `{"event":"halt_set"|"halt_lifted","account":"review"|"test"|"customer","scope":"account"|"taf","via":…}`, at each halt
 *   set or lifted through tafs cloud, so who halts what kind of account is counted;
 * - `{"event":"review_account_halted","scope":…,"hours":n}`, from the tick, once a review account (or one of its tafs) has
 *   been halted for an hour or more. The ops desk's alarm counts these (a log metric filter), so a review account left
 *   halted is seen within the hour, whether the halt came through tafs cloud or not.
 *
 * Which accounts are review or test accounts is a setting, never read from the account: the store review accounts are
 * TAFS_VOICE_REVIEW's (the same list that keeps Talk from them, voice.ts), and the test accounts TAFS_TEST_TENANTS, ";"
 * between tenant ids, read the same way. Any other account is a customer's. With neither set, every line says customer and
 * the tick reads nothing.
 */
import type { AgentsHalt } from "./agents.js";
import { voiceReview } from "./voice.js";

export type AccountKindOfHalt = "review" | "test" | "customer";

export interface HaltAccounts {
  review: string[];
  test: string[];
}

/** The review and test accounts, from tafs cloud's settings: a list read wrong (an entry that isn't a tenant id) is empty. */
export function haltAccountsFrom(env: Record<string, string | undefined>): HaltAccounts {
  return { review: voiceReview(env.TAFS_VOICE_REVIEW) ?? [], test: voiceReview(env.TAFS_TEST_TENANTS) ?? [] };
}

/** An account's kind for the halt's lines: review over test, a customer's when listed in neither (or nothing is set). */
export function kindOfAccount(a: HaltAccounts | undefined, tenant: string): AccountKindOfHalt {
  if (a?.review.includes(tenant)) return "review";
  if (a?.test.includes(tenant)) return "test";
  return "customer";
}

/** The line for a halt set or lifted: the account's kind, whether one taf or the whole account, and how. No id. */
export function haltLine(change: "set" | "lifted", kind: AccountKindOfHalt, scope: "account" | "taf", via: "halt" | "resume" | "report"): string {
  return JSON.stringify({ event: change === "set" ? "halt_set" : "halt_lifted", account: kind, scope, via });
}

/** An hour, the longest a review account may stay halted before the ops desk hears of it. */
export const REVIEW_HALT_ALARM_MS = 60 * 60 * 1000;

/** What the tick needs: the account's halt and its tafs' halts as kiff/agents keeps them, and its tafs. */
export interface HaltWatchDeps {
  halted(tenant: string, taf?: string): Promise<AgentsHalt>;
  tafs(tenant: string): Promise<string[]>;
  now: Date;
  log: (line: string) => void;
}

/**
 * The tick's read of each review account's halts: one `review_account_halted` line for the account's own halt, and one for
 * each of its tafs halted on their own, once an hour old. A halt kiff/agents gives no time for counts from the first tick
 * that sees it (`hours: 0`), never as not halted. A halt that can't be read logs `review_halt_unread`, so a read failing
 * every tick shows too. Only the listed review accounts are read: a handful, whatever the number of customers.
 */
export async function watchReviewHalts(a: HaltAccounts | undefined, d: HaltWatchDeps): Promise<{ read: number; halted: number }> {
  let read = 0;
  let halted = 0;
  const old = (h: AgentsHalt) => {
    if (!h.halted) return undefined;
    const at = h.halted_at ? Date.parse(h.halted_at) : NaN;
    if (Number.isNaN(at)) return 0;
    const ms = d.now.getTime() - at;
    return ms >= REVIEW_HALT_ALARM_MS ? Math.floor(ms / REVIEW_HALT_ALARM_MS) : undefined;
  };
  for (const tenant of a?.review ?? []) {
    try {
      const own = await d.halted(tenant);
      read++;
      const hours = old(own);
      if (hours !== undefined) {
        halted++;
        d.log(JSON.stringify({ event: "review_account_halted", scope: "account", hours }));
      }
      // The account's halt holds every taf: each taf's own is read only when the account itself isn't halted.
      if (own.halted) continue;
      for (const taf of await d.tafs(tenant)) {
        const h = await d.halted(tenant, taf);
        read++;
        const th = h.own ? old(h) : undefined;
        if (th !== undefined) {
          halted++;
          d.log(JSON.stringify({ event: "review_account_halted", scope: "taf", hours: th }));
        }
      }
    } catch {
      d.log(JSON.stringify({ event: "review_halt_unread" }));
    }
  }
  return { read, halted };
}
