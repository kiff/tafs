import { test } from "vitest";
import assert from "node:assert/strict";
import { ECHO_MAX_WORDS, echoWords, isEcho, withoutEcho, wordCount } from "../../src/voice/echo.js";

const said = (...answers: string[]) => answers.map(echoWords);

test("words are compared without case, accents or punctuation, and scripts without spaces a character at a time", () => {
  assert.deepEqual(echoWords("¿Qué quieres que HAGA?"), ["que", "quieres", "que", "haga"]);
  assert.deepEqual(echoWords("明日の会議"), ["明", "日", "の", "会", "議"]);
});

test("the owner's call: the voice's own question inside the person's turn is dropped, their words around it kept", () => {
  const voice = said("You have a question. What would you like done with it?");
  assert.deepEqual(withoutEcho("I have a question. What would you like done with it? I want to know what this is about.", voice), {
    text: "I have a question. I want to know what this is about.",
    dropped: 1,
  });
});

test("a person repeating a word or two of the voice's answer, or sharing only some of its words, is kept", () => {
  const voice = said("Your meeting with Ana is at three tomorrow. Shall I add it?");
  for (const heard of ["Tomorrow?", "At three?", "Add it.", "Move my meeting with Paul to tomorrow."]) {
    assert.equal(isEcho(heard, voice), false, heard);
    assert.deepEqual(withoutEcho(heard, voice), { text: heard, dropped: 0 }, heard);
  }
  assert.equal(isEcho("your meeting with Ana is at three tomorrow", voice), true);
  // Speech to text drops or mishears a word of the echo: still the voice's own.
  assert.equal(isEcho("your meeting with Anna is at three tomorrow", voice), true);
});

test("Spanish, French and Japanese: the echo is dropped, a repeated word kept", () => {
  const es = said("Tu reunión con Ana es mañana a las tres. ¿Qué quieres que haga?");
  assert.deepEqual(withoutEcho("¿Qué quieres que haga? Quiero cambiarla al viernes.", es), { text: "Quiero cambiarla al viernes.", dropped: 1 });
  assert.deepEqual(withoutEcho("¿Mañana?", es), { text: "¿Mañana?", dropped: 0 });
  const fr = said("Vous avez trois nouveaux mails. Que voulez-vous que je fasse ?");
  assert.deepEqual(withoutEcho("Que voulez-vous que je fasse ? Lis-moi le premier.", fr), { text: "Lis-moi le premier.", dropped: 1 });
  assert.deepEqual(withoutEcho("Trois ?", fr), { text: "Trois ?", dropped: 0 });
  const ja = said("明日の会議は三時です。どうしますか？");
  assert.deepEqual(withoutEcho("明日の会議は三時です。金曜日に変えて。", ja), { text: "金曜日に変えて。", dropped: 1 });
  assert.deepEqual(withoutEcho("三時？", ja), { text: "三時？", dropped: 0 });
});

test("with nothing the voice said, nothing is dropped", () => {
  assert.deepEqual(withoutEcho("What would you like done with it?", []), { text: "What would you like done with it?", dropped: 0 });
});

test("at most ECHO_MAX_WORDS of each side are compared, so one long transcript never stalls a turn", () => {
  const voice = Array.from({ length: ECHO_MAX_WORDS }, (_, i) => `w${i}`).join(" ");
  const more = Array.from({ length: 40 }, (_, i) => `x${i}`).join(" ");
  assert.equal(echoWords(`${voice} ${more}`).length, ECHO_MAX_WORDS);
  // Its first ECHO_MAX_WORDS words are the voice's: only those are compared.
  assert.equal(isEcho(`${voice} ${more}`, [echoWords(voice)]), true);
  assert.equal(wordCount(echoWords("今日はいい天気")), 3.5);
});
