import list from "../../contracts/cloud-routes.json" with { type: "json" };

/** One address of contracts/cloud-routes.json: a look says where its answer's file is, or why it has none. */
export type CloudRoute = { path: string; files?: string[]; none?: string; owed?: string[]; acts?: string[] };

export const CLOUD_ROUTES: CloudRoute[] = list.routes;
export const OWED: number = list.owed;

/** What a listed address answers to: `{name}` is one segment, `{name...}` the rest. */
export function pathPattern(path: string): RegExp {
  const parts = path.split("/").map((s) => /^\{[a-z]+\.\.\.\}$/.test(s) ? ".+" : /^\{[a-z_]+\}$/.test(s) ? "[^/]+" : s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`^${parts.join("/")}$`);
}

const PATTERNS = CLOUD_ROUTES.map((r) => ({ at: pathPattern(r.path), methods: new Set([...(r.files || r.none || r.owed ? ["GET"] : []), ...(r.acts ?? [])]) }));

/** Whether the list has this address with this method. A preflight and a HEAD are the address's own. */
export function listed(method: string, path: string): boolean {
  const m = method.toUpperCase();
  return m === "OPTIONS" || PATTERNS.some((p) => p.at.test(path) && p.methods.has(m === "HEAD" ? "GET" : m));
}
