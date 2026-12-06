/**
 * What a refused voice call start says, in every language the app speaks: one sentence per refusal that has approved
 * words, sent as the refusal's `line` (voiceRefusalLine). Written from the voice call words the apps ship, so the app and
 * tafs cloud say the same thing. A refusal with no line here keeps only its English `error`.
 */
export interface VoiceRefusalLines {
  /** no_plan: the account has no plan. */
  no_plan: string;
  /** company_limit: a Company account that lets voice use its spend limit is at that limit. */
  company_limit: string;
  /** voice_unavailable: the call's session or minutes couldn't be opened. */
  unavailable: string;
  /** voice_day_used: today's voice minutes are used. */
  day_used: string;
  /** voice_credits on a Solo account: no included minutes or credits left. */
  no_credits: string;
  /** voice_credits on a Company account whose voice stops at its credits. */
  no_credits_company: string;
}

export const VOICE_REFUSAL_LINES: Readonly<Record<string, VoiceRefusalLines>> = {
  "ar": {
    "no_plan": "المكالمات الصوتية تأتي مع خطة. اختر خطة لتتحدث إلى tafs لديك.",
    "company_limit": "بلغت شركتك حد الإنفاق الشهري. يمكن لمن يدير الفوترة رفعه.",
    "unavailable": "الصوت غير متاح الآن. حاول مرة أخرى بعد قليل.",
    "day_used": "لم تعد هناك دقائق صوتية متبقية اليوم.",
    "no_credits": "لم تعد هناك دقائق صوتية أو أرصدة متبقية لمكالمة. أضف حزمة، أو انتظر تجديد خطتك.",
    "no_credits_company": "لم تعد هناك أرصدة متبقية لمكالمة. يمكن لمن يدير الفوترة أن يسمح للمكالمات الصوتية باستخدام حد الإنفاق الشهري."
  },
  "az": {
    "no_plan": "Səsli zənglər planla gəlir. taf-larınızla danışmaq üçün plan seçin.",
    "company_limit": "Şirkətiniz aylıq xərc limitinə çatıb. Ödənişləri idarə edən şəxs onu artıra bilər.",
    "unavailable": "Səs hazırda mövcud deyil. Bir azdan yenidən cəhd edin.",
    "day_used": "Bu gün səs dəqiqəsi qalmayıb.",
    "no_credits": "Zəng üçün səs dəqiqəsi və ya kredit qalmayıb. Paket əlavə edin və ya planınızın yenilənməsini gözləyin.",
    "no_credits_company": "Zəng üçün kredit qalmayıb. Ödənişləri idarə edən şəxs səsli zənglərin aylıq xərc limitindən istifadə etməsinə icazə verə bilər."
  },
  "bg": {
    "no_plan": "Гласовите разговори идват с план. Изберете план, за да говорите с вашите tafs.",
    "company_limit": "Вашата компания достигна месечния си лимит на разходите. Този, който управлява плащанията, може да го увеличи.",
    "unavailable": "Гласът не е наличен в момента. Опитайте отново след малко.",
    "day_used": "Днес не остават гласови минути.",
    "no_credits": "Не остават гласови минути или кредити за разговор. Добавете пакет или изчакайте плана ви да се поднови.",
    "no_credits_company": "Не остават кредити за разговор. Този, който управлява плащанията, може да позволи гласовите разговори да използват месечния лимит на разходите."
  },
  "bn": {
    "no_plan": "ভয়েস কল একটি পরিকল্পনার সঙ্গে আসে। আপনার taf-এর সঙ্গে কথা বলতে একটি পরিকল্পনা বেছে নিন।",
    "company_limit": "আপনার কোম্পানি তার মাসিক খরচের সীমায় পৌঁছেছে। যিনি বিলিং পরিচালনা করেন তিনি এটি বাড়াতে পারেন।",
    "unavailable": "ভয়েস এখন পাওয়া যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।",
    "day_used": "আজ আর কোনো ভয়েস মিনিট বাকি নেই।",
    "no_credits": "কলের জন্য কোনো ভয়েস মিনিট বা ক্রেডিট বাকি নেই। একটি প্যাক যোগ করুন, অথবা আপনার পরিকল্পনা নবায়নের অপেক্ষা করুন।",
    "no_credits_company": "কলের জন্য কোনো ক্রেডিট বাকি নেই। যিনি বিলিং পরিচালনা করেন তিনি ভয়েস কলকে মাসিক খরচের সীমা ব্যবহার করতে দিতে পারেন।"
  },
  "ca": {
    "no_plan": "Les trucades de veu formen part d'un pla. Tria'n un per parlar amb els teus taf.",
    "company_limit": "La teva empresa ha arribat al seu límit de despesa mensual. Qui gestiona la facturació el pot pujar.",
    "unavailable": "La veu no està disponible ara mateix. Torna-ho a provar d'aquí a una estona.",
    "day_used": "Avui no queden minuts de veu.",
    "no_credits": "No queden minuts de veu ni crèdits per a una trucada. Afegeix un paquet o espera que es renovi el teu pla.",
    "no_credits_company": "No queden crèdits per a una trucada. Qui gestiona la facturació pot deixar que les trucades de veu facin servir el límit de despesa mensual."
  },
  "cs": {
    "no_plan": "Hlasové hovory jsou součástí tarifu. Vyberte si ho a mluvte se svými tafy.",
    "company_limit": "Vaše firma dosáhla svého měsíčního limitu útraty. Ten, kdo spravuje fakturaci, ho může zvýšit.",
    "unavailable": "Hlas teď není k dispozici. Zkuste to za chvíli.",
    "day_used": "Dnes už nezbývají žádné hlasové minuty.",
    "no_credits": "Na hovor nezbývají žádné hlasové minuty ani kredity. Přidejte balíček, nebo počkejte, až se váš tarif obnoví.",
    "no_credits_company": "Na hovor nezbývají žádné kredity. Ten, kdo spravuje fakturaci, může hlasovým hovorům povolit měsíční limit útraty."
  },
  "de": {
    "no_plan": "Sprachanrufe gehören zu einem Tarif. Wähl einen, um mit deinen tafs zu sprechen.",
    "company_limit": "Deine Firma hat ihr monatliches Ausgabenlimit erreicht. Wer die Abrechnung verwaltet, kann es erhöhen.",
    "unavailable": "Sprache ist gerade nicht verfügbar. Versuch es gleich noch einmal.",
    "day_used": "Heute sind keine Sprachminuten mehr übrig.",
    "no_credits": "Keine Sprachminuten oder Credits mehr für einen Anruf. Füg ein Paket hinzu oder warte, bis sich dein Tarif erneuert.",
    "no_credits_company": "Keine Credits mehr für einen Anruf. Wer die Abrechnung verwaltet, kann Sprachanrufe das monatliche Ausgabenlimit nutzen lassen."
  },
  "el": {
    "no_plan": "Οι φωνητικές κλήσεις συνοδεύουν ένα πρόγραμμα. Επίλεξε ένα για να μιλάς με τα tafs σου.",
    "company_limit": "Η εταιρεία σου έφτασε το μηνιαίο όριο δαπανών της. Όποιος διαχειρίζεται τη χρέωση μπορεί να το αυξήσει.",
    "unavailable": "Η φωνή δεν είναι διαθέσιμη αυτή τη στιγμή. Δοκίμασε ξανά σε λίγο.",
    "day_used": "Δεν έχουν μείνει λεπτά φωνής για σήμερα.",
    "no_credits": "Δεν έχουν μείνει λεπτά φωνής ή μονάδες για κλήση. Πρόσθεσε ένα πακέτο ή περίμενε να ανανεωθεί το πρόγραμμά σου.",
    "no_credits_company": "Δεν έχουν μείνει μονάδες για κλήση. Όποιος διαχειρίζεται τη χρέωση μπορεί να επιτρέψει στις φωνητικές κλήσεις να χρησιμοποιούν το μηνιαίο όριο δαπανών."
  },
  "en": {
    "no_plan": "Voice calls come with a plan. Choose one to talk to your tafs.",
    "company_limit": "Your company reached its monthly spend limit. Whoever manages billing can raise it.",
    "unavailable": "Voice isn't available right now. Try again in a moment.",
    "day_used": "No voice minutes left today.",
    "no_credits": "No voice minutes or credits left for a call. Add a pack, or wait for your plan to renew.",
    "no_credits_company": "No credits left for a call. Whoever manages billing can let voice calls use the monthly spend limit."
  },
  "es": {
    "no_plan": "Las llamadas de voz vienen con un plan. Elige uno para hablar con tus tafs.",
    "company_limit": "Tu empresa alcanzó su límite de gasto mensual. Quien gestiona la facturación puede subirlo.",
    "unavailable": "La voz no está disponible ahora mismo. Vuelve a intentarlo en un momento.",
    "day_used": "Hoy no quedan minutos de voz.",
    "no_credits": "No te quedan minutos de voz ni créditos para una llamada. Añade un paquete o espera a que se renueve tu plan.",
    "no_credits_company": "No quedan créditos para una llamada. Quien gestiona la facturación puede dejar que las llamadas de voz usen el límite de gasto mensual."
  },
  "et": {
    "no_plan": "Häälkõned kuuluvad paketti. Vali pakett, et oma tafidega rääkida.",
    "company_limit": "Sinu ettevõte jõudis oma kuise kululimiidini. Arveldust haldav inimene saab seda suurendada.",
    "unavailable": "Hääl pole praegu saadaval. Proovi hetke pärast uuesti.",
    "day_used": "Täna pole häälminuteid enam alles.",
    "no_credits": "Kõne jaoks pole häälminuteid ega krediite alles. Lisa krediidipakett või oota, kuni su pakett uueneb.",
    "no_credits_company": "Kõne jaoks pole krediite alles. Arveldust haldav inimene saab lubada häälkõnedel kasutada kuist kululimiiti."
  },
  "fr": {
    "no_plan": "Les appels vocaux sont inclus dans un forfait. Choisissez-en un pour parler à vos tafs.",
    "company_limit": "Votre entreprise a atteint son plafond de dépenses mensuel. La personne qui gère la facturation peut le relever.",
    "unavailable": "La voix n'est pas disponible pour le moment. Réessayez dans un instant.",
    "day_used": "Plus de minutes de voix aujourd'hui.",
    "no_credits": "Plus de minutes de voix ni de crédits pour un appel. Ajoutez un pack, ou attendez le renouvellement de votre forfait.",
    "no_credits_company": "Plus de crédits pour un appel. La personne qui gère la facturation peut permettre aux appels vocaux d'utiliser le plafond de dépenses mensuel."
  },
  "he": {
    "no_plan": "שיחות קול כלולות בתוכנית. בחירת תוכנית מאפשרת לדבר עם ה-taf שלך.",
    "company_limit": "החברה הגיעה למגבלת ההוצאה החודשית שלה. מי שמנהלים את החיוב יכולים להעלות אותה.",
    "unavailable": "שיחות קול לא זמינות כרגע. יש לנסות שוב בעוד רגע.",
    "day_used": "לא נותרו היום דקות קול.",
    "no_credits": "לא נותרו דקות קול או קרדיטים לשיחה. אפשר להוסיף חבילה או לחכות לחידוש התוכנית.",
    "no_credits_company": "לא נותרו קרדיטים לשיחה. מי שמנהלים את החיוב יכולים לאפשר לשיחות קול להשתמש במגבלת ההוצאה החודשית."
  },
  "hi": {
    "no_plan": "वॉइस कॉल प्लान के साथ आती हैं। अपने taf से बात करने के लिए एक प्लान चुनें।",
    "company_limit": "आपकी कंपनी अपनी मासिक खर्च सीमा तक पहुँच गई है। बिलिंग संभालने वाला व्यक्ति इसे बढ़ा सकता है।",
    "unavailable": "वॉइस अभी उपलब्ध नहीं है। थोड़ी देर में फिर कोशिश करें।",
    "day_used": "आज कोई वॉइस मिनट नहीं बचा।",
    "no_credits": "कॉल के लिए कोई वॉइस मिनट या क्रेडिट नहीं बचा। एक पैक जोड़ें, या अपने प्लान के रिन्यू होने का इंतज़ार करें।",
    "no_credits_company": "कॉल के लिए कोई क्रेडिट नहीं बचा। बिलिंग संभालने वाला व्यक्ति वॉइस कॉल को मासिक खर्च सीमा इस्तेमाल करने दे सकता है।"
  },
  "hr": {
    "no_plan": "Glasovni pozivi dolaze uz plan. Odaberite ga kako biste razgovarali sa svojim tafovima.",
    "company_limit": "Vaša je tvrtka dosegnula svoje mjesečno ograničenje potrošnje. Osoba koja upravlja naplatom može ga podići.",
    "unavailable": "Glas trenutačno nije dostupan. Pokušajte ponovno za trenutak.",
    "day_used": "Danas više nema glasovnih minuta.",
    "no_credits": "Za poziv više nema glasovnih minuta ni kredita. Dodajte paket ili pričekajte da se vaš plan obnovi.",
    "no_credits_company": "Za poziv više nema kredita. Osoba koja upravlja naplatom može glasovnim pozivima dopustiti korištenje mjesečnog ograničenja potrošnje."
  },
  "hu": {
    "no_plan": "A hanghívás egy csomaggal jár. Válassz egyet, hogy beszélhess a tafjaiddal.",
    "company_limit": "A céged elérte a havi költési limitjét. A számlázást kezelő megemelheti.",
    "unavailable": "A hang most nem érhető el. Próbáld újra egy kicsit később.",
    "day_used": "Mára nem maradt hangperc.",
    "no_credits": "Nem maradt hangperc vagy kredit hívásra. Adj hozzá egy kreditcsomagot, vagy várd meg, amíg az előfizetésed megújul.",
    "no_credits_company": "Nem maradt kredit hívásra. A számlázást kezelő engedélyezheti, hogy a hanghívások a havi költési limitet használják."
  },
  "hy": {
    "no_plan": "Ձայնային զանգերը տրվում են պլանի հետ։ Ընտրեք պլան՝ ձեր taf-երի հետ խոսելու համար։",
    "company_limit": "Ձեր ընկերությունը հասել է իր ամսական ծախսի սահմանաչափին։ Վճարումները կառավարողը կարող է այն բարձրացնել։",
    "unavailable": "Ձայնը հիմա հասանելի չէ։ Փորձեք մի պահ անց։",
    "day_used": "Այսօր ձայնային րոպեներ չեն մնացել։",
    "no_credits": "Զանգի համար ձայնային րոպեներ կամ կրեդիտներ չեն մնացել։ Ավելացրեք փաթեթ կամ սպասեք, մինչև ձեր պլանը թարմացվի։",
    "no_credits_company": "Զանգի համար կրեդիտներ չեն մնացել։ Վճարումները կառավարողը կարող է թույլ տալ, որ ձայնային զանգերն օգտագործեն ամսական ծախսի սահմանաչափը։"
  },
  "id": {
    "no_plan": "Panggilan suara tersedia dengan paket langganan. Pilih salah satu untuk berbicara dengan tafs Anda.",
    "company_limit": "Perusahaan Anda telah mencapai batas pengeluaran bulanannya. Orang yang mengelola tagihan dapat menaikkannya.",
    "unavailable": "Suara tidak tersedia saat ini. Coba lagi sebentar lagi.",
    "day_used": "Tidak ada menit suara tersisa hari ini.",
    "no_credits": "Tidak ada menit suara atau kredit tersisa untuk panggilan. Tambahkan paket, atau tunggu paket langganan Anda diperbarui.",
    "no_credits_company": "Tidak ada kredit tersisa untuk panggilan. Orang yang mengelola tagihan dapat mengizinkan panggilan suara memakai batas pengeluaran bulanan."
  },
  "it": {
    "no_plan": "Le chiamate vocali sono incluse in un piano. Scegline uno per parlare con i tuoi tafs.",
    "company_limit": "La tua azienda ha raggiunto il suo limite di spesa mensile. Chi gestisce la fatturazione può aumentarlo.",
    "unavailable": "La voce non è disponibile in questo momento. Riprova tra un attimo.",
    "day_used": "Oggi non restano minuti di voce.",
    "no_credits": "Non restano minuti di voce né crediti per una chiamata. Aggiungi un pacchetto o aspetta il rinnovo del tuo piano.",
    "no_credits_company": "Non restano crediti per una chiamata. Chi gestisce la fatturazione può consentire alle chiamate vocali di usare il limite di spesa mensile."
  },
  "ja": {
    "no_plan": "音声通話はプランに含まれます。tafsと話すにはプランを選択してください。",
    "company_limit": "会社が毎月の利用上限に達しました。請求を管理する人が上限を引き上げられます。",
    "unavailable": "現在、音声は使用できません。少し待ってからもう一度お試しください。",
    "day_used": "今日の音声の残り時間はありません。",
    "no_credits": "通話に使える音声の残り時間とクレジットがありません。パックを追加するか、プランの更新をお待ちください。",
    "no_credits_company": "通話に使えるクレジットがありません。請求を管理する人が、音声通話に毎月の利用上限を使えるようにできます。"
  },
  "ka": {
    "no_plan": "ხმოვანი ზარები გეგმას მოყვება. აირჩიეთ გეგმა, რომ თქვენს taf-ებს ესაუბროთ.",
    "company_limit": "თქვენმა კომპანიამ მიაღწია თავის თვიურ ხარჯვის ლიმიტს. ანგარიშსწორების მმართველს შეუძლია მისი გაზრდა.",
    "unavailable": "ხმა ახლა მიუწვდომელია. სცადეთ ცოტა ხანში.",
    "day_used": "დღეს ხმოვანი წუთები აღარ დარჩა.",
    "no_credits": "ზარისთვის ხმოვანი წუთები ან კრედიტები აღარ დარჩა. დაამატეთ პაკეტი ან დაელოდეთ გეგმის განახლებას.",
    "no_credits_company": "ზარისთვის კრედიტები აღარ დარჩა. ანგარიშსწორების მმართველს შეუძლია ხმოვან ზარებს თვიური ხარჯვის ლიმიტის გამოყენების ნება დართოს."
  },
  "km": {
    "no_plan": "ការហៅជាសំឡេងមកជាមួយគម្រោង។ ជ្រើសរើសគម្រោងមួយ ដើម្បីនិយាយជាមួយ taf របស់អ្នក។",
    "company_limit": "ក្រុមហ៊ុនរបស់អ្នកបានដល់ដែនកំណត់ការចំណាយប្រចាំខែហើយ។ អ្នកដែលគ្រប់គ្រងការទូទាត់អាចបង្កើនវាបាន។",
    "unavailable": "សំឡេងមិនមានឥឡូវនេះទេ។ សូមព្យាយាមម្តងទៀតបន្តិចទៀត។",
    "day_used": "ថ្ងៃនេះមិនមាននាទីសំឡេងនៅសល់ទេ។",
    "no_credits": "គ្មាននាទីសំឡេង ឬក្រេឌីតនៅសល់សម្រាប់ការហៅទេ។ បន្ថែមកញ្ចប់ក្រេឌីត ឬរង់ចាំគម្រោងរបស់អ្នកបន្តថ្មី។",
    "no_credits_company": "គ្មានក្រេឌីតនៅសល់សម្រាប់ការហៅទេ។ អ្នកដែលគ្រប់គ្រងការទូទាត់អាចអនុញ្ញាតឱ្យការហៅជាសំឡេងប្រើដែនកំណត់ការចំណាយប្រចាំខែ។"
  },
  "ko": {
    "no_plan": "음성 통화는 요금제에 포함됩니다. taf와 대화하려면 요금제를 선택하세요.",
    "company_limit": "회사가 월 지출 한도에 도달했습니다. 결제를 관리하는 사람이 한도를 올릴 수 있습니다.",
    "unavailable": "지금은 음성을 사용할 수 없습니다. 잠시 후 다시 시도하세요.",
    "day_used": "오늘 남은 음성 시간이 없습니다.",
    "no_credits": "통화에 쓸 음성 시간이나 크레딧이 남아 있지 않습니다. 크레딧 팩을 추가하거나 요금제가 갱신될 때까지 기다리세요.",
    "no_credits_company": "통화에 쓸 크레딧이 남아 있지 않습니다. 결제를 관리하는 사람이 음성 통화에 월 지출 한도를 쓰도록 허용할 수 있습니다."
  },
  "lo": {
    "no_plan": "ການໂທດ້ວຍສຽງມາພ້ອມກັບແຜນ. ເລືອກແຜນໜຶ່ງເພື່ອລົມກັບ taf ຂອງທ່ານ.",
    "company_limit": "ບໍລິສັດຂອງທ່ານຮອດຂີດຈຳກັດການໃຊ້ຈ່າຍປະຈຳເດືອນແລ້ວ. ຜູ້ທີ່ຈັດການການຮຽກເກັບເງິນສາມາດເພີ່ມມັນໄດ້.",
    "unavailable": "ສຽງບໍ່ມີດຽວນີ້. ລອງໃໝ່ໃນອີກຈັກໜ້ອຍ.",
    "day_used": "ມື້ນີ້ບໍ່ມີນາທີສຽງເຫຼືອແລ້ວ.",
    "no_credits": "ບໍ່ມີນາທີສຽງ ຫຼື ເຄຣດິດເຫຼືອສຳລັບການໂທ. ເພີ່ມຊຸດເຄຣດິດ ຫຼື ລໍຖ້າໃຫ້ແຜນຂອງທ່ານຕໍ່ອາຍຸ.",
    "no_credits_company": "ບໍ່ມີເຄຣດິດເຫຼືອສຳລັບການໂທ. ຜູ້ທີ່ຈັດການການຮຽກເກັບເງິນສາມາດໃຫ້ການໂທດ້ວຍສຽງໃຊ້ຂີດຈຳກັດການໃຊ້ຈ່າຍປະຈຳເດືອນໄດ້."
  },
  "lt": {
    "no_plan": "Balso skambučiai suteikiami su planu. Pasirinkite planą, kad galėtumėte kalbėti su savo taf.",
    "company_limit": "Jūsų įmonė pasiekė savo mėnesio išlaidų limitą. Atsiskaitymus tvarkantis asmuo gali jį padidinti.",
    "unavailable": "Balsas šiuo metu nepasiekiamas. Netrukus bandykite dar kartą.",
    "day_used": "Šiandien balso minučių nebeliko.",
    "no_credits": "Skambučiui neliko balso minučių ar kreditų. Pridėkite paketą arba palaukite, kol atsinaujins jūsų planas.",
    "no_credits_company": "Skambučiui neliko kreditų. Atsiskaitymus tvarkantis asmuo gali leisti balso skambučiams naudoti mėnesio išlaidų limitą."
  },
  "lv": {
    "no_plan": "Balss zvani ir iekļauti plānā. Izvēlies plānu, lai runātu ar saviem taf.",
    "company_limit": "Tavs uzņēmums ir sasniedzis savu mēneša tēriņu limitu. Tas, kurš pārvalda norēķinus, var to palielināt.",
    "unavailable": "Balss pašlaik nav pieejama. Pēc brīža mēģini vēlreiz.",
    "day_used": "Šodien balss minūtes vairs nav atlikušas.",
    "no_credits": "Zvanam nav atlikušu balss minūšu vai kredītu. Pievieno paketi vai pagaidi, līdz tavs plāns atjaunosies.",
    "no_credits_company": "Zvanam nav atlikušu kredītu. Tas, kurš pārvalda norēķinus, var ļaut balss zvaniem izmantot mēneša tēriņu limitu."
  },
  "mk": {
    "no_plan": "Гласовните повици доаѓаат со план. Избери план за да разговараш со твоите tafови.",
    "company_limit": "Твојата компанија го достигна својот месечен лимит за трошење. Тој што управува со наплатата може да го зголеми.",
    "unavailable": "Гласот не е достапен во моментов. Обиди се повторно за малку.",
    "day_used": "Денес не останаа гласовни минути.",
    "no_credits": "Нема преостанати гласовни минути ни кредити за повик. Додај пакет или почекај да се обнови твојот план.",
    "no_credits_company": "Нема преостанати кредити за повик. Тој што управува со наплатата може да дозволи гласовните повици да го користат месечниот лимит за трошење."
  },
  "mn": {
    "no_plan": "Дуут дуудлага багцтай хамт ирдэг. taf-уудтайгаа ярихын тулд нэгийг сонгоно уу.",
    "company_limit": "Таны компани сарын зарцуулалтын хязгаартаа хүрсэн. Төлбөр тооцоог удирддаг хүн үүнийг нэмэгдүүлж болно.",
    "unavailable": "Дуу яг одоо боломжгүй байна. Түр хүлээгээд дахин оролдоно уу.",
    "day_used": "Өнөөдөр дуут минут үлдээгүй.",
    "no_credits": "Дуудлага хийх дуут минут эсвэл кредит үлдээгүй. Кредитийн багц нэмэх эсвэл багцаа шинэчлэгдэхийг хүлээнэ үү.",
    "no_credits_company": "Дуудлага хийх кредит үлдээгүй. Төлбөр тооцоог удирддаг хүн дуут дуудлагад сарын зарцуулалтын хязгаарыг ашиглахыг зөвшөөрч болно."
  },
  "ne": {
    "no_plan": "भ्वाइस कल योजनासँगै आउँछन्। आफ्ना taf सँग कुरा गर्न एउटा योजना छान्नुहोस्।",
    "company_limit": "तपाईंको कम्पनी आफ्नो मासिक खर्च सीमामा पुग्यो। बिलिङ व्यवस्थापन गर्ने व्यक्तिले यसलाई बढाउन सक्नुहुन्छ।",
    "unavailable": "भ्वाइस अहिले उपलब्ध छैन। केही बेरमा फेरि प्रयास गर्नुहोस्।",
    "day_used": "आज कुनै भ्वाइस मिनेट बाँकी छैन।",
    "no_credits": "कलका लागि कुनै भ्वाइस मिनेट वा क्रेडिट बाँकी छैन। एउटा प्याक थप्नुहोस्, वा तपाईंको योजना नवीकरण हुन पर्खनुहोस्।",
    "no_credits_company": "कलका लागि कुनै क्रेडिट बाँकी छैन। बिलिङ व्यवस्थापन गर्ने व्यक्तिले भ्वाइस कललाई मासिक खर्च सीमा प्रयोग गर्न दिन सक्नुहुन्छ।"
  },
  "nl": {
    "no_plan": "Spraakgesprekken horen bij een abonnement. Kies er een om met je tafs te praten.",
    "company_limit": "Je bedrijf heeft zijn maandelijkse uitgavenlimiet bereikt. Wie de facturering beheert, kan die verhogen.",
    "unavailable": "Spraak is nu niet beschikbaar. Probeer het zo opnieuw.",
    "day_used": "Vandaag geen spraakminuten meer over.",
    "no_credits": "Geen spraakminuten of credits meer voor een gesprek. Voeg een pakket toe, of wacht tot je abonnement wordt vernieuwd.",
    "no_credits_company": "Geen credits meer voor een gesprek. Wie de facturering beheert, kan spraakgesprekken de maandelijkse uitgavenlimiet laten gebruiken."
  },
  "pl": {
    "no_plan": "Rozmowy głosowe są częścią planu. Wybierz plan, aby rozmawiać ze swoimi tafs.",
    "company_limit": "Twoja firma osiągnęła swój miesięczny limit wydatków. Osoba zarządzająca rozliczeniami może go podnieść.",
    "unavailable": "Głos jest teraz niedostępny. Spróbuj ponownie za chwilę.",
    "day_used": "Na dziś nie zostały już minuty głosowe.",
    "no_credits": "Nie zostały już minuty głosowe ani kredyty na rozmowę. Dodaj pakiet albo poczekaj, aż Twój plan się odnowi.",
    "no_credits_company": "Nie zostały już kredyty na rozmowę. Osoba zarządzająca rozliczeniami może pozwolić rozmowom głosowym korzystać z miesięcznego limitu wydatków."
  },
  "pt": {
    "no_plan": "As chamadas de voz vêm com um plano. Escolha um para falar com os seus tafs.",
    "company_limit": "A sua empresa atingiu o limite de gastos mensal. Quem gere a faturação pode aumentá-lo.",
    "unavailable": "A voz não está disponível neste momento. Tente novamente daqui a pouco.",
    "day_used": "Não restam minutos de voz hoje.",
    "no_credits": "Não restam minutos de voz nem créditos para uma chamada. Adicione um pacote ou aguarde a renovação do seu plano.",
    "no_credits_company": "Não restam créditos para uma chamada. Quem gere a faturação pode permitir que as chamadas de voz usem o limite de gastos mensal."
  },
  "pt-BR": {
    "no_plan": "As chamadas de voz vêm com um plano. Escolha um para falar com seus tafs.",
    "company_limit": "Sua empresa atingiu o limite de gastos mensal. Quem gerencia o faturamento pode aumentá-lo.",
    "unavailable": "A voz não está disponível no momento. Tente novamente em instantes.",
    "day_used": "Não há mais minutos de voz hoje.",
    "no_credits": "Não há mais minutos de voz nem créditos para uma chamada. Adicione um pacote ou aguarde a renovação do seu plano.",
    "no_credits_company": "Não há mais créditos para uma chamada. Quem gerencia o faturamento pode permitir que as chamadas de voz usem o limite de gastos mensal."
  },
  "ro": {
    "no_plan": "Apelurile vocale vin cu un plan. Alegeți unul ca să vorbiți cu tafurile dvs.",
    "company_limit": "Compania dvs. a atins limita lunară de cheltuieli. Cine gestionează facturarea o poate mări.",
    "unavailable": "Vocea nu este disponibilă acum. Încercați din nou peste câteva momente.",
    "day_used": "Nu mai sunt minute de voce astăzi.",
    "no_credits": "Nu mai sunt minute de voce sau credite pentru un apel. Adăugați un pachet sau așteptați reînnoirea planului dvs.",
    "no_credits_company": "Nu mai sunt credite pentru un apel. Cine gestionează facturarea poate permite apelurilor vocale să folosească limita lunară de cheltuieli."
  },
  "sk": {
    "no_plan": "Hlasové hovory sú súčasťou tarifu. Vyberte si ho a hovorte so svojimi tafmi.",
    "company_limit": "Vaša firma dosiahla svoj mesačný limit výdavkov. Ten, kto spravuje fakturáciu, ho môže zvýšiť.",
    "unavailable": "Hlas teraz nie je dostupný. Skúste to o chvíľu.",
    "day_used": "Dnes už nezostali žiadne hlasové minúty.",
    "no_credits": "Na hovor nezostali žiadne hlasové minúty ani kredity. Pridajte balík alebo počkajte, kým sa váš tarif obnoví.",
    "no_credits_company": "Na hovor nezostali žiadne kredity. Ten, kto spravuje fakturáciu, môže hlasovým hovorom povoliť mesačný limit výdavkov."
  },
  "sl": {
    "no_plan": "Glasovni klici so del naročnine. Izberite jo, da se boste lahko pogovarjali s svojimi tafi.",
    "company_limit": "Vaše podjetje je doseglo svojo mesečno omejitev porabe. Tisti, ki upravlja obračunavanje, jo lahko zviša.",
    "unavailable": "Glas trenutno ni na voljo. Poskusite čez trenutek.",
    "day_used": "Danes ni več glasovnih minut.",
    "no_credits": "Za klic ni več glasovnih minut ali kreditov. Dodajte paket ali počakajte, da se vaša naročnina obnovi.",
    "no_credits_company": "Za klic ni več kreditov. Tisti, ki upravlja obračunavanje, lahko glasovnim klicem dovoli uporabo mesečne omejitve porabe."
  },
  "sq": {
    "no_plan": "Thirrjet zanore vijnë me një plan. Zgjidhni një për të folur me tafs-et tuaj.",
    "company_limit": "Kompania juaj arriti kufirin e saj mujor të shpenzimeve. Ai që menaxhon faturimin mund ta rrisë.",
    "unavailable": "Zëri nuk ofrohet tani. Provoni sërish pas pak.",
    "day_used": "Sot nuk kanë mbetur më minuta zëri.",
    "no_credits": "Nuk kanë mbetur minuta zëri ose kredite për një thirrje. Shtoni një paketë ose prisni që të rinovohet plani juaj.",
    "no_credits_company": "Nuk kanë mbetur kredite për një thirrje. Ai që menaxhon faturimin mund t'u lejojë thirrjeve zanore të përdorin kufirin mujor të shpenzimeve."
  },
  "sr-Latn": {
    "no_plan": "Glasovni pozivi dolaze uz plan. Odaberite ga da biste razgovarali sa svojim tafovima.",
    "company_limit": "Vaša kompanija je dostigla svoje mesečno ograničenje potrošnje. Osoba koja upravlja naplatom može da ga podigne.",
    "unavailable": "Glas trenutno nije dostupan. Pokušajte ponovo za trenutak.",
    "day_used": "Danas više nema glasovnih minuta.",
    "no_credits": "Za poziv više nema glasovnih minuta ni kredita. Dodajte paket ili sačekajte da se vaš plan obnovi.",
    "no_credits_company": "Za poziv više nema kredita. Osoba koja upravlja naplatom može glasovnim pozivima da dozvoli korišćenje mesečnog ograničenja potrošnje."
  },
  "th": {
    "no_plan": "การโทรด้วยเสียงมาพร้อมกับแพ็กเกจ เลือกแพ็กเกจเพื่อคุยกับ taf ของคุณ",
    "company_limit": "บริษัทของคุณใช้จ่ายถึงขีดจำกัดรายเดือนแล้ว ผู้ที่จัดการการเรียกเก็บเงินเพิ่มขีดจำกัดได้",
    "unavailable": "ตอนนี้ใช้เสียงไม่ได้ ลองอีกครั้งในอีกสักครู่",
    "day_used": "วันนี้ไม่มีนาทีเสียงเหลือแล้ว",
    "no_credits": "ไม่มีนาทีเสียงหรือเครดิตเหลือสำหรับการโทร เพิ่มแพ็ก หรือรอให้แพ็กเกจของคุณต่ออายุ",
    "no_credits_company": "ไม่มีเครดิตเหลือสำหรับการโทร ผู้ที่จัดการการเรียกเก็บเงินให้การโทรด้วยเสียงใช้ขีดจำกัดการใช้จ่ายรายเดือนได้"
  },
  "tk": {
    "no_plan": "Sesli jaňlar meýilnama bilen gelýär. tafs-laryňyz bilen gürleşmek üçin birini saýlaň.",
    "company_limit": "Kompaniýaňyz aýlyk çykdajy çägine ýetdi. Tölegleri dolandyrýan adam ony ýokary galdyryp biler.",
    "unavailable": "Ses häzir elýeterli däl. Birazdan täzeden synanyşyň.",
    "day_used": "Şu gün ses minutlary galmady.",
    "no_credits": "Jaň üçin ses minutlary ýa-da kredit galmady. Paket goşuň ýa-da meýilnamaňyzyň täzelenmegine garaşyň.",
    "no_credits_company": "Jaň üçin kredit galmady. Tölegleri dolandyrýan adam sesli jaňlara aýlyk çykdajy çägini ulanmaga rugsat berip biler."
  },
  "tr": {
    "no_plan": "Sesli aramalar bir planla gelir. tafs'larınızla konuşmak için bir plan seçin.",
    "company_limit": "Şirketiniz aylık harcama limitine ulaştı. Faturalandırmayı yöneten kişi limiti yükseltebilir.",
    "unavailable": "Ses şu anda kullanılamıyor. Biraz sonra tekrar deneyin.",
    "day_used": "Bugün ses dakikası kalmadı.",
    "no_credits": "Arama için ses dakikası veya kredi kalmadı. Bir paket ekleyin ya da planınızın yenilenmesini bekleyin.",
    "no_credits_company": "Arama için kredi kalmadı. Faturalandırmayı yöneten kişi sesli aramaların aylık harcama limitini kullanmasına izin verebilir."
  },
  "ur": {
    "no_plan": "وائس کالیں پلان کے ساتھ آتی ہیں۔ اپنے taf سے بات کرنے کے لیے پلان چنیں۔",
    "company_limit": "آپ کی کمپنی اپنی ماہانہ خرچ کی حد تک پہنچ گئی ہے۔ بلنگ کا انتظام کرنے والا اسے بڑھا سکتا ہے۔",
    "unavailable": "وائس ابھی دستیاب نہیں۔ تھوڑی دیر میں دوبارہ کوشش کریں۔",
    "day_used": "آج کوئی وائس منٹ باقی نہیں۔",
    "no_credits": "کال کے لیے کوئی وائس منٹ یا کریڈٹ باقی نہیں۔ پیک شامل کریں، یا اپنے پلان کی تجدید کا انتظار کریں۔",
    "no_credits_company": "کال کے لیے کوئی کریڈٹ باقی نہیں۔ بلنگ کا انتظام کرنے والا وائس کالوں کو ماہانہ خرچ کی حد استعمال کرنے دے سکتا ہے۔"
  },
  "vi": {
    "no_plan": "Cuộc gọi thoại đi kèm với một gói đăng ký. Hãy chọn một gói để nói chuyện với các tafs của bạn.",
    "company_limit": "Công ty bạn đã chạm hạn mức chi tiêu hằng tháng. Người quản lý thanh toán có thể nâng hạn mức.",
    "unavailable": "Hiện chưa dùng được giọng nói. Hãy thử lại sau giây lát.",
    "day_used": "Hôm nay đã hết phút thoại.",
    "no_credits": "Không còn phút thoại hoặc tín dụng cho cuộc gọi. Hãy thêm gói, hoặc chờ gói đăng ký của bạn được gia hạn.",
    "no_credits_company": "Không còn tín dụng cho cuộc gọi. Người quản lý thanh toán có thể cho phép cuộc gọi thoại dùng hạn mức chi tiêu hằng tháng."
  },
  "zh-Hant": {
    "no_plan": "語音通話包含在方案中。選擇方案即可和您的 taf 說話。",
    "company_limit": "貴公司已達每月支出上限。管理帳單的人可以提高上限。",
    "unavailable": "目前無法使用語音。請稍後再試。",
    "day_used": "今天的語音分鐘數已用完。",
    "no_credits": "沒有可用於通話的語音分鐘數或點數。請加購點數包，或等候方案更新。",
    "no_credits_company": "沒有可用於通話的點數。管理帳單的人可以讓語音通話使用每月支出上限。"
  }
};
