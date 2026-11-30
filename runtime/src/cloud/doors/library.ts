import type { LibraryAnswer } from "./send.js";

/**
 * A door's library (docs/doors.md, "The door's own send"): the fixed answers `door_answer` sends, by id and language,
 * each worded and approved word for word before it's here. The taf picks an id; it never writes or edits the text, and
 * the AI line is put on top by tafs cloud, never inside an answer.
 *
 * Empty until the first approved set lands: until then `door_answer` refuses every id, and the owner answers.
 */
export const DOOR_LIBRARY: Readonly<Record<string, Readonly<Record<string, LibraryAnswer>>>> = {};

/** The library's answer by id in that language, or undefined when it doesn't have it in that language. */
export function libraryAnswer(id: string, lang: string): LibraryAnswer | undefined {
  return Object.hasOwn(DOOR_LIBRARY, id) && Object.hasOwn(DOOR_LIBRARY[id]!, lang) ? DOOR_LIBRARY[id]![lang] : undefined;
}
