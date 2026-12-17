import { describe, expect, it } from "vitest";
import { EVERY_CALL_CLAUSE_STARTS, EVERY_CALL_SPACED, EVERY_CALL_UNSPACED } from "../src/cloud/every-call-words.js";
import { limitLine } from "../src/cloud/limit_lines.js";
import { cardsFromRules, saysEveryCallAsks, saysRunsAlone, type AgreedRule } from "../src/cloud/rules.js";
import { RUNS_ALONE_SPACED, RUNS_ALONE_UNSPACED } from "../src/cloud/runs-alone-words.js";
import { LANGUAGES } from "../src/cloud/words/index.js";
import { EVERY_CALL_SAMPLES } from "./every-call-samples.js";

// Words that say every call of a money tool asks the owner, read in all 44 app languages: the eight rules.ts reads, and
// the other 36 (35, and pt-BR's own forms) in every-call-words.ts. A figure before the noun ("every refund over €5 asks
// you") is never every call.
describe("the words that say every call asks, in every app language", () => {
  it("has samples for each language it reads, and reads no language without them", () => {
    const read = [...Object.keys(EVERY_CALL_SPACED), ...Object.keys(EVERY_CALL_UNSPACED)];
    for (const lang of read) expect(EVERY_CALL_SAMPLES[lang], lang).toBeDefined();
    for (const lang of Object.keys(EVERY_CALL_SAMPLES)) expect(read, lang).toContain(lang);
  });

  for (const [lang, { yes, no }] of Object.entries(EVERY_CALL_SAMPLES)) {
    it(`${lang}: every call asking, and not with a figure or without "every"`, () => {
      for (const text of yes) expect(saysEveryCallAsks(text), text).toBe(true);
      for (const text of no) expect(saysEveryCallAsks(text), text).toBe(false);
    });
  }

  // A figure in the script's own digits is a figure, and a clause ends at the script's own punctuation (، ؛ ؟ ۔ । ॥ ։ ។ ៕ ； ：).
  it("reads a figure in each script's own digits, and stops a clause at each script's own punctuation", () => {
    for (const text of [
      "كل استرداد فوق ٥ يورو يسألك أولاً.", "۵ یورو سے زیادہ ہر رقم کی واپسی آپ سے پوچھتی ہے۔",
      "५ € से ऊपर का हर रिफ़ंड आपसे पूछता है।", "हर ५ € से ऊपर का रिफ़ंड आपसे पूछता है।",
      "५ यूरोभन्दा माथिको हरेक फिर्ता तपाईंलाई सोध्छ।", "৫ ইউরোর বেশি প্রতিটি রিফান্ড আপনাকে জিজ্ঞাসা করে।",
      "５ユーロを超えるすべての返金はあなたに確認します。", "超過５歐元的每筆退款都需要您的核准。",
      "การคืนเงินทุกรายการที่เกิน ๕ ยูโรถามคุณก่อน", "រាល់ការសងប្រាក់លើស ៥ អឺរ៉ូសួរអ្នក", "ທຸກການຄືນເງິນເກີນ ໕ ເອີໂຣຖາມທ່ານ",
      "ការសងប្រាក់វិញលើស ៥ € សួរអ្នកជាមុន។",
    ]) expect(saysEveryCallAsks(text), text).toBe(false);
    for (const text of [
      "प्रति दिन 50 € तक। हर रिफ़ंड पहले आपसे पूछता है।", "روزانہ 50 یورو تک۔ ہر رقم کی واپسی آپ سے پوچھتی ہے۔",
      "حتى 50 يورو يوميًا، وكل استرداد يسألك أولاً.",
      "रिफ़ंड की सीमा 50 € प्रतिदिन है। हर रिफ़ंड पहले आपसे पूछता है।", "ریفنڈ کی حد 50 € روزانہ ہے۔ ہر ریفنڈ پہلے آپ سے پوچھتا ہے۔",
      "Օրական 50 € սահմանաչափ։ Յուրաքանչյուր վերադարձ նախ ձեզ հարցնում է։",
    ]) expect(saysEveryCallAsks(text), text).toBe(true);
  });

  // A daily limit, then "and every … asks you", with no comma, reads as every call where the figure comes after the noun:
  // the guard is only for the languages that put it first (EVERY_CALL_CLAUSE_STARTS), and there their "and" ends it.
  it("reads a figure earlier in the sentence as no cap in languages that put the figure after the noun", () => {
    for (const text of [
      "Până la 50 € pe zi și fiecare rambursare te întreabă.", "Do 50 € denně a každá platba čeká na vaše schválení.",
      "Maks 50 € per hari dan setiap pembayaran menunggu persetujuan anda.", "Até 50 € por dia e cada reembolso pergunta a você.",
    ]) expect(saysEveryCallAsks(text), text).toBe(true);
    for (const [lang, { yes }] of Object.entries(EVERY_CALL_SAMPLES)) {
      if (EVERY_CALL_CLAUSE_STARTS[lang]) continue;
      expect(saysEveryCallAsks(`50 € ${yes[0]}`), `${lang}: 50 € ${yes[0]}`).toBe(true);
    }
  });

  // "<figure> a day and every … asks you" in each of the 20 figure-after languages, and in each of the
  // 16 guarded ones with its own "and" (ja and zh-Hant with 、/，).
  it("reads \"<figure> a day and every … asks you\" as every call in every language, the guarded ones by their own \"and\"", () => {
    for (const text of [
      "حتى 50 يورو يوميًا وكل استرداد يسألك أولاً.", "До 50 € на ден и всяко възстановяване първо ви пита.", "Fins a 50 € al dia i cada reemborsament et pregunta primer.",
      "Do 50 € denně a každá platba čeká na vaše schválení.", "Έως 50 € την ημέρα και κάθε επιστροφή σε ρωτά πρώτα.", "Kuni 50 € päevas ja iga tagasimakse küsib sinult kõigepealt.",
      "עד 50 € ביום וכל החזר שואל אותך קודם.", "Do 50 € dnevno i svaki povrat vas prvo pita.", "Maksimal 50 € per hari dan setiap pengembalian dana bertanya kepada Anda dulu.",
      "Iki 50 € per dieną ir kiekvienas grąžinimas pirmiausia klausia jūsų.", "Līdz 50 € dienā un katra atmaksa vispirms jautā jums.", "До 50 € дневно и секое враќање прво ве прашува.",
      "Până la 50 € pe zi și fiecare rambursare te întreabă.", "Do 50 € denne a každá refundácia sa vás najprv spýta.", "Do 50 € na dan in vsako vračilo vas najprej vpraša.",
      "Deri në 50 € në ditë dhe çdo rimbursim ju pyet fillimisht.", "Do 50 € dnevno i svaki povraćaj vas prvo pita.", "Tối đa 50 € mỗi ngày và mỗi khoản hoàn tiền đều hỏi bạn trước.",
      "Até 50 € por dia e cada reembolso pergunta a você.",
      "Günde en fazla 50 € ve her iade önce size sorar.", "Gündə ən çox 50 € və hər geri ödəniş əvvəlcə sizdən soruşur.", "Günde iň köp 50 € we her yzyna gaýtarma ilki sizden soraýar.",
      "Օրական մինչև 50 € և յուրաքանչյուր վերադարձ նախ ձեզ հարցնում է։", "დღეში 50 €-მდე და ყოველი დაბრუნება ჯერ გეკითხებათ.", "Өдөрт 50 € хүртэл бөгөөд буцаалт бүр танаас эхлээд асууна.",
      "Naponta legfeljebb 50 € és minden visszatérítés előbb téged kérdez.", "प्रतिदिन 50 € तक और हर रिफ़ंड पहले आपसे पूछता है।", "দিনে 50 € পর্যন্ত এবং প্রতিটি রিফান্ড আগে আপনাকে জিজ্ঞাসা করে।",
      "روزانہ 50 € تک اور ہر ریفنڈ پہلے آپ سے پوچھتا ہے۔", "दिनमा 50 € सम्म र हरेक फिर्ता पहिले तपाईंलाई सोध्छ।", "하루 50유로까지이고 모든 환불은 먼저 확인을 받습니다.",
      "上限は1日50ユーロで、すべての返金はまずあなたに確認します。", "每天上限 50 歐元，每一筆退款都會先詢問您。", "สูงสุด 50 € ต่อวัน และทุกการคืนเงินจะถามคุณก่อน",
      "ສູງສຸດ 50 € ຕໍ່ມື້ ແລະ ທຸກການຄືນເງິນ ຖາມທ່ານກ່ອນ.", "រហូតដល់ 50 € ក្នុងមួយថ្ងៃ ហើយរាល់ការសងប្រាក់វិញ សួរអ្នកជាមុន។",
    ]) expect(saysEveryCallAsks(text), text).toBe(true);
    for (const text of ["Refunds over €5 ask you first.", "Each refund over €5 asks you first.", "Every day, refunds up to €5 run."]) {
      expect(saysEveryCallAsks(text), text).toBe(false);
    }
  });

  it("reads Turkish and Azerbaijani capitals: İ lower-cased drops its combining dot", () => {
    expect(saysEveryCallAsks("Her iade önce SİZE sorar.")).toBe(true);
    expect(saysEveryCallAsks("HER İADE ÖNCE SİZE SORAR.")).toBe(true);
  });

  it("keeps the eight languages' figure cases as they were", () => {
    for (const text of [
      "Every refund over 50 EUR asks you first.", "Each refund past €5 waits for your approval.",
      "A refund over 50 EUR is refused. Every call is pinned to test mode.", "Listing and reading payments is open.",
      "Chaque remboursement de plus de 50 EUR attend votre accord.",
    ]) expect(saysEveryCallAsks(text), text).toBe(false);
    expect(saysEveryCallAsks("Coach caps refunds at €50 a day, and every refund asks you first.")).toBe(true);
  });

  // The case an inherited ask was once refused for (an Eval, 26 Nov): "every refund asks you first" in Hungarian over a €5
  // cap that takes the rule's ask. It is read, and says what KIFF does with every money call, so its Cards are built; the
  // same notice saying only a refund over €5 asks gives none (asks_unsaid).
  it("reads the Hungarian notice over an inherited €5 cap as every call, and builds its Cards", () => {
    const hu = "Minden visszatérítés előbb téged kérdez.";
    const inherited: AgreedRule[] = [{ tool: "create_refund", over: "ask", limits: [
      { quantity: "sum(amount)", window: "call", limit: 500 }, { quantity: "sum(amount)", window: "calendar_day", limit: 5000, over: "refuse" }] }];
    const grant = { id: "grt_x", request: { tools: [{ name: "create_refund", title: "Refund a charge" }] } } as never;
    expect(saysEveryCallAsks(hu)).toBe(true);
    expect(cardsFromRules([grant], inherited, "refunds-x", hu)[0]).toHaveProperty("cards");
    const over5 = "Minden 5 € feletti visszatérítés előbb téged kérdez.";
    expect(saysEveryCallAsks(over5)).toBe(false);
    expect(cardsFromRules([grant], inherited, "refunds-x", over5)[0]).toMatchObject({ unbuilt: "asks_unsaid" });
  });
});

