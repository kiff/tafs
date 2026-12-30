/**
 * The Upgrade: which accounts it writes, and each taf's record as its definition is built from it. The gate
 * (.github/upgrade/) always asks about this file, so what prepares a record, or keeps a run to the accounts it names,
 * belongs here and not in handler.ts, which is only a type here.
 */
import { type AgentDefinition, AgentsError, refused } from "./agents.js";
import { definitionOf, SETUP_JOB } from "./definition-of.js";
import type { Deps, Taf } from "./handler.js";
import { type Lang, LANGUAGES } from "./languages.js";
import { errorKind } from "./logsafe.js";
import { digest, ownerNotesIn } from "./tafdef.js";
import { neverAName } from "../jobs.js";

/**
 * What an upgrade did with one taf (kiff/tafs#69): its definition was current,
 * written (or, in a dry run, would be), left as it is since it's switching versions, put back to the one before (or would be), or it failed, with why.
 */
export interface UpgradeOutcome {
  tenant: string;
  taf: string;
  job: string;
  outcome: "current" | "written" | "would write" | "switching" | "back" | "would go back" | "failed";
  /** Why it failed, by kind only (`upgradeFailure`): the full message goes to the function's own log. */
  error?: string;
  /** Its Coach had been put back to the one before, and this Upgrade ended that. */
  hadGoneBack?: true;
  /** Its Coach was marked fresh by this Upgrade (`fresh`). */
  markedFresh?: true;
}

/** Where a pass stopped: the last taf it did. The next pass does those behind it. */
export interface UpgradeMark { tenant: string; taf: string }

/** What one pass did, and its mark when some are left (`next`). */
export interface UpgradePass { upgraded: UpgradeOutcome[]; next?: UpgradeMark }

/** How long before the function's end a pass begins no other taf: one can take kiff/agents several requests. */
export const UPGRADE_ROOM_MS = 15_000;

/** A reason this code gives for not upgrading a taf: its words name no account and no taf. */
class UpgradeError extends Error {}

/**
 * A failure as an upgrade reports it: by kind only, since the report reaches a
 * public log. An AWS error's message names the account (its ARN), and some of
 * kiff/agents' name the tenant, so neither message is kept here.
 */
function upgradeFailure(err: unknown): string {
  if (err instanceof UpgradeError) return err.message;
  if (err instanceof AgentsError) return `kiff/agents answered ${err.status}`;
  const name = err instanceof Error && err.name && err.name !== "Error" ? err.name : "an error";
  return `AWS or the runtime: ${name}`;
}

/** Storing the skills a definition names, before it's written: Coach's, and a taf's. handler.ts has both. */
export interface SkillStores {
  coach(tenant: string, deps: Deps, fresh?: boolean): Promise<void>;
  taf(tenant: string, skills: ReadonlyArray<{ name: string; version: string }>, deps: Deps): Promise<void>;
}

/**
 * The accounts an upgrade event names (upgrade.yml's test_accounts_only), when it names any: a list of
 * one or more non-empty ids. Anything else is an error, never read as every account.
 */
export function upgradeTenants(upgrade: { tenants?: unknown }): string[] | undefined {
  if (!("tenants" in upgrade)) return undefined;
  const t = upgrade.tenants;
  if (!Array.isArray(t) || t.length === 0 || !t.every((x) => typeof x === "string" && x.trim() !== "")) {
    throw new Error("upgrade.tenants names the accounts to upgrade: a list of one or more ids");
  }
  return t.map((x: string) => x.trim());
}

/**
 * The accounts whose Coach an upgrade marks fresh, when it names any: a list of one or more non-empty ids, each one it also
 * writes. A Coach marked fresh is the fresh Coach from then on, until a way back; no other account's is touched.
 */
export function upgradeFresh(upgrade: { fresh?: unknown }, tenants: readonly string[] | undefined): string[] | undefined {
  if (!("fresh" in upgrade)) return undefined;
  const f = upgrade.fresh;
  if (!Array.isArray(f) || f.length === 0 || !f.every((x) => typeof x === "string" && x.trim() !== "")) {
    throw new Error("upgrade.fresh names the accounts whose Coach is marked fresh: a list of one or more ids");
  }
  const named = f.map((x: string) => x.trim());
  if (tenants && !named.every((x) => tenants.includes(x))) throw new Error("upgrade.fresh names an account that upgrade.tenants doesn't");
  return named;
}

