/**
 * The words for each way to pay (buy-route.ts WAYS, contracts/payment-ways.json), as an option of the ways question: what the
 * owner reads beside the box whose tick signs that way. tafs cloud draws them in place of the labels Coach wrote, so a label
 * can never describe another way than its value. A language with no words here yet reads them in English, never Coach's
 * labels. A pay's ways are Coach's pick on its agreed rule, never a question's tick, so these words are only for a card that still offers them.
 */
import type { Way } from "./buy-route.js";
import type { Lang } from "./words/index.js";

export const PAY_WAY_WORDS: Partial<Record<Lang, Record<Way, string>>> = {
  en: {
    shop_system: "A card made just for this order, through the shop's own system",
    card_on_page: "A card made just for this order, filled in on the shop's page",
    chrome_ready: "Your Chrome, where you pay yourself",
    shop_page: "The shop's own page, where you pay yourself",
  },
  ar: {
    shop_system: "بطاقة أُنشئت لهذا الطلب فقط، عبر نظام المتجر نفسه",
    card_on_page: "بطاقة أُنشئت لهذا الطلب فقط، تُدخَل في صفحة المتجر",
    chrome_ready: "Chrome الخاص بك، حيث تدفع بنفسك",
    shop_page: "صفحة المتجر نفسه، حيث تدفع بنفسك",
  },
  bg: {
    shop_system: "Карта, създадена само за тази поръчка, чрез собствената система на магазина",
    card_on_page: "Карта, създадена само за тази поръчка, въведена на страницата на магазина",
    chrome_ready: "Вашият Chrome, където плащате сами",
    shop_page: "Собствената страница на магазина, където плащате сами",
  },
  cs: {
    shop_system: "Karta vytvořená jen pro tuto objednávku, přes vlastní systém obchodu",
    card_on_page: "Karta vytvořená jen pro tuto objednávku, vyplněná na stránce obchodu",
    chrome_ready: "Váš Chrome, kde platíte vy",
    shop_page: "Vlastní stránka obchodu, kde platíte vy",
  },
  de: {
    shop_system: "Eine Karte nur für diese Bestellung, über das eigene System des Shops",
    card_on_page: "Eine Karte nur für diese Bestellung, auf der Seite des Shops eingegeben",
    chrome_ready: "Dein Chrome, wo du selbst bezahlst",
    shop_page: "Die eigene Seite des Shops, wo du selbst bezahlst",
  },
  es: {
    shop_system: "Una tarjeta creada solo para este pedido, a través del sistema propio de la tienda",
    card_on_page: "Una tarjeta creada solo para este pedido, introducida en la página de la tienda",
    chrome_ready: "Tu Chrome, donde pagas tú",
    shop_page: "La propia página de la tienda, donde pagas tú",
  },
  et: {
    shop_system: "Ainult selle tellimuse jaoks loodud kaart, poe enda süsteemi kaudu",
    card_on_page: "Ainult selle tellimuse jaoks loodud kaart, sisestatud poe lehel",
    chrome_ready: "Sinu Chrome, kus maksad ise",
    shop_page: "Poe enda leht, kus maksad ise",
  },
  fr: {
    shop_system: "Une carte créée uniquement pour cette commande, via le système de la boutique",
    card_on_page: "Une carte créée uniquement pour cette commande, saisie sur la page de la boutique",
    chrome_ready: "Votre Chrome, où vous payez vous-même",
    shop_page: "La page de la boutique, où vous payez vous-même",
  },
  he: {
    shop_system: "כרטיס שנוצר רק עבור ההזמנה הזו, דרך המערכת של החנות עצמה",
    card_on_page: "כרטיס שנוצר רק עבור ההזמנה הזו, מוזן בדף של החנות",
    chrome_ready: "ה-Chrome שלך, שבו התשלום נעשה על ידך",
    shop_page: "הדף של החנות עצמה, שבו התשלום נעשה על ידך",
  },
  hr: {
    shop_system: "Kartica izrađena samo za ovu narudžbu, putem vlastitog sustava trgovine",
    card_on_page: "Kartica izrađena samo za ovu narudžbu, unesena na stranici trgovine",
    chrome_ready: "Vaš Chrome, gdje plaćate sami",
    shop_page: "Vlastita stranica trgovine, gdje plaćate sami",
  },
  hu: {
    shop_system: "Csak ehhez a rendeléshez készült kártya, az áruház saját rendszerén keresztül",
    card_on_page: "Csak ehhez a rendeléshez készült kártya, az áruház oldalán megadva",
    chrome_ready: "A saját Chrome-od, ahol magad fizetsz",
    shop_page: "Az áruház saját oldala, ahol magad fizetsz",
  },
  id: {
    shop_system: "Kartu yang dibuat khusus untuk pesanan ini, melalui sistem toko itu sendiri",
    card_on_page: "Kartu yang dibuat khusus untuk pesanan ini, diisi di halaman toko",
    chrome_ready: "Chrome Anda, tempat Anda membayar sendiri",
    shop_page: "Halaman toko itu sendiri, tempat Anda membayar sendiri",
  },
  it: {
    shop_system: "Una carta creata solo per questo ordine, tramite il sistema del negozio",
    card_on_page: "Una carta creata solo per questo ordine, inserita nella pagina del negozio",
    chrome_ready: "Il tuo Chrome, dove paghi tu",
    shop_page: "La pagina del negozio, dove paghi tu",
  },
  ja: {
    shop_system: "この注文専用に作られたカード（ショップ独自の仕組みで支払い）",
    card_on_page: "この注文専用に作られたカード（ショップのページで入力）",
    chrome_ready: "あなたの Chrome（ご自身で支払い）",
    shop_page: "ショップのページ（ご自身で支払い）",
  },
  ko: {
    shop_system: "이 주문만을 위해 만든 카드, 쇼핑몰 자체 시스템으로 결제",
    card_on_page: "이 주문만을 위해 만든 카드, 쇼핑몰 페이지에 입력",
    chrome_ready: "내 Chrome, 직접 결제",
    shop_page: "쇼핑몰 페이지, 직접 결제",
  },
  km: {
    shop_system: "កាតដែលបង្កើតសម្រាប់តែការបញ្ជាទិញនេះ តាមរយៈប្រព័ន្ធផ្ទាល់របស់ហាង",
    card_on_page: "កាតដែលបង្កើតសម្រាប់តែការបញ្ជាទិញនេះ បំពេញនៅលើទំព័ររបស់ហាង",
    chrome_ready: "Chrome របស់អ្នក ដែលអ្នកបង់ប្រាក់ដោយខ្លួនឯង",
    shop_page: "ទំព័រផ្ទាល់របស់ហាង ដែលអ្នកបង់ប្រាក់ដោយខ្លួនឯង",
  },
  lt: {
    shop_system: "Tik šiam užsakymui sukurta kortelė, per pačios parduotuvės sistemą",
    card_on_page: "Tik šiam užsakymui sukurta kortelė, įvesta parduotuvės puslapyje",
    chrome_ready: "Jūsų Chrome, kur mokate jūs",
    shop_page: "Pačios parduotuvės puslapis, kur mokate jūs",
  },
  lv: {
    shop_system: "Karte, kas izveidota tikai šim pasūtījumam, ar paša veikala sistēmu",
    card_on_page: "Karte, kas izveidota tikai šim pasūtījumam, ievadīta veikala lapā",
    chrome_ready: "Tavs Chrome, kur maksā tu",
    shop_page: "Paša veikala lapa, kur maksā tu",
  },
  nl: {
    shop_system: "Een kaart speciaal voor deze bestelling, via het eigen systeem van de winkel",
    card_on_page: "Een kaart speciaal voor deze bestelling, ingevuld op de pagina van de winkel",
    chrome_ready: "Je eigen Chrome, waar je zelf betaalt",
    shop_page: "De eigen pagina van de winkel, waar je zelf betaalt",
  },
  pl: {
    shop_system: "Karta utworzona tylko dla tego zamówienia, przez system sklepu",
    card_on_page: "Karta utworzona tylko dla tego zamówienia, wpisana na stronie sklepu",
    chrome_ready: "Twój Chrome, w którym płatność jest po Twojej stronie",
    shop_page: "Strona sklepu, na której płatność jest po Twojej stronie",
  },
  pt: {
    shop_system: "Um cartão criado só para esta encomenda, através do sistema da própria loja",
    card_on_page: "Um cartão criado só para esta encomenda, preenchido na página da loja",
    chrome_ready: "O seu Chrome, onde é você quem paga",
    shop_page: "A página da própria loja, onde é você quem paga",
  },
  "pt-BR": {
    shop_system: "Um cartão criado só para este pedido, pelo sistema da própria loja",
    card_on_page: "Um cartão criado só para este pedido, preenchido na página da loja",
    chrome_ready: "Seu Chrome, onde quem paga é você",
    shop_page: "A página da própria loja, onde quem paga é você",
  },
  ro: {
    shop_system: "Un card creat doar pentru această comandă, prin sistemul propriu al magazinului",
    card_on_page: "Un card creat doar pentru această comandă, completat pe pagina magazinului",
    chrome_ready: "Chrome-ul dvs., unde plătiți personal",
    shop_page: "Pagina proprie a magazinului, unde plătiți personal",
  },
  sk: {
    shop_system: "Karta vytvorená len pre túto objednávku, cez vlastný systém obchodu",
    card_on_page: "Karta vytvorená len pre túto objednávku, vyplnená na stránke obchodu",
    chrome_ready: "Váš Chrome, kde platíte vy",
    shop_page: "Vlastná stránka obchodu, kde platíte vy",
  },
  sl: {
    shop_system: "Kartica, ustvarjena samo za to naročilo, prek lastnega sistema trgovine",
    card_on_page: "Kartica, ustvarjena samo za to naročilo, vnesena na strani trgovine",
    chrome_ready: "Vaš Chrome, kjer plačate sami",
    shop_page: "Lastna stran trgovine, kjer plačate sami",
  },
  th: {
    shop_system: "บัตรที่สร้างขึ้นสำหรับคำสั่งซื้อนี้โดยเฉพาะ ผ่านระบบของร้านค้าเอง",
    card_on_page: "บัตรที่สร้างขึ้นสำหรับคำสั่งซื้อนี้โดยเฉพาะ กรอกในหน้าของร้านค้า",
    chrome_ready: "Chrome ของคุณ ซึ่งคุณชำระเงินเอง",
    shop_page: "หน้าของร้านค้าเอง ซึ่งคุณชำระเงินเอง",
  },
  tr: {
    shop_system: "Yalnızca bu sipariş için oluşturulan, mağazanın kendi sistemiyle kullanılan bir kart",
    card_on_page: "Yalnızca bu sipariş için oluşturulan, mağazanın sayfasına girilen bir kart",
    chrome_ready: "Kendi Chrome'unuz; ödemeyi siz yaparsınız",
    shop_page: "Mağazanın kendi sayfası; ödemeyi siz yaparsınız",
  },
  ur: {
    shop_system: "صرف اسی آرڈر کے لیے بنایا گیا کارڈ، دکان کے اپنے نظام کے ذریعے",
    card_on_page: "صرف اسی آرڈر کے لیے بنایا گیا کارڈ، جو دکان کے صفحے پر بھرا جاتا ہے",
    chrome_ready: "آپ کا Chrome، جہاں ادائیگی آپ کو خود کرنی ہوتی ہے",
    shop_page: "دکان کا اپنا صفحہ، جہاں ادائیگی آپ کو خود کرنی ہوتی ہے",
  },
  vi: {
    shop_system: "Thẻ được tạo riêng cho đơn hàng này, qua hệ thống riêng của cửa hàng",
    card_on_page: "Thẻ được tạo riêng cho đơn hàng này, điền trên trang của cửa hàng",
    chrome_ready: "Chrome của bạn, nơi bạn tự thanh toán",
    shop_page: "Trang riêng của cửa hàng, nơi bạn tự thanh toán",
  },
  "zh-Hant": {
    shop_system: "專為這筆訂單建立的卡，透過商店自己的系統",
    card_on_page: "專為這筆訂單建立的卡，在商店的頁面上填入",
    chrome_ready: "您的 Chrome，由您自己付款",
    shop_page: "商店自己的頁面，由您自己付款",
  },
  az: {
    shop_system: "Yalnız bu sifariş üçün yaradılmış kart, mağazanın öz sistemi ilə",
    card_on_page: "Yalnız bu sifariş üçün yaradılmış kart, mağazanın səhifəsində daxil edilir",
    chrome_ready: "Öz Chrome-unuz; ödənişi özünüz edirsiniz",
    shop_page: "Mağazanın öz səhifəsi; ödənişi özünüz edirsiniz",
  },
  bn: {
    shop_system: "শুধু এই অর্ডারের জন্য তৈরি একটি কার্ড, দোকানের নিজস্ব সিস্টেমের মাধ্যমে",
    card_on_page: "শুধু এই অর্ডারের জন্য তৈরি একটি কার্ড, দোকানের পেজে পূরণ করা",
    chrome_ready: "আপনার Chrome, যেখানে আপনি নিজে অর্থ পরিশোধ করেন",
    shop_page: "দোকানের নিজস্ব পেজ, যেখানে আপনি নিজে অর্থ পরিশোধ করেন",
  },
  ca: {
    shop_system: "Una targeta creada només per a aquesta comanda, a través del sistema propi de la botiga",
    card_on_page: "Una targeta creada només per a aquesta comanda, introduïda a la pàgina de la botiga",
    chrome_ready: "El teu Chrome, on pagues tu",
    shop_page: "La pàgina pròpia de la botiga, on pagues tu",
  },
  el: {
    shop_system: "Κάρτα φτιαγμένη μόνο για αυτή την παραγγελία, μέσω του συστήματος του καταστήματος",
    card_on_page: "Κάρτα φτιαγμένη μόνο για αυτή την παραγγελία, που συμπληρώνεται στη σελίδα του καταστήματος",
    chrome_ready: "Το Chrome σου, όπου πληρώνεις εσύ",
    shop_page: "Η σελίδα του ίδιου του καταστήματος, όπου πληρώνεις εσύ",
  },
  hi: {
    shop_system: "सिर्फ़ इस ऑर्डर के लिए बनाया गया कार्ड, दुकान के अपने सिस्टम से",
    card_on_page: "सिर्फ़ इस ऑर्डर के लिए बनाया गया कार्ड, जो दुकान के पेज पर भरा जाता है",
    chrome_ready: "आपका Chrome, जहाँ भुगतान आप ख़ुद करते हैं",
    shop_page: "दुकान का अपना पेज, जहाँ भुगतान आप ख़ुद करते हैं",
  },
  hy: {
    shop_system: "Միայն այս պատվերի համար ստեղծված քարտ՝ խանութի սեփական համակարգով",
    card_on_page: "Միայն այս պատվերի համար ստեղծված քարտ՝ լրացված խանութի էջում",
    chrome_ready: "Ձեր Chrome-ը, որտեղ ինքներդ եք վճարում",
    shop_page: "Խանութի սեփական էջը, որտեղ ինքներդ եք վճարում",
  },
  ka: {
    shop_system: "ბარათი, შექმნილი მხოლოდ ამ შეკვეთისთვის, მაღაზიის საკუთარი სისტემით",
    card_on_page: "ბარათი, შექმნილი მხოლოდ ამ შეკვეთისთვის, შეყვანილი მაღაზიის გვერდზე",
    chrome_ready: "თქვენი Chrome, სადაც თავად იხდით",
    shop_page: "მაღაზიის საკუთარი გვერდი, სადაც თავად იხდით",
  },
  lo: {
    shop_system: "ບັດທີ່ສ້າງຂຶ້ນສະເພາະສຳລັບຄຳສັ່ງຊື້ນີ້ ຜ່ານລະບົບຂອງຮ້ານເອງ",
    card_on_page: "ບັດທີ່ສ້າງຂຶ້ນສະເພາະສຳລັບຄຳສັ່ງຊື້ນີ້ ປ້ອນໃສ່ໃນໜ້າຂອງຮ້ານ",
    chrome_ready: "Chrome ຂອງທ່ານ ເຊິ່ງທ່ານຈ່າຍເງິນເອງ",
    shop_page: "ໜ້າຂອງຮ້ານເອງ ເຊິ່ງທ່ານຈ່າຍເງິນເອງ",
  },
  mk: {
    shop_system: "Картичка направена само за оваа нарачка, преку сопствениот систем на продавницата",
    card_on_page: "Картичка направена само за оваа нарачка, внесена на страницата на продавницата",
    chrome_ready: "Твојот Chrome, каде што ти плаќаш",
    shop_page: "Сопствената страница на продавницата, каде што ти плаќаш",
  },
  mn: {
    shop_system: "Зөвхөн энэ захиалгад зориулж үүсгэсэн карт, дэлгүүрийн өөрийн системээр",
    card_on_page: "Зөвхөн энэ захиалгад зориулж үүсгэсэн карт, дэлгүүрийн хуудсанд оруулна",
    chrome_ready: "Таны Chrome, та өөрөө төлбөрөө төлнө",
    shop_page: "Дэлгүүрийн өөрийн хуудас, та өөрөө төлбөрөө төлнө",
  },
  ne: {
    shop_system: "यो अर्डरका लागि मात्र बनाइएको कार्ड, पसलको आफ्नै प्रणालीमार्फत",
    card_on_page: "यो अर्डरका लागि मात्र बनाइएको कार्ड, पसलको पेजमा भरिएको",
    chrome_ready: "तपाईंको Chrome, जहाँ तपाईं आफैँ भुक्तानी गर्नुहुन्छ",
    shop_page: "पसलको आफ्नै पेज, जहाँ तपाईं आफैँ भुक्तानी गर्नुहुन्छ",
  },
  sq: {
    shop_system: "Një kartë e krijuar vetëm për këtë porosi, përmes sistemit të vetë dyqanit",
    card_on_page: "Një kartë e krijuar vetëm për këtë porosi, e plotësuar në faqen e dyqanit",
    chrome_ready: "Chrome-i juaj, ku paguani vetë",
    shop_page: "Faqja e vetë dyqanit, ku paguani vetë",
  },
  "sr-Latn": {
    shop_system: "Kartica napravljena samo za ovu porudžbinu, preko sopstvenog sistema prodavnice",
    card_on_page: "Kartica napravljena samo za ovu porudžbinu, uneta na stranici prodavnice",
    chrome_ready: "Vaš Chrome, gde plaćate sami",
    shop_page: "Sopstvena stranica prodavnice, gde plaćate sami",
  },
  tk: {
    shop_system: "Diňe şu sargyt üçin döredilen kart, dükanyň öz ulgamy arkaly",
    card_on_page: "Diňe şu sargyt üçin döredilen kart, dükanyň sahypasynda girizilýär",
    chrome_ready: "Öz Chrome-yňyz; tölegi özüňiz edýärsiňiz",
    shop_page: "Dükanyň öz sahypasy; tölegi özüňiz edýärsiňiz",
  },
};

/** The ways' words in lang, or in English when tafs has none for it yet: never Coach's labels. */
export function payWayWords(lang: Lang): Record<Way, string> {
  return PAY_WAY_WORDS[lang] ?? PAY_WAY_WORDS.en!;
}
