/**
 * Install line B's reads and its Go back (docs/coach-grant.md): what tafs cloud reads, as the service, to judge an
 * install the owner isn't there to sign (grant.ts unattendedInstall), and the one-tap Go back the owner gets after one.
 * Everything here fails closed: a read that's missing or not of its one passing shape waits for the owner.
 */
import { randomBytes } from "node:crypto";
import type { CardRevision } from "./agents.js";
import type { CoachStore } from "./coach.js";
import type { CardInForce, GatewayTool } from "./version-change.js";

/** Line B is on only when TAFS_INSTALL_LINE_B is exactly "on": unset, "", "ON", "true" or anything else is off. */
export function lineBOn(env: Record<string, string | undefined> = process.env): boolean {
  return env.TAFS_INSTALL_LINE_B === "on";
}

/**
 * The tools as line B weighs them: a tool only reads when the gateway marks it read only and names its vendor tool, from
 * KIFF's record of the approved connection (dev.kiff/vendor_tool, passed on by kiff/agents as `vendor_tool`), so its
 * vendor name can be checked for a read that sends words out (cardsHoldEveryWrite). The read-only mark can only make a
 * tool a write: without a vendor name, `read_only: true` proves nothing, and the tool counts as a write. Undefined (no
 * list read) stays undefined, which never holds.
 */
export function lineBTools(tools: readonly GatewayTool[] | undefined): GatewayTool[] | undefined {
  if (!Array.isArray(tools)) return undefined;
  return tools.map((t) => {
    const vendor = typeof t?.vendor_tool === "string" ? t.vendor_tool.trim() : "";
    return { name: t?.name, ...(vendor ? { vendor_tool: vendor } : {}), read_only: t?.read_only === true && vendor !== "" };
  });
}

const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** An action that moves money, by KIFF's name for it. A name that only looks like one waits for the owner. */
const MONEY_ACTION = /pay|purchase|buy|checkout|charge|refund|transfer|invoice|payout|subscri/;

/**
 * Whether a Card in force pays or buys: any line on it that counts something other than calls (an amount, a sum), on
 * the Card or on a grant's each-call limit, or an action that moves money. Undefined when they can't be judged: no list,
 * or a Card that isn't one (no grants list), which waits for the owner as unread.
 */
export function cardsPayOrBuy(cards: readonly CardInForce[] | undefined): boolean | undefined {
  if (!Array.isArray(cards)) return undefined;
  let money = false;
  for (const card of cards) {
    if (!card || typeof card !== "object" || !Array.isArray(card.grants)) return undefined;
    const grants = card.grants as Array<{ action?: unknown; per_action_max?: unknown } | null>;
    const lines = [...list(card.aggregates), ...list(card.limits), ...grants.flatMap((g) => list(g?.per_action_max))];
    if (lines.some((l) => fold((l as { quantity?: unknown } | null)?.quantity) !== "count")) money = true;
    if (grants.some((g) => MONEY_ACTION.test(fold(g?.action)))) money = true;
  }
  return money;
}

/** The Card revisions in force, as a switch records them. Undefined when a Card has no id or revision. */
export function revisionsOf(cards: ReadonlyArray<{ id?: unknown; revision?: unknown }> | undefined): CardRevision[] | undefined {
  if (!Array.isArray(cards) || !cards.length) return undefined;
  const out: CardRevision[] = [];
  for (const c of cards) {
    if (typeof c?.id !== "string" || !c.id || !Number.isInteger(c.revision)) return undefined;
    out.push({ id: c.id, revision: c.revision as number });
  }
  return out;
}

/** How long the owner's Go back works after an unattended install. */
export const GO_BACK_MS = 24 * 3600_000;

/** One unattended install's Go back: back from version `to` to `from`, under the Cards `from` ran under. */
export interface GoBack {
  taf: string;
  from: number;
  to: number;
  /** The Cards in force at the install, which it didn't change: going back runs `from` under them. */
  cards: CardRevision[];
  until: string;
}

const goBackKey = (tenant: string, token: string) => `${tenant}#install-back#${token}`;
const goBackUsedKey = (tenant: string, token: string) => `${tenant}#install-back-used#${token}`;

/** Keeps a new Go back for 24 hours, and answers its token: 32 random bytes, hex, never derived from the versions. */
export async function keepGoBack(store: CoachStore, tenant: string, b: Omit<GoBack, "until">, now: Date): Promise<{ token: string; until: Date }> {
  const token = randomBytes(32).toString("hex");
  const until = new Date(now.getTime() + GO_BACK_MS);
  await store.put(goBackKey(tenant, token), { ...b, until: until.toISOString() } satisfies GoBack, until);
  return { token, until };
}

/** Why a Go back does nothing. */
export type GoBackRefusal = "not_found" | "expired" | "other_taf" | "other_version" | "moved_on" | "cards_changed" | "used";

/**
 * Takes a Go back, once: it must be this taf's, back to version `from` as asked, within its 24 hours, and the install it
 * undoes must still be the latest (version `to` live, no switch under way), under the same Cards: the Cards in force now
 * (`cards`, read by the caller) are the ones at the install, at the same revisions, so going back never records a
 * version under Cards that aren't in force. The token is spent only then: a second tap, or one after a later install or
 * a Card change, does nothing. The caller makes `from` live under `cards` on "ok".
 */
export async function takeGoBack(store: CoachStore, tenant: string, token: string, taf: string, from: number,
  now: { live: number | undefined; switching: boolean; cards: readonly CardRevision[]; at: Date }): Promise<{ ok: true; back: GoBack } | { ok: false; why: GoBackRefusal }> {
  if (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token)) return { ok: false, why: "not_found" };
  const kept = await store.get(goBackKey(tenant, token)) as GoBack | undefined;
  if (!kept || typeof kept !== "object" || !Number.isInteger(kept.from) || !Number.isInteger(kept.to) || !Array.isArray(kept.cards)) return { ok: false, why: "not_found" };
  if (kept.taf !== taf) return { ok: false, why: "other_taf" };
  if (kept.from !== from) return { ok: false, why: "other_version" };
  const until = Date.parse(kept.until);
  if (!(now.at.getTime() < until)) return { ok: false, why: "expired" };
  if (now.switching || now.live !== kept.to) return { ok: false, why: "moved_on" };
  if (!sameRevisions(now.cards, kept.cards)) return { ok: false, why: "cards_changed" };
  if (!(await store.once(goBackUsedKey(tenant, token), new Date(until)))) return { ok: false, why: "used" };
  return { ok: true, back: kept };
}

/** Whether two lists name the same Cards at the same revisions, in any order. */
function sameRevisions(a: readonly CardRevision[], b: readonly CardRevision[]): boolean {
  const key = (cs: readonly CardRevision[]) => cs.map((c) => `${c?.id}@${c?.revision}`).sort().join(",");
  return Array.isArray(a) && Array.isArray(b) && a.length > 0 && key(a) === key(b);
}
