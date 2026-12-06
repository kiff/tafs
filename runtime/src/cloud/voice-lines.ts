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
  /** voice_credits: no included minutes or credits left for a call. */
  no_credits: string;
  /** voice_open: a voice call is already open on the account, on this device or another. */
  open_elsewhere: string;
  /** session_ended: the person's session has ended, or ends too soon for a call. */
  sign_in_again: string;
  /** voice_off: voice calls aren't on for the account. */
  voice_off: string;
  /** coach: a call started with Coach, who isn't on voice calls. */
  coach: string;
  /** not_your_taf: the taf has no KIFF agent yet, so it can't take a call. */
  not_ready: string;
  /** device_session_required: a call started without a signed-in phone or computer session. */
  device_only: string;
}

export const VOICE_REFUSAL_LINES: Readonly<Record<string, VoiceRefusalLines>> = {
  "ar": {
    "no_plan": "المكالمات الصوتية تأتي مع خطة. اختر خطة لتتحدث إلى tafs لديك.",
    "company_limit": "بلغت شركتك حد الإنفاق الشهري. يمكن لمن يدير الفوترة رفعه.",
    "unavailable": "الصوت غير متاح الآن. حاول مرة أخرى بعد قليل.",
    "day_used": "لم تعد هناك دقائق صوتية متبقية اليوم.",
    "no_credits": "لم تعد هناك دقائق صوتية أو أرصدة متبقية لمكالمة. أضف حزمة، أو انتظر تجديد خطتك.",
    "open_elsewhere": "توجد مكالمة صوتية مفتوحة بالفعل على هذا الحساب. أنهِها أولاً، ثم حاول مرة أخرى.",
    "sign_in_again": "سجّل الدخول مرة أخرى لبدء مكالمة.",
    "voice_off": "المكالمات الصوتية غير مفعّلة لهذا الحساب.",
    "coach": "المكالمات الصوتية غير متاحة مع Coach. تحدّث إلى أحد tafs لديك.",
    "not_ready": "هذا الـ taf ليس جاهزاً لمكالمة بعد.",
    "device_only": "تبدأ المكالمة الصوتية من تطبيق tafs على هاتف أو كمبيوتر مسجّل الدخول."
  },
  "az": {
    "no_plan": "Səsli zənglər planla gəlir. taf-larınızla danışmaq üçün plan seçin.",
    "company_limit": "Şirkətiniz aylıq xərc limitinə çatıb. Ödənişləri idarə edən şəxs onu artıra bilər.",
    "unavailable": "Səs hazırda mövcud deyil. Bir azdan yenidən cəhd edin.",
    "day_used": "Bu gün səs dəqiqəsi qalmayıb.",
    "no_credits": "Zəng üçün səs dəqiqəsi və ya kredit qalmayıb. Paket əlavə edin və ya planınızın yenilənməsini gözləyin.",
    "open_elsewhere": "Bu hesabda artıq açıq səsli zəng var. Əvvəlcə onu bitirin, sonra yenidən cəhd edin.",
    "sign_in_again": "Zəng başlatmaq üçün yenidən daxil olun.",
    "voice_off": "Bu hesab üçün səsli zənglər aktiv deyil.",
    "coach": "Coach səsli zənglərdə iştirak etmir. taf-larınızdan biri ilə danışın.",
    "not_ready": "Bu taf hələ zəngə hazır deyil.",
    "device_only": "Səsli zəng daxil olunmuş telefon və ya kompüterdəki tafs tətbiqindən başlayır."
  },
  "bg": {
    "no_plan": "Гласовите разговори идват с план. Изберете план, за да говорите с вашите tafs.",
    "company_limit": "Вашата компания достигна месечния си лимит на разходите. Този, който управлява плащанията, може да го увеличи.",
    "unavailable": "Гласът не е наличен в момента. Опитайте отново след малко.",
    "day_used": "Днес не остават гласови минути.",
    "no_credits": "Не остават гласови минути или кредити за разговор. Добавете пакет или изчакайте плана ви да се поднови.",
    "open_elsewhere": "В този акаунт вече има отворен гласов разговор. Първо го прекратете, след това опитайте отново.",
    "sign_in_again": "Влезте отново, за да започнете разговор.",
    "voice_off": "Гласовите разговори не са включени за този акаунт.",
    "coach": "Coach не участва в гласови разговори. Говорете с някой от вашите tafs.",
    "not_ready": "Този taf още не е готов за разговор.",
    "device_only": "Гласовият разговор започва от приложението tafs на телефон или компютър, в който сте влезли."
  },
  "bn": {
    "no_plan": "ভয়েস কল একটি পরিকল্পনার সঙ্গে আসে। আপনার taf-এর সঙ্গে কথা বলতে একটি পরিকল্পনা বেছে নিন।",
    "company_limit": "আপনার কোম্পানি তার মাসিক খরচের সীমায় পৌঁছেছে। যিনি বিলিং পরিচালনা করেন তিনি এটি বাড়াতে পারেন।",
    "unavailable": "ভয়েস এখন পাওয়া যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।",
    "day_used": "আজ আর কোনো ভয়েস মিনিট বাকি নেই।",
    "no_credits": "কলের জন্য কোনো ভয়েস মিনিট বা ক্রেডিট বাকি নেই। একটি প্যাক যোগ করুন, অথবা আপনার পরিকল্পনা নবায়নের অপেক্ষা করুন।",
    "open_elsewhere": "এই অ্যাকাউন্টে একটি ভয়েস কল ইতিমধ্যে চালু আছে। আগে সেটি শেষ করুন, তারপর আবার চেষ্টা করুন।",
    "sign_in_again": "কল শুরু করতে আবার সাইন ইন করুন।",
    "voice_off": "এই অ্যাকাউন্টে ভয়েস কল চালু নেই।",
    "coach": "Coach ভয়েস কলে থাকে না। আপনার কোনো একটি taf-এর সঙ্গে কথা বলুন।",
    "not_ready": "এই taf এখনো কলের জন্য প্রস্তুত নয়।",
    "device_only": "ভয়েস কল শুরু হয় সাইন-ইন করা ফোন বা কম্পিউটারের tafs অ্যাপ থেকে।"
  },
  "ca": {
    "no_plan": "Les trucades de veu formen part d'un pla. Tria'n un per parlar amb els teus taf.",
    "company_limit": "La teva empresa ha arribat al seu límit de despesa mensual. Qui gestiona la facturació el pot pujar.",
    "unavailable": "La veu no està disponible ara mateix. Torna-ho a provar d'aquí a una estona.",
    "day_used": "Avui no queden minuts de veu.",
    "no_credits": "No queden minuts de veu ni crèdits per a una trucada. Afegeix un paquet o espera que es renovi el teu pla.",
    "open_elsewhere": "Ja hi ha una trucada de veu oberta en aquest compte. Acaba-la primer i torna-ho a provar.",
    "sign_in_again": "Torna a iniciar la sessió per començar una trucada.",
    "voice_off": "Les trucades de veu no estan activades en aquest compte.",
    "coach": "Coach no fa trucades de veu. Parla amb un dels teus taf.",
    "not_ready": "Aquest taf encara no està a punt per a una trucada.",
    "device_only": "Les trucades de veu s'inicien des de l'app tafs en un telèfon o ordinador amb la sessió iniciada."
  },
  "cs": {
    "no_plan": "Hlasové hovory jsou součástí tarifu. Vyberte si ho a mluvte se svými tafy.",
    "company_limit": "Vaše firma dosáhla svého měsíčního limitu útraty. Ten, kdo spravuje fakturaci, ho může zvýšit.",
    "unavailable": "Hlas teď není k dispozici. Zkuste to za chvíli.",
    "day_used": "Dnes už nezbývají žádné hlasové minuty.",
    "no_credits": "Na hovor nezbývají žádné hlasové minuty ani kredity. Přidejte balíček, nebo počkejte, až se váš tarif obnoví.",
    "open_elsewhere": "Na tomto účtu už je otevřený hlasový hovor. Nejdřív ho ukončete a pak to zkuste znovu.",
    "sign_in_again": "Pro zahájení hovoru se znovu přihlaste.",
    "voice_off": "Hlasové hovory nejsou pro tento účet zapnuté.",
    "coach": "Coach hlasové hovory nevede. Mluvte s některým ze svých tafů.",
    "not_ready": "Tento taf zatím není připravený na hovor.",
    "device_only": "Hlasový hovor se zahajuje z aplikace tafs v přihlášeném telefonu nebo počítači."
  },
  "de": {
    "no_plan": "Sprachanrufe gehören zu einem Tarif. Wähl einen, um mit deinen tafs zu sprechen.",
    "company_limit": "Deine Firma hat ihr monatliches Ausgabenlimit erreicht. Wer die Abrechnung verwaltet, kann es erhöhen.",
    "unavailable": "Sprache ist gerade nicht verfügbar. Versuch es gleich noch einmal.",
    "day_used": "Heute sind keine Sprachminuten mehr übrig.",
    "no_credits": "Keine Sprachminuten oder Credits mehr für einen Anruf. Füg ein Paket hinzu oder warte, bis sich dein Tarif erneuert.",
    "open_elsewhere": "Auf diesem Konto ist schon ein Sprachanruf offen. Beende ihn zuerst und versuch es dann noch einmal.",
    "sign_in_again": "Melde dich erneut an, um einen Anruf zu starten.",
    "voice_off": "Sprachanrufe sind für dieses Konto nicht aktiviert.",
    "coach": "Coach führt keine Sprachanrufe. Sprich mit einem deiner tafs.",
    "not_ready": "Dieser taf ist noch nicht bereit für einen Anruf.",
    "device_only": "Ein Sprachanruf startet in der tafs-App auf einem angemeldeten Handy oder Computer."
  },
  "el": {
    "no_plan": "Οι φωνητικές κλήσεις συνοδεύουν ένα πρόγραμμα. Επίλεξε ένα για να μιλάς με τα tafs σου.",
    "company_limit": "Η εταιρεία σου έφτασε το μηνιαίο όριο δαπανών της. Όποιος διαχειρίζεται τη χρέωση μπορεί να το αυξήσει.",
    "unavailable": "Η φωνή δεν είναι διαθέσιμη αυτή τη στιγμή. Δοκίμασε ξανά σε λίγο.",
    "day_used": "Δεν έχουν μείνει λεπτά φωνής για σήμερα.",
    "no_credits": "Δεν έχουν μείνει λεπτά φωνής ή μονάδες για κλήση. Πρόσθεσε ένα πακέτο ή περίμενε να ανανεωθεί το πρόγραμμά σου.",
    "open_elsewhere": "Υπάρχει ήδη ανοιχτή φωνητική κλήση σε αυτόν τον λογαριασμό. Τερμάτισέ την πρώτα και δοκίμασε ξανά.",
    "sign_in_again": "Συνδέσου ξανά για να ξεκινήσεις κλήση.",
    "voice_off": "Οι φωνητικές κλήσεις δεν είναι ενεργές για αυτόν τον λογαριασμό.",
    "coach": "Ο Coach δεν κάνει φωνητικές κλήσεις. Μίλα με ένα από τα tafs σου.",
    "not_ready": "Αυτό το taf δεν είναι ακόμη έτοιμο για κλήση.",
    "device_only": "Η φωνητική κλήση ξεκινά από την εφαρμογή tafs σε συνδεδεμένο τηλέφωνο ή υπολογιστή."
  },
  "en": {
    "no_plan": "Voice calls come with a plan. Choose one to talk to your tafs.",
    "company_limit": "Your company reached its monthly spend limit. Whoever manages billing can raise it.",
    "unavailable": "Voice isn't available right now. Try again in a moment.",
    "day_used": "No voice minutes left today.",
    "no_credits": "No voice minutes or credits left for a call. Add a pack, or wait for your plan to renew.",
    "open_elsewhere": "A voice call is already open on this account. End it first, then try again.",
    "sign_in_again": "Sign in again to start a call.",
    "voice_off": "Voice calls aren't on for this account.",
    "coach": "Coach isn't on voice calls. Talk to one of your tafs.",
    "not_ready": "This taf isn't ready for a call yet.",
    "device_only": "A voice call starts from the tafs app on a signed-in phone or computer."
  },
  "es": {
    "no_plan": "Las llamadas de voz vienen con un plan. Elige uno para hablar con tus tafs.",
    "company_limit": "Tu empresa alcanzó su límite de gasto mensual. Quien gestiona la facturación puede subirlo.",
    "unavailable": "La voz no está disponible ahora mismo. Vuelve a intentarlo en un momento.",
    "day_used": "Hoy no quedan minutos de voz.",
    "no_credits": "No te quedan minutos de voz ni créditos para una llamada. Añade un paquete o espera a que se renueve tu plan.",
    "open_elsewhere": "Ya hay una llamada de voz abierta en esta cuenta. Termínala primero y vuelve a intentarlo.",
    "sign_in_again": "Vuelve a iniciar sesión para empezar una llamada.",
    "voice_off": "Las llamadas de voz no están activadas en esta cuenta.",
    "coach": "Coach no hace llamadas de voz. Habla con uno de tus tafs.",
    "not_ready": "Este taf todavía no está listo para una llamada.",
    "device_only": "Las llamadas de voz empiezan desde la app tafs en un teléfono u ordenador con la sesión iniciada."
  },
  "et": {
    "no_plan": "Häälkõned kuuluvad paketti. Vali pakett, et oma tafidega rääkida.",
    "company_limit": "Sinu ettevõte jõudis oma kuise kululimiidini. Arveldust haldav inimene saab seda suurendada.",
    "unavailable": "Hääl pole praegu saadaval. Proovi hetke pärast uuesti.",
    "day_used": "Täna pole häälminuteid enam alles.",
    "no_credits": "Kõne jaoks pole häälminuteid ega krediite alles. Lisa krediidipakett või oota, kuni su pakett uueneb.",
    "open_elsewhere": "Sellel kontol on häälkõne juba pooleli. Lõpeta see enne ja proovi siis uuesti.",
    "sign_in_again": "Kõne alustamiseks logi uuesti sisse.",
    "voice_off": "Häälkõned pole sellel kontol sisse lülitatud.",
    "coach": "Coach häälkõnedes ei osale. Räägi mõne oma tafiga.",
    "not_ready": "See taf pole veel kõneks valmis.",
    "device_only": "Häälkõne algab tafsi rakendusest sisselogitud telefonis või arvutis."
  },
  "fr": {
    "no_plan": "Les appels vocaux sont inclus dans un forfait. Choisissez-en un pour parler à vos tafs.",
    "company_limit": "Votre entreprise a atteint son plafond de dépenses mensuel. La personne qui gère la facturation peut le relever.",
    "unavailable": "La voix n'est pas disponible pour le moment. Réessayez dans un instant.",
    "day_used": "Plus de minutes de voix aujourd'hui.",
    "no_credits": "Plus de minutes de voix ni de crédits pour un appel. Ajoutez un pack, ou attendez le renouvellement de votre forfait.",
    "open_elsewhere": "Un appel vocal est déjà ouvert sur ce compte. Terminez-le d'abord, puis réessayez.",
    "sign_in_again": "Reconnectez-vous pour lancer un appel.",
    "voice_off": "Les appels vocaux ne sont pas activés pour ce compte.",
    "coach": "Coach ne prend pas les appels vocaux. Parlez à l'un de vos tafs.",
    "not_ready": "Ce taf n'est pas encore prêt pour un appel.",
    "device_only": "Un appel vocal se lance depuis l'app tafs, sur un téléphone ou un ordinateur connecté."
  },
  "he": {
    "no_plan": "שיחות קול כלולות בתוכנית. בחירת תוכנית מאפשרת לדבר עם ה-taf שלך.",
    "company_limit": "החברה הגיעה למגבלת ההוצאה החודשית שלה. מי שמנהלים את החיוב יכולים להעלות אותה.",
    "unavailable": "שיחות קול לא זמינות כרגע. יש לנסות שוב בעוד רגע.",
    "day_used": "לא נותרו היום דקות קול.",
    "no_credits": "לא נותרו דקות קול או קרדיטים לשיחה. אפשר להוסיף חבילה או לחכות לחידוש התוכנית.",
    "open_elsewhere": "כבר יש שיחת קול פתוחה בחשבון הזה. יש לסיים אותה קודם ולנסות שוב.",
    "sign_in_again": "יש להתחבר מחדש כדי להתחיל שיחה.",
    "voice_off": "שיחות קול לא מופעלות בחשבון הזה.",
    "coach": "שיחות קול לא זמינות עם Coach. אפשר לדבר עם אחד מה-taf שלך.",
    "not_ready": "ה-taf הזה עדיין לא מוכן לשיחה.",
    "device_only": "שיחת קול מתחילה באפליקציית tafs, בטלפון או במחשב שמחוברים לחשבון."
  },
  "hi": {
    "no_plan": "वॉइस कॉल प्लान के साथ आती हैं। अपने taf से बात करने के लिए एक प्लान चुनें।",
    "company_limit": "आपकी कंपनी अपनी मासिक खर्च सीमा तक पहुँच गई है। बिलिंग संभालने वाला व्यक्ति इसे बढ़ा सकता है।",
    "unavailable": "वॉइस अभी उपलब्ध नहीं है। थोड़ी देर में फिर कोशिश करें।",
    "day_used": "आज कोई वॉइस मिनट नहीं बचा।",
    "no_credits": "कॉल के लिए कोई वॉइस मिनट या क्रेडिट नहीं बचा। एक पैक जोड़ें, या अपने प्लान के रिन्यू होने का इंतज़ार करें।",
    "open_elsewhere": "इस खाते पर एक वॉइस कॉल पहले से खुली है। पहले उसे खत्म करें, फिर दोबारा कोशिश करें।",
    "sign_in_again": "कॉल शुरू करने के लिए फिर से साइन इन करें।",
    "voice_off": "इस खाते के लिए वॉइस कॉल चालू नहीं हैं।",
    "coach": "Coach वॉइस कॉल पर नहीं होता। अपने किसी taf से बात करें।",
    "not_ready": "यह taf अभी कॉल के लिए तैयार नहीं है।",
    "device_only": "वॉइस कॉल साइन इन किए हुए फ़ोन या कंप्यूटर पर tafs ऐप से शुरू होती है।"
  },
  "hr": {
    "no_plan": "Glasovni pozivi dolaze uz plan. Odaberite ga kako biste razgovarali sa svojim tafovima.",
    "company_limit": "Vaša je tvrtka dosegnula svoje mjesečno ograničenje potrošnje. Osoba koja upravlja naplatom može ga podići.",
    "unavailable": "Glas trenutačno nije dostupan. Pokušajte ponovno za trenutak.",
    "day_used": "Danas više nema glasovnih minuta.",
    "no_credits": "Za poziv više nema glasovnih minuta ni kredita. Dodajte paket ili pričekajte da se vaš plan obnovi.",
    "open_elsewhere": "Na ovom računu već je otvoren glasovni poziv. Najprije ga završite, a zatim pokušajte ponovno.",
    "sign_in_again": "Ponovno se prijavite kako biste započeli poziv.",
    "voice_off": "Glasovni pozivi nisu uključeni za ovaj račun.",
    "coach": "Coach ne sudjeluje u glasovnim pozivima. Razgovarajte s jednim od svojih tafova.",
    "not_ready": "Ovaj taf još nije spreman za poziv.",
    "device_only": "Glasovni poziv započinje iz aplikacije tafs na prijavljenom telefonu ili računalu."
  },
  "hu": {
    "no_plan": "A hanghívás egy csomaggal jár. Válassz egyet, hogy beszélhess a tafjaiddal.",
    "company_limit": "A céged elérte a havi költési limitjét. A számlázást kezelő megemelheti.",
    "unavailable": "A hang most nem érhető el. Próbáld újra egy kicsit később.",
    "day_used": "Mára nem maradt hangperc.",
    "no_credits": "Nem maradt hangperc vagy kredit hívásra. Adj hozzá egy kreditcsomagot, vagy várd meg, amíg az előfizetésed megújul.",
    "open_elsewhere": "Ezen a fiókon már van egy nyitott hanghívás. Előbb fejezd be, aztán próbáld újra.",
    "sign_in_again": "A híváshoz jelentkezz be újra.",
    "voice_off": "Ezen a fiókon nincs bekapcsolva a hanghívás.",
    "coach": "Coach nem vesz részt hanghívásban. Beszélj valamelyik tafoddal.",
    "not_ready": "Ez a taf még nem áll készen a hívásra.",
    "device_only": "A hanghívás a tafs alkalmazásból indul, bejelentkezett telefonon vagy számítógépen."
  },
  "hy": {
    "no_plan": "Ձայնային զանգերը տրվում են պլանի հետ։ Ընտրեք պլան՝ ձեր taf-երի հետ խոսելու համար։",
    "company_limit": "Ձեր ընկերությունը հասել է իր ամսական ծախսի սահմանաչափին։ Վճարումները կառավարողը կարող է այն բարձրացնել։",
    "unavailable": "Ձայնը հիմա հասանելի չէ։ Փորձեք մի պահ անց։",
    "day_used": "Այսօր ձայնային րոպեներ չեն մնացել։",
    "no_credits": "Զանգի համար ձայնային րոպեներ կամ կրեդիտներ չեն մնացել։ Ավելացրեք փաթեթ կամ սպասեք, մինչև ձեր պլանը թարմացվի։",
    "open_elsewhere": "Այս հաշվում արդեն բաց ձայնային զանգ կա։ Նախ ավարտեք այն, ապա նորից փորձեք։",
    "sign_in_again": "Զանգ սկսելու համար նորից մուտք գործեք։",
    "voice_off": "Այս հաշվի համար ձայնային զանգերը միացված չեն։",
    "coach": "Coach-ը ձայնային զանգերին չի մասնակցում։ Խոսեք ձեր taf-երից մեկի հետ։",
    "not_ready": "Այս taf-ը դեռ պատրաստ չէ զանգի։",
    "device_only": "Ձայնային զանգը սկսվում է tafs հավելվածից՝ մուտք գործած հեռախոսում կամ համակարգչում։"
  },
  "id": {
    "no_plan": "Panggilan suara tersedia dengan paket langganan. Pilih salah satu untuk berbicara dengan tafs Anda.",
    "company_limit": "Perusahaan Anda telah mencapai batas pengeluaran bulanannya. Orang yang mengelola tagihan dapat menaikkannya.",
    "unavailable": "Suara tidak tersedia saat ini. Coba lagi sebentar lagi.",
    "day_used": "Tidak ada menit suara tersisa hari ini.",
    "no_credits": "Tidak ada menit suara atau kredit tersisa untuk panggilan. Tambahkan paket, atau tunggu paket langganan Anda diperbarui.",
    "open_elsewhere": "Sudah ada panggilan suara yang terbuka di akun ini. Akhiri dulu, lalu coba lagi.",
    "sign_in_again": "Masuk lagi untuk memulai panggilan.",
    "voice_off": "Panggilan suara tidak aktif untuk akun ini.",
    "coach": "Coach tidak tersedia di panggilan suara. Bicaralah dengan salah satu tafs Anda.",
    "not_ready": "taf ini belum siap untuk panggilan.",
    "device_only": "Panggilan suara dimulai dari aplikasi tafs di ponsel atau komputer yang sudah masuk."
  },
  "it": {
    "no_plan": "Le chiamate vocali sono incluse in un piano. Scegline uno per parlare con i tuoi tafs.",
    "company_limit": "La tua azienda ha raggiunto il suo limite di spesa mensile. Chi gestisce la fatturazione può aumentarlo.",
    "unavailable": "La voce non è disponibile in questo momento. Riprova tra un attimo.",
    "day_used": "Oggi non restano minuti di voce.",
    "no_credits": "Non restano minuti di voce né crediti per una chiamata. Aggiungi un pacchetto o aspetta il rinnovo del tuo piano.",
    "open_elsewhere": "C'è già una chiamata vocale aperta su questo account. Chiudila prima, poi riprova.",
    "sign_in_again": "Accedi di nuovo per avviare una chiamata.",
    "voice_off": "Le chiamate vocali non sono attive per questo account.",
    "coach": "Coach non partecipa alle chiamate vocali. Parla con uno dei tuoi tafs.",
    "not_ready": "Questo taf non è ancora pronto per una chiamata.",
    "device_only": "Una chiamata vocale si avvia dall'app tafs su un telefono o un computer con l'accesso effettuato."
  },
  "ja": {
    "no_plan": "音声通話はプランに含まれます。tafsと話すにはプランを選択してください。",
    "company_limit": "会社が毎月の利用上限に達しました。請求を管理する人が上限を引き上げられます。",
    "unavailable": "現在、音声は使用できません。少し待ってからもう一度お試しください。",
    "day_used": "今日の音声の残り時間はありません。",
    "no_credits": "通話に使える音声の残り時間とクレジットがありません。パックを追加するか、プランの更新をお待ちください。",
    "open_elsewhere": "このアカウントではすでに音声通話が開いています。先に終了してから、もう一度お試しください。",
    "sign_in_again": "通話を始めるには、もう一度サインインしてください。",
    "voice_off": "このアカウントでは音声通話が有効になっていません。",
    "coach": "Coachは音声通話に対応していません。tafsのいずれかと話してください。",
    "not_ready": "このtafはまだ通話の準備ができていません。",
    "device_only": "音声通話は、サインイン済みのスマートフォンまたはパソコンのtafsアプリから始めます。"
  },
  "ka": {
    "no_plan": "ხმოვანი ზარები გეგმას მოყვება. აირჩიეთ გეგმა, რომ თქვენს taf-ებს ესაუბროთ.",
    "company_limit": "თქვენმა კომპანიამ მიაღწია თავის თვიურ ხარჯვის ლიმიტს. ანგარიშსწორების მმართველს შეუძლია მისი გაზრდა.",
    "unavailable": "ხმა ახლა მიუწვდომელია. სცადეთ ცოტა ხანში.",
    "day_used": "დღეს ხმოვანი წუთები აღარ დარჩა.",
    "no_credits": "ზარისთვის ხმოვანი წუთები ან კრედიტები აღარ დარჩა. დაამატეთ პაკეტი ან დაელოდეთ გეგმის განახლებას.",
    "open_elsewhere": "ამ ანგარიშზე ხმოვანი ზარი უკვე ღიაა. ჯერ დაასრულეთ ის, შემდეგ სცადეთ თავიდან.",
    "sign_in_again": "ზარის დასაწყებად ხელახლა შედით სისტემაში.",
    "voice_off": "ამ ანგარიშისთვის ხმოვანი ზარები ჩართული არ არის.",
    "coach": "Coach ხმოვან ზარებში არ მონაწილეობს. ესაუბრეთ თქვენს რომელიმე taf-ს.",
    "not_ready": "ეს taf ჯერ არ არის მზად ზარისთვის.",
    "device_only": "ხმოვანი ზარი იწყება tafs აპიდან, სისტემაში შესულ ტელეფონზე ან კომპიუტერზე."
  },
  "km": {
    "no_plan": "ការហៅជាសំឡេងមកជាមួយគម្រោង។ ជ្រើសរើសគម្រោងមួយ ដើម្បីនិយាយជាមួយ taf របស់អ្នក។",
    "company_limit": "ក្រុមហ៊ុនរបស់អ្នកបានដល់ដែនកំណត់ការចំណាយប្រចាំខែហើយ។ អ្នកដែលគ្រប់គ្រងការទូទាត់អាចបង្កើនវាបាន។",
    "unavailable": "សំឡេងមិនមានឥឡូវនេះទេ។ សូមព្យាយាមម្តងទៀតបន្តិចទៀត។",
    "day_used": "ថ្ងៃនេះមិនមាននាទីសំឡេងនៅសល់ទេ។",
    "no_credits": "គ្មាននាទីសំឡេង ឬក្រេឌីតនៅសល់សម្រាប់ការហៅទេ។ បន្ថែមកញ្ចប់ក្រេឌីត ឬរង់ចាំគម្រោងរបស់អ្នកបន្តថ្មី។",
    "open_elsewhere": "មានការហៅជាសំឡេងមួយកំពុងបើកនៅលើគណនីនេះរួចហើយ។ សូមបញ្ចប់វាជាមុនសិន រួចព្យាយាមម្តងទៀត។",
    "sign_in_again": "សូមចូលគណនីម្តងទៀត ដើម្បីចាប់ផ្តើមការហៅ។",
    "voice_off": "ការហៅជាសំឡេងមិនត្រូវបានបើកសម្រាប់គណនីនេះទេ។",
    "coach": "Coach មិនចូលរួមក្នុងការហៅជាសំឡេងទេ។ សូមនិយាយជាមួយ taf មួយរបស់អ្នក។",
    "not_ready": "taf នេះមិនទាន់រួចរាល់សម្រាប់ការហៅនៅឡើយទេ។",
    "device_only": "ការហៅជាសំឡេងចាប់ផ្តើមពីកម្មវិធី tafs នៅលើទូរសព្ទ ឬកុំព្យូទ័រដែលបានចូលគណនី។"
  },
  "ko": {
    "no_plan": "음성 통화는 요금제에 포함됩니다. taf와 대화하려면 요금제를 선택하세요.",
    "company_limit": "회사가 월 지출 한도에 도달했습니다. 결제를 관리하는 사람이 한도를 올릴 수 있습니다.",
    "unavailable": "지금은 음성을 사용할 수 없습니다. 잠시 후 다시 시도하세요.",
    "day_used": "오늘 남은 음성 시간이 없습니다.",
    "no_credits": "통화에 쓸 음성 시간이나 크레딧이 남아 있지 않습니다. 크레딧 팩을 추가하거나 요금제가 갱신될 때까지 기다리세요.",
    "open_elsewhere": "이 계정에서 이미 음성 통화가 열려 있습니다. 먼저 종료한 다음 다시 시도하세요.",
    "sign_in_again": "통화를 시작하려면 다시 로그인하세요.",
    "voice_off": "이 계정에서는 음성 통화가 켜져 있지 않습니다.",
    "coach": "Coach는 음성 통화를 하지 않습니다. taf 중 하나와 대화하세요.",
    "not_ready": "이 taf는 아직 통화할 준비가 되지 않았습니다.",
    "device_only": "음성 통화는 로그인된 휴대폰이나 컴퓨터의 tafs 앱에서 시작합니다."
  },
  "lo": {
    "no_plan": "ການໂທດ້ວຍສຽງມາພ້ອມກັບແຜນ. ເລືອກແຜນໜຶ່ງເພື່ອລົມກັບ taf ຂອງທ່ານ.",
    "company_limit": "ບໍລິສັດຂອງທ່ານຮອດຂີດຈຳກັດການໃຊ້ຈ່າຍປະຈຳເດືອນແລ້ວ. ຜູ້ທີ່ຈັດການການຮຽກເກັບເງິນສາມາດເພີ່ມມັນໄດ້.",
    "unavailable": "ສຽງບໍ່ມີດຽວນີ້. ລອງໃໝ່ໃນອີກຈັກໜ້ອຍ.",
    "day_used": "ມື້ນີ້ບໍ່ມີນາທີສຽງເຫຼືອແລ້ວ.",
    "no_credits": "ບໍ່ມີນາທີສຽງ ຫຼື ເຄຣດິດເຫຼືອສຳລັບການໂທ. ເພີ່ມຊຸດເຄຣດິດ ຫຼື ລໍຖ້າໃຫ້ແຜນຂອງທ່ານຕໍ່ອາຍຸ.",
    "open_elsewhere": "ມີການໂທດ້ວຍສຽງເປີດຢູ່ໃນບັນຊີນີ້ແລ້ວ. ວາງສາຍນັ້ນກ່ອນ, ແລ້ວລອງໃໝ່.",
    "sign_in_again": "ເຂົ້າສູ່ລະບົບອີກຄັ້ງເພື່ອເລີ່ມການໂທ.",
    "voice_off": "ການໂທດ້ວຍສຽງບໍ່ໄດ້ເປີດໃຊ້ສຳລັບບັນຊີນີ້.",
    "coach": "Coach ບໍ່ຮັບການໂທດ້ວຍສຽງ. ລົມກັບ taf ໃດໜຶ່ງຂອງທ່ານ.",
    "not_ready": "taf ນີ້ຍັງບໍ່ພ້ອມສຳລັບການໂທ.",
    "device_only": "ການໂທດ້ວຍສຽງເລີ່ມຈາກແອັບ tafs ໃນໂທລະສັບ ຫຼື ຄອມພິວເຕີທີ່ເຂົ້າສູ່ລະບົບແລ້ວ."
  },
  "lt": {
    "no_plan": "Balso skambučiai suteikiami su planu. Pasirinkite planą, kad galėtumėte kalbėti su savo taf.",
    "company_limit": "Jūsų įmonė pasiekė savo mėnesio išlaidų limitą. Atsiskaitymus tvarkantis asmuo gali jį padidinti.",
    "unavailable": "Balsas šiuo metu nepasiekiamas. Netrukus bandykite dar kartą.",
    "day_used": "Šiandien balso minučių nebeliko.",
    "no_credits": "Skambučiui neliko balso minučių ar kreditų. Pridėkite paketą arba palaukite, kol atsinaujins jūsų planas.",
    "open_elsewhere": "Šioje paskyroje jau atidarytas balso skambutis. Pirmiausia jį užbaikite, tada bandykite dar kartą.",
    "sign_in_again": "Norėdami pradėti skambutį, prisijunkite iš naujo.",
    "voice_off": "Balso skambučiai šiai paskyrai neįjungti.",
    "coach": "Coach nedalyvauja balso skambučiuose. Kalbėkite su vienu iš savo taf.",
    "not_ready": "Šis taf dar neparengtas skambučiui.",
    "device_only": "Balso skambutis pradedamas iš tafs programėlės prisijungusiame telefone ar kompiuteryje."
  },
  "lv": {
    "no_plan": "Balss zvani ir iekļauti plānā. Izvēlies plānu, lai runātu ar saviem taf.",
    "company_limit": "Tavs uzņēmums ir sasniedzis savu mēneša tēriņu limitu. Tas, kurš pārvalda norēķinus, var to palielināt.",
    "unavailable": "Balss pašlaik nav pieejama. Pēc brīža mēģini vēlreiz.",
    "day_used": "Šodien balss minūtes vairs nav atlikušas.",
    "no_credits": "Zvanam nav atlikušu balss minūšu vai kredītu. Pievieno paketi vai pagaidi, līdz tavs plāns atjaunosies.",
    "open_elsewhere": "Šajā kontā jau ir atvērts balss zvans. Vispirms beidz to un tad mēģini vēlreiz.",
    "sign_in_again": "Piesakies vēlreiz, lai sāktu zvanu.",
    "voice_off": "Balss zvani šim kontam nav ieslēgti.",
    "coach": "Coach nepiedalās balss zvanos. Runā ar kādu no saviem taf.",
    "not_ready": "Šis taf vēl nav gatavs zvanam.",
    "device_only": "Balss zvanu sāk tafs lietotnē tālrunī vai datorā, kurā esi pieteicies."
  },
  "mk": {
    "no_plan": "Гласовните повици доаѓаат со план. Избери план за да разговараш со твоите tafови.",
    "company_limit": "Твојата компанија го достигна својот месечен лимит за трошење. Тој што управува со наплатата може да го зголеми.",
    "unavailable": "Гласот не е достапен во моментов. Обиди се повторно за малку.",
    "day_used": "Денес не останаа гласовни минути.",
    "no_credits": "Нема преостанати гласовни минути ни кредити за повик. Додај пакет или почекај да се обнови твојот план.",
    "open_elsewhere": "На оваа сметка веќе има отворен гласовен повик. Прво заврши го, па обиди се повторно.",
    "sign_in_again": "Најави се повторно за да започнеш повик.",
    "voice_off": "Гласовните повици не се вклучени за оваа сметка.",
    "coach": "Coach не учествува во гласовни повици. Разговарај со некој од твоите tafови.",
    "not_ready": "Овој taf сè уште не е подготвен за повик.",
    "device_only": "Гласовниот повик започнува од апликацијата tafs на најавен телефон или компјутер."
  },
  "mn": {
    "no_plan": "Дуут дуудлага багцтай хамт ирдэг. taf-уудтайгаа ярихын тулд нэгийг сонгоно уу.",
    "company_limit": "Таны компани сарын зарцуулалтын хязгаартаа хүрсэн. Төлбөр тооцоог удирддаг хүн үүнийг нэмэгдүүлж болно.",
    "unavailable": "Дуу яг одоо боломжгүй байна. Түр хүлээгээд дахин оролдоно уу.",
    "day_used": "Өнөөдөр дуут минут үлдээгүй.",
    "no_credits": "Дуудлага хийх дуут минут эсвэл кредит үлдээгүй. Кредитийн багц нэмэх эсвэл багцаа шинэчлэгдэхийг хүлээнэ үү.",
    "open_elsewhere": "Энэ бүртгэл дээр дуут дуудлага аль хэдийн нээлттэй байна. Эхлээд түүнийг дуусгаад дахин оролдоно уу.",
    "sign_in_again": "Дуудлага эхлүүлэхийн тулд дахин нэвтэрнэ үү.",
    "voice_off": "Энэ бүртгэлд дуут дуудлага идэвхжээгүй байна.",
    "coach": "Coach дуут дуудлагад оролцдоггүй. taf-уудынхаа аль нэгтэй нь ярина уу.",
    "not_ready": "Энэ taf дуудлагад хараахан бэлэн болоогүй байна.",
    "device_only": "Дуут дуудлагыг нэвтэрсэн утас эсвэл компьютер дээрх tafs аппаас эхлүүлнэ."
  },
  "ne": {
    "no_plan": "भ्वाइस कल योजनासँगै आउँछन्। आफ्ना taf सँग कुरा गर्न एउटा योजना छान्नुहोस्।",
    "company_limit": "तपाईंको कम्पनी आफ्नो मासिक खर्च सीमामा पुग्यो। बिलिङ व्यवस्थापन गर्ने व्यक्तिले यसलाई बढाउन सक्नुहुन्छ।",
    "unavailable": "भ्वाइस अहिले उपलब्ध छैन। केही बेरमा फेरि प्रयास गर्नुहोस्।",
    "day_used": "आज कुनै भ्वाइस मिनेट बाँकी छैन।",
    "no_credits": "कलका लागि कुनै भ्वाइस मिनेट वा क्रेडिट बाँकी छैन। एउटा प्याक थप्नुहोस्, वा तपाईंको योजना नवीकरण हुन पर्खनुहोस्।",
    "open_elsewhere": "यो खातामा पहिले नै एउटा भ्वाइस कल खुला छ। पहिले त्यसलाई अन्त्य गर्नुहोस्, अनि फेरि प्रयास गर्नुहोस्।",
    "sign_in_again": "कल सुरु गर्न फेरि साइन इन गर्नुहोस्।",
    "voice_off": "यो खाताका लागि भ्वाइस कल सक्रिय छैनन्।",
    "coach": "Coach भ्वाइस कलमा हुँदैन। आफ्ना कुनै एक taf सँग कुरा गर्नुहोस्।",
    "not_ready": "यो taf अझै कलका लागि तयार छैन।",
    "device_only": "भ्वाइस कल साइन इन गरिएको फोन वा कम्प्युटरको tafs एपबाट सुरु हुन्छ।"
  },
  "nl": {
    "no_plan": "Spraakgesprekken horen bij een abonnement. Kies er een om met je tafs te praten.",
    "company_limit": "Je bedrijf heeft zijn maandelijkse uitgavenlimiet bereikt. Wie de facturering beheert, kan die verhogen.",
    "unavailable": "Spraak is nu niet beschikbaar. Probeer het zo opnieuw.",
    "day_used": "Vandaag geen spraakminuten meer over.",
    "no_credits": "Geen spraakminuten of credits meer voor een gesprek. Voeg een pakket toe, of wacht tot je abonnement wordt vernieuwd.",
    "open_elsewhere": "Er staat al een spraakgesprek open op dit account. Beëindig dat eerst en probeer het dan opnieuw.",
    "sign_in_again": "Log opnieuw in om een gesprek te starten.",
    "voice_off": "Spraakgesprekken staan niet aan voor dit account.",
    "coach": "Coach doet geen spraakgesprekken. Praat met een van je tafs.",
    "not_ready": "Deze taf is nog niet klaar voor een gesprek.",
    "device_only": "Een spraakgesprek start je in de tafs-app op een ingelogde telefoon of computer."
  },
  "pl": {
    "no_plan": "Rozmowy głosowe są częścią planu. Wybierz plan, aby rozmawiać ze swoimi tafs.",
    "company_limit": "Twoja firma osiągnęła swój miesięczny limit wydatków. Osoba zarządzająca rozliczeniami może go podnieść.",
    "unavailable": "Głos jest teraz niedostępny. Spróbuj ponownie za chwilę.",
    "day_used": "Na dziś nie zostały już minuty głosowe.",
    "no_credits": "Nie zostały już minuty głosowe ani kredyty na rozmowę. Dodaj pakiet albo poczekaj, aż Twój plan się odnowi.",
    "open_elsewhere": "Na tym koncie jest już otwarta rozmowa głosowa. Najpierw ją zakończ, a potem spróbuj ponownie.",
    "sign_in_again": "Zaloguj się ponownie, aby rozpocząć rozmowę.",
    "voice_off": "Rozmowy głosowe nie są włączone dla tego konta.",
    "coach": "Coach nie prowadzi rozmów głosowych. Porozmawiaj z jednym ze swoich tafs.",
    "not_ready": "Ten taf nie jest jeszcze gotowy do rozmowy.",
    "device_only": "Rozmowę głosową rozpoczyna się w aplikacji tafs na zalogowanym telefonie lub komputerze."
  },
  "pt": {
    "no_plan": "As chamadas de voz vêm com um plano. Escolha um para falar com os seus tafs.",
    "company_limit": "A sua empresa atingiu o limite de gastos mensal. Quem gere a faturação pode aumentá-lo.",
    "unavailable": "A voz não está disponível neste momento. Tente novamente daqui a pouco.",
    "day_used": "Não restam minutos de voz hoje.",
    "no_credits": "Não restam minutos de voz nem créditos para uma chamada. Adicione um pacote ou aguarde a renovação do seu plano.",
    "open_elsewhere": "Já existe uma chamada de voz aberta nesta conta. Termine-a primeiro e tente novamente.",
    "sign_in_again": "Inicie sessão novamente para começar uma chamada.",
    "voice_off": "As chamadas de voz não estão ativadas nesta conta.",
    "coach": "O Coach não faz chamadas de voz. Fale com um dos seus tafs.",
    "not_ready": "Este taf ainda não está pronto para uma chamada.",
    "device_only": "As chamadas de voz começam na app tafs, num telemóvel ou computador com sessão iniciada."
  },
  "pt-BR": {
    "no_plan": "As chamadas de voz vêm com um plano. Escolha um para falar com seus tafs.",
    "company_limit": "Sua empresa atingiu o limite de gastos mensal. Quem gerencia o faturamento pode aumentá-lo.",
    "unavailable": "A voz não está disponível no momento. Tente novamente em instantes.",
    "day_used": "Não há mais minutos de voz hoje.",
    "no_credits": "Não há mais minutos de voz nem créditos para uma chamada. Adicione um pacote ou aguarde a renovação do seu plano.",
    "open_elsewhere": "Já existe uma chamada de voz aberta nesta conta. Encerre-a primeiro e tente novamente.",
    "sign_in_again": "Entre novamente para iniciar uma chamada.",
    "voice_off": "As chamadas de voz não estão ativadas nesta conta.",
    "coach": "O Coach não faz chamadas de voz. Fale com um dos seus tafs.",
    "not_ready": "Este taf ainda não está pronto para uma chamada.",
    "device_only": "As chamadas de voz começam no app tafs, em um celular ou computador conectado."
  },
  "ro": {
    "no_plan": "Apelurile vocale vin cu un plan. Alegeți unul ca să vorbiți cu tafurile dvs.",
    "company_limit": "Compania dvs. a atins limita lunară de cheltuieli. Cine gestionează facturarea o poate mări.",
    "unavailable": "Vocea nu este disponibilă acum. Încercați din nou peste câteva momente.",
    "day_used": "Nu mai sunt minute de voce astăzi.",
    "no_credits": "Nu mai sunt minute de voce sau credite pentru un apel. Adăugați un pachet sau așteptați reînnoirea planului dvs.",
    "open_elsewhere": "Pe acest cont există deja un apel vocal deschis. Încheiați-l mai întâi, apoi încercați din nou.",
    "sign_in_again": "Conectați-vă din nou pentru a începe un apel.",
    "voice_off": "Apelurile vocale nu sunt activate pentru acest cont.",
    "coach": "Coach nu participă la apeluri vocale. Vorbiți cu unul dintre tafurile dvs.",
    "not_ready": "Acest taf nu este încă pregătit pentru un apel.",
    "device_only": "Un apel vocal începe din aplicația tafs, pe un telefon sau un computer conectat."
  },
  "sk": {
    "no_plan": "Hlasové hovory sú súčasťou tarifu. Vyberte si ho a hovorte so svojimi tafmi.",
    "company_limit": "Vaša firma dosiahla svoj mesačný limit výdavkov. Ten, kto spravuje fakturáciu, ho môže zvýšiť.",
    "unavailable": "Hlas teraz nie je dostupný. Skúste to o chvíľu.",
    "day_used": "Dnes už nezostali žiadne hlasové minúty.",
    "no_credits": "Na hovor nezostali žiadne hlasové minúty ani kredity. Pridajte balík alebo počkajte, kým sa váš tarif obnoví.",
    "open_elsewhere": "Na tomto účte je už otvorený hlasový hovor. Najprv ho ukončite a potom to skúste znova.",
    "sign_in_again": "Ak chcete začať hovor, znova sa prihláste.",
    "voice_off": "Hlasové hovory nie sú pre tento účet zapnuté.",
    "coach": "Coach nevedie hlasové hovory. Hovorte s niektorým zo svojich tafov.",
    "not_ready": "Tento taf ešte nie je pripravený na hovor.",
    "device_only": "Hlasový hovor sa začína z aplikácie tafs v prihlásenom telefóne alebo počítači."
  },
  "sl": {
    "no_plan": "Glasovni klici so del naročnine. Izberite jo, da se boste lahko pogovarjali s svojimi tafi.",
    "company_limit": "Vaše podjetje je doseglo svojo mesečno omejitev porabe. Tisti, ki upravlja obračunavanje, jo lahko zviša.",
    "unavailable": "Glas trenutno ni na voljo. Poskusite čez trenutek.",
    "day_used": "Danes ni več glasovnih minut.",
    "no_credits": "Za klic ni več glasovnih minut ali kreditov. Dodajte paket ali počakajte, da se vaša naročnina obnovi.",
    "open_elsewhere": "V tem računu je glasovni klic že odprt. Najprej ga končajte, nato poskusite znova.",
    "sign_in_again": "Za začetek klica se znova prijavite.",
    "voice_off": "Glasovni klici za ta račun niso vklopljeni.",
    "coach": "Coach ne sodeluje v glasovnih klicih. Pogovorite se z enim od svojih tafov.",
    "not_ready": "Ta taf še ni pripravljen na klic.",
    "device_only": "Glasovni klic se začne v aplikaciji tafs na prijavljenem telefonu ali računalniku."
  },
  "sq": {
    "no_plan": "Thirrjet zanore vijnë me një plan. Zgjidhni një për të folur me tafs-et tuaj.",
    "company_limit": "Kompania juaj arriti kufirin e saj mujor të shpenzimeve. Ai që menaxhon faturimin mund ta rrisë.",
    "unavailable": "Zëri nuk ofrohet tani. Provoni sërish pas pak.",
    "day_used": "Sot nuk kanë mbetur më minuta zëri.",
    "no_credits": "Nuk kanë mbetur minuta zëri ose kredite për një thirrje. Shtoni një paketë ose prisni që të rinovohet plani juaj.",
    "open_elsewhere": "Në këtë llogari ka tashmë një thirrje zanore të hapur. Mbylleni fillimisht, pastaj provoni sërish.",
    "sign_in_again": "Hyni sërish për të nisur një thirrje.",
    "voice_off": "Thirrjet zanore nuk janë aktivizuar për këtë llogari.",
    "coach": "Coach nuk merr pjesë në thirrje zanore. Flisni me një nga tafs-et tuaj.",
    "not_ready": "Ky taf nuk është ende gati për një thirrje.",
    "device_only": "Thirrja zanore nis nga aplikacioni tafs, në një telefon ose kompjuter ku keni hyrë."
  },
  "sr-Latn": {
    "no_plan": "Glasovni pozivi dolaze uz plan. Odaberite ga da biste razgovarali sa svojim tafovima.",
    "company_limit": "Vaša kompanija je dostigla svoje mesečno ograničenje potrošnje. Osoba koja upravlja naplatom može da ga podigne.",
    "unavailable": "Glas trenutno nije dostupan. Pokušajte ponovo za trenutak.",
    "day_used": "Danas više nema glasovnih minuta.",
    "no_credits": "Za poziv više nema glasovnih minuta ni kredita. Dodajte paket ili sačekajte da se vaš plan obnovi.",
    "open_elsewhere": "Na ovom nalogu je već otvoren glasovni poziv. Prvo ga završite, a zatim pokušajte ponovo.",
    "sign_in_again": "Ponovo se prijavite da biste započeli poziv.",
    "voice_off": "Glasovni pozivi nisu uključeni za ovaj nalog.",
    "coach": "Coach ne učestvuje u glasovnim pozivima. Razgovarajte sa jednim od svojih tafova.",
    "not_ready": "Ovaj taf još nije spreman za poziv.",
    "device_only": "Glasovni poziv počinje iz aplikacije tafs na prijavljenom telefonu ili računaru."
  },
  "th": {
    "no_plan": "การโทรด้วยเสียงมาพร้อมกับแพ็กเกจ เลือกแพ็กเกจเพื่อคุยกับ taf ของคุณ",
    "company_limit": "บริษัทของคุณใช้จ่ายถึงขีดจำกัดรายเดือนแล้ว ผู้ที่จัดการการเรียกเก็บเงินเพิ่มขีดจำกัดได้",
    "unavailable": "ตอนนี้ใช้เสียงไม่ได้ ลองอีกครั้งในอีกสักครู่",
    "day_used": "วันนี้ไม่มีนาทีเสียงเหลือแล้ว",
    "no_credits": "ไม่มีนาทีเสียงหรือเครดิตเหลือสำหรับการโทร เพิ่มแพ็ก หรือรอให้แพ็กเกจของคุณต่ออายุ",
    "open_elsewhere": "มีการโทรด้วยเสียงเปิดอยู่ในบัญชีนี้แล้ว วางสายนั้นก่อน แล้วลองอีกครั้ง",
    "sign_in_again": "ลงชื่อเข้าใช้อีกครั้งเพื่อเริ่มการโทร",
    "voice_off": "การโทรด้วยเสียงไม่ได้เปิดใช้สำหรับบัญชีนี้",
    "coach": "Coach ไม่รับการโทรด้วยเสียง คุยกับ taf ตัวใดตัวหนึ่งของคุณ",
    "not_ready": "taf นี้ยังไม่พร้อมสำหรับการโทร",
    "device_only": "การโทรด้วยเสียงเริ่มจากแอป tafs บนโทรศัพท์หรือคอมพิวเตอร์ที่ลงชื่อเข้าใช้แล้ว"
  },
  "tk": {
    "no_plan": "Sesli jaňlar meýilnama bilen gelýär. tafs-laryňyz bilen gürleşmek üçin birini saýlaň.",
    "company_limit": "Kompaniýaňyz aýlyk çykdajy çägine ýetdi. Tölegleri dolandyrýan adam ony ýokary galdyryp biler.",
    "unavailable": "Ses häzir elýeterli däl. Birazdan täzeden synanyşyň.",
    "day_used": "Şu gün ses minutlary galmady.",
    "no_credits": "Jaň üçin ses minutlary ýa-da kredit galmady. Paket goşuň ýa-da meýilnamaňyzyň täzelenmegine garaşyň.",
    "open_elsewhere": "Bu hasapda eýýäm açyk sesli jaň bar. Ilki ony tamamlaň, soňra täzeden synanyşyň.",
    "sign_in_again": "Jaň başlamak üçin täzeden giriň.",
    "voice_off": "Bu hasap üçin sesli jaňlar açyk däl.",
    "coach": "Coach sesli jaňlara gatnaşmaýar. tafs-laryňyzyň biri bilen gürleşiň.",
    "not_ready": "Bu taf heniz jaňa taýýar däl.",
    "device_only": "Sesli jaň giren telefonyňyzdaky ýa-da kompýuteriňizdäki tafs programmasyndan başlaýar."
  },
  "tr": {
    "no_plan": "Sesli aramalar bir planla gelir. tafs'larınızla konuşmak için bir plan seçin.",
    "company_limit": "Şirketiniz aylık harcama limitine ulaştı. Faturalandırmayı yöneten kişi limiti yükseltebilir.",
    "unavailable": "Ses şu anda kullanılamıyor. Biraz sonra tekrar deneyin.",
    "day_used": "Bugün ses dakikası kalmadı.",
    "no_credits": "Arama için ses dakikası veya kredi kalmadı. Bir paket ekleyin ya da planınızın yenilenmesini bekleyin.",
    "open_elsewhere": "Bu hesapta zaten açık bir sesli arama var. Önce onu bitirin, sonra tekrar deneyin.",
    "sign_in_again": "Arama başlatmak için tekrar oturum açın.",
    "voice_off": "Bu hesap için sesli aramalar açık değil.",
    "coach": "Coach sesli aramalara katılmaz. tafs'larınızdan biriyle konuşun.",
    "not_ready": "Bu taf henüz aramaya hazır değil.",
    "device_only": "Sesli arama, oturum açılmış bir telefon veya bilgisayardaki tafs uygulamasından başlar."
  },
  "ur": {
    "no_plan": "وائس کالیں پلان کے ساتھ آتی ہیں۔ اپنے taf سے بات کرنے کے لیے پلان چنیں۔",
    "company_limit": "آپ کی کمپنی اپنی ماہانہ خرچ کی حد تک پہنچ گئی ہے۔ بلنگ کا انتظام کرنے والا اسے بڑھا سکتا ہے۔",
    "unavailable": "وائس ابھی دستیاب نہیں۔ تھوڑی دیر میں دوبارہ کوشش کریں۔",
    "day_used": "آج کوئی وائس منٹ باقی نہیں۔",
    "no_credits": "کال کے لیے کوئی وائس منٹ یا کریڈٹ باقی نہیں۔ پیک شامل کریں، یا اپنے پلان کی تجدید کا انتظار کریں۔",
    "open_elsewhere": "اس اکاؤنٹ پر پہلے سے ایک وائس کال کھلی ہے۔ پہلے اسے ختم کریں، پھر دوبارہ کوشش کریں۔",
    "sign_in_again": "کال شروع کرنے کے لیے دوبارہ سائن ان کریں۔",
    "voice_off": "اس اکاؤنٹ کے لیے وائس کالیں فعال نہیں ہیں۔",
    "coach": "وائس کالیں Coach کے ساتھ نہیں ہوتیں۔ اپنے کسی taf سے بات کریں۔",
    "not_ready": "یہ taf ابھی کال کے لیے تیار نہیں۔",
    "device_only": "وائس کال سائن ان شدہ فون یا کمپیوٹر پر tafs ایپ سے شروع ہوتی ہے۔"
  },
  "vi": {
    "no_plan": "Cuộc gọi thoại đi kèm với một gói đăng ký. Hãy chọn một gói để nói chuyện với các tafs của bạn.",
    "company_limit": "Công ty bạn đã chạm hạn mức chi tiêu hằng tháng. Người quản lý thanh toán có thể nâng hạn mức.",
    "unavailable": "Hiện chưa dùng được giọng nói. Hãy thử lại sau giây lát.",
    "day_used": "Hôm nay đã hết phút thoại.",
    "no_credits": "Không còn phút thoại hoặc tín dụng cho cuộc gọi. Hãy thêm gói, hoặc chờ gói đăng ký của bạn được gia hạn.",
    "open_elsewhere": "Tài khoản này đã có một cuộc gọi thoại đang mở. Hãy kết thúc cuộc gọi đó trước rồi thử lại.",
    "sign_in_again": "Hãy đăng nhập lại để bắt đầu cuộc gọi.",
    "voice_off": "Cuộc gọi thoại chưa được bật cho tài khoản này.",
    "coach": "Coach không tham gia cuộc gọi thoại. Hãy nói chuyện với một trong các tafs của bạn.",
    "not_ready": "taf này chưa sẵn sàng cho cuộc gọi.",
    "device_only": "Cuộc gọi thoại bắt đầu từ ứng dụng tafs trên điện thoại hoặc máy tính đã đăng nhập."
  },
  "zh-Hant": {
    "no_plan": "語音通話包含在方案中。選擇方案即可和您的 taf 說話。",
    "company_limit": "貴公司已達每月支出上限。管理帳單的人可以提高上限。",
    "unavailable": "目前無法使用語音。請稍後再試。",
    "day_used": "今天的語音分鐘數已用完。",
    "no_credits": "沒有可用於通話的語音分鐘數或點數。請加購點數包，或等候方案更新。",
    "open_elsewhere": "這個帳戶已有一通語音通話開著。請先結束它，再試一次。",
    "sign_in_again": "請重新登入以開始通話。",
    "voice_off": "這個帳戶尚未開啟語音通話。",
    "coach": "Coach 不提供語音通話。請和您的其中一個 taf 說話。",
    "not_ready": "這個 taf 還沒準備好通話。",
    "device_only": "語音通話須從已登入的手機或電腦上的 tafs app 開始。"
  }
};

