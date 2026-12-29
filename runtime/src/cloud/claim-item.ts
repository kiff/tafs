import type { AttributeValue } from "@aws-sdk/client-dynamodb";
import type { Claim } from "./handler.js";

/** A claimed draft as the table holds it. The tests' store keeps it this way too, so what one of them loses, both do. */
export const claimItem = (c: Claim): Record<string, AttributeValue> =>
  ({ secret: { S: c.secret }, name: { S: c.name }, agent: { S: c.agentID }, taf: { S: c.tafID }, ...(c.waits ? { waits: { BOOL: true } } : {}), ...(c.made ? { made: { BOOL: true } } : {}) });

/**
 * The claim that an item holds: whichever names its taf, whose key it's about. The other fields may be empty: a draft of
 * Coach's has no secret here, its agent is known once its key is claimed, and its name once its taf is made.
 */
export function claimOf(i: Record<string, AttributeValue> | undefined): Claim | undefined {
  if (!i?.taf?.S) return undefined;
  return { secret: i.secret?.S ?? "", name: i.name?.S ?? "", agentID: i.agent?.S ?? "", tafID: i.taf.S, ...(i.waits?.BOOL ? { waits: true } : {}), ...(i.made?.BOOL ? { made: true as const } : {}) };
}
