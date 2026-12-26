// Account › Brand, read only, as the iPad's `BrandView` (ios/Tafs/Views/BrandView.swift) draws it: the account's signed
// brand kit, every label and line in tafs cloud's words (the page writes none of its own), and what's drawn exactly what
// was signed (brandkit.js `readable`). A kit that isn't is said to be unread. The iPad's edit row isn't drawn: changing
// and signing a kit are a phone's, with Face ID. The logo is drawn only once its bytes hash to the signed `logo_sha256`.

import { h } from "./dom.js";
import { hexColour, slotRows } from "../brandkit.js";

const section = (title, ...rows) => h("section", { class: "group" }, title ? h("h2", {}, title) : null, h("div", { class: "panel" }, rows));
// A labelled line, as `LabeledContent`: none for an empty value, as the iPad's `row`.
const row = (label, value, attrs = {}) => (value ? h("div", { class: "row", ...attrs }, h("span", {}, label ?? ""), h("span", { class: "soft value" }, value)) : null);

/** A colour as the iPad's `colourRow`: a swatch only for six hex digits, then the value as signed, in a fixed-width face. */
function colourRow(label, value, id) {
  const hex = hexColour(value);
  const swatch = hex ? h("span", { class: "swatch", "aria-hidden": "true" }) : null;
  // Its colour set through the element's style object, which the page's CSP (`style-src 'self'`) allows.
  if (swatch) swatch.style.backgroundColor = hex;
  return h("div", { class: "row", id }, h("span", {}, label ?? ""), h("span", { class: "soft value colour" }, swatch, h("code", {}, value)));
}

/** A link or slot: its name, then the host it names in ASCII, as the iPad's two-line row. */
const twoLine = (name, value) => h("div", { class: "row two-line" }, h("span", {}, name), h("code", { class: "soft" }, value));

/**
 * `brand`: `readBrand`'s answer. `logo`: a `data:` URL of the logo's bytes once they hash to the signed `logo_sha256`,
 * else undefined (never another picture).
 */
export function brandKitView({ w, brand, logo, onBack }) {
  const words = brand.words;
  const parts = [h("header", { class: "top" }, h("button", { class: "quiet", id: "back", onclick: onBack }, w("common.back")), h("h1", {}, words.title ?? ""))];
  const kit = brand.kit;
  if (!kit) {
    const line = brand.kitUnread ? words.unread : words.none;
    if (line) parts.push(section(null, h("p", { class: `row ${brand.kitUnread ? "no" : "soft"}`, id: brand.kitUnread ? "brand-unread" : "brand-none" }, line)));
    return h("main", { class: "settings brand-page" }, parts);
  }
  const f = words.fields;
  // Signed in the earlier form: drawn as signed, with tafs cloud's line that signing again uses the named links.
  if (kit.shape === 1 && words.reshape) parts.push(section(null, h("p", { class: "row soft", id: "brand-reshape" }, words.reshape)));
  parts.push(section(null,
    kit.logo && logo ? h("div", { class: "row brand-logo" }, h("img", { src: logo, alt: f.logo ?? "", id: "brand-logo" })) : null,
    row(f.name, kit.name, { id: "brand-name" }),
    row(f.signature, kit.signature),
    kit.signedWords ? h("p", { class: "row dim", id: "brand-signed" }, kit.signedWords) : null));
  parts.push(section(null,
    row(f.legal_name, kit.company.legalName),
    row(f.registry, kit.company.registry),
    row(f.address, kit.company.address),
    row(f.vat, kit.company.vat)));
  // Every language's footer, since the signature covers them all.
  parts.push(section(f.footer ?? "", ...Object.keys(kit.footer).sort().map((lang) => row(lang, kit.footer[lang]))));
  parts.push(section(null, colourRow(f.accent, kit.accent, "brand-accent"), colourRow(f.ink, kit.ink, "brand-ink")));
  // Each link by its label and the host its signed URL names, in ASCII: never another form of it.
  if (kit.links.length) {
    parts.push(section(f.links ?? "", ...kit.links.map((l) => twoLine(l.label, l.hostASCII)),
      words.help.links ? h("p", { class: "row dim" }, words.help.links) : null));
  }
  // Shape 2's named links: each slot by its name and the host it names, in ASCII (the support email by its address).
  const named = slotRows(kit, words);
  if (named.length) parts.push(section(f.links ?? "", ...named.map((s) => twoLine(s.name, s.value))));
  return h("main", { class: "settings brand-page" }, parts);
}
