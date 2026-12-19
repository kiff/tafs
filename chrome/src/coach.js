// Coach in the side panel (docs/chrome.md, "Coach in the side panel"): the same Coach chat the apps use, through tafs
// cloud's own routes, signed in as a view-only KIFF device of the account. It can read and send, never approve: KIFF
// refuses anything else for a view-only session. The panel sends the owner's words and the files they picked (attach.js). When Coach
// or a taf works on a page, its first step there is to read it itself, through planque.

import { workOf, reportBody } from "./chatrow.js";
import { pathPart } from "./path.js";

export const CLOUD = "https://cloud.tafs.kiff.dev";

/** The longest message tafs cloud takes. */
export const MAX_TEXT = 2000;

/**
 * A chat's messages as the panel draws them: the person's and the taf's, with their id, time, chat, kind, the page they
 * carried, and an answer's work (chatrow.js `workOf`: how long and the steps, in tafs cloud's words, never a tool's name).
 */
/** The thread's held calls, in order: KIFF's id for each and its time. One that doesn't read is left out, never the thread. */
function heldOf(items) {
  return (Array.isArray(items) ? items : [])
    .filter((i) => i && i.type === "held" && i.held && typeof i.held.exception === "string" && i.held.exception && typeof i.held.at === "string")
    .map((i) => ({ exception: i.held.exception, at: i.held.at }));
}

function chatMessages(list) {
  return (Array.isArray(list) ? list : [])
    .filter((m) => m && (m.from === "owner" || m.from === "taf") && typeof m.text === "string")
    .map((m) => {
      const work = m.from === "taf" ? workOf(m.work) : null;
      return {
        from: m.from,
        text: m.text,
        at: m.at,
        ...(typeof m.session === "string" && m.session ? { session: m.session } : {}),
        ...(m.kind === "kickoff" ? { kind: "kickoff" } : {}),
        ...(typeof m.id === "string" && m.id ? { id: m.id } : {}),
        ...(typeof m.reading === "string" && m.reading ? { reading: m.reading } : {}),
        ...(work ? { work } : {}),
      };
    });
}

/**
 * The chat's failed turn, as tafs cloud reads it (`failed: {run, code, words, retry?, retry_label?}`, contracts/
 * conversation-failed.json): the latest run ended in an error, said in the person's language. Its `words` are drawn as they
 * are, whatever the code; `retry` and `retry_label` say whether it offers Try again, and in which words (coachchat.js
 * `retryOf`). Null when there's none, or no words to show.
 */
export function failedOf(t) {
  const f = t && t.failed;
  if (!f || typeof f !== "object" || typeof f.run !== "string" || !f.run || typeof f.words !== "string" || !f.words.trim()) return null;
  const label = typeof f.retry_label === "string" ? f.retry_label.trim().slice(0, 60) : "";
  return { run: f.run, code: typeof f.code === "string" ? f.code : "", words: f.words, retry: f.retry === true, ...(label ? { retryLabel: label } : {}) };
}

/**
 * What the owner wrote to the run at work, as the thread's `steering` says it (docs/chat.md, "Writing while the taf
 * works"): `untaken`, the words its run hasn't read yet, in order, and `held`, the words tafs cloud keeps for that chat
 * until the taf is done. Words only, each trimmed; none of either is `{untaken: [], held: null}`.
 */
export function steeringOf(s) {
  const words = (m) => (m && typeof m.text === "string" ? m.text.trim() : "");
  const untaken = (s && Array.isArray(s.untaken) ? s.untaken : []).map(words).filter(Boolean);
  const held = s ? words(s.held) : "";
  return { untaken, held: held || null };
}

/**
 * A card of the chat, as tafs cloud sends it: `{at, session, run, seq, component, answer?}`, the card's own fields in
 * `component` and its answer beside them (docs/chat.md, "Cards that wait for an answer"). A flat card is read as it is.
 */
function cardOf(c) {
  return c && typeof c.component === "object" && c.component ? c.component : c || {};
}

