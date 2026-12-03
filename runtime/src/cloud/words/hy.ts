import type { Words } from "./en.js";

/** tafs cloud's words in Armenian: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const hy: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read. kiff.dev's Privacy page quotes the seven lines "in these words", word for word
  // (/<lang>/privacy, "ai-in-tafs", lines 1 and 2 joined): the page follows the app, so change one only with the other.
  ai_consent_title: "Ձեր տվյալները և AI-ը",
  ai_consent_lines: ["tafs-ը օգտագործում է Anthropic-ի Claude AI-ն Coach-ի և ձեր taf-երի համար։","Այն մեզ համար գործարկում է Anthropic-ը կամ մեր ենթամշակողների էջում նշված ամպային մատակարարներից մեկը։ Այդ էջում նշված է՝ որը և որտեղ։","Coach-ը և ձեր taf-երը AI գործակալներ են. այն, ինչ գրում են, ստեղծվում է AI-ի կողմից և կարող է սխալ լինել։ Հաղորդագրությունը, որը taf-ը ուղարկում է ձեր ընկերությունից դուրս, ասում է, որ գրվել է AI գործակալի կողմից։","Ինչ է ուղարկվում՝ այն, ինչ գրում եք Coach-ին և ձեր taf-երին, ֆայլերը, որոնք կցում եք, այն, ինչ ձեր միացված հավելվածները վերադարձնում են taf-ին, երբ աշխատում է, և այն, ինչ ձեր էկրանին է, մինչ Coach-ը օգնում է ձեզ հավելվածում։","Ինչ երբեք չի ուղարկվում՝ գաղտնաբառերն ու բանալիները, որոնք օգտագործում են ձեր միացված հավելվածները, կամ ձեր մատնահետքը։","Այն գործարկող ընկերությունն այն օգտագործում է պատասխանելու համար և ջնջում է 30 օրվա ընթացքում, եթե այն նշված չէ որպես իր օգտագործման կանոնների խախտում, կամ օրենքը չի պահանջում այն պահել։","Ոչինչ չի ուղարկվում, մինչև չթույլատրեք։ Կարող եք հետ վերցնել Հաշվում։"],
  ai_consent_now_anthropic: "Այժմ՝ ինքը՝ Anthropic-ը, Միացյալ Նահանգներում և այլ երկրներում։",
  ai_consent_now_bedrock: "Այժմ՝ Amazon Web Services, ԵՄ-ում։",
  ai_consent_now_vertex: "Այժմ՝ Google Cloud, ԵՄ-ում, որը կարող է այն կիսել Anthropic-ի հետ չարաշահումների ստուգման համար։",
  ai_consent_now_foundry: "Այժմ՝ Microsoft Azure, ԵՄ-ում, իսկ տվյալները մշակում է Anthropic-ը։",
  ai_consent_allow: "Թույլատրեք",
  ai_consent_not_now: "Ոչ հիմա",
  ai_consent_withdraw: "Հետ վերցրեք",
  ai_consent_given: "AI-ի օգտագործում՝ թույլատրված է",
  ai_consent_needed: "Նախ թույլատրեք AI-ի օգտագործումը․ Coach-ին և ձեր tafs-ին այն պետք է պատասխանելու համար։",
  ai_consent_paused_no_one: "Դադարեցված է․ դեռ ոչ ոք չի թույլատրել AI-ի օգտագործումն այս taf-ի գործարկումների համար։ Այն կշարունակվի, հենց որ tafs կառավարող որևէ մեկը թույլատրի Հաշիվ բաժնում։",
  ai_consent_paused_not_given: "Դադարեցված է․ այս taf-ի գործարկումների համար AI-ի օգտագործման թույլտվությունը հետ է կանչվել։ Այն կշարունակվի, հենց որ նորից թույլատրվի, կամ այն ստանձնի tafs կառավարող որևէ մեկը։",
  ai_consent_paused_left: "Դադարեցված է․ այն անձը, որի AI համաձայնությունն օգտագործում էին դրա գործարկումները, այլևս հաշվում չէ։ Այն կշարունակվի, հենց որ այն ստանձնի tafs կառավարող որևէ մեկը։",
};
