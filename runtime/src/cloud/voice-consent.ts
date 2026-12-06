/**
 * Consent A, the words a person accepts before a voice call first opens their mic, as signed: version 2026-12-06, in
 * every language the app speaks. The English binds; each other language says the same. What is accepted is the version
 * and the SHA-256 of the words shown (voiceConsentWords), so a changed word is a new consent, asked again.
 */
export const VOICE_CONSENT_VERSION = "2026-12-06";

/** The SHA-256 of the signed English, as its three lines: the title, the body and the two buttons. */
export const VOICE_CONSENT_SIGNED_SHA256 = "d5dd541770ea804a41a6b71b2760ce5794382f24774a39ea19bb32751c1dcad6";

export interface VoiceConsentText { title: string; body: string; allow: string; not_now: string }

export const VOICE_CONSENT: Readonly<Record<string, VoiceConsentText>> = {
  "ar": {
    "title": "تحدّث إلى tafs الخاصة بك",
    "body": "عندما تتحدث إلى taf، يُرسَل ما يسمعه الميكروفون، من لحظة نقرك حتى تتوقف، عبر مُرحِّل tafs cloud إلى Microsoft Azure في الاتحاد الأوروبي. هناك تفهمه خدمة الكلام من Microsoft ونموذج كلام من OpenAI تشغّله Microsoft، ويقرآن لك بصوت عالٍ ردود taf ونتائجه المكتملة، لذا تُرسَل هذه أيضًا إلى هناك، مع إخفاء الرموز والمفاتيح، ومن دون مبالغ في السيارة. قد تُلتقط أصوات أخرى بالقرب منك. لا تستخدم Microsoft أيًّا من ذلك لتدريب النماذج، ولا تشاركه مع OpenAI، ولا تحتفظ به، إلا أنه إذا علّمت فحوصاتها التلقائية شيئًا على أنه إساءة استخدام محتملة، فقد تحتفظ بذلك الجزء ليراجعه أشخاص في أوروبا. لا يحتفظ tafs بأي تسجيل: لا يبقى في المحادثة إلا ما ترسله إلى taf وردّه، كنص. عندما يُسمح لـ taf بإرسال رسالة بريد إلكتروني من تلقاء نفسه، يقرؤها لك أولًا بصوت عالٍ مع أي عنوان تظهره، ويرسلها إذا وافقت. لا يستطيع الصوت الموافقة أو الرفض أو الدفع. أوقفه في أي وقت من الحساب.",
    "allow": "السماح بالصوت",
    "not_now": "ليس الآن"
  },
  "az": {
    "title": "Taf-larınızla danışın",
    "body": "Bir taf ilə danışanda, toxunduğunuz andan dayanana qədər mikrofonunuzun eşitdikləri tafs cloud-un ötürücüsü vasitəsilə Avropa İttifaqındakı Microsoft Azure-a göndərilir. Orada Microsoft-un nitq xidməti və Microsoft-un idarə etdiyi OpenAI nitq modeli bunu başa düşür və taf-ınızın cavablarını və hazır nəticələrini sizə səsli oxuyur, ona görə də bunlar da ora göndərilir, kodlar və açarlar gizlədilmiş halda, avtomobildə isə məbləğlər olmadan. Mikrofon yaxınlığınızdakı başqa səsləri də tuta bilər. Microsoft bunların heç birini modelləri öyrətmək üçün istifadə etmir, OpenAI ilə paylaşmır və saxlamır; yalnız avtomatik yoxlamaları nəyisə mümkün sui-istifadə kimi qeyd edərsə, həmin hissəni Avropadakı insanların nəzərdən keçirməsi üçün saxlaya bilər. tafs heç bir səs yazısı saxlamır: söhbətdə mətn kimi yalnız taf-a göndərdikləriniz və onun cavabı qalır. Taf-a e-poçt məktubunu özü göndərməyə icazə veriləndə, o, əvvəlcə məktubu orada görünən istənilən ünvanla birlikdə sizə səsli oxuyur və razılaşsanız, göndərir. Səslə təsdiqləmək, rədd etmək və ya ödəmək olmaz. İstənilən vaxt Hesab bölməsində söndürün.",
    "allow": "Səsə icazə ver",
    "not_now": "İndi yox"
  },
  "bg": {
    "title": "Говорете с вашите tafs",
    "body": "Когато говорите с taf, това, което чува микрофонът ви, от докосването ви, докато спрете, отива през ретранслатора на tafs cloud в Microsoft Azure в Европейския съюз. Там речевата услуга на Microsoft и речев модел на OpenAI, управляван от Microsoft, го разбират и ви прочитат на глас отговорите на вашия taf и готовите му резултати, така че и те отиват там, със скрити кодове и ключове, а в колата без суми. Може да бъдат уловени и други гласове около вас. Microsoft не използва нищо от това за обучение на модели, не го споделя с OpenAI и не го пази, освен ако автоматичните ѝ проверки отбележат нещо като възможна злоупотреба: тогава тя може да запази тази част, за да я прегледат хора в Европа. tafs не пази запис: в чата остават само изпратеното от вас до taf и неговият отговор, като текст. Когато taf може да изпрати имейл сам, той първо ви го прочита на глас заедно с всеки адрес, който се вижда в него, и го изпраща, ако сте съгласни. Гласът не може да одобрява, отказва или плаща. Изключете го по всяко време в Акаунт.",
    "allow": "Разрешаване на гласа",
    "not_now": "Не сега"
  },
  "bn": {
    "title": "আপনার tafs-এর সঙ্গে কথা বলুন",
    "body": "আপনি যখন কোনো taf-এর সঙ্গে কথা বলেন, আপনার ট্যাপ থেকে থামা পর্যন্ত আপনার মাইক্রোফোন যা শোনে, তা tafs cloud-এর রিলের মাধ্যমে ইউরোপীয় ইউনিয়নে Microsoft Azure-এ যায়। সেখানে Microsoft-এর স্পিচ সার্ভিস এবং Microsoft-এর চালানো OpenAI-এর একটি স্পিচ মডেল তা বোঝে এবং আপনার taf-এর উত্তর ও তার সম্পূর্ণ ফলাফল জোরে পড়ে শোনায়, তাই সেগুলোও সেখানে যায়, কোড ও কী লুকানো থাকে, আর গাড়িতে কোনো টাকার অঙ্ক থাকে না। আপনার কাছাকাছি অন্য কণ্ঠস্বরও ধরা পড়তে পারে। Microsoft এর কিছুই মডেল প্রশিক্ষণে ব্যবহার করে না, OpenAI-এর সঙ্গে শেয়ার করে না এবং রাখে না; তবে এর স্বয়ংক্রিয় যাচাই যদি কোনো কিছুকে সম্ভাব্য অপব্যবহার হিসেবে চিহ্নিত করে, তাহলে ইউরোপের মানুষদের পর্যালোচনার জন্য সেই অংশটি রাখতে পারে। tafs কোনো রেকর্ডিং রাখে না: চ্যাটে শুধু আপনি taf-কে যা পাঠান এবং তার উত্তর লেখা হিসেবে থাকে। কোনো taf যখন নিজে থেকে একটি ইমেইল পাঠাতে পারে, তখন সে প্রথমে ইমেইলে দেখানো যেকোনো ঠিকানাসহ সেটি আপনাকে পড়ে শোনায়, এবং আপনি রাজি হলে পাঠায়। ভয়েস দিয়ে অনুমোদন, প্রত্যাখ্যান বা অর্থপ্রদান করা যায় না। যেকোনো সময় অ্যাকাউন্ট থেকে এটি বন্ধ করুন।",
    "allow": "ভয়েসের অনুমতি দিন",
    "not_now": "এখন নয়"
  },
  "ca": {
    "title": "Parla amb els teus taf",
    "body": "Quan parles amb un taf, el que sent el teu micròfon, des que toques fins que t'atures, va a través del relé de tafs cloud a Microsoft Azure a la Unió Europea. Allà el servei de veu de Microsoft i un model de veu d'OpenAI que gestiona Microsoft ho entenen i et llegeixen en veu alta les respostes del teu taf i els seus resultats acabats, de manera que també hi van, amb els codis i les claus amagats i, al cotxe, sense imports. Es poden captar altres veus a prop teu. Microsoft no en fa servir res per entrenar models, no ho comparteix amb OpenAI i no ho guarda, excepte que, si els seus controls automàtics marquen alguna cosa com a possible ús indegut, pot guardar aquesta part perquè la revisin persones a Europa. tafs no guarda cap enregistrament: al xat només hi queden, com a text, el que envies al taf i la seva resposta. Quan un taf pot enviar un correu electrònic pel seu compte, primer te'l llegeix en veu alta amb qualsevol adreça que hi aparegui, i l'envia si hi estàs d'acord. La veu no pot aprovar, rebutjar ni pagar. Desactiva-la quan vulguis a Compte.",
    "allow": "Permet la veu",
    "not_now": "Ara no"
  },
  "cs": {
    "title": "Mluvte se svými tafy",
    "body": "Když mluvíte s tafem, to, co slyší váš mikrofon od vašeho klepnutí, dokud nepřestanete, jde přes přenosový server tafs cloud do Microsoft Azure v Evropské unii. Tam tomu rozumí řečová služba Microsoftu a řečový model OpenAI provozovaný společností Microsoft a nahlas vám přečtou odpovědi vašeho tafa a jeho hotové výsledky, takže tam jdou i ty, se skrytými kódy a klíči a v autě bez částek. Mikrofon může zachytit i další hlasy ve vaší blízkosti. Microsoft nic z toho nepoužívá k trénování modelů, nesdílí to s OpenAI a neuchovává to, s výjimkou toho, že pokud jeho automatické kontroly něco označí jako možné zneužití, může si tu část ponechat, aby ji posoudili lidé v Evropě. tafs neuchovává žádný záznam: v chatu zůstane jen to, co tafovi pošlete, a jeho odpověď, jako text. Když taf smí poslat e-mail sám, nejdřív vám ho přečte i s každou adresou, která je v něm vidět, a pošle ho, pokud souhlasíte. Hlasem nelze schvalovat, odmítat ani platit. Kdykoli ho vypněte v části Účet.",
    "allow": "Povolit hlas",
    "not_now": "Teď ne"
  },
  "de": {
    "title": "Sprich mit deinen tafs",
    "body": "Wenn du mit einem taf sprichst, geht, was dein Mikrofon hört, von deinem Tippen bis du aufhörst, über das Relay von tafs cloud an Microsoft Azure in der Europäischen Union. Dort verstehen es der Sprachdienst von Microsoft und ein Sprachmodell von OpenAI, das Microsoft betreibt, und sprechen die Antworten deines tafs und seine fertigen Ergebnisse vor. Deshalb gehen auch diese dorthin, mit verborgenen Codes und Schlüsseln und im Auto ohne Beträge. Das Mikrofon kann auch andere Stimmen in deiner Nähe erfassen. Microsoft nutzt nichts davon, um Modelle zu trainieren, teilt es nicht mit OpenAI und speichert es nicht. Nur wenn seine automatischen Prüfungen etwas als möglichen Missbrauch markieren, kann es diesen Teil aufbewahren, damit Menschen in Europa ihn prüfen. tafs speichert keine Aufnahme: Nur was du an den taf sendest und seine Antwort bleiben im Chat, als Text. Wenn ein taf eine E-Mail selbst senden darf, liest er sie dir zuerst mit jeder Adresse vor, die darin steht, und sendet sie, wenn du zustimmst. Die Stimme kann nicht freigeben, ablehnen oder bezahlen. Du kannst sie jederzeit unter Konto ausschalten.",
    "allow": "Stimme erlauben",
    "not_now": "Nicht jetzt"
  },
  "el": {
    "title": "Μίλα στα tafs σου",
    "body": "Όταν μιλάς σε ένα taf, ό,τι ακούει το μικρόφωνό σου, από το άγγιγμά σου μέχρι να σταματήσεις, πηγαίνει μέσω του αναμεταδότη του tafs cloud στο Microsoft Azure στην Ευρωπαϊκή Ένωση. Εκεί η υπηρεσία ομιλίας της Microsoft και ένα μοντέλο ομιλίας της OpenAI που λειτουργεί η Microsoft το καταλαβαίνουν και σου διαβάζουν δυνατά τις απαντήσεις του taf σου και τα ολοκληρωμένα αποτελέσματά του, οπότε πηγαίνουν κι αυτά εκεί, με τους κωδικούς και τα κλειδιά κρυμμένα και, στο αυτοκίνητο, χωρίς ποσά. Το μικρόφωνο μπορεί να πιάσει και άλλες φωνές κοντά σου. Η Microsoft δεν χρησιμοποιεί τίποτα από αυτά για να εκπαιδεύσει μοντέλα, δεν τα μοιράζεται με την OpenAI και δεν τα κρατά, εκτός αν οι αυτόματοι έλεγχοί της επισημάνουν κάτι ως πιθανή κατάχρηση: τότε μπορεί να κρατήσει εκείνο το μέρος για να το εξετάσουν άνθρωποι στην Ευρώπη. Το tafs δεν κρατά καμία ηχογράφηση: στη συνομιλία μένουν μόνο όσα στέλνεις στο taf και η απάντησή του, ως κείμενο. Όταν ένα taf μπορεί να στείλει ένα email μόνο του, πρώτα σου το διαβάζει μαζί με κάθε διεύθυνση που φαίνεται σε αυτό και το στέλνει αν συμφωνείς. Η φωνή δεν μπορεί να εγκρίνει, να απορρίψει ή να πληρώσει. Απενεργοποίησέ τη όποτε θέλεις στον Λογαριασμό.",
    "allow": "Να επιτρέπεται η φωνή",
    "not_now": "Όχι τώρα"
  },
  "en": {
    "title": "Talk to your tafs",
    "body": "When you talk to a taf, what your microphone hears, from your tap until you stop, goes through tafs cloud's relay to Microsoft Azure in the European Union. There Microsoft's speech service and an OpenAI speech model run by Microsoft understand it and speak back your taf's answers and its finished results, so those go there too, with codes and keys hidden, and in the car without amounts. Other voices near you can be picked up. Microsoft doesn't use any of it to train models or share it with OpenAI, and doesn't keep it, except that if its automatic checks flag something as possible misuse, it may keep that part for people in Europe to review. tafs keeps no recording: only what you send to the taf and its answer stay in the chat, as text. When a taf may send a mail on its own, it first reads it back to you with any address it shows, and sends it if you agree. The voice can't approve, refuse or pay. Turn it off any time in Account.",
    "allow": "Allow voice",
    "not_now": "Not now"
  },
  "es": {
    "title": "Habla con tus tafs",
    "body": "Cuando hablas con un taf, lo que oye tu micrófono, desde que tocas hasta que paras, va a través del relé de tafs cloud a Microsoft Azure en la Unión Europea. Allí el servicio de voz de Microsoft y un modelo de voz de OpenAI que gestiona Microsoft lo entienden y te leen en voz alta las respuestas de tu taf y sus resultados terminados, así que también van allí, con los códigos y las claves ocultos y, en el coche, sin importes. Pueden captarse otras voces cerca de ti. Microsoft no usa nada de ello para entrenar modelos, no lo comparte con OpenAI y no lo guarda, salvo que, si sus controles automáticos marcan algo como posible uso indebido, puede guardar esa parte para que la revisen personas en Europa. tafs no guarda ninguna grabación: solo lo que envías al taf y su respuesta quedan en el chat, como texto. Cuando un taf puede enviar un correo por su cuenta, primero te lo lee en voz alta con cualquier dirección que aparezca en él y lo envía si estás de acuerdo. La voz no puede aprobar, rechazar ni pagar. Desactívala cuando quieras en Cuenta.",
    "allow": "Permitir voz",
    "not_now": "Ahora no"
  },
  "et": {
    "title": "Räägi oma tafidega",
    "body": "Kui räägid tafiga, läheb see, mida su mikrofon kuuleb, sinu puudutusest kuni lõpetamiseni, tafs cloudi releeserveri kaudu Microsoft Azure'i Euroopa Liidus. Seal saavad sellest aru Microsofti kõneteenus ja OpenAI kõnemudel, mida haldab Microsoft, ning loevad sulle ette su tafi vastused ja valmis tulemused, nii et ka need lähevad sinna, koodid ja võtmed peidetud ning autos ilma summadeta. Mikrofon võib püüda ka teisi hääli sinu lähedal. Microsoft ei kasuta sellest midagi mudelite treenimiseks, ei jaga seda OpenAI-ga ega hoia seda alles, välja arvatud juhul, kui tema automaatsed kontrollid märgivad midagi võimalikuks väärkasutuseks: siis võib ta selle osa alles hoida, et inimesed Euroopas selle üle vaataksid. tafs ei hoia ühtegi salvestist: vestlusesse jääb tekstina ainult see, mille tafile saadad, ja tema vastus. Kui taf tohib e-kirja ise saata, loeb ta selle sulle enne koos iga selles näha oleva aadressiga ette ja saadab selle, kui oled nõus. Hääl ei saa kinnitada, keelduda ega maksta. Lülita see igal ajal välja jaotises Konto.",
    "allow": "Luba hääl",
    "not_now": "Mitte praegu"
  },
  "fr": {
    "title": "Parlez à vos tafs",
    "body": "Quand vous parlez à un taf, ce que votre micro entend, de votre appui jusqu'à ce que vous arrêtiez, part, via le relais de tafs cloud, vers Microsoft Azure dans l'Union européenne. Là, le service vocal de Microsoft et un modèle vocal d'OpenAI exploité par Microsoft le comprennent et lisent à voix haute les réponses de votre taf et ses résultats terminés : ceux-ci y vont donc aussi, avec les codes et les clés masqués, et en voiture sans les montants. D'autres voix autour de vous peuvent être captées. Microsoft n'en utilise rien pour entraîner des modèles, ne le partage pas avec OpenAI et ne le conserve pas, sauf si ses contrôles automatiques signalent quelque chose comme un abus possible : il peut alors garder cette partie pour que des personnes en Europe l'examinent. tafs ne garde aucun enregistrement : seuls ce que vous envoyez au taf et sa réponse restent dans la discussion, en texte. Quand un taf peut envoyer un e-mail de lui-même, il vous le relit d'abord avec toute adresse qui y figure, et l'envoie si vous êtes d'accord. La voix ne peut ni approuver, ni refuser, ni payer. Désactivez-la à tout moment dans Compte.",
    "allow": "Autoriser la voix",
    "not_now": "Pas maintenant"
  },
  "he": {
    "title": "לדבר עם ה-tafs שלך",
    "body": "כשמדברים עם taf, מה שהמיקרופון שומע, מרגע ההקשה ועד שמפסיקים, נשלח דרך הממסר של tafs cloud אל Microsoft Azure באיחוד האירופי. שם שירות הדיבור של Microsoft ומודל דיבור של OpenAI שמופעל על ידי Microsoft מבינים אותו ומקריאים בקול את התשובות של ה-taf ואת התוצאות המוגמרות שלו, ולכן גם הן נשלחות לשם, עם קודים ומפתחות מוסתרים, וברכב בלי סכומים. ייתכן שייקלטו גם קולות אחרים בסביבה. Microsoft לא משתמשת בשום דבר מזה כדי לאמן מודלים, לא משתפת אותו עם OpenAI ולא שומרת אותו, מלבד מקרה שבו הבדיקות האוטומטיות שלה מסמנות משהו כשימוש לרעה אפשרי: אז היא עשויה לשמור את החלק הזה כדי שאנשים באירופה יבדקו אותו. tafs לא שומרת שום הקלטה: בצ'אט נשארים רק מה ששולחים ל-taf והתשובה שלו, כטקסט. כש-taf רשאי לשלוח הודעת דוא״ל בעצמו, הוא קודם מקריא אותה יחד עם כל כתובת שמופיעה בה, ושולח אותה אם מסכימים. הקול לא יכול לאשר, לדחות או לשלם. אפשר לכבות אותו בכל עת בחשבון.",
    "allow": "לאפשר קול",
    "not_now": "לא עכשיו"
  },
  "hi": {
    "title": "अपने tafs से बात करें",
    "body": "जब आप किसी taf से बात करते हैं, तो आपके टैप करने से लेकर रुकने तक आपका माइक्रोफ़ोन जो सुनता है, वह tafs cloud के रिले के ज़रिए यूरोपीय संघ में Microsoft Azure को जाता है। वहाँ Microsoft की स्पीच सेवा और Microsoft द्वारा चलाया जाने वाला OpenAI का एक स्पीच मॉडल उसे समझते हैं और आपके taf के जवाब और उसके तैयार नतीजे बोलकर सुनाते हैं, इसलिए वे भी वहाँ जाते हैं, कोड और कुंजियाँ छिपाकर, और कार में बिना रकम के। माइक्रोफ़ोन आपके पास की दूसरी आवाज़ें भी पकड़ सकता है। Microsoft इनमें से किसी का भी इस्तेमाल मॉडल को प्रशिक्षित करने में नहीं करता, इसे OpenAI के साथ साझा नहीं करता और इसे नहीं रखता; बस अगर उसकी स्वचालित जाँच किसी चीज़ को संभावित दुरुपयोग के रूप में चिह्नित करती है, तो वह उस हिस्से को यूरोप में लोगों की समीक्षा के लिए रख सकता है। tafs कोई रिकॉर्डिंग नहीं रखता: चैट में सिर्फ़ वही रहता है जो आप taf को भेजते हैं और उसका जवाब, टेक्स्ट के रूप में। जब कोई taf खुद से ईमेल भेज सकता है, तो वह पहले उसे उसमें दिखने वाले हर पते के साथ आपको पढ़कर सुनाता है, और आप सहमत हों तो उसे भेजता है। आवाज़ से न मंज़ूरी दी जा सकती है, न इनकार किया जा सकता है, न भुगतान। इसे कभी भी खाता में जाकर बंद करें।",
    "allow": "आवाज़ की अनुमति दें",
    "not_now": "अभी नहीं"
  },
  "hr": {
    "title": "Razgovarajte sa svojim tafovima",
    "body": "Kad razgovarate s tafom, ono što čuje vaš mikrofon, od vašeg dodira dok ne prestanete, odlazi preko releja tafs clouda u Microsoft Azure u Europskoj uniji. Ondje to razumiju Microsoftova govorna usluga i govorni model OpenAI-ja kojim upravlja Microsoft te vam naglas čitaju odgovore vašeg tafa i njegove gotove rezultate, pa i oni odlaze ondje, sa skrivenim kodovima i ključevima, a u automobilu bez iznosa. Mikrofon može uhvatiti i druge glasove u vašoj blizini. Microsoft ništa od toga ne koristi za treniranje modela, ne dijeli to s OpenAI-jem i to ne čuva, osim ako njegove automatske provjere nešto označe kao moguću zlouporabu: tada taj dio može zadržati kako bi ga pregledali ljudi u Europi. tafs ne čuva nikakvu snimku: u razgovoru kao tekst ostaje samo ono što pošaljete tafu i njegov odgovor. Kada taf smije sam poslati e-poruku, najprije vam je pročita zajedno sa svakom adresom koja se u njoj vidi i pošalje je ako se slažete. Glasom se ne može odobriti, odbiti ni platiti. Isključite ga bilo kada u odjeljku Račun.",
    "allow": "Dopusti glas",
    "not_now": "Ne sada"
  },
  "hu": {
    "title": "Beszélj a tafjaiddal",
    "body": "Amikor egy taffal beszélsz, amit a mikrofonod hall a koppintásodtól addig, amíg abba nem hagyod, a tafs cloud továbbító szerverén át a Microsoft Azure-hoz kerül az Európai Unióban. Ott a Microsoft beszédszolgáltatása és a Microsoft által üzemeltetett OpenAI-beszédmodell megérti, és felolvassa a tafod válaszait és kész eredményeit, így azok is oda kerülnek, elrejtett kódokkal és kulcsokkal, autóban pedig összegek nélkül. A mikrofon a közeledben lévő más hangokat is befoghatja. A Microsoft semmit sem használ fel ebből modellek tanítására, nem osztja meg az OpenAI-jal, és nem őrzi meg, kivéve, ha az automatikus ellenőrzései valamit lehetséges visszaélésként jelölnek meg: ekkor azt a részt megőrizheti, hogy európai emberek átnézzék. A tafs nem őriz meg felvételt: a csevegésben csak az marad meg szövegként, amit a tafnak küldesz, és a válasza. Ha egy taf maga küldhet el egy e-mailt, előbb felolvassa neked a benne látható címekkel együtt, és elküldi, ha beleegyezel. A hanggal nem lehet jóváhagyni, elutasítani vagy fizetni. Bármikor kikapcsolhatod a Fiók menüben.",
    "allow": "Hang engedélyezése",
    "not_now": "Most nem"
  },
  "hy": {
    "title": "Խոսեք ձեր taf-երի հետ",
    "body": "Երբ խոսում եք taf-ի հետ, այն, ինչ լսում է ձեր խոսափողը՝ ձեր հպումից մինչև կանգ առնելը, tafs cloud-ի ռելեի միջոցով ուղարկվում է Microsoft Azure Եվրոպական միությունում։ Այնտեղ Microsoft-ի խոսքի ծառայությունը և Microsoft-ի կողմից գործարկվող OpenAI-ի խոսքի մոդելը հասկանում են այն և բարձրաձայն կարդում ձեր taf-ի պատասխաններն ու պատրաստ արդյունքները, ուստի դրանք նույնպես ուղարկվում են այնտեղ՝ թաքցված կոդերով և բանալիներով, իսկ մեքենայում՝ առանց գումարների։ Խոսափողը կարող է որսալ նաև ձեր մոտ գտնվող այլ ձայներ։ Microsoft-ը դրանցից ոչինչ չի օգտագործում մոդելներ սովորեցնելու համար, չի կիսվում OpenAI-ի հետ և չի պահում, բացառությամբ այն դեպքի, երբ նրա ավտոմատ ստուգումները ինչ-որ բան նշում են որպես հնարավոր չարաշահում․ այդ դեպքում այն կարող է պահել այդ մասը, որպեսզի Եվրոպայում գտնվող մարդիկ այն վերանայեն։ tafs-ը ոչ մի ձայնագրություն չի պահում․ զրույցում որպես տեքստ մնում է միայն այն, ինչ ուղարկում եք taf-ին, և նրա պատասխանը։ Երբ taf-ին թույլատրված է ինքնուրույն էլ. նամակ ուղարկել, այն նախ բարձրաձայն կարդում է այն ձեզ համար՝ դրանում երևացող ցանկացած հասցեի հետ միասին, և ուղարկում է, եթե համաձայն եք։ Ձայնով հնարավոր չէ հաստատել, մերժել կամ վճարել։ Անջատեք այն ցանկացած պահի Հաշիվ բաժնում։",
    "allow": "Թույլատրել ձայնը",
    "not_now": "Ոչ հիմա"
  },
  "id": {
    "title": "Bicara dengan tafs Anda",
    "body": "Saat Anda berbicara dengan taf, apa yang didengar mikrofon Anda, sejak Anda mengetuk sampai Anda berhenti, dikirim melalui relai tafs cloud ke Microsoft Azure di Uni Eropa. Di sana layanan ucapan Microsoft dan model suara OpenAI yang dijalankan Microsoft memahaminya dan membacakan jawaban taf Anda serta hasil akhirnya, jadi semua itu juga dikirim ke sana, dengan kode dan kunci disembunyikan, dan di mobil tanpa jumlah uang. Suara orang lain di dekat Anda bisa ikut tertangkap. Microsoft tidak memakai semua itu untuk melatih model, tidak membagikannya kepada OpenAI, dan tidak menyimpannya, kecuali bahwa jika pemeriksaan otomatisnya menandai sesuatu sebagai kemungkinan penyalahgunaan, Microsoft dapat menyimpan bagian itu untuk ditinjau oleh orang di Eropa. tafs tidak menyimpan rekaman apa pun: yang tetap ada di chat hanyalah apa yang Anda kirim ke taf dan jawabannya, sebagai teks. Jika taf boleh mengirim email sendiri, taf terlebih dulu membacakannya kepada Anda beserta setiap alamat yang tertera di dalamnya, lalu mengirimnya jika Anda setuju. Suara tidak bisa menyetujui, menolak, atau membayar. Matikan kapan saja di Akun.",
    "allow": "Izinkan suara",
    "not_now": "Jangan sekarang"
  },
  "it": {
    "title": "Parla con i tuoi tafs",
    "body": "Quando parli con un taf, ciò che sente il tuo microfono, dal tuo tocco finché non ti fermi, va tramite il relay di tafs cloud a Microsoft Azure nell'Unione europea. Lì il servizio vocale di Microsoft e un modello vocale di OpenAI gestito da Microsoft lo comprendono e ti leggono ad alta voce le risposte del tuo taf e i suoi risultati completati, quindi anche questi vanno lì, con codici e chiavi nascosti e, in auto, senza importi. Possono essere captate altre voci vicino a te. Microsoft non ne usa nulla per addestrare modelli, non lo condivide con OpenAI e non lo conserva, salvo che, se i suoi controlli automatici segnalano qualcosa come possibile abuso, può conservare quella parte perché la esaminino persone in Europa. tafs non conserva alcuna registrazione: solo ciò che invii al taf e la sua risposta restano nella chat, come testo. Quando un taf può inviare un'email da solo, prima te la rilegge con ogni indirizzo che vi compare e la invia se sei d'accordo. La voce non può approvare, rifiutare né pagare. Disattivala quando vuoi in Account.",
    "allow": "Consenti la voce",
    "not_now": "Non ora"
  },
  "ja": {
    "title": "tafsと話す",
    "body": "tafに話しかけると、タップしてから話し終えるまでにマイクが拾った音声は、tafs cloudの中継サーバーを経由して、欧州連合（EU）のMicrosoft Azureに送られます。そこでMicrosoftの音声サービスと、Microsoftが運用するOpenAIの音声モデルが内容を理解し、tafの回答と完了した結果を読み上げます。そのため、それらもそこに送られます。コードやキーは伏せられ、車内では金額は含まれません。周りの人の声が拾われることもあります。Microsoftはこれらをモデルのトレーニングに使わず、OpenAIと共有せず、保存もしません。ただし、自動チェックで不正利用の可能性があると判定された部分は、ヨーロッパの担当者が確認するために保存されることがあります。tafsは録音を保存しません。チャットに残るのは、tafに送った内容とその回答のテキストだけです。tafが自分でメールを送れる場合は、まずメールに表示されている宛先があればそれも含めて読み上げ、あなたが同意すれば送信します。音声では承認、拒否、支払いはできません。音声はいつでも［アカウント］でオフにできます。",
    "allow": "音声を許可",
    "not_now": "今はしない"
  },
  "ka": {
    "title": "ესაუბრეთ თქვენს taf-ებს",
    "body": "როცა taf-ს ესაუბრებით, ის, რასაც თქვენი მიკროფონი ისმენს თქვენი შეხებიდან შეჩერებამდე, tafs cloud-ის რელეს გავლით იგზავნება Microsoft Azure-ში ევროკავშირში. იქ Microsoft-ის მეტყველების სერვისი და Microsoft-ის მიერ მართული OpenAI-ის მეტყველების მოდელი მას იგებენ და ხმამაღლა გიკითხავენ თქვენი taf-ის პასუხებს და მის დასრულებულ შედეგებს, ამიტომ ესენიც იქ იგზავნება, დამალული კოდებითა და გასაღებებით, მანქანაში კი თანხების გარეშე. მიკროფონმა შეიძლება თქვენს ახლოს მყოფი სხვა ხმებიც დაიჭიროს. Microsoft არაფერს იყენებს ამათგან მოდელების გასაწვრთნელად, არ უზიარებს OpenAI-ს და არ ინახავს, გარდა იმ შემთხვევისა, როცა მისი ავტომატური შემოწმებები რამეს შესაძლო ბოროტად გამოყენებად მონიშნავს: მაშინ მას შეუძლია ეს ნაწილი შეინახოს, რომ ევროპაში მყოფმა ადამიანებმა გადახედონ. tafs არცერთ ჩანაწერს არ ინახავს: ჩატში ტექსტად რჩება მხოლოდ ის, რასაც taf-ს უგზავნით, და მისი პასუხი. როცა taf-ს შეუძლია ელფოსტა თავად გაგზავნოს, ის ჯერ წერილში ნაჩვენებ ყველა მისამართთან ერთად წაგიკითხავთ წერილს და გააგზავნის, თუ დაეთანხმებით. ხმით ვერ დაამტკიცებთ, ვერ უარყოფთ და ვერ გადაიხდით. გამორთეთ ნებისმიერ დროს ანგარიშში.",
    "allow": "ხმის დაშვება",
    "not_now": "ახლა არა"
  },
  "km": {
    "title": "និយាយជាមួយ taf របស់អ្នក",
    "body": "នៅពេលអ្នកនិយាយជាមួយ taf អ្វីដែលមីក្រូហ្វូនរបស់អ្នកឮ ចាប់ពីពេលអ្នកចុច រហូតដល់អ្នកឈប់ ត្រូវបានផ្ញើតាមរយៈម៉ាស៊ីនបញ្ជូនបន្តរបស់ tafs cloud ទៅ Microsoft Azure នៅសហភាពអឺរ៉ុប។ នៅទីនោះ សេវាសំឡេងរបស់ Microsoft និងម៉ូដែលសំឡេងរបស់ OpenAI ដែល Microsoft ដំណើរការ យល់ពីវា ហើយអានចម្លើយរបស់ taf អ្នក និងលទ្ធផលដែលបានបញ្ចប់របស់វាឱ្យអ្នកស្តាប់ ដូច្នេះវាទាំងនោះក៏ត្រូវបានផ្ញើទៅទីនោះដែរ ដោយលាក់លេខកូដ និងសោ ហើយនៅក្នុងឡាន គ្មានចំនួនទឹកប្រាក់ទេ។ មីក្រូហ្វូនអាចចាប់យកសំឡេងផ្សេងទៀតនៅជិតអ្នកផងដែរ។ Microsoft មិនប្រើអ្វីទាំងនេះដើម្បីបង្ហាត់ម៉ូដែល មិនចែករំលែកជាមួយ OpenAI ហើយមិនរក្សាទុកទេ លើកលែងតែ ប្រសិនបើការត្រួតពិនិត្យស្វ័យប្រវត្តិរបស់វាសម្គាល់អ្វីមួយថាអាចជាការប្រើប្រាស់ខុស វាអាចរក្សាផ្នែកនោះទុក ដើម្បីឱ្យមនុស្សនៅអឺរ៉ុបពិនិត្យ។ tafs មិនរក្សាទុកការថតសំឡេងណាមួយទេ៖ មានតែអ្វីដែលអ្នកផ្ញើទៅ taf និងចម្លើយរបស់វាប៉ុណ្ណោះ ដែលនៅក្នុងការជជែក ជាអត្ថបទ។ នៅពេល taf អាចផ្ញើអ៊ីមែលដោយខ្លួនឯងបាន វាអានអ៊ីមែលនោះឱ្យអ្នកស្តាប់ជាមុនសិន ជាមួយអាសយដ្ឋានណាមួយដែលបង្ហាញក្នុងនោះ ហើយផ្ញើវា ប្រសិនបើអ្នកយល់ព្រម។ សំឡេងមិនអាចអនុម័ត បដិសេធ ឬបង់ប្រាក់បានទេ។ បិទវាបានគ្រប់ពេលនៅក្នុងគណនី។",
    "allow": "អនុញ្ញាតសំឡេង",
    "not_now": "មិនមែនឥឡូវ"
  },
  "ko": {
    "title": "tafs와 대화하기",
    "body": "taf와 대화하면, 탭한 순간부터 멈출 때까지 마이크에 들리는 소리가 tafs cloud의 중계 서버를 거쳐 유럽연합(EU)에 있는 Microsoft Azure로 전송됩니다. 그곳에서 Microsoft의 음성 서비스와 Microsoft가 운영하는 OpenAI 음성 모델이 이를 이해하고 taf의 답변과 완료된 결과를 소리 내어 읽어 줍니다. 따라서 이것들도 그곳으로 전송되며, 코드와 키는 가려지고 차 안에서는 금액이 빠집니다. 마이크에 주변 사람의 목소리도 함께 잡힐 수 있습니다. Microsoft는 이 중 어떤 것도 모델 학습에 사용하지 않고, OpenAI와 공유하지 않으며, 보관하지도 않습니다. 단, 자동 점검에서 오용 가능성이 있다고 표시된 부분은 유럽에 있는 사람이 검토할 수 있도록 보관할 수 있습니다. tafs는 녹음을 남기지 않습니다. 채팅에는 taf에게 보낸 내용과 그 답변만 텍스트로 남습니다. taf가 이메일을 스스로 보낼 수 있는 경우, 먼저 이메일에 보이는 주소가 있으면 그 주소와 함께 읽어 드리고, 동의하시면 보냅니다. 음성으로는 승인, 거절, 결제를 할 수 없습니다. 언제든지 계정에서 끌 수 있습니다.",
    "allow": "음성 허용",
    "not_now": "나중에"
  },
  "lo": {
    "title": "ລົມກັບ taf ຂອງທ່ານ",
    "body": "ເມື່ອທ່ານລົມກັບ taf, ສິ່ງທີ່ໄມໂຄຣໂຟນຂອງທ່ານໄດ້ຍິນ ຕັ້ງແຕ່ທ່ານແຕະຈົນທ່ານຢຸດ ຈະຖືກສົ່ງຜ່ານເຄື່ອງສົ່ງຕໍ່ຂອງ tafs cloud ໄປ Microsoft Azure ໃນສະຫະພາບເອີຣົບ. ຢູ່ທີ່ນັ້ນ ບໍລິການສຽງເວົ້າຂອງ Microsoft ແລະ ແບບຈຳລອງສຽງເວົ້າຂອງ OpenAI ທີ່ Microsoft ດຳເນີນການຈະເຂົ້າໃຈມັນ ແລະ ອ່ານຄຳຕອບຂອງ taf ແລະ ຜົນລັບທີ່ສຳເລັດແລ້ວຂອງມັນໃຫ້ທ່ານຟັງ, ສະນັ້ນສິ່ງເຫຼົ່ານັ້ນກໍຖືກສົ່ງໄປທີ່ນັ້ນເຊັ່ນກັນ ໂດຍເຊື່ອງລະຫັດ ແລະ ກະແຈໄວ້, ແລະ ໃນລົດຈະບໍ່ມີຈຳນວນເງິນ. ໄມໂຄຣໂຟນອາດຮັບສຽງຂອງຄົນອື່ນທີ່ຢູ່ໃກ້ທ່ານນຳ. Microsoft ບໍ່ໃຊ້ສິ່ງໃດໃນນີ້ເພື່ອຝຶກແບບຈຳລອງ, ບໍ່ແບ່ງປັນກັບ OpenAI ແລະ ບໍ່ເກັບໄວ້, ຍົກເວັ້ນວ່າ ຖ້າການກວດສອບອັດຕະໂນມັດຂອງມັນໝາຍສິ່ງໃດວ່າອາດເປັນການໃຊ້ໃນທາງທີ່ຜິດ, ມັນອາດເກັບສ່ວນນັ້ນໄວ້ໃຫ້ຄົນໃນເອີຣົບກວດເບິ່ງ. tafs ບໍ່ເກັບການບັນທຶກສຽງໃດໆ: ໃນການສົນທະນາ ມີພຽງສິ່ງທີ່ທ່ານສົ່ງໃຫ້ taf ແລະ ຄຳຕອບຂອງມັນເທົ່ານັ້ນ ທີ່ຍັງຢູ່ ເປັນຂໍ້ຄວາມ. ເມື່ອ taf ສາມາດສົ່ງອີເມວເອງໄດ້, ມັນຈະອ່ານອີເມວນັ້ນໃຫ້ທ່ານຟັງກ່ອນ ພ້ອມກັບທີ່ຢູ່ໃດໆທີ່ປາກົດໃນນັ້ນ, ແລະ ສົ່ງເມື່ອທ່ານເຫັນດີ. ສຽງບໍ່ສາມາດອະນຸມັດ, ປະຕິເສດ ຫຼື ຈ່າຍເງິນໄດ້. ປິດໄດ້ທຸກເວລາໃນບັນຊີ.",
    "allow": "ອະນຸຍາດສຽງ",
    "not_now": "ບໍ່ແມ່ນຕອນນີ້"
  },
  "lt": {
    "title": "Kalbėkite su savo taf",
    "body": "Kai kalbate su taf, tai, ką girdi jūsų mikrofonas nuo jūsų palietimo iki tol, kol baigiate, per tafs cloud perdavimo serverį siunčiama į Microsoft Azure Europos Sąjungoje. Ten Microsoft kalbos paslauga ir Microsoft valdomas OpenAI kalbos modelis tai supranta ir garsiai perskaito jūsų taf atsakymus bei baigtus rezultatus, todėl ten keliauja ir jie: kodai ir raktai paslėpti, o automobilyje – be sumų. Mikrofonas gali pagauti ir kitų šalia esančių žmonių balsus. Microsoft nieko iš to nenaudoja modeliams mokyti, nesidalija su OpenAI ir nesaugo, išskyrus tai, kad jei jos automatiniai patikrinimai pažymi ką nors kaip galimą piktnaudžiavimą, ji gali tą dalį išsaugoti, kad ją peržiūrėtų žmonės Europoje. tafs nesaugo jokio įrašo: pokalbyje lieka tik tai, ką siunčiate taf, ir jo atsakymas, kaip tekstas. Kai taf gali pats išsiųsti el. laišką, jis pirmiausia perskaito jį jums kartu su kiekvienu jame matomu adresu ir išsiunčia, jei sutinkate. Balsu negalima patvirtinti, atmesti ar mokėti. Bet kada išjunkite jį skiltyje Paskyra.",
    "allow": "Leisti balsą",
    "not_now": "Ne dabar"
  },
  "lv": {
    "title": "Runā ar saviem taf",
    "body": "Kad tu runā ar taf, tas, ko dzird tavs mikrofons no tava pieskāriena līdz brīdim, kad beidz, caur tafs cloud retranslatoru tiek nosūtīts uz Microsoft Azure Eiropas Savienībā. Tur Microsoft runas pakalpojums un OpenAI runas modelis, ko darbina Microsoft, to saprot un nolasa tev tava taf atbildes un tā pabeigtos rezultātus, tāpēc arī tie nonāk tur, ar paslēptiem kodiem un atslēgām, bet automašīnā bez summām. Var tikt uztvertas arī citas balsis tavā tuvumā. Microsoft neko no tā neizmanto modeļu apmācībai, nedalās ar to ar OpenAI un to neglabā, izņemot gadījumu, kad tā automātiskās pārbaudes kaut ko atzīmē kā iespējamu ļaunprātīgu izmantošanu: tad tā var paturēt šo daļu, lai to pārskatītu cilvēki Eiropā. tafs neglabā nekādu ierakstu: tērzēšanā kā teksts paliek tikai tas, ko nosūti taf, un tā atbilde. Ja taf drīkst pats nosūtīt e-pastu, tas vispirms nolasa to tev priekšā kopā ar katru tajā redzamo adresi un nosūta, ja tu piekrīti. Ar balsi nevar apstiprināt, atteikt vai maksāt. Izslēdz to jebkurā laikā sadaļā Konts.",
    "allow": "Atļaut balsi",
    "not_now": "Ne tagad"
  },
  "mk": {
    "title": "Зборувај со твоите tafови",
    "body": "Кога зборуваш со taf, она што го слуша твојот микрофон, од твојот допир додека не престанеш, оди преку релејот на tafs cloud во Microsoft Azure во Европската Унија. Таму говорната услуга на Microsoft и говорен модел на OpenAI со кој управува Microsoft го разбираат и ти ги читаат на глас одговорите на твојот taf и неговите готови резултати, па и тие одат таму, со скриени кодови и клучеви, а во автомобил без износи. Може да бидат фатени и други гласови во твоја близина. Microsoft ништо од тоа не користи за тренирање модели, не го споделува со OpenAI и не го чува, освен ако неговите автоматски проверки означат нешто како можна злоупотреба: тогаш може да го задржи тој дел за да го прегледаат луѓе во Европа. tafs не чува никаква снимка: во разговорот како текст остануваат само она што му го праќаш на taf и неговиот одговор. Кога taf може сам да прати е-порака, прво ти ја чита заедно со секоја адреса што се гледа во неа и ја праќа ако се согласуваш. Гласот не може да одобри, одбие или плати. Исклучи го во секое време во Сметка.",
    "allow": "Дозволи глас",
    "not_now": "Не сега"
  },
  "mn": {
    "title": "taf-уудтайгаа ярилцах",
    "body": "Та taf-тай ярихад, таныг товшсоноос зогсох хүртэл микрофоны сонссон бүхэн tafs cloud-ын дамжуулагчаар дамжин Европын холбоон дахь Microsoft Azure руу очно. Тэнд Microsoft-ын ярианы үйлчилгээ болон Microsoft-ын ажиллуулдаг OpenAI-ийн ярианы загвар үүнийг ойлгож, таны taf-ын хариулт болон дууссан үр дүнг чангаар уншиж өгдөг тул эдгээр нь ч мөн тийш очно. Код, түлхүүрүүд нуугдсан байх ба машинд байхад дүн орохгүй. Микрофон таны ойролцоох бусад хүний дуу хоолойг ч барьж болно. Microsoft эдгээрийн алийг нь ч загвар сургахад ашигладаггүй, OpenAI-тай хуваалцдаггүй, хадгалдаггүй. Гэхдээ автомат шалгалт нь ямар нэг зүйлийг зүй бусаар ашигласан байж болзошгүй гэж тэмдэглэвэл тэр хэсгийг Европ дахь хүмүүс хянуулахаар хадгалж болно. tafs ямар ч бичлэг хадгалдаггүй: чатад зөвхөн таны taf руу илгээсэн зүйл болон түүний хариулт текст хэлбэрээр үлдэнэ. taf өөрөө имэйл илгээж болох үед эхлээд имэйлийг түүнд харагдах аливаа хаягийн хамт танд уншиж өгөөд, та зөвшөөрвөл илгээнэ. Дуу хоолойгоор зөвшөөрөх, татгалзах, төлбөр төлөх боломжгүй. Хүссэн үедээ Бүртгэл хэсгээс унтраагаарай.",
    "allow": "Дуу хоолойг зөвшөөрөх",
    "not_now": "Одоо биш"
  },
  "ne": {
    "title": "आफ्ना tafs सँग कुरा गर्नुहोस्",
    "body": "तपाईं कुनै taf सँग कुरा गर्दा, तपाईंले ट्याप गरेदेखि नरोकिउन्जेल तपाईंको माइक्रोफोनले सुनेको कुरा tafs cloud को रिले हुँदै युरोपेली संघमा रहेको Microsoft Azure मा जान्छ। त्यहाँ Microsoft को बोली सेवा र Microsoft ले चलाउने OpenAI को एउटा बोली मोडेलले त्यो बुझ्छन् र तपाईंको taf का जवाफहरू र त्यसका तयार नतिजाहरू ठूलो स्वरमा पढेर सुनाउँछन्, त्यसैले ती पनि त्यहाँ जान्छन्, कोड र कुञ्जीहरू लुकाइएका हुन्छन्, र गाडीमा रकम हुँदैन। तपाईंको नजिकका अरू आवाज पनि समातिन सक्छन्। Microsoft ले यीमध्ये केही पनि मोडेल तालिम दिन प्रयोग गर्दैन, OpenAI सँग साझा गर्दैन र राख्दैन; तर यसको स्वचालित जाँचले कुनै कुरालाई सम्भावित दुरुपयोग भनी चिन्ह लगाए, युरोपका मानिसहरूले समीक्षा गर्न त्यो भाग राख्न सक्छ। tafs ले कुनै रेकर्डिङ राख्दैन: च्याटमा तपाईंले taf लाई पठाएको कुरा र त्यसको जवाफ मात्र पाठको रूपमा रहन्छन्। जब taf ले आफैं इमेल पठाउन सक्छ, त्यसले पहिले त्यसमा देखिने जुनसुकै ठेगानासहित त्यो तपाईंलाई पढेर सुनाउँछ, र तपाईं सहमत हुनुभए पठाउँछ। आवाजले स्वीकृत गर्न, अस्वीकार गर्न वा भुक्तानी गर्न सक्दैन। जुनसुकै बेला खातामा गएर यसलाई बन्द गर्नुहोस्।",
    "allow": "आवाजलाई अनुमति दिनुहोस्",
    "not_now": "अहिले होइन"
  },
  "nl": {
    "title": "Praat met je tafs",
    "body": "Als je met een taf praat, gaat wat je microfoon hoort, vanaf je tik tot je stopt, via de relay van tafs cloud naar Microsoft Azure in de Europese Unie. Daar begrijpen de spraakdienst van Microsoft en een spraakmodel van OpenAI dat Microsoft beheert het en spreken ze de antwoorden van je taf en zijn afgeronde resultaten uit. Daarom gaan ook die daarheen, met codes en sleutels verborgen en in de auto zonder bedragen. Andere stemmen in je buurt kunnen worden opgevangen. Microsoft gebruikt er niets van om modellen te trainen, deelt het niet met OpenAI en bewaart het niet, behalve dat het, als zijn automatische controles iets als mogelijk misbruik markeren, dat deel kan bewaren zodat mensen in Europa het beoordelen. tafs bewaart geen opname: alleen wat je naar de taf stuurt en zijn antwoord blijven in de chat staan, als tekst. Als een taf zelf een e-mail mag versturen, leest hij die eerst aan je voor met elk adres dat erin staat, en verstuurt hem als je akkoord gaat. De stem kan niet goedkeuren, weigeren of betalen. Zet hem op elk moment uit in Account.",
    "allow": "Stem toestaan",
    "not_now": "Niet nu"
  },
  "pl": {
    "title": "Mów do swoich tafs",
    "body": "Gdy mówisz do tafa, to, co słyszy Twój mikrofon, od Twojego dotknięcia aż do zakończenia, trafia przez serwer pośredniczący tafs cloud do Microsoft Azure w Unii Europejskiej. Tam usługa mowy Microsoft i model mowy OpenAI obsługiwany przez Microsoft rozumieją to i czytają na głos odpowiedzi Twojego tafa oraz jego gotowe wyniki, więc one również tam trafiają, z ukrytymi kodami i kluczami, a w samochodzie bez kwot. Mikrofon może wychwycić też inne głosy w pobliżu. Microsoft nie używa niczego z tego do trenowania modeli, nie udostępnia tego OpenAI i tego nie przechowuje, z tym wyjątkiem, że jeśli jego automatyczne kontrole oznaczą coś jako możliwe nadużycie, może zachować tę część do przeglądu przez ludzi w Europie. tafs nie przechowuje żadnego nagrania: na czacie zostaje tylko to, co wysyłasz do tafa, i jego odpowiedź, jako tekst. Gdy taf może sam wysłać e-mail, najpierw odczytuje ci go razem z każdym widocznym w nim adresem i wysyła, jeśli się zgodzisz. Głos nie może zatwierdzać, odrzucać ani płacić. Wyłącz go w każdej chwili w sekcji Konto.",
    "allow": "Zezwól na głos",
    "not_now": "Nie teraz"
  },
  "pt": {
    "title": "Fale com os seus tafs",
    "body": "Quando fala com um taf, o que o seu microfone ouve, desde o seu toque até parar, vai, através do relé do tafs cloud, para a Microsoft Azure na União Europeia. Aí, o serviço de voz da Microsoft e um modelo de voz da OpenAI gerido pela Microsoft compreendem-no e leem-lhe em voz alta as respostas do seu taf e os resultados concluídos dele, por isso também vão para lá, com os códigos e as chaves ocultos e, no carro, sem montantes. Outras vozes perto de si podem ser captadas. A Microsoft não usa nada disto para treinar modelos, não o partilha com a OpenAI e não o guarda, exceto que, se as suas verificações automáticas assinalarem algo como possível utilização indevida, pode guardar essa parte para ser revista por pessoas na Europa. O tafs não guarda nenhuma gravação: só o que envia ao taf e a resposta dele ficam no chat, como texto. Quando um taf pode enviar um email por si só, primeiro lê-lho em voz alta com qualquer endereço que nele apareça e envia-o se concordar. A voz não pode aprovar, recusar nem pagar. Desative-a quando quiser em Conta.",
    "allow": "Permitir voz",
    "not_now": "Agora não"
  },
  "pt-BR": {
    "title": "Fale com seus tafs",
    "body": "Quando você fala com um taf, o que o seu microfone ouve, do seu toque até você parar, vai, pelo relay do tafs cloud, para a Microsoft Azure na União Europeia. Lá, o serviço de voz da Microsoft e um modelo de voz da OpenAI operado pela Microsoft entendem o que foi dito e leem em voz alta as respostas do seu taf e os resultados concluídos dele, então eles também vão para lá, com códigos e chaves ocultos e, no carro, sem valores. Outras vozes perto de você podem ser captadas. A Microsoft não usa nada disso para treinar modelos, não compartilha com a OpenAI e não guarda, exceto que, se as verificações automáticas dela marcarem algo como possível uso indevido, ela pode guardar essa parte para pessoas na Europa revisarem. O tafs não guarda nenhuma gravação: só o que você envia ao taf e a resposta dele ficam no chat, como texto. Quando um taf pode enviar um email sozinho, ele primeiro lê o email para você com qualquer endereço que apareça nele e envia se você concordar. A voz não pode aprovar, recusar nem pagar. Desative quando quiser em Conta.",
    "allow": "Permitir voz",
    "not_now": "Agora não"
  },
  "ro": {
    "title": "Vorbiți cu tafurile dvs.",
    "body": "Când vorbiți cu un taf, ce aude microfonul dvs., de la atingere până vă opriți, ajunge prin releul tafs cloud la Microsoft Azure în Uniunea Europeană. Acolo, serviciul vocal Microsoft și un model vocal OpenAI operat de Microsoft îl înțeleg și vă citesc cu voce tare răspunsurile tafului dvs. și rezultatele lui finalizate, deci și acestea ajung acolo, cu codurile și cheile ascunse și, în mașină, fără sume. Pot fi captate și alte voci din jurul dvs. Microsoft nu folosește nimic din toate acestea pentru a antrena modele, nu le partajează cu OpenAI și nu le păstrează, cu excepția faptului că, dacă verificările sale automate marchează ceva drept posibilă utilizare abuzivă, poate păstra acea parte pentru a fi analizată de oameni din Europa. tafs nu păstrează nicio înregistrare: în chat rămân, ca text, doar ce trimiteți tafului și răspunsul lui. Când un taf poate trimite singur un e-mail, vi-l citește mai întâi împreună cu orice adresă care apare în el și îl trimite dacă sunteți de acord. Vocea nu poate aproba, refuza sau plăti. Dezactivați-o oricând din Cont.",
    "allow": "Permiteți vocea",
    "not_now": "Nu acum"
  },
  "sk": {
    "title": "Hovorte so svojimi tafmi",
    "body": "Keď hovoríte s tafom, to, čo počuje váš mikrofón od vášho ťuknutia, kým neprestanete, ide cez prenosový server tafs cloud do Microsoft Azure v Európskej únii. Tam tomu rozumie rečová služba Microsoftu a rečový model OpenAI prevádzkovaný spoločnosťou Microsoft a nahlas vám prečítajú odpovede vášho tafa a jeho hotové výsledky, takže tam idú aj tie, so skrytými kódmi a kľúčmi a v aute bez súm. Mikrofón môže zachytiť aj ďalšie hlasy vo vašej blízkosti. Microsoft nič z toho nepoužíva na trénovanie modelov, nezdieľa to s OpenAI a neuchováva to, s výnimkou toho, že ak jeho automatické kontroly niečo označia ako možné zneužitie, môže si tú časť ponechať, aby ju posúdili ľudia v Európe. tafs neuchováva žiadny záznam: v chate zostane len to, čo tafovi pošlete, a jeho odpoveď, ako text. Keď taf smie poslať e-mail sám, najprv vám ho prečíta aj s každou adresou, ktorá je v ňom vidieť, a pošle ho, ak súhlasíte. Hlasom nemožno schvaľovať, odmietať ani platiť. Kedykoľvek ho vypnite v časti Účet.",
    "allow": "Povoliť hlas",
    "not_now": "Teraz nie"
  },
  "sl": {
    "title": "Govorite s svojimi tafi",
    "body": "Ko govorite s tafom, gre to, kar sliši vaš mikrofon od vašega dotika, dokler ne nehate, prek posredniškega strežnika tafs cloud v Microsoft Azure v Evropski uniji. Tam to razumeta Microsoftova govorna storitev in govorni model OpenAI, ki ga upravlja Microsoft, in vam na glas prebereta odgovore vašega tafa in njegove končane rezultate, zato gredo tja tudi ti, s skritimi kodami in ključi ter v avtomobilu brez zneskov. Mikrofon lahko zajame tudi druge glasove v vaši bližini. Microsoft ničesar od tega ne uporablja za učenje modelov, tega ne deli z OpenAI in tega ne hrani, razen če njegova samodejna preverjanja nekaj označijo kot morebitno zlorabo: takrat lahko ta del obdrži, da ga pregledajo ljudje v Evropi. tafs ne hrani nobenega posnetka: v klepetu ostane le to, kar pošljete tafu, in njegov odgovor, kot besedilo. Ko taf sme sam poslati e-pošto, vam jo najprej prebere skupaj z vsakim naslovom, ki je v njej viden, in jo pošlje, če se strinjate. Z glasom ni mogoče odobriti, zavrniti ali plačati. Kadar koli ga izklopite v razdelku Račun.",
    "allow": "Dovoli glas",
    "not_now": "Ne zdaj"
  },
  "sq": {
    "title": "Flisni me tafs-et tuaja",
    "body": "Kur flisni me një taf, ajo që dëgjon mikrofoni juaj, nga prekja juaj derisa të ndaloni, shkon përmes rele-së së tafs cloud te Microsoft Azure në Bashkimin Evropian. Atje shërbimi i të folurit i Microsoft dhe një model i të folurit i OpenAI, që e drejton Microsoft, e kuptojnë dhe jua lexojnë me zë përgjigjet e taf-it tuaj dhe rezultatet e tij të përfunduara, kështu që edhe ato shkojnë atje, me kodet dhe çelësat të fshehur dhe, në makinë, pa shuma. Mund të kapen edhe zëra të tjerë pranë jush. Microsoft nuk përdor asgjë prej tyre për të trajnuar modele, nuk i ndan me OpenAI dhe nuk i ruan, përveç rastit kur kontrollet e tij automatike shënojnë diçka si keqpërdorim të mundshëm: atëherë mund ta ruajë atë pjesë që ta shqyrtojnë njerëz në Evropë. tafs nuk ruan asnjë regjistrim: në bisedë mbeten si tekst vetëm ato që i dërgoni taf-it dhe përgjigjja e tij. Kur një taf mund të dërgojë vetë një email, fillimisht jua lexon me zë bashkë me çdo adresë që shfaqet në të dhe e dërgon nëse jeni dakord. Zëri nuk mund të miratojë, të refuzojë apo të paguajë. Çaktivizojeni kur të doni te Llogaria.",
    "allow": "Lejo zërin",
    "not_now": "Jo tani"
  },
  "sr-Latn": {
    "title": "Razgovarajte sa svojim tafovima",
    "body": "Kada razgovarate sa tafom, ono što čuje vaš mikrofon, od vašeg dodira dok ne prestanete, odlazi preko releja tafs clouda u Microsoft Azure u Evropskoj uniji. Tamo to razumeju Microsoftova govorna usluga i govorni model kompanije OpenAI kojim upravlja Microsoft i naglas vam čitaju odgovore vašeg tafa i njegove gotove rezultate, pa i oni odlaze tamo, sa skrivenim kodovima i ključevima, a u automobilu bez iznosa. Mikrofon može da uhvati i druge glasove u vašoj blizini. Microsoft ništa od toga ne koristi za treniranje modela, ne deli to sa kompanijom OpenAI i to ne čuva, osim ako njegove automatske provere nešto označe kao moguću zloupotrebu: tada taj deo može da zadrži kako bi ga pregledali ljudi u Evropi. tafs ne čuva nikakav snimak: u ćaskanju kao tekst ostaje samo ono što pošaljete tafu i njegov odgovor. Kada taf sme sam da pošalje imejl, prvo vam ga pročita zajedno sa svakom adresom koja se u njemu vidi i pošalje ga ako se slažete. Glasom se ne može odobriti, odbiti niti platiti. Isključite ga bilo kada u odeljku Nalog.",
    "allow": "Dozvoli glas",
    "not_now": "Ne sada"
  },
  "th": {
    "title": "คุยกับ taf ของคุณ",
    "body": "เมื่อคุณคุยกับ taf สิ่งที่ไมโครโฟนของคุณได้ยิน ตั้งแต่คุณแตะจนกว่าคุณจะหยุด จะถูกส่งผ่านเซิร์ฟเวอร์ส่งต่อของ tafs cloud ไปยัง Microsoft Azure ในสหภาพยุโรป ที่นั่น บริการเสียงพูดของ Microsoft และโมเดลเสียงพูดของ OpenAI ที่ Microsoft ดำเนินการจะเข้าใจสิ่งที่พูดและอ่านคำตอบของ taf รวมถึงผลลัพธ์ที่เสร็จแล้วให้คุณฟัง สิ่งเหล่านี้จึงถูกส่งไปที่นั่นด้วย โดยซ่อนรหัสและคีย์ไว้ และเมื่ออยู่ในรถจะไม่มีจำนวนเงิน ไมโครโฟนอาจรับเสียงของคนอื่นที่อยู่ใกล้คุณไปด้วย Microsoft ไม่นำสิ่งใดในนี้ไปฝึกโมเดล ไม่แบ่งปันกับ OpenAI และไม่เก็บไว้ ยกเว้นในกรณีที่การตรวจสอบอัตโนมัติของ Microsoft ทำเครื่องหมายบางสิ่งว่าอาจเป็นการใช้งานในทางที่ผิด Microsoft อาจเก็บส่วนนั้นไว้ให้คนในยุโรปตรวจสอบ tafs ไม่เก็บการบันทึกเสียงใดๆ สิ่งที่อยู่ในแชทมีเพียงสิ่งที่คุณส่งถึง taf และคำตอบของ taf ในรูปแบบข้อความ เมื่อ taf ส่งอีเมลเองได้ taf จะอ่านอีเมลนั้นให้คุณฟังก่อนพร้อมที่อยู่ที่ปรากฏในอีเมล และจะส่งเมื่อคุณตกลง เสียงไม่สามารถอนุมัติ ปฏิเสธ หรือชำระเงินได้ ปิดได้ทุกเมื่อในบัญชี",
    "allow": "อนุญาตเสียง",
    "not_now": "ไว้ทีหลัง"
  },
  "tk": {
    "title": "Tafs-laryňyz bilen gürleşiň",
    "body": "Bir taf bilen gürleşeniňizde, basan pursadyňyzdan duruzýançaňyz mikrofonyňyzyň eşidýän zatlary tafs cloud-yň relesi arkaly Ýewropa Bileleşigindäki Microsoft Azure-a iberilýär. Ol ýerde Microsoft-yň gürleýiş hyzmaty we Microsoft-yň işledýän OpenAI gürleýiş modeli ony düşünýär we taf-yňyzyň jogaplaryny hem-de taýýar netijelerini size sesli okaýar, şonuň üçin olar hem şol ýere iberilýär, kodlar we açarlar gizlenip, awtoulagda bolsa möçberler bolmazdan. Mikrofon golaýyňyzdaky beýleki sesleri hem tutup biler. Microsoft bularyň hiç birini modelleri öwretmek üçin ulanmaýar, OpenAI bilen paýlaşmaýar we saklamaýar; diňe awtomatik barlaglary bir zady mümkin bolan hyýanatçylykly ulanyş hökmünde belläp goýsa, şol bölegi Ýewropadaky adamlaryň gözden geçirmegi üçin saklap biler. tafs hiç hili ýazgy saklamaýar: söhbetdeşlikde tekst görnüşinde diňe taf-a iberýän zatlaryňyz we onuň jogaby galýar. Taf-a email-i özbaşdak ibermäge rugsat berlende, ol ilki bilen haty onda görünýän islendik salgy bilen bilelikde size okap berýär we razy bolsaňyz iberýär. Ses bilen tassyklap, ret edip ýa-da töläp bolmaýar. Islän wagtyňyz Hasap bölüminde öçüriň.",
    "allow": "Sese rugsat ber",
    "not_now": "Häzir däl"
  },
  "tr": {
    "title": "Tafs'larınızla konuşun",
    "body": "Bir tafla konuştuğunuzda, dokunduğunuz andan durana kadar mikrofonunuzun duyduğu her şey tafs cloud'un aktarıcısı üzerinden Avrupa Birliği'ndeki Microsoft Azure'a gider. Orada Microsoft'un konuşma hizmeti ve Microsoft'un çalıştırdığı bir OpenAI konuşma modeli bunu anlar ve taf'ınızın yanıtlarını ve tamamlanan sonuçlarını size sesli okur; bu yüzden bunlar da oraya gider, kodlar ve anahtarlar gizlenmiş olarak, arabada ise tutarlar olmadan. Mikrofon yakınınızdaki başka sesleri de algılayabilir. Microsoft bunların hiçbirini model eğitmek için kullanmaz, OpenAI ile paylaşmaz ve saklamaz; yalnızca otomatik kontrolleri bir şeyi olası kötüye kullanım olarak işaretlerse, o kısmı Avrupa'daki kişilerin incelemesi için saklayabilir. tafs hiçbir kayıt tutmaz: sohbette metin olarak yalnızca taf'a gönderdikleriniz ve onun yanıtı kalır. Bir taf'ın kendi başına e-posta göndermesine izin verildiğinde, önce e-postayı içinde görünen her adresle birlikte size okur ve kabul ederseniz gönderir. Sesle onaylama, reddetme veya ödeme yapılamaz. İstediğiniz zaman Hesap bölümünden kapatın.",
    "allow": "Sese izin ver",
    "not_now": "Şimdi değil"
  },
  "ur": {
    "title": "اپنے tafs سے بات کریں",
    "body": "جب آپ کسی taf سے بات کرتے ہیں تو آپ کے ٹیپ کرنے سے لے کر رکنے تک آپ کا مائیکروفون جو سنتا ہے، وہ tafs cloud کے ریلے کے ذریعے یورپی یونین میں Microsoft Azure کو جاتا ہے۔ وہاں Microsoft کی اسپیچ سروس اور Microsoft کا چلایا ہوا OpenAI کا ایک اسپیچ ماڈل اسے سمجھتے ہیں اور آپ کے taf کے جوابات اور اس کے مکمل نتائج بول کر سناتے ہیں، اس لیے وہ بھی وہاں جاتے ہیں، کوڈز اور کیز چھپا کر، اور گاڑی میں رقوم کے بغیر۔ مائیکروفون آپ کے آس پاس کی دوسری آوازیں بھی پکڑ سکتا ہے۔ Microsoft ان میں سے کچھ بھی ماڈلز کی تربیت کے لیے استعمال نہیں کرتا، اسے OpenAI کے ساتھ شیئر نہیں کرتا اور اسے نہیں رکھتا؛ البتہ اگر اس کی خودکار جانچ کسی چیز کو ممکنہ غلط استعمال کے طور پر نشان زد کرے تو وہ اس حصے کو یورپ میں لوگوں کے جائزے کے لیے رکھ سکتا ہے۔ tafs کوئی ریکارڈنگ نہیں رکھتا: چیٹ میں صرف وہی رہتا ہے جو آپ taf کو بھیجتے ہیں اور اس کا جواب، متن کی صورت میں۔ جب کوئی taf خود سے ای میل بھیج سکتا ہے، تو وہ پہلے اسے اس میں نظر آنے والے ہر پتے کے ساتھ آپ کو پڑھ کر سناتا ہے، اور آپ متفق ہوں تو اسے بھیجتا ہے۔ آواز سے نہ منظوری دی جا سکتی ہے، نہ انکار کیا جا سکتا ہے، نہ ادائیگی۔ اسے کسی بھی وقت اکاؤنٹ میں جا کر بند کریں۔",
    "allow": "آواز کی اجازت دیں",
    "not_now": "ابھی نہیں"
  },
  "vi": {
    "title": "Nói chuyện với các taf của bạn",
    "body": "Khi bạn nói chuyện với một taf, những gì micrô của bạn nghe được, từ lúc bạn chạm cho đến khi bạn dừng, sẽ được gửi qua máy chủ chuyển tiếp của tafs cloud đến Microsoft Azure ở Liên minh châu Âu. Tại đó, dịch vụ giọng nói của Microsoft và một mô hình giọng nói của OpenAI do Microsoft vận hành sẽ hiểu nội dung và đọc to câu trả lời của taf cùng các kết quả đã hoàn tất của nó cho bạn, vì vậy những nội dung đó cũng được gửi đến đó, với mã và khóa được che đi, và khi trong xe thì không có số tiền. Giọng nói của những người khác gần bạn cũng có thể bị thu vào. Microsoft không dùng bất kỳ phần nào trong đó để huấn luyện mô hình, không chia sẻ với OpenAI và không lưu giữ, ngoại trừ trường hợp các bước kiểm tra tự động của họ đánh dấu điều gì đó là có thể bị lạm dụng: khi đó họ có thể giữ lại phần đó để người ở châu Âu xem xét. tafs không lưu bản ghi âm nào: chỉ những gì bạn gửi cho taf và câu trả lời của nó còn lại trong cuộc trò chuyện, dưới dạng văn bản. Khi taf được tự gửi email, nó sẽ đọc email đó cho bạn nghe trước, kèm mọi địa chỉ hiện trong email, rồi gửi nếu bạn đồng ý. Giọng nói không thể phê duyệt, từ chối hay thanh toán. Hãy tắt bất cứ lúc nào trong Tài khoản.",
    "allow": "Cho phép giọng nói",
    "not_now": "Để sau"
  },
  "zh-Hant": {
    "title": "和您的 taf 說話",
    "body": "當您和 taf 說話時，從您點按到停止為止，麥克風聽到的內容會經由 tafs cloud 的中繼伺服器，傳送到位於歐盟的 Microsoft Azure。在那裡，Microsoft 的語音服務和由 Microsoft 營運的 OpenAI 語音模型會理解內容，並把您的 taf 的回答及其已完成的結果唸給您聽，因此這些內容也會傳送到那裡，其中的代碼和金鑰會被隱藏，在車上時不含金額。麥克風也可能收到您附近其他人的聲音。Microsoft 不會將這些內容用於訓練模型，不會與 OpenAI 分享，也不會保留；但若其自動檢查將某部分標記為可能的濫用，Microsoft 可能會保留該部分，供歐洲的人員審查。tafs 不保留任何錄音：聊天中只會以文字留下您傳送給 taf 的內容及其回答。當 taf 可以自行寄出電子郵件時，它會先把郵件唸給您聽，連同郵件中出現的任何地址，您同意後才寄出。語音無法核准、拒絕或付款。您隨時可以在「帳號」中關閉。",
    "allow": "允許語音",
    "not_now": "以後再說"
  }
};
