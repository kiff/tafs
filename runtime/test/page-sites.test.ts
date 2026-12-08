import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// The extension's own module: plain JS with no browser calls, read here only to hold the two lists equal.
import * as chrome from "../../chrome/src/sites.js";
import * as pageSites from "../src/cloud/page-sites.js";
import { maskedPath, normalHost, PATH_MASK, pageSiteRefused, SENSITIVE, tokenSegment } from "../src/cloud/page-sites.js";

describe("the sites Coach never reads a page from, at tafs cloud", () => {
  // Invariant: tafs cloud's lists are the extension's own, so the server keeps exactly the promise the panel and the store make
  it("are the extension's lists and labels, word for word", () => {
    expect(SENSITIVE.sites).toEqual(chrome.SENSITIVE.sites);
    expect(SENSITIVE.labels.source).toBe(chrome.SENSITIVE.labels.source);
    expect(SENSITIVE.labels.flags).toBe(chrome.SENSITIVE.labels.flags);
    // No mail list on either side: the person decides what they send (a mail page is read, masked, as any other).
    expect("MAIL" in pageSites).toBe(false);
    expect("MAIL" in chrome).toBe(false);
  });

  // Invariant: the shared vector the phones mark a grant's sensitive sites by (vectors/chrome-sensitive.json) is tafs cloud's too
  it("are vectors/chrome-sensitive.json's sites and labels, and refuse each of its hosts it marks, and only those", () => {
    const vector = JSON.parse(readFileSync(new URL("../../vectors/chrome-sensitive.json", import.meta.url), "utf8")) as {
      sites: string[]; labels: string; hosts: Record<string, boolean>;
    };
    expect(SENSITIVE.sites).toEqual(vector.sites);
    expect(SENSITIVE.labels.source).toBe(vector.labels);
    for (const [host, sensitive] of Object.entries(vector.hosts)) expect(pageSiteRefused(host, "/") === "sensitive", host).toBe(sensitive);
  });

  // The owner's list (7 Dec, as Claude in Chrome blocks), category by category; chrome/test/core.test.js holds the extension to it.
  // Banks by name, one host for each country tafs is sold in that the list covers; chrome/test/core.test.js holds the extension to it.
  it("refuse each country's banks by name, not by a word in the host", () => {
    const vector = JSON.parse(readFileSync(new URL("../../vectors/chrome-sensitive.json", import.meta.url), "utf8")) as { bank_hosts: Record<string, string> };
    const countries = Object.entries(vector.bank_hosts);
    expect(countries.length).toBeGreaterThanOrEqual(80);
    for (const [country, host] of countries) {
      expect(pageSiteRefused(host, "/"), `${country}: ${host}`).toBe("sensitive");
      expect(SENSITIVE.sites.some((s) => host === s || host.endsWith("." + s)), `${country}: ${host} by name`).toBe(true);
    }
    for (const host of ["www.chase.com", "www.hsbc.com", "mabanque.bnpparibas", "www.lcl.fr", "www.ing.com", "app.monzo.com"]) expect(pageSiteRefused(host, "/"), host).toBe("sensitive");
  });

  it("refuse each blocked category, and read mail, health and government pages like any other", () => {
    const blocked: Record<string, string[]> = {
      "banking and financial services": ["online.bank.example", "www.sparkasse.de"],
      payments: ["www.paypal.com", "dashboard.stripe.com"],
      investment: ["app.robinhood.com", "www.fidelity.com"],
      "crypto and wallets": ["pro.coinbase.com", "metamask.io"],
      adult: ["www.pornhub.com", "free-porn.example"],
      pirated: ["thepiratebay.org", "z-lib.org"],
      "password managers": ["vault.bitwarden.com", "my.1password.com", "pass.proton.me"],
    };
    const open: Record<string, string[]> = {
      mail: ["mail.google.com", "outlook.office.com", "mail.proton.me"],
      health: ["www.nhs.uk", "ameli.fr", "mychart.com"],
      government: ["impots.gouv.fr", "www.gov.uk", "www.irs.gov"],
    };
    for (const [category, hosts] of Object.entries(blocked)) for (const h of hosts) expect(pageSiteRefused(h, "/"), `${category}: ${h}`).toBe("sensitive");
    for (const [category, hosts] of Object.entries(open)) for (const h of hosts) expect(pageSiteRefused(h, "/"), `${category}: ${h}`).toBeNull();
  });

  it("refuse what the extension's asideRefusal refuses, and only that, for every host form", () => {
    const tab = (url: string) => ({ id: 7, active: true, windowId: 2, incognito: false, url });
    for (const url of [
      "https://mail.google.com/mail/u/0/", "https://MAIL.GOOGLE.COM./mail/", "https://outlook.cloud.microsoft/mail/",
      "https://owa.example.com/owa/", "https://poczta.onet.pl/", "https://www.paypal.com./", "https://online.bank.example/",
      "https://impots.gouv.fr/", "https://www.nhs.uk/", "https://chromewebstore.google.com/detail/x",
      "https://app.robinhood.com/", "https://www.pornhub.com/", "https://thepiratebay.org/", "https://vault.bitwarden.com/",
      "https://chrome.google.com/webstore/x", "https://mail。google。com/",
      "https://dashboard.stripe.com/payments", "https://ca-live.adyen.com/", "https://stripe.example/",
      "https://shop.example/", "https://shop.example./orders", "https://mailchimp.com/", "https://www.royalmail.com/",
      "https://webmail.example.org/", "https://app.tuta.com/",
    ]) {
      const u = new URL(url);
      const ours = pageSiteRefused(normalHost(u.hostname), u.pathname);
      const theirs = chrome.asideRefusal(tab(url), { windowId: 2, off: [] });
      expect(ours, url).toBe(theirs);
    }
  });

  it("refuse no mail site: a mail page is the person's to send", () => {
    for (const url of ["https://mail.google.com/mail/u/0/", "https://MAIL.GOOGLE.COM./mail/", "https://outlook.cloud.microsoft/mail/", "https://owa.example.com/owa/", "https://poczta.onet.pl/", "https://mail。google。com/"]) {
      const u = new URL(url);
      expect(pageSiteRefused(normalHost(u.hostname), u.pathname), url).toBeNull();
    }
  });

  // Invariant: a path segment shaped like a key or a one-time token never reaches the AI; a name, a slug, a number or an id does
  // Invariant: a yes to the page consent's earlier words ("2") keeps their promise: the mail sites they named, by name and by label
  it("know the mail sites the earlier words named, by name, subdomain and label, and nothing else", () => {
    for (const host of ["mail.google.com", "gmail.com", "icloud.com", "www.icloud.com", "outlook.office.com", "webmail.example.org", "posta.example.it"]) {
      expect(pageSites.earlierMailSite(host), host).toBe(true);
    }
    for (const host of ["shop.example", "mailchimp.com", "google.com", "notgmail.com", "drive.google.com", "email-me.example"]) {
      expect(pageSites.earlierMailSite(host), host).toBe(false);
    }
    // They're not refused for anyone else: a "3" yes reads them.
    expect(pageSiteRefused("mail.google.com", "/")).toBeNull();
  });

  it("mask a path segment shaped like a token, and keep names, slugs, numbers and ids", () => {
    const hex = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";
    for (const t of [hex, "Xk3pQz9LmN2rT8vW5yB7cD1e", "AbC123dEf456GhI789jKl012MnO_-x", "k3j4h5g6f7d8s9a0q1w2e3r4t5y6u7i8"]) {
      expect(tokenSegment(t), t).toBe(true);
    }
    for (const k of ["orders", "42", "late-parcels-2024", "how-to-return-an-item-bought-in-2024-online",
      "550e8400-e29b-41d4-a716-446655440000", "Refund-Policy", "abcdefghijklmnopqrstuvwxyzabcdefgh"]) {
      expect(tokenSegment(k), k).toBe(false);
    }
    expect(maskedPath(`/reset/${hex}/confirm`)).toBe(`/reset/${PATH_MASK}/confirm`);
    expect(maskedPath("/orders/42")).toBe("/orders/42");
    expect(maskedPath("/")).toBe("/");
    // Percent-encoded, and a segment that isn't valid encoding.
    expect(maskedPath("/magic/Xk3pQz9LmN2rT8vW5yB7cD1e%3D%3D")).toBe(`/magic/${PATH_MASK}`);
    expect(maskedPath("/a/%E0%A4%A/b")).toBe("/a/%E0%A4%A/b");
  });

  // Invariant: a token with dots or tildes in it (a JWT, an id and its signature) or after a prefix is masked whole
  it("mask a JWT, an id with its signature and a prefixed token; keep file names and versions", () => {
    const jwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwiZXhwIjoxNzY0MDAwMDAwfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";
    for (const t of [jwt, "12345.Xk3pQz9LmN2rT8vW5yB7cD1e", "tok_" + "a1b2c3d4e5".repeat(4), "x~9f86d081884c7d659a2feaa0c55ad015a3bf4f1b",
      "reset-9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08", "t_Xk3pQz9LmN2rT8vW5yB7cD1e"]) {
      expect(tokenSegment(t), t).toBe(true);
    }
    for (const k of ["report.2024.pdf", "v1.2.3", "index.html", "late-parcels-2024.html", "my_order_history"]) {
      expect(tokenSegment(k), k).toBe(false);
    }
    expect(maskedPath(`/verify/${jwt}`)).toBe(`/verify/${PATH_MASK}`);
    expect(maskedPath("/files/report.2024.pdf")).toBe("/files/report.2024.pdf");
    // A short numeric code is kept: it can't be told from an order number (docs/chat.md says so).
    expect(maskedPath("/verify/482913")).toBe("/verify/482913");
  });
});

