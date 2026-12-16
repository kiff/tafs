/**
 * A phone door's own greeting (design/phone-door-module.md §3.2): what its flow says before it records, and what it
 * says on a day past the door's limits. The owner writes the opening ("You've reached Acme's orders line"); tafs cloud
 * adds its own line, which the owner can't edit or leave out: that an AI assistant working for the business reads the
 * messages and prepares the replies, and how the call is kept (the voicemail path as built). chutchut keeps the whole and
 * says it as written.
 *
 * - The business is the account's own name (its brand kit's), never a name typed with the greeting.
 * - One line each, at most 1,000 characters, with no `<`, `>` or `&` (Connect may read those as speech markup).
 * - Only a language the flow's voices speak, and only one whose lines are worded: any other is refused, and the door
 *   keeps the instance's own greeting.
 * - The line names Amazon Web Services and the United States: true only while the flow and its transcription run in
 *   us-east-1. With a live conversation the line is a new one, never this one stretched.
 */

/** The languages the flow's voices speak, as chutchut takes them. */
export const GREETING_LANGUAGES = ["es-US", "es-MX", "es-ES", "en-US", "en-GB", "fr-FR", "fr-CA", "pt-BR", "de-DE", "it-IT"] as const;

/** tafs cloud's own line, said after the owner's opening, by the language's first part; `{business}` is the account's name. */
export const PHONE_GREETING_LINE: Readonly<Record<string, string>> = {
  es: "Un asistente de inteligencia artificial que trabaja para {business} lee los mensajes de esta línea y prepara las respuestas. Después del tono, deje un mensaje de hasta tres minutos. Amazon Web Services graba y transcribe su mensaje en Estados Unidos. La grabación se borra en menos de un día, y el texto se guarda con los mensajes de {business}. Amazon conserva la hora de la llamada y su número de teléfono durante veinticuatro meses. Cómo se trata la llamada está en kiff punto dev, en la página de privacidad de tafs.",
  en: "An AI assistant working for {business} reads the messages left on this line and prepares the replies. After the tone, leave a message of up to three minutes. Amazon Web Services records and transcribes your message in the United States. The recording is deleted within a day, and the text is kept with {business}'s messages. Amazon keeps the call's time and your number for twenty-four months. How the call is handled is at kiff dot dev, on the tafs privacy page.",
  fr: "Un assistant d'intelligence artificielle qui travaille pour {business} lit les messages laissés sur cette ligne et prépare les réponses. Après le bip, laissez un message de trois minutes au plus. Amazon Web Services enregistre et transcrit votre message aux États-Unis. L'enregistrement est supprimé en moins d'un jour, et le texte est conservé avec les messages de {business}. Amazon conserve l'heure de l'appel et votre numéro pendant vingt-quatre mois. La façon dont l'appel est traité est expliquée sur kiff point dev, à la page de confidentialité de tafs.",
  pt: "Um assistente de inteligência artificial que trabalha para {business} lê as mensagens deixadas nesta linha e prepara as respostas. Depois do sinal, deixe uma mensagem de até três minutos. A Amazon Web Services grava e transcreve sua mensagem nos Estados Unidos. A gravação é apagada em menos de um dia, e o texto fica guardado com as mensagens de {business}. A Amazon guarda o horário da ligação e o seu número por vinte e quatro meses. Como a ligação é tratada está em kiff ponto dev, na página de privacidade do tafs.",
  de: "Ein KI-Assistent, der für {business} arbeitet, liest die Nachrichten auf dieser Leitung und bereitet die Antworten vor. Sprechen Sie nach dem Signalton eine Nachricht von höchstens drei Minuten. Amazon Web Services nimmt Ihre Nachricht in den Vereinigten Staaten auf und transkribiert sie. Die Aufnahme wird innerhalb eines Tages gelöscht, und der Text wird bei den Nachrichten von {business} aufbewahrt. Amazon speichert die Uhrzeit des Anrufs und Ihre Nummer vierundzwanzig Monate lang. Wie der Anruf verarbeitet wird, steht auf kiff Punkt dev, auf der Datenschutzseite von tafs.",
  it: "Un assistente di intelligenza artificiale che lavora per {business} legge i messaggi lasciati su questa linea e prepara le risposte. Dopo il segnale acustico, lasci un messaggio di tre minuti al massimo. Amazon Web Services registra e trascrive il suo messaggio negli Stati Uniti. La registrazione viene cancellata entro un giorno, e il testo viene conservato con i messaggi di {business}. Amazon conserva l'ora della chiamata e il suo numero di telefono per ventiquattro mesi. Come viene trattata la chiamata è spiegato su kiff punto dev, nella pagina sulla privacy di tafs.",
};

