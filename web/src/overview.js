// The Overview's columns and chips (tafs-macos docs/overview.md), read as the Mac reads them: a taf's Card in one line from
// KIFF's numbers, its Last result from its runs, who uses it from KIFF's grants, and the account's labels. The numbers are
// KIFF's and the words tafs cloud's; the page only takes one number from the other and writes the result.

const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const isInt = (v) => Number.isInteger(v);

/** An amount KIFF sent (`{minor, unit, scale}`), or undefined when it isn't one. */
export function amountOf(a) {
  if (!a || typeof a !== "object" || !isInt(a.minor) || !isInt(a.scale) || a.scale < 0) return undefined;
  return { minor: a.minor, unit: typeof a.unit === "string" ? a.unit : undefined, scale: a.scale };
}

/**
 * An amount as the language writes money (the Mac's `TafCard.Amount.written`): "€1,960", "€12.50". Whole amounts without
 * their zeros; a unit that is a currency's code as that currency, another unit after the number, no unit the number alone.
 */
export function written(amount, lang) {
  const places = Math.max(0, Math.min(amount.scale, 6));
  const divisor = 10 ** places;
  const whole = places === 0 || amount.minor % divisor === 0;
  const digits = whole ? 0 : places;
  const value = amount.minor / divisor;
  const unit = amount.unit;
  if (unit && /^[A-Z]{3}$/.test(unit)) {
    try {
      return new Intl.NumberFormat(lang, { style: "currency", currency: unit, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
    } catch {
      // A code the browser doesn't know as a currency: the number, then the code.
    }
  }
  const number = new Intl.NumberFormat(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
  return unit ? `${number} ${unit}` : number;
}

// KIFF's windows in the app's own words (the Mac's `CardWindow`); tafs cloud's words name only a window the app doesn't know.
const WINDOWS = {
  calendar_day: ["card.window.a_day", "card.window.today"],
  week: ["card.window.a_week", "card.window.this_week"],
  month: ["card.window.a_month", "card.window.this_month"],
  rolling_24h: ["card.window.any_day", "card.window.last_day"],
  rolling_7d: ["card.window.any_week", "card.window.last_week"],
  rolling_1h: ["card.window.any_hour", "card.window.last_hour"],
  lifetime: ["card.window.in_total", "card.window.so_far"],
};
const windowKeys = (raw) => WINDOWS[raw === "day" ? "calendar_day" : raw];

/** The window now ("today"): the app's words for a window it knows, else tafs cloud's (`window_words.now`), else "". */
export function windowNow(total, w) {
  const keys = windowKeys(total.window);
  return keys ? w(keys[1]) : str(total.window_words?.now) ?? "";
}

/**
 * A taf's first Card in one line, as the Overview's Card column says it (the Mac's `TafCard.line`): what is left of its
 * money ("€800 left today of €1,000"), else of its calls; undefined with no figure. A Card with a money total says its
 * money or nothing, never its calls in place of money it couldn't read.
 */
export function cardLine(card, w) {
  if (!card || typeof card !== "object") return undefined;
  const total = card.total && typeof card.total === "object" ? card.total : undefined;
  if (total) {
    const limit = amountOf(total.limit), used = amountOf(total.used);
    if (!limit || !used || limit.unit !== used.unit || limit.scale !== used.scale) return undefined;
    const left = { ...limit, minor: Math.max(0, limit.minor - used.minor) };
    return `${written(left, w.lang)} ${w("card.hero.left_of", { window: windowNow(total, w), limit: written(limit, w.lang) })}`;
  }
  const calls = card.calls && typeof card.calls === "object" ? card.calls : undefined;
  if (calls && isInt(calls.limit) && isInt(calls.used)) {
    const left = Math.max(0, calls.limit - calls.used);
    const n = new Intl.NumberFormat(w.lang);
    return `${n.format(left)} ${w.count("card.hero.calls_left_of", left, { window: windowNow(calls, w), limit: n.format(calls.limit) })}`;
  }
  return undefined;
}

/** A taf's runs (`GET /v1/tafs/{id}/runs`): each with its chat, time and why it stopped, as the Mac's `Runs.Run`. */
export function readRuns(answer) {
  if (!Array.isArray(answer?.runs)) return undefined;
  return answer.runs.map((r) => ({ session: str(r?.session), at: str(r?.at), error: str(r?.error) }));
}

/** A run's report (`GET /v1/tafs/{id}/runs/{session}`): its status and its last answer. */
export function readReport(answer) {
  const r = answer?.report;
  if (!r || typeof r !== "object") return undefined;
  return { status: typeof r.status === "string" ? r.status : "", text: typeof r.text === "string" ? r.text : "" };
}

/** The run whose report is the last result: the newest with a chat. */
export const latestRun = (runs) => runs.find((r) => r.session);

/**
 * The Last result, by the iPad's rule (the Mac's `Runs.line`): the report's first line without Markdown's marks; else why
 * the run stopped; else "Last ran at {time}" by the list's `last_run`, else by the run; else "Nothing yet".
 */
export function lastResultLine({ latest, newest, report, lastRun }, w, time) {
  if (report) {
    const first = report.text.split("\n").map((l) => l.trim()).find(Boolean);
    if (first) return first.replaceAll("**", "").replaceAll("#", "").trim();
  }
  const error = (latest ?? newest)?.error;
  if (error) return error;
  return lastRanLine(lastRun ?? (latest ?? newest)?.at, w, time);
}

/** Before a taf's runs are read: "Last ran at {time}" by `last_run`, else "Nothing yet"; never "–". */
export const lastRanLine = (lastRun, w, time) => (lastRun && Number.isFinite(Date.parse(lastRun)) ? w("people.last_ran", { time: time(lastRun) }) : w("overview.nothing_yet"));

/** The account's labels in Home's order, each read on its own (`labels`), as the Mac's `HomeLabels.list`. */
export function readLabels(list) {
  if (!Array.isArray(list)) return [];
  return list.flatMap((l) => {
    if (!l || typeof l !== "object") return [];
    const id = str(l.id), name = str(l.name);
    if (!id || !name) return [];
    const waiting = isInt(l.waiting) ? l.waiting : l.waiting === true ? 1 : 0;
    return [{ id, name, color: str(l.color) ?? "", count: isInt(l.count) ? l.count : 0, waiting, headline: str(l.headline?.words) }];
  });
}

/** A taf's labels by id; another shape reads as none. */
export const labelIDs = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" && x) : []);

/** A taf's labels, in the account's order. */
export const labelsOf = (taf, labels) => (taf.labels?.length ? labels.filter((l) => taf.labels.includes(l.id)) : []);

/** The tafs under a chip: all, or those carrying it, in Home's order; a label that's gone shows them all. */
export function filtered(tafs, label, labels) {
  if (!label || !labels.some((l) => l.id === label)) return tafs;
  return tafs.filter((t) => t.labels?.includes(label));
}

/** KIFF's groups (`GET /v1/groups`), as the Mac's `People.Group`: undefined when one doesn't read, as the iPad's. */
export function readGroups(answer) {
  if (!Array.isArray(answer?.groups)) return undefined;
  const groups = [];
  for (const g of answer.groups) {
    if (!g || typeof g.id !== "string" || typeof g.name !== "string" || !Array.isArray(g.members) || !Array.isArray(g.agents)) return undefined;
    if (!g.members.every((m) => m && typeof m.subject === "string" && typeof m.role === "string") || !g.agents.every((a) => typeof a === "string")) return undefined;
    groups.push({ id: g.id, name: g.name, everyone: g.everyone === true, members: g.members.map((m) => ({ subject: m.subject, role: m.role })), agents: g.agents });
  }
  return groups;
}

/** KIFF's people on the account (`GET /v1/tenant/members`), as the Mac's `People.Person`; undefined when one doesn't read. */
export function readMembers(answer) {
  if (!Array.isArray(answer?.members)) return undefined;
  const people = [];
  for (const p of answer.members) {
    if (!p || typeof p.subject !== "string" || typeof p.role !== "string" || typeof p.status !== "string") return undefined;
    people.push({ subject: p.subject, role: p.role, status: p.status, email: typeof p.email === "string" ? p.email : undefined, you: p.you === true });
  }
  return people;
}

/** A taf's grants (`GET /v1/agents/{agent}/grants`): each a group or a person. */
export function readGrants(answer) {
  if (!Array.isArray(answer?.grants)) return undefined;
  return answer.grants.filter((g) => g && typeof g === "object").map((g) => ({ group: str(g.group), subject: str(g.subject) }));
}

/** A person as the app shows them: their email, else KIFF's id for them. */
const label = (subject, people) => {
  const p = people.find((x) => x.subject === subject);
  return (p?.email || undefined) ?? subject;
};

/**
 * Who uses a taf, under its name for whoever manages it (the Mac's `Shares.usedBy`): each group and person it's shared
 * with, then how many people ("Support, ana@acme.com · 4 people"), or "Not shared"; undefined until its grants are read.
 * The count is held together by no-break spaces, so a narrow column moves it whole.
 */
export function usedBy(grants, groups = [], people = [], w) {
  if (!grants) return undefined;
  if (!grants.length) return w("people.not_shared");
  const subjects = new Set(), names = [];
  for (const g of grants) {
    const group = g.group ? groups.find((x) => x.id === g.group) : undefined;
    if (group) {
      names.push(group.everyone ? w("people.everyone_group") : group.name);
      group.members.forEach((m) => subjects.add(m.subject));
    } else if (g.subject) {
      names.push(label(g.subject, people));
      subjects.add(g.subject);
    }
  }
  return `${names.join(", ")} · ${w.count("people.count", subjects.size).replaceAll(" ", "\u00a0")}`;
}

/**
 * Who a taf is shared with, under its head on its page for whoever manages it (the Mac's `Shares.sharedWith`): "Sharing…"
 * until its grants are read; KIFF's default group alone in its own sentence; else "Shared with " and each group and person,
 * never the person signed in; "Not shared" with none.
 */
export function sharedWith(grants, groups = [], people = [], email, w) {
  if (!grants) return w("people.sharing");
  if (grants.length === 1 && grants[0].group && groups.find((g) => g.id === grants[0].group)?.everyone) return w("people.shared_with_everyone");
  const mine = email?.toLowerCase();
  const you = (subject) => {
    const p = people.find((x) => x.subject === subject);
    return p?.you === true || (mine !== undefined && (p?.email?.toLowerCase() === mine || subject.toLowerCase() === mine));
  };
  const names = grants.flatMap((g) => {
    const group = g.group ? groups.find((x) => x.id === g.group) : undefined;
    if (group) return [group.everyone ? w("people.everyone_group") : group.name];
    return g.subject && !you(g.subject) ? [label(g.subject, people)] : [];
  });
  if (!names.length) return w("people.not_shared");
  let list;
  try { list = new Intl.ListFormat(w.lang, { type: "conjunction" }).format(names); } catch { list = names.join(", "); }
  return w("people.shared_with_prefix") + list;
}
