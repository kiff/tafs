import { type AgreedLimit, type CardUnit, isCheckoutPay, rulesOf } from "./rules.js";
import type { Lang } from "./words/index.js";
import { line } from "./plain.js";

/**
 * The rules notice's limit lines, written by tafs cloud from the agreed figures themselves (kiff/tafs#1563), never from
 * Coach's prose: one line per figure, in the owner's language and number format, so the words the owner agrees to and the
 * figures a Card holds come from one source. Coach gives only the names a figure can't carry (the tool's `title`, a
 * per-item figure's `per_label`); a `sum` figure's currency is its Card's unit. A figure missing what it needs gets no line, and the notice keeps
 * today's check (`rules_unsaid`). Every app language has its lines, the partly translated ones too, since a money tool's
 * notice lines are these alone (withoutMoneyLines).
 */

/** What a line needs beyond its figure: the tool's name in the notice's words, and the names its figure can't carry. */
export interface LineNames {
  /** The tool as the notice's own line names it ("Replies to customers"). */
  title: string;
  /** A `sum(…)` figure's currency (ISO 4217): the unit KIFF's Card holds it in (noticeLimitLines), never the notice's. */
  currency?: string;
  /** A per-item figure's item, in the notice's words ("order"). */
  perLabel?: string;
  /**
   * The number a money tool's `sum(…)` figure is on, where that isn't the call's amount ("fee"): its line names it before
   * the figure ("Refunds: fee up to €9.00 each time"), as KIFF's Card names a cap on a side number (cardwords Lines), so
   * it never reads as a figure on the money.
   */
  figure?: string;
}

/** A figure's window, as a line says it. */
type Window = "call" | "calendar_day" | "rolling_1h" | "rolling_24h" | "rolling_7d" | "lifetime";

interface LineWords {
  /** At most `amount` (a count or a sum, formatted) over the window, for each `per` when there is one. */
  upTo: (title: string, amount: string, window: Window, per?: string) => string;
  /** A limit of 0: every one past nothing, so every one asks, or none goes. */
  none: (title: string, over: "ask" | "refuse", per?: string) => string;
  /** What happens past the figure. */
  past: (over: "ask" | "refuse") => string;
  /**
   * A money tool's figure, between the limit and what's past it: every call asks the owner first, under the figure too,
   * where a Card covering the call comes home (kiff/cloud's each_call ask is held on it). After `join`. Said only for a
   * rule that doesn't bound a money call twice, with a figure that asks, so its held Card covers the call (noticeLimitLines).
   */
  moneyAsks: string;
  /**
   * A money tool whose figures all refuse and don't bound a call twice: KIFF refuses every call, under its figures too,
   * since no held Card takes the money call's ask (kiff/cloud withOwnerAsk). Its one line, with no figure (noticeLimitLines).
   */
  moneyRefused: (title: string) => string;
  /** Between the limit and what happens past it: "; " unless the language's own ("；", "؛ "). */
  join?: string;
}

const EN_WINDOW: Record<Window, string> = {
  call: "each time", calendar_day: "a day", rolling_1h: "an hour", rolling_24h: "in 24 hours", rolling_7d: "in 7 days", lifetime: "in all",
};
const DE_WINDOW: Record<Window, string> = {
  call: "jedes Mal", calendar_day: "pro Tag", rolling_1h: "pro Stunde", rolling_24h: "in 24 Stunden", rolling_7d: "in 7 Tagen", lifetime: "insgesamt",
};
const FR_WINDOW: Record<Window, string> = {
  call: "à chaque fois", calendar_day: "par jour", rolling_1h: "par heure", rolling_24h: "sur 24 heures", rolling_7d: "sur 7 jours", lifetime: "au total",
};
const ES_WINDOW: Record<Window, string> = {
  call: "cada vez", calendar_day: "al día", rolling_1h: "por hora", rolling_24h: "en 24 horas", rolling_7d: "en 7 días", lifetime: "en total",
};
const IT_WINDOW: Record<Window, string> = {
  call: "ogni volta", calendar_day: "al giorno", rolling_1h: "all'ora", rolling_24h: "in 24 ore", rolling_7d: "in 7 giorni", lifetime: "in totale",
};
const PT_WINDOW: Record<Window, string> = {
  call: "de cada vez", calendar_day: "por dia", rolling_1h: "por hora", rolling_24h: "em 24 horas", rolling_7d: "em 7 dias", lifetime: "no total",
};
const NL_WINDOW: Record<Window, string> = {
  call: "per keer", calendar_day: "per dag", rolling_1h: "per uur", rolling_24h: "binnen 24 uur", rolling_7d: "binnen 7 dagen", lifetime: "in totaal",
};
const PL_WINDOW: Record<Window, string> = {
  call: "za każdym razem", calendar_day: "dziennie", rolling_1h: "na godzinę", rolling_24h: "w ciągu 24 godzin", rolling_7d: "w ciągu 7 dni", lifetime: "łącznie",
};

/**
 * The other languages' windows: each one's own words from tafs cloud's reviewed lines (words/<lang>.ts `window_words`, the
 * "each" form), with "each time" for a single call.
 */
