// The content script: reads a run's tab as the taf sees it, and does one act on it (docs/chrome.md, "Reading a page" and
// "Acting"). It runs in Chrome's isolated world, so the page can't see its refs or call it. It never focuses a field the
// owner is in, never submits a form by itself, and never reads a secret field's value. It reports an owner's own input in
// the tab, which pauses the run.
//
// A classic script (no import or export): the service worker injects mask.js, then this file, then calls
// `TafsPage.read()` or `TafsPage.act(act, readId)`.

(function (root) {
  if (root.TafsPage) return;
  const M = root.TafsMask;

  const MAX_TEXT = 20000;
  // A text window's budget in UTF-8 bytes, as the relay counts an answer: 20,000 characters of Japanese are 60 KB.
  const MAX_TEXT_BYTES = 20000;
  const MAX_LINKS = 200;
  const MAX_FIELDS = 200;
  const MAX_CONTROLS = 200;
  const MAX_OPTIONS = 50;

  // What the last read named: each ref's element, held only here.
  let refs = new Map();
  // What each ref's element was when it was read (its tag, kind, words and target): an act on a ref whose element has since
  // changed into something else is refused, not done.
  let prints = new Map();
  // What the last read saw each marked submit would send, by its ref (`expectOf`): held only here.
  let expects = new Map();
  // The one-line fields the last read saw Enter send nothing from (no form, a disabled default button, or a form with no button
  // and another field that blocks Enter): they carry no form mark, so their Enter has no submit hold. If the page changes while a
  // step runs so that Enter there would now send, nothing is pressed and the step is refused (form_mismatch).
  let quietEnter = new WeakSet();
  /** Ends the last quiet Enter's hold on a `form.submit()` the page made in it (`quietHold`), or null. */
  let quietSendDone = null;
  let current = null; // {read_id, href}
  let dialog = null; // the last dialog the page raised since the last read

  /** What identifies an element in a read: its tag, type, name, label, words and link target. A fill or a tick changes a
   * field's value, never these, so they hold from the read to the act. */
  function printOf(el) {
    const words = el.matches("input, textarea, select") ? "" : clean(el.innerText || el.getAttribute("aria-label") || el.title || "", 120);
    // The row it sits in (a list item, a table row, a card): a re-sorted list of identical "Add" buttons must not send an act
    // meant for one row to another. The row's words, short and hashed, so the print stays small.
    const row = el.closest("li, tr, article, [role=row], [role=listitem]");
    return [el.tagName, el.getAttribute("type") || "", el.getAttribute("name") || el.id || "", labelOf(el), words, el.getAttribute("href") || "", row ? digest(clean(row.innerText, 400)) : ""].join("\u0001");
  }

  /** A short fingerprint of a text (FNV-1a, 32 bits): a change detector, never a secret. */
  function digest(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16);
  }

  // One ref per element for the life of this document (gap 1): a read never renumbers what an earlier read named, so a ref
  // the taf holds names the same element until it goes or becomes something else. Counters never go back within a document;
  // a new document is a new script, which starts again from 1.
  const named = new WeakMap(); // element → {ref, print}
  let previous = new Map(); // the last read's refs, while the next read names
  let previousPrints = new Map();
  const counters = { f: 0, c: 0, l: 0 };

  /** Names `el` in this read, as `kind` ("f", "c" or "l"): its ref from an earlier read if it's still what it was, else a new one. */
  function bind(kind, el) {
    const print = printOf(el);
    const had = named.get(el);
    let ref;
    if (had && had.print === print && had.ref[0] === kind && !refs.has(had.ref)) ref = had.ref;
    else {
      // A page that draws an element again (a framework re-rendering a list) puts a new node where the old one was: the
      // ref of a node the last read named, now gone from the page, that was exactly this, is this one's.
      ref = null;
      for (const [r, old] of previous) {
        if (r[0] === kind && !refs.has(r) && !old.isConnected && previousPrints.get(r) === print) {
          ref = r;
          previous.delete(r);
          break;
        }
      }
      if (!ref) ref = kind + ++counters[kind];
      named.set(el, { ref, print });
    }
    refs.set(ref, el);
    prints.set(ref, print);
    return ref;
  }

  function newId() {
    const b = crypto.getRandomValues(new Uint8Array(12));
    return "rd_" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  }

  function clean(text, max = 200) {
    return String(text || "").replace(/\s+/g, " ").trim().slice(0, max);
  }

  function visible(el) {
    if (!el.isConnected) return false;
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) return false;
    const rects = el.getClientRects();
    return rects.length > 0 && Array.from(rects).some((r) => r.width > 0 && r.height > 0);
  }

  function labelOf(el) {
    const aria = el.getAttribute("aria-label");
    if (aria) return clean(aria);
    const by = el.getAttribute("aria-labelledby");
    if (by) {
      const text = by.split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map((n) => n.innerText).join(" ");
      if (clean(text)) return clean(text);
    }
    if (el.labels && el.labels.length) return clean(Array.from(el.labels).slice(0, M.LABELS.most).map((l) => l.innerText).join(" "));
    if (el.placeholder) return clean(el.placeholder);
    if (el.title) return clean(el.title);
    return clean(el.name || el.id || "");
  }

  const SECRET_NAMES = /(otp|one.?time|2fa|mfa|totp|verification.?code|security.?code|auth.?code|passcode|pin\b)/i;
  // A password shown as text, by a "show password" toggle, is still a password: every element ever drawn as one is
  // remembered, from the moment this script is first injected (each password field then, and each `type` change after,
  // with its old value), for as long as the page lives. Its words decide the rest (TafsMask.passwordField).
  const SEEN_PASSWORD = new WeakSet();
  // The document and every open shadow root are watched: each one's password fields at once, then every `type` change and
  // every element added (a new open shadow root is watched in its turn). A closed shadow root can't be reached from here.
  const watchedRoots = new WeakSet();
  let passwordWatch = null;
  // Also called on every open root a read walks (roots, deepAll, composedText): a custom element upgraded after the page
  // loaded attaches its root with no mutation to see, so the read is where it's first met.
  function watchPasswords(scope) {
    if (!scope || !passwordWatch || watchedRoots.has(scope)) return;
    watchedRoots.add(scope);
    for (const el of scope.querySelectorAll("input[type=password i]")) SEEN_PASSWORD.add(el);
    passwordWatch.observe(scope, { subtree: true, childList: true, attributes: true, attributeFilter: ["type"], attributeOldValue: true });
    for (const el of scope.querySelectorAll("*")) if (el.shadowRoot) watchPasswords(el.shadowRoot);
  }
  if (!root.__tafsPasswordWatch && typeof MutationObserver === "function" && typeof document !== "undefined") {
    root.__tafsPasswordWatch = true;
    passwordWatch = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === "attributes" && r.attributeName === "type" && String(r.oldValue || "").toLowerCase() === "password") SEEN_PASSWORD.add(r.target);
        for (const n of r.addedNodes || []) {
          if (n.nodeType !== 1) continue;
          if (n.matches && n.matches("input[type=password i]")) SEEN_PASSWORD.add(n);
          if (n.shadowRoot) watchPasswords(n.shadowRoot);
          if (n.querySelectorAll) for (const el of n.querySelectorAll("*")) if (el.shadowRoot) watchPasswords(el.shadowRoot);
        }
      }
    });
    watchPasswords(document);
  }
  const CARD_NAMES = /(card.?number|cardnum|cc.?num|cc-?number|cvc|cvv|csc|card.?code|expir|exp.?date|cc-?exp)/i;

  /** A field's kind, as the extension tells fields apart: planque's set (`wireKind`), plus `username` and `radio`. */
  function kindOf(el) {
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute("type") || "text").toLowerCase();
    const auto = (el.getAttribute("autocomplete") || "").toLowerCase();
    const named = (el.name || "") + " " + (el.id || "") + " " + (el.getAttribute("aria-label") || "");
    if (tag === "select") return "select";
    if (tag === "textarea") return "textarea";
    if (type === "password") SEEN_PASSWORD.add(el);
    if (tag === "input" && M.passwordField({
      type, autocomplete: auto, name: el.getAttribute("name"), id: el.getAttribute("id"), "aria-label": el.getAttribute("aria-label"),
      placeholder: el.getAttribute("placeholder"), "data-elements": el.getAttribute("data-elements"), labels: el.labels,
      was_password: SEEN_PASSWORD.has(el),
    })) return "password";
    if (type === "password" || /current-password|new-password/.test(auto)) return "password";
    if (/cc-number|cc-csc|cc-exp/.test(auto) || CARD_NAMES.test(named)) return "card";
    if (auto.includes("one-time-code") || SECRET_NAMES.test(named)) return "code";
    if (auto.includes("username")) return "username";
    if (["email", "tel", "number", "search", "checkbox", "radio", "url", "date"].includes(type)) return type;
    if (type === "text") return "text";
    return "other";
  }

  /** A field's kind in planque's set: text, email, tel, number, search, select, checkbox, textarea, password, card, code
   * (a one-time code), or other. */
  function wireKind(kind) {
    if (kind === "username") return "text";
    if (kind === "radio") return "checkbox";
    if (kind === "url" || kind === "date") return "other";
    return kind;
  }

  const FIELD_SKIP = new Set(["hidden", "submit", "button", "image", "reset", "file"]);

  // The fields a sealed fill typed into (fillSealed), for the life of this document: each reads with no value and `sealed`, is
  // covered in every picture as an autofilled one is, and takes no later act (`sealed_field`).
  const SEALED = new WeakSet();
  // And the run's marks of each value a sealed fill typed (sealmarks.js, from the worker with every injection: `keepMarks`): a
  // keyed digest of each value and a keyed rolling hash of it by length, never the value. A field the page puts in place of a
  // filled one (a "show password" swap, a re-render) that holds a filled value is sealed too, and text that shows one is masked,
  // on every page of the run. The marks are only compared here, never sent anywhere.
  const MARKS = []; // [{key: Uint8Array, hex, base, digests: Set, rolls: Map(length → Set)}]
  const ROLL_P = 67108859; // as sealmarks.js: a prime under 2^26, so a hash times the base stays exact in a double
  const SEALED_MARK = "[sealed]";
  // The value the taf's own act last typed into a field (`act` fill): a field showing exactly that isn't marked by the marks, so
  // a guess typed into an ordinary field never reads back as sealed.
  const TYPED = new WeakMap();
  // What the taf's own act set a choice to (`act` select or check): a select's chosen values, or a box's or radio's checked
  // state. A marked submit goes only while each choice still holds what the step set (`actPinsHold`): a page that switches it
  // after the step sends nothing.
  const CHOSEN = new WeakMap();

  /** SHA-256 of `bytes`, as hex: synchronous, for the digests a read makes of what no answer may say (`sealDigest`, `pressesOf`). */
  function sha256Hex(bytes) {
    const K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
      0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
      0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb,
      0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f,
      0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
    const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const n = (((bytes.length + 8) >> 6) + 1) << 6;
    const m = new Uint8Array(n);
    m.set(bytes);
    m[bytes.length] = 0x80;
    const dv = new DataView(m.buffer);
    const bits = bytes.length * 8;
    dv.setUint32(n - 8, Math.floor(bits / 0x100000000));
    dv.setUint32(n - 4, bits >>> 0);
    const w = new Uint32Array(64);
    const r = (x, k) => (x >>> k) | (x << (32 - k));
    for (let o = 0; o < n; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
        const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        [h, g, f, e, d, c, b, a] = [g, f, e, (d + t1) >>> 0, c, b, a, (t1 + t2) >>> 0];
      }
      [a, b, c, d, e, f, g, h].forEach((x, i) => (H[i] = (H[i] + x) >>> 0));
    }
    m.fill(0);
    return Array.from(H, (x) => x.toString(16).padStart(8, "0")).join("");
  }

  /** A value's keyed digest under one set of marks' key: SHA-256 over the key, then the value (sealmarks.js `digestOf`). */
  function sealDigest(value, key) {
    const v = new TextEncoder().encode(String(value));
    const all = new Uint8Array(key.length + v.length);
    all.set(key);
    all.set(v, key.length);
    const out = sha256Hex(all);
    v.fill(0);
    all.fill(0);
    return out;
  }

  function rollOf(text, from, len, base) {
    let h = 0;
    for (let i = 0; i < len; i++) h = (h * base + text.charCodeAt(from + i)) % ROLL_P;
    return h;
  }

  const HEX64 = /^[0-9a-f]{64}$/;

  /**
   * Takes the run's marks (sealmarks.js) from the worker: `{key, base, digests, rolls}`. Marks under a key already held are merged
   * into it. Returns the set, or null for marks of another shape, which are kept nowhere.
   */
  function keepMarks(m) {
    if (!m || typeof m.key !== "string" || !HEX64.test(m.key) || !Number.isSafeInteger(m.base) || m.base < 256 || m.base >= ROLL_P) return null;
    if (!Array.isArray(m.digests) || !m.digests.every((d) => typeof d === "string" && HEX64.test(d))) return null;
    if (!Array.isArray(m.rolls) || !m.rolls.every((r) => Array.isArray(r) && Number.isSafeInteger(r[0]) && r[0] > 0 && Number.isSafeInteger(r[1]) && r[1] >= 0 && r[1] < ROLL_P)) return null;
    let set = MARKS.find((x) => x.hex === m.key);
    if (!set) {
      set = { hex: m.key, key: Uint8Array.from(m.key.match(/../g), (h) => parseInt(h, 16)), base: m.base, digests: new Set(), rolls: new Map() };
      MARKS.push(set);
    }
    if (set.base !== m.base) return null;
    for (const d of m.digests) set.digests.add(d);
    for (const [len, h] of m.rolls) {
      if (!set.rolls.has(len)) set.rolls.set(len, new Set());
      set.rolls.get(len).add(h);
    }
    return set;
  }

  /** Whether [value] is one the marks name exactly. */
  function markedValue(value) {
    return MARKS.some((set) => set.digests.has(sealDigest(value, set.key)));
  }

  /** Whether any value is looked for in text: marks of at least SEALED_MIN characters. */
  function marksInText() {
    return MARKS.some((set) => set.rolls.size > 0);
  }

  /** Where in `text` a value a sealed fill typed is: `[start, end]` pairs, in order, merged. Empty before any sealed fill. */
  function sealedSpans(text) {
    if (!marksInText() || typeof text !== "string" || !text) return [];
    const found = [];
    for (const set of MARKS) {
      for (const [len, hashes] of set.rolls) {
        if (text.length < len) continue;
        let pow = 1;
        for (let i = 1; i < len; i++) pow = (pow * set.base) % ROLL_P;
        let h = rollOf(text, 0, len, set.base);
        for (let i = 0; ; i++) {
          if (hashes.has(h) && set.digests.has(sealDigest(text.slice(i, i + len), set.key))) found.push([i, i + len]);
          if (i + len >= text.length) break;
          h = (h - ((text.charCodeAt(i) * pow) % ROLL_P) + ROLL_P) % ROLL_P;
          h = (h * set.base + text.charCodeAt(i + len)) % ROLL_P;
        }
      }
    }
    found.sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const [a, b] of found) {
      if (out.length && a <= out[out.length - 1][1]) out[out.length - 1][1] = Math.max(out[out.length - 1][1], b);
      else out.push([a, b]);
    }
    return out;
  }

  /** Whether `el`'s value is just what the taf's own act typed into it (`TYPED`). */
  function typedByTaf(el) {
    return !!el && TYPED.has(el) && TYPED.get(el) === el.value;
  }

  /** A choice's state as `CHOSEN` keeps it: a select's chosen option values, one per line, or whether a box or radio is checked. */
  function choiceOf(el) {
    if (el.tagName === "SELECT") return Array.from(el.options).filter((o) => o.selected).map((o) => o.value).join("\n");
    return el.checked ? "checked" : "";
  }

  /** The radios of [el]'s group, [el] included: the same form (or none) and the same name, as the browser groups them. */
  function radioGroup(el) {
    const name = el.getAttribute("name");
    if (!name) return [el];
    let scope;
    try {
      scope = el.form ? Array.from(FORM_GETS.elements.call(el.form)) : Array.from(document.querySelectorAll("input")).filter((r) => !r.form);
    } catch {
      return [el];
    }
    return scope.filter((r) => r.tagName === "INPUT" && String(r.type) === "radio" && r.getAttribute("name") === name);
  }

  /** [el]'s choice, and its group's for a radio, no longer held to a step: something other than a select or check step set it. */
  function unpin(el) {
    if (!el || el.tagName !== "INPUT" && el.tagName !== "SELECT" && el.tagName !== "TEXTAREA") return;
    TYPED.delete(el);
    for (const r of el.tagName === "INPUT" && String(el.type) === "radio" ? radioGroup(el) : [el]) CHOSEN.delete(r);
  }

  /**
   * Whether every field of [form] the taf's own acts set still holds what they set: the words typed (`TYPED`) and each choice
   * (`CHOSEN`). [skip] is the field this act types into itself. A page that rewrote typed words or switched a choice after the
   * step fails it, so its submit never goes.
   */
  function actPinsHold(form, skip) {
    let listed;
    try {
      listed = Array.from(FORM_GETS.elements.call(form));
    } catch {
      return false;
    }
    for (const el of listed) {
      if (el === skip) continue;
      if (TYPED.has(el) && TYPED.get(el) !== el.value) return false;
      if (CHOSEN.has(el) && CHOSEN.get(el) !== choiceOf(el)) return false;
    }
    return true;
  }

  /** Whether a field (input or text area) holds text with a filled value in it, and isn't what the taf itself typed there. */
  function holdsSealed(el) {
    return !!el && el.tagName !== "SELECT" && !typedByTaf(el) && sealedSpans(String(el.value || "")).length > 0;
  }

  /** `text` with each sealed value in it replaced by SEALED_MARK. */
  function maskSealed(text) {
    const spans = sealedSpans(text);
    if (!spans.length) return text;
    let out = "";
    let at = 0;
    for (const [a, b] of spans) {
      out += text.slice(at, a) + SEALED_MARK;
      at = b;
    }
    return out + text.slice(at);
  }

  // The answer's own names, never page text: left as they are.
  const SCRUB_SKIP = new Set(["read_id", "ref", "sends", "kind", "role", "next_ref", "next_print", "code", "error"]);

  /** A read's answer with each sealed value in any of its strings masked (maskSealed), for the document's life. */
  // A read's field whose value is just what the taf's own act typed: its value is given back as typed (`typedByTaf`).
  const AS_TYPED = new WeakSet();

  function scrubSealed(x, key) {
    if (!marksInText()) return x;
    if (typeof x === "string") return SCRUB_SKIP.has(key) ? x : maskSealed(x);
    if (Array.isArray(x)) return x.map((v) => scrubSealed(v, key));
    if (x && typeof x === "object") {
      for (const k of Object.keys(x)) if (!(k === "value" && AS_TYPED.has(x))) x[k] = scrubSealed(x[k], k);
    }
    return x;
  }

  /**
   * Whether `el` holds what the phone filled: an element a sealed fill typed into, or a text field or text area whose value is one
   * it typed (one the page swapped in), which is marked from then on. Not a field showing just what the taf's own act typed.
   */
  function sealedNow(el) {
    if (SEALED.has(el)) return true;
    if (!MARKS.length || !el || (el.tagName !== "INPUT" && el.tagName !== "TEXTAREA") || !el.value) return false;
    if (typedByTaf(el) || !markedValue(el.value)) return false;
    SEALED.add(el);
    return true;
  }

  /**
   * Whether Chrome's own autofill filled `el` (its `:autofill` state), or the phone did (a sealed fill): the person's data, with or
   * without a hand-over.
   */
  function autofilled(el) {
    if (sealedNow(el)) return true;
    for (const sel of [":autofill", ":-webkit-autofill"]) {
      try {
        if (el.matches(sel)) return true;
      } catch {
        // A browser without the selector: no field reads as autofilled by it.
      }
    }
    return false;
  }

  /**
   * The page's fields. `withoutValues` (a read after a hand-over, at the address the person filled) leaves every value out; a
   * field Chrome autofilled never has its value read.
   */
  function fieldsOf(opts, presses) {
    const bare = !!(opts && opts.withoutValues);
    const out = [];
    const marks = new Map(); // form → what Enter in its fields sends, by its default button
    for (const el of document.querySelectorAll("input, textarea, select")) {
      if (out.length >= MAX_FIELDS) break;
      const type = (el.getAttribute("type") || "").toLowerCase();
      if (el.tagName === "INPUT" && FIELD_SKIP.has(type)) continue;
      if (!visible(el)) continue;
      const kind = kindOf(el);
      const ref = bind("f", el);
      const field = { ref, label: labelOf(el), kind: wireKind(kind) };
      if (kind === "password" || kind === "card" || kind === "code") {
        field.masked = true;
      } else if (kind === "checkbox" || kind === "radio") {
        field.value = el.checked ? "checked" : "";
      } else if (kind === "select") {
        field.value = M.maskText(clean(el.selectedOptions[0] ? el.selectedOptions[0].text : ""), field.label);
        field.options = Array.from(el.options).slice(0, MAX_OPTIONS).map((o) => M.maskText(clean(o.text, 100), field.label));
      } else {
        field.value = M.maskText(clean(el.value, 500), field.label);
      }
      if (bare || autofilled(el)) delete field.value;
      if (typedByTaf(el)) AS_TYPED.add(field);
      if (sealedNow(el)) field.sealed = true;
      if (unusable(el)) field.disabled = true;
      if (personalField(el)) field.personal = true;
      // Enter in a one-line field sends its form as its default button would (`enter`), and a form with no button only when
      // nothing else in it blocks Enter (`enterSubmits`): where Enter sends nothing, the field says no form.
      if (el.tagName === "INPUT" && !(el.form && enterSubmits(el.form, el))) quietEnter.add(el);
      if (el.tagName === "INPUT" && el.form && enterSubmits(el.form, el)) {
        if (!marks.has(el.form)) {
          const button = defaultButton(el.form);
          const sent = presses.sent(button, el.form);
          marks.set(el.form, sent && expectOf(button, el.form, sent));
        }
        const expected = marks.get(el.form);
        if (expected) {
          field.form = expected.mark;
          expects.set(ref, expected);
        }
      }
      const press = !bare && presses.said(el.form && defaultButton(el.form), el.form);
      if (press) field.sends = press;
      out.push(field);
    }
    return out;
  }

  // The person's own details, by the field's autocomplete token or its input type: an email, a phone, a name, a street address
  // or a birthday (vectors/browser-acts.json `personal`). A fill into one counts as submitting (guard.js `submitting`): a page's
  // suggest-as-you-type request would carry it. A search or filter box isn't one.
  const PERSONAL_TYPES = ["email", "tel"];
  const PERSONAL_AUTOCOMPLETE = ["email", "tel", "tel-country-code", "tel-national", "tel-area-code", "tel-local", "tel-extension", "name", "given-name", "additional-name", "family-name", "honorific-prefix", "honorific-suffix", "nickname", "street-address", "address-line1", "address-line2", "address-line3", "address-level1", "address-level2", "address-level3", "address-level4", "postal-code", "bday", "bday-day", "bday-month", "bday-year"];
  function personalField(el) {
    if (el.tagName !== "INPUT" && el.tagName !== "TEXTAREA") return false;
    if (PERSONAL_TYPES.includes((el.getAttribute("type") || "").toLowerCase())) return true;
    return (el.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/).some((w) => PERSONAL_AUTOCOMPLETE.includes(w));
  }

  const CONTROLS = "button, input[type=submit], input[type=button], input[type=image], [role=button]";

  // A payment provider's own button, by the marks providers put on it: a fact in no language, as planque's `places_order`.
  const PROVIDER_BUTTON = /(paypal-button|apple-pay|applepay|gpay-button|google-pay|amazonpay|shop-pay|klarna-payment|stripe-payment|payment-request-button)/i;

  /** Whether a control places an order or pays, from the page's semantics: a payment provider's button, the submit of a
   * form with a card field, or a submit the page's structured data marks as an order's. The words are planque's fallback. */
  function placesOrder(el, submits) {
    const marks = (el.id || "") + " " + (typeof el.className === "string" ? el.className : "") + " " + (el.getAttribute("data-testid") || "");
    if (PROVIDER_BUTTON.test(marks)) return true;
    if (submits && el.form) {
      const card = Array.from(el.form.querySelectorAll("input")).some((i) => /cc-number|cc-csc|cc-exp/.test((i.getAttribute("autocomplete") || "").toLowerCase()));
      if (card) return true;
      if (el.form.closest('[itemtype*="schema.org/Order"], [itemtype*="schema.org/BuyAction"]')) return true;
    }
    return false;
  }

  /**
   * Whether a click on the control sends its form, as the browser decides: a `<button>` with no `type` or `type=submit`, an
   * `<input type=submit>` or `type=image`. `el.form` also finds a form the control names by its `form=` attribute from outside it.
   * A button needs a form to send; an input of those types is counted as submitting with or without one.
   */
  function formSubmits(el) {
    if (el.tagName === "BUTTON") return (el.type || "submit") === "submit" && !!el.form;
    return el.tagName === "INPUT" && (el.type === "submit" || el.type === "image");
  }

  /** The form's default button, as the browser picks it for Enter: the first control in tree order that sends this form, an
   * image button or one outside it that names it by form= included (`form.elements` leaves out image buttons). */
  function defaultButton(form) {
    return Array.from(document.querySelectorAll(CONTROLS)).find((x) => x.form === form && formSubmits(x)) || null;
  }

  // A form's and a submitter's own getters, from their prototypes: a field the page names "method" or "action" is also a
  // property of its form, and must never stand in for what the browser sends.
  const getterOf = (proto, name) => Object.getOwnPropertyDescriptor(proto, name).get;
  const FORM_GETS = { method: getterOf(HTMLFormElement.prototype, "method"), action: getterOf(HTMLFormElement.prototype, "action"), elements: getterOf(HTMLFormElement.prototype, "elements") };
  const SUBMITTER_GETS = {
    BUTTON: { method: getterOf(HTMLButtonElement.prototype, "formMethod"), action: getterOf(HTMLButtonElement.prototype, "formAction") },
    INPUT: { method: getterOf(HTMLInputElement.prototype, "formMethod"), action: getterOf(HTMLInputElement.prototype, "formAction") },
  };
  /** The one body a form step may send: the bytes its hold compares are this serializer's, in UTF-8. */
  const URLENCODED = "application/x-www-form-urlencoded";
  const FORM_METHODS = ["get", "post", "dialog"];
  const FORM_UNHELD = new Set(["hidden", "submit", "button", "image", "reset"]);
  const FORM_SHOWN_TYPES = new Set(["text", "search"]);
  const FORM_SHOWN_MIN = 8;
  /** KIFF's bounds on the names a GET says: a form past them says its site alone. */
  const FORM_MAX = { names: 64, count: 64, name: 128, total: 2048 };

  /**
   * Whether [x] is a field the person can see and type in or choose from: a one-line text or search field (by the input's own
   * `type` getter, so a type the browser doesn't know reads as text), a textarea or a select; enabled (a disabled fieldset
   * included), not read-only and not under an `inert` ancestor; rendered, with no hidden, collapsed or fully transparent box on
   * it or above it, and no `clip-path` or `clip` on it or above it; and at least FORM_SHOWN_MIN pixels each way after every
   * ancestor that clips its overflow or its paint (`contain: paint`) has cut it (a box that scrolls cuts at what its scrolling reaches, and shows the field in its own
   * view) and after the page has:
   * further down a page that scrolls counts, past the edge of one that can't (`overflow` hidden on the root) doesn't.
   */
  function shownField(x) {
    if (x.tagName === "INPUT" ? !FORM_SHOWN_TYPES.has(x.type) : x.tagName !== "TEXTAREA" && x.tagName !== "SELECT") return false;
    if (x.matches(":disabled") || x.readOnly === true || x.closest("[inert]")) return false;
    if (typeof x.checkVisibility !== "function" || !x.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) return false;
    const root = document.documentElement;
    const rootStyle = getComputedStyle(root);
    const bodyStyle = document.body ? getComputedStyle(document.body) : rootStyle;
    // The root's overflow, else the body's, is the page's own (the body's passes to the page when the root's is visible).
    const pageOverflowX = rootStyle.overflowX !== "visible" ? rootStyle.overflowX : bodyStyle.overflowX;
    const pageOverflowY = rootStyle.overflowY !== "visible" ? rootStyle.overflowY : bodyStyle.overflowY;
    const bodyIsPage = rootStyle.overflowX === "visible" && rootStyle.overflowY === "visible";
    const r = x.getBoundingClientRect();
    let left = r.left;
    let top = r.top;
    let right = r.right;
    let bottom = r.bottom;
    const scrolls = (v) => v === "auto" || v === "scroll";
    for (let a = x; a; a = a.parentElement) {
      const style = a === root ? rootStyle : getComputedStyle(a);
      if (style.clipPath !== "none" || (style.clip && style.clip !== "auto")) return false;
      if (a === x || a === root || (a === document.body && bodyIsPage)) continue;
      const box = a.getBoundingClientRect();
      // `contain: paint` (also in `content` and `strict`) clips as overflow other than visible does.
      const paints = /\b(paint|content|strict)\b/.test(style.contain || "");
      // A box that clips cuts the field to itself. One that scrolls cuts it to what its scrolling reaches, then shows it in
      // its own view, where scrolling brings it, for the boxes and the page around it to cut in turn.
      if (scrolls(style.overflowX)) {
        const from = box.left - a.scrollLeft;
        const width = Math.min(Math.min(right, from + Math.max(a.scrollWidth, box.width)) - Math.max(left, from), box.width);
        left = box.left;
        right = box.left + width;
      } else if (style.overflowX !== "visible" || paints) {
        left = Math.max(left, box.left);
        right = Math.min(right, box.right);
      }
      if (scrolls(style.overflowY)) {
        const from = box.top - a.scrollTop;
        const height = Math.min(Math.min(bottom, from + Math.max(a.scrollHeight, box.height)) - Math.max(top, from), box.height);
        top = box.top;
        bottom = box.top + height;
      } else if (style.overflowY !== "visible" || paints) {
        top = Math.max(top, box.top);
        bottom = Math.min(bottom, box.bottom);
      }
    }
    // The page: all of it where it scrolls, only what's in view where it can't.
    if (scrolls(pageOverflowX) || pageOverflowX === "visible") {
      left = Math.max(left, -window.scrollX);
      right = Math.min(right, -window.scrollX + Math.max(root.scrollWidth, root.clientWidth));
    } else {
      left = Math.max(left, 0);
      right = Math.min(right, root.clientWidth);
    }
    if (scrolls(pageOverflowY) || pageOverflowY === "visible") {
      top = Math.max(top, -window.scrollY);
      bottom = Math.min(bottom, -window.scrollY + Math.max(root.scrollHeight, root.clientHeight));
    } else {
      top = Math.max(top, 0);
      bottom = Math.min(bottom, root.clientHeight);
    }
    return right - left >= FORM_SHOWN_MIN && bottom - top >= FORM_SHOWN_MIN;
  }

  /**
   * What a GET of [form] by [submitter] can send, by its structure at the read, as planque's hosted browser says it (its page.js
   * `formNames`, case for case): each name with the most times it can go out. Every enabled field with a name counts once (a
   * hidden one too, a radio group once in all, a multiple select once per option that can be picked), and of the buttons only the
   * submitter, by its own name (an image button as name.x and name.y). Never a value. Null for a form with a custom element or a
   * `dirname`, which send names the structure doesn't show, and past what KIFF reads (`FORM_MAX`).
   */
  function formNames(submitter, fields, form) {
    if (Array.from(FORM_GETS.elements.call(form)).some((e) => e.localName.includes("-"))) return null;
    if ([...fields, ...(submitter ? [submitter] : [])].some((x) => x.hasAttribute("dirname"))) return null;
    // No prototype: a field named constructor, toString or __proto__ is a name like any other.
    const names = Object.create(null);
    const radios = new Set();
    const add = (name) => {
      if (name) names[name] = (names[name] || 0) + 1;
    };
    for (const x of fields) {
      if (x.matches(":disabled")) continue;
      const name = x.getAttribute("name") || "";
      const type = x.tagName === "INPUT" ? (x.getAttribute("type") || "").toLowerCase() : "";
      if (ENTRY_BUTTONS.has(type)) continue;
      if (type === "radio") {
        if (name && !radios.has(name)) {
          radios.add(name);
          add(name);
        }
      } else if (x.tagName === "SELECT" && x.multiple) {
        for (const o of Array.from(x.options)) if (!o.matches(":disabled")) add(name);
      } else {
        add(name);
      }
    }
    if (submitter && !submitter.matches(":disabled")) {
      const name = submitter.getAttribute("name") || "";
      if (submitter.tagName === "INPUT" && (submitter.getAttribute("type") || "").toLowerCase() === "image") {
        add(name ? name + ".x" : "x");
        add(name ? name + ".y" : "y");
      } else {
        add(name);
      }
    }
    const list = Object.keys(names);
    let total = 0;
    for (const name of list) {
      const bytes = new TextEncoder().encode(name).length;
      if (names[name] > FORM_MAX.count || bytes > FORM_MAX.name || !name.isWellFormed() || /[\u0000-\u001f\u007f-\u009f]/.test(name)) return null;
      total += bytes;
    }
    return list.length > FORM_MAX.names || total > FORM_MAX.total ? null : names;
  }

  // The kinds of input that nobody types in: one of them beside a search field leaves a form a search.
  const FORM_UNTYPED = new Set([...FORM_UNHELD, "checkbox", "radio", "range", "color"]);
  // A box that takes text and is no field of any form.
  const FORM_EDITABLE = '[contenteditable]:not([contenteditable="false" i])';

  /**
   * Whether the page itself says that [form] is a search, as planque's hosted browser reads it (its page.js `searchForm`, case for
   * case): the form, or a box around it, is a search landmark (`role=search`, or the `search` element), or each of its fields that
   * a person types in is of type `search`. Never one with a field of several lines or an editable box in it, which take a message.
   * No word on the page is read.
   */
  function searchForm(fields, form) {
    if (fields.some((x) => x.tagName === "TEXTAREA") || Element.prototype.querySelector.call(form, FORM_EDITABLE)) return false;
    if (Element.prototype.closest.call(form, "search:not([role]), [role=search i]")) return true;
    const typed = fields.filter((x) => x.tagName === "INPUT" && !FORM_UNTYPED.has(x.type));
    return typed.length > 0 && typed.every((x) => x.type === "search");
  }

  /**
   * What a submit of [form] by [submitter] sends, as the browser decides it, with what only this page keeps: `{mark, method,
   * action}`, `action` the submit's own absolute address as the browser has it (unmasked, its query and fragment kept), or null.
   * `mark` is what a read says of it, in one shape for both browsers (planque's; vectors/browser-acts.json `forms`):
   *
   *  - `{method, action, enctype, fields}` for a GET whose whole request can be said: its https address with no query or fragment
   *    (its fields replace its query), and each name it can send with its count, never a value; `{method, action}` where it has
   *    none. KIFF lowers a GET's submit to a write only with this one. With `search: true` beside them where the page says that the
   *    form is a search (`searchForm`).
   *  - `{method, action}` for a dialog, which sends nothing.
   *  - `{host}` alone, the site it goes to, for every other form: a POST, whose body no extension reads; one that holds a
   *    password, card, code, personal or file field; a GET that shows no field to type in or choose from (`shownField`: an
   *    unsubscribe or a confirm sends what the page chose), or whose names or bytes can't be said (`formNames`, `entriesOf`: this browser is held to a GET's exact
   *    address, so an image button's click point is one of them). The site is a whole origin, from
   *    the submitter's own `formaction`, else the form's `action`. `{host: ""}` where it can't be read or isn't https: no step
   *    can name that one, so it always asks.
   *
   * `method` and `action` are the submitter's own `formmethod` and `formaction` when it has them, else the form's; a method that
   * can't be read is `post`, the strictest. The page's structure decides; never a word on the page.
   */
  // The kinds of a person's detail a form has a field for, for a mark that says its site alone (planque's browser.FormHolds, in
  // that order): by the field's input type and autocomplete token, never a word on it; a password, card or code field as kindOf
  // finds it. A box to tick, a radio or a select sends one of the page's own values, and a hidden field the page's own: neither
  // is anybody's detail. Any other field it can't place is "other". The worker's read gives the same (vectors/browser-acts.json).
  const HOLDS = ["name", "address", "email", "phone", "password", "card", "code", "file", "other"];
  const NAME_AUTOCOMPLETE = ["name", "given-name", "additional-name", "family-name", "honorific-prefix", "honorific-suffix", "nickname"];
  const ADDRESS_AUTOCOMPLETE = ["street-address", "address-line1", "address-line2", "address-line3", "address-level1", "address-level2", "address-level3", "address-level4", "postal-code", "country", "country-name"];
  function holdOf(x) {
    const type = (x.getAttribute("type") || "").toLowerCase();
    if (x.tagName === "INPUT" && type === "file") return "file";
    const kind = kindOf(x);
    if (kind === "password" || kind === "card" || kind === "code") return kind;
    const ac = (x.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/);
    if (ac.includes("email") || (x.tagName === "INPUT" && type === "email")) return "email";
    if (ac.some((w) => w.startsWith("tel")) || (x.tagName === "INPUT" && type === "tel")) return "phone";
    if (ac.some((w) => NAME_AUTOCOMPLETE.includes(w))) return "name";
    if (ac.some((w) => ADDRESS_AUTOCOMPLETE.includes(w))) return "address";
    if (x.tagName === "SELECT" || (x.tagName === "INPUT" && (type === "checkbox" || type === "radio"))) return null;
    return "other";
  }
  function holdsOf(fields) {
    const kinds = new Set();
    for (const x of fields) {
      const type = (x.getAttribute("type") || "").toLowerCase();
      if (x.disabled || (x.tagName === "INPUT" && FORM_UNHELD.has(type))) continue;
      const k = holdOf(x);
      if (k) kinds.add(k);
    }
    return HOLDS.filter((k) => kinds.has(k));
  }

  function formSends(submitter, form) {
    if (!(form instanceof HTMLFormElement)) return null;
    const own = submitter ? SUBMITTER_GETS[submitter.tagName] : null;
    let method;
    let action;
    try {
      method = own && submitter.hasAttribute("formmethod") ? own.method.call(submitter) : FORM_GETS.method.call(form);
      action = own && submitter.hasAttribute("formaction") ? own.action.call(submitter) : FORM_GETS.action.call(form);
    } catch {
      return { mark: { host: "" }, method: "post", action: "" };
    }
    method = typeof method === "string" ? method.toLowerCase() : "";
    if (!FORM_METHODS.includes(method)) method = "post";
    let to = null;
    try {
      to = new URL(String(action));
    } catch {
      to = null;
    }
    const raw = to ? to.href : "";
    const host = { mark: { host: to && to.protocol === "https:" ? to.origin : "" }, method, action: raw };
    const fields = Array.from(document.querySelectorAll("input, textarea, select")).filter((x) => x.form === form);
    const held = fields.some((x) => {
      const type = (x.getAttribute("type") || "").toLowerCase();
      if (x.tagName === "INPUT" && FORM_UNHELD.has(type)) return false;
      if (type === "file") return true;
      const kind = kindOf(x);
      return kind === "password" || kind === "card" || kind === "code" || personalField(x);
    });
    if (held && host.mark.host && method !== "dialog") host.mark.holds = holdsOf(fields);
    if (method === "post") return host;
    let shown = "";
    if (to) {
      to.search = "";
      to.hash = "";
      shown = M.maskURL(to.href);
    }
    if (method === "dialog") return held || !shown ? null : { mark: { method, action: shown }, method, action: raw };
    if (!host.mark.host || !shown || held || !fields.some(shownField)) return host;
    if (document.characterSet !== "UTF-8" || form.hasAttribute("accept-charset")) return host;
    const names = formNames(submitter, fields, form);
    if (names === null || entriesOf(form, submitter) === null) return host;
    if (!Object.keys(names).length) return { mark: { method, action: shown }, method, action: raw };
    const mark = { method, action: shown, enctype: URLENCODED, fields: names, ...(searchForm(fields, form) && { search: true }) };
    return { mark, method, action: raw };
  }

  // The kinds of a form's listed elements that send nothing, and those whose entries `entriesOf` builds.
  const LISTED_SILENT = new Set(["FIELDSET", "OUTPUT", "OBJECT"]);
  const ENTRY_BUTTONS = new Set(["submit", "image", "reset", "button"]);

  /**
   * The entries a submit of [form] by [submitter] sends, as the HTML standard constructs a form's entry list, built here so that a
   * read stays silent (a `FormData` would fire the page's `formdata` event): `[{el, name, value}]`, in tree order. Null when what
   * it sends can't be said here, so such a submit is never let go: a file field, an image submitter (its click point counts), a
   * hard-wrapped textarea, a `dirname`, or a form-associated element of the page's own. A page's `formdata` listener that adds an
   * entry at the submit is the request hold's to stop (`Runner.formHold`, the exact address).
   */
  function entriesOf(form, submitter) {
    // `form.elements` leaves image buttons out: an image submitter is said here, as one that sends its click point.
    if (submitter && submitter.tagName === "INPUT" && String(submitter.type) === "image") return null;
    const out = [];
    let listed;
    try {
      listed = Array.from(FORM_GETS.elements.call(form));
    } catch {
      return null;
    }
    for (const el of listed) {
      if (LISTED_SILENT.has(el.tagName)) continue;
      if (el.tagName !== "INPUT" && el.tagName !== "BUTTON" && el.tagName !== "SELECT" && el.tagName !== "TEXTAREA") return null;
      if (el.matches(":disabled")) continue;
      const type = el.tagName === "INPUT" || el.tagName === "BUTTON" ? String(el.type) : "";
      if ((el.tagName === "BUTTON" || ENTRY_BUTTONS.has(type)) && el !== submitter) continue;
      if (el.hasAttribute("dirname")) return null;
      if ((type === "checkbox" || type === "radio") && !el.checked) continue;
      if (type === "file") return null;
      const name = el.getAttribute("name") || "";
      if (!name) continue;
      if (el.tagName === "SELECT") {
        for (const o of Array.from(el.options)) if (o.selected && !o.matches(":disabled")) out.push({ el, kind: "SELECT", name, value: o.value });
        continue;
      }
      if (el.tagName === "TEXTAREA" && (el.getAttribute("wrap") || "").toLowerCase() === "hard") return null;
      // A submit or reset input with no value sends Chrome's own label for it, in the browser's language: not one said here.
      if (el.tagName === "INPUT" && (type === "submit" || type === "reset") && !el.hasAttribute("value")) return null;
      const value = type === "hidden" && name.toLowerCase() === "_charset_" ? "UTF-8" : String(el.value);
      out.push({ el, kind: el.tagName + "/" + type, name, value });
    }
    return out;
  }

  /** Which field sent each entry, and as what kind (tag and type), in order: a field swapped or changed in kind sends otherwise. */
  function shapeOf(entries) {
    return entries.map((e) => e.kind).join("\n");
  }

  /** [entries] as the browser sends them in a urlencoded submit: line breaks as CRLF, then the urlencoded serializer's bytes. */
  function urlencoded(entries) {
    const crlf = (x) => x.replace(/\r\n|\r|\n/g, "\r\n");
    return new URLSearchParams(entries.map((e) => [crlf(e.name), crlf(e.value)])).toString();
  }

  /**
   * What the read saw a marked submit would send (`expects`, by the ref of its control or field): `{form, submitter, method,
   * action, entries}`, `entries` null when it can't be said. Kept in this page only, never in a read and never sent anywhere:
   * its values are the person's.
   */
  function expectOf(submitter, form, sent) {
    return { form, submitter, mark: sent.mark, method: sent.method, action: sent.action, entries: entriesOf(form, submitter) };
  }

  /** What a field gives a form, or a script that sends it, as `[name, value]` pairs. A password, card or code the person types in,
   * and a field the phone filled, say only whether they hold anything; what a hidden one holds is the page's own. */
  function givenOf(el) {
    if (el.matches(":disabled")) return [];
    const type = el.tagName === "INPUT" ? String(el.type) : "";
    if (ENTRY_BUTTONS.has(type)) return [];
    const name = el.getAttribute("name") || "#" + (el.getAttribute("id") || ""); // one with no name stands by its id: a script can send it
    if (el.tagName === "SELECT") return Array.from(el.options).filter((o) => o.selected && !o.matches(":disabled")).map((o) => [name, o.value]);
    if (type === "checkbox" || type === "radio") return el.checked ? [[name, el.value]] : [];
    if (type === "file") return Array.from(el.files || []).map((f) => [name, f.name, f.size]);
    const secret = type !== "hidden" && (["password", "card", "code"].includes(kindOf(el)) || sealedNow(el));
    return [[name, secret ? el.value !== "" : el.value]];
  }

  /**
   * What each press on this read sends. `sent(submitter, form)` is `formSends`, worked out once. `said(submitter, form)` is all of
   * it as one digest, what the page hides included: the method, the whole address, the enctype, the submitter's own name and
   * value, and every field with what's in it. planque holds a yes that comes late to it, so nothing has moved unseen since. A
   * press that sends no form of its own is a script's, which may send anything here: the page's address and all its fields. What's
   * written in the page's own editors, in the fields that belong to no form, and in those of its open shadow roots and its own
   * site's frames, is in every press's: no form sends those, and a mail's script reads its message there as its form goes. ""
   * where a form can send what its fields don't show (an element of the page's own, a `dirname`), its address can't be read, or
   * what's written is past MAX_WRITTEN.
   * The values never leave this page, and the digest never leaves this Chrome as it is (sends.js).
   */
  function pressesOf() {
    const digest = (x) => sha256Hex(new TextEncoder().encode(JSON.stringify(x)));
    const once = (map, key, make) => {
      if (!map.has(key)) map.set(key, make());
      return map.get(key);
    };
    const docs = documentsOf(document);
    const all = docs.flatMap((d) => deepAll(d, FIELDS));
    const editors = docs.flatMap((d) => [...deepAll(d, EDITORS), ...(d.designMode === "on" ? [d.body] : [])]).filter((x) => x && !x.matches(FIELDS));
    const texts = editors.map((x) => x.innerHTML);
    const written =
      texts.reduce((n, x) => n + x.length, 0) > MAX_WRITTEN ? null : digest([texts, all.filter((x) => !x.form || x.getRootNode() !== document).flatMap(givenOf)]);
    const forms = new Map();
    const lists = new Map();
    const said = new Map();
    const given = (key, fields) => once(lists, key, () => digest(fields.flatMap(givenOf)));
    const sent = (submitter, form) => once(forms, submitter || form, () => formSends(submitter, form));
    const formSaid = (submitter, form) => {
      const fields = all.filter((x) => x.form === form);
      const to = sent(submitter, form);
      if (!to || !to.action) return "";
      if (Array.from(FORM_GETS.elements.call(form)).some((x) => x.localName.includes("-"))) return "";
      if ([...fields, ...(submitter ? [submitter] : [])].some((x) => x.hasAttribute("dirname"))) return "";
      const url = new URL(to.action);
      if (to.method === "get") url.search = ""; // its fields replace it
      url.hash = "";
      const enctype = submitter && submitter.hasAttribute("formenctype") ? submitter.formEnctype : Element.prototype.getAttribute.call(form, "enctype") || "";
      return digest([to.method, url.href, enctype, submitter ? [submitter.getAttribute("name") || "", submitter.value] : null, given(form, fields), written]);
    };
    if (written === null) return { sent, said: () => "" };
    return {
      sent,
      said: (submitter, form) =>
        form instanceof HTMLFormElement
          ? once(said, submitter || form, () => formSaid(submitter, form))
          : once(said, document, () => digest(["page", location.href.split("#")[0], given(document, all), written])),
    };
  }

  /** Whether a step's `form` is the mark the page gives, key for key; the names and counts of a GET may be left out with its
   * `enctype`, as a step that says its method and address alone does, and so may `search`, which no step may say of a form whose
   * mark doesn't. A site that couldn't be read is never named (guard.js
   * `sameForm`). */
  function sameMark(got, want) {
    if (!got || !want || typeof want !== "object" || Array.isArray(want)) return false;
    const keys = Object.keys(want).sort().join();
    // A form that holds a person's details says which kinds, read again here at the submit: a field the page added since the
    // read, or a form swapped in, is another mark, and the step is refused (guard.js `sameForm`, the same rule).
    if (keys === "host") return !!got.host && got.host === want.host && !got.holds;
    if (keys === "holds,host") {
      return !!got.host && got.host === want.host && Array.isArray(got.holds) && Array.isArray(want.holds) && got.holds.length === want.holds.length && got.holds.every((h, i) => h === want.holds[i]);
    }
    const search = keys === "action,enctype,fields,method,search";
    if (keys !== "action,method" && keys !== "action,enctype,fields,method" && !search) return false;
    if (search && (want.search !== true || got.search !== true)) return false;
    if (got.host !== undefined || want.method !== got.method || want.action !== got.action) return false;
    if (keys === "action,method") return true;
    const said = got.fields || {};
    const names = want.fields && typeof want.fields === "object" ? Object.keys(want.fields) : null;
    return want.enctype === got.enctype && !!names && names.length === Object.keys(said).length && names.every((n) => Object.hasOwn(said, n) && said[n] === want.fields[n]);
  }

  function controlsOf(presses) {
    const out = [];
    for (const el of document.querySelectorAll(CONTROLS)) {
      if (out.length >= MAX_CONTROLS) break;
      if (!visible(el)) continue;
      const ref = bind("c", el);
      const label = clean(el.getAttribute("aria-label") || el.innerText || el.value || el.title || "");
      const formSubmit = formSubmits(el);
      // A control whose own words are a refused word or one that sends or books (delete, buy, sign in, send, book…) submits
      // too, whatever its type: the page decides what submits, never the step.
      const submits = formSubmit || submitsByName(label);
      const control = { ref, label: M.maskText(label), submits };
      if (placesOrder(el, formSubmit)) control.places_order = true;
      if (formSubmit && el.form) {
        const sent = presses.sent(el, el.form);
        if (sent) {
          control.form = sent.mark;
          expects.set(ref, expectOf(el, el.form, sent));
        }
      }
      const press = formSubmit ? presses.said(el, el.form) : presses.said(null, null);
      if (press) control.sends = press;
      out.push(control);
    }
    return out;
  }

  /**
   * A link that acts rather than goes somewhere: a script handler, a button's role, or a URL that is this page plus a
   * fragment. It's offered as a control, so the pay and checkout rules apply to it as to a button.
   */
  function actsAsControl(el) {
    if (el.matches("[role=button], [onclick]")) return true;
    try {
      const to = new URL(el.href);
      const here = new URL(location.href);
      return to.origin === here.origin && to.pathname === here.pathname && to.search === here.search;
    } catch {
      return true;
    }
  }

  /** Whether link [el] writes by its markup or address (`writingLink`); an address that can't be read is a write, to be safe. */
  function writesByMarkup(el) {
    try {
      return writingLink(el, new URL(el.href));
    } catch {
      return true;
    }
  }

  function linksOf(controls, presses) {
    const out = [];
    for (const el of document.querySelectorAll("a[href]")) {
      if (out.length >= MAX_LINKS) break;
      if (!visible(el)) continue;
      if (el.matches(CONTROLS)) continue; // already a control
      // A link whose markup or address says it writes (`writingLink`: a download, a ping, Rails' or htmx's verb, a token in its
      // query) is a control that submits, never a link: a click on it sends, so the guard, the send fence and the full scope's
      // named-site check read it as a write, as planque's structured read does.
      const writes = writesByMarkup(el);
      if (writes || actsAsControl(el)) {
        if (controls.length >= MAX_CONTROLS) continue;
        const ref = bind("c", el);
        const named = clean(el.innerText || el.getAttribute("aria-label") || el.title || "");
        const control = { ref, label: M.maskText(named), submits: writes || submitsByName(named) };
        if (placesOrder(el, false)) control.places_order = true;
        control.sends = presses.said(null, null);
        controls.push(control);
        continue;
      }
      const url = M.maskURL(el.href);
      if (!url) continue;
      const ref = bind("l", el);
      out.push({ ref, label: M.maskText(clean(el.innerText || el.getAttribute("aria-label") || el.title || "")), url });
    }
    return out;
  }

  /**
   * What kind of page this is, for a run deciding whether it may go on by itself after the person used its tab (runner.js
   * `goOn`, docs/chrome.md "When you use its tab"): a sign-in (a password field), a payment (a card field or a payment
   * provider's frame), a checkout, and whether a password field holds anything (never what). It names nothing and changes no
   * read: the taf's next step still reads the page first.
   */
  function pageKind() {
    let signIn = false;
    let filledPassword = false;
    let card = false;
    for (const root of roots()) {
      for (const el of root.querySelectorAll("input")) {
        if (el.disabled || FIELD_SKIP.has((el.getAttribute("type") || "").toLowerCase())) continue;
        const kind = kindOf(el);
        if (kind === "password") {
          signIn = true;
          if (el.value) filledPassword = true;
        } else if (kind === "card") card = true;
      }
    }
    return { signIn, filledPassword, payment: card || paymentFrame(), checkout: !!checkoutOf() };
  }

  function paymentFrame() {
    return Array.from(document.querySelectorAll("iframe[src]")).some((f) =>
      /(js\.stripe\.com|checkout\.stripe\.com|paypal\.com|adyen\.com|braintreegateway\.com|checkout\.com|klarna\.com|pay\.google\.com|apple\.com\/apple-pay)/i.test(f.src),
    );
  }

  // ---- A checkout, as the page shows it: its lines, its total and the total's currency (docs/chrome.md, "Steps"). The
  // facts planque pays and holds on, so they must be the same ones planque's own browser reads: one amount next to a
  // "total" word in one currency (two different candidates, or none, is no total), and the rows with an amount in that
  // currency that aren't a total, a subtotal, shipping, tax or a discount. Numbers are decimal strings ("12.50").
  const CODES = "EUR|USD|GBP|CHF|SEK|NOK|DKK|PLN|CZK|HUF|JPY|CAD|AUD|BRL|MXN";
  // A figure is a whole number, as planque's own browser reads it (internal/browserworker/page.js `figure`, the same
  // expression): grouped by threes ("1,299.00", "1.299,00", "1 299,00", "1'299.00") or not grouped at all ("1299",
  // "1234.50"), never a part of one. It starts after no digit or separator and ends before no digit, so "€1234.50" is
  // 1234.50, never 123 or 234.50. A space groups thousands only where the decimal mark is a comma or there is none, and
  // never right after a quantity's x, × or word ("x2 149 EUR", "Antal 2 149 SEK"): a quantity and a price give no figure,
  // never their digits run together. vectors/page-figures.json pins it for both.
  const NUM = "(?<![\\d.,'’]|\\d\\s)(?:\\d{1,3}(?:[.,'’]\\d{3})+(?:[.,]\\d{2})?|(?<!(?:(?:^|[^A-Za-z])[xX×]|\\b(?:[Qq]ty|QTY|[Qq]té|[Mm]enge|[Aa]nzahl|[Qq]uantity|[Qq]uantité|[Qq]uantità|[Cc]antidad|[Cc]ant|[Aa]a?ntall?|[Qq]uantidade|[Qq]td|[Ii]lość|[Ss]tk|[Ss]tück)\\.?:?)\\s?)\\d{1,3}(?:\\s\\d{3})+(?:,\\d{2})?|\\d+(?:[.,]\\d{2})?)(?![.,'’]?\\d|\\s\\d{3}(?!\\d))";
  const MONEY = new RegExp("(?:(" + CODES + ")|([€$£]))\\s?(" + NUM + ")|(" + NUM + ")\\s?(?:(" + CODES + ")|([€$£]))", "g");
  const SYMBOL = { "€": "EUR", $: "USD", "£": "GBP" };
  const TOTAL_WORD = /\b(total|totale|gesamt(?:betrag|summe|preis)?|summe|totaal|montant total|importe total|a pagar|à payer|zu zahlen|da pagare|te betalen|to pay|amount due)\b/i;
  const STRONG_TOTAL = /grand total|order total|total to pay|to pay|a pagar|à payer|zu zahlen|da pagare|te betalen|importe total|montant total|gesamtbetrag|amount due/i;
  const NOT_A_LINE = /\b(sub.?total|total|totale|gesamt|summe|totaal|montant|importe|shipping|delivery|livraison|versand|envío|envio|spedizione|verzend|tax|vat|tva|mwst|iva|btw|discount|coupon|rabatt|remise|descuento|sconto|korting|desconto)\b/i;
  const QTY = /(?:×|x|qty\.?|quantity|menge|cantidad|quantité|quantità|aantal|qtd)\s*:?\s*(\d{1,4})|(\d{1,4})\s*(?:×|x)\b/i;

  /** "1.234,50" and "1,234.50" are 1234.50: the last separator before two digits is the decimal one. */
  // Each amount is written at its currency's ISO 4217 exponent, as planque and KIFF count it: two decimals for every code
  // above but JPY, which has none ("JPY 12,000" is "12000"). A yen amount with decimals other than zeros keeps them, which no
  // one counts as yen.
  const EXPONENT = { JPY: 0 };
  function normalizeAmount(text, currency) {
    const t = text.replace(/\s/g, "");
    const m = t.match(/^(.*?)([.,])(\d{2})$/);
    const whole = (m ? m[1] : t).replace(/[.,'’]/g, "");
    const cents = m ? m[3] : "00";
    if (EXPONENT[currency] === 0 && cents === "00") return whole;
    return whole + "." + cents;
  }

  function amountsIn(text) {
    const out = [];
    for (const m of text.matchAll(MONEY)) {
      const currency = m[1] || SYMBOL[m[2]] || m[5] || SYMBOL[m[6]];
      const amount = m[3] || m[4];
      if (currency && amount) out.push({ amount: normalizeAmount(amount, currency), currency });
    }
    return out;
  }

  function checkoutOf() {
    if (!document.body) return null;
    const found = [];
    let seen = 0;
    for (const el of document.body.querySelectorAll("*")) {
      if (++seen > 6000) break;
      if (["SCRIPT", "STYLE", "INPUT", "TEXTAREA", "SELECT", "OPTION"].includes(el.tagName) || !visible(el)) continue;
      const text = clean(el.textContent, 400);
      if (text.length > 160 || !TOTAL_WORD.test(text)) continue;
      let candidates = amountsIn(text);
      if (!candidates.length && el.parentElement) candidates = amountsIn(clean(el.parentElement.textContent, 240));
      if (!candidates.length && el.nextElementSibling) candidates = amountsIn(clean(el.nextElementSibling.textContent, 160));
      if (!candidates.length) continue;
      // A row naming several amounts (a subtotal and a total) gives its last.
      found.push({ ...candidates[candidates.length - 1], strong: STRONG_TOTAL.test(text) });
    }
    const distinct = (list) => [...new Set(list.map((a) => a.amount + " " + a.currency))];
    const strong = found.filter((a) => a.strong);
    const total = distinct(strong).length === 1 ? strong[0] : distinct(found).length === 1 ? found[0] : null;
    if (!total) return null;
    const lines = [];
    const had = new Set();
    for (const row of document.querySelectorAll("tr, li, [class*=line], [class*=item]")) {
      if (lines.length >= 50) break;
      if (!visible(row) || row.querySelector("tr, li")) continue;
      // Cells joined with a separator: a row's text runs them together ("Blue pen × 2" and "2.50" would read as 22.50).
      const text = row.children.length > 1 ? Array.from(row.children).map((c) => clean(c.textContent, 200)).filter(Boolean).join(" | ") : clean(row.textContent, 200);
      if (!text || text.length > 200 || NOT_A_LINE.test(text)) continue;
      const priced = amountsIn(text).filter((a) => a.currency === total.currency);
      if (!priced.length) continue;
      const price = priced[priced.length - 1];
      const q = text.match(QTY);
      const quantity = q ? parseInt(q[1] || q[2], 10) : 1;
      const item = clean(text.replace(MONEY, "").replace(QTY, "").replace(/^[\s—–\-:|,]+|[\s—–\-:|,]+$/g, ""), 120);
      if (!item) continue;
      const key = item + "|" + quantity + "|" + price.amount;
      if (had.has(key)) continue;
      had.add(key);
      lines.push({ item: M.maskText(item), quantity, price: price.amount });
    }
    return { lines, total: total.amount, currency: total.currency };
  }

  /**
   * Suffixes under which anyone can have a site: the same list as `sites.js`'s `PUBLIC_SUFFIXES` (a test keeps them equal),
   * plus the shop platforms whose subdomains are other people's shops.
   */
  const SHARED_SUFFIXES = new Set([
    "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "ltd.uk", "plc.uk", "com.au", "net.au", "org.au", "co.nz", "co.jp", "ne.jp",
    "or.jp", "co.kr", "com.br", "com.mx", "com.ar", "com.co", "com.tr", "com.cn", "com.hk", "com.sg", "com.tw", "co.in",
    "co.za", "co.il", "com.pl", "com.es", "com.pt", "co.it", "github.io", "herokuapp.com", "web.app", "pages.dev",
    "vercel.app", "netlify.app", "blogspot.com", "appspot.com", "cloudfront.net", "azurewebsites.net",
    // Shop platforms: each subdomain is someone's own shop.
    "myshopify.com", "wixsite.com", "squarespace.com", "bigcartel.com", "square.site", "ecwid.com", "storenvy.com",
    "mybigcommerce.com", "webflow.io",
  ]);

  /** A host's registrable domain: its last two labels, or three under a shared suffix. Null for a bare suffix. */
  function registrable(host) {
    const labels = String(host || "").toLowerCase().replace(/\.$/, "").split(".").filter(Boolean);
    if (labels.length < 2) return null;
    const two = labels.slice(-2).join(".");
    if (!SHARED_SUFFIXES.has(two)) return two;
    return labels.length >= 3 ? labels.slice(-3).join(".") : null;
  }

  /** Whether `host` is the page's own site: the same registrable domain ("www.shop.example" and "shop.example"), never a
   * shared suffix ("myshopify.com" isn't "acme.myshopify.com"'s own). */
  function sameSite(host, here) {
    const a = registrable(host), b = registrable(here);
    return !!a && a === b;
  }

  /**
   * The shop's own search, as the page offers it: a GET form on the page's own https site with exactly one visible, named
   * text or search box. `{action, query_param}`: the address the taf builds a search from and opens like any page. The form
   * is read, never filled or sent. A POST form, another site's, or one holding a password, card or code field is left out.
   */
  /** A form that says it's a search: `role="search"` on it or around it, a search box, or a query's usual name. */
  function marked(form, box) {
    return !!form.closest('[role="search"]') || (form.getAttribute("role") || "").toLowerCase() === "search" ||
      (box.getAttribute("type") || "").toLowerCase() === "search" || /^(q|query|search|k|s|keywords?|searchterm|text)$/i.test(box.name);
  }

  function searchOf() {
    const found = [];
    for (const form of document.querySelectorAll("form")) {
      if ((form.getAttribute("method") || "get").toLowerCase() !== "get") continue;
      let action;
      try {
        action = new URL(form.getAttribute("action") || location.href, location.href);
      } catch {
        continue;
      }
      if (action.protocol !== "https:" || !sameSite(action.hostname, location.hostname)) continue;
      const inputs = Array.from(form.querySelectorAll("input, textarea, select"));
      if (inputs.some((el) => ["password", "card", "code"].includes(kindOf(el)))) continue;
      const boxes = inputs.filter((el) => el.tagName === "INPUT" && ["text", "search"].includes(kindOf(el)) && el.name && visible(el));
      if (boxes.length !== 1) continue;
      const address = M.maskURL(action.origin + action.pathname);
      if (!address) continue;
      found.push({ search: { action: address, query_param: boxes[0].name }, marked: marked(form, boxes[0]) });
    }
    // One form qualifies: it's the search. Several: the one that says it's a search (a newsletter or order-tracking box is
    // a GET form with one text box too); several or none of them marked, nothing is guessed.
    if (found.length === 1) return found[0].search;
    const searches = found.filter((f) => f.marked);
    return searches.length === 1 ? searches[0].search : null;
  }

  // What a page's structured data may weigh: anything larger is left unread.
  const MAX_LD_CHARS = 200000;

  /** A JSON-LD `@type` names `want` (a string, or a list holding it). */
  function typed(node, want) {
    const t = node && node["@type"];
    return t === want || (Array.isArray(t) && t.includes(want));
  }

  /** A price as the page states it, as a plain decimal string ("449.99"), or null when it isn't one. */
  function plainPrice(value) {
    const text = typeof value === "number" && Number.isFinite(value) ? String(value) : typeof value === "string" ? value.trim() : "";
    return /^\d+(\.\d+)?$/.test(text) && text.length <= 20 ? text : null;
  }

  /** schema.org's ItemAvailability values, the last part of their URL. */
  const AVAILABILITY = new Set(["InStock", "OutOfStock", "PreOrder", "BackOrder", "Discontinued", "LimitedAvailability", "SoldOut",
    "OnlineOnly", "InStoreOnly", "PreSale", "Reserved", "MadeToOrder"]);

  /** One Offer's fields as stated: a price only with its currency, and an availability only from the list. */
  function offerFields(offer) {
    const price = plainPrice(offer.price);
    const currency = typeof offer.priceCurrency === "string" && /^[A-Z]{3}$/.test(offer.priceCurrency) ? offer.priceCurrency : null;
    const availability = typeof offer.availability === "string" ? offer.availability.replace(/^https?:\/\/schema\.org\//, "") : "";
    return {
      ...(price && currency ? { price, currency } : {}),
      ...(AVAILABILITY.has(availability) ? { availability } : {}),
    };
  }

  /**
   * The product's offer as the page's own structured data states it (schema.org `Product` and its `Offer` in JSON-LD):
   * `{price?, currency?, availability?}`, plain values, nothing guessed: a price only with its currency, none when offers
   * differ (a product with options), and left out when nothing is stated or the data can't be read. A `Product`'s
   * `offers`, or a top-level `Offer`. It's what the shop states, never the total a checkout binds.
   */
  function offerOf() {
    const found = [];
    const visit = (node, depth) => {
      if (!node || typeof node !== "object" || depth > 6) return;
      if (Array.isArray(node)) return node.forEach((n) => visit(n, depth + 1));
      if (typed(node, "Product")) {
        const offers = Array.isArray(node.offers) ? node.offers : node.offers ? [node.offers] : [];
        for (const offer of offers) {
          if (!offer || typeof offer !== "object" || !typed(offer, "Offer")) continue;
          found.push(offerFields(offer));
        }
      } else if (typed(node, "Offer")) {
        found.push(offerFields(node));
      }
      if (Array.isArray(node["@graph"])) visit(node["@graph"], depth + 1);
    };
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      const text = script.textContent || "";
      if (text.length > MAX_LD_CHARS) continue;
      try {
        visit(JSON.parse(text), 0);
      } catch {
        // A page's broken structured data is simply not read.
      }
    }
    if (!found.length) return null;
    // Several offers at different prices or currencies (a product with options): no single price is stated, so none is
    // given; an availability all of them state the same stays.
    const same = (key) => found.every((o) => o[key] === found[0][key]);
    const out = {
      ...(found[0].price && same("price") && same("currency") ? { price: found[0].price, currency: found[0].currency } : {}),
      ...(found[0].availability && same("availability") ? { availability: found[0].availability } : {}),
    };
    return Object.keys(out).length ? out : null;
  }

  function bare(href) {
    try {
      const u = new URL(href);
      return u.origin + u.pathname;
    } catch {
      return "";
    }
  }

  /**
   * The page as the taf reads it, with a new read id. An element keeps the ref an earlier read gave it while it's the same
   * element and still what it was; one that's gone or changed gets none of its old ref. A page's text comes in windows of
   * at most MAX_TEXT characters and MAX_TEXT_BYTES of UTF-8 of its masked text: `offset` asks for a later one, and a page
   * that goes on says so (`more`, and the `next_offset` to ask for). Fields, controls and links are the page's whole, in
   * every window.
   */
  /**
   * The page's text. With `withoutEditable` (the read after a hand-over), what is inside an editable region (`contenteditable`, a
   * `role=textbox`) is left out: a person's typing there is part of the text and no pattern mask is enough for it. Those regions are
   * hidden for the moment the text is read, in one step with no paint between, and put back as they were.
   */
  /**
   * The page's visible text with what its open shadow roots show, in document order (web components: a shop may draw its
   * price inside one, and `innerText` doesn't go in). A subtree with no shadow host in it is read as `innerText` reads it;
   * a host is read through its shadow root, its slots giving their assigned elements. A page with no open shadow root
   * reads as `innerText` alone. Closed roots stay unread.
   */
  function composedText(root) {
    const hosts = [];
    for (const el of root.querySelectorAll("*")) if (el.shadowRoot) {
      hosts.push(el);
      watchPasswords(el.shadowRoot);
    }
    if (!hosts.length) return root.innerText;
    // Every element with a host at or under it: those are walked; any other subtree is one innerText.
    const holding = new Set();
    for (const host of hosts) for (let el = host; el && el !== root; el = el.parentElement) holding.add(el);
    const hidden = (el) => {
      const style = getComputedStyle(el);
      return style.display === "none" || style.visibility === "hidden";
    };
    const parts = [];
    const walk = (nodes, depth) => {
      for (const node of nodes) {
        if (depth > 40) return;
        if (node.nodeType === Node.TEXT_NODE) {
          const t = node.textContent.replace(/\s+/g, " ").trim();
          if (t) parts.push(t);
          continue;
        }
        if (node.nodeType !== Node.ELEMENT_NODE || node.matches("script, style, noscript, template") || hidden(node)) continue;
        if (node.localName === "slot") {
          walk(node.assignedNodes({ flatten: true }), depth + 1);
        } else if (node.shadowRoot) {
          watchPasswords(node.shadowRoot);
          walk(node.shadowRoot.childNodes, depth + 1);
        } else if (holding.has(node)) {
          walk(node.childNodes, depth + 1);
        } else if (node.innerText) {
          parts.push(node.innerText);
        }
      }
    };
    walk(root.childNodes, 0);
    return parts.join("\n");
  }

  const FIELDS = "input, textarea, select";
  /** The editable regions: where somebody writes in no field. */
  const EDITORS = '[contenteditable]:not([contenteditable="false"]), [role="textbox"]';
  /** The most a page's editors may hold, in characters, for a press to say what it sends. */
  const MAX_WRITTEN = 1 << 20;

  /** `doc` and the documents of its frames that its own scripts can read, nested ones included. */
  function documentsOf(doc) {
    const out = [doc];
    for (const f of deepAll(doc, "iframe, frame")) {
      let inner = null;
      try {
        inner = f.contentDocument;
      } catch {
        inner = null;
      }
      if (inner) out.push(...documentsOf(inner));
    }
    return out;
  }

  /** Every element matching `selector` in `root` and in each open shadow root under it, nested roots included. */
  function deepAll(root, selector) {
    const out = Array.from(root.querySelectorAll(selector));
    for (const el of root.querySelectorAll("*")) if (el.shadowRoot) {
      watchPasswords(el.shadowRoot);
      out.push(...deepAll(el.shadowRoot, selector));
    }
    return out;
  }

  function bodyText(withoutEditable) {
    if (!document.body) return "";
    if (!withoutEditable) return composedText(document.body);
    const hidden = [];
    // What the person typed stays out of the read after a hand-over, in the page and in every open shadow root: the field
    // rules hold inside web components too.
    for (const el of deepAll(document, EDITORS)) {
      hidden.push([el, el.style.getPropertyValue("display"), el.style.getPropertyPriority("display")]);
      el.style.setProperty("display", "none", "important"); // a page's own !important can't keep it showing
    }
    try {
      return composedText(document.body);
    } finally {
      for (const [el, display, priority] of hidden) {
        if (display) el.style.setProperty("display", display, priority);
        else el.style.removeProperty("display");
      }
    }
  }

  function read(offset, opts) {
    previous = refs;
    previousPrints = prints;
    refs = new Map();
    prints = new Map();
    expects = new Map();
    quietEnter = new WeakSet();
    const text = M.maskText(maskSealed(bodyText(!!(opts && opts.withoutEditable))).replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim());
    const start = Number.isSafeInteger(offset) && offset > 0 ? Math.min(offset, text.length) : 0;
    // A window never ends inside a surrogate pair (an emoji): it stops one short, and the next starts with the whole character.
    let end = Math.min(start + MAX_TEXT, text.length);
    // Nor goes over its bytes: 20,000 characters of Japanese or Chinese are three times that in UTF-8.
    const utf8 = new TextEncoder();
    // Each UTF-16 unit is 1 to 3 bytes: dropping a third of the excess in units each time ends just under the budget.
    for (let over = utf8.encode(text.slice(start, end)).length - MAX_TEXT_BYTES; over > 0 && end > start; over = utf8.encode(text.slice(start, end)).length - MAX_TEXT_BYTES) {
      end -= Math.max(1, Math.ceil(over / 3));
    }
    if (end < text.length) {
      const last = text.charCodeAt(end - 1);
      if (last >= 0xd800 && last <= 0xdbff) end -= 1;
    }
    const presses = pressesOf();
    const page = {
      read_id: newId(),
      url: bare(location.href),
      title: M.maskText(clean(document.title, 300)),
      text: text.slice(start, end),
      fields: fieldsOf(opts, presses),
      controls: controlsOf(presses),
    };
    if (start > 0) page.offset = start;
    // The rest of a page that got shorter since the read the offset came from: nothing is left at that offset, and the
    // read says so, so the taf reads again from the start instead of taking an empty window for the page's end.
    if (Number.isSafeInteger(offset) && offset > 0 && offset >= text.length) page.offset_past_end = true;
    if (end < text.length) {
      page.more = true;
      page.next_offset = end;
    }
    page.links = linksOf(page.controls, presses);
    const search = searchOf();
    if (search) page.search = search;
    const offer = offerOf();
    if (offer) page.offer = offer;
    if (paymentFrame()) page.payment_frame = true;
    const checkout = checkoutOf();
    if (checkout) page.checkout = checkout;
    if (dialog) page.dialog = dialog;
    dialog = null;
    current = { read_id: page.read_id, href: location.href };
    // A value the phone filled, wherever the page wrote it (a label, a link, the title, a dialog): masked in every string.
    return scrubSealed(page);
  }

  /** Whether `el` is what a person would hit at its centre: on screen and not under another element. */
  function onTop(el) {
    return topAt(el).on;
  }

  /**
   * Whether `el` is on top at its centre once scrolled there (`on`), and the page's element that is (`hit`, null when nothing
   * is: an empty box, or a centre off the window).
   */
  function topAt(el) {
    el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return { on: false, hit: null };
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return { on: false, hit: null };
    // The extension's own bar (bar.js) and signs (signs.js) are looked through: they're ours, not the page's.
    const hit = document.elementsFromPoint(x, y).find((h) => !ours(h)) || null;
    const on = !!hit && (hit === el || el.contains(hit) || (!!el.labels && Array.from(el.labels).some((l) => l.contains(hit))));
    return { on, hit };
  }

  function setValue(el, value) {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /** The keys a taf may press on a ref, and nothing else: no Tab (a key event moves no focus), no shortcuts. */
  const KEYS = new Set(["Enter", "Escape", "ArrowDown", "ArrowUp"]);
  const KEY_CODES = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38 };

  /** Presses `name` on `el` as key events; whether the page let it through (none of its handlers cancelled the keydown). */
  function key(el, name) {
    const at = { key: name, code: name, keyCode: KEY_CODES[name], which: KEY_CODES[name], bubbles: true, cancelable: true, composed: true };
    const through = el.dispatchEvent(new KeyboardEvent("keydown", at));
    if (name === "Enter") el.dispatchEvent(new KeyboardEvent("keypress", at));
    el.dispatchEvent(new KeyboardEvent("keyup", at));
    return through;
  }

  /** Whether act [a] on [el] types a line break into a one-line field key by key: an Enter there, as a person's would be. */
  function typedEnter(el, a) {
    return a.kind === "fill" && a.keys === true && el.matches("input") && /[\r\n]/.test(String(a.value));
  }

  /**
   * Whether Enter on [el] would submit a form whose button places an order or that takes a card: refused, as a click on that
   * button is. A typed Enter ([typed], a line break at the end of a key-by-key fill) is also refused on any page that takes a
   * card (a card field anywhere on it, as the guard's `payment` reads a page), since a search box run by the page's own script
   * has no form to check: the guard refuses it there first, and this is the page's own second check.
   */
  function enterPays(el, typed = false) {
    if (!el.matches("input")) return false;
    if (typed && Array.from(document.querySelectorAll("input")).some((x) => kindOf(x) === "card")) return true;
    if (!el.form) return false;
    return placesOrder(defaultButton(el.form) || el, true);
  }

  /**
   * Enter on [el]: its key events (a page's own script reads them, as on a search box with no form), then its form submitted as
   * the browser would, since an untrusted key event submits nothing, unless the page's script took the key itself.
   */
  function enter(el) {
    const pressed = key(el, "Enter");
    if (pressed && el.matches("input") && el.form) {
      // As the browser's own Enter: its form's default button submits it (its formmethod and formaction count), and a
      // disabled one submits nothing.
      const button = defaultButton(el.form);
      if (!enterSubmits(el.form, el)) return;
      if (el.form.target) el.form.target = "_self";
      // A default button's own formtarget wins over its form's target: it goes in this tab too.
      if (button && button.formTarget) button.formTarget = "_self";
      el.form.requestSubmit(button || undefined);
    }
  }

  /**
   * The fields that block implicit submission, as the HTML standard lists them: a form with no button is sent on Enter only
   * when no other such field is in it. Chromium counts fewer (no date or time kinds), so this errs on sending less.
   */
  const BLOCKS_ENTER = new Set(["text", "search", "url", "tel", "email", "password", "date", "month", "week", "time", "datetime-local", "number"]);

  /** The fields Enter sends a form with no button from, as Chromium does: the text-like kinds, never a date or time one. */
  const SENDS_ENTER = new Set(["text", "search", "url", "tel", "email", "password", "number"]);

  /**
   * Whether Enter on [el] sends [form]: a form with a submit button is sent by its first (nothing when that one is disabled,
   * by itself or by its fieldset, as Chromium), and one with none only when [el] is a text-like field Enter sends from (`SENDS_ENTER`) and the form's only field
   * that blocks implicit submission (`BLOCKS_ENTER`), a field that names it by form= from outside counted. A newsletter form
   * with a name and an email and no button sends nothing on Enter, nor does Enter on a tick box, a radio or a date there.
   */
  function enterSubmits(form, el) {
    // The browser's default button is the first that sends the form: a disabled one (its own attribute, or a disabled
    // fieldset around it) sends nothing on Enter, even with an enabled button after it.
    const button = defaultButton(form);
    if (button) return !button.matches(":disabled");
    if (!el || el.tagName !== "INPUT" || !SENDS_ENTER.has(el.type)) return false;
    return Array.from(FORM_GETS.elements.call(form)).filter((f) => f.tagName === "INPUT" && BLOCKS_ENTER.has(f.type)).length <= 1;
  }

  /** Whether Enter on [el], which the last read saw send nothing (`quietEnter`), would now send its form: never let go unheld. */
  function enterTurnedOn(el) {
    return quietEnter.has(el) && el.matches("input") && !!el.form && enterSubmits(el.form, el);
  }

  /**
   * While a step on a field the read saw Enter send nothing from (`quietEnter`) types and presses Enter: every submit on the page
   * is stopped before anything goes (capture phase, on the window), whoever makes it, Enter or the page's own key listeners, and
   * the step is refused (`stopped`). Such a field carries no form mark, so nothing else holds its form. Null for any other field.
   */
  function quietHold(el) {
    if (!quietEnter.has(el)) return null;
    const state = { stopped: false, stop: null };
    const stopAll = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      state.stopped = true;
    };
    // A form the page sends with its own `form.submit()` fires no submit event, and its navigation starts only after the step has
    // answered: every navigation of this page then (a GET's carries no formData, a POST's does) is stopped here, until the next
    // step starts (`quietSendDone`) or a second has passed. A form aimed at another frame or window (its `target`, or the page's
    // `<base target>`) navigates that one, whose navigations this page can't see: while the step types and presses Enter, every
    // form here is aimed at this page, and set back as the step ends. The step's answer is then what went out: nothing.
    const stopSent = (e) => {
      if (!e.cancelable) return;
      e.preventDefault();
      state.stopped = true;
    };
    const nav = typeof navigation === "object" && navigation ? navigation : null;
    const aimed = [];
    for (const f of Array.from(document.forms)) {
      aimed.push([f, f.getAttribute("target")]);
      f.setAttribute("target", "_self");
    }
    window.addEventListener("submit", stopAll, true);
    if (nav) nav.addEventListener("navigate", stopSent);
    if (quietSendDone) quietSendDone();
    let timer = 0;
    const done = () => {
      clearTimeout(timer);
      if (nav) nav.removeEventListener("navigate", stopSent);
      if (quietSendDone === done) quietSendDone = null;
    };
    state.stop = () => {
      window.removeEventListener("submit", stopAll, true);
      for (const [f, target] of aimed) {
        if (target === null) f.removeAttribute("target");
        else f.setAttribute("target", target);
      }
      quietSendDone = done;
      timer = setTimeout(done, 1000);
    };
    return state;
  }

  /** Types `value` into `el` one character at a time, each with its key events, as a person typing it would. */
  function typeInto(el, value) {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(el, "");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    let sofar = "";
    for (const ch of keysOf(value)) {
      const at = { key: ch, bubbles: true, cancelable: true, composed: true };
      el.dispatchEvent(new KeyboardEvent("keydown", at));
      sofar += ch;
      setter.call(el, nextTyped(el, sofar, ch));
      el.dispatchEvent(new InputEvent("input", { bubbles: true, data: ch, inputType: "insertText" }));
      el.dispatchEvent(new KeyboardEvent("keyup", at));
    }
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function press(el) {
    const r = el.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, composed: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    el.dispatchEvent(new PointerEvent("pointerdown", at));
    el.dispatchEvent(new MouseEvent("mousedown", at));
    el.dispatchEvent(new PointerEvent("pointerup", at));
    el.dispatchEvent(new MouseEvent("mouseup", at));
    el.click();
  }

  /**
   * Where an act on [el] would take the page, as an address, or null when it goes nowhere the page names: a click on a link (or
   * inside one), a click on a form's submit button (its own `formaction`, else the form's `action`), and Enter in a form's field.
   * Only http and https: a `javascript:` link, say, is a control, not an address.
   */
  function headsTo(el, a) {
    let to = null;
    if (a.kind === "click") {
      const link = el.closest("a[href]");
      const form = el.form || null;
      if (link) to = link.href;
      else if (form && el.matches("button[type=submit], button:not([type]), input[type=submit], input[type=image]")) to = (el.hasAttribute("formaction") ? el.formAction : form.action) || location.href;
    } else if ((a.kind === "press" && a.value === "Enter" || typedEnter(el, a)) && el.matches("input") && el.form) {
      to = el.form.action || location.href;
    }
    if (!to) return null;
    try {
      const u = new URL(to, location.href);
      return u.protocol === "https:" || u.protocol === "http:" ? u : null;
    } catch {
      return null;
    }
  }

  /** Whether [host] is one of [sites] or under it, as the run's own check reads a host (sites.js `within`). */
  function within(host, sites) {
    return (sites || []).some((s) => typeof s === "string" && (host === s || host.endsWith("." + s)));
  }

  /** Whether the pattern [source] finds [host]; a pattern this page can't read finds every host, so it's refused, never let by. */
  function matches(source, host) {
    try {
      return new RegExp(source).test(host);
    } catch {
      return true;
    }
  }

  /**
   * Why the run's fence would refuse [url], with the very code the service worker's `refuseURL` gives (sites.js), in its order,
   * or null: `fence` is {granted, allowed, sensitive, labels, never, local} (runner.js `fenceOf`). Not https, or user info: `bad_url`;
   * an address or a local name: `address_private`; a name not in ASCII: `bad_url`; Chrome's own pages: `site_blocked`; a site no
   * grant lists: `site_not_listed`; a sensitive site the phone didn't allow by name: `site_blocked`. A unit test runs this and
   * `refuseURL` over the same addresses.
   */
  function offFence(url, fence) {
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return "bad_url";
    const host = url.hostname.toLowerCase().replace(/[。．｡]/g, ".").replace(/\.$/, "");
    const labels = host.split(".");
    const last = labels[labels.length - 1];
    const number = last !== "" && (last.startsWith("0x") ? /^[0-9a-f]*$/.test(last.slice(2)) : /^[0-9]+$/.test(last));
    if (/^\[.*\]$/.test(host) || (/^[0-9a-f:]+$/i.test(host) && host.includes(":")) || number) return "address_private";
    if ([...host].some((c) => c.charCodeAt(0) > 0x7f)) return "bad_url";
    if (host === "localhost" || !host.includes(".") || (fence.local || []).some((s) => host.endsWith(s))) return "address_private";
    if (within(host, fence.never)) return "site_blocked";
    if (fence.full) {
      // The owner's full scope (`refuseURL` with `full`): never a sign-in, console or our own page; a named-only site (a person's
      // mail, files or messages, health, government, sensitive, or a host with one of their labels) only where the Card names it.
      if (within(host, fence.neverFull)) return "site_blocked";
      const namedOnly = within(host, fence.namedOnly) || matches(fence.labels, host) || matches(fence.namedLabels, host);
      if (namedOnly && !within(host, fence.granted)) return "site_not_named";
      return null;
    }
    if (!within(host, fence.granted)) return "site_not_listed";
    let labelled = false;
    try {
      labelled = new RegExp(fence.labels).test(host);
    } catch {
      labelled = true; // a pattern this page can't read: as sensitive, refused
    }
    if ((within(host, fence.sensitive) || labelled) && !within(host, fence.allowed)) return "site_blocked";
    return null;
  }

  /**
   * Whether the page made [el] unusable (0.2.20): disabled, a fieldset's disabling included (`:disabled`); inside an `inert` part
   * of the page; or `aria-disabled="true"` on it or on an element around it. An act on it is refused `disabled`.
   */
  function unusable(el) {
    return el.matches(":disabled") || !!el.closest("[inert]") || !!el.closest('[aria-disabled="true"]');
  }

  /**
   * Does one act (`{kind, ref, value?}`) planned from read `readId`, or says why not: `{ok: true}` or `{ok: false, code}`.
   * The service worker reads the page back afterwards. Nothing here types a saved value: only fillSealed does, for the phone's sealed fill.
   * `opts.fence`: what the run's fence lets the tab reach (`offFence`); a link or a submit it wouldn't is refused before anything is
   * done (`site_not_listed`, or `site_blocked` for a sensitive site or Chrome's own pages), with the address it would have gone to
   * (`url`, with no query or fragment).
   */
  function act(a, readId, opts) {
    // The outline that showed where the taf would act (runner.js, before each act) goes as the act starts.
    unoutline();
    // A quiet Enter's hold on the page's own `form.submit()` (`quietHold`) ends as the next step starts.
    if (quietSendDone) quietSendDone();
    if (!current || current.read_id !== readId || current.href !== location.href) return { ok: false, code: "page_changed" };
    if (dialog) return { ok: false, code: "dialog_open" };
    // A scroll of the page itself names no ref (gap 7): by most of a screen, so what was at the bottom stays in view.
    if (a.kind === "scroll" && !a.ref) {
      window.scrollBy(0, Math.round(window.innerHeight * 0.8) * (a.value === "up" ? -1 : 1));
      current = null;
      return { ok: true };
    }
    const el = refs.get(a.ref);
    if (!el || !el.isConnected || prints.get(a.ref) !== printOf(el)) return { ok: false, code: "ref_unknown" };
    // A field the phone filled takes no later fill, key or choice: a taf can't read it back by editing it.
    if (sealedNow(el) && a.kind !== "click" && a.kind !== "scroll") return { ok: false, code: "sealed_field" };
    // Unusable before unseen: an inert part of the page is also never on top, and the taf is told the page's own reason.
    if (unusable(el)) return { ok: false, code: "disabled" };
    // A consent banner, around the element or over it, is the person's to answer: before seen or unseen, since under a banner
    // the element is also never on top, and the taf is told what covers it.
    const wall = visible(el) ? consentWall(el, true) : consentWall(el, false);
    if (wall) return { ok: false, code: "consent_wall", wall: wall.name };
    if (!visible(el) || !onTop(el)) return { ok: false, code: "not_visible" };
    // The pointer showed the person where the taf would act (`aim`): the act lands there or not at all. An act on a ref needs
    // its own aim, here in the page and not only in the runner's order: no aim, an aim at another ref or read, or an element
    // that moved since, is refused, and the taf reads the page again.
    const pointed = aimed;
    aimed = null;
    if (!pointed || pointed.ref !== a.ref || pointed.readId !== readId || !sameSpot(pointed, el)) return { ok: false, code: "page_changed" };
    const kind = el.matches("input, textarea, select") ? kindOf(el) : null;
    if (kind === "password" || kind === "card" || kind === "code") return { ok: false, code: "secret_field" };
    if (opts && opts.fence) {
      const to = headsTo(el, a);
      const why = to && offFence(to, opts.fence);
      if (why) return { ok: false, code: why, url: bare(to.href) };
    }
    // A step that says what its form sends (`form`, row 5) is held to it at the submit itself: the page's script may have changed
    // the form since the read. A submit that would send otherwise than the read saw, its entries' bytes included, is stopped
    // before it goes, and the act answers form_mismatch. One the read couldn't say doesn't start.
    let expected = null;
    if (a.form !== undefined) {
      const got = expectedFor(a, readId);
      if (!got.expected) return { ok: false, code: got.code };
      expected = got.expected;
    }
    // A form the page's own constraints refuse (a date before its min, a number over its max, a required field left empty, a
    // value past its maxlength or short of its minlength) is never sent: the browser stops its submit. The act says so
    // (form_invalid) rather than come back done with nothing sent.
    if (a.kind === "click" && el.form && formSubmits(el) && !passesValidation(el.form, el, null)) return { ok: false, code: "form_invalid" };
    if (typedEnter(el, a) && el.form && enterSubmits(el.form, el) && !passesValidation(el.form, defaultButton(el.form), el, String(a.value).replace(/[\r\n]+$/, ""))) {
      return { ok: false, code: "form_invalid" };
    }
    const watch = expected ? watchSubmit(a.form, expected) : null;
    try {
      const done = actOn(el, kind, a);
      if (done) return done;
    } finally {
      if (watch) watch.stop();
    }
    if (watch && watch.off) return { ok: false, code: "form_mismatch" };
    current = null; // the next act needs a new read
    return { ok: true };
  }

  /** The kinds of field each part of a saved sign-in goes into (docs/chrome.md, "What the extension does with one"): a password field; a text, email or username one. */
  const SEAL_PART_KINDS = { password: ["password"], username: ["text", "email", "username"] };

  /**
   * A sealed fill (docs/chrome.md, "What the extension does with one"): `entries` [{ref, part, value}] from read `readId`, opened in the service
   * worker, each typed into its field, and then marked (SEALED). Only in the top frame, only at `origin` exactly, only on the read
   * the release names. Every field is checked before any is typed into, so a refusal fills nothing: `seal_origin` for another
   * frame, origin or read; `secret_field` for a field its part doesn't fit; the act's own codes otherwise. The values go
   * nowhere else: no answer, error or log here carries one.
   */
  function fillSealed(entries, readId, origin, marks) {
    unoutline();
    if (window.top !== window || location.origin !== origin) return { ok: false, code: "seal_origin" };
    if (!current || current.read_id !== readId || current.href !== location.href) return { ok: false, code: "seal_origin" };
    if (dialog) return { ok: false, code: "dialog_open" };
    if (!Array.isArray(entries) || entries.length < 1 || entries.length > 2) return { ok: false, code: "seal_invalid" };
    const els = [];
    for (const e of entries) {
      const el = e && refs.get(e.ref);
      if (!el || !el.isConnected || prints.get(e.ref) !== printOf(el)) return { ok: false, code: "ref_unknown" };
      if (els.includes(el)) return { ok: false, code: "seal_invalid" };
      if (sealedNow(el)) return { ok: false, code: "sealed_field" };
      if (!Object.hasOwn(SEAL_PART_KINDS, e.part)) return { ok: false, code: "seal_invalid" };
      if (!el.matches("input") || !SEAL_PART_KINDS[e.part].includes(kindOf(el))) return { ok: false, code: "secret_field" };
      if (typeof e.value !== "string") return { ok: false, code: "seal_invalid" };
      if (unusable(el)) return { ok: false, code: "disabled" };
      if (el.readOnly) return { ok: false, code: "read_only" };
      if (!visible(el) || !onTop(el)) return { ok: false, code: "not_visible" };
      els.push(el);
    }
    // The run's marks come with the values, from the worker, and must name each one: else nothing is typed.
    const set = keepMarks(marks);
    if (!set || !entries.every((e) => set.digests.has(sealDigest(e.value, set.key)))) return { ok: false, code: "seal_invalid" };
    for (let i = 0; i < els.length; i++) {
      // Not kept for the session history: Chrome would put a username back into the page's next document after a Back, where
      // no mark of this one is left.
      els[i].setAttribute("autocomplete", "off");
      setValue(els[i], entries[i].value);
      SEALED.add(els[i]);
      TYPED.delete(els[i]);
    }
    current = null; // the next act needs a new read
    return { ok: true };
  }

  /**
   * What act [a] on the read [readId] would send, as that read saw it (`expects`), the act's own typed value put in (a line typed
   * into a one-line field and sent by its Enter): `{expected: {form, submitter, method, action, body}}`, `body` the urlencoded
   * bytes, or `{code}`. A form that says its site alone is held to that site and to nothing else: `{expected: {host}}`. A submit
   * whose entries the read couldn't say (`entriesOf`), or whose mark isn't the step's, is form_mismatch.
   */
  function expectedFor(a, readId) {
    if (!current || current.read_id !== readId || current.href !== location.href) return { code: "page_changed" };
    const seen = expects.get(a.ref);
    if (!seen || !sameMark(seen.mark, a.form)) return { code: "form_mismatch" };
    if (seen.mark.host !== undefined) return { expected: { host: seen.mark.host } };
    if (!seen.entries) return { code: "form_mismatch" };
    const el = refs.get(a.ref);
    // What the taf typed or chose in this form must still be what it set (`actPinsHold`); the field this act types into is set
    // by the act itself.
    if (!actPinsHold(seen.form, el && typedEnter(el, a) ? el : null)) return { code: "form_mismatch" };
    let entries = seen.entries;
    if (el && typedEnter(el, a)) {
      const typed = stepValue(el, String(a.value).replace(/[\r\n]+$/, ""), true);
      entries = entries.map((e) => (e.el === el ? { ...e, value: typed } : e));
    }
    // The fields themselves must be the read's, in kind too: a hidden field turned into a shown one isn't what the read saw.
    const now = entriesOf(seen.form, seen.submitter);
    if (!now || shapeOf(now) !== shapeOf(seen.entries) || now.some((e, i) => e.el !== seen.entries[i].el)) return { code: "form_mismatch" };
    return { expected: { form: seen.form, submitter: seen.submitter, method: seen.method, action: seen.action, body: urlencoded(entries), shape: shapeOf(seen.entries), els: seen.entries.map((e) => e.el) } };
  }

  /**
   * Whether [form] submitted by [submitter] passes the browser's own validation, read without an event: each field's `validity`,
   * as an interactive submit reads it, and nothing when the form says `novalidate` or its submitter `formnovalidate`. [typing], the
   * field the act itself types into before its Enter, isn't set yet: it's read as [text] will leave it, on a copy of the field
   * that isn't on the page (its type, bounds, pattern and required go with it; a message the page's script set doesn't).
   */
  function passesValidation(form, submitter, typing, text) {
    if (form.noValidate || (submitter && submitter.formNoValidate)) return true;
    for (const f of Array.from(FORM_GETS.elements.call(form))) {
      if (!f.willValidate) continue;
      if (f === typing) {
        const copy = f.cloneNode(false);
        copy.value = stepValue(f, text, true);
        if (!copy.validity.valid || !fitsLength(copy)) return false;
        continue;
      }
      if (!f.validity.valid || !fitsLength(f)) return false;
    }
    return true;
  }

  /** The fields a `maxlength` or `minlength` holds, as the HTML standard lists them. */
  const LENGTH_TYPES = new Set(["text", "search", "url", "tel", "email", "password"]);

  /** The fields whose value the browser cleans of line breaks and nothing else: what they hold plus a key is what was typed. */
  const APPEND_TYPES = new Set(["text", "search", "tel", "password"]);

  /**
   * What [el] is set to at the next key of a typing, [sofar] being all typed so far and [ch] that key. A text field or a textarea
   * holds what it has plus the key, so a page that rewrote it as it went (capitals, spaces in a card number) keeps its rewrite.
   * Any other field cleans each value it is given: a number or a date reads a part typed on the way ("1.", "-") as empty, and an
   * email or a web address drops a space at its end, which the next key would then leave out of the middle ("ana lee" as
   * "analee"). A person's own typing lives in the field's edit box, which no script reaches, so such a field gets all that's
   * typed so far, and the whole of it at the last key.
   */
  function nextTyped(el, sofar, ch) {
    return el.tagName === "TEXTAREA" || APPEND_TYPES.has(el.type) ? el.value + ch : sofar;
  }

  /** [text] as the keys a person presses for it: a line break is one Enter, whether it's written CR LF, CR or LF. */
  function keysOf(text) {
    return text.replace(/\r\n?/g, "\n");
  }

  /**
   * Whether typing [text] into [el] key by key ends where one set of the whole of it would, as the browser cleans each, on a
   * field of the same kind that isn't on the page. Where it wouldn't, what the keys leave isn't the text the person approved
   * (a character lost on the way), and nothing is typed.
   */
  function typesWhole(el, text) {
    return stepValue(el, text, true) === stepValue(el, text, false);
  }

  /**
   * Whether [f]'s value is within its `maxlength` and `minlength`. The browser checks those only on a value a person typed
   * (`tooLong`, `tooShort`), never on one a script set, so `validity` passes a value set by a fill that a person couldn't
   * type (past `maxlength`) or that the browser would stop at the submit (short of `minlength`): read here instead. An
   * empty value is `required`'s to refuse, not `minlength`'s.
   */
  function fitsLength(f) {
    const held = f.tagName === "TEXTAREA" || (f.tagName === "INPUT" && LENGTH_TYPES.has(f.type));
    if (!held) return true;
    const n = f.value.length;
    if (f.maxLength >= 0 && n > f.maxLength) return false;
    return !(f.minLength > 0 && n > 0 && n < f.minLength);
  }

  /**
   * What a fill of [text] sets [el] to before any page script runs, done the same way on a field of the same kind that isn't on
   * the page: in one go as `setValue` sets it, or one character at a time as `typeInto` types it ([typed]). The browser cleans
   * each value it's given (a date, a number, a textarea's line breaks), so only the same steps give the same value.
   */
  function stepValue(el, text, typed) {
    const probe = el.tagName === "TEXTAREA" ? document.createElement("textarea") : document.createElement("input");
    if (probe.tagName === "INPUT") {
      probe.type = el.getAttribute("type") || "text";
      if (el.hasAttribute("multiple")) probe.multiple = true;
    }
    const setter = Object.getOwnPropertyDescriptor(probe.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value").set;
    if (!typed) {
      setter.call(probe, text);
      return probe.value;
    }
    setter.call(probe, "");
    let sofar = "";
    for (const ch of keysOf(text)) {
      sofar += ch;
      setter.call(probe, nextTyped(probe, sofar, ch));
    }
    return probe.value;
  }


  /**
   * The exact address a GET step's submit loads (runner.js `formHold` lets that one through and nothing else): `{ok, url}`, the
   * read's action with its query replaced by the read's entries, as the browser builds it, and no fragment (a request carries
   * none); or the refusal. It goes to the extension's own hold only, never in a read or an answer: its values are the person's.
   */
  function formRequest(a, readId) {
    const got = expectedFor(a, readId);
    if (!got.expected) return { ok: false, code: got.code };
    if (got.expected.method !== "get") return { ok: false, code: "form_mismatch" };
    let to;
    try {
      to = new URL(got.expected.action);
    } catch {
      return { ok: false, code: "form_mismatch" };
    }
    to.search = "";
    to.hash = "";
    return { ok: true, url: to.href + "?" + got.expected.body };
  }

  /**
   * While an act whose step says `form` runs: every submit the page makes is checked first (capture phase, on the window), and
   * one whose submitter, form, mark, address or entries' bytes aren't what the read saw ([expected], `expectedFor`) is stopped
   * before anything goes. One held to its site alone is stopped where it goes to any other, whichever form sends it. A page's
   * `formdata` listener that adds an entry after this check is the request hold's to stop.
   */
  function watchSubmit(want, expected) {
    const state = { off: false, stop: null };
    const stop = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      state.off = true;
    };
    const check = (e) => {
      const submitter = e.submitter || null;
      if (expected.host !== undefined) {
        // Its site, and what it holds of a person, read again at the submit: a field added since the read is another mark.
        const goes = formSends(submitter, e.target);
        if (goes && goes.action && new URL(goes.action).origin === expected.host && sameMark(goes.mark, want)) return;
        stop(e);
        return;
      }
      const sent = e.target === expected.form && submitter === expected.submitter ? formSends(submitter, e.target) : null;
      const entries = sent && sent.method === expected.method && sent.action === expected.action ? entriesOf(e.target, submitter) : null;
      const same = entries && shapeOf(entries) === expected.shape && entries.every((x, i) => x.el === expected.els[i]);
      if (same && sameMark(sent.mark, want) && urlencoded(entries) === expected.body) return;
      stop(e);
    };
    window.addEventListener("submit", check, true);
    state.stop = () => window.removeEventListener("submit", check, true);
    return state;
  }

  /** The act itself, on its element: null when it ran, or the refusal. */
  function actOn(el, kind, a) {
    switch (a.kind) {
      case "click":
        // A link or form that would open a new tab goes in this one, inside the run's fence.
        if (el.closest("a[target], form[target]")) el.closest("a[target], form[target]").target = "_self";
        if (el.form && el.form.target) el.form.target = "_self";
        // A submitter's own formtarget wins over its form's target: it goes in this tab too.
        if (el.form && el.formTarget) el.formTarget = "_self";
        // A click on a box or a radio, or on its label, sets it as the click lands, not as a step said: it's held to nothing.
        unpin(el.tagName === "LABEL" ? el.control : el.matches("input[type=checkbox], input[type=radio]") ? el : null);
        press(el);
        break;
      case "fill":
        if (!el.matches("input, textarea") || kind === "checkbox" || kind === "radio") return { ok: false, code: "bad_step" };
        // A field the page made read-only takes nothing typed, as a disabled one (0.2.20).
        if (el.readOnly) return { ok: false, code: "disabled" };
        // `keys`: typed one character at a time, with key events, for a field that opens its list as you type (a city, an
        // airport). A line break at the end of what is typed into a one-line field is the Enter a person would press there
        // (planque passes it as a submit, `submits: true`): it's pressed as Enter, never typed as a character the field drops.
        // Anywhere else in a one-line field it's refused: a person can't type one there.
        if (typedEnter(el, a)) {
          const text = String(a.value).replace(/[\r\n]+$/, "");
          if (/[\r\n]/.test(text)) return { ok: false, code: "bad_step" };
          if (enterPays(el, true)) return { ok: false, code: "payment_step" };
          // Typed key by key, the field must end with the text approved, as one set of it would leave it; else nothing is typed.
          if (!typesWhole(el, text)) return { ok: false, code: "bad_step" };
          // A field the read saw Enter send nothing from has no submit hold: no submit may go while its step runs, from Enter or
          // from the page's own listeners on the keys (`quietHold`), and if the page changed as the text went in (it opened a
          // disabled button, or dropped a field) so that Enter would now send, nothing is pressed.
          const quiet = quietHold(el);
          try {
            typeInto(el, text);
            if (quiet && (quiet.stopped || enterTurnedOn(el))) return { ok: false, code: "form_mismatch" };
            // The text is in and the page's own listeners have run on it: the browser judges its Enter on the field as it stands
            // now, a message the page's script set on it (`setCustomValidity`) included, whether set when the page opened or as
            // the text went in. The check before the typing can't see that; one the browser stops is said, with nothing sent.
            if (el.form && enterSubmits(el.form, el) && !passesValidation(el.form, defaultButton(el.form), null)) {
              TYPED.set(el, stepValue(el, text, true));
              return { ok: false, code: "form_invalid" };
            }
            enter(el);
            // The page's own Enter listeners run inside the key: one that opened the button, or submitted the form itself, is
            // stopped above, and said here.
            if (quiet && (quiet.stopped || enterTurnedOn(el))) return { ok: false, code: "form_mismatch" };
          } finally {
            if (quiet) quiet.stop();
          }
        } else if (a.keys === true) {
          if (!typesWhole(el, String(a.value))) return { ok: false, code: "bad_step" };
          typeInto(el, String(a.value));
        } else setValue(el, String(a.value));
        // What the step typed, as the field's kind cleans it, not what the page's listeners left: a page that rewrote it isn't
        // the taf's (`actPinsHold`, `typedByTaf`).
        TYPED.set(el, typedEnter(el, a) ? stepValue(el, String(a.value).replace(/[\r\n]+$/, ""), true) : stepValue(el, String(a.value), a.keys === true));
        break;
      case "press": {
        if (!KEYS.has(a.value)) return { ok: false, code: "bad_step" };
        if (a.value === "Enter" && enterPays(el)) return { ok: false, code: "payment_step" };
        if (a.value === "Enter" && enterTurnedOn(el)) return { ok: false, code: "form_mismatch" };
        if (a.value === "Enter") {
          // As a typed Enter's: on a field the read saw Enter send nothing from, no submit goes while the key runs.
          const quiet = quietHold(el);
          try {
            enter(el);
            if (quiet && (quiet.stopped || enterTurnedOn(el))) return { ok: false, code: "form_mismatch" };
          } finally {
            if (quiet) quiet.stop();
          }
        } else key(el, a.value);
        break;
      }
      case "scroll":
        el.scrollIntoView({ block: "center" });
        break;
      case "select": {
        if (el.tagName !== "SELECT") return { ok: false, code: "bad_step" };
        const all = Array.from(el.options);
        let option = all.find((o) => clean(o.text, 100) === a.value || o.value === a.value);
        if (!option) {
          // An option as a read showed it, masked: chosen only when exactly one option reads that way.
          const label = labelOf(el);
          const shown = all.filter((o) => M.maskText(clean(o.text, 100), label) === a.value);
          if (shown.length === 1) option = shown[0];
        }
        if (!option) return { ok: false, code: "option_unknown" };
        // A choice the page disabled (or one in a disabled group) is never chosen, and no change is told (0.2.20).
        if (option.matches(":disabled")) return { ok: false, code: "disabled" };
        el.value = option.value;
        CHOSEN.set(el, choiceOf(el)); // what the step set, before the page's listeners run
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        break;
      }
      case "check":
        if (kind !== "checkbox" && kind !== "radio") return { ok: false, code: "bad_step" };
        // A radio is unchecked only by choosing another of its group: asking to uncheck a checked one would answer ok and change
        // nothing (0.2.20).
        if (kind === "radio" && a.value === "unchecked" && el.checked) return { ok: false, code: "bad_step" };
        {
          // What the step set, whatever the page's click listeners then do. A radio checked sets its whole group: it checked, the
          // rest not, so a radio the taf picked before in the group isn't held to its old pick.
          const on = a.value !== "unchecked";
          if (kind === "radio" && on) for (const r of radioGroup(el)) CHOSEN.set(r, r === el ? "checked" : "");
          else CHOSEN.set(el, on ? "checked" : "");
          if (el.checked !== on) press(el);
        }
        break;
      default:
        return { ok: false, code: "bad_step" };
    }
    return null;
  }

  // The owner's own input in the run's tab pauses the run: a real keystroke, click or touch (`isTrusted`), never ours. It says
  // what was typed into, never what was typed: a secret field (a password, card or code), a personal one (row 4's `personal`),
  // and the field's ref when a read named it, so a run that goes on by itself (runner.js `goOn`) waits instead, or never
  // touches that field (docs/chrome.md, "When you use its tab").
  let told = false;
  let lastTyped = null;
  // While the run's send fence is held after an act (runner.js `keepOrLift`), and when the person last pressed, clicked or typed.
  let fenceHeld = false;
  let personAt = -Infinity;
  function typedInto(e) {
    if (e.type !== "keydown" && e.type !== "paste") return null;
    const el = e.composedPath()[0];
    return el && el.nodeType === 1 && (/^(input|textarea|select)$/.test(el.localName) || el.isContentEditable) ? el : null;
  }
  function ownerInput(e) {
    if (!e.isTrusted) return;
    // A press on the floating bar is the person answering the run, not using the page: its buttons say so themselves.
    if (e.composedPath().some(ourBar)) return;
    personAt = performance.now();
    const el = typedInto(e);
    // What the person typed into, or pressed on (a box, a radio, a select or a label), is theirs now: no step's pin holds it.
    if (el) unpin(el);
    else if (e.type === "pointerdown") {
      const at = e.composedPath()[0];
      const hit = at && at.nodeType === 1 ? at.closest("input, select, textarea, label") : null;
      unpin(hit && hit.tagName === "LABEL" ? hit.control : hit);
    }
    const info = {};
    if (el) {
      if (secretField(el)) info.secret = true;
      if (personalField(el)) info.personal = true;
      const had = named.get(el);
      if (had && had.ref[0] === "f") info.field = had.ref;
    }
    // When it was, as Chrome times the sends it stops: a send the held fence stopped from then on is theirs, never the act's.
    info.at = performance.timeOrigin + e.timeStamp;
    // Each new field typed into is told at once, so none is missed; the rest at most every 2 s. Under a held fence, every input
    // is told at once: it's what lifts the fence.
    if (told && !fenceHeld && (!el || el === lastTyped)) return;
    told = true;
    if (el) lastTyped = el;
    try {
      chrome.runtime.sendMessage({ type: "owner_input", ...info });
    } catch {
      // the extension is reloading: nothing to tell
    }
    setTimeout(() => (told = false), 2000);
  }
  // Never `input` or `change`: Chrome marks those trusted when the taf's own fill, check or select causes them, so the taf would
  // pause itself. A person's typing comes as `keydown` (or `paste`), and says which field.
  for (const type of ["keydown", "pointerdown", "wheel", "paste"]) addEventListener(type, ownerInput, { capture: true, passive: true });
  // While the taf aims at an act (`aim`, until the act spends it), the person's pointer moving more than MOVE_PX from where it
  // first moved pauses the run: they've reached for the page as it's about to act. Outside an aim, a hand resting on the
  // mouse never pauses a run. Only a trusted move counts: the taf's own acts are synthetic, so they never pause themselves.
  // A move only pauses (`move`, runner.js `ownerInput`). It isn't the person acting on the page, so it never does what their
  // key, press, wheel or paste does: it doesn't lift the held fence or claim its stopped sends (no `at`), and it doesn't mark
  // a submit right after it as theirs (`personAt`). A hand resting on the mouse as the taf's act fires never lifts the fence
  // for the send that act makes. Told once an aim.
  const MOVE_PX = 16;
  let movedFrom = null;
  let moveTold = false;
  addEventListener(
    "pointermove",
    (e) => {
      if (!aimed || moveTold || !e.isTrusted || e.composedPath().some(ourBar)) return;
      if (!movedFrom) {
        movedFrom = { x: e.clientX, y: e.clientY };
        return;
      }
      if (Math.hypot(e.clientX - movedFrom.x, e.clientY - movedFrom.y) <= MOVE_PX) return;
      moveTold = true;
      try {
        chrome.runtime.sendMessage({ type: "owner_input", move: true });
      } catch {
        // the extension is reloading: nothing to tell
      }
    },
    { capture: true, passive: true },
  );

  // The person's own submit under a held fence (their Enter in a form, or their click on its button, as their key or press
  // says, within a second of it) would meet the fence before their touch reaches the worker, and be stopped. It waits here
  // instead: not sent, and no page listener told, until the worker has lifted the fence; then the form is submitted again
  // with their button, page listeners and all. A submit with no input of theirs just before it (the page's own script, a
  // taf's act) is left to the fence. Chrome marks every submit trusted, whoever started it, so only their key or press says.
  addEventListener(
    "submit",
    (e) => {
      if (!fenceHeld || !e.isTrusted || performance.now() - personAt > 1000) return;
      const form = e.target;
      if (!form || form.localName !== "form") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      fenceHeld = false;
      const by = e.submitter && e.submitter.form === form ? e.submitter : undefined;
      const again = () => {
        try {
          form.requestSubmit(by);
        } catch {
          form.requestSubmit();
        }
      };
      try {
        chrome.runtime.sendMessage({ type: "owner_input", held: true, at: performance.timeOrigin + e.timeStamp }, () => again());
      } catch {
        again();
      }
    },
    { capture: true },
  );
  /** The worker says whether the run's fence is held on this tab (runner.js `keepOrLift`, `dropHeld`). */
  function setHeld(on) {
    fenceHeld = on === true;
    return fenceHeld;
  }

  // The floating bar is bar.js's own element (docs/chrome.md, "While a taf works"): looked through, and a press on it isn't
  // the person using the page. Known by identity (bar.js holds it in this isolated world), never by its name: a page can make
  // an element of that name, and it's then the page's, which pauses the run and blocks an act as any element does.
  const ourBar = (node) => !!(root.TafsBar && root.TafsBar.isOurs(node));
  // The signs (signs.js) the same way: the glow and the pointer let every pointer through, and are never what's on top.
  const ours = (node) => ourBar(node) || !!(root.TafsSigns && root.TafsSigns.isOurs(node));

  // Dialogs the page raised (alert, confirm, prompt), reported by dialogs.js from the page's world under this tab's token.
  // None blocks: confirm answers no, prompt answers nothing. A read reports the last one; an act after one is refused.
  let listening = false;
  function listen(token) {
    if (listening || typeof token !== "string" || token.length < 16) return;
    listening = true;
    document.addEventListener("tafs-dialog-" + token, (e) => {
      const d = e.detail || {};
      dialog = { kind: clean(d.kind, 20), text: M.maskText(clean(d.text, 500)) };
    });
  }
  // The boxes put over secret fields while a screenshot is taken (docs/chrome.md, "Screenshots of a run's acts").
  let shotBoxes = [];
  // Set when a cap stopped the search for secrets: the covers can't be said to be complete, so nothing is pictured.
  let shotIncomplete = false;

  /** The document and every open shadow root in it: a field or a text inside one is on the page, and a plain query on the
   * document does not reach it. A closed shadow root can't be seen from the page; the picture's covers can't reach it. */
  const MAX_ROOTS = 200;
  function roots() {
    const out = [document];
    for (let i = 0; i < out.length; i++) {
      for (const el of out[i].querySelectorAll("*")) {
        if (!el.shadowRoot) continue;
        // Past the cap the rest aren't looked at, and then the picture can't say every secret is covered.
        if (out.length >= MAX_ROOTS) {
          shotIncomplete = true;
          return out;
        }
        watchPasswords(el.shadowRoot);
        out.push(el.shadowRoot);
      }
    }
    return out;
  }

  /** Every visible frame or embedded object: a picture shows whatever is inside one, and the page's script can't read what
   * a frame from another site holds (a login widget, a bank's form), so each is covered whole. */
  function frameRects() {
    const rects = [];
    for (const root of roots()) {
      for (const el of root.querySelectorAll("iframe, frame, embed, object")) {
        if (!visible(el)) continue;
        for (const r of el.getClientRects()) if (r.width > 0 && r.height > 0) rects.push(r);
      }
    }
    return rects;
  }

  /** Every field whose value a picture must not show: a password, card or one-time-code field, and a text field whose value
   * is a secret by its shape (a key, a card number). The same rules as a read's. */
  /**
   * The fields an act's picture covers: passwords, cards, codes, and any field whose value the masking would change. A field
   * Chrome autofilled too, always; and with `coverFields` (after a hand-over, at the page the person filled), every field.
   */
  function secretFields(opts) {
    const coverFields = !!(opts && opts.coverFields);
    const out = [];
    const all = [];
    for (const root of roots()) all.push(...root.querySelectorAll("input, textarea, select"));
    for (const el of all) {
      if (el.tagName === "INPUT" && FIELD_SKIP.has((el.getAttribute("type") || "").toLowerCase())) continue;
      if (!visible(el)) continue;
      const kind = kindOf(el);
      const value = el.tagName === "SELECT" ? "" : String(el.value || "");
      if (kind === "password" || kind === "card" || kind === "code" || (value && M.maskText(value) !== value) || coverFields || autofilled(el) || holdsSealed(el)) out.push(el);
    }
    return out;
  }

  /** The editable regions an act's picture covers after a hand-over (`contenteditable`, `role=textbox`), in every root. */
  function editableRects() {
    const out = [];
    for (const root of roots()) {
      for (const el of root.querySelectorAll(EDITORS)) {
        if (visible(el)) out.push(el.getBoundingClientRect());
      }
    }
    return out;
  }

  /**
   * Puts an opaque box over each secret field, and says whether every one is covered: `{ok, masked}`. `ok` is false when a
   * field's middle shows something that isn't its box (the picture would show the field), and then nothing is captured.
   */
  const MAX_TEXT_NODES = 6000;

  /** The page rectangles of the text in visible text nodes that looks like a card number or a key (`TafsMask.secretSpans`). */
  function secretTextRects() {
    const rects = [];
    let seen = 0;
    for (const root of roots()) {
      const walker = document.createTreeWalker(root === document ? document.body || document.documentElement : root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (seen >= MAX_TEXT_NODES) {
          shotIncomplete = true;
          return rects;
        }
        seen++;
        const text = node.nodeValue || "";
        const sealed = sealedSpans(text);
        if (text.length < 13 && !sealed.length) continue;
        const parent = node.parentElement;
        if (!parent || /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA)$/.test(parent.tagName) || !visible(parent)) continue;
        for (const [start, end] of [...(text.length < 13 ? [] : M.secretSpans(text)), ...sealed]) {
          const range = document.createRange();
          range.setStart(node, start);
          range.setEnd(node, end);
          for (const r of range.getClientRects()) if (r.width > 0 && r.height > 0) rects.push(r);
        }
      }
    }
    return rects;
  }

  function addShotBox(r) {
    const box = document.createElement("div");
    box.setAttribute("data-tafs-shot-mask", "");
    box.style.cssText = `position:fixed;left:${r.left - 2}px;top:${r.top - 2}px;width:${r.width + 4}px;height:${r.height + 4}px;background:#000;z-index:2147483647;margin:0;padding:0;border:0;`;
    document.documentElement.append(box);
    shotBoxes.push(box);
  }

  /**
   * Puts an opaque box over each secret field and each run of text that looks like a card number or a key, and says whether
   * every one is covered: `{ok, masked}`. `ok` is false when the middle of a covered spot shows something that isn't its box
   * (the picture would show it), and then nothing is captured.
   */
  /** What an act's picture covers ([fields] the secret ones, `secretFields`), as the page's rects now. */
  function shotRects(opts, fields = secretFields(opts)) {
    return [...fields.map((el) => el.getBoundingClientRect()), ...(opts && opts.coverFields ? editableRects() : []), ...secretTextRects(), ...frameRects()];
  }

  const coverBox = (r) => ({ x: r.left, y: r.top, w: r.width, h: r.height });

  /**
   * The covers' boxes measured again, after the capture and before they come off: `{boxes, cssWidth}`. A box that moved means
   * the picture may not have it where it was painted, and shot.js keeps no picture.
   */
  function shotCovers(opts) {
    return { boxes: shotRects(opts).map(coverBox), cssWidth: innerWidth };
  }

  function maskForShot(opts) {
    unmaskShot();
    // The signs (signs.js) aren't in the picture.
    if (root.TafsSigns) root.TafsSigns.forShot(true);
    shotIncomplete = false;
    const fields = secretFields(opts);
    // A page with a one-time-code field to fill may be an authenticator's setup, whose QR code and seed are the second
    // factor and look like nothing the covers know: no picture of it.
    if (fields.some((el) => kindOf(el) === "code")) return { ok: false, masked: 0, why: "code" };
    const rects = shotRects(opts, fields);
    for (const r of rects) addShotBox(r);
    let ok = !shotIncomplete;
    for (const r of rects) {
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      // A spot scrolled out of the picture isn't in it.
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
      const top = document.elementFromPoint(x, y);
      if (!top || !top.hasAttribute("data-tafs-shot-mask")) ok = false;
    }
    // The answer waits for the covers to be painted: a capture right after a change to the page can take the frame before it,
    // the fields still showing. Two frames, so the one with the covers is on screen; a tab that paints none (hidden, never
    // captured) answers after 150 ms.
    // The boxes go back with the answer, in CSS pixels with the viewport's width: they're also painted onto the picture
    // (shot.js), so a frame captured before the covers were drawn still has them, and measured again after the capture.
    const out = { ok, masked: rects.length, boxes: rects.map(coverBox), cssWidth: innerWidth };
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve(out);
        }
      };
      requestAnimationFrame(() => requestAnimationFrame(finish));
      setTimeout(finish, 150);
    });
  }

  /** Takes the boxes away again. Safe to call twice. */
  function unmaskShot() {
    if (root.TafsSigns) root.TafsSigns.forShot(false);
    for (const box of shotBoxes) box.remove();
    shotBoxes = [];
    for (const stray of document.querySelectorAll("[data-tafs-shot-mask]")) stray.remove();
    return true;
  }

  // ---- The look (docs/chrome.md, "The look"; vectors/page-look.json): the facts its stops are decided on, and the boxes the
  // picture covers. Nothing is drawn in the page: the boxes are painted onto the image (shot.js), measured here before the capture
  // and again after it, so a box that moved means no picture.
  const LOOK_SKIP = new Set(["hidden", "submit", "button", "image", "reset", "file"]);
  const LOOK_MAX_TEXT = 6000;
  let lookCovers = [];

  /** A field or frame the browser draws: in the layout with a box. One with visibility: hidden still counts. */
  function drawn(el) {
    if (!el.isConnected || getComputedStyle(el).display === "none") return false;
    return Array.from(el.getClientRects()).some((r) => r.width > 0 && r.height > 0);
  }

  /** `doc` and every shadow root in it, open or closed (chrome.dom reads a closed one); null past the cap. */
  function lookRoots(doc) {
    const out = [doc];
    const dom = globalThis.chrome && globalThis.chrome.dom;
    for (let i = 0; i < out.length; i++) {
      for (const el of out[i].querySelectorAll("*")) {
        let sr = el.shadowRoot;
        if (!sr && dom && typeof dom.openOrClosedShadowRoot === "function") {
          try {
            sr = dom.openOrClosedShadowRoot(el);
          } catch {
            sr = null;
          }
        }
        if (!sr) continue;
        if (out.length >= MAX_ROOTS) return null;
        out.push(sr);
      }
    }
    return out;
  }

  function lookAttrs(el) {
    const type = (el.getAttribute("type") || (el.tagName === "INPUT" ? "text" : el.tagName.toLowerCase())).toLowerCase();
    if (type === "password") SEEN_PASSWORD.add(el);
    return {
      type, autocomplete: el.getAttribute("autocomplete"), name: el.getAttribute("name"), id: el.getAttribute("id"),
      "aria-label": el.getAttribute("aria-label"), placeholder: el.getAttribute("placeholder"), "data-elements": el.getAttribute("data-elements"),
      labels: el.labels, was_password: SEEN_PASSWORD.has(el),
    };
  }

  /**
   * Where a frame's document starts in the tab's viewport: each frame of `chain` (the outermost first) moves it by the frame's
   * box in its own parent, its border and its padding (a frame's document starts at its content box). Read when asked, never
   * kept, so a frame that moved since (the page scrolled) is measured where it is now. Null when a frame of the chain is gone.
   */
  function frameOffset(chain) {
    let dx = 0;
    let dy = 0;
    for (const f of chain) {
      if (!f.isConnected) return null;
      const b = f.getBoundingClientRect();
      const cs = f.ownerDocument.defaultView.getComputedStyle(f);
      dx += b.left + f.clientLeft + (parseFloat(cs.paddingLeft) || 0);
      dy += b.top + f.clientTop + (parseFloat(cs.paddingTop) || 0);
    }
    return { dx, dy };
  }

  /** A box in the tab's viewport, in CSS pixels: `el`'s border box moved by the frames it sits in (`chain`), as they are now. */
  function boxOf({ el, chain }) {
    if (!el.isConnected) return null;
    const at = frameOffset(chain);
    if (!at) return null;
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return null;
    return { x: r.left + at.dx, y: r.top + at.dy, w: r.width, h: r.height };
  }

  /**
   * What a look's stops read (vectors/page-look.json `pages`): whether the page has loaded, takes a payment (a checkout, a control
   * that places an order, a payment frame, a card field), shows a code field or secret text, and the boxes a picture covers (every
   * drawn password field and every frame of another origin), in the tab's viewport. Fields and text are read in the page, in every
   * shadow root, open or closed, and in every frame of the page's own origin; a frame of another origin is never read inside.
   * A field Chrome autofilled is covered in every look. With `coverFields` (a look after a hand-over, at the address the person
   * filled), every editable the person could have filled is covered: each drawn field, and each editable region.
   */
  function lookFacts(opts) {
    const coverFields = !!(opts && opts.coverFields);
    lookCovers = [];
    const fields = [];
    const frames = [];
    const texts = [];
    let complete = true;
    let seen = 0;
    const docs = [{ doc: document, chain: [] }];
    for (let d = 0; d < docs.length && complete; d++) {
      const { doc, chain } = docs[d];
      const rs = lookRoots(doc);
      if (!rs) {
        complete = false;
        break;
      }
      for (const r of rs) {
        for (const el of r.querySelectorAll("input, select, textarea")) {
          const type = (el.getAttribute("type") || "").toLowerCase();
          if (el.tagName === "INPUT" && LOOK_SKIP.has(type)) continue;
          if (!drawn(el)) continue;
          const kind = M.fieldKind(lookAttrs(el));
          fields.push(sealedNow(el) ? { kind, sealed: true } : { kind });
          const showsSealed = holdsSealed(el);
          if (kind === "password" || coverFields || autofilled(el) || showsSealed) lookCovers.push({ el, chain });
          if (kind !== "password" && el.tagName !== "SELECT" && el.value && !sealedNow(el) && !showsSealed) texts.push(String(el.value));
        }
        if (coverFields) {
          for (const el of r.querySelectorAll(EDITORS)) {
            if (drawn(el)) lookCovers.push({ el, chain });
          }
        }
        for (const el of r.querySelectorAll("iframe, frame, embed, object")) {
          if (!drawn(el)) continue;
          const src = String(el.src || el.data || el.getAttribute("src") || el.getAttribute("data") || "");
          const frame = { src, name: String(el.getAttribute("name") || ""), title: String(el.getAttribute("title") || "") };
          let inner = null;
          try {
            inner = el.contentDocument;
          } catch {
            inner = null;
          }
          const sameOrigin = !!inner && (el.tagName === "IFRAME" || el.tagName === "FRAME");
          frames.push({ ...frame, same_origin: sameOrigin, payment: M.paymentFrame(frame) });
          if (sameOrigin) docs.push({ doc: inner, chain: [...chain, el] });
          else lookCovers.push({ el, chain });
        }
        const body = r === doc ? doc.body || doc.documentElement : r;
        if (!body) continue;
        const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (++seen > LOOK_MAX_TEXT) {
            complete = false;
            break;
          }
          const parent = node.parentElement;
          if (!parent || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(parent.tagName)) continue;
          const t = node.nodeValue || "";
          // Text that shows a value the phone filled: covered in the picture, and not read for the text check.
          if (sealedSpans(t).length) {
            if (drawn(parent)) lookCovers.push({ el: parent, chain });
            continue;
          }
          if (t.trim()) texts.push(t);
        }
      }
    }
    // Text joined across elements both ways: a number split over two elements is found joined, and two words aren't run together
    // where a space stood between them.
    const textSecret = M.secretInText(texts.join(" ")) || M.secretInText(texts.join(""));
    let placesOrderNow = false;
    for (const el of document.querySelectorAll(CONTROLS)) {
      if (!visible(el)) continue;
      const submits = formSubmits(el);
      if (placesOrder(el, submits)) {
        placesOrderNow = true;
        break;
      }
    }
    const boxes = lookCovers.map(boxOf);
    return {
      url: location.href,
      loaded: document.readyState === "complete",
      checkout: !!checkoutOf(),
      places_order: placesOrderNow,
      fields,
      frames,
      text_secret: textSecret,
      measured: complete && boxes.every(Boolean),
      boxes: boxes.filter(Boolean),
      width: innerWidth,
      height: innerHeight,
    };
  }

  /** The look's boxes measured again, after the capture: null when one is gone or has no box. */
  function lookMeasure() {
    const boxes = lookCovers.map(boxOf);
    return boxes.every(Boolean) ? { boxes, width: innerWidth, height: innerHeight, url: location.href } : null;
  }

  let outlineTimer = null;
  // Where the pointer was put before an act (`aim`): the ref, its read, the element and the middle the pointer went to.
  let aimed = null;

  /** The element a ref names in read `readId`, as an act finds it, or why not. */
  /**
   * A look at `ref`, a field, control or link of the latest read (planque sends no read id with a look): brings it into view, as an
   * act would, so the picture shows it. Its code when it's gone is the act's own (`page_changed`, `ref_unknown`).
   */
  function lookAt(ref) {
    const found = elementOf(ref, current && current.read_id);
    if (!found.el) return { ok: false, code: found.code };
    found.el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    return { ok: true };
  }

  function elementOf(ref, readId) {
    if (!current || current.read_id !== readId || current.href !== location.href) return { code: "page_changed" };
    const el = refs.get(ref);
    if (!el || !el.isConnected || prints.get(ref) !== printOf(el) || !visible(el)) return { code: "ref_unknown" };
    return { el };
  }

  function middleOf(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  /** Whether `el` is the element the pointer went to, still where it went (within 2 px). */
  function sameSpot(pointed, el) {
    if (pointed.el !== el) return false;
    const m = middleOf(el);
    const p = root.TafsSigns && root.TafsSigns.pointerAt();
    const near = (a, b) => Math.abs(a.x - b.x) <= 2 && Math.abs(a.y - b.y) <= 2;
    return near(m, pointed) && (!p || near(m, p));
  }

  /**
   * "Show me" for a hand-over: draws an outline round the field or button `ref` names in read `readId`, and nothing else. It
   * never scrolls, focuses or clicks (the outline lets every pointer through), and goes after a few seconds or when asked. It's
   * drawn in the signs' closed layer (signs.js): nothing of it is in the page's own elements.
   */
  function outline(ref, readId) {
    unoutline();
    const found = elementOf(ref, readId);
    if (!found.el) return { ok: false, code: found.code };
    if (!root.TafsSigns) return { ok: false, code: "page_unresponsive" };
    root.TafsSigns.ring(found.el.getBoundingClientRect());
    outlineTimer = setTimeout(unoutline, 8000);
    return { ok: true };
  }

  /**
   * Before an act: brings the element `ref` names into view (as the act itself would), outlines it, and moves the pointer to its
   * middle with `words` ("Clicking"). The act then checks it lands on that same element, still there (`sameSpot`).
   */
  function aim(ref, readId, words) {
    unoutline();
    aimed = null;
    const found = elementOf(ref, readId);
    if (!found.el) return { ok: false, code: found.code };
    if (!root.TafsSigns) return { ok: false, code: "page_unresponsive" };
    found.el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    const r = found.el.getBoundingClientRect();
    root.TafsSigns.ring(r);
    root.TafsSigns.point(r, words);
    aimed = { ref, readId, el: found.el, ...middleOf(found.el) };
    movedFrom = null;
    moveTold = false;
    return { ok: true };
  }

  function unoutline() {
    clearTimeout(outlineTimer);
    if (root.TafsSigns) root.TafsSigns.unring();
    // An outline an older build drew in the page itself.
    for (const stray of document.querySelectorAll("[data-tafs-outline]")) stray.remove();
    return true;
  }

  // ---- The structured read (docs/chrome.md, "The structured read"): the page as a tree of {ref, role, name}, by elements,
  // and the view acts a read allows. Its refs are paths, so they live in their own map, apart from the text read's.

  const TREE_DEFAULT = 200;
  const TREE_MAX = 400;
  const TREE_SUBTREE_MAX = 1000;
  const TREE_MAX_BYTES = 64000;
  const NAME_MAX = 300;
  const FIND_MAX = 20;

  let treeRefs = new Map(); // the latest tree read's targets: ref → element
  let treePrints = new Map();
  let treeCurrent = null; // {read_id, href}

  /** Roles a field has: these give their label as their name, never their value. */
  const FIELD_ROLES = new Set(["textbox", "searchbox", "combobox", "listbox", "spinbutton", "slider"]);
  /** Roles named by their content (a link's words, a heading's text): their text isn't given again as children. */
  const NAME_FROM_CONTENT = new Set(["link", "button", "heading", "option", "menuitem", "menuitemradio", "menuitemcheckbox",
    "tab", "cell", "columnheader", "rowheader", "checkbox", "radio", "switch"]);
  /** Roles given as nodes; any other element (a div, a span) is see-through, and its children take its place. */
  const KEPT = new Set([...FIELD_ROLES, ...NAME_FROM_CONTENT, "img", "list", "listitem", "article", "navigation", "main",
    "region", "form", "search", "dialog", "alertdialog", "table", "row", "menu", "menubar", "group", "radiogroup", "tablist",
    "banner", "contentinfo", "complementary"]);
  const SKIPPED = "script, style, noscript, template, head, link, meta";

  /** The element's ARIA role: its own `role`'s first word, else the one its tag implies; "" for none. */
  function roleOf(el) {
    const own = (el.getAttribute("role") || "").trim().split(/\s+/)[0].toLowerCase();
    if (own && own !== "presentation" && own !== "none" && own !== "generic") return own;
    const tag = el.localName;
    if (tag === "a") return el.hasAttribute("href") ? "link" : "";
    if (/^h[1-6]$/.test(tag)) return "heading";
    if (tag === "input") {
      const type = (el.getAttribute("type") || "text").toLowerCase();
      const roles = { checkbox: "checkbox", radio: "radio", search: "searchbox", range: "slider", number: "spinbutton",
        button: "button", submit: "button", reset: "button", image: "button", hidden: "", file: "button" };
      return type in roles ? roles[type] : "textbox";
    }
    if (el.isContentEditable && el.hasAttribute("contenteditable")) return "textbox";
    const named = el.hasAttribute("aria-label") || el.hasAttribute("aria-labelledby");
    const roles = { button: "button", select: el.multiple || el.size > 1 ? "listbox" : "combobox", option: "option",
      textarea: "textbox", img: el.getAttribute("alt") === "" ? "" : "img", ul: "list", ol: "list", li: "listitem",
      nav: "navigation", main: "main", article: "article", form: named ? "form" : "", dialog: "dialog", table: "table",
      tr: "row", td: "cell", th: "columnheader", section: named ? "region" : "", search: "search", menu: "list",
      header: "", footer: "", aside: "complementary" };
    return roles[tag] || "";
  }

  /** A field, in the sense that its value is never read. */
  function isField(el, role) {
    return FIELD_ROLES.has(role) || el.isContentEditable || /^(input|textarea|select)$/.test(el.localName);
  }

  /** A field that isn't given at all: a password, a card or a one-time code. */
  function secretField(el) {
    return /^(input|textarea)$/.test(el.localName) && ["password", "card", "code"].includes(kindOf(el));
  }

  function hiddenEl(el) {
    if (el.hidden || el.getAttribute("aria-hidden") === "true") return true;
    const style = getComputedStyle(el);
    return style.display === "none" || style.visibility === "hidden";
  }

  /** An element's children as the page shows them: its open shadow root's, a slot's assigned nodes, else its own. */
  function composedChildren(el) {
    if (el.shadowRoot) return Array.from(el.shadowRoot.childNodes);
    if (el.localName === "slot") {
      const given = el.assignedNodes({ flatten: true });
      return given.length ? given : Array.from(el.childNodes);
    }
    return Array.from(el.childNodes);
  }

  function elementChildren(el) {
    return composedChildren(el).filter((n) => n.nodeType === Node.ELEMENT_NODE);
  }

  /** Text of `node` as a name, skipping every field (AccName's embedded-control step is never taken), hidden elements and
   * scripts. */
  function textForName(node, depth = 0) {
    if (depth > 40) return "";
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const el = node;
    if (el.matches(SKIPPED + ", input, textarea, select") || el.isContentEditable || hiddenEl(el)) return " ";
    if (el.localName === "img") return " " + (el.getAttribute("alt") || "") + " ";
    let out = "";
    for (const k of composedChildren(el)) out += textForName(k, depth + 1);
    return el.localName === "br" || getComputedStyle(el).display !== "inline" ? " " + out + " " : out;
  }

  function labelsText(el) {
    return el.labels && el.labels.length ? Array.from(el.labels).slice(0, M.LABELS.most).map((l) => textForName(l)).join(" ") : "";
  }

  /** The accessible name, never holding a field's value, masked and at most 300 characters. */
  function nameOf(el, role) {
    let name = "";
    const by = el.getAttribute("aria-labelledby");
    if (by) {
      const at = el.getRootNode();
      name = by.split(/\s+/).map((id) => (at.getElementById && at.getElementById(id)) || document.getElementById(id))
        .filter(Boolean).map((n) => textForName(n)).join(" ");
    }
    if (!clean(name)) name = el.getAttribute("aria-label") || "";
    if (!clean(name) && (isField(el, role) || role === "checkbox" || role === "radio")) name = labelsText(el);
    if (!clean(name) && isField(el, role)) name = el.getAttribute("placeholder") || "";
    if (!clean(name) && role === "img") name = el.getAttribute("alt") || "";
    if (!clean(name) && el.localName === "input" && /^(submit|button|reset)$/.test(el.type)) name = el.value || "";
    if (!clean(name) && NAME_FROM_CONTENT.has(role)) name = textForName(el);
    if (!clean(name)) name = el.getAttribute("title") || "";
    return M.maskText(clean(name, NAME_MAX));
  }

  /** A ref from the node's place: "e" and its path of element indices from the body, through open shadow roots. */
  function pathRef(path) {
    return "e" + path.join(".");
  }

  /** The element a path ref names on the page as it is now, or null. */
  function elementAt(ref) {
    if (typeof ref !== "string" || !/^e(\d+(\.\d+)*)?$/.test(ref) || !document.body) return null; // a text run's ref isn't one
    let el = document.body;
    for (const i of ref === "e" ? [] : ref.slice(1).split(".").map(Number)) {
      el = elementChildren(el)[i];
      if (!el) return null;
    }
    return el;
  }

  /** The path of `el` from the body, through the composed tree, or null when it isn't under the body. */
  function pathOf(el) {
    const path = [];
    let node = el;
    while (node && node !== document.body) {
      let parent = node.assignedSlot || node.parentNode;
      if (parent instanceof ShadowRoot) parent = parent.host;
      if (!parent) return null;
      const i = elementChildren(parent).indexOf(node);
      if (i < 0) return null;
      path.unshift(i);
      node = parent;
    }
    return node === document.body ? path : null;
  }

  // The words that refuse a view act (vectors/browser-read.json `refused_words`, the same list planque runs), lower case.
  // They only ever refuse: what makes a click a view is what it does while it runs (runner.js `view`), never its words.
  const REFUSED_WORDS = {
    en: ["buy", "add to cart", "add to basket", "checkout", "pay", "order", "subscribe", "sign up", "sign in", "log in", "log out", "delete", "remove", "confirm", "accept"],
    de: ["kaufen", "in den warenkorb", "zur kasse", "bezahlen", "bestellen", "abonnieren", "registrieren", "anmelden", "abmelden", "löschen", "entfernen", "bestätigen", "akzeptieren"],
    fr: ["acheter", "ajouter au panier", "commander", "payer", "s'abonner", "s'inscrire", "se connecter", "se déconnecter", "supprimer", "confirmer", "accepter"],
    es: ["comprar", "añadir al carrito", "pagar", "pedido", "suscribirse", "registrarse", "iniciar sesión", "cerrar sesión", "eliminar", "confirmar", "aceptar"],
    ja: ["カートに入れる", "購入", "購入する", "注文", "レジに進む", "支払", "ログイン", "ログアウト", "登録", "削除", "同意"],
  };
  const escapeRe = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  /** A word list as one test: a whole word in scripts written with spaces, anywhere in those written without. */
  function wordTest(lists) {
    const words = Object.values(lists).flat();
    const spaced = words.filter((w) => /^[\p{L}\s'’-]+$/u.test(w) && /\p{Script=Latin}/u.test(w));
    const unspaced = words.filter((w) => !spaced.includes(w));
    const re = new RegExp("(^|[^\\p{L}])(" + spaced.map(escapeRe).join("|") + ")(?=$|[^\\p{L}])", "u");
    return (text) => {
      const t = String(text || "").toLowerCase().replace(/’/g, "'");
      return re.test(t) || unspaced.some((w) => t.includes(w));
    };
  }
  const refusedIn = wordTest(REFUSED_WORDS);
  // Words that send or book, beside the refused ones: a control named by one submits (vectors/browser-acts.json
  // `submit_words`). Only a control's `submits` mark reads them; a view act's refusals keep `REFUSED_WORDS`.
  const SUBMIT_WORDS = {
    en: ["send", "submit", "book", "book now", "reserve", "apply", "post", "publish", "share", "save"],
    de: ["senden", "absenden", "abschicken", "buchen", "reservieren", "bewerben", "veröffentlichen", "teilen", "speichern"],
    fr: ["envoyer", "soumettre", "réserver", "postuler", "publier", "partager", "enregistrer"],
    es: ["enviar", "reservar", "solicitar", "publicar", "compartir", "guardar"],
    ja: ["送信", "予約", "応募", "投稿", "公開", "共有", "保存"],
  };
  const hasSubmitWord = wordTest(SUBMIT_WORDS);
  /** Whether a control named `text` submits by its own words: a refused word, or one that sends or books. */
  function submitsByName(text) {
    return refusedIn(text) || hasSubmitWord(text);
  }

  /** The text a target sits in: its own list item, tile or article. */
  function nearbyText(el) {
    const tile = el.closest("li, article, [role=listitem], [role=article]");
    return tile ? clean(textForName(tile), 2000) : "";
  }

  /** A form, or a role=form or search landmark, the element is in. */
  function formOf(el) {
    return el.form || el.closest("form, [role=form], [role=search]");
  }

  /** A typed field in the form: text, email, tel, password, search, url, number, a textarea or anything editable. */
  function typedForm(form) {
    for (const f of form.querySelectorAll("input, textarea, [contenteditable]")) {
      if (f.localName === "textarea" || f.isContentEditable) return true;
      if (f.localName === "input" && !["hidden", "checkbox", "radio", "submit", "button", "reset", "image", "range", "color", "file"].includes((f.getAttribute("type") || "text").toLowerCase())) return true;
    }
    return false;
  }

  /** A form of a refused kind: sign-in, sign-up, address, cart or checkout, by its or its landmark's name and its fields. */
  function refusedForm(form) {
    const land = form.closest("[aria-label], [aria-labelledby]");
    const named = [form, land].filter(Boolean).map((f) => nameOf(f, "form")).join(" ");
    if (refusedIn(named) || /(address|adresse|dirección|direccion|住所|shipping|lieferung|livraison|envío|cart|warenkorb|panier|carrito|カート)/i.test(named)) return true;
    for (const f of form.querySelectorAll("input, select, textarea")) {
      const auto = (f.getAttribute("autocomplete") || "").toLowerCase();
      if ((f.getAttribute("type") || "").toLowerCase() === "password" || /(^|\s)(username|email|street-address|postal-code|cc-[a-z-]+)(\s|$)/.test(auto)) return true;
    }
    return false;
  }

  /** Words in an address's path that mean a cart or checkout (vectors/browser-read.json `cart_paths`, as the runner's). */
  const CART_PATHS = ["cart", "basket", "checkout", "warenkorb", "kasse", "panier", "carrito", "cesta", "カート"];
  function cartPath(url) {
    let path = "";
    try {
      path = decodeURIComponent(new URL(url, location.href).pathname).toLowerCase();
    } catch {
      return false;
    }
    return CART_PATHS.some((w) => (/^[a-z]+$/.test(w) ? new RegExp("(^|[^a-z])" + w + "($|[^a-z])").test(path) : path.includes(w)));
  }

  /** Whether a choice's options may be the person's own (saved addresses, cards), so a read gives none: in a form of a refused
   * kind, or anywhere on a page that pays or whose address is a cart or checkout. */
  function privateChoices(el) {
    const form = formOf(el);
    if (form && refusedForm(form)) return true;
    // The page counts too, form or not: a plain form on a checkout's address is still a checkout.
    return paymentFrame() || cartPath(location.href);
  }

  /** The consent banner `el` sits in: the nearest dialog or box around it named for cookies or consent, or null. */
  function consentBox(el) {
    const SEL = "[role=dialog], [role=alertdialog], dialog, [aria-modal=true], [id], [class]";
    for (let box = el.closest(SEL); box; box = box.parentElement && box.parentElement.closest(SEL)) {
      const named = [box.getAttribute("aria-label"), box.id, typeof box.className === "string" ? box.className : ""].join(" ");
      if (/(cookie|consent|gdpr|privacy|datenschutz|confidentialit|privacidad|クッキー)/i.test(named)) return box;
    }
    return null;
  }

  /**
   * The consent wall an act on `el` runs into (docs/chrome.md, "A consent wall"): the banner `el` sits in, or else the banner on
   * top of `el` at its centre, which is where the act would land. `{name}`, the banner's own name as the page gives it (masked,
   * at most 80 characters, "" when it gives none), or null. A banner's buttons are the person's choice, never a taf's, and an
   * act under one would land on the banner: either way the act is refused and the person is handed the page.
   */
  function consentWall(el, covered) {
    let box = consentBox(el);
    if (!box && covered) {
      const { on, hit } = topAt(el);
      if (!on && hit) box = consentBox(hit);
    }
    return box ? { name: wallName(box) } : null;
  }

  /**
   * A banner's name, masked: its label, or what labels it, else the label of the dialog inside it (a banner's backdrop holds
   * one), else its first heading's words; "" when it has none.
   */
  function wallName(box) {
    const labelOf = (n) => {
      let name = n.getAttribute("aria-label") || "";
      const by = n.getAttribute("aria-labelledby");
      if (!clean(name) && by) {
        name = by.split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map((t) => t.textContent).join(" ");
      }
      return name;
    };
    let name = labelOf(box);
    if (!clean(name)) {
      const d = box.querySelector("[role=dialog], [role=alertdialog], dialog, [aria-modal=true]");
      if (d) name = labelOf(d);
    }
    if (!clean(name)) {
      const h = box.querySelector("h1, h2, h3, h4, [role=heading]");
      if (h) name = h.textContent;
    }
    return M.maskText(clean(name, 80));
  }

  /** The address a link goes to, when it's a real https one, else null. */
  function linkURL(el) {
    const href = (el.getAttribute("href") || "").trim();
    if (!href || href.startsWith("#")) return null;
    try {
      const url = new URL(href, location.href);
      return url.protocol === "https:" ? url : null;
    } catch {
      return null;
    }
  }

  /** ISO 4217's codes as this browser's ICU has them, for a price written with its code ("1 299 PLN"). */
  const CURRENCY_CODES = new Set(typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("currency") : []);
  /** The currency symbols CLDR writes with letters in them, in every language ICU has ("zł", "Kč", "kr", "ر.س.", "руб.",
   * "元"), and each without its abbreviation dot: vectors/browser-read.json `currency_symbols`, generated by kiff/tafs
   * scripts/currency_symbols.mjs, never typed. A lone cased letter ("R", "Q") isn't in it: the page's own language brings those (`symbolsIn`). */
  const CURRENCY_SYMBOLS = ["$ HK","$ SU","$ T","$ ZN","$A","$AR","$AU","$BM","$BN","$BZ","$C","$CA","$CL","$CO","$EC","$FJ","$HK","$LR","$MN","$MX","$NA","$NZ","$SB","$SG","$SR","$T","$TT","$U","$US","$UY","$WS","A$","AAS","ANG","AR$","AU$","AUD$","Af","Afl","Afl.","B$","BB$","BBG","BD$","BM$","BN$","BR$","BS$","BZ$","Bds$","Br","Br.","Bs","Bs.S","C$","CA$","CF","CFPF","CI$","CL$","CN¥","CO$","CU$","CUC$","Cf","Cg","Cg.","Cub$","DBB","DBM","DBZ","DIP","DO$","DT","Db","Dkr","EC$","EGPP","EG£","E£","F CFA","F$","F.G","F.G.","F.Rw","FBu","FC","FCFA","FCFP","FG","FJ$","FK£","FR","Fdj","Fl£","F CFA","G$","GHC","GHS","GHS.","GH₵","GIIP","GT Q","GY$","Gs","Gs.","HK$","HKS","HRKS","ICg","ICg.","IZWG","Ikr","Irak dinaa","J$","JM$","JP¥","KR₩","KY$","Kg.","Kn","Kr","Ksh","Kw","Kz","Kč","L$","LS","Lekë","L£","MK","MOP$","MTn","MX$","N$","NAf","NAf.","NGN","NGN.","NIS","NKr","NT$","NZ$","NZD$","Nfk","Nkr","Nu.","R$","RD$","RF","RM","Rf","Rp","Rs","Rs.","S$","SB$","SI$","SR","SR$","STD","Skr","S£","T$","TH฿","TK","TSh","TT$","UK£","UM","US$","USh","UY$","VT","Vote $","Vote Ft","Vote MDL","Vote lei","WS$","ZK","ZiG","Zł","din.","kn","kr","kr.","lej","rb","soʻm","zl","zł","£ E","£ RU","£E","£FK","£GB","£GI","£L","£LB","¥CN","Íkr","ЛСЛ","ТМТ","кр","лв","лв.","лей","руб","руб.","сом","сом.","щ.д","щ.д.","أ.م","أ.م.","ج.س","ج.س.","ج.م","ج.م.","د.أ","د.أ.","د.إ","د.إ.","د.ب","د.ب.","د.ت","د.ت.","د.ج","د.ج.","د.ع","د.ع.","د.ك","د.ك.","د.ل","د.ل.","د.م","د.م.","ر","ر.إ","ر.إ.","ر.س","ر.س.","ر.ع","ر.ع.","ر.ق","ر.ق.","ر.ي","ر.ي.","ریال","فرانک CFA","ل.س","ل.س.","ل.ل","ل.ل.","नेरू","रू","लेई","રૂ","રૂ.","රු","රු.","සිෆ්එ","ብር","ឡូទី","レイ","元"];
  const SIGN_PRICE = /\p{Sc}\s?\p{Nd}|\p{Nd}\s?\p{Sc}/u;
  const CODE_PRICE = /(?:^|[^\p{L}])(\p{Lu}{3})\s?\p{Nd}|\p{Nd}\s?(\p{Lu}{3})(?=$|[^\p{L}])/gu;
  const BIDI_MARKS = /[\u200e\u200f\u061c\u2066-\u2069]/g;
  const localSymbols = new Map();
  /** The currency symbols and names ICU writes in a language with letters in them ("zł", "kr.", "ر.س.", "円"): the
   * currency parts of `formatToParts` for every ISO 4217 code, as symbol, narrow symbol and name. Built once a language. */
  function symbolsIn(lang) {
    let tag;
    try {
      tag = Intl.getCanonicalLocales(lang)[0];
    } catch {
      return [];
    }
    if (!tag) return [];
    if (!localSymbols.has(tag)) {
      const found = new Set();
      for (const currency of CURRENCY_CODES) {
        for (const currencyDisplay of ["symbol", "narrowSymbol", "name"]) {
          try {
            for (const part of new Intl.NumberFormat(tag, { style: "currency", currency, currencyDisplay }).formatToParts(2)) {
              const v = part.value.replace(BIDI_MARKS, "").trim();
              if (part.type === "currency" && /\p{L}/u.test(v)) found.add(v);
            }
          } catch {
            // A code this ICU can't format in that language: nothing to add.
          }
        }
      }
      localSymbols.set(tag, [...found]);
    }
    return localSymbols.get(tag);
  }

  /** Whether `sym` sits next to a number in `t` (one space between at most), and isn't part of a longer word. */
  function nextToNumber(t, sym) {
    for (let i = t.indexOf(sym); i >= 0; i = t.indexOf(sym, i + 1)) {
      const before = t.slice(0, i).replace(/ $/, "");
      const after = t.slice(i + sym.length).replace(/^ /, "");
      const numberBefore = /\p{Nd}$/u.test(before) && !/^\p{L}/u.test(t.slice(i + sym.length));
      const numberAfter = /^\p{Nd}/u.test(after) && !/\p{L}$/u.test(t.slice(0, i));
      if (numberBefore || numberAfter) return true;
    }
    return false;
  }

  /** A price in text, in any language: a currency sign or code next to a number, a symbol CLDR writes in any language
   * ("1299,00 zł" on an English page), or a currency as ICU writes it in the element's language, the page's or the
   * browser's, its long name included ("١٬٢٠٠٫٠٠ ر.س.", "1,200円"). */
  function hasPrice(text, el) {
    const t = String(text || "").replace(BIDI_MARKS, "").replace(/[\u00a0\u202f]/g, " ");
    if (!/\p{Nd}/u.test(t)) return false;
    if (SIGN_PRICE.test(t)) return true;
    for (const m of t.matchAll(CODE_PRICE)) if (CURRENCY_CODES.has(m[1] || m[2])) return true;
    if (CURRENCY_SYMBOLS.some((sym) => nextToNumber(t, sym))) return true;
    const own = el && el.closest("[lang]");
    const langs = new Set([own && own.getAttribute("lang"), document.documentElement.lang, ...(navigator.languages || [])].filter(Boolean));
    for (const lang of langs) if (symbolsIn(lang).some((sym) => nextToNumber(t, sym))) return true;
    return false;
  }

  /** Markup that says a click writes, in any language: a verb for Rails' `data-method` (or Turbo's), or for htmx. */
  function writeMarked(el) {
    const verb = (el.getAttribute("data-method") || el.getAttribute("data-turbo-method") || "get").toLowerCase();
    if (verb !== "get") return true;
    return ["post", "put", "patch", "delete"].some((v) => el.hasAttribute("hx-" + v) || el.hasAttribute("data-hx-" + v));
  }

  /** A link whose markup or address says its GET writes, or whose click sends: a download, a ping, a write's markup, a
   * token in its query (a CSRF token on a GET is a write's), Rails' `_method`, WooCommerce's `add-to-cart` or an `action`,
   * or `rel=nofollow` on a link a script reads `data-*` from. */
  function writingLink(el, url) {
    // A ping is a POST on the click, to any address, off the sites included.
    if (el.hasAttribute("download") || el.hasAttribute("ping") || writeMarked(el)) return true;
    for (const key of url.searchParams.keys()) {
      const k = key.toLowerCase();
      if (k.includes("nonce") || k.includes("csrf") || k.includes("token") || k === "sig" || k === "_method" || k === "add-to-cart" || k === "action") return true;
    }
    const rel = (el.getAttribute("rel") || "").toLowerCase().split(/\s+/);
    return rel.includes("nofollow") && [...el.attributes].some((a) => a.name.startsWith("data-"));
  }

  /** The elements `aria-controls` names, or null when it names none or one isn't on the page.
   *  An id is looked up in the element's own root first: inside a shadow root, the document can't see it. */
  function controlled(el) {
    const ids = (el.getAttribute("aria-controls") || "").trim().split(/\s+/).filter(Boolean);
    if (!ids.length) return null;
    const at = el.getRootNode();
    const els = ids.map((id) => (at.getElementById && at.getElementById(id)) || document.getElementById(id));
    return els.every(Boolean) ? els : null;
  }

  /** Hidden now: what a disclosure shows is already on the page, not fetched by the click. */
  function hiddenNow(el) {
    if (el.hidden || el.closest("[hidden]") || el.closest("[aria-hidden=true]")) return true;
    const style = getComputedStyle(el);
    return style.display === "none" || style.visibility === "hidden";
  }

  /** What a write would show or take: a form, a submit, a dialog. */
  const WRITE_PARTS = "form, [role=form], button[type=submit], input[type=submit], input[type=image], dialog, [role=dialog], [role=alertdialog], [aria-modal=true]";
  const holdsWrite = (el) => el.matches(WRITE_PARTS) || !!el.querySelector(WRITE_PARTS);

  /**
   * Whether a button or tab shows, sorts or switches what's already on the page, by its markup alone, in any language
   * (docs/chrome.md, "View acts"): a tab of a tablist with its tabpanel, or a disclosure
   * (`aria-expanded="false"`) whose controlled elements are on the page, hidden, and hold no form, submit or dialog. Never
   * with a write's markup, or a price in its name or the item around it. `aria-pressed` and a switch are no evidence:
   * Like, Follow and a setting are writes.
   */
  function viewEvidence(el, role) {
    if (writeMarked(el) || hasPrice(nameOf(el, role), el) || hasPrice(nearbyText(el), el)) return false;
    if (role === "tab") {
      const panels = controlled(el);
      return !!el.closest("[role=tablist]") && !!panels && panels.every((p) => roleOf(p) === "tabpanel" && !holdsWrite(p));
    }
    if ((el.getAttribute("aria-expanded") || "").toLowerCase() === "false") {
      const shown = controlled(el);
      return !!shown && shown.every((c) => hiddenNow(c) && !holdsWrite(c));
    }
    return false;
  }

  /** Whether a button that opens a list or menu only opens it: no write's markup, no price, and what it controls (if
   * named) holds no form, submit or dialog. */
  function popupOnly(el, role) {
    if (writeMarked(el) || hasPrice(nameOf(el, role), el) || hasPrice(nearbyText(el), el)) return false;
    const opens = (el.getAttribute("aria-controls") || "").trim() ? controlled(el) : [];
    return !!opens && opens.every((c) => !holdsWrite(c));
  }

  /** Whether a checkbox or radio is a filter's: in a form that GETs, or controlling a part of the page that holds no
   * write. One in a form that posts (the terms), or alone, isn't. */
  function filterCheck(el, form) {
    if (writeMarked(el)) return false;
    if (form) return form.localName === "form" && (form.getAttribute("method") || "get").toLowerCase() === "get";
    const shows = controlled(el);
    return !!shows && shows.every((c) => !holdsWrite(c));
  }

  /**
   * The view act this element allows, or why none (docs/chrome.md, "View acts"): `{act}` with link, select, check or
   * page, or `{why}`. `sites` are the grant's.
   */
  function viewOf(el, role, sites) {
    // A consent banner's own buttons and links (`consent`, as the shared read vector says it): the person's choice, never a taf's.
    if (consentBox(el)) return { why: "consent" };
    if (paymentFrame()) return { why: "payment_page" };
    if (el.localName === "a" && !linkURL(el)) return { why: "not_a_link" };
    if (el.matches("button[type=submit], input[type=submit], input[type=image]") || (el.localName === "button" && !el.getAttribute("type") && formOf(el))) {
      return { why: "submit" };
    }
    if (refusedIn(nameOf(el, role)) || refusedIn(nearbyText(el))) return { why: "refused_word" };
    if (el.localName === "a") {
      const url = linkURL(el);
      if (!within(url.hostname, sites)) return { why: "off_site" };
      // A link into a cart or checkout (`/cart/add?sku=…`, a GET with a side effect) is refused before it goes.
      if (cartPath(url.href)) return { why: "refused_word" };
      return writingLink(el, url) ? { why: "not_a_view" } : { act: "link" };
    }
    const form = formOf(el);
    if (form && typedForm(form)) return { why: "typed_form" };
    if (form && refusedForm(form)) return { why: "form_kind" };
    const popup = (el.getAttribute("aria-haspopup") || "").toLowerCase();
    if (el.localName === "select") return { act: "select" };
    if (role === "button" && /^(listbox|menu|true)$/.test(popup)) return popupOnly(el, role) ? { act: "select" } : { why: "not_a_view" };
    if ((role === "option" || role === "menuitemradio") && el.closest("[role=listbox], [role=menu]")) return { act: "select" };
    // A menu's item, in any menu: a view by what it does, held while it runs to no send and to the page's own host.
    if (role === "menuitem" || role === "menuitemcheckbox") return el.closest("[role=menu], [role=menubar]") ? { act: "select" } : { why: "not_a_view" };
    if (role === "checkbox" || role === "radio") return filterCheck(el, form) ? { act: "check" } : { why: "not_a_view" };
    if ((role === "button" || role === "tab") && !form) return viewEvidence(el, role) ? { act: "page" } : { why: "not_a_view" };
    return { why: "not_a_view" };
  }

  /** Whether the element can be a view act's target at all, so a read only weighs those. */
  function targetLike(el, role) {
    return role === "link" || role === "button" || role === "tab" || role === "checkbox" || role === "radio" || role === "switch" ||
      role === "option" || role === "menuitem" || role === "menuitemradio" || role === "menuitemcheckbox" || el.localName === "select";
  }

  /** A node's print, for `from` (docs/chrome.md): FNV-1a, 32 bits, over the UTF-8 of, for it and each node under it in
   * document order, its role, a line feed, its name and a line feed. */
  function nodePrint(n) {
    const text = flatten([n]).map((x) => x.role + "\n" + x.name + "\n").join("");
    let h = 0x811c9dc5;
    for (const b of new TextEncoder().encode(text)) {
      h ^= b;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  }

  /** Containers a read may give in part, cut between their items; any other node comes whole or not at all. */
  const CUTTABLE = new Set(["list", "table", "main", "region", "navigation", "form", "search", "group", "radiogroup", "menu",
    "menubar", "listbox", "tablist", "complementary", "banner", "contentinfo", "dialog", "alertdialog"]);

  /**
   * The page as a tree (docs/chrome.md, "The structured read"): `{read_id, url, title, tree, more?, next_ref?}`. From the
   * main content, or the subtree at `ref`; `from` (a read's `next_ref`) goes on where that read stopped. At most `max`
   * elements and 64 KB, cut between whole items. `sites` mark the view acts; `withoutEditable` leaves editables out after a
   * hand-over.
   */
  function readPage(opts = {}) {
    return scrubSealed(treeRead(opts));
  }

  function treeRead(opts) {
    const sites = Array.isArray(opts.sites) ? opts.sites : [];
    const withoutEditable = !!opts.withoutEditable;
    if (!document.body) return { error: "page_changed" };
    const asked = Number.isSafeInteger(opts.max) && opts.max > 0 ? opts.max : 0;
    let start = document.querySelector("main, [role=main]") || document.body;
    let budget = Math.min(asked || TREE_DEFAULT, TREE_MAX);
    if (opts.ref !== undefined) {
      start = elementAt(opts.ref);
      if (!start) return { error: "page_changed" };
      budget = Math.min(asked || TREE_SUBTREE_MAX, TREE_SUBTREE_MAX);
    }
    const from = opts.from === undefined ? null : String(opts.from); // with opts.fromPrint, the read's next_print
    const elements = new Map();

    const build = (el, path, depth) => {
      const out = [];
      if (depth > 80) return out;
      let text = "", runs = 0;
      const base = pathRef(path);
      const flush = () => {
        const t = M.maskText(clean(text, NAME_MAX));
        if (t) out.push({ ref: base + "t" + runs++, role: "text", name: t });
        text = "";
      };
      let ei = -1;
      for (const k of composedChildren(el)) {
        if (k.nodeType === Node.TEXT_NODE) {
          text += k.textContent;
          continue;
        }
        if (k.nodeType !== Node.ELEMENT_NODE) continue;
        ei++;
        // A slot's assigned nodes keep their own place in the light tree: their path is read from there.
        const childPath = el.localName === "slot" ? pathOf(k) || path.concat(ei) : path.concat(ei);
        flush();
        if (k.matches(SKIPPED) || hiddenEl(k)) continue;
        if (secretField(k)) continue;
        const role = roleOf(k);
        if (withoutEditable && (k.isContentEditable || role === "textbox" || role === "searchbox")) continue;
        // A radio where the choices can be the person's own: its label is the choice (a saved address), so it isn't given.
        if (role === "radio" && privateChoices(k)) continue;
        // A label is its field's name: one apart from its field isn't given again, and a secret field's label never.
        // So is the label of a radio left out above, with all its text.
        if (k.localName === "label" && k.control && (secretField(k.control) || !k.contains(k.control) ||
          (roleOf(k.control) === "radio" && privateChoices(k.control)))) continue;
        if (!KEPT.has(role)) {
          out.push(...build(k, childPath, depth + 1));
          continue;
        }
        const node = { ref: pathRef(childPath), role, name: nameOf(k, role) };
        if (role === "link") {
          const u = M.maskURL(k.href || "");
          if (u) node.url = u;
        }
        if (targetLike(k, role)) {
          const view = viewOf(k, role, sites);
          if (view.act) node.act = view.act;
        }
        const choices = k.localName === "select" || role === "listbox" || role === "menu" || role === "radiogroup";
        if (choices && privateChoices(k)) {
          // In a sign-in, address, cart or checkout form, or a paying or cart page with no form: no options, of a <select>,
          // a listbox, a menu or a radio group: they can be the person's own (saved addresses).
        } else if (k.localName === "select") {
          // Its options by name, never which one is chosen.
          const all = Array.from(k.children);
          const kids = all.filter((o) => o.localName === "option").slice(0, MAX_OPTIONS)
            .map((o) => ({ ref: pathRef(childPath.concat(all.indexOf(o))), role: "option", name: M.maskText(clean(o.label || o.textContent, NAME_MAX)) }))
            .filter((o) => o.name);
          if (kids.length) node.children = kids;
        } else if ((!isField(k, role) || role === "listbox") && (!NAME_FROM_CONTENT.has(role) || role === "option")) {
          const kids = build(k, childPath, depth + 1);
          if (kids.length && !(kids.length === 1 && kids[0].role === "text" && kids[0].name === node.name)) node.children = kids;
        }
        if (!node.name && !node.children && !node.act) continue;
        elements.set(node.ref, k);
        out.push(node);
      }
      flush();
      return out;
    };

    const all = build(start, pathOf(start) || [], 0);
    // Document order, for `from`: everything before it is left out, but its containers stay, holding what's after it.
    const order = new Map();
    const number = (nodes) => nodes.forEach((n) => (order.set(n.ref, order.size), n.children && number(n.children)));
    number(all);
    if (from !== null && !order.has(from)) return { error: "page_changed" };
    if (from !== null) {
      // The node now at `from` must be the one the read named: the same path can name another node once the page changed.
      const at = flatten(all).find((n) => n.ref === from);
      if (typeof opts.fromPrint !== "string" || nodePrint(at) !== opts.fromPrint) return { error: "page_changed" };
    }
    const fromAt = from === null ? -1 : order.get(from);
    const last = (n) => (n.children && n.children.length ? last(n.children[n.children.length - 1]) : order.get(n.ref));
    const count = (n) => 1 + (n.children ? n.children.reduce((sum, c) => sum + count(c), 0) : 0);
    const enc = new TextEncoder();
    const sizeOf = (n) => enc.encode(JSON.stringify(n)).length + 1;
    const state = { used: 0, bytes: 0, next: null, given: 0 }; // given: nodes given whole
    const take = (nodes) => {
      const out = [];
      for (const n of nodes) {
        if (state.next !== null) break;
        const at = order.get(n.ref);
        if (last(n) < fromAt) continue;
        if (at < fromAt) {
          // A container of `from`: given with its children from `from` on.
          const kids = take(n.children || []);
          if (kids.length) out.push({ ...n, children: kids });
          continue;
        }
        const c = count(n), b = sizeOf(n);
        if (state.used + c <= budget && state.bytes + b <= TREE_MAX_BYTES) {
          out.push(n);
          state.used += c;
          state.bytes += b;
          state.given += 1;
          continue;
        }
        if (CUTTABLE.has(n.role) && n.children && n.children.length && (!state.given || state.used + 1 < budget)) {
          const head = { ...n, children: [] };
          state.used += 1;
          state.bytes += sizeOf(head);
          head.children = take(n.children);
          if (head.children.length) out.push(head);
          else if (state.next === null) state.next = n.ref;
          continue;
        }
        if (!state.given) {
          // One item bigger than a whole read still comes whole: the read is never empty, and the next one moves on.
          out.push(n);
          state.used += c;
          state.bytes += b;
          state.given += 1;
          continue;
        }
        state.next = n.ref;
      }
      return out;
    };
    const tree = take(all);

    const read_id = newId();
    treeCurrent = { read_id, href: location.href };
    treeRefs = new Map();
    // Every target the read gave, with an act or not, so a refused one is refused for its own reason.
    for (const n of flatten(tree)) if (elements.has(n.ref) && targetLike(elements.get(n.ref), n.role)) treeRefs.set(n.ref, elements.get(n.ref));
    treePrints = new Map(Array.from(treeRefs, ([ref, el]) => [ref, printOf(el)]));
    const page = { read_id, url: bare(location.href), title: M.maskText(clean(document.title, 300)), tree };
    if (state.next !== null) {
      page.more = true;
      page.next_ref = state.next;
      page.next_print = nodePrint(flatten(all).find((n) => n.ref === state.next));
    }
    return page;
  }

  function flatten(nodes, out = []) {
    for (const n of nodes) {
      out.push(n);
      if (n.children) flatten(n.children, out);
    }
    return out;
  }

  /** The role words a find understands, and the roles each matches. */
  const FIND_ROLES = {
    link: ["link"], button: ["button"], heading: ["heading"], option: ["option", "menuitemradio", "menuitem"],
    select: ["combobox", "listbox"], sort: ["combobox", "listbox", "button", "menuitem", "option"],
    filter: ["combobox", "listbox", "checkbox", "radio", "button"], tile: ["listitem", "article"], listitem: ["listitem"],
    article: ["article"], checkbox: ["checkbox"], searchbox: ["searchbox"], textbox: ["textbox"],
  };

  /** Nodes matching a short description in the page's own words: a role word and the name's words; at most 20, best first. */
  function find(query, opts = {}) {
    const page = readPage({ sites: opts.sites, withoutEditable: opts.withoutEditable, ref: "e", max: TREE_SUBTREE_MAX });
    if (page.error) return page;
    const words = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
    const roles = new Set(words.flatMap((w) => FIND_ROLES[w] || []));
    const terms = words.filter((w) => !FIND_ROLES[w]);
    const scored = [];
    for (const n of flatten(page.tree)) {
      if (n.role === "text" || (roles.size && !roles.has(n.role))) continue;
      const name = (n.name || "").toLowerCase();
      const hits = terms.filter((t) => name.includes(t)).length;
      if ((terms.length && hits < terms.length) || (!terms.length && !roles.size)) continue;
      scored.push({ n, score: -name.length });
    }
    scored.sort((a, b) => b.score - a.score);
    return { read_id: page.read_id, matches: scored.slice(0, FIND_MAX).map(({ n }) => ({ ref: n.ref, role: n.role, name: n.name })) };
  }

  /**
   * One view act on a target of the latest tree read (docs/chrome.md, "View acts"): `{ok, navigates?}` or `{error}` with
   * the refusal's reason, nothing done. `choose` names a select's option. The page's own check; the runner fences the tab.
   */
  function viewAct(ref, readId, opts = {}) {
    if (!treeCurrent || readId !== treeCurrent.read_id || treeCurrent.href !== location.href) return { error: "page_changed" };
    let el = treeRefs.get(ref);
    if (!el) {
      // A target the read left out (a field with nothing to give): refused for its own reason, never run.
      const at = elementAt(ref);
      if (!at || !targetLike(at, roleOf(at))) return { error: "page_changed" };
      const why = viewOf(at, roleOf(at), Array.isArray(opts.sites) ? opts.sites : []);
      return { error: why.why || "not_a_view" };
    }
    if (!el.isConnected || elementAt(ref) !== el || treePrints.get(ref) !== printOf(el)) return { error: "page_changed" };
    const role = roleOf(el);
    const view = viewOf(el, role, Array.isArray(opts.sites) ? opts.sites : []);
    if (view.why) return { error: view.why };
    if (opts.kind && opts.kind !== view.act) return { error: "not_a_view" };
    // A banner over the target: the click would land on the banner, so it's the person's, as a banner's own buttons are.
    const wall = consentWall(el, true);
    if (wall) return { error: "consent_wall", wall: wall.name };
    if (view.act === "link") {
      // A plain navigation to its address, never a click a script could turn into something else.
      location.assign(linkURL(el).href);
      return { ok: true, navigates: true };
    }
    if (el.localName === "select") {
      const want = clean(String(opts.choose || ""), NAME_MAX);
      const i = Array.from(el.options).findIndex((o) => M.maskText(clean(o.label || o.textContent, NAME_MAX)) === want);
      if (i < 0) return { error: "no_option" };
      if (el.selectedIndex !== i) {
        el.selectedIndex = i;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
      return { ok: true };
    }
    el.click();
    return { ok: true };
  }

  root.TafsPage = { read, act, formRequest, fillSealed, keepMarks: (m) => !!keepMarks(m), kindOf, pageKind, listen, maskForShot, shotCovers, unmaskShot, lookFacts, lookMeasure, lookAt, outline, aim, unoutline, offFence, readPage, find, viewAct, setHeld,
    viewWords: { refused: REFUSED_WORDS },
    actWords: { submit: SUBMIT_WORDS, personalTypes: PERSONAL_TYPES, personalAutocomplete: PERSONAL_AUTOCOMPLETE } };
})(globalThis);
