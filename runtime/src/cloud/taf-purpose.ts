import type { Job } from "../jobs.js";

type Described = { name: string; summary?: string; ownerNotes?: string };

/** What a taf does, in the words kept with it; undefined when nobody has said. A starter template is not a custom taf's job. */
export function purposeSaid(taf: Described, job?: Job): string | undefined {
  return taf.summary?.trim() || taf.ownerNotes?.trim()
    || (taf.name.trim().toLowerCase() === job?.name.toLowerCase() ? job.summary : undefined);
}

/** What a taf does, as an app shows it: its own words, or where to have it described. */
export function tafPurpose(taf: Described, job?: Job): string {
  return purposeSaid(taf, job) ?? "Ask Coach to describe this taf's job";
}
