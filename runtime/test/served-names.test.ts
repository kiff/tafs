import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { servedTitles, servedToolName } from "../src/cloud/served-names.js";
import { Steps } from "../src/cloud/steps.js";
import { TOOL_NAMES } from "../src/cloud/tool-names.js";
import { baseLanguage, LANGUAGES } from "../src/cloud/words/index.js";
// The generator is plain JavaScript, so the script and the test read the file the same way.
import { connectorAlias, CSV, MODULE, parseCSV, readToolNames, render } from "../scripts/tool-names.mjs";

describe("a managed app's tool, named for the person", () => {
  it("the generated module is the file's: change data/tool-names.csv and run scripts/tool-names.mjs", () => {
    expect(readFileSync(MODULE, "utf8")).toBe(render(readToolNames()));
  });

  it("finds a tool by KIFF's name for it, as planque makes it: SHA-256 of its app and code", () => {
    // planque: connector.Tool{Toolkit, Slug}.Alias(), the first 16 bytes of sha256(toolkit + "\n" + slug) in hex.
    // The value planque's Alias gives for Gmail's send.
    expect(connectorAlias("gmail", "GMAIL_SEND_EMAIL")).toBe("connector_cac677194bf6ba46b262eed82d2a52fd");
    const rows = parseCSV(readFileSync(CSV, "utf8"));
    const header = rows[0]!;
    expect(Object.keys(TOOL_NAMES)).toHaveLength(rows.length - 1);
    for (const r of rows.slice(1)) {
      const alias = connectorAlias(r[header.indexOf("app")]!, r[header.indexOf("code")]!);
      expect(TOOL_NAMES[alias]?.catalog).toBe(r[header.indexOf("catalog_name")]);
    }
  });

  it("in the person's language, then its base language, then English, then the catalog's English; never a code", () => {
    const send = connectorAlias("gmail", "GMAIL_SEND_EMAIL");
    const names = TOOL_NAMES[send]!;
    // A grant's tool carries its grant's four letters after KIFF's name, as planque's toolKey makes them (grant
    // "grt_-_Ab9-xYz" gives "_ab9x"), and a number after them when that name was taken (numberedKey: "_ab9x2").
    for (const suffix of ["_ab12", "_ab9x", "_ab9x2", "_ab9x12", "_a1", "_"]) {
      expect(servedToolName(`${send}${suffix}`, "fr")).toBe(names.fr);
    }
    expect(servedToolName(send, "ar")).toBe(names.ar);
    expect(servedToolName(send, "he")).toBe(names.he);
    expect(servedToolName(send, "ur")).toBe(names.ur);
    // Every write tool has its Hebrew and Urdu name; the read tools have none in any language yet.
    for (const n of Object.values(TOOL_NAMES)) if (n.de) expect([n.he, n.ur].every(Boolean)).toBe(true);
    expect(servedToolName(send, "pt-BR")).toBe(names.pt);
    expect(servedToolName(send, "ja")).toBe(names.ja);
    expect(servedToolName(send, "zh-Hant")).toBe(names["zh-Hant"]);
    // Every write tool is named in every language the apps ship, so English is read only for a language the file
    // doesn't have.
    for (const n of Object.values(TOOL_NAMES) as Record<string, string | undefined>[]) {
      if (n.de) for (const l of LANGUAGES) expect(n[l] ?? n[baseLanguage(l)], `${n.en}: ${l}`).toBeTruthy();
    }
    expect(servedToolName(send, "en")).toBe(names.en);
    // A row without a person's English reads the catalog's.
    const bare = Object.entries(TOOL_NAMES).find(([, n]) => !n.en);
    if (bare) expect(servedToolName(bare[0], "fr")).toBe(bare[1].fr ?? bare[1].catalog);
    // A tool the file doesn't have, or a name that isn't KIFF's for a managed app's tool: none, so KIFF's title stays.
    expect(servedToolName(connectorAlias("gmail", "GMAIL_NOT_A_TOOL"), "fr")).toBeUndefined();
    expect(servedToolName("gmail_send_ab12", "fr")).toBeUndefined();
    expect(servedToolName(`${send}_toolong`, "fr")).toBeUndefined();
  });

  it("a taf's titles keep KIFF's for every other tool", () => {
    const send = connectorAlias("gmail", "GMAIL_SEND_EMAIL");
    const titles = servedTitles(new Map([[`${send}_ab12`, "Send Email"], ["stripe_refund_k3f9", "Create a refund"]]), "de");
    expect(titles.get(`${send}_ab12`)).toBe(TOOL_NAMES[send]!.de);
    expect(titles.get("stripe_refund_k3f9")).toBe("Create a refund");
  });

  // 24 Dec: "list charges kytn" stood in a finished job's steps: the gateway titles a tool with no title by its own name.
  it("a name written out is no title: the step goes unnamed, as KIFF's Card takes it for none", () => {
    const titles = servedTitles(new Map([["list_charges_kytn", "List charges kytn"], ["refund_charge_kytn", "refund_charge_kytn"], ["get_bill_aaa1", "Get a bill"]]), "en");
    expect([...titles]).toEqual([["get_bill_aaa1", "Get a bill"]]);
    expect(new Steps(titles, "en").call("list_charges_kytn", {})).toBeUndefined();
    expect(new Steps(titles, "en").call("get_bill_aaa1", {})).toBe("Get a bill…");
  });
});
