import type { Words } from "./en.js";

/** tafs cloud's words in Turkmen: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const tk: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read.
  ai_consent_title: "Siziň maglumatlaryňyz we AI",
  ai_consent_lines: ["tafs Coach we taf-laryňyz üçin Anthropic-iň Claude AI-ni ulanýar.","Ony biziň üçin Anthropic ýa-da kömekçi işläp taýýarlaýjylar sahypamyzdaky bulut üpjün edijileriň biri işledýär. Şol sahypa haýsydygyny we nirededigini aýdýar.","Coach we taf-laryňyz AI agentleridir: olaryň ýazýanlaryny AI döredýär we olar ýalňyş bolup biler. taf-yň kompaniýaňyzyň daşyna iberýän habarynda onuň AI agenti tarapyndan ýazylandygy aýdylýar.","Oňa näme iberilýär: Coach-a we taf-laryňyza ýazýanlaryňyz, goşýan faýllaryňyz, taf işläp durka birikdirilen programmalaryňyzyň oňa gaýtarýanlary we Coach programmada size kömek edýärkä ekranyňyzdakylar.","Näme hiç haçan iberilmeýär: birikdirilen programmalaryňyzyň ulanýan parollary we açarlary ýa-da barmak yzyňyz.","Ony haýsy kompaniýa işledýän bolsa, iberilenleri jogap bermek üçin ulanýar we olary 30 günüň içinde pozýar. Şol kompaniýanyň ulanyş düzgünlerini bozýan hökmünde bellenen bolsa ýa-da kanun olary saklamagy talap edýän bolsa, pozmaýar.","Siz rugsat berýänçäňiz hiç zat iberilmeýär. Rugsady Hasap bölüminde yzyna alyp bilersiňiz."],
  ai_consent_now_anthropic: "Häzirki wagtda: Anthropic-iň özi, ABŞ-da we beýleki ýurtlarda.",
  ai_consent_now_bedrock: "Häzirki wagtda: Amazon Web Services, ÝB-de.",
  ai_consent_now_vertex: "Häzirki wagtda: Google Cloud, ÝB-de; ol muny hyýanatçylykly ulanyş barlaglary üçin Anthropic bilen paýlaşyp biler.",
  ai_consent_now_foundry: "Häzirki wagtda: Microsoft Azure, ÝB-de; maglumatlary Anthropic işläp taýýarlaýar.",
  ai_consent_allow: "Rugsat beriň",
  ai_consent_not_now: "Häzir däl",
  ai_consent_withdraw: "Ýatyryň",
  ai_consent_given: "AI ulanmak: rugsat berildi",
  ai_consent_needed: "Ilki AI ulanmaga rugsat beriň: Coach we taf-laryňyz jogap bermek üçin oňa mätäç.",
  ai_consent_paused_no_one: "Bes edildi: bu taf-yň işlemeleri üçin heniz hiç kim AI ulanmaga rugsat bermedi. taf-lary dolandyrýan biri Hasap bölüminde rugsat bereninde dowam eder.",
  ai_consent_paused_not_given: "Bes edildi: bu taf-yň işlemeleri üçin AI ulanmaga berlen rugsat yzyna alyndy. Gaýtadan rugsat berlende ýa-da taf-lary dolandyrýan biri ony öz üstüne alanda dowam eder.",
  ai_consent_paused_left: "Bes edildi: işlemeleri AI razylygyny ulanan adam indi hasapda ýok. taf-lary dolandyrýan biri ony öz üstüne alanda dowam eder.",
};