/** The chat's cards from its one ordered list (`items`, docs/chat.md "The thread in one order"), as tafs cloud sends each. */
export function cardsOf(items) {
  if (!Array.isArray(items)) return [];
  return items.filter((x) => x && x.type === "card" && x.card && typeof x.card.component === "object" && x.card.component).map((x) => x.card);
}

/** Whether a card of the chat waits on the person's phone: an approval or a sign-in with no answer yet. */
export function waitsOnPhoneOf(components) {
  return Array.isArray(components) && components.some((c) => c && !c.answer && ["approval", "sign_in"].includes(cardOf(c).type));
}

/** A taf's question shows at most this many choices, as kiff/agents' `ask_owner` offers. */
const QUESTION_CHOICES = 4;

/**
 * The taf's question its run waits on the person with, if any (docs/chat.md, "A taf's question"): its newest `ask_owner`
 * card with no answer. `{id, run, session, title, text, choices: [{label, value}]}`, every word the taf's own; `session` is
 * the chat it waits in, which a choice is answered from. Null when none waits, or one with no words or no chat.
 */
export function questionOf(components) {
  if (!Array.isArray(components)) return null;
  const c = components.findLast((x) => x && cardOf(x).type === "ask_owner");
  if (!c || c.answer) return null;
  const card = cardOf(c);
  const text = typeof card.text === "string" ? card.text.trim() : "";
  if (typeof card.id !== "string" || !card.id || !text || typeof c.session !== "string" || !c.session) return null;
  const choices = (Array.isArray(card.options) ? card.options : [])
    .filter((o) => o && typeof o.label === "string" && o.label.trim() && typeof o.value === "string" && o.value)
    .slice(0, QUESTION_CHOICES)
    .map((o) => ({ label: o.label.trim(), value: o.value }));
  const title = typeof card.title === "string" ? card.title.trim() : "";
  return { id: card.id, run: typeof c.run === "string" ? c.run : "", session: c.session, ...(title ? { title } : {}), text, choices };
}

export class Coach {
  constructor({ token, fetch = globalThis.fetch.bind(globalThis), base = CLOUD, lang = "en" }) {
    Object.assign(this, { token, fetch, base, lang });
    this.coachID = null;
  }

