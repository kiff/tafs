/**
 * One mail layout for every account: a door's reply and the
 * owner's mails, drawn from the account's signed brand kit (brand.ts). The same code for everyone; only the kit's data
 * varies. With no kit, the mail is plain text, as before.
 *
 * What stays true whatever the kit says:
 *  - the taf's words are text, escaped into the HTML: line breaks become paragraphs and breaks, nothing is parsed;
 *  - the HTML is built from the same text as the plain part, which is what the reply check judged;
 *  - the only links are the kit's own (signed), and hosts the caller allows, each with its visible text equal to its
 *    target;
 *  - nothing is loaded from anywhere: the logo is a part of the mail (`cid:logo`), CSS is inline, and there is no
 *    script, form, frame or object;
 *  - the AI line comes first, in both parts, as text.
 */
import { type Kit, kitLinksDrawn } from "./brand.js";
import { brandWordsIn, type Lang } from "./words/index.js";

/** A mail as the provider sends it: the plain text always, the HTML and its logo only with a kit. */
export interface Drawn {
  text: string;
  html?: string;
  /** The kit's logo, sent as an inline part named `logo` (Content-ID), never as a URL. */
  logo?: { sha256: string };
}

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Text as HTML text: every character that means something in HTML written as an entity. */
export function escapeHTML(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ESC[c]!);
}

/** A URL as an attribute value, or undefined when it isn't plain https (the only scheme a mail here links). */
function hrefOf(url: string): string | undefined {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password) return undefined;
    return escapeHTML(u.href);
  } catch {
    return undefined;
  }
}

/**
 * The taf's words as HTML paragraphs: escaped, a blank line a new paragraph, a line break a `<br>`, and an https URL
 * whose host is one of `live` (each with its subdomains) a link whose text is the URL itself. Any other URL stays text.
 */
