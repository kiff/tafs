import { createHash } from "node:crypto";
import { canonical } from "./jcs.js";

/**
 * An act that needs a signature, as facts: what a person agrees to when they sign it. Whoever refuses it for want of a
 * signature says these, a phone draws them, and the service works them out again before it runs the act. Facts alone, never
 * words: a phone and a computer speak different languages, and what's signed is the same in both.
 */
export interface Act {
  /** What it does, as a name: its words are drawn from it. */
  kind: ActKind;
  lines: ActLine[];
  /** Asks for the fingerprint every time: never a tap inside a window already open. */
  each_time: boolean;
}

/** One fact of an act: a field, and what it is, or what it changes from and to. */
export interface ActLine { field: string; from?: string | number | boolean; to?: string | number | boolean; unit?: string; per?: string }

export type ActKind =
  | "chrome_choices" | "hosted_choices" | "taf_remove" | "setup_discard" | "version_live" | "version_switch" | "trial_install"
  | "slack_door" | "drive_start" | "brand_set"
  | "door_make" | "door_open" | "door_remove" | "door_key_new" | "door_key_revoke" | "door_live" | "door_greeting" | "door_answers"
  | "reply_send" | "case_action";

/** The digest a phone signs an act with: sha256 of its facts in their canonical JSON (RFC 8785), so the order they're written in changes nothing. */
export function actDigest(act: Act): string {
  return createHash("sha256").update(canonical({ kind: act.kind, lines: act.lines, each_time: act.each_time }), "utf8").digest("hex");
}

/** A choice's change as facts: each one whose value moves, from what it is to what's asked. */
export function changes(before: Readonly<Record<string, unknown>> | undefined, after: Readonly<Record<string, unknown>>): ActLine[] {
  const plain = (v: unknown): v is string | number | boolean => ["string", "number", "boolean"].includes(typeof v);
  return Object.keys(after).sort().flatMap((field) => {
    const from = before?.[field], to = after[field];
    if (from === to || !plain(to)) return [];
    return [{ field, ...(plain(from) ? { from } : {}), to }];
  });
}
