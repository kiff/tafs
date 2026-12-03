import type { Words } from "./en.js";

/** tafs cloud's words in Macedonian: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const mk: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read. The seven lines are the Privacy page's, which quotes them "in these words" (kiff.dev's
  // /<lang>/privacy, "ai-in-tafs", its first bullet split at the sentence end): change one only with the other.
  ai_consent_title: "Твоите податоци и вештачката интелигенција",
  ai_consent_lines: ["tafs го користи AI Claude на Anthropic за Coach и вашите taf-ови.","Го извршува за нас Anthropic или некој од даватели на облак услуги од нашата страница за подизвршители. Таа страница кажува кој и каде.","Coach и вашите taf-ови се AI агенти: она што го пишуваат го генерира AI и може да биде погрешно. Порака што taf ја испраќа надвор од вашата компанија вели дека ја напишал AI агент.","Што му се испраќа: она што го пишувате на Coach и на вашите taf-ови, датотеките што ги прикачувате, она што вашите поврзани апликации му го враќаат на taf додека работи, и она што е на вашиот екран додека Coach ви помага во апликацијата.","Што никогаш не се испраќа: лозинките и клучевите што ги користат вашите поврзани апликации, ниту вашиот отпечаток.","Компанијата што го извршува го користи за да одговори и го брише во рок од 30 дена, освен ако не е означено како прекршување на нејзините правила за користење или законот бара да се чува.","Ништо не се испраќа додека не го дозволите. Можете да го повлечете во Сметка."],
  ai_consent_now_anthropic: "Моментално: самата Anthropic, во САД и други земји.",
  ai_consent_now_bedrock: "Моментално: Amazon Web Services, во ЕУ.",
  ai_consent_now_vertex: "Моментално: Google Cloud, во ЕУ, кој може да го споделува со Anthropic за проверки на злоупотреба.",
  ai_consent_now_foundry: "Моментално: Microsoft Azure, во ЕУ, а податоците ги обработува Anthropic.",
  ai_consent_allow: "Дозволи",
  ai_consent_not_now: "Не сега",
  ai_consent_withdraw: "Отповикај",
  ai_consent_given: "Користење вештачка интелигенција: дозволено",
  ai_consent_needed: "Прво дозволи користење вештачка интелигенција: на Coach и на твоите tafови им треба за да одговараат.",
  ai_consent_paused_no_one: "Паузиран: сè уште никој не дозволил користење вештачка интелигенција за извршувањата на овој taf. Продолжува штом некој што управува со tafови го дозволи тоа во Сметка.",
  ai_consent_paused_not_given: "Паузиран: дозволата за користење вештачка интелигенција за извршувањата на овој taf е повлечена. Продолжува штом повторно се дозволи или штом го преземе некој што управува со tafови.",
  ai_consent_paused_left: "Паузиран: лицето чија согласност за вештачка интелигенција ја користеа неговите извршувања веќе не е на сметката. Продолжува штом го преземе некој што управува со tafови.",
};