/** What the door says on a day past its limits, in place of recording: every limit is per calendar day. */
export const PHONE_BUSY_LINE: Readonly<Record<string, string>> = {
  es: "La línea de {business} no puede recibir más mensajes hoy. Vuelva a llamar mañana.",
  en: "{business}'s line can't take any more messages today. Please call again tomorrow.",
  fr: "La ligne de {business} ne peut plus recevoir de messages aujourd'hui. Merci de rappeler demain.",
  pt: "A linha de {business} não pode receber mais mensagens hoje. Ligue de novo amanhã.",
  de: "Die Leitung von {business} kann heute keine Nachrichten mehr annehmen. Bitte rufen Sie morgen wieder an.",
  it: "La linea di {business} oggi non può ricevere altri messaggi. Richiami domani.",
};

/**
 * A voice's language whose country's privacy section isn't served yet: its lines are worded, but no greeting is set in
 * it until that section is (fr-CA waits on Canada's).
 */
export const GREETING_NOT_YET: ReadonlySet<string> = new Set(["fr-CA"]);

const MAX = 1000;
const OPENING = 300;
const NAME = 80;

export class GreetingError extends Error {
  constructor(public status: number, message: string, public code: "greeting_language" | "greeting_language_not_yet" | "greeting_no_business" | "greeting_opening" = "greeting_opening") {
    super(message);
  }
}

const said = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** The whole greeting and the busy line for an opening in a language, for the business, or why they can't be set. */
export function greetingText(opening: unknown, language: unknown, business: unknown): { text: string; busy: string; language: string } {
  const lang = typeof language === "string" ? language : "";
  if (!(GREETING_LANGUAGES as readonly string[]).includes(lang)) throw new GreetingError(400, `the greeting's language is one of ${GREETING_LANGUAGES.join(", ")}`, "greeting_language");
  const base = lang.split("-")[0]!;
  const line = PHONE_GREETING_LINE[base];
  const busyLine = PHONE_BUSY_LINE[base];
  if (!line || !busyLine || GREETING_NOT_YET.has(lang)) throw new GreetingError(409, "a greeting in this language isn't offered yet: the door says the line's own greeting", "greeting_language_not_yet");
  const name = said(business);
  if (!name || name.length > NAME || /[<>&{}]/.test(name)) throw new GreetingError(409, "the greeting names the business: give the account its name first, in its brand", "greeting_no_business");
  const first = said(opening);
  if (!first || first.length > OPENING) throw new GreetingError(400, `the opening: 1 to ${OPENING} characters`);
  if (/[<>&{}]/.test(first)) throw new GreetingError(400, "the opening has no <, >, &, { or }");
  const fill = (s: string) => s.replaceAll("{business}", name);
  const text = `${first} ${fill(line)}`;
  if (text.length > MAX) throw new GreetingError(400, `the greeting: at most ${MAX} characters`);
  return { text, busy: fill(busyLine), language: lang };
}

/**
 * The phone door's greeting setting in words, for the apps' sheet: its title, what it does, the field's hint and the
 * phone's prompt when it's signed, the button back to the line's own greeting, and why an opening with `<`, `>`, `&`,
 * `{` or `}` can't be saved (`markup`: the apps keep Save off then). By the person's language; a language without them gets none, and the apps draw no
 * sheet then, never their own words; the other languages are added as they are written.
 */
