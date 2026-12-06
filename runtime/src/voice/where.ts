// Where a held call waits for the person, said with every hold: the approval
// is never in the chat or the voice, only on the phone, in Needs you, which
// lists every hold that waits for the person. One line per language, with the
// tab's name as the app shows it, so the person finds the same words on the
// screen. WHERE is the place the lines name, as data: a new place is a new
// set of lines and this one word.
export const WHERE = "needs_you";
export const LINES: Record<string, Record<string, string>> = {
  needs_you: {
    en: "It's waiting for you in Needs you on your phone.",
    ar: "ستجدها في «بانتظارك» على هاتفك.",
    bg: "Можете да отговорите в „Чака ви“ на телефона си.",
    cs: "Odpovědět můžete v části „Čeká na vás“ ve svém telefonu.",
    de: "Antworten kannst du in „Braucht dich“ auf deinem Handy.",
    es: "Te espera en «Te necesita», en tu teléfono.",
    et: "See ootab sind telefonis jaotises „Vajab sind“.",
    fr: "Vous pouvez y répondre dans « Vous attend », sur votre téléphone.",
    he: "אפשר לענות בטלפון שלך, ב״זקוק לך״.",
    hr: "Odgovoriti možete u dijelu „Čeka vas” na svom telefonu.",
    hu: "A telefonodon, a „Rád vár” részben válaszolhatsz rá.",
    id: "Anda bisa menjawabnya di “Menunggu Anda” di ponsel Anda.",
    it: "Puoi rispondere in «Ti aspetta» sul tuo telefono.",
    ja: "スマートフォンの「要確認」から応答できます。",
    ko: "휴대폰의 ‘확인 필요’에서 답할 수 있습니다.",
    lt: "Atsakyti galite telefone, skiltyje „Laukia jūsų“.",
    lv: "Atbildēt vari savā tālrunī sadaļā „Gaida tevi”.",
    nl: "Je kunt het beantwoorden in ‘Wacht op jou’ op je telefoon.",
    pl: "Odpowiesz w sekcji „Czeka na Ciebie” w telefonie.",
    pt: "Pode responder em «Precisa de si», no seu telemóvel.",
    "pt-BR": "Você pode responder em “Precisa de você”, no seu celular.",
    ro: "Puteți răspunde în „Vă așteaptă”, pe telefon.",
    sk: "Odpovedať môžete v časti „Čaká na vás“ vo svojom telefóne.",
    sl: "Odgovorite lahko v razdelku »Čaka na vas« v svojem telefonu.",
    th: "ตอบได้ใน “รอคุณอยู่” บนโทรศัพท์ของคุณ",
    tr: "Telefonunuzda “Sizi bekliyor” bölümünden yanıtlayabilirsiniz.",
    ur: "آپ اپنے فون پر ”آپ کی ضرورت“ میں اس کا جواب دے سکتے ہیں۔",
    vi: "Bạn có thể trả lời trong mục “Đang chờ bạn” trên điện thoại.",
    "zh-Hant": "您可以在手機的「等您處理」中回覆。",
  },
};
// Browser tags that name a line under another key.
const ALIASES: Record<string, string> = { "zh-tw": "zh-Hant", "zh-hk": "zh-Hant", "zh-mo": "zh-Hant", "zh-hant-tw": "zh-Hant", "zh-hant-hk": "zh-Hant" };

// The line for a browser language: the whole tag, then its language alone,
// then English. `own` says whether the line is in that language already, so
// the voice reads it as written rather than translating the English.
export function whereItWaits(lang: string | undefined, where = WHERE): { line: string; own: boolean; lang: string } {
  const lines = LINES[where] ?? LINES[WHERE]!;
  const keys = Object.keys(lines);
  const find = (tag: string | undefined) => keys.find((k) => k.toLowerCase() === String(tag || "").toLowerCase());
  const tag = String(lang || "en");
  const key = find(ALIASES[tag.toLowerCase()]) || find(tag) || find(tag.split("-")[0]);
  return key ? { line: lines[key]!, own: true, lang: key } : { line: lines.en!, own: false, lang: "en" };
}

// What the voice is told to say for the line: as written when it's in the
// person's language, otherwise the English said in their language.
export function whereToSay(lang: string | undefined, where = WHERE): string {
  const w = whereItWaits(lang, where);
  return w.own ? `say exactly, as written: "${w.line}"` : `say in the person's language: ${w.line}`;
}
