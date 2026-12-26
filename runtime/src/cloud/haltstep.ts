import { checkSigned, DeletionStepError, type StepWanted } from "./kiffdeletion.js";

/**
 * KIFF's word that a person resumed a taf, or all of them, by a signature it took (kiff/cloud, docs/a-halt-has-one-keeper.md):
 * its own JWT type, signed with KIFF's permit keys, for one account, one agent or with none the whole account, one receiver and
 * a minute at most. It carries no hour and is no order: tafs cloud reads the halt back from KIFF with it (haltByStep), and acts
 * on what it reads.
 */
export const RESUME_STEP_TYPE = "kiff-resume-step+jwt";

/** The step checked for exactly this account and agent ("" is the whole account). */
export async function checkResumeStep(token: string | undefined, tenant: string, agent: string, want: StepWanted): Promise<{ id: string }> {
  const c = await checkSigned(token, RESUME_STEP_TYPE, tenant, want);
  if ((c.agent ?? "") !== agent) throw new DeletionStepError(401, "bad_step", "the step is for another agent");
  return { id: c.jti };
}