const WINDOWS: Partial<Record<Lang, Record<Window, string>>> = {
  ko: { call: "한 번에", calendar_day: "하루", rolling_1h: "1시간 동안", rolling_24h: "24시간 동안", rolling_7d: "7일 동안", lifetime: "전체 기간" },
  ja: { call: "1回につき", calendar_day: "1日", rolling_1h: "任意の1時間で", rolling_24h: "任意の24時間で", rolling_7d: "任意の7日間で", lifetime: "合計" },
  et: { call: "korraga", calendar_day: "päevas", rolling_1h: "mis tahes tunni jooksul", rolling_24h: "mis tahes 24 tunni jooksul", rolling_7d: "mis tahes 7 päeva jooksul", lifetime: "kokku" },
  lt: { call: "kiekvieną kartą", calendar_day: "per dieną", rolling_1h: "per bet kurią valandą", rolling_24h: "per bet kurias 24 valandas", rolling_7d: "per bet kurias 7 dienas", lifetime: "iš viso" },
  lv: { call: "katru reizi", calendar_day: "dienā", rolling_1h: "jebkurā stundā", rolling_24h: "jebkurās 24 stundās", rolling_7d: "jebkurās 7 dienās", lifetime: "kopā" },
  cs: { call: "pokaždé", calendar_day: "za den", rolling_1h: "za libovolnou hodinu", rolling_24h: "za libovolných 24 hodin", rolling_7d: "za libovolných 7 dní", lifetime: "celkem" },
  sk: { call: "zakaždým", calendar_day: "za deň", rolling_1h: "za ľubovoľnú hodinu", rolling_24h: "za ľubovoľných 24 hodín", rolling_7d: "za ľubovoľných 7 dní", lifetime: "celkom" },
  sl: { call: "vsakič", calendar_day: "na dan", rolling_1h: "v poljubni uri", rolling_24h: "v poljubnih 24 urah", rolling_7d: "v poljubnih 7 dneh", lifetime: "skupaj" },
  hu: { call: "alkalmanként", calendar_day: "naponta", rolling_1h: "bármely órában", rolling_24h: "bármely 24 órában", rolling_7d: "bármely 7 napban", lifetime: "összesen" },
  ro: { call: "de fiecare dată", calendar_day: "pe zi", rolling_1h: "în orice oră", rolling_24h: "în orice 24 de ore", rolling_7d: "în orice 7 zile", lifetime: "în total" },
  bg: { call: "всеки път", calendar_day: "на ден", rolling_1h: "за всеки час", rolling_24h: "за всеки 24 часа", rolling_7d: "за всеки 7 дни", lifetime: "общо" },
  hr: { call: "svaki put", calendar_day: "dnevno", rolling_1h: "u bilo kojem satu", rolling_24h: "u bilo kojih 24 sata", rolling_7d: "u bilo kojih 7 dana", lifetime: "ukupno" },
  tr: { call: "her seferinde", calendar_day: "günde", rolling_1h: "herhangi bir saatte", rolling_24h: "herhangi bir 24 saatte", rolling_7d: "herhangi bir 7 günde", lifetime: "toplamda" },
  id: { call: "setiap kali", calendar_day: "per hari", rolling_1h: "dalam satu jam mana pun", rolling_24h: "dalam 24 jam mana pun", rolling_7d: "dalam 7 hari mana pun", lifetime: "total" },
  vi: { call: "mỗi lần", calendar_day: "mỗi ngày", rolling_1h: "trong bất kỳ giờ nào", rolling_24h: "trong bất kỳ 24 giờ nào", rolling_7d: "trong bất kỳ 7 ngày nào", lifetime: "tổng cộng" },
  th: { call: "ต่อครั้ง", calendar_day: "ต่อวัน", rolling_1h: "ในชั่วโมงใดก็ตาม", rolling_24h: "ในช่วง 24 ชั่วโมงใดก็ตาม", rolling_7d: "ในช่วง 7 วันใดก็ตาม", lifetime: "รวมทั้งหมด" },
  "zh-Hant": { call: "每次", calendar_day: "每天", rolling_1h: "任意一小時內", rolling_24h: "任意 24 小時內", rolling_7d: "任意 7 天內", lifetime: "總共" },
  ar: { call: "في كل مرة", calendar_day: "في اليوم", rolling_1h: "في أي ساعة", rolling_24h: "في أي 24 ساعة", rolling_7d: "في أي 7 أيام", lifetime: "إجمالًا" },
  he: { call: "בכל פעם", calendar_day: "ביום", rolling_1h: "בכל שעה", rolling_24h: "בכל 24 שעות", rolling_7d: "בכל 7 ימים", lifetime: "בסך הכול" },
  ur: { call: "ہر بار", calendar_day: "روزانہ", rolling_1h: "کسی بھی گھنٹے میں", rolling_24h: "کسی بھی 24 گھنٹوں میں", rolling_7d: "کسی بھی 7 دنوں میں", lifetime: "کُل" },
  // The partly translated languages: each one's terms from the app's own reviewed lines (app/strings/<lang>: card.window.*).
  el: { call: "κάθε φορά", calendar_day: "την ημέρα", rolling_1h: "μέσα σε οποιαδήποτε μία ώρα", rolling_24h: "σε οποιοδήποτε 24ωρο", rolling_7d: "σε οποιοδήποτε 7ήμερο", lifetime: "συνολικά" },
  "sr-Latn": { call: "svaki put", calendar_day: "dnevno", rolling_1h: "u bilo kom satu", rolling_24h: "u bilo kojih 24 sata", rolling_7d: "u bilo kojih 7 dana", lifetime: "ukupno" },
  sq: { call: "çdo herë", calendar_day: "në ditë", rolling_1h: "në çdo orë", rolling_24h: "në çdo 24 orë", rolling_7d: "në çdo 7 ditë", lifetime: "gjithsej" },
  ka: { call: "ყოველ ჯერზე", calendar_day: "დღეში", rolling_1h: "ნებისმიერ საათში", rolling_24h: "ნებისმიერ 24 საათში", rolling_7d: "ნებისმიერ 7 დღეში", lifetime: "სულ" },
  hy: { call: "ամեն անգամ", calendar_day: "օրական", rolling_1h: "ցանկացած ժամվա ընթացքում", rolling_24h: "ցանկացած 24 ժամվա ընթացքում", rolling_7d: "ցանկացած 7 օրվա ընթացքում", lifetime: "ընդհանուր" },
  az: { call: "hər dəfə", calendar_day: "gündə", rolling_1h: "istənilən saatda", rolling_24h: "istənilən 24 saatda", rolling_7d: "istənilən 7 gündə", lifetime: "cəmi" },
  bn: { call: "প্রতিবার", calendar_day: "প্রতিদিন", rolling_1h: "যেকোনো ঘণ্টায়", rolling_24h: "যেকোনো ২৪ ঘণ্টায়", rolling_7d: "যেকোনো ৭ দিনে", lifetime: "মোট" },
  ca: { call: "cada vegada", calendar_day: "al dia", rolling_1h: "en qualsevol hora", rolling_24h: "en qualsevol període de 24 hores", rolling_7d: "en qualsevol període de 7 dies", lifetime: "en total" },
  mk: { call: "секој пат", calendar_day: "на ден", rolling_1h: "во кој било час", rolling_24h: "во кои било 24 часа", rolling_7d: "во кои било 7 дена", lifetime: "вкупно" },
  mn: { call: "удаа бүр", calendar_day: "өдөрт", rolling_1h: "дурын цагт", rolling_24h: "дурын 24 цагт", rolling_7d: "дурын 7 хоногт", lifetime: "нийт" },
  ne: { call: "हरेक पटक", calendar_day: "प्रति दिन", rolling_1h: "कुनै पनि घण्टामा", rolling_24h: "कुनै पनि २४ घण्टामा", rolling_7d: "कुनै पनि ७ दिनमा", lifetime: "जम्मा" },
  km: { call: "រាល់ដង", calendar_day: "ក្នុងមួយថ្ងៃ", rolling_1h: "ក្នុងម៉ោងណាមួយ", rolling_24h: "ក្នុងរយៈពេល 24 ម៉ោងណាមួយ", rolling_7d: "ក្នុងរយៈពេល 7 ថ្ងៃណាមួយ", lifetime: "សរុប" },
  lo: { call: "ທຸກເທື່ອ", calendar_day: "ຕໍ່ມື້", rolling_1h: "ໃນຊົ່ວໂມງໃດໆ", rolling_24h: "ໃນ 24 ຊົ່ວໂມງໃດໆ", rolling_7d: "ໃນ 7 ວັນໃດໆ", lifetime: "ທັງໝົດ" },
  tk: { call: "her gezek", calendar_day: "günde", rolling_1h: "islendik sagatda", rolling_24h: "islendik 24 sagatda", rolling_7d: "islendik 7 günde", lifetime: "jemi" },
  hi: { call: "हर बार", calendar_day: "प्रतिदिन", rolling_1h: "किसी भी घंटे में", rolling_24h: "किसी भी 24 घंटे में", rolling_7d: "किसी भी 7 दिन में", lifetime: "कुल" },
};
const win = (lang: Lang, w: Window) => WINDOWS[lang]![w];
/** The eight languages' and pt-BR's windows, kept beside their lines rather than in WINDOWS. */
const EIGHT_WINDOWS: Partial<Record<Lang, Record<Window, string>>> = {
  en: EN_WINDOW, de: DE_WINDOW, fr: FR_WINDOW, es: ES_WINDOW, it: IT_WINDOW, pt: PT_WINDOW, "pt-BR": PT_WINDOW, nl: NL_WINDOW, pl: PL_WINDOW,
};