/**
 * Brings every taf's definition up to what this code builds (kiff/tafs#69), so
 * a change to the shared instructions, a job, KIFF's skill, the model or its
 * effort reaches the tafs owners already run, from their next run.
 *
 * It runs through the upgrade workflow, whose gate (.github/upgrade/) asks that
 * each change to a definition was read, that both servers run it, and, for every
 * account, a look and the owner's words. A taf is
 * written only when its built definition's digest differs from the one on its
 * record, since each write costs its next run a fresh prompt cache. One
 * started before the record kept its budget and start notes gets them once,
 * read back from the definition kiff/agents holds, so its budget is never
 * changed by an upgrade. A paused run carries on under the new definition
 * (kiff/agents builds the agent on each execution), at the cost of one fresh
 * prompt cache.
 * The definition is the agent's text, model and caps: its KIFF key and Cards
 * are never touched.
 *
 * With tenants, only those accounts: the workflow's first run and its daily one
 * (their list from a repository secret), which never reach any other account.
 * An empty list upgrades nothing, never every account.
 *
 * With `back`, the named accounts' Coaches go to the one they had before (`goBack`), and nothing else is touched. It
 * holds until an Upgrade that covers the account.
 *
 * One call of the function can't hold any number of tafs, so this is one pass: in the order of their ids, from behind
 * `after`, until `enough` says that the time is up. It always does one taf, so passes come to an end; the last names no `next`.
 */
export async function upgradePass(deps: Deps, opts: { dryRun: boolean; tenants?: readonly string[]; fresh?: readonly string[]; back?: boolean; after?: UpgradeMark; enough?: () => boolean }, stores: SkillStores): Promise<UpgradePass> {
  const out: UpgradeOutcome[] = [];
  const only = opts.tenants ? new Set(opts.tenants) : undefined;
  const fresh = new Set(opts.fresh ?? []);
  if (opts.back && fresh.size) throw new Error("a way back marks no Coach fresh");
  if (opts.back && !only) throw new Error(BACK_NAMES);
  if (only && only.size === 0) return { upgraded: out };
  const { after } = opts;
  for (const tenant of [...await deps.tafs.tenants()].sort()) {
    if (only && !only.has(tenant)) continue;
    if (after && tenant < after.tenant) continue;
    for (const taf of [...await deps.tafs.list(tenant)].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      if (taf.removing || (opts.back && taf.job !== SETUP_JOB)) continue;
      if (after && tenant === after.tenant && taf.id <= after.taf) continue;
      const last = out.at(-1);
      if (last && opts.enough?.()) return { upgraded: out, next: { tenant: last.tenant, taf: last.taf } };
      const one: UpgradeOutcome = { tenant, taf: taf.id, job: taf.job, outcome: "current" };
      try {
        if (opts.back) {
          one.outcome = await goBack(tenant, taf, deps, opts.dryRun);
          out.push(one);
          continue;
        }
        let record = taf;
        if (record.wentBack) {
          const { wentBack: _was, ...rest } = record;
          record = rest;
          one.hadGoneBack = true;
        }
        // Marked here, before its definition is built: from then on its Upgrades keep it fresh.
        if (record.job === SETUP_JOB && fresh.has(tenant) && !record.freshCoach) {
          record = { ...record, freshCoach: true };
          one.markedFresh = true;
        }
        let stored: AgentDefinition | undefined;
        if (taf.job !== SETUP_JOB && taf.budgetCents === undefined) {
          stored = await deps.agents.getAgent(tenant, taf.id);
          if (!stored) throw new UpgradeError("kiff/agents holds no definition for it");
          if (typeof stored.instructions !== "string" || !Number.isInteger(stored.max_cost_micro_usd / 10_000)) {
            throw new UpgradeError("its stored definition has no budget or instructions to keep");
          }
          const notes = ownerNotesIn(stored.instructions);
          record = { ...record, budgetCents: stored.max_cost_micro_usd / 10_000, ...(notes ? { ownerNotes: notes } : {}) };
        }
        // A taf whose sender is the account's (or names none, from before gap 18) takes the account's name as kept now:
        // its shown name, else its company. A name its owner gave it is left as it is.
        if (record.job !== SETUP_JOB && (!record.writesFor || record.writesForFrom === "account")) {
          const name = await accountNameKept(tenant, deps);
          if (name) record = { ...record, writesFor: name, writesForFrom: "account" };
          else {
            // No name now: it names no one, and stays the account's for the next one.
            const { writesFor: _was, ...rest } = record;
            record = { ...rest, writesForFrom: "account" };
          }
        }
        let want: AgentDefinition;
        try {
          want = definitionOf(record);
        } catch (err) {
          throw new UpgradeError(`its definition can't be built: ${(err as Error).message}`);
        }
        const wanted = digest(want);
        // A record with no digest yet: compare with what kiff/agents holds, so an
        // unchanged definition isn't written again.
        if (!record.definition) {
          stored ??= await deps.agents.getAgent(tenant, taf.id);
          if (stored && digest(stored) === wanted) record = { ...record, definition: wanted };
        }
        if (record.definition !== wanted) {
          one.outcome = opts.dryRun ? "would write" : "written";
          if (!opts.dryRun) {
            if (record.job === SETUP_JOB) {
              await stores.coach(tenant, deps, record.freshCoach === true);
              await keepTheOneBefore(tenant, taf.id, deps);
            } else await stores.taf(tenant, want.skills ?? [], deps);
            await deps.agents.putAgent(tenant, taf.id, want);
            record = { ...record, definition: wanted };
          }
        }
        if (!opts.dryRun && JSON.stringify(record) !== JSON.stringify(taf)) await deps.tafs.put(tenant, record);
      } catch (err) {
        // kiff/agents keeps a switching taf's definition as it is until the switch ends: it's for a later Upgrade.
        if (refused(err, "switching") && err.code) one.outcome = "switching";
        else {
          one.outcome = "failed";
          one.error = upgradeFailure(err);
          console.error(`upgrade: ${tenant} ${taf.id}:`, errorKind(err)); // the function's own log, which is private
        }
      }
      out.push(one);
    }
  }
  return { upgraded: out };
}

