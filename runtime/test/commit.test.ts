import { describe, expect, it } from "vitest";
import { commitOf, withCommit } from "../src/cloud/commit.js";

// A deploy reads back by header (`tafs-commit`), as KIFF's does (`kiff-commit`): the commit the deploy wrote beside the bundle.
describe("the commit an answer names", () => {
  it("is the first 12 hex characters of the commit beside the bundle, or none", () => {
    expect(commitOf(() => "F820E28ABCDEF0123456789abcdef0123456789a\n")).toBe("f820e28abcde");
    expect(commitOf(() => "f820e28abcde")).toBe("f820e28abcde");
    for (const bad of ["", "f820e28", "not a commit at all!", "f820e28abcde\r\nx-evil: 1"]) expect(commitOf(() => bad)).toBe("");
    expect(commitOf(() => { throw new Error("ENOENT"); })).toBe("");
  });
  it("is added to every answer's headers, and to none when it isn't known", () => {
    const r = { statusCode: 401, headers: { "content-type": "application/json" }, body: "{}" };
    expect(withCommit(r, "f820e28abcde")).toEqual({ ...r, headers: { "content-type": "application/json", "tafs-commit": "f820e28abcde" } });
    expect(withCommit(r, "")).toBe(r);
  });
});
