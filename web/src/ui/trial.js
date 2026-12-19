// An open trial over its own chat (the iPad's `TrialScreen`, the Mac's `TrialBar`): "Trying version n", not live; where
// Go back and Install are answered, since both are signed; and, before its first message, tafs cloud's guide.

import { h } from "./dom.js";
import { guideLines } from "../trial.js";

/** The trial's bar, and its guide while its chat is empty. `day` writes the trial's end as a date. */
export function trialBar({ w, trial, name, empty, day }) {
  return h("section", { class: "trial-bar", id: "taf-trial", "aria-label": w("version.trial.trying", { n: String(trial.n) }) },
    h("div", { class: "trial-head" },
      h("span", { class: "trial-title" }, w("version.trial.trying", { n: String(trial.n) })),
      h("span", { class: "not-live" }, w("version.not_live_tag"))),
    // Go back and Install are signed: this browser answers neither, and says where they're answered.
    h("p", { class: "dim small", id: "trial-where" }, w("approval.device_can_not_approve_approve")),
    empty ? h("div", { class: "trial-guide", id: "trial-guide" },
      guideLines(trial, name, w, day).map((l) => h("p", { class: l.soft ? "soft small" : "" }, l.text))) : null);
}
