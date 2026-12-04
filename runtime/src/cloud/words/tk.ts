import type { Words } from "./en.js";

/** tafs cloud's words in Turkmen: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const tk: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read. kiff.dev's Privacy page quotes the seven lines "in these words", word for word
  // (/<lang>/privacy, "ai-in-tafs", lines 1 and 2 joined): the page follows the app, so change one only with the other.
  ai_consent_title: "Siziň maglumatlaryňyz we AI",
  ai_consent_lines: ["tafs Coach we taf-laryňyz üçin Anthropic-iň Claude AI-syny ulanýar.", "Ony biziň üçin Anthropic ýa-da kömekçi işleýjiler sahypamyzdaky bulut üpjün edijileriň biri işledýär. Haýsydygyny we nirededigini şol sahypa aýdýar.", "Coach we taf-laryňyz AI agentleridir: olaryň ýazýan zatlary AI tarapyndan döredilýär we ýalňyş bolup biler. taf-yň kompaniýaňyzdan daşarda iberýän habary ony AI agentiniň ýazandygyny aýdýar.", "Oňa iberilýän zatlar: Coach-a we taf-laryňyza ýazýan zatlaryňyz, goşýan faýllaryňyz, birikdirilen programmalaryňyzyň taf işläninde oňa gaýtarýan zatlary we Coach programmada size kömek edýän wagty ekranyňyzdaky zatlar, şeýle hem taf ýa-da Coach siziň üçin açýan web sahypalarynyň suratlary.", "Hiç haçan iberilmeýän zatlar: birikdirilen programmalaryňyzyň we web sahypalarynyň ulanýan parollary, kodlary we açarlary, web sahypasyna ýazylan kart belgileri we howpsuzlyk kodlary ýa-da barmak yzyňyz. Suratda bu meýdanlar ýapylýar, ýogsam surat alynmaýar, töleg alýan sahypanyň bolsa hiç haçan suraty alynmaýar.", "Ony işledýän kompaniýa ony jogap bermek üçin ulanýar we 30 günüň içinde pozýar, eger ol şol kompaniýanyň ulanyş düzgünlerini bozýar diýlip bellenmedik bolsa ýa-da kanun saklamagy talap etmeýän bolsa.", "Siz rugsat bermeýänçäňiz hiç zat iberilmeýär. Siz Hasap bölüminde yzyna alyp bilersiňiz."],
  // The lines a yes at version 2 agreed to, shown to whoever gave it until they answer version 3.
  ai_consent_lines_v2: ["tafs Coach we taf-laryňyz üçin Anthropic-iň Claude AI-syny ulanýar.","Ony biziň üçin Anthropic ýa-da kömekçi işleýjiler sahypamyzdaky bulut üpjün edijileriň biri işledýär. Haýsydygyny we nirededigini şol sahypa aýdýar.","Coach we taf-laryňyz AI agentleridir: olaryň ýazýan zatlary AI tarapyndan döredilýär we ýalňyş bolup biler. taf-yň kompaniýaňyzdan daşarda iberýän habary ony AI agentiniň ýazandygyny aýdýar.","Oňa iberilýän zatlar: Coach-a we taf-laryňyza ýazýan zatlaryňyz, goşýan faýllaryňyz, birikdirilen programmalaryňyzyň taf işläninde oňa gaýtarýan zatlary we Coach programmada size kömek edýän wagty ekranyňyzdaky zatlar.","Hiç haçan iberilmeýän zatlar: birikdirilen programmalaryňyzyň ulanýan parollary we açarlary ýa-da barmak yzyňyz.","Ony işledýän kompaniýa ony jogap bermek üçin ulanýar we 30 günüň içinde pozýar, eger ol şol kompaniýanyň ulanyş düzgünlerini bozýar diýlip bellenmedik bolsa ýa-da kanun saklamagy talap etmeýän bolsa.","Siz rugsat bermeýänçäňiz hiç zat iberilmeýär. Siz Hasap bölüminde yzyna alyp bilersiňiz."],
  // Shown once to whoever gave a yes at version 2, with Allow and Not now: Not now keeps their yes at 2.
  ai_consent_whats_new: "Täze: tafs emeli aňa web sahypalarynyň suratlaryny iberip biler, şeýlelikde ol sahypany siziň ýaly görer. \"Häzir däl\" saýlasaňyz, taf-laryňyz olarsyz işlemegini dowam edýär.",
  ai_consent_now_anthropic: "Häzirki wagtda: Anthropic-iň özi, ABŞ-da we beýleki ýurtlarda.",
  ai_consent_now_bedrock: "Häzirki wagtda: Amazon Web Services, ÝB-de.",
  ai_consent_now_vertex: "Häzirki wagtda: Google Cloud, ÝB-de; ol muny hyýanatçylykly ulanyş barlaglary üçin Anthropic bilen paýlaşyp biler.",
  ai_consent_now_foundry: "Häzirki wagtda: Microsoft Azure, ÝB-de; maglumatlary Anthropic işläp taýýarlaýar.",
  ai_consent_allow: "Rugsat beriň",
  ai_consent_not_now: "Häzir däl",
  ai_consent_withdraw: "Yzyna alyň",
  ai_consent_given: "AI ulanmak: rugsat berildi",
  approval_look_not_consented: "Bu birikme AI-a web sahypalaryň suratlaryny iberer, emma hasabyňyz muňa rugsat bermedi. Hasap › Siziň maglumatlaryňyz we AI bölüminde rugsat beriň, soňra täzeden tassyklaň.",
  ai_consent_needed: "Ilki AI ulanmaga rugsat beriň: Coach we taf-laryňyz jogap bermek üçin oňa mätäç.",
  ai_consent_paused_no_one: "Bes edildi: bu taf-yň işlemeleri üçin heniz hiç kim AI ulanmaga rugsat bermedi. taf-lary dolandyrýan biri Hasap bölüminde rugsat bereninde dowam eder.",
  ai_consent_paused_not_given: "Bes edildi: bu taf-yň işlemeleri üçin AI ulanmaga berlen rugsat yzyna alyndy. Gaýtadan rugsat berlende ýa-da taf-lary dolandyrýan biri ony öz üstüne alanda dowam eder.",
  ai_consent_paused_left: "Bes edildi: işlemeleri AI razylygyny ulanan adam indi hasapda ýok. taf-lary dolandyrýan biri ony öz üstüne alanda dowam eder.",
};
