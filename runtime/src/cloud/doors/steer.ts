/**
 * The owner writing by a door while a run of theirs works in the taf (docs/doors.md, "The owner writing while the taf
 * works"): their message goes to that run, which reads it at its next step, as a message typed in the app's chat does
 * (`POST /v1/tafs/{id}/steer`). Its answer still goes back to them by the door they wrote through, once that run ends.
 *
 * Only the owner's own proven message does: a writer's message (paired or not) is never the owner's words, so it never
 * steers a run; it stays its own run and case, as before. Behind its own switch (TAFS_DOOR_STEER, "on", and
 * TAFS_DOOR_STEER_TENANTS for some accounts only), off by default.
 *
 * Decided by run state alone: the owner's newest run of the taf that is still at work (PENDING or RUNNING). A run paused
 * for them isn't at work: their message starts its own run, as before. Nothing reads what the message says.
 */
import { AgentsError, type Run } from "../agents.js";

/** Who gets it, from tafs cloud's settings: the switch, and the accounts when the list names some. */
export interface DoorSteerSwitch {
  on: boolean;
  tenants?: string[];
}

/** The switch from tafs cloud's settings: TAFS_DOOR_STEER ("on") and TAFS_DOOR_STEER_TENANTS (";" between tenant ids). */
export function doorSteerFrom(env: Record<string, string | undefined>): DoorSteerSwitch {
  const tenants = (env.TAFS_DOOR_STEER_TENANTS ?? "").split(";").map((x) => x.trim()).filter(Boolean);
  return { on: env.TAFS_DOOR_STEER === "on", ...(tenants.length ? { tenants } : {}) };
}

/** Whether the owner's door messages on this account go to their run at work. */
export function doorSteerOn(s: DoorSteerSwitch | undefined, tenant: string): boolean {
  return !!s?.on && (!s.tenants || s.tenants.includes(tenant));
}

/** The owner's run of the taf at work now, newest first from kiff/agents' list: none when nothing of theirs works. */
export function ownerRunAtWork(runs: ReadonlyArray<Run>, owner: string): Run | undefined {
  return runs.find((r) => r.requester?.kind === "member" && r.requester.id === owner && (r.status === "PENDING" || r.status === "RUNNING"));
}

/**
 * Whether the run took the message written to it under `key`, as kiff/agents keeps it on the run, marked taken at a
 * checkpoint: undefined when the run keeps no entry under that key (a kiff/agents that keeps no keys), which reads as
 * read, so its answer goes back as before rather than nothing going.
 */
export function steerTaken(r: Pick<Run, "steering">, key: string): boolean | undefined {
  const mine = (r.steering ?? []).find((s) => s.key === key);
  return mine ? mine.taken === true : undefined;
}

/** The words of the message written to the run under `key`, if it never took them: what a run of its own then starts with. */
export function untakenSteer(r: Pick<Run, "steering">, key: string): string | undefined {
  return (r.steering ?? []).find((s) => s.key === key && s.taken !== true)?.text;
}

/** A refusal that means the run won't take it (it ended, or holds as many as it takes): the message starts its own run. */
export function steerRefused(err: unknown): boolean {
  return err instanceof AgentsError && (err.status === 409 || err.status === 404);
}
