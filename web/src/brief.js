// Your brief, read as the iPad's `TafsCloud.Brief` reads `GET /v1/brief?label=` (docs/api.md): decisions first, the
// rest counted, what got done, one next move, the label chips and the credits line. Every word, count, order and urgency
// is tafs cloud's; a heading it didn't send is the shared catalog's (`brief.*`). Nothing here signs or approves.

const text = (v) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const list = (v) => (Array.isArray(v) ? v : []);
const counted = (v, needCount) => {
  const words = text(v?.words), count = Number.isInteger(v?.count) ? v.count : 0;
  return words && (!needCount || count > 0) ? { count, words } : undefined;
};

/** A held money call's amount as KIFF serves it (`moves`): its text, or that KIFF couldn't read it (failing closed). */
function movesOf(d) {
  if (!d || !("moves" in d)) return undefined;
  const m = d.moves;
  return m && m.read === true && text(m.text) ? { read: true, text: m.text.trim() } : { read: false };
}

function decisionOf(d) {
  const id = text(d?.id), question = text(d?.question);
  const answers = list(d?.answers).flatMap((a) => (text(a?.words) ? [{ words: a.words.trim(), answer: text(a.answer) ?? "", recommended: a.recommended === true, decline: a.decline === true }] : []));
  if (!id || !question || !answers.length) return undefined;
  const ref = d.ref && typeof d.ref === "object" ? { kind: text(d.ref.kind) ?? "", id: text(d.ref.id) ?? "", taf: text(d.ref.taf) ?? "" } : { kind: "", id: "", taf: "" };
  const why = text(d.why);
  return {
    id, question, answers, ref,
    ...(why ? { why } : {}),
    meanwhile: text(d.meanwhile) ?? "",
    ...(text(d.deadline_words) ? { deadline: d.deadline_words.trim() } : {}),
    urgent: d.urgent === true,
    ...(text(d.later?.words) ? { later: d.later.words.trim() } : {}),
    ...(text(d.cant_wait) ?? text(d.now_why) ? { cantWait: text(d.cant_wait) ?? text(d.now_why) } : {}),
    ...(text(d.note) ? { note: d.note.trim() } : {}),
    ...(movesOf(d) ? { moves: movesOf(d) } : {}),
  };
}

/** Coach's pick, drawn first and filled: only with its why, as the iPad's `recommended`. */
export const recommended = (d) => (d.why ? d.answers.find((a) => a.recommended) : undefined);

/** The brief, or undefined for an answer that isn't one (the screen then falls back to Needs you, as the iPad's). */
export function readBrief(data, shared) {
  if (!data || typeof data !== "object" || !Array.isArray(data.decisions)) return undefined;
  const ww = data.words && typeof data.words === "object" ? data.words : {};
  const words = {
    title: text(ww.title) ?? shared.title, when: text(ww.when) ?? "", decisions: text(ww.decisions) ?? shared.decisions,
    done: text(ww.done) ?? shared.done, nextMove: text(ww.next_move) ?? shared.nextMove, recommends: text(ww.recommends) ?? shared.recommends,
    meanwhile: text(ww.meanwhile) ?? shared.meanwhile, all: text(ww.all) ?? "", urgent: text(ww.urgent) ?? shared.urgent,
  };
  const done = list(data.done).flatMap((g) => {
    const cases = list(g?.cases).flatMap((c) => (text(c?.words) ? [{ name: text(c.name) ?? "", words: c.words.trim(), state: text(c.state) ?? "" }] : []));
    return cases.length ? [{ cases, ...(text(g.value) ? { value: g.value.trim() } : {}) }] : [];
  });
  const nm = data.next_move;
  const nextMove = text(nm?.words) && text(nm?.start) && text(nm?.dismiss) ? { words: nm.words.trim(), start: nm.start.trim(), dismiss: nm.dismiss.trim() } : undefined;
  return {
    words,
    decisions: data.decisions.map(decisionOf).filter(Boolean),
    more: counted(data.more, true),
    done,
    ...(nextMove ? { nextMove } : {}),
    rest: counted(data.rest, false),
    coachWaiting: counted(data.coach_waiting, true),
    ...(text(data.credits?.words) ? { credits: data.credits.words.trim() } : {}),
    labels: list(data.labels).flatMap((l) => (text(l?.id) && text(l?.name)
      ? [{ id: l.id, name: l.name, count: Number.isInteger(l.count) ? l.count : 0, waiting: Number.isInteger(l.waiting) ? l.waiting : 0 }] : [])),
  };
}

/**
 * Where an answer opens, as the iPad's `destination(of:answer:)`: a failing check opens its taf; an app's sign-in, Connect
 * apps; a held call or a step, Needs you, where its own answer is given. Nothing is answered from the brief itself.
 */
export function briefDestination(d) {
  if (d.ref.kind === "check") return d.ref.taf ? { taf: d.ref.taf } : { screen: "needsYou" };
  if (d.ref.kind === "connection") return { screen: "connectApps" };
  return { screen: "needsYou" };
}

/** `GET /v1/brief`, narrowed to a label's tafs when one is chosen. */
export const briefPath = (label) => (label ? `/v1/brief?label=${encodeURIComponent(label)}` : "/v1/brief");
