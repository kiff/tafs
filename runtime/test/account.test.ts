import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isAccountItem } from "../src/cloud/account.js";

describe("an account's items (kiff/tafs#185)", () => {
  it("are every item whose id names the account, and none of another's", () => {
    for (const id of ["tafs#t_acme", "push#t_acme", "removing#t_acme", "account#t_acme", "archived#t_acme#taf-1", "draft#t_acme#drf_1",
      "rate#t_acme#taf-1#123#0", "alert#t_acme#evt#tok", "sending#t_acme#evt#tok", "present#t_acme", "push-audience#t_acme#u_ana",
      "handover#t_acme#run_1#call_1", "handover-card#t_acme#run_1#call_1", "t_acme#Rae"]) {
      expect(isAccountItem(id, "t_acme"), id).toBe(true);
    }
    for (const id of ["tafs#t_acme2", "t_acme2#Rae", "archived#t_acme2#taf-1", "push-audience#t_acme2#u_ana", "present#t_acme2", "push#t_other", "forward#evt#0", "tafs#t_ac"]) {
      expect(isAccountItem(id, "t_acme"), id).toBe(false);
    }
  });

  // An item whose key isn't among them outlives its account. So each kind of key that the code itself writes is held here, and
  // one that's to outlive the account says so by name.
  it("leaves out no kind of key that tafs cloud's code begins with an account's id", () => {
    const outlives = new Set(["kiff-deletion-halt"]); // says that the account is being deleted, until it is (lambda.ts)
    const dir = new URL("../src/cloud/", import.meta.url);
    const kinds = new Set<string>();
    for (const f of readdirSync(dir)) {
      if (!f.endsWith(".ts")) continue;
      for (const m of readFileSync(new URL(f, dir), "utf8").matchAll(/`([a-z][a-z-]*)#\$\{(?:[a-zA-Z.]+\.)?tenant(?:ID)?\}/g)) kinds.add(m[1]!);
    }
    expect([...kinds]).toEqual(expect.arrayContaining(["tafs", "archived", "push-audience", "present", "kiff-deletion-halt"]));
    expect([...kinds].filter((k) => !outlives.has(k) && !isAccountItem(`${k}#t_acme`, "t_acme") && !isAccountItem(`${k}#t_acme#x`, "t_acme"))).toEqual([]);
  });

  it("can't be asked for an account id that would match others", () => {
    expect(isAccountItem("tafs#", "")).toBe(false);
    expect(isAccountItem("x#y#Rae", "x#y")).toBe(false);
  });
});
