// Account › KIFF account, as the iPad's `AccountView` (SignInView.swift) and the Mac's `KiffAccountPage`: the account's
// name, its id and who is signed in; its time zone; Download my data where tafs cloud offers it; and at the bottom, set
// apart, Delete account, which on the web, as on the Mac, says where it's done and sends nothing (docs/web.md, "Account").

import { h } from "./dom.js";
import { readyLine } from "../account.js";

const group = (...rows) => h("section", { class: "group" }, h("div", { class: "panel" }, rows));
const row = (label, value, attrs = {}) => h("div", { class: "row", ...attrs }, h("span", {}, label), h("span", { class: "soft value" }, value));
const foot = (words, attrs = {}) => h("p", { class: "soft foot-note", ...attrs }, words);

/**
 * `x`: `{data, starting, fetching, why, deleteAsked}`, where `data` is Download my data as read (`readDataExport`), null
 * where tafs cloud doesn't offer it, undefined until read; `size` writes its size.
 */
export function kiffAccountView({ w, me, x, size, onBack, onStart, onSave, onDelete }) {
  const parts = [
    h("header", { class: "top" }, h("button", { class: "quiet", id: "back", onclick: onBack }, w("common.back")), h("h1", {}, w("settings.kiff_account"))),
    group(
      row(w("settings.kiff_account"), me?.account ?? "", { id: "account-name" }),
      me?.accountId ? row(w("settings.account_id"), me.accountId, { id: "account-id" }) : null,
      me?.signedInAs ? row(w("settings.signed_in_as"), me.signedInAs, { id: "signed-in-as" }) : null),
    group(row(w("settings.time_zone_title"), me?.timeZone ?? "UTC", { id: "account-zone" })),
    foot(w("settings.time_zone.uses_this")),
  ];
  // An admin's download is the whole account's, started in tafs on their phone or computer; here it's read, and saved once ready.
  if (x.data) parts.push(group(...downloadRows({ w, x, size, onStart: me?.exportsAccount ? null : onStart, onSave })));
  if (me?.mayDeleteAccount) {
    parts.push(group(
      h("button", { class: "row link no", id: "delete-account", type: "button", onclick: onDelete }, w("settings.delete_account.row")),
      x.deleteAsked ? h("p", { class: "row no", id: "delete-elsewhere", role: "status" }, w("settings.delete_account.elsewhere_computer")) : null));
    parts.push(foot(w("sign_in.deletes_every_taf_runs_chats")));
  }
  return h("main", { class: "settings account-page" }, parts);
}

/** Download my data, as the iPad's `DownloadMyDataSection`: its title and what it carries, then its state. */
function downloadRows({ w, x, size, onStart, onSave }) {
  const elsewhere = () => h("p", { class: "row soft", id: "download-elsewhere" }, w("export.download_account_elsewhere"));
  const d = x.data;
  const rows = [h("div", { class: "row download-head" }, h("div", {}, h("strong", {}, w("export.download_row")), h("p", { class: "soft" }, w("export.download_about"))))];
  if (d.status === "preparing") {
    rows.push(h("p", { class: "row soft", id: "download-preparing", role: "status", "aria-busy": "true" }, w("export.download_preparing")),
      h("p", { class: "row soft" }, w("export.download_leave")));
  } else if (d.status === "ready") {
    rows.push(h("p", { class: "row ok", id: "download-ready" }, readyLine(w, size(d.size))),
      h("button", { class: "row link amber", id: "download-save", type: "button", disabled: x.fetching, onclick: onSave }, w("common.save")),
      h("p", { class: "row soft" }, w("export.download_kept")));
  } else if (d.status === "failed") {
    rows.push(h("p", { class: "row no", id: "download-failed" }, w("export.download_failed")),
      onStart ? h("button", { class: "row link amber", id: "download-again", type: "button", disabled: x.starting, onclick: onStart }, w("common.try_again")) : elsewhere());
  } else {
    rows.push(onStart ? h("button", { class: "row link amber", id: "download-my-data", type: "button", disabled: x.starting, onclick: onStart }, w("export.download_row")) : elsewhere());
  }
  if (x.why) rows.push(h("p", { class: "row no", id: "download-why", role: "alert" }, x.why));
  return rows;
}
