import type { Words } from "./en.js";

/** tafs cloud's words in Albanian: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const sq: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read. kiff.dev's Privacy page quotes the seven lines "in these words", word for word
  // (/<lang>/privacy, "ai-in-tafs", lines 1 and 2 joined): the page follows the app, so change one only with the other.
  ai_consent_title: "Të dhënat tuaja dhe AI",
  ai_consent_lines: ["tafs përdor AI-në Claude të Anthropic për Coach dhe taf-et tuaja.", "E ekzekuton për ne Anthropic ose një nga ofruesit e cloud-it në faqen tonë të nënpërpunuesve. Ajo faqe tregon cili dhe ku.", "Coach dhe taf-et tuaja janë agjentë AI: ajo që shkruajnë gjenerohet nga AI dhe mund të jetë e gabuar. Një mesazh që një taf dërgon jashtë kompanisë suaj thotë se është shkruar nga një agjent AI.", "Çfarë i dërgohet: ajo që i shkruani Coach dhe taf-eve tuaja, skedarët që bashkëngjitni, ajo që aplikacionet tuaja të lidhura i kthejnë një taf-i ndërsa punon dhe ajo që është në ekranin tuaj ndërsa Coach ju ndihmon në aplikacion, si dhe pamje të faqeve të internetit që një taf ose Coach hap për ju.", "Çfarë nuk dërgohet kurrë: fjalëkalimet, kodet dhe çelësat që përdorin aplikacionet tuaja të lidhura dhe faqet e internetit, numrat e kartave dhe kodet e sigurisë të shkruara në një faqe interneti, ose gjurma e gishtit tuaj. Në pamje këto fusha mbulohen, përndryshe pamja nuk merret, dhe një faqe ku paguhet nuk merret kurrë në pamje.", "Kompania që e ekzekuton e përdor për t'u përgjigjur dhe e fshin brenda 30 ditëve, përveç rasteve kur shënohet si shkelje e rregullave të saj të përdorimit ose kur ligji kërkon ruajtjen.", "Asgjë nuk dërgohet derisa ta lejoni. Mund ta tërhiqni në Llogari."],
  // The lines a yes at version 2 agreed to, shown to whoever gave it until they answer version 3.
  ai_consent_lines_v2: ["tafs përdor AI-në Claude të Anthropic për Coach dhe taf-et tuaja.","E ekzekuton për ne Anthropic ose një nga ofruesit e cloud-it në faqen tonë të nënpërpunuesve. Ajo faqe tregon cili dhe ku.","Coach dhe taf-et tuaja janë agjentë AI: ajo që shkruajnë gjenerohet nga AI dhe mund të jetë e gabuar. Një mesazh që një taf dërgon jashtë kompanisë suaj thotë se është shkruar nga një agjent AI.","Çfarë i dërgohet: ajo që i shkruani Coach dhe taf-eve tuaja, skedarët që bashkëngjitni, ajo që aplikacionet tuaja të lidhura i kthejnë një taf-i ndërsa punon dhe ajo që është në ekranin tuaj ndërsa Coach ju ndihmon në aplikacion.","Çfarë nuk dërgohet kurrë: fjalëkalimet dhe çelësat që përdorin aplikacionet tuaja të lidhura, ose gjurma e gishtit tuaj.","Kompania që e ekzekuton e përdor për t'u përgjigjur dhe e fshin brenda 30 ditëve, përveç rasteve kur shënohet si shkelje e rregullave të saj të përdorimit ose kur ligji kërkon ruajtjen.","Asgjë nuk dërgohet derisa ta lejoni. Mund ta tërhiqni në Llogari."],
  // Shown once to whoever gave a yes at version 2, with Allow and Not now: Not now keeps their yes at 2.
  ai_consent_whats_new: "E re: tafs mund t'i dërgojë AI-së pamje të faqeve të internetit, që ta shohë faqen si ju. Nëse zgjidhni \"Jo tani\", taf-et tuaja vazhdojnë të punojnë pa to.",
  ai_consent_now_anthropic: "Tani: vetë Anthropic, në Shtetet e Bashkuara dhe në vende të tjera.",
  ai_consent_now_bedrock: "Tani: Amazon Web Services, në BE.",
  ai_consent_now_vertex: "Tani: Google Cloud, në BE, i cili mund t'i ndajë me Anthropic për kontrolle abuzimi.",
  ai_consent_now_foundry: "Tani: Microsoft Azure, në BE, ku i përpunon Anthropic.",
  ai_consent_allow: "Lejoni",
  ai_consent_not_now: "Jo tani",
  ai_consent_withdraw: "Tërhiqni",
  ai_consent_given: "Përdorimi i AI: i lejuar",
  approval_look_not_consented: "Kjo lidhje do t'i dërgonte AI-së imazhe të faqeve të internetit, dhe llogaria juaj nuk e ka lejuar këtë. Lejojeni te Llogaria › Të dhënat tuaja dhe AI, pastaj miratojeni përsëri.",
  ai_consent_needed: "Lejoni fillimisht përdorimin e AI: Coach dhe tafs-et tuaja kanë nevojë për të që të përgjigjen.",
  ai_consent_paused_no_one: "Pezulluar: askush nuk e ka lejuar ende përdorimin e AI për ekzekutimet e këtij taf-i. Vazhdon sapo dikush që menaxhon tafs-et ta lejojë te Llogaria.",
  ai_consent_paused_not_given: "Pezulluar: përdorimi i AI për ekzekutimet e këtij taf-i u tërhoq. Vazhdon sapo të lejohet sërish, ose sapo ta marrë përsipër dikush që menaxhon tafs-et.",
  ai_consent_paused_left: "Pezulluar: personi, pëlqimi për AI i të cilit përdorej nga ekzekutimet e tij, nuk është më në llogari. Vazhdon sapo ta marrë përsipër dikush që menaxhon tafs-et.",
};
