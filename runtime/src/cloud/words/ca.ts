import type { Words } from "./en.js";

/** tafs cloud's words in Catalan: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const ca: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read. The seven lines are the Privacy page's, which quotes them "in these words" (kiff.dev's
  // /<lang>/privacy, "ai-in-tafs", its first bullet split at the sentence end): change one only with the other.
  ai_consent_title: "Les teves dades i la IA",
  ai_consent_lines: ["tafs utilitza la IA Claude d'Anthropic per a Coach i els vostres taf.","Anthropic, o un dels proveïdors de núvol de la nostra pàgina de subencarregats, l'executa per a nosaltres. Aquesta pàgina diu quin i on.","Coach i els vostres taf són agents d'IA: el que escriuen ho genera la IA i pot ser erroni. Un missatge que un taf envia fora de la vostra empresa diu que l'ha escrit un agent d'IA.","Què se li envia: el que escriviu a Coach i als vostres taf, els fitxers que adjunteu, el que les vostres aplicacions connectades retornen a un taf mentre treballa, i el que hi ha a la vostra pantalla mentre Coach us ajuda a l'aplicació.","Què no s'envia mai: les contrasenyes i claus que utilitzen les vostres aplicacions connectades, ni la vostra empremta digital.","L'empresa que l'executa ho fa servir per respondre i ho esborra en 30 dies, tret que es marqui com a contrari a les seves normes d'ús o que la llei n'exigeixi la conservació.","No s'envia res fins que ho permeteu. Podeu retirar el consentiment a Compte."],
  ai_consent_now_anthropic: "Ara mateix: la mateixa Anthropic, als Estats Units i altres països.",
  ai_consent_now_bedrock: "Ara mateix: Amazon Web Services, a la UE.",
  ai_consent_now_vertex: "Ara mateix: Google Cloud, a la UE, que pot compartir-ho amb Anthropic per a controls d'abús.",
  ai_consent_now_foundry: "Ara mateix: Microsoft Azure, a la UE, i Anthropic ho tracta.",
  ai_consent_allow: "Permet",
  ai_consent_not_now: "Ara no",
  ai_consent_withdraw: "Revoca",
  ai_consent_given: "Ús de la IA: permès",
  ai_consent_needed: "Primer permet l'ús de la IA: Coach i els teus taf la necessiten per respondre.",
  ai_consent_paused_no_one: "En pausa: encara ningú no ha permès l'ús de la IA per a les execucions d'aquest taf. Continuarà quan algú que gestiona taf ho permeti a Compte.",
  ai_consent_paused_not_given: "En pausa: s'ha retirat l'ús de la IA per a les execucions d'aquest taf. Continuarà quan es torni a permetre, o quan algú que gestiona taf se'n faci càrrec.",
  ai_consent_paused_left: "En pausa: la persona el consentiment d'IA de la qual feien servir les seves execucions ja no és al compte. Continuarà quan algú que gestiona taf se'n faci càrrec.",
};
