// Account (docs/web.md, "Account"; tafs-macos Sources/App/account/AccountView.swift): the macOS 12 app's page, in its order,
// with what a browser signed in with KIFF has: your account (its KIFF account page), view only (with Add this computer),
// the language, AI use (tafs cloud's own words), Legal, the version, and Sign out, asked first.

import { h } from "./dom.js";
import { legal, legalLabel } from "./legal.js";

const group = (title, ...rows) => h("section", { class: "group" }, title ? h("h2", {}, title) : null, h("div", { class: "panel" }, rows));
const row = (label, value, attrs = {}) => h("div", { class: "row", ...attrs }, h("span", {}, label), value != null ? h("span", { class: "soft value" }, value) : null);

export function settingsView({ w, me, device, asksPhone, language, languages, consent, consentNote, consentBusy, version, theme = "system", onTheme,
  brand, onBrand, onBack, onAccount, onPair, onApps, onHowItWorks, onLanguage, onConsent, onWithdraw, onSignOut }) {
  const parts = [
    // The iPad's Account: its large title, and no Back, since the sidebar stays beside it (the split view).
    h("header", { class: "top" }, h("h1", { class: "large-title" }, w("settings.title"))),
    group(w("settings.your_account"),
      row(w("settings.mode"), w("settings.mode_kiff")),
      // The KIFF account's own page, as the iPad's row: its name, opening its id, zone, data and Delete account.
      h("button", { class: "row link", id: "kiff-account", type: "button", onclick: onAccount },
        h("span", {}, w("settings.kiff_account")), h("span", { class: "soft value" }, me?.account ?? "")),
      me?.signedInAs ? row(w("settings.signed_in_as"), me.signedInAs) : null,
      // Account › Brand, as the iPad's `BrandRow`: shown once tafs cloud's read gives its title, the kit's name beside it.
      brand?.words.title && onBrand ? h("button", { class: "row link", id: "brand", type: "button", onclick: onBrand },
        h("span", {}, brand.words.title), h("span", { class: "soft value" }, brand.kit?.name ?? "")) : null),
  ];
  // Exactly when KIFF says this session asks no phone: it approves nothing (a view session), said in the line Needs you
  // uses, and adding it with the phone where KIFF takes that.
  // Add this computer only where KIFF takes the browser's pairing (`hosts.pairing`).
  if (!asksPhone) {
    parts.push(group(w("pair.view_only.title"),
      h("p", { class: "soft row" }, w("approval.device_can_not_approve_approve")),
      onPair ? h("button", { class: "row link amber", id: "add-this", onclick: onPair }, w("pair.view_only.add", { device })) : null));
  }
  // People & apps: Connect apps, as the Mac's row.
  if (onApps) parts.push(group(w("settings.people_apps"), h("button", { class: "row link", id: "connect-apps", onclick: onApps }, w("connect.apps.title"))));
  // The language tafs's lines are in, by its own name, and the page's own list to change it.
  const own = (tag) => { try { return new Intl.DisplayNames([tag], { type: "language" }).of(tag) ?? tag; } catch { return tag; } };
  const pick = h("select", { id: "language", "aria-label": w("settings.change_language"), onchange: (e) => onLanguage(e.target.value) },
    languages.map((tag) => h("option", { value: tag, selected: tag === language }, own(tag))));
  // Theme, as the iPad's segmented picker: Light, Dark, System, kept in this browser (ui/theme.js).
  if (onTheme) {
    const seg = h("div", { class: "seg", role: "tablist", "aria-label": w("settings.theme_title"), id: "theme" },
      ["light", "dark", "system"].map((t) => h("button", { type: "button", role: "tab", "data-theme-choice": t, "aria-selected": theme === t ? "true" : "false", onclick: () => onTheme(t) }, w(`settings.theme.${t}`))));
    parts.push(group(w("settings.theme_title"), seg));
  }
  parts.push(group(w("settings.language_title"), row(w("settings.language_title"), own(language)), h("label", { class: "row lang" }, h("span", { class: "amber" }, w("settings.change_language")), pick)));
  // The AI-data consent: given, with Withdraw; not given, its screen. tafs cloud's words, as sent.
  if (consent) {
    const rows = consent.given
      ? [h("p", { class: "row", id: "consent-given" }, consent.words.given),
         consent.words.withdraw?.trim() ? h("button", { class: "row link no", id: "consent-withdraw", disabled: consentBusy, onclick: onWithdraw }, consent.words.withdraw) : null]
      : [h("button", { class: "row link amber", id: "consent-open", disabled: consentBusy, onclick: onConsent }, consent.words.title)];
    if (consentNote) rows.push(h("p", { class: "note row", role: "alert" }, consentNote));
    parts.push(group(null, ...rows));
  }
  // How tafs works: one entry, the four cards again with the privacy and terms pages, as the iPad's.
  if (onHowItWorks) parts.push(group(null, h("button", { class: "row link", id: "how-it-works", onclick: onHowItWorks }, w("onboarding.how_it_works"))));
  // tafs's own pages, in the page's language where kiff.dev has them, else saying they're in English, as the iPad's.
  const link = (id, words, href) => h("a", { class: "row link amber", id, href, target: "_blank", rel: "noopener noreferrer" }, legalLabel(w, words, language));
  parts.push(group(w("settings.legal"), link("legal-terms", w("settings.terms"), legal.tafsTerms(language)),
    link("legal-privacy", w("settings.privacy_policy"), legal.tafsPrivacy(language))));
  parts.push(group(w("settings.about"), row(w("settings.version"), version)));
  parts.push(group(null, h("button", { class: "row link no", id: "sign-out", onclick: onSignOut }, w("settings.sign_out"))));
  return h("main", { class: "settings" }, parts);
}

/** Sign out, asked first, as the Mac asks it. */
export function signOutConfirmView({ w, device, onCancel, onConfirm }) {
  return h("div", { class: "consent-screen", role: "alertdialog", "aria-modal": "true", "aria-labelledby": "sign-out-title",
    onkeydown: (e) => { if (e.key === "Escape") onCancel(); } },
    h("h2", { id: "sign-out-title" }, w("settings.sign_out_of_kiff.title")),
    h("p", {}, w("settings.sign_out_of_kiff.body_device", { device })),
    h("div", { class: "actions" },
      h("button", { class: "quiet", id: "sign-out-cancel", type: "button", onclick: onCancel }, w("common.cancel")),
      h("button", { class: "no", id: "sign-out-confirm", type: "button", onclick: onConfirm }, w("settings.sign_out"))));
}
