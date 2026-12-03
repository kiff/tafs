import type { Words } from "./en.js";

/** tafs cloud's words in Albanian: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const sq: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read. The seven lines are the Privacy page's, which quotes them "in these words" (kiff.dev's
  // /<lang>/privacy, "ai-in-tafs", its first bullet split at the sentence end): change one only with the other.
  ai_consent_title: "Të dhënat tuaja dhe AI",
  ai_consent_lines: ["tafs përdor AI-në Claude të Anthropic për Coach dhe taf-et tuaja.","E ekzekuton për ne Anthropic ose një nga ofruesit e cloud-it në faqen tonë të nënpërpunuesve. Ajo faqe tregon cili dhe ku.","Coach dhe taf-et tuaja janë agjentë AI: ajo që shkruajnë gjenerohet nga AI dhe mund të jetë e gabuar. Një mesazh që një taf dërgon jashtë kompanisë suaj thotë se është shkruar nga një agjent AI.","Çfarë i dërgohet: ajo që i shkruani Coach dhe taf-eve tuaja, skedarët që bashkëngjitni, ajo që aplikacionet tuaja të lidhura i kthejnë një taf-i ndërsa punon dhe ajo që është në ekranin tuaj ndërsa Coach ju ndihmon në aplikacion.","Çfarë nuk dërgohet kurrë: fjalëkalimet dhe çelësat që përdorin aplikacionet tuaja të lidhura, ose gjurma e gishtit tuaj.","Kompania që e ekzekuton e përdor për t'u përgjigjur dhe e fshin brenda 30 ditëve, përveç rasteve kur shënohet si shkelje e rregullave të saj të përdorimit ose kur ligji kërkon ruajtjen.","Asgjë nuk dërgohet derisa ta lejoni. Mund ta tërhiqni në Llogari."],
  ai_consent_now_anthropic: "Tani: vetë Anthropic, në Shtetet e Bashkuara dhe në vende të tjera.",
  ai_consent_now_bedrock: "Tani: Amazon Web Services, në BE.",
  ai_consent_now_vertex: "Tani: Google Cloud, në BE, i cili mund t'i ndajë me Anthropic për kontrolle abuzimi.",
  ai_consent_now_foundry: "Tani: Microsoft Azure, në BE, ku i përpunon Anthropic.",
  ai_consent_allow: "Lejoni",
  ai_consent_not_now: "Jo tani",
  ai_consent_withdraw: "Revokoni",
  ai_consent_given: "Përdorimi i AI: i lejuar",
  ai_consent_needed: "Lejoni fillimisht përdorimin e AI: Coach dhe tafs-et tuaja kanë nevojë për të që të përgjigjen.",
  ai_consent_paused_no_one: "Pezulluar: askush nuk e ka lejuar ende përdorimin e AI për ekzekutimet e këtij taf-i. Vazhdon sapo dikush që menaxhon tafs-et ta lejojë te Llogaria.",
  ai_consent_paused_not_given: "Pezulluar: përdorimi i AI për ekzekutimet e këtij taf-i u tërhoq. Vazhdon sapo të lejohet sërish, ose sapo ta marrë përsipër dikush që menaxhon tafs-et.",
  ai_consent_paused_left: "Pezulluar: personi, pëlqimi për AI i të cilit përdorej nga ekzekutimet e tij, nuk është më në llogari. Vazhdon sapo ta marrë përsipër dikush që menaxhon tafs-et.",
};
