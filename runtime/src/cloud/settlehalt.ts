import type { AgentsHalt } from "./agents.js";
import type { DeletionHalts } from "./kiffdeletion.js";
import type { KIFFHalt } from "./kiff.js";

/**
 * A halt has one keeper, KIFF; kiff/agents holds a copy, so that no run starts, and this brings the two in step
 * (docs/approvals.md, Halting). It lifts the copy only by a resume that KIFF took a signature for, later than the halt's last
 * press. "Running" alone lifts nothing: a halt pressed while KIFF didn't answer is one that KIFF never held.
 */

/** The hours are two servers' clocks: a press this much before the resume counts as after it, and stays halted. */
export const CLOCKS_MS = 2000;

/** The calls it makes of kiff/agents. */
export interface HaltCopy {
  halted(tenant: string, agent?: string): Promise<AgentsHalt>;
  resume(tenant: string, agent?: string, before?: string): Promise<AgentsHalt>;
}

export interface SettleHalt {
  tenant: string;
  /** The taf whose own halt it is; with none, the whole account's. */
  taf?: string;
  /** KIFF's halt of that taf's agent, or of the account; undefined when KIFF didn't say. */
  kiff: KIFFHalt | undefined;
  agents: HaltCopy;
  /** tafs cloud's own stops: an account being deleted, in the app or from KIFF's dashboard. */
  deletions?: { get(tenant: string): Promise<unknown> };
  deletionHalts?: DeletionHalts;
  /** Halts it in KIFF with the asking person's session, only where they may halt; with none, nothing is brought. */
  bring?: () => Promise<KIFFHalt>;
}

export interface SettledHalt {
  runtime: AgentsHalt;
  /** This call ended the halt: whoever called it says so, once. */
  lifted: boolean;
  /** KIFF's halt once the copy's was brought to it. */
  brought?: KIFFHalt;
}

/** The halt settled. What can't be read throws, and then nothing was lifted. */
export async function settleHalt(o: SettleHalt): Promise<SettledHalt> {
  const runtime = await o.agents.halted(o.tenant, o.taf);
  const on = o.taf ? runtime.own : runtime.tenant;
  const last = Date.parse((o.taf ? runtime.own_last_halted_at : runtime.tenant_last_halted_at) ?? "");
  const held = o.taf ? o.kiff?.own : o.kiff?.account;
  const resumed = Date.parse((o.taf ? o.kiff?.own_resumed_at : o.kiff?.account_resumed_at) ?? "");
  const stays = { runtime, lifted: false };
  if (!on || !o.kiff || held || Number.isNaN(last)) return stays;
  // tafs cloud's own stops come first, whatever KIFF has: the app's deletion until it's erased, and the dashboard's while its
  // record stands. Under that one a resume lifts the person's own halt in the record alone, so a restore brings back what
  // they last signed.
  if (await o.deletions?.get(o.tenant)) return stays;
  if (!o.taf) {
    const deleted = await o.deletionHalts?.get(o.tenant);
    if (deleted) {
      if (deleted.was_halted && resumed - CLOCKS_MS > Date.parse(deleted.at)) await o.deletionHalts!.resumed(o.tenant);
      return stays;
    }
  }
  if (resumed - CLOCKS_MS > last) {
    const after = await o.agents.resume(o.tenant, o.taf, new Date(resumed - CLOCKS_MS).toISOString());
    return { runtime: after, lifted: after.lifted === true };
  }
  return o.bring ? { ...stays, brought: await o.bring() } : stays;
}
