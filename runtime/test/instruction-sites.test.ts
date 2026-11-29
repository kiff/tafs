import { describe, expect, it } from "vitest";
import { hostsIn, sitesMismatch } from "../src/cloud/instruction-sites.js";

// 29 Nov: a version that added two sites kept a paragraph naming the four old ones "only": the taf refused the new ones.
describe("a browser taf's instructions against its sites", () => {
  const sites = ["shop-a.example", "shop-b.example", "store-e.example"];

  it("reads the hosts a text names, with or without a scheme, never an e-mail domain or a file name", () => {
    expect(hostsIn("Open https://www.shop-a.example/ and shop-b.example, write to help@desk.example, save report.pdf, run Node.js")).toEqual(["www.shop-a.example", "shop-b.example"]);
    expect(hostsIn("e.g. this, i.e. that, v1.2")).toEqual([]);
  });

  it("refuses a paragraph that lists some of its sites but not all, naming the ones left out", () => {
    expect(sitesMismatch("Work on shop-a.example and shop-b.example only.\n\nIt also reads store-e.example.", sites))
      .toContain("a paragraph lists shop-a.example, shop-b.example but not store-e.example");
  });

  it("refuses a site its grant doesn't hold", () => {
    expect(sitesMismatch("Work on shop-a.example, shop-b.example and store-e.example. Compare with other-g.example.", sites))
      .toContain("they name other-g.example, which its browser connection doesn't hold");
  });

  it("lets through every list naming all its sites, a name in front of one, a paragraph naming one alone, and no sites at all", () => {
    expect(sitesMismatch("Work on shop-a.example, www.shop-b.example and store-e.example only.\n\nOn store-e.example, read the deals page first.", sites)).toBeUndefined();
    expect(sitesMismatch("Find the cheapest charger.", sites)).toBeUndefined();
    // A granted name in front (www.) and the text naming the site without it are the same site.
    expect(sitesMismatch("Work on shop-a.example, shop-b.example and store-e.example.", ["shop-a.example", "shop-b.example", "www.store-e.example"])).toBeUndefined();
    // A taf granted wikipedia.org opens an article on its language's name.
    expect(sitesMismatch("Open https://fr.wikipedia.org/wiki/Lyon.", ["wikipedia.org"])).toBeUndefined();
  });

  it("checks nothing without sites", () => {
    expect(sitesMismatch("Work on shop-a.example only.", [])).toBeUndefined();
  });
});
