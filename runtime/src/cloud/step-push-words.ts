/**
 * What a step's push says (sweepYourSteps): a fixed line, never the taf's own words for the step, which could carry an
 * amount or an invoice, and Apple's push terms forbid those in a notification. The phone shows the step's words once it
 * fetches the step from tafs cloud, as it does a held call's. Every full language and each partial one written in full has
 * its own line (test/step-push-words.test.ts); a partial language still being written says English's, as its other lines do.
 */
import type { Lang } from "./words/index.js";

export const STEP_PUSH_WORDS: Partial<Record<Lang, { line: string; reminder: string }>> = {
  en: { line: "A step is waiting for you.", reminder: "Your step is still waiting." },
  de: { line: "Ein Schritt wartet auf dich.", reminder: "Dein Schritt wartet noch." },
  fr: { line: "Une étape vous attend.", reminder: "Votre étape attend toujours." },
  es: { line: "Un paso te espera.", reminder: "Tu paso sigue esperando." },
  it: { line: "Un passaggio ti aspetta.", reminder: "Il tuo passaggio è ancora in attesa." },
  pt: { line: "Há um passo à sua espera.", reminder: "O seu passo ainda está à espera." },
  nl: { line: "Er wacht een stap op je.", reminder: "Je stap wacht nog steeds." },
  pl: { line: "Czeka na ciebie krok.", reminder: "Twój krok wciąż czeka." },
  "pt-BR": { line: "Tem um passo esperando por você.", reminder: "Seu passo ainda está esperando." },
  ko: { line: "기다리는 단계가 있습니다.", reminder: "단계가 아직 기다리고 있습니다." },
  ja: { line: "あなたを待っているステップがあります。", reminder: "ステップがまだ待っています。" },
  et: { line: "Üks samm ootab sind.", reminder: "Sinu samm ootab endiselt." },
  lt: { line: "Jūsų laukia žingsnis.", reminder: "Jūsų žingsnis vis dar laukia." },
  lv: { line: "Tevi gaida solis.", reminder: "Tavs solis joprojām gaida." },
  cs: { line: "Čeká na vás krok.", reminder: "Váš krok stále čeká." },
  sk: { line: "Čaká na vás krok.", reminder: "Váš krok stále čaká." },
  sl: { line: "Na vas čaka korak.", reminder: "Vaš korak še vedno čaka." },
  hu: { line: "Egy lépés vár rád.", reminder: "A lépésed még mindig vár." },
  ro: { line: "Vă așteaptă un pas.", reminder: "Pasul dumneavoastră încă așteaptă." },
  bg: { line: "Чака ви стъпка.", reminder: "Стъпката ви все още чака." },
  hr: { line: "Čeka vas korak.", reminder: "Vaš korak još uvijek čeka." },
  tr: { line: "Sizi bekleyen bir adım var.", reminder: "Adımınız hâlâ bekliyor." },
  id: { line: "Ada langkah yang menunggu Anda.", reminder: "Langkah Anda masih menunggu." },
  vi: { line: "Có một bước đang chờ bạn.", reminder: "Bước của bạn vẫn đang chờ." },
  th: { line: "มีขั้นตอนหนึ่งรอคุณอยู่", reminder: "ขั้นตอนของคุณยังรออยู่" },
  "zh-Hant": { line: "有一個步驟在等您。", reminder: "您的步驟仍在等候。" },
  ar: { line: "هناك خطوة بانتظارك.", reminder: "خطوتك لا تزال بانتظارك." },
  he: { line: "שלב ממתין לך.", reminder: "השלב שלך עדיין ממתין." },
  ur: { line: "ایک مرحلہ آپ کا منتظر ہے۔", reminder: "آپ کا مرحلہ ابھی بھی منتظر ہے۔" },
};

/** The step push's fixed line in lang, English's where tafs has none yet. */
export function stepPushLine(lang: Lang, reminder: boolean): string {
  const w = STEP_PUSH_WORDS[lang] ?? STEP_PUSH_WORDS.en!;
  return reminder ? w.reminder : w.line;
}