/**
 * A Coach from before its versions were kept has none, and a write would leave nothing to go back to. So what it is now is
 * stored first: as its version 1, and as the next one, which nothing else asks for. From then on each write adds its own.
 */
async function keepTheOneBefore(tenant: string, id: string, deps: Deps): Promise<void> {
  const now = await deps.agents.getAgent(tenant, id);
  if (!now || now.version) return;
  await deps.agents.createVersion(tenant, id, { definition: now, note: "As it was", by: "upgrade" }).catch((err: unknown) => {
    // One that kiff/agents wouldn't take today, such as one naming a page that's gone, is nothing to go back to, and no reason to stay on it.
    if (!(err instanceof AgentsError && err.status === 400)) throw err;
    console.error(`upgrade: ${tenant} ${id}: the one before isn't kept:`, errorKind(err));
  });
}

/**
 * Puts an account's Coach back to the last one it had that wasn't this one, as a new version: a write, so a run that waits
 * for its person goes on and is answered under it, where a switch of versions would wait for that run to end.
 *
 * The record goes first. It names the version left, so a second try after a failure knows whether the write came through,
 * and one asked for again never puts the account forward.
 */
async function goBack(tenant: string, taf: Taf, deps: Deps, dryRun: boolean): Promise<UpgradeOutcome["outcome"]> {
  const { versions } = await deps.agents.versions(tenant, taf.id);
  const live = versions.find((v) => v.live);
  if (live && taf.wentBack && live.digest !== taf.wentBack) return "current";
  const before = live && versions.filter((v) => v.n < live.n && v.digest !== live.digest).at(-1);
  if (!live || !before) throw new UpgradeError("it has no version before this one");
  if (dryRun) return "would go back";
  const { version: _n, ...definition } = (await deps.agents.getVersion(tenant, taf.id, before.n)).definition;
  // Back to the one before is back to today's Coach too: a fresh mark ends with it.
  const { freshCoach: _fresh, ...kept } = taf;
  await deps.tafs.put(tenant, { ...kept, definition: digest(definition), wentBack: live.digest });
  await deps.agents.putAgent(tenant, taf.id, definition);
  return "back";
}