  async call(method, path, body) {
    const res = await this.fetch(this.base + path, {
      method,
      headers: { authorization: "Bearer " + this.token, accept: "application/json", "accept-language": this.lang, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    // A refusal keeps tafs cloud's own words for people (`words`), when it sent them, for the panel to show as they are.
    const words = typeof data.words === "string" && data.words.trim() ? data.words.trim() : undefined;
    if (!res.ok) throw Object.assign(new Error(words || data.error || "tafs cloud answered " + res.status), { status: res.status, code: data.code, ...(words ? { words } : {}) });
    return data;
  }

  /** The account's Coach, or null when it isn't started (Coach starts on the phone). */
  async coach() {
    if (this.coachID) return this.coachID;
    const { setup } = await this.call("GET", "/v1/setup");
    this.coachID = setup && setup.id ? setup.id : null;
    return this.coachID;
  }

  /**
   * The chat as the apps read it: the messages (owner's and Coach's), and whether Coach is at work. `session` names one
   * of the person's chats (`GET …/conversation/{session}`); none reads the live one.
   */
  async thread(session = null) {
    const id = await this.coach();
    if (!id) return null;
    const t = await this.call("GET", "/v1/tafs/" + pathPart(id) + "/conversation" + (session ? "/" + pathPart(session) : ""));
    return {
      messages: chatMessages(t.messages),
      working: t.working ? t.working.session : null,
      failed: failedOf(t),
      // A card that waits on the owner (an approval, a sign-in) is answered on the phone, never here.
      waitsOnPhone: waitsOnPhoneOf(t.components),
      // The chat's cards as tafs cloud placed them (`items` of type `card`), for a page that draws each; this panel doesn't.
      cards: cardsOf(t.items),
    };
  }

  /** The account's tafs as the person sees them (`GET /v1/tafs`): `{id, name, agent}`, an agent being KIFF's id for it. */
  async tafs() {
    const r = await this.call("GET", "/v1/tafs");
    return (r.tafs || [])
      .filter((t) => t && typeof t.id === "string" && t.id && typeof t.kiff_agent === "string" && t.kiff_agent)
      .map((t) => ({ id: t.id, name: typeof t.name === "string" ? t.name : "", agent: t.kiff_agent }));
  }

  /**
   * The account's tafs, read once for `key` (this Chrome's connections as the relay last said them) and kept: a chat's
   * reads and sends ask tafs cloud for none. A change of the connections reads them again, and `fresh` does too (the
   * panel shown). A read that fails isn't kept.
   */
  keptTafs(key, fresh = false) {
    if (fresh || !this.tafsKept || this.tafsKey !== key) {
      const read = this.tafs();
      this.tafsKey = key;
      this.tafsKept = read;
      read.catch(() => {
        if (this.tafsKept === read) this.tafsKept = null;
      });
    }
    return this.tafsKept;
  }

  /** A taf's own chat, as the phone reads it: the same shape as Coach's `thread`. */
  async tafThread(id) {
    const t = await this.call("GET", "/v1/tafs/" + pathPart(id) + "/conversation");
    return {
      messages: chatMessages(t.messages),
      working: t.working ? t.working.session : null,
      // The run at work, which a message typed while it works is written to (`steerTaf`).
      run: t.working && typeof t.working.run === "string" && t.working.run ? t.working.run : null,
      steering: steeringOf(t.steering),
      failed: failedOf(t),
      waitsOnPhone: waitsOnPhoneOf(t.components),
      // The taf's question its run waits on the person with: answered here, by a choice or by a message typed in this chat.
      question: questionOf(t.components),
      // KIFF's held calls where the taf made them (`items` of type `held`): the web's taf page draws each from Needs you's
      // own list; this panel answers none.
      held: heldOf(t.items),
    };
  }

  /**
   * A taf's open trial's own chat (`GET /v1/tafs/{id}/trial/conversation`), read as its chat is: the version being tried
   * answers there, under a Card of its own, while the live version keeps working.
   */
  async trialThread(id) {
    const t = await this.call("GET", "/v1/tafs/" + pathPart(id) + "/trial/conversation");
    return { messages: chatMessages(t.messages), working: t.working ? t.working.session : null, failed: failedOf(t), waitsOnPhone: waitsOnPhoneOf(t.components) };
  }

  /** One message to the open trial (`POST /v1/tafs/{id}/trial/messages {text}`): words only, never streamed. */
  async sendToTrial(id, words) {
    const text = String(words || "").trim().slice(0, MAX_TEXT);
    if (!text) throw Object.assign(new Error("nothing to send"), { code: "empty" });
    return this.call("POST", "/v1/tafs/" + pathPart(id) + "/trial/messages", { text });
  }

  /**
   * Writes the owner's words to taf `id`'s run at work (`POST /v1/tafs/{id}/steer` with `hold: true`), as the phones do
   * (docs/chat.md, "Writing while the taf works"): the run reads them at its next step, or tafs cloud holds them for that
   * chat and sends them once the taf is done (`{sent}` or `{held}`). Sent once: a refusal is never sent again from here.
   * Words only; a message with files goes as a new message.
   */
  async steerTaf(id, run, words, clientID) {
    const text = String(words || "").trim().slice(0, MAX_TEXT);
    if (!text || typeof run !== "string" || !run) throw Object.assign(new Error("nothing to write"), { code: "empty" });
    return this.call("POST", "/v1/tafs/" + pathPart(id) + "/steer", { run, text, hold: true, client_message_id: clientID });
  }

  /**
   * The person's choice for the taf's question (`POST /v1/tafs/{id}/components/{card}/answer {answer, session}`), sent from
   * the chat it waits in, as the phones send it: words, never an approval. A card that doesn't wait any more answers 409.
   */
  async answerQuestion(id, card, answer, session) {
    return this.call("POST", "/v1/tafs/" + pathPart(id) + "/components/" + pathPart(card) + "/answer", { answer, session });
  }

  /**
   * Sends the owner's words, and the files they attached (ids, at most 5), to a taf's own chat, with the page in front as
   * Coach's send has it (`page`, read on this send, only on the taf's own signed sites: sw.js), and only with words.
   */
  async sendToTaf(id, words, clientID, attachments = [], page = null) {
    const text = String(words || "").trim().slice(0, MAX_TEXT);
    const files = fileIDs(attachments);
    if (!text && !files.length) throw Object.assign(new Error("nothing to send"), { code: "empty" });
    const body = { text, client_message_id: clientID, ...(files.length ? { attachments: files } : {}) };
    return this.postWithPage("/v1/tafs/" + pathPart(id) + "/messages", body, text, page);
  }

  /**
   * POSTs a message with the page in front, when there is one and words go with it, as data for this turn only: tafs cloud
   * keeps its host, never its text. A page tafs cloud refuses (`page_refused`, nothing started) never holds the message: the
   * words go once more on their own, and the answer says `page_refused`.
   */
  async postWithPage(path, body, text, page) {
    if (text && page && typeof page.url === "string" && typeof page.text === "string") {
      body = { ...body, page: { url: page.url, title: String(page.title || ""), text: page.text, truncated: page.truncated === true } };
    }
    try {
      return await this.call("POST", path, body);
    } catch (e) {
      if (!body.page || e.status !== 400 || e.code !== "page_refused") throw e;
      const { page: _dropped, ...words } = body; // eslint-disable-line no-unused-vars
      const sent = await this.call("POST", path, words);
      return { ...sent, page_refused: true };
    }
  }

  /**
   * Declares a file the person will attach to a message to taf `id` (Coach's when `id` is null): `{media_type, name, size,
   * sha256}`. tafs cloud answers its id and where to upload its bytes, which the panel does itself (attach.js).
   */
  async attach(id, file) {
    const taf = id || (await this.coach());
    if (!taf) throw Object.assign(new Error("Coach isn't started"), { code: "no_coach" });
    const body = { media_type: String(file.media_type || ""), name: String(file.name || "").slice(0, 200), size: Number(file.size), sha256: String(file.sha256 || "") };
    return this.call("POST", "/v1/tafs/" + pathPart(taf) + "/attachments", body);
  }

  /**
   * The person's chats with Coach, newest first, as the phone's Previous conversations lists them: `{session, title,
   * updated}`. A chat they set aside carries `set_aside` and isn't offered.
   */
  async chats() {
    const id = await this.coach();
    if (!id) return [];
    const r = await this.call("GET", "/v1/tafs/" + pathPart(id) + "/chats");
    return (r.chats || [])
      .filter((c) => c && typeof c.session === "string" && c.session && !c.set_aside)
      .map((c) => ({ session: c.session, title: typeof c.title === "string" ? c.title : "", updated: c.updated }));
  }

  /** The chats the person archived, newest first, in the same shape: the list to put one back from. */
  async archivedChats() {
    const id = await this.coach();
    if (!id) return [];
    const r = await this.call("GET", "/v1/tafs/" + pathPart(id) + "/chats/archived");
    return (r.chats || [])
      .filter((c) => c && typeof c.session === "string" && c.session)
      .map((c) => ({ session: c.session, title: typeof c.title === "string" ? c.title : "", updated: c.updated }));
  }

  /**
   * Archives one of the person's chats with Coach (`POST …/chats/{session}/archive`), or puts it back (`…/unarchive`): it
   * leaves their list and is kept, never deleted, so `archived: false` undoes it. It gives nothing, so it's not signed, as on
   * the phone.
   */
  async archive(session, archived = true) {
    const id = await this.coach();
    if (!id) throw Object.assign(new Error("Coach isn't started"), { code: "no_coach" });
    if (typeof session !== "string" || !session) throw Object.assign(new Error("no such chat"), { code: "bad_chat" });
    return this.call("POST", "/v1/tafs/" + pathPart(id) + "/chats/" + pathPart(session) + "/" + (archived ? "archive" : "unarchive"));
  }

  /**
   * Reports an answer of taf `id`'s (Coach's when `id` is null) by its message id, as the phones do (`POST …/messages/{message}/
   * report`, docs/chat.md "Reporting an answer"): a reason, the note when there is one, and the chat's `session`, always: tafs
   * cloud takes a report from the panel only for an answer in a chat it may show. Answers `{id, at, new}`; `new: false` when
   * the person had reported it already.
   */
  async report(id, message, { reason, note, session }) {
    const body = reportBody(reason, note, session);
    if (!body || typeof message !== "string" || !message) throw Object.assign(new Error("not a report tafs cloud takes"), { code: "bad_report" });
    const taf = id || (await this.coach());
    if (!taf) throw Object.assign(new Error("Coach isn't started"), { code: "no_coach" });
    const { report } = await this.call("POST", "/v1/tafs/" + pathPart(taf) + "/messages/" + pathPart(message) + "/report", body);
    return report || {};
  }

  /** The person's page consent at tafs cloud: `{given, version}` (Coach reading the page in front, docs/chrome.md). */
  async pageConsent() {
    const { consent } = await this.call("GET", "/v1/me/page-consent");
    return consent || { given: false };
  }

  /**
   * This account's Chromes' choices at tafs cloud (`GET /v1/me/chromes/choices`, choices.js): read, never written, here. Only from
   * this build's own base, with no redirect followed, no cookie sent and nothing cached, and only a 200 is an answer: any other
   * status, or a redirect a fetch followed anyway, throws, so it reads as no yes.
   */
  async chromeChoices() {
    const res = await this.fetch(this.base + "/v1/me/chromes/choices", {
      method: "GET",
      headers: { authorization: "Bearer " + this.token, accept: "application/json" },
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
    });
    if (res.redirected || res.status !== 200) {
      const data = await Promise.resolve().then(() => res.json()).catch(() => ({}));
      throw Object.assign(new Error("tafs cloud answered " + res.status), { status: res.status, code: (data && data.code) || (res.redirected ? "redirected" : undefined) });
    }
    return res.json();
  }

  /** They allow it, to `version`'s words, from this extension's own screen. */
  async allowPage(version) {
    const { consent } = await this.call("POST", "/v1/me/page-consent", { version });
    return consent || { given: false };
  }

  /** They withdraw it. */
  async withdrawPage() {
    const { consent } = await this.call("DELETE", "/v1/me/page-consent");
    return consent || { given: false };
  }

  /**
   * Sends the owner's words: into the live chat, into the chat `session` names, or,
   * with `newChat`, into a new one (the answer says its `session`).
   */
  async send(words, { clientID, session = null, newChat = false, page = null, attachments = [] } = {}) {
    const id = await this.coach();
    if (!id) throw Object.assign(new Error("Coach isn't started"), { code: "no_coach" });
    const text = String(words || "").trim().slice(0, MAX_TEXT);
    const files = fileIDs(attachments);
    if (!text && !files.length) throw Object.assign(new Error("nothing to send"), { code: "empty" });
    const body = { text, client_message_id: clientID };
    if (files.length) body.attachments = files;
    if (newChat) body.new_chat = true;
    else if (session) body.session = session;
    // The page in front, read on this send (aside.js): a page goes only with words (tafs cloud's rule), files alone without it.
    return this.postWithPage("/v1/tafs/" + pathPart(id) + "/messages", body, text, page);
  }
}

/** The file ids a message names: strings, each once, at most 5. Anything else is left out. */
export function fileIDs(ids) {
  return [...new Set((Array.isArray(ids) ? ids : []).filter((x) => typeof x === "string" && /^att_[0-9a-f]{32}$/.test(x)))].slice(0, 5);
}

/**
 * One Coach per session token, kept: `make(token)` builds it, and a later call with the same token gets the same one, so the
 * account's Coach id read once (`GET /v1/setup`) lasts as long as the session instead of being read again on every call.
 */
export function reusing(make) {
  let token = null;
  let kept = null;
  return (t) => {
    if (!kept || t !== token) {
      kept = make(t);
      token = t;
    }
    return kept;
  };
}
