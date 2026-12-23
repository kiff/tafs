import type { Job } from "../jobs.js";

/** A starter template is not a custom taf's job. Use its own saved description first. */
export function tafPurpose(taf: { name: string; summary?: string; ownerNotes?: string }, job?: Job): string {
  return knownPurpose(taf, job) ?? "Ask Coach to describe this taf's job";
}

/** What the taf is for, or nothing when nobody has said: Coach reads this one, since the line above sends the person to it. */
export function knownPurpose(taf: { name: string; summary?: string; ownerNotes?: string }, job?: Job): string | undefined {
  return taf.summary?.trim() || taf.ownerNotes?.trim()
    || (job && taf.name.trim().toLowerCase() === job.name.toLowerCase() ? job.summary : undefined);
}
