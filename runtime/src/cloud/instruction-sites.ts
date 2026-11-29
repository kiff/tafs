/**
 * A browser taf's instructions against its browser grant's sites (29 Nov: a version that added mediamarkt.de and otto.de
 * kept a paragraph that named the four old sites "only", so the taf refused the new ones its tool allowed). Checked as a
 * version is made: a site the instructions name that the grant doesn't hold, and a paragraph that lists some of its sites
 * but not all of them, send the result back to Coach in words that name the sites. Nothing is checked without the sites.
 */

/** File endings a host-like word can have that are never sites ("report.pdf", "Node.js"). */
const NOT_SITES = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "pdf", "htm", "html", "json", "csv", "tsv", "txt", "md", "js", "ts", "xml", "zip", "doc", "docx", "xls", "xlsx", "ppt", "pptx"]);

/** The hosts a text names, lower case, each once: with or without a scheme, never an e-mail address's domain. */
export function hostsIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/(?<![@\w.-])(?:https?:\/\/)?((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24})(?![\w-]|@)/gi)) {
    const host = m[1]!.toLowerCase();
    if (!NOT_SITES.has(host.split(".").pop()!)) out.add(host);
  }
  return [...out];
}

/** The site a host is on: itself, a name in front of it (www., fr.), or the site a granted name in front of it is on. */
function siteOf(host: string, sites: readonly string[]): string | undefined {
  return sites.find((s) => host === s || host.endsWith(`.${s}`) || s.endsWith(`.${host}`));
}

/**
 * Why the instructions don't match the sites, for Coach, or undefined when they do. `text` is everything the version's
 * runs read as instructions (its job's own and the owner's), paragraphs apart by a blank line.
 */
export function sitesMismatch(text: string, sites: readonly string[]): string | undefined {
  if (!sites.length) return undefined;
  const problems: string[] = [];
  const stray = hostsIn(text).filter((h) => !siteOf(h, sites));
  if (stray.length) problems.push(`they name ${stray.join(", ")}, which its browser connection doesn't hold`);
  // A paragraph that lists two or more of its sites is a list of them: it names them all, or a run reads it as "only these".
  for (const para of text.split(/\n\s*\n/)) {
    const named = new Set(hostsIn(para).map((h) => siteOf(h, sites)).filter((s): s is string => !!s));
    if (named.size < 2 || named.size === sites.length) continue;
    const left = sites.filter((s) => !named.has(s));
    problems.push(`a paragraph lists ${[...named].join(", ")} but not ${left.join(", ")}`);
  }
  if (!problems.length) return undefined;
  return `its instructions don't match its browser connection's sites (${sites.join(", ")}): ${problems.join("; ")}. ` +
    "Every list of its sites names all of them, with their start pages, and no other site: write its job's own instructions again in full as how (and notes, if they list sites), then send the result again";
}