const BACK_NAMES = "go_back names the accounts to put back: a list of one or more ids";

/**
 * What the upgrade workflow asks for. `tenants` names the accounts to write; without it, every account. `after` is the last
 * pass's `next`.
 */
export interface UpgradeAsked { dry_run?: boolean; tenants?: unknown; fresh?: unknown; after?: unknown }

/**
 * Which of the two an event asks for: `upgrade`, or `go_back` for the way back of the accounts it names. The way back is a
 * request of its own and no field of an upgrade: a server from before it answers it with nothing, where it would have read
 * past a field and written those accounts forward.
 */
export function upgradeAskedBy(event: unknown): { asked: UpgradeAsked; back: boolean } | undefined {
  if (typeof event !== "object" || event === null || "requestContext" in event) return undefined;
  const { upgrade, go_back } = event as { upgrade?: unknown; go_back?: unknown };
  if (upgrade !== undefined && go_back !== undefined) throw new Error("an upgrade or a way back, never both");
  const asked = upgrade ?? go_back;
  return typeof asked === "object" && asked !== null ? { asked, back: upgrade === undefined } : undefined;
}

/** Where the last pass stopped, when the event says so. Anything else there is an error, never read as the beginning. */
export function upgradeAfter(asked: { after?: unknown }): UpgradeMark | undefined {
  if (!("after" in asked)) return undefined;
  const { tenant, taf } = (asked.after ?? {}) as Partial<Record<keyof UpgradeMark, unknown>>;
  if (typeof tenant !== "string" || !tenant || typeof taf !== "string" || !taf) throw new Error("upgrade.after is where the last pass stopped, as it said it");
  return { tenant, taf };
}

/** One pass of the upgrade as the workflow asked for it, ended before the time is up. It writes only when told `dry_run: false`. */
export async function runUpgrade(asked: UpgradeAsked, deps: () => Deps, stores: SkillStores, remaining: () => number, back = false): Promise<UpgradePass> {
  // Checked before anything is read: a malformed list or mark is refused, never taken as every account or the beginning.
  const tenants = upgradeTenants(asked), after = upgradeAfter(asked), fresh = upgradeFresh(asked, tenants);
  if (back && !tenants) throw new Error(BACK_NAMES);
  if (back && fresh) throw new Error("a way back marks no Coach fresh");
  try {
    return await upgradePass(deps(), {
      dryRun: asked.dry_run !== false, ...(tenants ? { tenants } : {}), ...(fresh ? { fresh } : {}), ...(back ? { back } : {}), ...(after ? { after } : {}), enough: () => remaining() < UPGRADE_ROOM_MS,
    }, stores);
  } catch (err) {
    // Listing the accounts failed. The caller's log is public: it gets the kind, and CloudWatch the rest.
    console.error("upgrade:", errorKind(err));
    throw new Error(`the upgrade couldn't list the tafs: ${upgradeFailure(err)}`);
  }
}

export const shownNameKey = (tenant: string) => `${tenant}#shown-name`;

/** The account's name a taf writes for when its owner named none, as tafs cloud keeps it: the shown name, else the company's. */
export async function accountNameKept(tenant: string, deps: Deps): Promise<string | undefined> {
  const shown = await deps.coach?.get(shownNameKey(tenant)).catch(() => undefined);
  return typeof shown === "string" && shown && !neverAName(shown) ? shown : companyOf(tenant, deps);
}

/** The account's company name tafs cloud keeps, or undefined. */
async function companyOf(tenant: string, deps: Deps): Promise<string | undefined> {
  const v = await deps.coach?.get(companyKey(tenant)).catch(() => undefined);
  return typeof v === "string" && v && !neverAName(v) ? v : undefined;
}

export const companyKey = (tenant: string) => `${tenant}#company`;

/** The account's language tafs cloud keeps; English until one is seen. */
export async function languageKept(tenant: string, deps: Deps): Promise<Lang> {
  const v = await deps.coach?.get(languageKey(tenant)).catch(() => undefined);
  return typeof v === "string" && (LANGUAGES as readonly string[]).includes(v) ? (v as Lang) : "en";
}

export const languageKey = (tenant: string) => `${tenant}#lang`;
