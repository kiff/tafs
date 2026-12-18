// Coach's start, asked of the phone (docs/web.md, "Coach's start"; tafs-macos `CoachStart.FirstStart`, `Ask.coachTools`,
// tafs-macos#496): a browser can't approve, so for an account with no Coach it asks the phone it was added with for the
// first start's tools batch tafs cloud described, read and written again with its keys in order (not its bytes; a number
// spelled another way may differ, and the phone then refuses). The phone draws the step only from its own read of the same
// start, matches the asked batch to its own (JCS), adds the draft with its Cards in KIFF's words, and signs the pair; this
// page then follows Coach's chat once the phone has started it. The ask grants nothing, so the device key signs it.

/** KIFF's gateway, the batch's host (`mcp.kiff.dev`), and its one askable route. */
export const GATEWAY = "https://mcp.kiff.dev";
export const TOOLS_BATCH = "/v1/connections/batch";
export const DRAFT_PATH = "/v1/me/agent-drafts";
/** The most an asked body may be, and the whole ask with it escaped (KIFF's `asks.MaxBody` + 4 KB). */
export const MAX_BODY = 64 * 1024;
export const MAX_ASK = MAX_BODY + 4 * 1024;

/**
 * Whether `text` is one JSON value naming no key twice in any object (KIFF's `noRepeatedKeys`): a key written another way
 * (`"a"` and `"\u0061"`) is the same key. JSON.parse keeps the last of two, so it's checked on the text itself. False for
 * text that isn't JSON.
 */
export function keysOnce(text) {
  let i = 0;
  const ws = () => { while (i < text.length && " \t\n\r".includes(text[i])) i++; };
  const str = () => {
    const start = i;
    if (text[i] !== '"') throw 0;
    i++;
    while (i < text.length && text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
    if (text[i] !== '"') throw 0;
    i++;
    return JSON.parse(text.slice(start, i));
  };
  const value = () => {
    ws();
    const c = text[i];
    if (c === "{") {
      i++;
      const seen = new Set();
      ws();
      if (text[i] === "}") { i++; return; }
      for (;;) {
        ws();
        const key = str();
        if (seen.has(key)) throw 0;
        seen.add(key);
        ws();
        if (text[i++] !== ":") throw 0;
        value();
        ws();
        const next = text[i++];
        if (next === "}") return;
        if (next !== ",") throw 0;
      }
    }
    if (c === "[") {
      i++;
      ws();
      if (text[i] === "]") { i++; return; }
      for (;;) {
        value();
        ws();
        const next = text[i++];
        if (next === "]") return;
        if (next !== ",") throw 0;
      }
    }
    if (c === '"') return void str();
    const m = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(i, i + 400));
    if (!m) throw 0;
    i += m[0].length;
  };
  try {
    JSON.parse(text);
    value();
    ws();
    return i === text.length;
  } catch {
    return false;
  }
}

/** A JSON value written again with every object's keys in order: what the ask carries (the phone compares by JCS). */
export function sortedJSON(v) {
  if (Array.isArray(v)) return "[" + v.map(sortedJSON).join(",") + "]";
  if (v && typeof v === "object") return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + sortedJSON(v[k])).join(",") + "}";
  return JSON.stringify(v);
}

/** Whether a batch body is one KIFF takes as an ask (`BatchAskable`): no key twice, connections, each `control: true`. */
export function batchAskable(body) {
  if (!keysOnce(body)) return false;
  const o = JSON.parse(body);
  return Boolean(o && typeof o === "object" && !Array.isArray(o) && Array.isArray(o.connections) && o.connections.length
    && o.connections.every((c) => c && typeof c === "object" && !Array.isArray(c) && c.control === true));
}

const str = (v) => (typeof v === "string" ? v : "");

/**
 * The first start from `GET /v1/setup`'s text, as the Mac reads it: `{state, scheme, requests, listed, keysOnce}`, each
 * request `{id, method, path, gateway, cards, body}` (`cards`: how many of KIFF's Cards read, with a title or lines;
 * `body`: written again with its keys in order). Undefined when Coach exists, or there's no start, or the text isn't JSON.
 */
export function readStart(text) {
  let top;
  try { top = JSON.parse(text); } catch { return undefined; }
  if (!top || typeof top !== "object" || top.setup || !top.start || typeof top.start !== "object") return undefined;
  const s = top.start;
  const list = Array.isArray(s.requests) ? s.requests : [];
  const requests = list.flatMap((r) => {
    if (!r || typeof r !== "object" || typeof r.id !== "string" || typeof r.method !== "string" || typeof r.path !== "string" || !("body" in r)) return [];
    const cards = (Array.isArray(r.cards) ? r.cards : []).filter((c) => c && typeof c === "object"
      && (typeof (c.title ?? c.card_title ?? c.label) === "string" || (Array.isArray(c.lines) && c.lines.some((l) => typeof l === "string")))).length;
    return [{ id: r.id, method: r.method, path: r.path, gateway: r.gateway === true, cards, body: sortedJSON(r.body) }];
  });
  return { state: str(s.state) || "unknown", scheme: str(s.scheme), requests, listed: list.length, keysOnce: keysOnce(text) };
}

/** The pair, signed once on the phone: a connect and a draft, under the scheme that names two. */
export const together = (s) => s.scheme === "kiff.requests.v1" && Boolean(s.requests.find((r) => r.id === "connect")) && Boolean(s.requests.find((r) => r.id === "draft"));

/**
 * The ask for Coach's start (`{method, url, body}` in that order), or undefined: only for a start to give that is the pair,
 * its draft KIFF's with Cards in KIFF's words, its batch on KIFF's gateway, read with no key twice, that KIFF would take.
 */
export function startAsk(start, gateway = GATEWAY) {
  if (!start || !start.keysOnce || start.state !== "to_give" || !together(start)) return undefined;
  const draft = start.requests.find((r) => r.id === "draft"), connect = start.requests.find((r) => r.id === "connect");
  if (draft.method !== "POST" || draft.path !== DRAFT_PATH || draft.gateway || draft.cards < 1) return undefined;
  if (!connect.gateway || connect.method !== "POST" || connect.path !== TOOLS_BATCH) return undefined;
  if (new TextEncoder().encode(connect.body).length > MAX_BODY || !batchAskable(connect.body)) return undefined;
  const ask = JSON.stringify({ method: "POST", url: gateway + TOOLS_BATCH, body: connect.body });
  return new TextEncoder().encode(ask).length <= MAX_ASK ? ask : undefined;
}

/** tafs cloud's Setup read, as its text (the repeated-key check needs it): `{status, text}`. A plain read: no time zone. */
export async function readSetup({ fetch, base, session, lang, app }) {
  const res = await fetch(base + "/v1/setup", { headers: { authorization: "Bearer " + session.token, accept: "application/json", "accept-language": lang, "x-tafs-app": app } });
  return { status: res.status, text: res.ok ? await res.text() : "" };
}
