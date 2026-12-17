import { describe, expect, it } from "vitest";
import type { Kit } from "../src/cloud/brand.js";
import { escapeHTML, ownerMail, paragraphs, replyMail, urlsIn } from "../src/cloud/mail.js";

const KIT: Kit = {
  version: 1, name: "Acme support", signature: "Acme support",
  company: { legal_name: "Acme Ltd", registry: "12345678", address: "1 Main St, Tallinn", vat: "EE100000000" },
  footer: { en: "Reply to this email to write back.", fr: "Repondez a cet e-mail pour nous ecrire." },
  colours: { accent: "#ff9a1a", ink: "#111318" },
  links: [{ label: "Privacy", url: "https://acme.example/privacy" }],
  logo_sha256: "a".repeat(64), kit_sha256: "b".repeat(64), signed: { at: "2026-12-01T12:00:00Z", by: "u_ana" },
};
const AI = "Written by an AI agent on behalf of Acme.";

/** Every host an HTML mail links to or loads from. */
function hostsOf(html: string): string[] {
  return urlsIn(html).map((u) => (u.value.startsWith("cid:") ? "cid" : new URL(u.value.replace(/&amp;/g, "&")).hostname));
}

describe("one mail layout", () => {
  it("is plain text, as before, with no brand kit", () => {
    expect(replyMail(undefined, "en", { disclosure: AI, body: "Done.", live: ["acme.example"] })).toEqual({ text: `${AI}\n\nDone.` });
  });

  it("puts the AI line first in both parts, the signature and the footer last, and the logo as a part of the mail", () => {
    const m = replyMail(KIT, "en", { disclosure: AI, body: "Hello Lea,\n\nSee https://acme.example/pricing.", live: ["acme.example"] });
    expect(m.text.startsWith(`${AI}\n\nHello Lea,`)).toBe(true);
    expect(m.text).toContain("\n\nAcme support\n\n-- \nReply to this email to write back.\nAcme Ltd · 12345678 · 1 Main St, Tallinn · EE100000000\nPrivacy: https://acme.example/privacy");
    const html = m.html!;
    expect(html.indexOf(AI)).toBeLessThan(html.indexOf("Hello Lea"));
    expect(html).toContain('<img src="cid:logo"');
    expect(m.logo).toEqual({ sha256: KIT.logo_sha256 });
    expect(hostsOf(html).every((h) => h === "cid" || h === "acme.example")).toBe(true);
    expect(html).toContain('<a href="https://acme.example/pricing" style="color:inherit">https://acme.example/pricing</a>.');
  });

  it("escapes the taf's words, so nothing in them becomes markup or a link", () => {
    const body = '<img src="https://evil.example/p.png"><script>alert(1)</script> <a href="https://evil.example">acme.example</a> & "x"';
    const html = replyMail(KIT, "en", { disclosure: AI, body, live: ["acme.example"] }).html!;
    expect(html).not.toMatch(/<script|<img src="https|<a href="https:\/\/evil/i);
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(hostsOf(html).every((h) => h === "cid" || h === "acme.example")).toBe(true);
  });

  it("links only an allowed host's URL written exactly as it opens, with its text the URL itself", () => {
    const live = ["acme.example"];
    for (const text of ["https://evil.example/x", "https://acme.example.evil.example/", "https://evilacme.example/", "https://user@acme.example/",
      "https://acme.example\\@evil.example/", "http://acme.example/", "https://ACME.example/", "https://acme.example:443/"]) {
      expect(paragraphs(text, live), text).not.toContain("<a ");
    }
    expect(paragraphs("https://help.acme.example/a?b=1&c=2", live)).toBe('<p style="margin:0 0 12px;"><a href="https://help.acme.example/a?b=1&amp;c=2" style="color:inherit">https://help.acme.example/a?b=1&amp;c=2</a></p>');
  });

  it("keeps the kit's fields as text and draws its colours only as #rrggbb", () => {
    const bad = { ...KIT, name: '<b onclick="x">Acme</b>', colours: { accent: "red;background:url(https://evil.example)", ink: "#111318" } } as Kit;
    const html = replyMail(bad, "en", { disclosure: AI, body: "Hi", live: [] }).html!;
    expect(html).toContain("&lt;b onclick=&quot;x&quot;&gt;Acme&lt;/b&gt;");
    expect(html).not.toContain("evil.example");
  });

  it("writes the owner's mail with what waits on top, the open button, and what was sent defanged by the caller", () => {
    const m = ownerMail(KIT, "en", { state: "Acme support answered part of what Lea asked. The rest is waiting for you.", waits: true, label: "Waiting for you",
      open: { url: "https://kiff.dev/tafs/open/needs-you", words: "Open in tafs" }, sentLabel: "Acme support sent", sent: "See evil[.]example.", live: ["acme.example"] });
    expect(m.text.startsWith("Acme support answered part")).toBe(true);
    expect(m.text).toContain("Open in tafs: https://kiff.dev/tafs/open/needs-you");
    expect(m.html!.indexOf("Waiting for you")).toBeLessThan(m.html!.indexOf("Acme support sent"));
    expect(hostsOf(m.html!).every((h) => ["cid", "acme.example", "kiff.dev"].includes(h))).toBe(true);
  });

  it("leaves the sender's footer line out of the owner's mail, which a reply never sends on, and keeps it on a reply", () => {
    for (const lang of ["en", "fr"]) {
      const m = ownerMail(KIT, lang, { state: "A reply is waiting for you.", waits: true, label: "Waiting for you", live: [] });
      for (const part of [m.text, m.html!]) {
        expect(part).not.toContain("Reply to this email to write back");
        expect(part).not.toContain("Repondez a cet e-mail");
        expect(part).toContain("Acme Ltd");
      }
      expect(m.html!).toContain("https://acme.example/privacy");
      const r = replyMail(KIT, lang, { disclosure: AI, body: "Done.", live: [] });
      expect(r.text + r.html!).toContain(lang === "en" ? "Reply to this email to write back" : "Repondez a cet e-mail");
    }
  });

  it("sets right-to-left languages right to left", () => {
    expect(replyMail(KIT, "ar", { disclosure: AI, body: "x", live: [] }).html).toContain('dir="rtl"');
    expect(replyMail(KIT, "fr", { disclosure: AI, body: "x", live: [] }).text).toContain("Repondez a cet e-mail");
    expect(escapeHTML(`<>&"'`)).toBe("&lt;&gt;&amp;&quot;&#39;");
  });
});
