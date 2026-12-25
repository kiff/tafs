/**
 * One yes for a version and its Card (docs/secure-connection.md): the phone signs the switch to the version and KIFF's
 * confirm of its Card together, with one fingerprint. The switch's own signature names the confirm by its hash (`with`),
 * and KIFF's half comes beside it, in a header of its own. tafs cloud writes the confirm itself, from the draft as KIFF
 * serves it, so nothing a caller wrote is ever sent to KIFF under that signature.
 */
import { createHash } from "node:crypto";
import { v3Of } from "./doors/install-door.js";
import { KIFF_API, type Fetch } from "./kiff.js";

/** The header that carries KIFF's half, as Node lowercases it. */
export const CONFIRM_SIGNATURE = "kiff-confirm-signature";
/** Longer than any signature the phone makes. */
const SIGNATURE_MAX = 4096;

export class TogetherError extends Error {
  constructor(readonly code: "signed_together_invalid" | "signed_together_mismatch", message: string) {
    super(message);
  }
}

/** A draft at the version its person read. */
export interface DraftAt {
  id: string;
  version: string;
}

const sum = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
export const confirmPath = (draft: string) => `/v1/me/agent-drafts/${encodeURIComponent(draft)}/confirm`;

/** The confirm's body, to the byte: the phone hashes this same text. `after_with` has KIFF take it only after the switch's own signature. */
export const confirmBody = (version: string) => JSON.stringify({ version, after_with: true });

/** A request as KIFF's device signatures word it. */
export const kiffMessage = (tenant: string, method: string, uri: string, body: string, at: string) =>
  ["kiff.request.v1", tenant, method, uri, sum(body), at].join("\n");

/**
 * That a switch and a confirm were signed together, with one signature, and are these two: each half names the other's
 * message. KIFF checks the signature itself, once for the switch and once for the confirm.
 */
export function checkTogether(own: { signature: string; method: string; uri: string; body: string }, confirm: string, draft: DraftAt, tenant: string): void {
  const mine = own.signature.length > SIGNATURE_MAX ? undefined : v3Of(own.signature);
  const theirs = confirm.length > SIGNATURE_MAX ? undefined : v3Of(confirm);
  if (!mine || !theirs) throw new TogetherError("signed_together_invalid", "a version and its Card are signed together with one fingerprint, each half naming the other");
  const card = sum(kiffMessage(tenant, "POST", confirmPath(draft.id), confirmBody(draft.version), mine.at));
  const act = sum(kiffMessage(tenant, own.method, own.uri, own.body, mine.at));
  if (mine.with !== card || theirs.with !== act || theirs.signature !== mine.signature || theirs.at !== mine.at) {
    throw new TogetherError("signed_together_mismatch", "this isn't the Card that was signed with the version");
  }
}

/** Sends KIFF the confirm as its person signed it, and answers with KIFF's status alone: 0 when no answer came. */
export async function sendConfirm(token: string, draft: DraftAt, signature: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<number> {
  try {
    const res = await doFetch(`${base}${confirmPath(draft.id)}`, {
      method: "POST",
      redirect: "manual",
      headers: { authorization: `Bearer ${token}`, accept: "application/json", "content-type": "application/json", "KIFF-Device-Signature": signature },
      body: confirmBody(draft.version),
    });
    return res.status;
  } catch {
    return 0;
  }
}
