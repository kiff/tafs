// Connect apps (docs/web.md, "Connect apps"; tafs-macos Sources/App/connections/ConnectAppsView.swift): tafs cloud's
// catalog page, the account's own apps first (Yours), then the rest (Discover). Apps connect through Coach, so every row's
// button opens Coach's chat with its first message written; the web has no Connect button of its own.

import { cloudGet } from "./cloud.js";

const YOURS = new Set(["connected", "signed_in", "needs_reconnect"]);
const text = (v) => (typeof v === "string" ? v : undefined);

/** One app's row: its title, its status words' kind, who uses it, and whether its button opens Coach. */
function appRow(a) {
  const title = text(a?.title) ?? text(a?.name);
  if (!title) return undefined;
  const state = text(a.state) ?? "available";
  const yours = YOURS.has(state) || a.connected === true || typeof a.grant === "string";
  const usedBy = Array.isArray(a.used_by) ? a.used_by.map((u) => text(u?.name)).filter(Boolean) : [];
  return {
    key: text(a.entry) ?? title,
    title,
    name: text(a.name) ?? title,
    // What this entry of the app is, under its name; how it connects (`method`, else `how`: "key" takes a key); whose it
    // is, in tafs cloud's words: the iPad's `subtitle`, `takesKey` and `whose`.
    subtitle: text(a.subtitle)?.trim() || undefined,
    takesKey: (text(a.method) ?? text(a.how)) === "key",
    whose: text(a.whose)?.trim() || undefined,
    state,
    yours,
    // tafs cloud's words for who uses it ("" means say nothing); else the tafs it names.
    usage: text(a.used_by_words) ?? undefined,
    usedBy,
    // An app an operator sets up first: its own line, and no button.
    setupLine: state === "needs_setup" ? text(a.words) : undefined,
    asksCoach: state !== "needs_setup" && state !== "connected" && a.connected !== true,
  };
}

/** A page of tafs cloud's answer as the page draws it: `{yours, discover, byKey, next}`. */
export function readApps(data) {
  const rows = (Array.isArray(data?.apps) ? data.apps : []).map(appRow).filter(Boolean);
  return {
    yours: rows.filter((r) => r.yours),
    discover: rows.filter((r) => !r.yours),
    byKey: data?.by_key === true,
    // The provider's next page: its cursor, with the provider it's for, both passed back as they came.
    next: typeof data?.next_cursor === "string" && data.next_cursor ? { cursor: data.next_cursor, provider: text(data.provider) } : undefined,
  };
}

/** One page (`GET /v1/connect/apps?q=&provider=&cursor=`): `{page}` or `{status}`. */
export async function readAppsPage(ctx, { q = "", next } = {}) {
  const query = new URLSearchParams({ q: q.slice(0, 80) });
  if (next?.provider) query.set("provider", next.provider);
  if (next?.cursor) query.set("cursor", next.cursor);
  const r = await cloudGet({ ...ctx, path: "/v1/connect/apps?" + query });
  return r.status === 200 ? { page: readApps(r.data) } : { status: r.status };
}

/** The page so far with the next one under it, an app already shown kept once. */
export function morePage(shown, next) {
  const seen = new Set([...shown.yours, ...shown.discover].map((r) => r.key));
  return {
    yours: [...shown.yours, ...next.yours.filter((r) => !seen.has(r.key))],
    discover: [...shown.discover, ...next.discover.filter((r) => !seen.has(r.key))],
    byKey: shown.byKey || next.byKey,
    next: next.next,
  };
}

/** The status words a row shows, as the Mac's Status column: a word key, or tafs cloud's setup line. */
export function statusOf(row) {
  if (row.state === "needs_reconnect") return { key: "connect.sign_in_again", tone: "amber" };
  if (row.state === "signed_in") return { key: "connect.signed_in_row", tone: "amber" };
  if (row.yours) return { key: "connect.status.connected", tone: "ok" };
  if (row.setupLine) return { text: row.setupLine, tone: "soft" };
  return undefined;
}

/** The button's words: Sign in again for one to sign in again, else Ask Coach. */
export const buttonKey = (row) => (row.state === "needs_reconnect" ? "connect.sign_in_again" : "coach.ask");
