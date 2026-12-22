/**
 * The Card's lines (design/card-lines.md): the lines the person reads about what a taf may do, by category. KIFF draws
 * them from the draft's Cards, in the person's language (kiff/cloud#802), and serves them with the draft; Coach writes none
 * and tafs cloud checks none, since lines drawn from the Cards can't say what the Cards don't do.
 *
 * Where they're on for an account, the person agrees once, with the approval's own tap on the lines they read (rules.ts
 * rulesAgreement, `approveAgrees`), and Coach's start says so (CARD_LINES_LINE).
 */

/**
 * Whether the Card's lines are on for this account (`TAFS_CARD_LINES`): `on` for every account, or the accounts it's on
 * for, joined with `+` (or `;`), as `TAFS_PHONE_TENANTS` is. Unset or `off`, no account: the rules are agreed with their
 * own Agree before the draft.
 */
export function cardLinesOn(tenant?: string): boolean {
  const v = (process.env.TAFS_CARD_LINES ?? "").trim();
  if (v === "on") return true;
  if (!v || v === "off" || !tenant) return false;
  return v.split(/[+;,]/).map((t) => t.trim()).filter(Boolean).includes(tenant);
}

/** The line Coach's start carries where the Card's lines are on: the approval is the agreement, with no separate Agree. */
export const CARD_LINES_LINE = "The Card's lines are on for this account (from tafs cloud, cards).";