export const GREETING_SHEET: Readonly<Record<string, { title: string; line: string; hint: string; on_prompt: string; clear: string; markup: string }>> = {
  en: {
    title: "Greeting",
    line: "What callers hear before they leave a message. You write the opening. The sentence after it is always said: that an AI assistant reads the messages, and how the call is kept.",
    hint: "You've reached Acme's orders line.",
    on_prompt: "Set what callers hear on this taf's phone number",
    clear: "Use the line's own greeting",
    markup: "The opening can't contain these characters: < > & { }",
  },
  ar: {
    title: "التحية",
    line: "ما يسمعه المتصلون قبل أن يتركوا رسالة. أنت تكتب الافتتاحية. أما الجملة التي تليها فتُقال دائمًا: أن مساعدًا بالذكاء الاصطناعي يقرأ الرسائل، وكيف تُحفظ المكالمة.",
    hint: "لقد وصلت إلى خط الطلبات لدى Acme.",
    on_prompt: "تحديد ما يسمعه المتصلون على رقم هاتف هذا الـ taf",
    clear: "استخدام التحية الأصلية للخط",
    markup: "لا يمكن أن تحتوي الافتتاحية على هذه الرموز: < > & { }",
  },
  az: {
    title: "Salamlama",
    line: "Zəng edənlərin mesaj qoymazdan əvvəl eşitdikləri. Girişi siz yazırsınız. Ondan sonrakı cümlə həmişə səslənir: mesajları süni intellekt köməkçisinin oxuduğu və zəngin necə saxlandığı.",
    hint: "Acme-nin sifariş xəttinə zəng etmisiniz.",
    on_prompt: "Bu taf-ın telefon nömrəsində zəng edənlərin eşitdiklərini təyin edin",
    clear: "Xəttin öz salamlamasından istifadə edin",
    markup: "Girişdə bu simvollar ola bilməz: < > & { }",
  },
  bg: {
    title: "Поздрав",
    line: "Какво чуват обаждащите се, преди да оставят съобщение. Вие пишете началото. Изречението след него се казва винаги: че AI асистент чете съобщенията и как се пази обаждането.",
    hint: "Свързахте се с линията за поръчки на Acme.",
    on_prompt: "Задаване на това, което чуват обаждащите се на телефонния номер на този taf",
    clear: "Използване на собствения поздрав на линията",
    markup: "Началото не може да съдържа тези знаци: < > & { }",
  },
  bn: {
    title: "অভিবাদন",
    line: "বার্তা রাখার আগে কলকারীরা যা শোনেন। শুরুর অংশটি আপনি লেখেন। তার পরের বাক্যটি সবসময় বলা হয়: একটি AI সহকারী বার্তাগুলো পড়ে, এবং কলটি কীভাবে রাখা হয়।",
    hint: "আপনি Acme-এর অর্ডার লাইনে পৌঁছেছেন।",
    on_prompt: "এই taf-এর ফোন নম্বরে কলকারীরা কী শুনবেন তা সেট করুন",
    clear: "লাইনের নিজস্ব অভিবাদন ব্যবহার করুন",
    markup: "শুরুর অংশে এই চিহ্নগুলো থাকতে পারে না: < > & { }",
  },
  ca: {
    title: "Salutació",
    line: "El que senten les persones que truquen abans de deixar un missatge. Tu escrius l'inici. La frase que ve després es diu sempre: que un assistent d'IA llegeix els missatges i com es conserva la trucada.",
    hint: "Ha trucat a la línia de comandes d'Acme.",
    on_prompt: "Defineix el que senten les persones que truquen al número de telèfon d'aquest taf",
    clear: "Fes servir la salutació pròpia de la línia",
    markup: "L'inici no pot contenir aquests caràcters: < > & { }",
  },
  cs: {
    title: "Pozdrav",
    line: "Co volající uslyší, než zanechají zprávu. Úvod píšete vy. Věta po něm zazní vždy: že zprávy čte asistent s AI a jak se hovor uchovává.",
    hint: "Dovolali jste se na linku objednávek firmy Acme.",
    on_prompt: "Nastavit, co volající uslyší na telefonním čísle tohoto tafu",
    clear: "Použít vlastní pozdrav linky",
    markup: "Úvod nemůže obsahovat tyto znaky: < > & { }",
  },
  de: {
    title: "Begrüßung",
    line: "Was Anrufende hören, bevor sie eine Nachricht hinterlassen. Den Anfang schreibst du. Der Satz danach wird immer gesagt: dass ein KI-Assistent die Nachrichten liest und wie der Anruf aufbewahrt wird.",
    hint: "Sie sind mit der Bestellhotline von Acme verbunden.",
    on_prompt: "Festlegen, was Anrufende unter der Telefonnummer dieses tafs hören",
    clear: "Die eigene Begrüßung der Leitung verwenden",
    markup: "Der Anfang darf diese Zeichen nicht enthalten: < > & { }",
  },
  el: {
    title: "Χαιρετισμός",
    line: "Τι ακούνε όσοι καλούν πριν αφήσουν μήνυμα. Την αρχή τη γράφεις εσύ. Η πρόταση που ακολουθεί λέγεται πάντα: ότι ένας βοηθός AI διαβάζει τα μηνύματα και πώς φυλάσσεται η κλήση.",
    hint: "Καλέσατε τη γραμμή παραγγελιών της Acme.",
    on_prompt: "Ορισμός του τι ακούνε όσοι καλούν στον αριθμό τηλεφώνου αυτού του taf",
    clear: "Χρήση του χαιρετισμού της ίδιας της γραμμής",
    markup: "Η αρχή δεν μπορεί να περιέχει αυτούς τους χαρακτήρες: < > & { }",
  },
  es: {
    title: "Saludo",
    line: "Lo que oyen quienes llaman antes de dejar un mensaje. Tú escribes el comienzo. La frase que sigue se dice siempre: que un asistente de IA lee los mensajes y cómo se guarda la llamada.",
    hint: "Ha llamado a la línea de pedidos de Acme.",
    on_prompt: "Definir lo que oyen quienes llaman al número de teléfono de este taf",
    clear: "Usar el saludo propio de la línea",
    markup: "El comienzo no puede contener estos caracteres: < > & { }",
  },
  et: {
    title: "Tervitus",
    line: "Mida helistajad kuulevad enne sõnumi jätmist. Alguse kirjutad sina. Sellele järgnev lause öeldakse alati: et sõnumeid loeb AI-assistent ja kuidas kõnet hoitakse.",
    hint: "Olete jõudnud Acme tellimuste liinile.",
    on_prompt: "Määra, mida helistajad selle tafi telefoninumbril kuulevad",
    clear: "Kasuta liini enda tervitust",
    markup: "Algus ei tohi sisaldada neid märke: < > & { }",
  },
  fr: {
    title: "Message d'accueil",
    line: "Ce que les appelants entendent avant de laisser un message. Vous écrivez le début. La phrase qui suit est toujours dite : qu'un assistant IA lit les messages, et comment l'appel est conservé.",
    hint: "Vous êtes bien sur la ligne commandes d'Acme.",
    on_prompt: "Définir ce que les appelants entendent au numéro de téléphone de ce taf",
    clear: "Utiliser le message d'accueil de la ligne",
    markup: "Le début ne peut pas contenir ces caractères : < > & { }",
  },
  he: {
    title: "פתיח",
    line: "מה ששומעים המתקשרים לפני שהם משאירים הודעה. הפתיחה נכתבת על ידך. המשפט שאחריה נאמר תמיד: שעוזר AI קורא את ההודעות, ואיך השיחה נשמרת.",
    hint: "הגעת לקו ההזמנות של Acme.",
    on_prompt: "הגדרת מה שהמתקשרים שומעים במספר הטלפון של ה-taf הזה",
    clear: "שימוש בפתיח של הקו עצמו",
    markup: "הפתיחה לא יכולה להכיל את התווים האלה: < > & { }",
  },
  hi: {
    title: "अभिवादन",
    line: "संदेश छोड़ने से पहले कॉल करने वाले क्या सुनते हैं। शुरुआत आप लिखते हैं। उसके बाद का वाक्य हमेशा कहा जाता है: कि एक AI सहायक संदेश पढ़ता है, और कॉल को कैसे रखा जाता है।",
    hint: "आप Acme की ऑर्डर लाइन पर पहुँचे हैं।",
    on_prompt: "इस taf के फ़ोन नंबर पर कॉल करने वाले क्या सुनें, यह सेट करें",
    clear: "लाइन का अपना अभिवादन इस्तेमाल करें",
    markup: "शुरुआत में ये चिह्न नहीं हो सकते: < > & { }",
  },
  hr: {
    title: "Pozdrav",
    line: "Što pozivatelji čuju prije nego što ostave poruku. Početak pišete vi. Rečenica nakon njega izgovara se uvijek: da poruke čita AI asistent i kako se poziv čuva.",
    hint: "Dobili ste liniju za narudžbe tvrtke Acme.",
    on_prompt: "Postavite što pozivatelji čuju na telefonskom broju ovog tafa",
    clear: "Koristi vlastiti pozdrav linije",
    markup: "Početak ne smije sadržavati ove znakove: < > & { }",
  },
  hu: {
    title: "Üdvözlés",
    line: "Amit a hívók hallanak, mielőtt üzenetet hagynak. A kezdetét te írod. Az utána következő mondat mindig elhangzik: hogy egy MI-asszisztens olvassa az üzeneteket, és hogyan őrzik meg a hívást.",
    hint: "Az Acme rendelési vonalát hívta.",
    on_prompt: "Annak beállítása, mit hallanak a hívók ennek a tafnak a telefonszámán",
    clear: "A vonal saját üdvözlésének használata",
    markup: "A kezdet nem tartalmazhatja ezeket a karaktereket: < > & { }",
  },
  hy: {
    title: "Ողջույն",
    line: "Ինչ են լսում զանգողները՝ նախքան հաղորդագրություն թողնելը։ Սկիզբը գրում եք դուք։ Դրանից հետո եկող նախադասությունը միշտ հնչում է՝ որ հաղորդագրությունները կարդում է AI օգնականը, և ինչպես է պահվում զանգը։",
    hint: "Դուք զանգահարել եք Acme-ի պատվերների գիծ։",
    on_prompt: "Սահմանել, թե ինչ են լսում զանգողներն այս taf-ի հեռախոսահամարով",
    clear: "Օգտագործել գծի սեփական ողջույնը",
    markup: "Սկիզբը չի կարող պարունակել այս նշանները՝ < > & { }",
  },
  id: {
    title: "Salam pembuka",
    line: "Yang didengar penelepon sebelum meninggalkan pesan. Anda menulis pembukaannya. Kalimat sesudahnya selalu diucapkan: bahwa asisten AI membaca pesan-pesannya, dan bagaimana panggilan disimpan.",
    hint: "Anda terhubung ke saluran pesanan Acme.",
    on_prompt: "Atur apa yang didengar penelepon di nomor telepon taf ini",
    clear: "Gunakan salam pembuka bawaan saluran",
    markup: "Pembukaan tidak boleh berisi karakter ini: < > & { }",
  },
  it: {
    title: "Messaggio di benvenuto",
    line: "Ciò che sente chi chiama prima di lasciare un messaggio. L'inizio lo scrivi tu. La frase che segue viene detta sempre: che un assistente IA legge i messaggi, e come viene conservata la chiamata.",
    hint: "Ha raggiunto la linea ordini di Acme.",
    on_prompt: "Imposta cosa sente chi chiama il numero di telefono di questo taf",
    clear: "Usa il messaggio di benvenuto della linea",
    markup: "L'inizio non può contenere questi caratteri: < > & { }",
  },
  ja: {
    title: "応答メッセージ",
    line: "発信者がメッセージを残す前に聞く内容です。最初の部分はあなたが書きます。その後の一文は必ず流れます：AI アシスタントがメッセージを読むこと、そして通話がどのように保管されるか。",
    hint: "Acme のご注文窓口です。",
    on_prompt: "この taf の電話番号で発信者が聞く内容を設定",
    clear: "回線の既定の応答メッセージを使う",
    markup: "最初の部分には次の文字を使えません：< > & { }",
  },
  ka: {
    title: "მისალმება",
    line: "რას ისმენენ დამრეკები შეტყობინების დატოვებამდე. დასაწყისს თქვენ წერთ. მის შემდეგ მოსული წინადადება ყოველთვის ითქმის: რომ შეტყობინებებს AI ასისტენტი კითხულობს და როგორ ინახება ზარი.",
    hint: "თქვენ დაუკავშირდით Acme-ის შეკვეთების ხაზს.",
    on_prompt: "დააყენეთ, რას ისმენენ დამრეკები ამ taf-ის ტელეფონის ნომერზე",
    clear: "ხაზის საკუთარი მისალმების გამოყენება",
    markup: "დასაწყისი ვერ შეიცავს ამ სიმბოლოებს: < > & { }",
  },
  km: {
    title: "ការស្វាគមន៍",
    line: "អ្វីដែលអ្នកហៅចូលឮ មុនពេលទុកសារ។ អ្នកសរសេរផ្នែកចាប់ផ្តើម។ ប្រយោគបន្ទាប់ពីនោះត្រូវបាននិយាយជានិច្ច៖ ថាជំនួយការ AI អានសារ និងរបៀបដែលការហៅត្រូវបានរក្សាទុក។",
    hint: "អ្នកបានហៅមកខ្សែបញ្ជាទិញរបស់ Acme។",
    on_prompt: "កំណត់អ្វីដែលអ្នកហៅចូលឮនៅលើលេខទូរស័ព្ទរបស់ taf នេះ",
    clear: "ប្រើការស្វាគមន៍ផ្ទាល់របស់ខ្សែ",
    markup: "ផ្នែកចាប់ផ្តើមមិនអាចមានតួអក្សរទាំងនេះបានទេ៖ < > & { }",
  },
  ko: {
    title: "인사말",
    line: "전화한 사람이 메시지를 남기기 전에 듣는 내용입니다. 시작 부분은 직접 씁니다. 그 뒤의 문장은 항상 나옵니다: AI 어시스턴트가 메시지를 읽는다는 것과 통화가 어떻게 보관되는지입니다.",
    hint: "Acme 주문 전화입니다.",
    on_prompt: "이 taf의 전화번호로 전화한 사람이 듣는 내용 설정",
    clear: "회선 기본 인사말 사용",
    markup: "시작 부분에는 다음 문자를 쓸 수 없습니다: < > & { }",
  },
  lo: {
    title: "ຄຳທັກທາຍ",
    line: "ສິ່ງທີ່ຜູ້ໂທໄດ້ຍິນກ່ອນຝາກຂໍ້ຄວາມ. ທ່ານຂຽນສ່ວນເລີ່ມຕົ້ນ. ປະໂຫຍກທີ່ຕາມມາຈະຖືກເວົ້າສະເໝີ: ວ່າຜູ້ຊ່ວຍ AI ອ່ານຂໍ້ຄວາມ ແລະ ການໂທຖືກເກັບຮັກສາແນວໃດ.",
    hint: "ທ່ານໄດ້ໂທຫາສາຍສັ່ງຊື້ຂອງ Acme.",
    on_prompt: "ກຳນົດສິ່ງທີ່ຜູ້ໂທໄດ້ຍິນຢູ່ເບີໂທລະສັບຂອງ taf ນີ້",
    clear: "ໃຊ້ຄຳທັກທາຍຂອງສາຍເອງ",
    markup: "ສ່ວນເລີ່ມຕົ້ນບໍ່ສາມາດມີຕົວອັກສອນເຫຼົ່ານີ້: < > & { }",
  },
  lt: {
    title: "Pasisveikinimas",
    line: "Ką skambinantieji išgirsta prieš palikdami žinutę. Pradžią rašote jūs. Po jos einantis sakinys pasakomas visada: kad žinutes skaito DI asistentas ir kaip saugomas skambutis.",
    hint: "Paskambinote į Acme užsakymų liniją.",
    on_prompt: "Nustatyti, ką skambinantieji girdi šio taf telefono numeriu",
    clear: "Naudoti pačios linijos pasisveikinimą",
    markup: "Pradžioje negali būti šių ženklų: < > & { }",
  },
  lv: {
    title: "Sveiciens",
    line: "Ko zvanītāji dzird, pirms atstāj ziņu. Sākumu raksti tu. Teikums pēc tā tiek pateikts vienmēr: ka ziņas lasa MI asistents un kā zvans tiek glabāts.",
    hint: "Jūs sazvanījāt Acme pasūtījumu līniju.",
    on_prompt: "Iestatīt, ko zvanītāji dzird šī taf tālruņa numurā",
    clear: "Izmantot līnijas sveicienu",
    markup: "Sākumā nedrīkst būt šīs rakstzīmes: < > & { }",
  },
  mk: {
    title: "Поздрав",
    line: "Што слушаат повикувачите пред да остават порака. Почетокот го пишуваш ти. Реченицата по него секогаш се кажува: дека пораките ги чита AI асистент и како се чува повикот.",
    hint: "Ја добивте линијата за нарачки на Acme.",
    on_prompt: "Постави што слушаат повикувачите на телефонскиот број на овој taf",
    clear: "Користи го сопствениот поздрав на линијата",
    markup: "Почетокот не смее да ги содржи овие знаци: < > & { }",
  },
  mn: {
    title: "Мэндчилгээ",
    line: "Залгагчид мессеж үлдээхээсээ өмнө юу сонсох вэ. Эхлэлийг та бичнэ. Түүний дараах өгүүлбэр үргэлж хэлэгдэнэ: мессежүүдийг AI туслах уншдаг, мөн дуудлагыг хэрхэн хадгалдаг тухай.",
    hint: "Та Acme-ийн захиалгын шугамд холбогдлоо.",
    on_prompt: "Энэ taf-ын утасны дугаарт залгагчид юу сонсохыг тохируулах",
    clear: "Шугамын өөрийн мэндчилгээг ашиглах",
    markup: "Эхлэлд эдгээр тэмдэгт байж болохгүй: < > & { }",
  },
  ne: {
    title: "अभिवादन",
    line: "सन्देश छोड्नुअघि कल गर्नेहरूले के सुन्छन्। सुरुको भाग तपाईं लेख्नुहुन्छ। त्यसपछिको वाक्य सधैँ भनिन्छ: AI सहायकले सन्देशहरू पढ्छ, र कल कसरी राखिन्छ।",
    hint: "तपाईं Acme को अर्डर लाइनमा पुग्नुभएको छ।",
    on_prompt: "यो taf को फोन नम्बरमा कल गर्नेहरूले के सुन्छन् भनेर सेट गर्नुहोस्",
    clear: "लाइनको आफ्नै अभिवादन प्रयोग गर्नुहोस्",
    markup: "सुरुको भागमा यी चिन्हहरू हुन सक्दैनन्: < > & { }",
  },
  nl: {
    title: "Begroeting",
    line: "Wat bellers horen voordat ze een bericht achterlaten. Het begin schrijf je zelf. De zin daarna wordt altijd gezegd: dat een AI-assistent de berichten leest, en hoe het gesprek wordt bewaard.",
    hint: "U bent verbonden met de bestellijn van Acme.",
    on_prompt: "Instellen wat bellers horen op het telefoonnummer van deze taf",
    clear: "De eigen begroeting van de lijn gebruiken",
    markup: "Het begin mag deze tekens niet bevatten: < > & { }",
  },
  pl: {
    title: "Powitanie",
    line: "Co słyszą dzwoniący, zanim zostawią wiadomość. Początek piszesz Ty. Zdanie po nim pada zawsze: że wiadomości czyta asystent AI i jak przechowywane jest połączenie.",
    hint: "Dodzwonili się Państwo na linię zamówień Acme.",
    on_prompt: "Ustaw, co słyszą dzwoniący pod numerem telefonu tego tafa",
    clear: "Użyj powitania samej linii",
    markup: "Początek nie może zawierać tych znaków: < > & { }",
  },
  pt: {
    title: "Saudação",
    line: "O que ouvem as pessoas que ligam antes de deixarem uma mensagem. O início é escrito por si. A frase que se segue é sempre dita: que um assistente de IA lê as mensagens e como a chamada é guardada.",
    hint: "Ligou para a linha de encomendas da Acme.",
    on_prompt: "Definir o que ouvem as pessoas que ligam para o número de telefone deste taf",
    clear: "Usar a saudação da própria linha",
    markup: "O início não pode conter estes caracteres: < > & { }",
  },
  "pt-BR": {
    title: "Saudação",
    line: "O que as pessoas que ligam ouvem antes de deixar uma mensagem. Você escreve o início. A frase seguinte é sempre dita: que um assistente de IA lê as mensagens e como a ligação é guardada.",
    hint: "Você ligou para a linha de pedidos da Acme.",
    on_prompt: "Definir o que as pessoas que ligam ouvem no número de telefone deste taf",
    clear: "Usar a saudação da própria linha",
    markup: "O início não pode conter estes caracteres: < > & { }",
  },
  ro: {
    title: "Mesaj de întâmpinare",
    line: "Ce aud apelanții înainte să lase un mesaj. Începutul îl scrieți dumneavoastră. Fraza de după el se spune întotdeauna: că un asistent AI citește mesajele și cum este păstrat apelul.",
    hint: "Ați sunat la linia de comenzi Acme.",
    on_prompt: "Setați ce aud apelanții la numărul de telefon al acestui taf",
    clear: "Folosiți mesajul de întâmpinare al liniei",
    markup: "Începutul nu poate conține aceste caractere: < > & { }",
  },
  sk: {
    title: "Pozdrav",
    line: "Čo volajúci počujú, kým zanechajú správu. Úvod píšete vy. Veta po ňom zaznie vždy: že správy číta asistent s AI a ako sa hovor uchováva.",
    hint: "Dovolali ste sa na linku objednávok firmy Acme.",
    on_prompt: "Nastaviť, čo volajúci počujú na telefónnom čísle tohto tafu",
    clear: "Použiť vlastný pozdrav linky",
    markup: "Úvod nemôže obsahovať tieto znaky: < > & { }",
  },
  sl: {
    title: "Pozdrav",
    line: "Kaj klicatelji slišijo, preden pustijo sporočilo. Začetek napišete vi. Stavek za njim se izreče vedno: da sporočila bere pomočnik z UI in kako se klic hrani.",
    hint: "Poklicali ste linijo za naročila podjetja Acme.",
    on_prompt: "Nastavite, kaj klicatelji slišijo na telefonski številki tega tafa",
    clear: "Uporabi pozdrav same linije",
    markup: "Začetek ne sme vsebovati teh znakov: < > & { }",
  },
  sq: {
    title: "Përshëndetja",
    line: "Çfarë dëgjojnë telefonuesit përpara se të lënë një mesazh. Fillimin e shkruani ju. Fjalia pas tij thuhet gjithmonë: se mesazhet i lexon një asistent AI dhe si ruhet telefonata.",
    hint: "Keni arritur në linjën e porosive të Acme.",
    on_prompt: "Caktoni çfarë dëgjojnë telefonuesit në numrin e telefonit të këtij taf-i",
    clear: "Përdorni përshëndetjen e vetë linjës",
    markup: "Fillimi nuk mund të përmbajë këto shenja: < > & { }",
  },
  "sr-Latn": {
    title: "Pozdrav",
    line: "Šta pozivaoci čuju pre nego što ostave poruku. Početak pišete vi. Rečenica posle njega uvek se izgovara: da poruke čita AI asistent i kako se poziv čuva.",
    hint: "Dobili ste liniju za porudžbine firme Acme.",
    on_prompt: "Podesite šta pozivaoci čuju na broju telefona ovog tafa",
    clear: "Koristi sopstveni pozdrav linije",
    markup: "Početak ne sme da sadrži ove znakove: < > & { }",
  },
  th: {
    title: "คำทักทาย",
    line: "สิ่งที่ผู้โทรได้ยินก่อนฝากข้อความ คุณเขียนส่วนเริ่มต้นเอง ประโยคที่ตามมาจะพูดทุกครั้ง: ว่าผู้ช่วย AI อ่านข้อความ และการโทรถูกเก็บไว้อย่างไร",
    hint: "คุณได้ติดต่อสายรับคำสั่งซื้อของ Acme",
    on_prompt: "ตั้งค่าสิ่งที่ผู้โทรได้ยินที่หมายเลขโทรศัพท์ของ taf นี้",
    clear: "ใช้คำทักทายของสายเอง",
    markup: "ส่วนเริ่มต้นใช้อักขระเหล่านี้ไม่ได้: < > & { }",
  },
  tk: {
    title: "Salamlaşma",
    line: "Jaň edýänleriň habar galdyrmazdan öň eşidýän zatlary. Başlangyjyny siz ýazýarsyňyz. Ondan soňky sözlem hemişe aýdylýar: habarlary AI kömekçisiniň okaýandygy we jaňyň nähili saklanýandygy.",
    hint: "Siz Acme-niň sargyt liniýasyna jaň etdiňiz.",
    on_prompt: "Bu taf-yň telefon belgisinde jaň edýänleriň näme eşidýändigini belläň",
    clear: "Liniýanyň öz salamlaşmasyny ulanyň",
    markup: "Başlangyçda bu belgiler bolup bilmez: < > & { }",
  },
  tr: {
    title: "Karşılama",
    line: "Arayanların mesaj bırakmadan önce duyduğu şey. Başlangıcını siz yazarsınız. Ardından gelen cümle her zaman söylenir: mesajları bir yapay zekâ asistanının okuduğu ve aramanın nasıl saklandığı.",
    hint: "Acme'nin sipariş hattına ulaştınız.",
    on_prompt: "Bu taf'ın telefon numarasında arayanların ne duyacağını ayarlayın",
    clear: "Hattın kendi karşılamasını kullan",
    markup: "Başlangıç şu karakterleri içeremez: < > & { }",
  },
  ur: {
    title: "خیرمقدمی پیغام",
    line: "کال کرنے والے پیغام چھوڑنے سے پہلے کیا سنتے ہیں۔ آغاز آپ لکھتے ہیں۔ اس کے بعد والا جملہ ہمیشہ کہا جاتا ہے: کہ ایک AI اسسٹنٹ پیغامات پڑھتا ہے، اور کال کیسے رکھی جاتی ہے۔",
    hint: "آپ Acme کی آرڈر لائن پر پہنچ گئے ہیں۔",
    on_prompt: "اس taf کے فون نمبر پر کال کرنے والے کیا سنیں، یہ سیٹ کریں",
    clear: "لائن کا اپنا خیرمقدمی پیغام استعمال کریں",
    markup: "آغاز میں یہ علامات نہیں ہو سکتیں: < > & { }",
  },
  vi: {
    title: "Lời chào",
    line: "Những gì người gọi nghe trước khi để lại tin nhắn. Bạn viết phần mở đầu. Câu sau đó luôn được nói: rằng một trợ lý AI đọc các tin nhắn, và cuộc gọi được lưu giữ ra sao.",
    hint: "Quý khách đã gọi đến đường dây đặt hàng của Acme.",
    on_prompt: "Đặt những gì người gọi nghe ở số điện thoại của taf này",
    clear: "Dùng lời chào mặc định của đường dây",
    markup: "Phần mở đầu không được chứa các ký tự này: < > & { }",
  },
  "zh-Hant": {
    title: "問候語",
    line: "來電者留言前聽到的內容。開頭由您撰寫。接下來那一句一定會播放：由 AI 助理讀取留言，以及這通電話如何保存。",
    hint: "您好，這裡是 Acme 的訂購專線。",
    on_prompt: "設定來電者撥打這個 taf 的電話號碼時聽到的內容",
    clear: "使用這條線路原本的問候語",
    markup: "開頭不能包含這些字元：< > & { }",
  },
};

