/**
 * Whose name stands in what a person wrote, letter for letter: a fact Coach is shown beside its account's tafs, and never
 * a decision. Coach reads what they mean and asks when it isn't clear; nothing is refused or picked by it. The names are
 * the account's own tafs', with no word of ours.
 */

/** A name as a person may write it: one form, spaces as one, a phone's curly apostrophe straight, case aside. */
export const nameKey = (name: string): string => name.normalize("NFKC").trim().replace(/\s+/gu, " ").replace(/[‘’ʼ]/gu, "'").toLocaleLowerCase();

const LETTER = /[\p{L}\p{N}\p{M}]/u;
/** Scripts written with no space between words, where the letter after a name belongs to the next word. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/** Whether one word runs from `a` on into `b`: "Mails" isn't named in "emails". */
const joined = (a: string | undefined, b: string | undefined) => !!a && !!b && LETTER.test(a) && LETTER.test(b) && !UNSPACED.test(a) && !UNSPACED.test(b);

/**
 * Those of `tafs` whose whole name stands in one of these texts. A name that stands only inside another's longer one
 * ("Mails" in "Mails à répondre") isn't said to be named.
 */
export function namedIn<T extends { name: string }>(texts: readonly string[], tafs: readonly T[]): T[] {
  const named = new Set<T>();
  for (const text of texts.map(nameKey)) {
    const at: Array<{ taf: T; from: number; to: number }> = [];
    for (const taf of tafs) {
      const name = nameKey(taf.name);
      for (let from = name ? text.indexOf(name) : -1; from >= 0; from = text.indexOf(name, from + 1)) {
        const to = from + name.length;
        const before = [...text.slice(Math.max(0, from - 2), from)].at(-1), after = [...text.slice(to, to + 2)][0];
        if (!joined(before, [...name][0]) && !joined([...name].at(-1), after)) at.push({ taf, from, to });
      }
    }
    for (const a of at) if (!at.some((b) => b.from <= a.from && b.to >= a.to && b.to - b.from > a.to - a.from)) named.add(a.taf);
  }
  return tafs.filter((t) => named.has(t));
}
