import { checkSigned, DeletionStepError, type StepWanted } from "./kiffdeletion.js";

/**
 * KIFF's word that a person approved a draft, by a yes it verified (kiff/cloud, docs/a-yes-is-told-by-kiff.md): its own JWT
 * type, signed with KIFF's permit keys, for one account, one draft, one receiver and a minute at most. It's no order and says
 * nothing of what was approved: tafs cloud reads the draft back from KIFF with it (approvedByStep), and acts on what it reads.
 */
export const APPROVED_STEP_TYPE = "kiff-approved-step+jwt";

/** The step checked for exactly this account and draft. */
export async function checkApprovedStep(token: string | undefined, tenant: string, draft: string, want: StepWanted): Promise<{ id: string }> {
  const c = await checkSigned(token, APPROVED_STEP_TYPE, tenant, want);
  if (!draft || c.draft !== draft) throw new DeletionStepError(401, "bad_step", "the step is for another draft");
  return { id: c.jti };
}
