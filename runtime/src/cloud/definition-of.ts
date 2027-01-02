/**
 * What a taf is told, built from its record: the one builder of a definition. The Upgrade writes what it returns, and the
 * Upgrade's gate (.github/upgrade/) asks the build which files reach it, so nothing else may shape a definition.
 */
import { CUSTOM, DISCLOSE_MAX, type Job, jobById, ownJob } from "../jobs.js";
import type { AgentDefinition } from "./agents.js";
import type { Taf } from "./handler.js";
import { freshSetupDefinition } from "./fresh-coach.js";
import { setupDefinition } from "./setupdef.js";
import { factsOf, tafSkills } from "./taf-skills.js";
import { definition } from "./tafdef.js";

/** Coach's job, on its record: it has no schedule and isn't listed with the tafs. */
export const SETUP_JOB = "setup";

/** A record's definition, Coach's or a taf's, as this code builds it. Throws for a job id tafs doesn't know. */
export function definitionOf(record: Taf): AgentDefinition {
  // A Coach the Upgrade marked fresh is the fresh Coach; every other, a new sign-up's included, is today's.
  if (record.job === SETUP_JOB) return record.freshCoach ? freshSetupDefinition(record.id) : setupDefinition(record.id);
  return definition(record.id, jobOf(record), {
    budgetCents: record.budgetCents, ownerNotes: record.ownerNotes, actionResults: record.actionResults, ownWords: record.ownWords?.out ? undefined : record.ownWords?.text, skills: tafSkills(factsOf(record.approvedTools)),
  });
}

/** The taf's job: its own, as Coach drafted it (kiff/tafs#476), or one of the five starter jobs. Throws for a job id tafs doesn't know. */
export function jobOf(taf: Pick<Taf, "name" | "job" | "summary" | "work" | "disclose" | "writesFor" | "ownerLang" | "ownerLangFrom">): Job {
  const job = taf.job === CUSTOM ? ownJob({ name: taf.name, summary: taf.summary ?? "", approved: taf.work?.approved, kickoff: taf.work?.kickoff ?? "", instructions: taf.work?.instructions, sources: taf.work?.sources }) : jobById(taf.job);
  // The disclosure Coach named for this taf, on top of its job's own, only ever wider; and who it writes for.
  const disclose = withDisclose(job.disclose, taf.disclose);
  // English is said where the taf was set up in it: one from before that was written down keeps the instructions it has.
  return { ...job, ...(disclose?.length ? { disclose } : {}), ...(taf.writesFor ? { writesFor: taf.writesFor } : {}), ...(taf.ownerLang && (taf.ownerLang !== "en" || taf.ownerLangFrom) ? { ownerLang: taf.ownerLang } : {}) };
}

/**
 * A taf's disclosure with more of it, only ever wider (#572): per tool, the newer fields
 * in their order, then the earlier ones not named again. An earlier field is never dropped: when the
 * two are over DISCLOSE_MAX.fields, the newer ones that are new are left out first. A field is in one place: where the
 * newer names it, so a subject that an earlier version put the line before is left as written from the next one.
 */
export function withDisclose(base: Job["disclose"], more: Job["disclose"]): Job["disclose"] {
  if (!more?.length) return base;
  // A tool's credit: false stays, whichever named it: evidence never gains the credit line.
  const by = new Map((base ?? []).map((d) => [d.tool, { fields: [...d.fields], fallback: [...(d.fallback ?? [])], credit: d.credit }] as const));
  for (const m of more) {
    const was = by.get(m.tool);
    const earlier = (was?.fields ?? []).filter((f) => !m.fallback?.includes(f));
    const named = [...new Set(m.fields)];
    const added = named.filter((f) => !earlier.includes(f)).slice(0, Math.max(0, DISCLOSE_MAX.fields - earlier.length));
    const newer = named.filter((f) => earlier.includes(f) || added.includes(f));
    const fields = [...newer, ...earlier.filter((f) => !newer.includes(f))];
    const fallback = [...new Set([...(m.fallback ?? []), ...(was?.fallback ?? [])])].filter((f) => !fields.includes(f)).slice(0, DISCLOSE_MAX.fields);
    by.set(m.tool, { fields, fallback, credit: was?.credit === false || m.credit === false ? false : undefined });
  }
  return [...by].map(([tool, d]) => ({ tool, fields: d.fields, ...(d.fallback.length ? { fallback: d.fallback } : {}), ...(d.credit === false ? { credit: false as const } : {}) }));
}
