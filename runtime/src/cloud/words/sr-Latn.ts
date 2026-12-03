import type { Words } from "./en.js";

/** tafs cloud's words in Serbian (Latin): a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const srLatn: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read.
  ai_consent_title: "Vaši podaci i AI",
  ai_consent_lines: ["tafs koristi Anthropicov AI Claude za Coacha i vaše tafove.","Za nas ga pokreće Anthropic ili jedan od dobavljača usluga u oblaku sa naše stranice podobrađivača. Ta stranica navodi koji i gde.","Coach i vaši tafovi su AI agenti: ono što pišu generiše AI i može biti pogrešno. Poruka koju taf pošalje izvan vaše kompanije navodi da ju je napisao AI agent.","Šta mu se šalje: ono što pišete Coachu i svojim tafovima, datoteke koje priložite, ono što vaše povezane aplikacije vrate tafu dok radi i ono što je na vašem ekranu dok vam Coach pomaže u aplikaciji.","Šta se nikad ne šalje: lozinke i ključevi koje koriste vaše povezane aplikacije ili vaš otisak prsta.","Kompanija koja ga pokreće koristi to da bi odgovorila i briše to u roku od 30 dana, osim ako je označeno kao kršenje pravila korišćenja te kompanije ili zakon nalaže da se čuva.","Ništa se ne šalje dok to ne dozvolite. Dozvolu možete da povučete u Nalogu."],
  ai_consent_now_anthropic: "Trenutno: direktno Anthropic, u SAD i drugim zemljama.",
  ai_consent_now_bedrock: "Trenutno: Amazon Web Services, u EU.",
  ai_consent_now_vertex: "Trenutno: Google Cloud, u EU, koji podatke može da deli sa kompanijom Anthropic radi provera zloupotrebe.",
  ai_consent_now_foundry: "Trenutno: Microsoft Azure, u EU, a podatke obrađuje Anthropic.",
  ai_consent_allow: "Dozvolite",
  ai_consent_not_now: "Ne sada",
  ai_consent_withdraw: "Opozovite",
  ai_consent_given: "Upotreba AI-ja: dozvoljena",
  ai_consent_needed: "Prvo dozvolite upotrebu AI-ja: potrebna je Coachu i vašim tafovima da bi odgovarali.",
  ai_consent_paused_no_one: "Pauzirano: još niko nije dozvolio upotrebu AI-ja za izvršavanja ovog tafa. Nastavlja kad to u Nalogu dozvoli neko ko upravlja tafovima.",
  ai_consent_paused_not_given: "Pauzirano: upotreba AI-ja za izvršavanja ovog tafa je povučena. Nastavlja kad se ponovo dozvoli ili kad ga preuzme neko ko upravlja tafovima.",
  ai_consent_paused_left: "Pauzirano: osoba čiju su AI saglasnost koristila njegova izvršavanja više nije na nalogu. Nastavlja kad ga preuzme neko ko upravlja tafovima.",
};
