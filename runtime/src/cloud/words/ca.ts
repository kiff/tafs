import type { Words } from "./en.js";

/** tafs cloud's words in Catalan: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const ca: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read. kiff.dev's Privacy page quotes the seven lines "in these words", word for word
  // (/<lang>/privacy, "ai-in-tafs", lines 1 and 2 joined): the page follows the app, so change one only with the other.
  ai_consent_title: "Les teves dades i la IA",
  ai_consent_lines: ["tafs fa servir la IA Claude d'Anthropic per a Coach i els teus taf.", "Anthropic, o un dels proveïdors de núvol de la nostra pàgina de subencarregats del tractament, la fa funcionar per a nosaltres. Aquesta pàgina diu quin i on.", "Coach i els teus taf són agents d'IA: el que escriuen ho genera una IA i pot ser erroni. Un missatge que un taf envia fora de la teva empresa diu que l'ha escrit un agent d'IA.", "Què s'hi envia: el que escrius a Coach i als teus taf, els fitxers que adjuntes, el que les teves apps connectades retornen a un taf mentre treballa i el que hi ha a la pantalla mentre Coach t'ajuda a l'app, així com imatges dels llocs web que un taf o Coach obre per a tu.", "Què no s'envia mai: les contrasenyes, codis i claus que fan servir les teves apps connectades i els llocs web, els números de targeta i codis de seguretat que s'escriuen en un lloc web, ni la teva empremta digital. En una imatge aquests camps queden tapats, o no es fa, i una pàgina on es paga no es fotografia mai.", "L'empresa que la faci funcionar fa servir el que s'hi envia per respondre i ho esborra en un termini de 30 dies, tret que es marqui com a infracció de les normes d'ús d'aquesta empresa o que la llei n'exigeixi la conservació.", "No s'envia res fins que no ho permetis. Pots retirar-ho a Compte."],
  // The lines a yes at version 2 agreed to, shown to whoever gave it until they answer version 3.
  ai_consent_lines_v2: ["tafs fa servir la IA Claude d'Anthropic per a Coach i els teus taf.","Anthropic, o un dels proveïdors de núvol de la nostra pàgina de subencarregats del tractament, la fa funcionar per a nosaltres. Aquesta pàgina diu quin i on.","Coach i els teus taf són agents d'IA: el que escriuen ho genera una IA i pot ser erroni. Un missatge que un taf envia fora de la teva empresa diu que l'ha escrit un agent d'IA.","Què s'hi envia: el que escrius a Coach i als teus taf, els fitxers que adjuntes, el que les teves apps connectades retornen a un taf mentre treballa i el que hi ha a la pantalla mentre Coach t'ajuda a l'app.","Què no s'envia mai: les contrasenyes i les claus que fan servir les teves apps connectades, ni la teva empremta digital.","L'empresa que la faci funcionar fa servir el que s'hi envia per respondre i ho esborra en un termini de 30 dies, tret que es marqui com a infracció de les normes d'ús d'aquesta empresa o que la llei n'exigeixi la conservació.","No s'envia res fins que no ho permetis. Pots retirar-ho a Compte."],
  // Shown once to whoever gave a yes at version 2, with Allow and Not now: Not now keeps their yes at 2.
  ai_consent_whats_new: "Novetat: tafs pot enviar a la IA imatges de llocs web, perquè vegi una pàgina com tu. Si tries «Ara no», els teus taf continuen treballant sense elles.",
  ai_consent_now_anthropic: "Ara mateix: la mateixa Anthropic, als Estats Units i altres països.",
  ai_consent_now_bedrock: "Ara mateix: Amazon Web Services, a la UE.",
  ai_consent_now_vertex: "Ara mateix: Google Cloud, a la UE, que pot compartir-ho amb Anthropic per a controls d'abús.",
  ai_consent_now_foundry: "Ara mateix: Microsoft Azure, a la UE, i Anthropic ho tracta.",
  ai_consent_allow: "Permet",
  ai_consent_not_now: "Ara no",
  ai_consent_withdraw: "Retira",
  ai_consent_given: "Ús de la IA: permès",
  approval_look_not_consented: "Aquesta connexió enviaria a la IA imatges de llocs web, i el teu compte no ho ha permès. Permet-ho a Compte › Les teves dades i la IA i torna a aprovar-la.",
  ai_consent_needed: "Primer permet l'ús de la IA: Coach i els teus taf la necessiten per respondre.",
  ai_consent_paused_no_one: "En pausa: encara ningú no ha permès l'ús de la IA per a les execucions d'aquest taf. Continuarà quan algú que gestiona taf ho permeti a Compte.",
  ai_consent_paused_not_given: "En pausa: s'ha retirat l'ús de la IA per a les execucions d'aquest taf. Continuarà quan es torni a permetre, o quan algú que gestiona taf se'n faci càrrec.",
  ai_consent_paused_left: "En pausa: la persona el consentiment d'IA de la qual feien servir les seves execucions ja no és al compte. Continuarà quan algú que gestiona taf se'n faci càrrec.",
};