// The words that say a call runs without the owner, in every app language (runs-alone-words.ts): a money tool's words that
// say them give no Cards, whatever else they say (a review of tafs#3620, 17 Dec).
describe("the words that say a call runs on its own, in every app language", () => {
  const SAMPLE: Record<string, string> = {
    en: "Up to €5 each runs on its own.", fr: "Jusqu'à 5 € il part tout seul.", de: "Bis 5 € läuft sie von selbst.", es: "Hasta 5 € va por sí solo.",
    it: "Fino a 5 € va da solo.", nl: "Tot 5 € gaat het vanzelf.", pl: "Do 5 € idzie samodzielnie.", pt: "Até 5 € segue sozinho.",
    "pt-BR": "Até 5 € segue sozinho.", ar: "حتى 5 € يتم تلقائيًا.", az: "5 €-yə qədər avtomatik olaraq gedir.", bg: "До 5 € минава автоматично.",
    bn: "5 € পর্যন্ত স্বয়ংক্রিয়ভাবে হয়।", ca: "Fins a 5 € va automàticament.", cs: "Do 5 € proběhne automaticky.", el: "Έως 5 € γίνεται αυτόματα.",
    et: "Kuni 5 € läheb automaatselt.", he: "עד 5 € זה עובר אוטומטית.", hi: "5 € तक अपने आप होता है।", hr: "Do 5 € ide automatski.",
    hu: "5 €-ig magától megy.", hy: "Մինչև 5 € ինքնաբերաբար է անցնում։", id: "Sampai 5 € berjalan otomatis.", ka: "5 €-მდე ავტომატურად გადის.",
    lt: "Iki 5 € vyksta automatiškai.", lv: "Līdz 5 € notiek automātiski.", mk: "До 5 € оди автоматски.", mn: "5 € хүртэл автоматаар явна.",
    ne: "5 € सम्म स्वचालित रूपमा हुन्छ।", ro: "Până la 5 € merge singură.", sk: "Do 5 € prebehne automaticky.", sl: "Do 5 € gre samodejno.",
    sq: "Deri në 5 € kalon automatikisht.", "sr-Latn": "Do 5 € ide automatski.", tk: "5 € çenli awtomatik geçýär.", tr: "5 €'ya kadar otomatik olarak geçer.",
    ur: "5 € تک خودکار طور پر ہوتا ہے۔", vi: "Đến 5 € thì tự động chạy.", ja: "5ユーロまでは自動で行います。", ko: "5유로까지는 자동으로 처리됩니다.",
    "zh-Hant": "5 歐元以內自動退款。", th: "ไม่เกิน 5 € ทำงานอัตโนมัติ", lo: "ບໍ່ເກີນ 5 € ເຮັດວຽກອັດຕະໂນມັດ", km: "រហូតដល់ 5 € ដំណើរការដោយស្វ័យប្រវត្តិ។",
  };

  it("has words for every app language, and a sentence each that reads as running on its own", () => {
    const read = [...Object.keys(RUNS_ALONE_SPACED), ...Object.keys(RUNS_ALONE_UNSPACED)];
    for (const lang of LANGUAGES) {
      expect(read, lang).toContain(lang);
      expect(saysRunsAlone(SAMPLE[lang]!), `${lang}: ${SAMPLE[lang]}`).toBe(true);
    }
  });

  it("never reads the words that say every call asks, nor tafs cloud's own money lines, as running on its own", () => {
    for (const [lang, { yes }] of Object.entries(EVERY_CALL_SAMPLES)) {
      for (const text of yes) expect(saysRunsAlone(text), `${lang}: ${text}`).toBe(false);
    }
    for (const text of ["Every refund asks you first.", "Chaque remboursement attend votre accord.", "Jede Erstattung wartet auf deine Zustimmung.",
      "Cada reembolso espera tu aprobación.", "Ogni rimborso aspetta la tua approvazione.", "Elke terugbetaling wacht op je goedkeuring.",
      "Każdy zwrot czeka na twoją zgodę.", "Cada reembolso espera a sua aprovação.", "Każdy zwrot pyta cię; ten sam limit co wczoraj.", "Fiecare rambursare te întreabă; o singură rambursare pe zi."]) {
      expect(saysRunsAlone(text), text).toBe(false);
    }
    const figures = [{ quantity: "sum(amount)", window: "call", limit: 5000, over: "refuse" as const }, { quantity: "sum(amount)", window: "calendar_day", limit: 20000, over: "ask" as const }];
    for (const lang of LANGUAGES) {
      for (const l of figures) {
        const line = limitLine(l, "ask", { title: "Refunds", currency: "EUR" }, lang, true);
        if (line) expect(saysRunsAlone(line), `${lang}: ${line}`).toBe(false);
      }
    }
  });
});
