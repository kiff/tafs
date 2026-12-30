import type { Run } from "./agents.js";
import { isSettled } from "./agents.js";

/**
 * Who a paused run waits on. A run pauses on the person (a card for their answer, or a call KIFF holds for them) or on
 * the other side (a sent call whose outcome comes as the vendor's event, `kind: "event"`). Only the first is "needs
 * you": a run that waits on nothing but the vendor's event waits on them. A run whose requirements aren't read is taken
 * as waiting on the person, as tafs cloud says it everywhere else.
 */
export function pausedOn(r: Pick<Run, "requirements">): "you" | "them" {
  const open = (r.requirements ?? []).filter((q) => !isSettled(q));
  return open.length && open.every((q) => q.kind === "event") ? "them" : "you";
}