/**
 * What a call's start says where the call may go badly in the app's language (languages.ts says `low`): that the taf
 * may not understand or speak it well yet, that English works best, or Chat. Each language's line names its own
 * language; English's says "this language" and is the fallback. Sent as the start's `language_line`, for the app to
 * show as it is before the call. Written in every language the apps speak, so a language the data moves to `low`
 * already has its line.
 */
export const VOICE_LANGUAGE_LOW_LINES: Readonly<Record<string, string>> = {
  "ar": "في المكالمة، قد لا يفهم taf لديك العربية أو يتحدثها جيدًا بعد. تعمل الإنجليزية بشكل أفضل، أو انتقل إلى المحادثة.",
  "az": "Zəng zamanı taf-ınız Azərbaycan dilini hələ yaxşı başa düşməyə və ya danışmaya bilər. Ən yaxşı ingilis dili işləyir, ya da Söhbətə keçin.",
  "bg": "По време на разговор вашият taf може все още да не разбира или да не говори добре български. Английският работи най-добре, или преминете към Чат.",
  "bn": "কলে আপনার taf হয়তো এখনও বাংলা ভালোভাবে বুঝতে বা বলতে পারবে না। ইংরেজিতে সবচেয়ে ভালো কাজ করে, অথবা চ্যাটে চলে যান।",
  "ca": "En una trucada, és possible que el teu taf encara no entengui ni parli bé el català. L'anglès funciona millor, o canvia al Xat.",
  "cs": "Během hovoru nemusí váš taf zatím dobře rozumět češtině ani česky mluvit. Nejlépe funguje angličtina, nebo přejděte na Chat.",
  "de": "Bei einem Anruf versteht oder spricht dein taf Deutsch vielleicht noch nicht gut. Englisch funktioniert am besten, oder wechsle zum Chat.",
  "el": "Σε μια κλήση, το taf σου μπορεί να μην καταλαβαίνει ή να μη μιλά ακόμη καλά ελληνικά. Τα αγγλικά λειτουργούν καλύτερα, ή πήγαινε στη Συνομιλία.",
  "en": "On a call, your taf may not understand or speak this language well yet. English works best, or switch to Chat.",
  "es": "En una llamada, puede que tu taf aún no entienda ni hable bien el español. El inglés funciona mejor, o cambia al Chat.",
  "et": "Kõne ajal ei pruugi su taf eesti keelt veel hästi mõista ega rääkida. Inglise keel toimib kõige paremini, või mine üle Vestlusele.",
  "fr": "Pendant un appel, votre taf risque de ne pas encore bien comprendre ou parler le français. L'anglais fonctionne le mieux, ou passez au Chat.",
  "he": "בשיחת קול, ייתכן שה-taf עדיין לא יבין עברית או לא ידבר בה היטב. אנגלית עובדת הכי טוב, או אפשר להקיש על שיחה ולכתוב.",
  "hi": "कॉल पर हो सकता है कि आपका taf अभी हिंदी ठीक से न समझे या न बोल पाए। अंग्रेज़ी सबसे अच्छी चलती है, या चैट पर जाएँ।",
  "hr": "Tijekom poziva vaš taf možda još ne razumije ili ne govori dobro hrvatski. Najbolje radi engleski, ili prijeđite na Razgovor.",
  "hu": "Hívás közben a tafod talán még nem érti vagy beszéli jól a magyart. Az angol működik a legjobban, vagy válts a Csevegésre.",
  "hy": "Զանգի ժամանակ ձեր taf-ը կարող է դեռ լավ չհասկանալ կամ չխոսել հայերեն։ Անգլերենը լավագույնս է աշխատում, կամ անցեք Զրույցին։",
  "id": "Saat panggilan, taf Anda mungkin belum bisa memahami atau berbicara bahasa Indonesia dengan baik. Bahasa Inggris paling baik, atau beralih ke Obrolan.",
  "it": "Durante una chiamata, il tuo taf potrebbe non capire o parlare ancora bene l'italiano. L'inglese funziona meglio, oppure passa alla Chat.",
  "ja": "通話では、tafがまだ日本語をうまく聞き取れなかったり話せなかったりすることがあります。英語がいちばん確実です。チャットに切り替えることもできます。",
  "ka": "ზარის დროს თქვენმა taf-მა შეიძლება ქართული ჯერ კარგად ვერ გაიგოს ან ვერ ილაპარაკოს. ინგლისური საუკეთესოდ მუშაობს, ან გადადით ჩატზე.",
  "km": "ក្នុងការហៅ taf របស់អ្នកប្រហែលជាមិនទាន់យល់ ឬនិយាយភាសាខ្មែរបានល្អនៅឡើយទេ។ ភាសាអង់គ្លេសដំណើរការល្អបំផុត ឬប្ដូរទៅការសន្ទនា។",
  "ko": "통화 중에는 taf가 아직 한국어를 잘 알아듣거나 말하지 못할 수 있습니다. 영어가 가장 잘 작동하며, 채팅으로 전환할 수도 있습니다.",
  "lo": "ໃນການໂທ, taf ຂອງທ່ານອາດຍັງບໍ່ເຂົ້າໃຈ ຫຼື ເວົ້າພາສາລາວໄດ້ດີ. ພາສາອັງກິດໃຊ້ໄດ້ດີທີ່ສຸດ, ຫຼື ປ່ຽນໄປທີ່ ສົນທະນາ.",
  "lt": "Skambučio metu jūsų taf gali dar ne itin gerai suprasti ar kalbėti lietuviškai. Geriausiai veikia anglų kalba, arba pereikite į Pokalbį.",
  "lv": "Zvana laikā tavs taf, iespējams, vēl labi nesaprot vai nerunā latviski. Vislabāk darbojas angļu valoda, vai pārej uz Sarunu.",
  "mk": "Во повик, твојот taf можеби сѐ уште не разбира или не зборува добро македонски. Најдобро работи англискиот, или премини на Разговор.",
  "mn": "Дуудлагын үеэр таны taf монгол хэлийг хараахан сайн ойлгохгүй эсвэл ярихгүй байж магадгүй. Англи хэл хамгийн сайн ажиллана, эсвэл Чат руу шилжээрэй.",
  "ne": "कलमा, तपाईंको taf ले अझै नेपाली राम्रोसँग बुझ्न वा बोल्न नसक्न सक्छ। अंग्रेजी सबैभन्दा राम्रो चल्छ, वा च्याटमा जानुहोस्।",
  "nl": "Tijdens een gesprek verstaat of spreekt je taf misschien nog niet goed Nederlands. Engels werkt het best, of schakel over naar Chat.",
  "pl": "Podczas rozmowy głosowej Twój taf może jeszcze słabo rozumieć i mówić po polsku. Najlepiej działa angielski. Możesz też przejść do Czatu.",
  "pt": "Numa chamada, o seu taf pode ainda não compreender nem falar bem português. O inglês funciona melhor, ou mude para o Chat.",
  "pt-BR": "Em uma ligação, seu taf talvez ainda não entenda nem fale bem português. O inglês funciona melhor, ou mude para o Chat.",
  "ro": "În timpul unui apel, taful dvs. s-ar putea să nu înțeleagă sau să nu vorbească încă bine limba română. Engleza funcționează cel mai bine sau treceți la Conversație.",
  "sk": "Počas hovoru váš taf zatiaľ nemusí dobre rozumieť slovenčine ani po slovensky hovoriť. Najlepšie funguje angličtina, alebo prejdite na Chat.",
  "sl": "Med klicem vaš taf slovenščine morda še ne razume ali govori dobro. Najbolje deluje angleščina, ali pa preklopite na Klepet.",
  "sq": "Gjatë një telefonate, taf-i juaj mund të mos e kuptojë ose ta flasë ende mirë shqipen. Anglishtja funksionon më mirë, ose kaloni te Biseda.",
  "sr-Latn": "Tokom poziva vaš taf možda još ne razume ili ne govori dobro srpski. Najbolje radi engleski, ili pređite na Razgovor.",
  "th": "ระหว่างการโทร taf ของคุณอาจยังฟังหรือพูดภาษาไทยได้ไม่ดีนัก ภาษาอังกฤษใช้ได้ดีที่สุด หรือเปลี่ยนไปที่แชต",
  "tk": "Jaň wagtynda taf-yňyz türkmen dilini entek gowy düşünmezligi ýa-da gowy gürläp bilmezligi mümkin. Iňlis dili iň gowy işleýär, ýa-da Söhbetdeşlige geçiň.",
  "tr": "Bir aramada tafınız Türkçeyi henüz iyi anlamayabilir veya konuşamayabilir. En iyi sonucu İngilizce verir; isterseniz Sohbet'e geçin.",
  "ur": "کال پر ہو سکتا ہے کہ آپ کا taf ابھی اردو ٹھیک سے نہ سمجھے یا نہ بول سکے۔ انگریزی سب سے بہتر چلتی ہے، یا چیٹ پر جائیں۔",
  "vi": "Trong cuộc gọi, taf có thể chưa hiểu hoặc nói tiếng Việt tốt. Tiếng Anh hoạt động tốt nhất, hoặc hãy chuyển sang Trò chuyện.",
  "zh-Hant": "taf 在通話中可能還聽不太懂中文，也說得不太好。英文效果最好，或改用「對話」。"
};
