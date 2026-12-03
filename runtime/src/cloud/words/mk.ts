import type { Words } from "./en.js";

/** tafs cloud's words in Macedonian: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const mk: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read. kiff.dev's Privacy page quotes the seven lines "in these words", word for word
  // (/<lang>/privacy, "ai-in-tafs", lines 1 and 2 joined): the page follows the app, so change one only with the other.
  ai_consent_title: "Твоите податоци и вештачката интелигенција",
  ai_consent_lines: ["tafs ја користи вештачката интелигенција Claude на Anthropic за Coach и твоите tafови.","За нас ја извршува Anthropic или еден од давателите на облак услуги од нашата страница со подобработувачи. Таа страница кажува кој и каде.","Coach и твоите tafови се агенти со вештачка интелигенција: она што го пишуваат го создава вештачка интелигенција и може да е погрешно. Порака што taf ја испраќа надвор од твојата компанија кажува дека ја напишал агент со вештачка интелигенција.","Што ѝ се испраќа: она што му го пишуваш на Coach и на твоите tafови, датотеките што ги прикачуваш, она што твоите поврзани апликации му го враќаат на taf додека работи, и она што е на твојот екран додека Coach ти помага во апликацијата.","Што никогаш не се испраќа: лозинките и клучевите што ги користат твоите поврзани апликации, ниту твојот отпечаток од прст.","Компанијата што ја извршува го користи испратеното за да одговори и го брише во рок од 30 дена, освен ако не е означено како прекршување на правилата за користење на таа компанија или законот бара да се чува.","Ништо не се испраќа додека не дозволиш. Дозволата можеш да ја повлечеш во Сметка."],
  ai_consent_now_anthropic: "Моментално: самата Anthropic, во САД и други земји.",
  ai_consent_now_bedrock: "Моментално: Amazon Web Services, во ЕУ.",
  ai_consent_now_vertex: "Моментално: Google Cloud, во ЕУ, кој може да го споделува со Anthropic за проверки на злоупотреба.",
  ai_consent_now_foundry: "Моментално: Microsoft Azure, во ЕУ, а податоците ги обработува Anthropic.",
  ai_consent_allow: "Дозволи",
  ai_consent_not_now: "Не сега",
  ai_consent_withdraw: "Повлечи",
  ai_consent_given: "Користење вештачка интелигенција: дозволено",
  ai_consent_needed: "Прво дозволи користење вештачка интелигенција: на Coach и на твоите tafови им треба за да одговараат.",
  ai_consent_paused_no_one: "Паузиран: сè уште никој не дозволил користење вештачка интелигенција за извршувањата на овој taf. Продолжува штом некој што управува со tafови го дозволи тоа во Сметка.",
  ai_consent_paused_not_given: "Паузиран: дозволата за користење вештачка интелигенција за извршувањата на овој taf е повлечена. Продолжува штом повторно се дозволи или штом го преземе некој што управува со tafови.",
  ai_consent_paused_left: "Паузиран: лицето чија согласност за вештачка интелигенција ја користеа неговите извршувања веќе не е на сметката. Продолжува штом го преземе некој што управува со tafови.",
};
