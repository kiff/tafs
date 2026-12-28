import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import web from "../../contracts/web-cloud-routes.json" with { type: "json" };
import { CLOUD_ROUTES, listed, OWED } from "./routes.js";

const CONTRACTS = new URL("../../contracts/", import.meta.url);
const sample = (path: string) => path.replace(/\{[a-z_]+(\.\.\.)?\}/g, "x1");

describe("contracts/cloud-routes.json, every answer of tafs cloud's and its file", () => {
  it("each look has its files, or why it has none, or is owed: one of the three", () => {
    const wrong = CLOUD_ROUTES.filter((r) => {
      const said = [r.files, r.none, r.owed].filter((x) => x !== undefined).length;
      return said > 1 || (said === 0 && !r.acts?.length) || r.files?.length === 0 || r.none === "" || r.acts?.includes("GET");
    });
    expect(wrong).toEqual([]);
    expect(new Set(CLOUD_ROUTES.map((r) => r.path)).size).toBe(CLOUD_ROUTES.length);
  });

  it("each file it names is there", () => {
    expect(CLOUD_ROUTES.flatMap((r) => r.files ?? []).filter((f) => !existsSync(new URL(f, CONTRACTS)))).toEqual([]);
  });

  it("the owed are as many as it says: this number only goes down", () => {
    expect(CLOUD_ROUTES.filter((r) => r.owed).length).toBe(OWED);
  });

  it("a file that tafs cloud's tests write for one look stands on that look's line", () => {
    const named = new Set(CLOUD_ROUTES.flatMap((r) => r.files ?? []));
    const lost = readdirSync(CONTRACTS).filter((f) => f.endsWith(".json") && !named.has(f)).filter((f) => {
      const about = (JSON.parse(readFileSync(new URL(f, CONTRACTS), "utf8")) as { about?: unknown }).about;
      const look = typeof about === "string" ? /^GET (\/v1\/[^\s,:;)`]+)/.exec(about) : null;
      return look !== null && listed("GET", sample(look[1]!.split("?")[0]!));
    });
    expect(lost).toEqual([]);
  });

  it("holds every address tafs on the web calls, and every one the server's own table names", () => {
    const table = [...readFileSync(new URL("../src/cloud/handler.ts", import.meta.url), "utf8").matchAll(/^ \* {3}(GET|POST|PUT|DELETE|PATCH) +(\/v1\/[^\s?.,;:`)]+)/gm)].map((m) => [m[1]!, m[2]!] as const);
    expect(table.length).toBeGreaterThan(100);
    const asked = [...table, ...web.routes.flatMap((r) => r.methods.map((m) => [m, r.path] as const))];
    expect(asked.filter(([m, p]) => !listed(m, sample(p))).map(([m, p]) => `${m} ${p}`)).toEqual([]);
  });
});
