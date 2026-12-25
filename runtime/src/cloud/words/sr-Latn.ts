import type { Words } from "./en.js";

/** tafs cloud's words in Serbian (Latin): a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const srLatn: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read. kiff.dev's Privacy page quotes the seven lines "in these words", word for word
  // (/<lang>/privacy, "ai-in-tafs", lines 1 and 2 joined): the page follows the app, so change one only with the other.
  ai_consent_title: "Vaši podaci i AI",
  ai_consent_lines: ["tafs koristi Anthropic-ov Claude AI za Coach i vaše tafs.", "Za nas ga pokreće Anthropic ili jedan od dobavljača usluga u oblaku sa naše stranice podobrađivača. Ta stranica navodi koji i gde.", "Coach i vaši tafs su AI agenti: ono što pišu generiše AI i može biti pogrešno. Poruka koju taf pošalje izvan vaše kompanije kaže da ju je napisao AI agent.", "Šta se šalje: ono što pišete Coach-u i svojim tafs, datoteke koje priložite, ono što vaše povezane aplikacije vrate Coach-u za čitanja koja odobrite i taf-u dok radi i ono što je na vašem ekranu dok vam Coach pomaže u aplikaciji, kao i tekst i slike veb-sajtova koje taf ili Coach otvori za vas.", "Šta se nikada ne šalje: lozinke, kodovi i ključevi koje koriste vaše povezane aplikacije i veb-sajtovi, brojevi kartica i sigurnosni kodovi uneti na veb-sajtu ili vaš otisak prsta. Na slici su ta polja pokrivena, inače se slika ne pravi, a stranica na kojoj se plaća nikada se ne snima.", "Kompanija koja ga pokreće koristi ga za odgovor i briše ga u roku od 30 dana, osim ako nije označen kao kršenje njenih pravila korišćenja ili zakon zahteva da se čuva.", "Ništa se ne šalje dok ne dozvolite. Možete da povučete pristanak u Nalogu."],
  ai_consent_lines_v4: ["tafs koristi Anthropic-ov Claude AI za Coach i vaše tafs.", "Za nas ga pokreće Anthropic ili jedan od dobavljača usluga u oblaku sa naše stranice podobrađivača. Ta stranica navodi koji i gde.", "Coach i vaši tafs su AI agenti: ono što pišu generiše AI i može biti pogrešno. Poruka koju taf pošalje izvan vaše kompanije kaže da ju je napisao AI agent.", "Šta se šalje: ono što pišete Coach-u i svojim tafs, datoteke koje priložite, ono što vaše povezane aplikacije vrate taf-u dok radi i ono što je na vašem ekranu dok vam Coach pomaže u aplikaciji, kao i tekst i slike veb-sajtova koje taf ili Coach otvori za vas.", "Šta se nikada ne šalje: lozinke, kodovi i ključevi koje koriste vaše povezane aplikacije i veb-sajtovi, brojevi kartica i sigurnosni kodovi uneti na veb-sajtu ili vaš otisak prsta. Na slici su ta polja pokrivena, inače se slika ne pravi, a stranica na kojoj se plaća nikada se ne snima.", "Kompanija koja ga pokreće koristi ga za odgovor i briše ga u roku od 30 dana, osim ako nije označen kao kršenje njenih pravila korišćenja ili zakon zahteva da se čuva.", "Ništa se ne šalje dok ne dozvolite. Možete da povučete pristanak u Nalogu."],
  ai_consent_lines_v3: ["tafs koristi Anthropic-ov Claude AI za Coach i vaše tafs.", "Za nas ga pokreće Anthropic ili jedan od dobavljača usluga u oblaku sa naše stranice podobrađivača. Ta stranica navodi koji i gde.", "Coach i vaši tafs su AI agenti: ono što pišu generiše AI i može biti pogrešno. Poruka koju taf pošalje izvan vaše kompanije kaže da ju je napisao AI agent.", "Šta se šalje: ono što pišete Coach-u i svojim tafs, datoteke koje priložite, ono što vaše povezane aplikacije vrate taf-u dok radi i ono što je na vašem ekranu dok vam Coach pomaže u aplikaciji, kao i slike veb-sajtova koje taf ili Coach otvori za vas.", "Šta se nikada ne šalje: lozinke, kodovi i ključevi koje koriste vaše povezane aplikacije i veb-sajtovi, brojevi kartica i sigurnosni kodovi uneti na veb-sajtu ili vaš otisak prsta. Na slici su ta polja pokrivena, inače se slika ne pravi, a stranica na kojoj se plaća nikada se ne snima.", "Kompanija koja ga pokreće koristi ga za odgovor i briše ga u roku od 30 dana, osim ako nije označen kao kršenje njenih pravila korišćenja ili zakon zahteva da se čuva.", "Ništa se ne šalje dok ne dozvolite. Možete da povučete pristanak u Nalogu."],
  // The lines a yes at version 2 agreed to, shown to whoever gave it until they answer version 3.
  ai_consent_lines_v2: ["tafs koristi Anthropic-ov Claude AI za Coach i vaše tafs.","Za nas ga pokreće Anthropic ili jedan od dobavljača usluga u oblaku sa naše stranice podobrađivača. Ta stranica navodi koji i gde.","Coach i vaši tafs su AI agenti: ono što pišu generiše AI i može biti pogrešno. Poruka koju taf pošalje izvan vaše kompanije kaže da ju je napisao AI agent.","Šta se šalje: ono što pišete Coach-u i svojim tafs, datoteke koje priložite, ono što vaše povezane aplikacije vrate taf-u dok radi i ono što je na vašem ekranu dok vam Coach pomaže u aplikaciji.","Šta se nikada ne šalje: lozinke i ključevi koje koriste vaše povezane aplikacije ili vaš otisak prsta.","Kompanija koja ga pokreće koristi ga za odgovor i briše ga u roku od 30 dana, osim ako nije označen kao kršenje njenih pravila korišćenja ili zakon zahteva da se čuva.","Ništa se ne šalje dok ne dozvolite. Možete da povučete pristanak u Nalogu."],
  // Shown once to whoever gave a yes at version 2, with Allow and Not now: Not now keeps their yes at 2.
  ai_consent_whats_new: "Novo: tafs može AI-ju da šalje slike veb-sajtova kako bi video kako stranica izgleda. Ako izaberete „Ne sada”, vaši tafs nastavljaju da rade bez njih. AI već čita tekst veb-sajtova koje taf ili Coach otvori za vas, a red o tome šta se šalje to sada i kaže.",
  ai_consent_whats_new_v3: "Jasnije rečeno: AI čita tekst veb-sajtova koje taf ili Coach otvori za vas, kao i njihove slike. Ne šalje se ništa više nego ranije.",
  ai_consent_whats_new_v4: "Jasnije rečeno: AI-ju se šalje i ono što vaše povezane aplikacije vrate Coach-u za čitanja koja odobrite. Coach čita aplikaciju samo kada odobrite čitanje.",
  ai_consent_now_anthropic: "Trenutno: direktno Anthropic, u SAD i drugim zemljama.",
  ai_consent_now_bedrock: "Trenutno: Amazon Web Services, u EU.",
  ai_consent_now_vertex: "Trenutno: Google Cloud, u EU, koji podatke može da deli sa kompanijom Anthropic radi provera zloupotrebe.",
  ai_consent_now_foundry: "Trenutno: Microsoft Azure, u EU, a podatke obrađuje Anthropic.",
  ai_consent_allow: "Dozvolite",
  ai_consent_not_now: "Ne sada",
  ai_consent_withdraw: "Povucite",
  ai_consent_given: "Upotreba AI-ja: dozvoljena",
  approval_look_not_consented: "Ova veza bi slala AI-ju slike veb-sajtova, a vaš nalog to nije dozvolio. Dozvolite to u Nalog › Vaši podaci i AI, pa ponovo odobrite.",
  ai_consent_needed: "Prvo dozvolite upotrebu AI-ja: potrebna je Coachu i vašim tafovima da bi odgovarali.",
  ai_consent_paused_no_one: "Pauzirano: još niko nije dozvolio upotrebu AI-ja za izvršavanja ovog tafa. Nastavlja kad to u Nalogu dozvoli neko ko upravlja tafovima.",
  ai_consent_paused_not_given: "Pauzirano: upotreba AI-ja za izvršavanja ovog tafa je povučena. Nastavlja kad se ponovo dozvoli ili kad ga preuzme neko ko upravlja tafovima.",
  ai_consent_paused_left: "Pauzirano: osoba čiju su AI saglasnost koristila njegova izvršavanja više nije na nalogu. Nastavlja kad ga preuzme neko ko upravlja tafovima.",
  push_ask_body: "Vaš računar traži vaše odobrenje. Otvorite tafs da biste videli o čemu se radi.",
  // The card for a taf with no app (en.ts approval_no_app_text), as the apps' catalog says it (app/strings).
  approval_no_app_text: "Nijedna aplikacija nije povezana i nema Card, pa ne može da deluje ni u jednoj aplikaciji niti da pomera novac. Odobrite da biste ga podesili.",
  refusal_making_paused: (time: string) => `Coach je danas napravio mnogo, pa je pravljenje novih tafs pauzirano do ${time}. Sve dosad napravljeno ostaje.`,
  refusal_making_paused_running: (time: string) => `Coach je na današnjem ograničenju dok se drugi posao završava. Pokušajte ponovo za nekoliko minuta; ako je i dalje pauzirano, nastavlja se u ${time}. Sve dosad napravljeno ostaje.`,
  // The home screen (en.ts home_), as the apps' catalog words it (app/strings).
  home_finish_setup: "Završite podešavanje",
  home_discard: "Odbaci",
  home_discard_title: "Odbaciti ovo podešavanje?",
  home_discard_text: "Njegova Card se opoziva i čet koji ga je podesio se završava. Ništa se ne pokreće.",
  home_discard_yes: "Odbaci",
  home_discard_no: "Zadrži",
  home_setting_up_theirs: "Ovo podešava neko drugi. Samo on može da ga završi ili odbaci.",
  home_setting_up_managers: "Samo neko ko može da upravlja njegovim Cards može da ga odbaci.",
  home_discard_text_kept: "Njegova Card se opoziva. Ništa se ne pokreće.",
  home_needs_you_none: "Ništa vas ne čeka.",
  home_needs_you: (n, form) => (form === "one" ? `${n} vas čeka.` : form === "few" ? `${n} vas čekaju.` : `${n} vas čeka.`),
  home_working: (n, form) => (form === "one" ? `${n} taf radi.` : form === "few" ? `${n} tafa rade.` : `${n} tafova radi.`),
  home_ready: (n, form) => (form === "one" ? `${n} taf je spreman.` : form === "few" ? `${n} tafa su spremna.` : `${n} tafova je spremno.`),
};
