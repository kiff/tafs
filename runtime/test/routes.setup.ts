import { afterEach, expect, vi } from "vitest";
import { listed } from "./routes.js";

/**
 * Every test that asks tafs cloud something holds contracts/cloud-routes.json to it: an address that answered and isn't on
 * the list fails the test that asked. So a new answer can't come in without its line there, which says its file or why it
 * has none. It goes by the address that was really asked, never by a search of the code.
 */
const unlisted = new Set<string>();

vi.mock("../src/cloud/handler.js", async (original) => {
  const real = await original<typeof import("../src/cloud/handler.js")>();
  const seen = <R extends { statusCode: number }>(event: import("../src/cloud/handler.js").HTTPEvent, r: R): R => {
    const method = event.requestContext.http.method;
    if (r.statusCode < 400 && !listed(method, event.rawPath)) unlisted.add(`${method.toUpperCase()} ${event.rawPath}`);
    return r;
  };
  return {
    ...real,
    handle: async (...a: Parameters<typeof real.handle>) => seen(a[0], await real.handle(...a)),
    handleStream: async (...a: Parameters<typeof real.handleStream>) => seen(a[0], await real.handleStream(...a)),
  };
});

afterEach(() => {
  const found = [...unlisted];
  unlisted.clear();
  expect(found, "tafs cloud answers here, and contracts/cloud-routes.json has no line for it: add one, with the file of its answer (contracts/README.md)").toEqual([]);
});
