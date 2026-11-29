import { describe, expect, it } from "vitest";
import { hostsIn, JOB_INSTRUCTIONS_MAX, sitesMismatch } from "../src/cloud/instruction-sites.js";

// 29 Nov: a version that added two sites kept a paragraph naming the four old ones "only": the taf refused the new ones.
describe("a browser taf's instructions against its sites", () => {
  const sites = ["shop-a.example", "shop-b.example", "store-e.example"];

  it("reads the hosts a text names, with or without a scheme, never an e-mail domain or a file name", () => {
    expect(hostsIn("Open https://www.shop-a.example/ and shop-b.example, write to help@desk.example, save report.pdf, run Node.js")).toEqual(["www.shop-a.example", "shop-b.example"]);
    expect(hostsIn("e.g. this, i.e. that, v1.2")).toEqual([]);
  });

  it("refuses a paragraph that lists some of its sites but not all, naming the ones left out", () => {
    expect(sitesMismatch({ job: "Work on shop-a.example and shop-b.example only.\n\nIt also reads store-e.example." }, sites, true))
      .toContain('in its job\'s own instructions (how), the paragraph "Work on shop-a.example and shop-b.example only." lists shop-a.example, shop-b.example but not store-e.example');
  });

  it("refuses a site its grant doesn't hold", () => {
    expect(sitesMismatch({ owner: "Work on shop-a.example, shop-b.example and store-e.example. Compare with other-g.example." }, sites))
      .toContain("in the owner's instructions (notes), the paragraph \"Work on shop-a.example, shop-b.example and store-e.example. Compare with other-g.example.\" names other-g.example, which its browser connection doesn't hold");
  });

  it("lets through every list naming all its sites, a name in front of one, a paragraph naming one alone, and no sites at all", () => {
    expect(sitesMismatch({ job: "Work on shop-a.example, www.shop-b.example and store-e.example only.\n\nOn store-e.example, read the deals page first." }, sites)).toBeUndefined();
    expect(sitesMismatch({ job: "Find the cheapest charger." }, sites)).toBeUndefined();
    // A granted name in front (www.) and the text naming the site without it are the same site.
    expect(sitesMismatch({ owner: "Work on shop-a.example, shop-b.example and store-e.example." }, ["shop-a.example", "shop-b.example", "www.store-e.example"])).toBeUndefined();
    // A taf granted wikipedia.org opens an article on its language's name.
    expect(sitesMismatch({ job: "Open https://fr.wikipedia.org/wiki/Lyon." }, ["wikipedia.org"])).toBeUndefined();
  });

  // Shopping scout's next version, 29 Nov: refused three times while the four-site paragraph from setup stayed.
  it("says which part holds the old paragraph, and shows the job's instructions in full when no how was sent", () => {
    const four = "Find things on shop-a.example and shop-b.example only. Never use another site.";
    // (a) No how: the job's paragraph is the old one; the words carry it in full to rewrite.
    const a = sitesMismatch({ job: four, owner: "It works on shop-a.example, shop-b.example and store-e.example." }, sites, false)!;
    expect(a).toContain(`in its job's own instructions (how), the paragraph "${four}" lists shop-a.example, shop-b.example but not store-e.example`);
    expect(a).toContain(`This result sent no how, so its job's own instructions are still the ones from before. They read, in full: «${four}». Send how with them written again in full, that paragraph rewritten or dropped, never kept beside a new one`);
    expect(a).not.toContain("the owner's instructions (notes), the paragraph");
    // (b) A how that kept the old paragraph and added a new one beside it: the old one named, to drop.
    const b = sitesMismatch({ job: `${four}\n\nFind things on shop-a.example, shop-b.example and store-e.example.` }, sites, true)!;
    expect(b).toContain(`the paragraph "${four}" lists shop-a.example, shop-b.example but not store-e.example`);
    expect(b).toContain("Rewrite or drop that paragraph in how, never keep it beside a new one");
    expect(b).not.toContain("They read, in full");
  });

  // A job's instructions a version rewrote can reach 4,000 characters: "in full" carries every one of them, never a cut copy.
  it("shows a long job's instructions whole, and never calls a cut copy whole", () => {
    const long = `Find things on shop-a.example and shop-b.example only. ${"Report each find with its price and link. ".repeat(70)}`.trim();
    expect(long.length).toBeGreaterThan(2900);
    const said = sitesMismatch({ job: long }, sites, false)!;
    expect(said).toContain(`They read, in full: «${long}»`);
    const tooLong = `${long} ${"x".repeat(JOB_INSTRUCTIONS_MAX)}`;
    const cut = sitesMismatch({ job: tooLong }, sites, false)!;
    expect(cut).not.toContain("in full: «");
    expect(cut).toContain("too long to show here");
  });

  it("checks nothing without sites", () => {
    expect(sitesMismatch({ job: "Work on shop-a.example only." }, [])).toBeUndefined();
  });
});
