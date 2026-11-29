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

/** A paragraph's opening, as the refusal quotes it so Coach knows which one to rewrite. */
function opening(para: string): string {
  const flat = para.replace(/\s+/g, " ").trim();
  return flat.length > 140 ? `${flat.slice(0, 140)}…` : flat;
}

/**
 * The longest a taf's job instructions can be: a version's `how` (handler.ts VERSION_NOTES), the bound on
 * `work.instructions`, so a refusal that says "in full" always carries them whole and a `how` rewritten from that copy
 * never drops their tail.
 */
export const JOB_INSTRUCTIONS_MAX = 4000;

/**
 * Why the instructions don't match the sites, for Coach, or undefined when they do. `job` is the version's job's own
 * instructions (what every run reads first: `how` when the result sent it, else the job's instructions as they were),
 * `owner` the owner's instructions; paragraphs apart by a blank line. Each problem says which part it's in and quotes the
 * paragraph, and a job paragraph that a result without `how` left as it was is shown in full, so Coach can rewrite it
 * (29 Nov: three versions refused while the four-site paragraph from setup stayed, Coach adding a six-site one beside it).
 */
export function sitesMismatch(parts: { job?: string; owner?: string }, sites: readonly string[], howSent = false): string | undefined {
  if (!sites.length) return undefined;
  const problems: string[] = [];
  let jobWrong = false;
  for (const [where, text] of [["its job's own instructions (how)", parts.job ?? ""], ["the owner's instructions (notes)", parts.owner ?? ""]] as const) {
    for (const para of text.split(/\n\s*\n/)) {
      const hosts = hostsIn(para);
      const stray = hosts.filter((h) => !siteOf(h, sites));
      const named = new Set(hosts.map((h) => siteOf(h, sites)).filter((s): s is string => !!s));
      const partial = named.size >= 2 && named.size < sites.length;
      if (!stray.length && !partial) continue;
      if (where.startsWith("its job")) jobWrong = true;
      const what = [
        ...(stray.length ? [`names ${stray.join(", ")}, which its browser connection doesn't hold`] : []),
        ...(partial ? [`lists ${[...named].join(", ")} but not ${sites.filter((x) => !named.has(x)).join(", ")}`] : []),
      ].join(" and ");
      problems.push(`in ${where}, the paragraph "${opening(para)}" ${what}`);
    }
  }
  if (!problems.length) return undefined;
  const job = (parts.job ?? "").trim();
  const fix = jobWrong
    ? howSent
      ? "Rewrite or drop that paragraph in how, never keep it beside a new one, and send the result again"
      : job.length <= JOB_INSTRUCTIONS_MAX
        ? `This result sent no how, so its job's own instructions are still the ones from before. They read, in full: «${job}». Send how with them written again in full, that paragraph rewritten or dropped, never kept beside a new one, then send the result again`
        // Longer than any version can hold (a taf from before the bound): never cut and called whole.
        : "This result sent no how, so its job's own instructions are still the ones from before, too long to show here: ask the owner what they should say, write them again in full as how, never from a part of them, then send the result again"
    : "Rewrite that paragraph in notes, then send the result again";
  return `its instructions don't match its browser connection's sites (${sites.join(", ")}): ${problems.join("; ")}. ` +
    `Every list of its sites names all of them, with their start pages, and no other site. ${fix}`;
}