export function paragraphs(text: string, live: readonly string[], style = ""): string {
  const allowed = (host: string) => live.some((h) => host === h || host.endsWith(`.${h}`));
  const line = (l: string) => {
    let out = "";
    let at = 0;
    for (const m of l.matchAll(/https:\/\/[^\s<>"'()]+/g)) {
      const url = m[0].replace(/[.,;:!?]+$/, "");
      let host = "";
      try { host = new URL(url).hostname; } catch { /* not a URL: text */ }
      // Linked only as written: an allowed host, no userinfo, and the URL exactly what the link opens.
      let same = false;
      try { const u = new URL(url); same = u.href === url || u.href === `${url}/`; } catch { /* text */ }
      const href = host && allowed(host) && same && !/[@\\]/.test(url.slice(8).split("/")[0]!) ? hrefOf(url) : undefined;
      out += escapeHTML(l.slice(at, m.index));
      out += href ? `<a href="${href}" style="color:inherit">${escapeHTML(url)}</a>` : escapeHTML(url);
      at = m.index! + url.length;
    }
    return out + escapeHTML(l.slice(at));
  };
  return text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
    .map((p) => `<p style="margin:0 0 12px;${style}">${p.split("\n").map(line).join("<br>")}</p>`).join("");
}

/** A colour from a signed kit, used in a style attribute: `#rrggbb` only, else the fallback. */
function colour(c: string, fallback: string): string {
  return /^#[0-9a-f]{6}$/.test(c) ? c : fallback;
}

/** The kit's footer in a language: the language's own line, else English, else the first the owner wrote. */
function footerIn(kit: Kit, lang: string): string {
  return kit.footer[lang] ?? kit.footer[lang.split("-")[0]!] ?? kit.footer.en ?? Object.values(kit.footer)[0] ?? "";
}

/** The company lines, as they're printed: legal name, registry code, address, VAT number, the empty ones left out. */
function companyLine(kit: Kit): string {
  const c = kit.company;
  return [c.legal_name, c.registry, c.address, c.vat].filter(Boolean).join(" · ");
}

/**
 * The frame every branded mail shares: the header with the logo and name, then the parts, then the footer. A mail to the
 * owner (`owner`) leaves out the kit's footer line, which is written for the people the door answers ("Reply to this
 * email to write back"): a reply to the owner's notice goes to the door as the owner's own mail, never to them.
 */
function frame(kit: Kit, lang: string, inner: string, owner = false): string {
  const accent = colour(kit.colours.accent, "#ff9a1a");
  const ink = colour(kit.colours.ink, "#111318");
  const head = `<tr><td style="background:${ink};color:#ffffff;padding:16px 24px;font:700 16px/1.3 Helvetica,Arial,sans-serif">` +
    (kit.logo_sha256 ? `<img src="cid:logo" width="36" height="36" alt="" style="vertical-align:middle;margin-right:12px;border:0">` : "") +
    `<span style="vertical-align:middle">${escapeHTML(kit.name)}</span></td></tr>`;
  const links = footerLinks(kit, lang).map((l) => {
    const href = l.href.startsWith("mailto:") ? mailtoOf(l.href) : hrefOf(l.href);
    return href ? `<a href="${href}" style="color:#6a6660">${escapeHTML(l.shown)}</a>` : escapeHTML(l.shown);
  }).join(" · ");
  const foot = `<tr><td style="border-top:3px solid ${accent};background:#faf8f3;padding:14px 24px 18px;font:12px/1.5 Helvetica,Arial,sans-serif;color:#6a6660">` +
    [owner ? "" : footerIn(kit, lang), companyLine(kit), links].map((x, i) => ({ x, link: i === 2 })).filter((l) => l.x)
      .map((l, i) => `<div${i ? ' style="margin-top:4px"' : ""}>${l.link ? l.x : escapeHTML(l.x)}</div>`).join("") + "</td></tr>";
  const dir = /^(ar|he|ur|fa)\b/.test(lang) ? "rtl" : "ltr";
  return `<!doctype html><html lang="${escapeHTML(lang)}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>` +
    `<body style="margin:0;padding:20px 8px;background:#eeece6"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-collapse:collapse">` +
    `${head}${inner}${foot}</table></body></html>`;
}

/**
 * The kit's links as the footer shows them, in order: shape 1's by their own label; shape 2's slots by their name in the
 * mail's language ("Website", "Privacy policy"), the support email as the address itself, `other` by its label.
 */
function footerLinks(kit: Kit, lang: string): Array<{ shown: string; href: string; plain: string }> {
  const names = brandWordsIn(lang as Lang).slots as Record<string, string>;
  return kitLinksDrawn(kit.links).map((l) => {
    if (l.text !== undefined) return { shown: l.text, href: l.href, plain: `${names[l.slot ?? ""] ?? l.text}: ${l.text}` };
    const shown = l.label ?? names[l.slot ?? ""] ?? l.href;
    return { shown, href: l.href, plain: `${shown}: ${l.href}` };
  });
}

/**
 * The support email's href: `mailto:` and the one address alone, nothing after it (no subject, body or second address);
 * undefined for anything else, which is then shown as text.
 */
function mailtoOf(href: string): string | undefined {
  const m = /^mailto:([A-Za-z0-9._+-]{1,64}@[a-z0-9.-]+\.[a-z]{2,63})$/i.exec(href);
  return m ? `mailto:${escapeHTML(m[1]!)}` : undefined;
}

/** The plain-text footer: the kit's line (never in a mail to the owner, as in frame), company and links, under a signature separator. */
function plainFooter(kit: Kit, lang: string, owner = false): string {
  const lines = [owner ? "" : footerIn(kit, lang), companyLine(kit), footerLinks(kit, lang).map((l) => l.plain).join(" · ")].filter(Boolean);
  return lines.length ? `\n\n-- \n${lines.join("\n")}` : "";
}

/**
 * A door's reply. `disclosure` is the AI line, first in both parts; `body` the taf's words as the reply check judged
 * them; `notes` tafs' own lines (attachments not read, a long message cut); `live` the hosts a link may be made for.
 */
export function replyMail(kit: Kit | undefined, lang: string, r: { disclosure: string; body: string; notes?: string; live: readonly string[] }): Drawn {
  // The owner's own reply has no AI line: nothing stands in its place.
  const plain = [r.disclosure, r.body, ...(r.notes ? [r.notes] : [])].filter(Boolean).join("\n\n");
  if (!kit) return { text: plain };
  const text = `${plain}\n\n${kit.signature || kit.name}${plainFooter(kit, lang)}`;
  const inner = (r.disclosure ? `<tr><td style="padding:12px 24px 0;font:12.5px/1.5 Helvetica,Arial,sans-serif;color:#6a6660">${escapeHTML(r.disclosure)}</td></tr>` : "") +
    `<tr><td style="padding:14px 24px 22px;font:15px/1.55 Helvetica,Arial,sans-serif;color:#1d1f24">${paragraphs(r.body, r.live)}` +
    (r.notes ? paragraphs(r.notes, [], "color:#6a6660;font-size:13px") : "") +
    `<p style="margin:6px 0 0;font-weight:700">${escapeHTML(kit.signature || kit.name)}</p></td></tr>`;
  return { text, html: frame(kit, lang, inner), ...(kit.logo_sha256 ? { logo: { sha256: kit.logo_sha256 } } : {}) };
}

/**
 * A mail to the owner about a case: `state` its one line (what waits, or what went), `open` the fixed page that opens the
 * app (none: no button), `sent` what was sent to the writer, defanged off-list by the caller, if anything.
 */
export function ownerMail(kit: Kit | undefined, lang: string, o: { state: string; waits: boolean; label?: string; open?: { url: string; words: string }; sentLabel?: string; sent?: string; live: readonly string[] }): Drawn {
  const plain = [o.state, ...(o.open ? [`${o.open.words}: ${o.open.url}`] : []), ...(o.sent ? [`${o.sentLabel ? `${o.sentLabel}\n` : ""}${o.sent}`] : [])].join("\n\n");
  if (!kit) return { text: o.sent && !o.open && !o.sentLabel ? `${o.state}\n\n${o.sent}` : plain };
  const accent = colour(kit.colours.accent, "#ff9a1a");
  const ink = colour(kit.colours.ink, "#111318");
  const button = o.open && hrefOf(o.open.url)
    ? `<p style="margin:14px 0 0"><a href="${hrefOf(o.open.url)}" style="display:inline-block;background:${accent};color:${ink};font-weight:700;text-decoration:none;padding:10px 18px;border-radius:6px">${escapeHTML(o.open.words)}</a></p>` : "";
  const pill = o.label ? `<p style="margin:0 0 10px"><span style="display:inline-block;font-size:12px;font-weight:700;padding:3px 10px;border-radius:999px;background:${o.waits ? "#fff1dc" : "#e3f1e8"};color:${o.waits ? "#8a4b00" : "#1f6b40"}">${escapeHTML(o.label)}</span></p>` : "";
  const inner = `<tr><td style="padding:18px 24px;border-bottom:1px solid #ebe7de;font:15px/1.55 Helvetica,Arial,sans-serif;color:#1d1f24">${pill}${paragraphs(o.state, [])}${button}</td></tr>` +
    (o.sent ? `<tr><td style="padding:14px 24px 22px;font:15px/1.55 Helvetica,Arial,sans-serif;color:#3b3e46">` +
      (o.sentLabel ? `<p style="margin:0 0 8px;font-size:12px;font-weight:700;color:#6a6660;text-transform:uppercase;letter-spacing:.06em">${escapeHTML(o.sentLabel)}</p>` : "") +
      `<div style="border-left:3px solid #e2ddd2;padding-left:12px">${paragraphs(o.sent, o.live)}</div></td></tr>` : "");
  return { text: `${plain}${plainFooter(kit, lang, true)}`, html: frame(kit, lang, inner, true), ...(kit.logo_sha256 ? { logo: { sha256: kit.logo_sha256 } } : {}) };
}

/** Every link and image source in an HTML mail, for the check that no host but the allowed ones is ever there. */
export function urlsIn(html: string): Array<{ attr: "href" | "src"; value: string }> {
  return [...html.matchAll(/\b(href|src)\s*=\s*"([^"]*)"/gi)].map((m) => ({ attr: m[1]!.toLowerCase() as "href" | "src", value: m[2]! }));
}