/**
 * The greeting setting's words on a phone door's view (`words.greeting`), or none: none where greetings aren't offered,
 * the account has no name to say, or the person's language has no words for the sheet yet. Each language offered is one
 * a greeting can be set in today, named in the person's language from the platform's locale data, with tafs cloud's
 * own line in it, the business named; `fixed_line` is that line in the greeting's language, or else the first offered.
 */
export function greetingWords(lang: string, set: { language: string } | undefined, business: string | undefined) {
  const sheet = GREETING_SHEET[lang] ?? GREETING_SHEET[lang.split("-")[0]!];
  const name = said(business);
  if (!sheet || !name || name.length > NAME || /[<>&{}]/.test(name)) return undefined;
  let names: Intl.DisplayNames | undefined;
  try { names = new Intl.DisplayNames([lang], { type: "language" }); } catch { names = undefined; }
  const languages = GREETING_LANGUAGES.filter((code) => !GREETING_NOT_YET.has(code) && PHONE_GREETING_LINE[code.split("-")[0]!])
    .map((code) => ({ code, name: names?.of(code) ?? code, fixed_line: PHONE_GREETING_LINE[code.split("-")[0]!]!.replaceAll("{business}", name) }));
  const current = languages.find((l) => l.code === set?.language) ?? languages[0]!;
  return { ...sheet, fixed_line: current.fixed_line, languages };
}
