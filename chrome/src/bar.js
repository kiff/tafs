// The floating bar (docs/chrome.md, "While a taf works"): while a taf works in this Chrome, the tab in front of each window
// shows a small bar of the extension's own: on the run's own tab, at the top, who is working there ("Rae is working here"),
// Pause or Resume, and Stop; on any other tab, at the foot, "Rae is working", Go to its tab, Pause and Stop. It's put in only
// while a run lives, and taken away when the last one ends.
//
// It sits in a closed shadow root on a plain element with no name, class or attribute of ours, so the page can't read its words,
// change what they say or press it (it can hide it, as anything on a page; the side panel is the trusted Stop); a read never includes it, and an act's "is it on top" check looks through it (page.js). Only a real press (`isTrusted`) counts, and what it sends names the run: the service
// worker checks it came from the extension's own content script, and the runner acts only on a run it holds. The page can
// remove the element: while the bar should show, it's put back.

((root) => {
  if (root.TafsBar) return;

  let host = null;
  let watch = null;
  let parts = null;
  let state = null;
  let tick = null;

  function send(act) {
    if (!state || typeof state.run !== "string") return;
    try {
      chrome.runtime.sendMessage({ type: "bar", act, run: state.run });
    } catch {
      // the extension is reloading: nothing to tell
    }
  }

  function button(act) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = act;
    b.addEventListener("click", (e) => {
      if (!e.isTrusted) return;
      send(b.dataset.act || act);
    });
    return b;
  }

  function make() {
    host = document.createElement("div");
    const shadow = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent =
      ":host{all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;display:block}" +
      ".pill{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);pointer-events:auto;display:flex;align-items:center;gap:8px;max-width:min(92vw,560px);padding:6px;padding-inline-start:12px;" +
      "border-radius:999px;background:#1b1b1f;color:#fff;font:600 13px/1.2 system-ui,sans-serif;border:1.5px solid #F29A2E;" +
      "box-shadow:0 6px 24px rgba(0,0,0,.35)}" +
      ".pill.top{top:12px;bottom:auto}" +
      ".dot{flex:none;width:9px;height:9px;border-radius:50%;background:#F29A2E;animation:p 1.2s ease-in-out infinite}" +
      ".paused .dot{background:#9a9aa3;animation:none}" +
      "@keyframes p{50%{opacity:.35}}" +
      ".words{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      "button{flex:none;font:600 12px/1 system-ui,sans-serif;padding:6px 10px;border-radius:999px;border:0;cursor:pointer;" +
      "background:#2c2c33;color:#fff}" +
      "button.stop{background:#F29A2E;color:#1b1b1f}" +
      "button[hidden]{display:none}" +
      "@media (prefers-reduced-motion:reduce){.dot{animation:none}}";
    const pill = document.createElement("div");
    pill.className = "pill";
    pill.setAttribute("role", "status");
    // The bar is in the extension's language, not the page's: its language and direction are the words' own (`:host` resets
    // them, and a right-to-left page with a left-to-right language, or the other way round, must not turn it). The words are
    // the catalog served, English for a language the extension doesn't ship; the direction is CLDR's (as direction.js, which a
    // content script can't import).
    try {
      pill.lang = chrome.i18n.getMessage("catalog_lang") || "en";
      const locale = new Intl.Locale(pill.lang);
      pill.dir = (locale.textInfo ?? locale.getTextInfo?.())?.direction === "rtl" ? "rtl" : "ltr";
    } catch {
      pill.dir = "ltr"; // the extension is reloading (the bar is about to go), or a tag the browser can't read
    }
    const dot = document.createElement("span");
    dot.className = "dot";
    const words = document.createElement("span");
    words.className = "words";
    const go = button("go");
    const toggle = button("pause");
    const stop = button("stop");
    pill.append(dot, words, go, toggle, stop);
    shadow.append(style, pill);
    parts = { pill, words, go, toggle, stop };
  }

  /**
   * Shows the bar for run `s.run`: `s.words` (the extension's words, "Rae is working here", "Rae is working" or "Rae is paused"),
   * `s.here` (this is the run's own tab: no Go to its tab, and the bar sits at the top), `s.paused`, and `s.labels` {go, pause,
   * resume, stop}, and `s.soon` {until, words} while a pause counts down to going on by itself. Anything else isn't a bar.
   */
  function show(s) {
    const l = s && s.labels;
    if (!s || typeof s.run !== "string" || typeof s.words !== "string" || !l || ["go", "pause", "resume", "stop"].some((k) => typeof l[k] !== "string")) {
      return { ok: false };
    }
    state = { run: s.run };
    if (!host) make();
    parts.words.textContent = s.words;
    // A pause that goes on by itself counts down to it ("Going on in 8 s · Pause stops it"), with Pause on every tab: it gives
    // no power back, it stops the countdown.
    const soon = s.soon && typeof s.soon.words === "string" && s.soon.words.includes("{n}") && Number.isFinite(s.soon.until) ? s.soon : null;
    if (tick) clearInterval(tick);
    tick = null;
    if (soon) {
      const count = () => {
        const n = Math.max(0, Math.ceil((soon.until - Date.now()) / 1000));
        parts.words.textContent = soon.words.replace("{n}", String(n));
        if (n === 0 && tick) (clearInterval(tick), (tick = null));
      };
      count();
      tick = setInterval(count, 250);
    }
    parts.pill.classList.toggle("paused", !!s.paused);
    parts.pill.classList.toggle("top", !!s.here);
    parts.go.textContent = l.go;
    parts.go.hidden = !!s.here;
    const resumes = !!s.paused && !soon;
    parts.toggle.textContent = resumes ? l.resume : l.pause;
    parts.toggle.dataset.act = resumes ? "resume" : "pause";
    // Resume gives power back, so it's offered only on the run's own tab: on another page, which could lay a lure over it,
    // the bar says the taf is paused, with Go to its tab (the runner refuses a Resume from elsewhere too).
    parts.toggle.hidden = resumes && !s.here;
    parts.stop.textContent = l.stop;
    if (!host.isConnected) document.documentElement.appendChild(host);
    if (!watch) {
      watch = new MutationObserver(() => {
        if (host && state && !host.isConnected) document.documentElement.appendChild(host);
      });
      watch.observe(document.documentElement, { childList: true });
    }
    return { ok: true };
  }

  function hide() {
    state = null;
    if (tick) clearInterval(tick);
    tick = null;
    if (watch) watch.disconnect();
    watch = null;
    if (host) host.remove();
    return true;
  }

  /** Whether [node] is this bar's own element: by identity, never by its name, which any page can give an element of its own. */
  function isOurs(node) {
    return !!host && node === host;
  }

  root.TafsBar = { show, hide, isOurs };
})(globalThis);
