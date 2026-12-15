/**
 * What a step's push says (sweepYourSteps): a fixed line, never the taf's own words for the step, which could carry an
 * amount or an invoice, and Apple's push terms forbid those in a notification. The phone shows the step's words once it
 * fetches the step from tafs cloud, as it does a held call's. A language with no line here yet says English's: the steps'
 * push is off (yourStepOn) until each language has its own.
 */
import type { Lang } from "./words/index.js";

export const STEP_PUSH_WORDS: Partial<Record<Lang, { line: string; reminder: string }>> = {
  en: { line: "A step is waiting for you.", reminder: "Your step is still waiting." },
};

/** The step push's fixed line in lang, English's where tafs has none yet. */
export function stepPushLine(lang: Lang, reminder: boolean): string {
  const w = STEP_PUSH_WORDS[lang] ?? STEP_PUSH_WORDS.en!;
  return reminder ? w.reminder : w.line;
}