/**
 * The lines' words by language: the eight and pt-BR, then the languages whose tafs cloud lines are all written, each in its
 * own register (docs/languages.md) and with its own "asks you first" (words/<lang>.ts `recipes_label_holds`), then the
 * partly translated ones from the app's own terms. Every app language has its lines.
 */
const WORDS: Partial<Record<Lang, LineWords>> = {
  en: {
    upTo: (title, amount, window, per) => `${title}: up to ${amount} ${EN_WINDOW[window]}${per ? ` for each ${per}` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "never" : "every one asks you first"}${per ? ` for each ${per}` : ""}`,
    past: (over) => (over === "refuse" ? "past that, it's refused" : "past that, it asks you"),
    moneyAsks: "each one asks you first",
    moneyRefused: (title) => `${title}: every one is refused`,
  },
  // The per label is the notice's own noun ("Bestellung", "commande"), so each language puts it where a bare noun reads
  // right: after "pro", "par", "por", "per"; Polish, whose cases would change the noun, after a colon.
  de: {
    upTo: (title, amount, window, per) => `${title}: bis zu ${amount} ${DE_WINDOW[window]}${per ? ` pro ${per}` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "nie" : "fragt dich jedes Mal zuerst"}${per ? ` (pro ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "mehr wird abgelehnt" : "für mehr fragt er dich"),
    moneyAsks: "er fragt dich immer zuerst",
    moneyRefused: (title) => `${title}: wird jedes Mal abgelehnt`,
  },
  fr: {
    upTo: (title, amount, window, per) => `${title} : jusqu'à ${amount} ${FR_WINDOW[window]}${per ? ` par ${per}` : ""}`,
    none: (title, over, per) => `${title} : ${over === "refuse" ? "jamais" : "toujours soumis à votre accord"}${per ? ` (par ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "au-delà, c'est refusé" : "au-delà, il vous demande"),
    moneyAsks: "il vous demande votre accord à chaque fois",
    moneyRefused: (title) => `${title} : c'est refusé à chaque fois`,
    // French sets a space before its semicolon, as before its colon.
    join: " ; ",
  },
  es: {
    upTo: (title, amount, window, per) => `${title}: hasta ${amount} ${ES_WINDOW[window]}${per ? ` por ${per}` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "nunca" : "siempre te lo pregunta antes"}${per ? ` (por ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "por encima, se rechaza" : "por encima, te lo pregunta"),
    moneyAsks: "siempre te lo pregunta antes",
    moneyRefused: (title) => `${title}: se rechaza siempre`,
  },
  it: {
    upTo: (title, amount, window, per) => `${title}: fino a ${amount} ${IT_WINDOW[window]}${per ? ` per ${per}` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "mai" : "chiede sempre prima a te"}${per ? ` (per ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "oltre, viene rifiutato" : "oltre, chiede a te"),
    moneyAsks: "chiede sempre prima a te",
    moneyRefused: (title) => `${title}: viene rifiutato ogni volta`,
  },
  pt: {
    upTo: (title, amount, window, per) => `${title}: até ${amount} ${PT_WINDOW[window]}${per ? ` por ${per}` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "nunca" : "pergunta-lhe sempre antes"}${per ? ` (por ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "acima disso, é recusado" : "acima disso, pergunta-lhe"),
    moneyAsks: "pergunta-lhe sempre antes",
    moneyRefused: (title) => `${title}: é sempre recusado`,
  },
  "pt-BR": {
    upTo: (title, amount, window, per) => `${title}: até ${amount} ${PT_WINDOW[window]}${per ? ` por ${per}` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "nunca" : "sempre pergunta a você antes"}${per ? ` (por ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "acima disso, é recusado" : "acima disso, pergunta a você"),
    moneyAsks: "sempre pergunta a você antes",
    moneyRefused: (title) => `${title}: é sempre recusado`,
  },
  nl: {
    upTo: (title, amount, window, per) => `${title}: tot ${amount} ${NL_WINDOW[window]}${per ? ` per ${per}` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "nooit" : "vraagt het je altijd eerst"}${per ? ` (per ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "daarboven wordt het geweigerd" : "daarboven vraagt het je"),
    moneyAsks: "het vraagt je altijd eerst",
    moneyRefused: (title) => `${title}: wordt altijd geweigerd`,
  },
  pl: {
    upTo: (title, amount, window, per) => `${title}: do ${amount} ${PL_WINDOW[window]}${per ? ` (osobno dla każdej pozycji: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "nigdy" : "zawsze najpierw pyta Ciebie"}${per ? ` (osobno dla każdej pozycji: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "powyżej tej granicy jest odrzucane" : "powyżej tej granicy pyta Ciebie"),
    moneyAsks: "zawsze najpierw pyta Ciebie",
    moneyRefused: (title) => `${title}: za każdym razem jest odrzucane`,
  },
  // The per label goes where a bare noun reads right in each: after "마다", "ごと", "لكل", "לכל", "ہر … کے لیے", "untuk
  // setiap", "cho mỗi", "每"; in the languages whose cases would change the noun, after a colon, as Polish.
  ko: {
    upTo: (title, amount, window, per) => `${title}: ${win("ko", window)} 최대 ${amount}${per ? ` (${per}마다)` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "절대 하지 않음" : "매번 먼저 나에게 물음"}${per ? ` (${per}마다)` : ""}`,
    past: (over) => (over === "refuse" ? "그 이상은 거부됨" : "그 이상은 나에게 물음"),
    moneyAsks: "매번 먼저 나에게 물음",
    moneyRefused: (title) => `${title}: 매번 거부됨`,
  },
  ja: {
    upTo: (title, amount, window, per) => `${title}：${win("ja", window)}最大${amount}${per ? `（${per}ごと）` : ""}`,
    none: (title, over, per) => `${title}：${over === "refuse" ? "決して行わない" : "毎回まずあなたに確認"}${per ? `（${per}ごと）` : ""}`,
    past: (over) => (over === "refuse" ? "それを超えると拒否されます" : "それを超えるとあなたに確認します"),
    moneyAsks: "毎回まずあなたに確認します",
    moneyRefused: (title) => `${title}：毎回拒否されます`,
    join: "；",
  },
  et: {
    upTo: (title, amount, window, per) => `${title}: kuni ${amount} ${win("et", window)}${per ? ` (iga kohta eraldi: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "mitte kunagi" : "küsib iga kord enne sinult"}${per ? ` (iga kohta eraldi: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "üle selle keeldutakse" : "üle selle küsib sinult"),
    moneyAsks: "küsib iga kord enne sinult",
    moneyRefused: (title) => `${title}: keeldutakse iga kord`,
  },
  lt: {
    upTo: (title, amount, window, per) => `${title}: iki ${amount} ${win("lt", window)}${per ? ` (atskirai kiekvienam: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "niekada" : "kiekvieną kartą pirma paklausia jūsų"}${per ? ` (atskirai kiekvienam: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "viršijus atmetama" : "viršijus paklausia jūsų"),
    moneyAsks: "kiekvieną kartą pirma paklausia jūsų",
    moneyRefused: (title) => `${title}: kiekvieną kartą atmetama`,
  },
  lv: {
    upTo: (title, amount, window, per) => `${title}: līdz ${amount} ${win("lv", window)}${per ? ` (par katru atsevišķi: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "nekad" : "katru reizi vispirms jautā tev"}${per ? ` (par katru atsevišķi: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "virs tā tiek atteikts" : "virs tā jautā tev"),
    moneyAsks: "katru reizi vispirms jautā tev",
    moneyRefused: (title) => `${title}: katru reizi tiek atteikts`,
  },
  cs: {
    upTo: (title, amount, window, per) => `${title}: až ${amount} ${win("cs", window)}${per ? ` (zvlášť pro každou položku: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "nikdy" : "pokaždé se nejdřív zeptá"}${per ? ` (zvlášť pro každou položku: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "nad tuto mez je to zamítnuto" : "nad tuto mez se zeptá"),
    moneyAsks: "pokaždé se nejdřív zeptá",
    moneyRefused: (title) => `${title}: pokaždé je to zamítnuto`,
  },
  sk: {
    upTo: (title, amount, window, per) => `${title}: až ${amount} ${win("sk", window)}${per ? ` (zvlášť pre každú položku: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "nikdy" : "zakaždým sa najprv spýta"}${per ? ` (zvlášť pre každú položku: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "nad túto hranicu je to zamietnuté" : "nad túto hranicu sa spýta"),
    moneyAsks: "zakaždým sa najprv spýta",
    moneyRefused: (title) => `${title}: zakaždým je to zamietnuté`,
  },
  sl: {
    upTo: (title, amount, window, per) => `${title}: do ${amount} ${win("sl", window)}${per ? ` (za vsako postavko posebej: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "nikoli" : "vsakič najprej vpraša"}${per ? ` (za vsako postavko posebej: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "nad tem je zavrnjeno" : "nad tem vpraša"),
    moneyAsks: "vsakič najprej vpraša",
    moneyRefused: (title) => `${title}: vsakič je zavrnjeno`,
  },
  hu: {
    upTo: (title, amount, window, per) => `${title}: legfeljebb ${amount} ${win("hu", window)}${per ? ` (tételenként külön: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "soha" : "minden alkalommal előbb megkérdez"}${per ? ` (tételenként külön: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "e fölött elutasítja" : "e fölött megkérdez"),
    moneyAsks: "minden alkalommal előbb megkérdez",
    moneyRefused: (title) => `${title}: minden alkalommal elutasítja`,
  },
  ro: {
    upTo: (title, amount, window, per) => `${title}: până la ${amount} ${win("ro", window)}${per ? ` (separat pentru fiecare: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "niciodată" : "vă întreabă mai întâi de fiecare dată"}${per ? ` (separat pentru fiecare: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "peste această limită, se refuză" : "peste această limită, vă întreabă"),
    moneyAsks: "vă întreabă mai întâi de fiecare dată",
    moneyRefused: (title) => `${title}: se refuză de fiecare dată`,
  },
  bg: {
    upTo: (title, amount, window, per) => `${title}: до ${amount} ${win("bg", window)}${per ? ` (отделно за всеки: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "никога" : "всеки път първо пита вас"}${per ? ` (отделно за всеки: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "над това се отхвърля" : "над това пита вас"),
    moneyAsks: "всеки път първо пита вас",
    moneyRefused: (title) => `${title}: всеки път се отхвърля`,
  },
  hr: {
    upTo: (title, amount, window, per) => `${title}: do ${amount} ${win("hr", window)}${per ? ` (posebno za svaku stavku: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "nikad" : "svaki put prvo pita vas"}${per ? ` (posebno za svaku stavku: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "iznad toga se odbija" : "iznad toga pita vas"),
    moneyAsks: "svaki put prvo pita vas",
    moneyRefused: (title) => `${title}: svaki put se odbija`,
  },
  tr: {
    upTo: (title, amount, window, per) => `${title}: ${win("tr", window)} en fazla ${amount}${per ? ` (her biri için ayrı: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "asla" : "her seferinde önce size sorar"}${per ? ` (her biri için ayrı: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "bunun üstü reddedilir" : "bunun üstünde size sorar"),
    moneyAsks: "her seferinde önce size sorar",
    moneyRefused: (title) => `${title}: her seferinde reddedilir`,
  },
  id: {
    upTo: (title, amount, window, per) => `${title}: hingga ${amount} ${win("id", window)}${per ? ` untuk setiap ${per}` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "tidak pernah" : "selalu bertanya dulu kepada Anda"}${per ? ` untuk setiap ${per}` : ""}`,
    past: (over) => (over === "refuse" ? "lebih dari itu, ditolak" : "lebih dari itu, bertanya kepada Anda"),
    moneyAsks: "selalu bertanya dulu kepada Anda",
    moneyRefused: (title) => `${title}: selalu ditolak`,
  },
  vi: {
    upTo: (title, amount, window, per) => `${title}: tối đa ${amount} ${win("vi", window)}${per ? ` cho mỗi ${per}` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "không bao giờ" : "lần nào cũng hỏi bạn trước"}${per ? ` cho mỗi ${per}` : ""}`,
    past: (over) => (over === "refuse" ? "vượt quá mức đó sẽ bị từ chối" : "vượt quá mức đó sẽ hỏi bạn"),
    moneyAsks: "lần nào cũng hỏi bạn trước",
    moneyRefused: (title) => `${title}: lần nào cũng bị từ chối`,
  },
  th: {
    upTo: (title, amount, window, per) => `${title}: สูงสุด ${amount} ${win("th", window)}${per ? ` (แยกต่อ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "ไม่ทำเด็ดขาด" : "ถามคุณก่อนทุกครั้ง"}${per ? ` (แยกต่อ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "เกินกว่านั้นจะถูกปฏิเสธ" : "เกินกว่านั้นจะถามคุณ"),
    moneyAsks: "ถามคุณก่อนทุกครั้ง",
    moneyRefused: (title) => `${title}: ถูกปฏิเสธทุกครั้ง`,
  },
  "zh-Hant": {
    upTo: (title, amount, window, per) => `${title}：${win("zh-Hant", window)}最多 ${amount}${per ? `（每${per}）` : ""}`,
    none: (title, over, per) => `${title}：${over === "refuse" ? "絕不" : "每次都先詢問您"}${per ? `（每${per}）` : ""}`,
    past: (over) => (over === "refuse" ? "超過即拒絕" : "超過即先詢問您"),
    moneyAsks: "每次都先詢問您",
    moneyRefused: (title) => `${title}：每次都拒絕`,
    join: "；",
  },
  ar: {
    upTo: (title, amount, window, per) => `${title}: حتى ${amount} ${win("ar", window)}${per ? ` لكل ${per}` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "أبدًا" : "يسألك أولًا في كل مرة"}${per ? ` لكل ${per}` : ""}`,
    past: (over) => (over === "refuse" ? "وما يتجاوز ذلك يُرفض" : "وما يتجاوز ذلك يسألك عنه"),
    moneyAsks: "يسألك أولًا في كل مرة",
    moneyRefused: (title) => `${title}: يُرفض في كل مرة`,
    join: "؛ ",
  },
  he: {
    upTo: (title, amount, window, per) => `${title}: עד ${amount} ${win("he", window)}${per ? ` לכל ${per}` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "אף פעם" : "שואל אותך קודם בכל פעם"}${per ? ` לכל ${per}` : ""}`,
    past: (over) => (over === "refuse" ? "מעבר לזה, נדחה" : "מעבר לזה, שואל אותך"),
    moneyAsks: "בכל פעם נדרש אישור מראש",
    moneyRefused: (title) => `${title}: נדחה בכל פעם`,
  },
  ur: {
    upTo: (title, amount, window, per) => `${title}: ${win("ur", window)} زیادہ سے زیادہ ${amount}${per ? ` (ہر ${per} کے لیے الگ)` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "کبھی نہیں" : "ہر بار پہلے آپ سے پوچھتا ہے"}${per ? ` (ہر ${per} کے لیے الگ)` : ""}`,
    past: (over) => (over === "refuse" ? "اس سے زیادہ مسترد ہو جاتا ہے" : "اس سے زیادہ پر آپ سے پوچھتا ہے"),
    moneyAsks: "ہر بار پہلے آپ سے پوچھا جاتا ہے",
    moneyRefused: (title) => `${title}: ہر بار مسترد ہو جاتا ہے`,
    join: "؛ ",
  },
  // The partly translated languages (tafs cloud's own lines are English there): a money tool's lines are these alone since
  // its notice lines are dropped (withoutMoneyLines), so each says them in its app terms (card.held.each_call_asks,
  // card.rule.at_most_each_refused_above) and register. The per label goes after a colon, as Polish; Catalan after "per".
  el: {
    upTo: (title, amount, window, per) => `${title}: έως ${amount} ${win("el", window)}${per ? ` (χωριστά για καθένα: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "ποτέ" : "κάθε φορά σε ρωτά πρώτα"}${per ? ` (χωριστά για καθένα: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "πέρα από αυτό, απορρίπτεται" : "πέρα από αυτό, σε ρωτά"),
    moneyAsks: "κάθε φορά σε ρωτά πρώτα",
    moneyRefused: (title) => `${title}: απορρίπτεται κάθε φορά`,
    join: "· ",
  },
  "sr-Latn": {
    upTo: (title, amount, window, per) => `${title}: do ${amount} ${win("sr-Latn", window)}${per ? ` (posebno za svaku stavku: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "nikad" : "svaki put prvo pita vas"}${per ? ` (posebno za svaku stavku: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "preko toga se odbija" : "preko toga pita vas"),
    moneyAsks: "svaki put prvo pita vas",
    moneyRefused: (title) => `${title}: svaki put se odbija`,
  },
  sq: {
    upTo: (title, amount, window, per) => `${title}: deri në ${amount} ${win("sq", window)}${per ? ` (veçmas për secilin: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "kurrë" : "çdo herë ju pyet më parë"}${per ? ` (veçmas për secilin: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "mbi këtë, refuzohet" : "mbi këtë, ju pyet"),
    moneyAsks: "çdo herë ju pyet më parë",
    moneyRefused: (title) => `${title}: refuzohet çdo herë`,
  },
  ka: {
    upTo: (title, amount, window, per) => `${title}: ${win("ka", window)} ${amount}-მდე${per ? ` (ცალ-ცალკე თითოეულზე: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "არასოდეს" : "ყოველ ჯერზე ჯერ გეკითხებათ"}${per ? ` (ცალ-ცალკე თითოეულზე: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "ამის ზემოთ უარყოფილია" : "ამის ზემოთ გეკითხებათ"),
    moneyAsks: "ყოველ ჯერზე ჯერ გეკითხებათ",
    moneyRefused: (title) => `${title}: ყოველ ჯერზე უარყოფილია`,
  },
  hy: {
    upTo: (title, amount, window, per) => `${title}: ${win("hy", window)} մինչև ${amount}${per ? ` (առանձին յուրաքանչյուրի համար՝ ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "երբեք" : "ամեն անգամ նախ հարցնում է ձեզ"}${per ? ` (առանձին յուրաքանչյուրի համար՝ ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "դրանից ավելին մերժվում է" : "դրանից ավելիի համար հարցնում է ձեզ"),
    moneyAsks: "ամեն անգամ նախ հարցնում է ձեզ",
    moneyRefused: (title) => `${title}: ամեն անգամ մերժվում է`,
    join: "․ ",
  },
  az: {
    upTo: (title, amount, window, per) => `${title}: ${win("az", window)} ${amount}-dək${per ? ` (hər biri üçün ayrıca: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "heç vaxt" : "hər dəfə əvvəlcə sizdən soruşur"}${per ? ` (hər biri üçün ayrıca: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "bundan yuxarısı rədd edilir" : "bundan yuxarısı üçün sizdən soruşur"),
    moneyAsks: "hər dəfə əvvəlcə sizdən soruşur",
    moneyRefused: (title) => `${title}: hər dəfə rədd edilir`,
  },
  bn: {
    upTo: (title, amount, window, per) => `${title}: ${win("bn", window)} ${amount} পর্যন্ত${per ? ` (প্রতিটির জন্য আলাদাভাবে: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "কখনও না" : "প্রতিবার আগে আপনাকে জিজ্ঞেস করে"}${per ? ` (প্রতিটির জন্য আলাদাভাবে: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "এর বেশি হলে প্রত্যাখ্যাত হয়" : "এর বেশি হলে আপনাকে জিজ্ঞেস করে"),
    moneyAsks: "প্রতিবার আগে আপনাকে জিজ্ঞেস করে",
    moneyRefused: (title) => `${title}: প্রতিবার প্রত্যাখ্যাত হয়`,
  },
  ca: {
    upTo: (title, amount, window, per) => `${title}: fins a ${amount} ${win("ca", window)}${per ? ` per ${per}` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "mai" : "sempre et pregunta primer"}${per ? ` (per ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "per sobre, es rebutja" : "per sobre, et pregunta"),
    moneyAsks: "sempre et pregunta primer",
    moneyRefused: (title) => `${title}: es rebutja sempre`,
  },
  mk: {
    upTo: (title, amount, window, per) => `${title}: до ${amount} ${win("mk", window)}${per ? ` (посебно за секое: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "никогаш" : "секој пат прво те прашува"}${per ? ` (посебно за секое: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "над тоа се одбива" : "над тоа те прашува"),
    moneyAsks: "секој пат прво те прашува",
    moneyRefused: (title) => `${title}: секој пат се одбива`,
  },
  mn: {
    upTo: (title, amount, window, per) => `${title}: ${win("mn", window)} ${amount} хүртэл${per ? ` (тус бүрд тусад нь: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "хэзээ ч үгүй" : "удаа бүр эхлээд танаас асууна"}${per ? ` (тус бүрд тусад нь: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "түүнээс дээш татгалзана" : "түүнээс дээш танаас асууна"),
    moneyAsks: "удаа бүр эхлээд танаас асууна",
    moneyRefused: (title) => `${title}: удаа бүр татгалзана`,
  },
  ne: {
    upTo: (title, amount, window, per) => `${title}: ${win("ne", window)} ${amount} सम्म${per ? ` (प्रत्येकका लागि छुट्टै: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "कहिल्यै होइन" : "हरेक पटक पहिले तपाईंलाई सोध्छ"}${per ? ` (प्रत्येकका लागि छुट्टै: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "त्यसभन्दा माथि अस्वीकृत हुन्छ" : "त्यसभन्दा माथि तपाईंलाई सोध्छ"),
    moneyAsks: "हरेक पटक पहिले तपाईंलाई सोध्छ",
    moneyRefused: (title) => `${title}: हरेक पटक अस्वीकृत हुन्छ`,
  },
  km: {
    upTo: (title, amount, window, per) => `${title}៖ រហូតដល់ ${amount} ${win("km", window)}${per ? ` (ដាច់ដោយឡែកសម្រាប់នីមួយៗ៖ ${per})` : ""}`,
    none: (title, over, per) => `${title}៖ ${over === "refuse" ? "មិនដែល" : "សួរអ្នកជាមុនរាល់ដង"}${per ? ` (ដាច់ដោយឡែកសម្រាប់នីមួយៗ៖ ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "លើសពីនេះត្រូវបានបដិសេធ" : "លើសពីនេះសួរអ្នក"),
    moneyAsks: "សួរអ្នកជាមុនរាល់ដង",
    moneyRefused: (title) => `${title}៖ ត្រូវបានបដិសេធរាល់ដង`,
  },
  lo: {
    upTo: (title, amount, window, per) => `${title}: ສູງສຸດ ${amount} ${win("lo", window)}${per ? ` (ແຍກແຕ່ລະອັນ: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "ບໍ່ເຄີຍ" : "ຖາມທ່ານກ່ອນທຸກເທື່ອ"}${per ? ` (ແຍກແຕ່ລະອັນ: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "ເກີນນັ້ນຖືກປະຕິເສດ" : "ເກີນນັ້ນຖາມທ່ານ"),
    moneyAsks: "ຖາມທ່ານກ່ອນທຸກເທື່ອ",
    moneyRefused: (title) => `${title}: ຖືກປະຕິເສດທຸກເທື່ອ`,
  },
  tk: {
    upTo: (title, amount, window, per) => `${title}: ${win("tk", window)} ${amount} çenli${per ? ` (her biri üçin aýratyn: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "hiç haçan" : "her gezek ilki sizden soraýar"}${per ? ` (her biri üçin aýratyn: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "ondan artygy ret edilýär" : "ondan artygy üçin sizden soraýar"),
    moneyAsks: "her gezek ilki sizden soraýar",
    moneyRefused: (title) => `${title}: her gezek ret edilýär`,
  },
  hi: {
    upTo: (title, amount, window, per) => `${title}: ${win("hi", window)} ${amount} तक${per ? ` (हर एक के लिए अलग: ${per})` : ""}`,
    none: (title, over, per) => `${title}: ${over === "refuse" ? "कभी नहीं" : "हर बार पहले आपसे पूछता है"}${per ? ` (हर एक के लिए अलग: ${per})` : ""}`,
    past: (over) => (over === "refuse" ? "उससे ज़्यादा अस्वीकार होता है" : "उससे ज़्यादा पर आपसे पूछता है"),
    moneyAsks: "हर बार पहले आपसे पूछता है",
    moneyRefused: (title) => `${title}: हर बार अस्वीकार होता है`,
  },
};

// European Portuguese groups and spaces its figures as Portugal does ("1000", "50,00 €"); Intl's bare "pt" is Brazil's.
/**
 * A count total's money maximum, said after the count on a money rule's line: "so at most {0}", where {0} is the
 * maximum over the count's window, as the language's own sum line says an amount and its window (atMostOf). Each
 * language's words are the same 44 as KIFF's `AtMost` (kiff/cloud cardwords), so the notice and KIFF's Card say one
 * maximum the same way. A colon form where the language's order needs one.
 */
const AT_MOST: Partial<Record<Lang, string>> = {
  en: "so at most {0}",
  de: "also höchstens {0}",
  fr: "soit au plus {0}",
  es: "o sea, como máximo {0}",
  it: "quindi al massimo {0}",
  nl: "dus hooguit {0}",
  pl: "czyli najwyżej {0}",
  pt: "ou seja, no máximo {0}",
  "pt-BR": "ou seja, no máximo {0}",
  ar: "أي بحدّ أقصى {0}",
  he: "כלומר לכל היותר {0}",
  ur: "یعنی زیادہ سے زیادہ: {0}",
  bg: "тоест най-много {0}",
  ca: "és a dir, com a màxim {0}",
  cs: "tedy nejvýše {0}",
  el: "δηλαδή το πολύ {0}",
  et: "seega kõige rohkem {0}",
  hr: "dakle najviše {0}",
  hu: "vagyis legfeljebb: {0}",
  lt: "taigi daugiausia {0}",
  lv: "tātad ne vairāk kā {0}",
  ro: "adică cel mult {0}",
  sk: "teda najviac {0}",
  sl: "torej največ {0}",
  az: "yəni ən çoxu: {0}",
  bn: "অর্থাৎ সর্বোচ্চ: {0}",
  hi: "यानी अधिकतम: {0}",
  hy: "այսինքն՝ առավելագույնը {0}",
  id: "jadi paling banyak {0}",
  ja: "つまり上限: {0}",
  ka: "ანუ მაქსიმუმ: {0}",
  km: "ពោលគឺ យ៉ាងច្រើនបំផុត៖ {0}",
  ko: "즉 최대: {0}",
  lo: "ນັ້ນຄື ສູງສຸດ: {0}",
  mk: "односно најмногу {0}",
  mn: "өөрөөр хэлбэл дээд тал нь: {0}",
  ne: "अर्थात् बढीमा: {0}",
  sq: "pra, më së shumti {0}",
  "sr-Latn": "dakle, najviše {0}",
  th: "คือ สูงสุด: {0}",
  tk: "ýagny iň köp: {0}",
  tr: "yani en fazla: {0}",
  vi: "tức là tối đa {0}",
  "zh-Hant": "也就是最多：{0}",
};

const locale = (lang: Lang) => (lang === "en" ? "en-GB" : lang === "pt" ? "pt-PT" : lang);
const CURRENCY = /^[A-Z]{3}$/;

/**
 * A currency's minor unit, the exponent a Card's figure is in, from the same lists as planque's major amounts
 * (internal/planque/amounts.go): Stripe's zero- and three-decimal currencies, ISO 4217's two-decimal ones, and none for
 * the currencies Stripe treats as special cases (ISK, HUF, TWD, UGX) or any other, so a figure is never said at a guessed
 * scale. Never Intl's display precision, which is CLDR's (0 for HUF, IDR and COP) and would say 100 times the figure.
 */
const ZERO = new Set(["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "VND", "VUV", "XAF", "XOF", "XPF"]);
const THREE = new Set(["BHD", "JOD", "KWD", "OMR", "TND"]);
const SPECIAL = new Set(["ISK", "HUF", "TWD", "UGX"]);
const HUNDREDTHS = new Set(`AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BMD BND BOB BOV BRL
BSD BTN BWP BYN BZD CAD CDF CHE CHF CHW CNY COP COU CRC CUP CVE CZK DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP
GEL GHS GIP GMD GTQ GYD HKD HNL HTG HUF IDR ILS INR IRR JMD KES KGS KHR KPW KYD KZT LAK LBP LKR LRD LSL MAD
MDL MKD MMK MNT MOP MRU MUR MVR MWK MXN MXV MYR MZN NAD NGN NIO NOK NPR NZD PAB PEN PGK PHP PKR PLN QAR
RON RSD RUB SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TOP TRY TTD TWD TZS UAH
USD USN UYU UZS VES WST XCD YER ZAR ZMW ZWG`.split(/\s+/));

/** The currency's minor unit, or undefined when it isn't one a figure can be said in exactly. */
export function minorUnit(code: string): number | undefined {
  if (SPECIAL.has(code)) return undefined;
  if (ZERO.has(code)) return 0;
  if (THREE.has(code)) return 3;
  if (HUNDREDTHS.has(code)) return 2;
  return undefined;
}

/**
 * A name from the notice (a rule's title, a per-item label) as the line carries it, as plain text (plain.ts `line`):
 * no control, format or direction character, which could reorder or hide the figure beside it ("40" read as "04"),
 * keeping the joiners words need, and its spaces made one. Empty when nothing readable is left, so the rule gets no line.
 */
/** A `sum(…)` figure's number: `sum(fee)` is on `fee`. */
const SUM_OF = /^sum\(([^()]+)\)$/i;

/** The separator every language's figure line puts after the title ("Refunds: ", "Remboursements : ", "返金："). */
const AFTER_TITLE = /^(\s*[:：៖]\s*)/;

function nameOf(s: string | undefined): string | undefined {
  return s === undefined ? undefined : line(s);
}

/**
 * One figure's line ("Replies: up to 20 a day; past that, it asks you"), or undefined when it can't be said
 * exactly: a language without its words, no title, a `sum` with no valid currency, a per-item figure with no per label,
 * or a window a line doesn't name. `over` is the figure's own, else its rule's.
 * A money tool's figure under a rule that doesn't bound a call twice (`money`) never reads as a point under which calls
 * go alone, since KIFF then asks the owner before every money call where a Card covering it comes home: a refused one
 * says each one asks first ("Refunds: up to €50.00 a day; each one asks you first; past that, it's refused"), and one
 * that asks says every one does, its figure changing nothing the owner sees. `money` is set only for such a rule with a
 * figure that asks (noticeLimitLines): with no held Card, KIFF's refused Card refuses the ask itself, so no line may say
 * a call asks. A rule that bounds it twice is said as any rule.
 */
export function limitLine(l: AgreedLimit, ruleOver: "ask" | "refuse", names: LineNames, lang: Lang, money = false, most?: string): string | undefined {
  const w = WORDS[lang];
  // The line starts with the title, so its first letter is a capital, as the notice's own words may not be ("replies to customers").
  const named = nameOf(names.title);
  const title = named ? named.charAt(0).toLocaleUpperCase(locale(lang)) + named.slice(1) : "";
  if (!w || !title) return undefined;
  if (!(l.window in EN_WINDOW)) return undefined;
  const per = l.per !== undefined ? nameOf(names.perLabel) : undefined;
  if (l.per !== undefined && !per) return undefined;
  const over = l.over ?? ruleOver;
  // Every call asks: said once for the tool, whichever number the figure is on.
  if (money && over === "ask") return w.none(title, over, per);
  const figure = nameOf(names.figure);
  // A side number's 0 is a figure like any other ("fee up to €0.00 each time"): never "never", said of the whole tool.
  if (l.limit === 0 && !figure) return w.none(title, over, per);
  let amount: string;
  if (l.quantity === "count") {
    amount = new Intl.NumberFormat(locale(lang)).format(l.limit);
  } else {
    const said = moneyOf(l.limit, names.currency, lang);
    if (said === undefined) return undefined;
    amount = said;
  }
  const join = w.join ?? "; ";
  let upTo = w.upTo(title, amount, l.window as Window, per);
  if (figure) {
    // The number's name goes before the figure, after the title's separator, as KIFF's Card puts it ("Refunds: fee up to
    // €9.00 each time"); a language whose line doesn't start so can't say it exactly, so it isn't said.
    const sep = upTo.startsWith(title) ? AFTER_TITLE.exec(upTo.slice(title.length)) : null;
    const after = sep?.[1];
    if (after === undefined) return undefined;
    upTo = `${title}${after}${figure} ${upTo.slice(title.length + after.length)}`;
  }
  return `${upTo}${join}${most ? `${most}${join}` : ""}${money ? `${w.moneyAsks}${join}` : ""}${w.past(over)}`;
}

/**
 * A figure in a currency's minor units, said in money: by its ISO exponent, 5000 in EUR is €50.00, in JPY ¥5,000, in
 * KWD 5.000; written at exactly that many decimals, so what's said is the figure, never rounded. Undefined without a
 * valid currency.
 */
function moneyOf(minor: number, currency: string | undefined, lang: Lang): string | undefined {
  if (!currency || !CURRENCY.test(currency)) return undefined;
  const digits = minorUnit(currency);
  if (digits === undefined) return undefined;
  try {
    return new Intl.NumberFormat(locale(lang), { style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(minor / 10 ** digits);
  } catch { return undefined; }
}

/**
 * A count total's money maximum on a rule bounded twice ("so at most €50.00 a day"): the count times the cap on each
 * call's amount (`cap`, in the currency's minor units), over the count's window, in KIFF's own words for it (AT_MOST).
 * The amount and its window are in the order the language's own figure line puts them (upTo): "€50.00 a day", "1日€50.00".
 * Undefined when the language has no words for it, or the money can't be said exactly.
 */
function atMostOf(count: AgreedLimit, cap: number, currency: string | undefined, lang: Lang): string | undefined {
  const w = WORDS[lang], words = AT_MOST[lang];
  if (!w || !words || !(count.window in EN_WINDOW) || count.window === "call") return undefined;
  const amount = moneyOf(count.limit * cap, currency, lang);
  if (amount === undefined) return undefined;
  const window = (EIGHT_WINDOWS[lang] ?? WINDOWS[lang])?.[count.window as Window];
  if (!window) return undefined;
  // Where the language's line says the window before the amount, so does its maximum; Japanese writes them together.
  const probe = w.upTo("", "\u0000", count.window as Window);
  const first = probe.indexOf(window) >= 0 && probe.indexOf(window) < probe.indexOf("\u0000");
  const total = first ? `${window}${lang === "ja" ? "" : " "}${amount}` : `${amount} ${window}`;
  return words.replace("{0}", total);
}

/**
 * A rules notice with its own lines about a money tool taken out: a money tool's words on the notice are tafs cloud's
 * alone, its limit lines (noticeLimitLines), so nothing Coach writes about one reaches the owner, whatever it says. A
 * money tool is one whose rule has a figure on an amount, a checkout's pay aside, as noticeLimitLines reads it. Any line
 * naming one goes, whatever its `kept` says (Coach writes that too): only what the owner is shown changes, and Approve
 * still reads the notice as stored, a connection's line held to the grant's pins (rules.ts unpinnedConnection). Unchanged
 * when nothing goes.
 */
export function withoutMoneyLines(notice: Record<string, unknown>): Record<string, unknown> {
  const rules = rulesOf(notice);
  if (!rules || !Array.isArray(notice.lines)) return notice;
  const fold = (t: string) => t.trim().toLowerCase();
  const money = new Set(rules.filter((r) => !isCheckoutPay({ tool: r.tool }) && (r.limits ?? []).some((l) => l.quantity.startsWith("sum("))).map((r) => fold(r.tool)));
  if (!money.size) return notice;
  const lines = (notice.lines as unknown[]).filter((l) => {
    const line = (l ?? {}) as Record<string, unknown>;
    return !(Array.isArray(line.tools) && line.tools.some((t) => typeof t === "string" && money.has(fold(t))));
  });
  return lines.length === notice.lines.length ? notice : { ...notice, lines };
}

/** One limit line on a rules notice, for the apps to draw under its rule: the tool it limits, and the line. */
export interface NoticeLimitLine { tool: string; line: string }

/**
 * A rules notice's `limit_lines`, written by tafs cloud from its rules as the approval reads them (rulesOf): one line per
 * figure the owner agrees, in the rule's order, with the rule's `title` and a per-item figure's `per_label` as the
 * notice gives them (kiff/agents#709). KIFF's own count isn't the owner's figure, so it gets none, as rulesOf leaves it out.
 * A money tool's rule that bounds a call twice (a cap on each call's amount and a total above 0) is said figure by figure,
 * as any rule: KIFF runs the call on its own within its Cards. One that doesn't says every call asks, or is refused:
 * a figure that asks says only that every one asks (limitLine), with no figure and so no currency, once.
 * A money figure above 0 gets a line only in the currency KIFF's Card holds it in (`unitOf`, from the draft's Cards:
 * rules.ts `cardUnitOf`), with the Card's scale given and the one that currency's figures are in (KIFF reads a figure
 * with no scale at 0), since the Card is the boundary KIFF enforces. The
 * notice's own `currency` never sets it, nor the connection's. With no Card read, or a Card with no unit for the figure,
 * it gets none. A notice that isn't read whole, or a figure a line can't say exactly, gets none, and keeps the notice's
 * own check (`rules_unsaid`). Undefined when there's no line.
 */
export function noticeLimitLines(notice: Record<string, unknown>, lang: Lang, unitOf?: (tool: string, l: AgreedLimit) => CardUnit | undefined, amountOf?: (tool: string) => string | undefined): NoticeLimitLine[] | undefined {
  const rules = rulesOf(notice);
  if (!rules) return undefined;
  const given = notice.rules as Array<Record<string, unknown>>;
  const out: NoticeLimitLine[] = [];
  rules.forEach((r, i) => {
    const raw = given[i] ?? {};
    const title = typeof raw.title === "string" ? raw.title : "";
    // Each per-item figure's label, by the argument it counts for, as the notice wrote it beside that figure.
    const labels = new Map<string, string>();
    for (const l of Array.isArray(raw.limits) ? (raw.limits as Array<Record<string, unknown>>) : []) {
      if (typeof l?.per === "string" && typeof l.per_label === "string") labels.set(l.per, l.per_label);
    }
    // A money tool, as cardsFromRules reads one: a rule with a figure on an amount, a checkout's pay aside (its purchase
    // rule decides each purchase, never an ask on every call).
    // Where KIFF asks on every call (a rule not bounded twice, below), its figures say each call asks only where a held
    // Card comes home, a figure that asks (rules.ts moneyCardsOf): under a rule whose figures all refuse, KIFF's refused
    // Card refuses the money call's ask (kiff/cloud withOwnerAsk), so no line says it asks, and that draft stops at Approve
    // (ask_refused_rules), where the owner is asked. A money tool's lines
    // are these alone: the notice's own lines naming it are dropped (handler.ts), so the owner reads no other words for it.
    const moneyTool = !isCheckoutPay({ tool: r.tool }) && (r.limits ?? []).some((l) => l.quantity.startsWith("sum("));
    // KIFF lets a money call run on its own within the Cards covering it where they bound it twice, read together: a cap
    // on each call's amount and an owner's total above 0 over all its calls, a count or an amount, never one per item
    // (kiff/cloud BoundedMoney), each covering money opening saying `within`, which every money Card the rules build does
    // (rules.ts moneyCardsOf). The Cards hold the rule's figures and nothing else (rules.ts cardsKeepRule), so the rule
    // says it: then its figures are said as any rule's, the Card is the rule. Without both, KIFF asks before every call.
    // A sum bounds the call only on the argument its tool carries the amount under (amountOf: the connection's
    // amount_argument, which KIFF reads too); with the grants not read yet, any sum, since no money figure is said then.
    const amount = amountOf?.(r.tool);
    const onAmount = (l: AgreedLimit) => (amountOf ? l.quantity.trim().toLowerCase() === `sum(${amount})` : l.quantity.startsWith("sum("));
    const bounded = moneyTool && (r.limits ?? []).some((l) => l.window === "call" && onAmount(l))
      && (r.limits ?? []).some((l) => l.window !== "call" && l.limit > 0 && l.per === undefined && (l.quantity === "count" || onAmount(l)));
    const money = moneyTool && !bounded && (r.limits ?? []).some((l) => (l.over ?? r.over) === "ask");
    // Where its figures all refuse and don't bound a call twice, KIFF refuses every call, those under its figures too (no
    // held Card takes the money call's ask), so a figure would read as a point under which calls go: its one line says
    // every one is refused.
    if (moneyTool && !bounded && !money) {
      const w = WORDS[lang];
      const named = nameOf(title);
      if (w && named) out.push({ tool: r.tool, line: w.moneyRefused(named.charAt(0).toLocaleUpperCase(locale(lang)) + named.slice(1)) });
      return;
    }
    // A money figure's currency is its Card's unit alone, given with the scale the currency's figures are in: never the
    // notice's own. A Card with no scale is read by KIFF at scale 0, so a line at the currency's decimals would differ.
    const currencyOf = (l: AgreedLimit) => {
      const held = l.quantity !== "count" ? unitOf?.(r.tool, l) : undefined;
      return held && held.scale !== undefined && held.scale === minorUnit(held.unit) ? held.unit : undefined;
    };
    // Bounded twice by a count of calls, the money is at most the count times the cap on each call: the count's line says
    // that maximum, in the cap's currency, as KIFF's Card does (cardwords AtMost).
    // A total of the owner's only, never one per item; KIFF's own count isn't in the rules. With caps on two amounts,
    // which one is the call's money is KIFF's to know (the tool's amount argument): no maximum is said, and the count's
    // line with it.
    const caps = bounded ? (r.limits ?? []).filter((l) => l.window === "call" && onAmount(l)) : [];
    const cap = caps.length ? caps[0] : undefined;
    for (const l of r.limits ?? []) {
      const currency = currencyOf(l);
      const counted = cap && l.quantity === "count" && l.window !== "call" && l.limit > 0 && l.per === undefined;
      const most = counted && caps.length === 1 ? atMostOf(l, cap.limit, currencyOf(cap), lang) : undefined;
      // A maximum that can't be said exactly leaves the count unsaid too, so its line never reads as no money bound.
      if (counted && most === undefined) continue;
      // A sum on a number that isn't the call's amount (or any sum, where the tool names no amount) names that number.
      const side = moneyTool && amountOf && l.quantity !== "count" && !onAmount(l) ? SUM_OF.exec(l.quantity.trim())?.[1]?.trim() : undefined;
      const line = limitLine(l, r.over, { title, ...(currency ? { currency } : {}), ...(l.per !== undefined && labels.has(l.per) ? { perLabel: labels.get(l.per) } : {}), ...(side ? { figure: side } : {}) }, lang, money, most);
      // A money tool's figures that ask all say the same, that every one asks: said once.
      if (line && !out.some((o) => o.tool === r.tool && o.line === line)) out.push({ tool: r.tool, line });
    }
  });
  return out.length ? out : undefined;
}
