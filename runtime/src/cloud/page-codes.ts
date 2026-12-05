/**
 * One-time codes in a page Coach reads (docs/chat.md, "Coach reads the page you're on"): tafs cloud's own mask, beside the
 * Chrome extension's (`chrome/src/mask.js`, `maskCodes`) and planque's (`internal/browser/codes.go`). The extension already
 * masks them before it sends a page; this keeps the promise at the server too, whatever build sends one. The patterns are the
 * extension's, and `test/fixtures/one-time-codes.json` holds the three to the same answers and the same words.
 *
 * A code is 4 to 8 decimal digits of any script (Unicode's Nd, as `DIGIT_ZEROS` reads them), or two groups of 3 or 4 joined by
 * a space (a non-breaking or thin one too) or a dash, with no digit just before or after, and no other digit group a dash
 * joins to it (a phone number's "090-1234-5678" stays). It's masked after a phrase that names a one-time code, within 40
 * characters that hold no digit; after a bare code word joined to it by ":", "：", "=" or the language's "is", with an
 * optional "your" before the word or after it; or, in the languages that write it so, before "is your … code". A word for
 * another kind of code just before the code word (postal, promo, error…) keeps it. The digits go, the words stay.
 *
 * A label has no letter or digit just before or after it, a mark or a ZWNJ not counting. In a joined script
 * (`JOINED_LANGUAGES`) a label has no boundary. Case folds as Unicode's simple folding does; a Turkish label's i is also İ, and
 * a word in `case_sensitive` is matched as written.
 */

/** What a code's digits are replaced by, as the extension masks a secret. */
export const CODE_MASK = "[masked]";

/** Each language's words for a one-time code: the fixture's labels, less the languages whose native read is pending. */
export const CODE_LABELS: Readonly<Record<string, Readonly<Partial<Record<CodeLabelKind, readonly string[]>>>>> = Object.freeze({
  "ar": { named: ["رمز التحقق", "رمز التأكيد", "رمز الأمان", "رمز الدخول", "رمز التفعيل", "كود التفعيل", "رمز لمرة واحدة", "كلمة مرور لمرة واحدة"], your_after: ["الخاص بك"], word: ["رمز", "رمزك"], is: ["هو"] },
  "bg": { named: ["код за потвърждение", "код за проверка", "код за сигурност", "код за вход", "код за достъп", "еднократен код", "еднократна парола"], your: ["вашият", "твоят"], word: ["код"], is: ["е"], other: ["пощенски", "промоционален"] },
  "ca": { named: ["codi de verificació", "codi de seguretat", "codi de confirmació", "codi d'accés", "codi d'inici de sessió", "codi d'un sol ús", "contrasenya d'un sol ús"], your: ["el vostre", "el teu"], word: ["codi"], is: ["és"] },
  "cs": { named: ["ověřovací kód", "bezpečnostní kód", "potvrzovací kód", "přihlašovací kód", "přístupový kód", "autentizační kód", "jednorázový kód", "jednorázové heslo"], your: ["váš", "tvůj"], word: ["kód"], is: ["je", "zní"], other: ["slevový", "dárkový", "chybový", "poštovní", "sledovací", "promo"] },
  "de": { named: ["bestätigungscode", "verifizierungscode", "sicherheitscode", "anmeldecode", "einmalcode", "authentifizierungscode", "Zugangscode", "Login-Code", "Einmalpasswort", "TAN"], your: ["ihr", "dein", "Ihre", "deine"], word: ["code"], is: ["ist", "lautet"], case_sensitive: ["TAN"] },
  "el": { named: ["κωδικός επαλήθευσης", "κωδικός ασφαλείας", "κωδικός επιβεβαίωσης", "κωδικός σύνδεσης", "κωδικός μίας χρήσης", "κωδικός μιας χρήσης", "εφάπαξ κωδικός"], your_after: ["σας", "σου"], word: ["κωδικός", "κωδικό"], is: ["είναι"] },
  "en": { named: ["verification code", "security code", "confirmation code", "authentication code", "login code", "log-in code", "sign-in code", "signin code", "one-time code", "one time code", "access code", "2fa code", "mfa code", "otp code", "one-time password", "otp", "passcode"], your: ["your"], word: ["code"], is: ["is"], other: ["postal", "zip", "post", "area", "country", "promo", "discount", "coupon", "gift", "tracking", "product", "error", "status", "order", "source", "tax", "reference", "ref"] },
  "es": { named: ["código de verificación", "código de verificacion", "código de confirmación", "código de confirmacion", "código de seguridad", "código de acceso", "código de validación", "código de validacion", "código de un solo uso", "código de inicio de sesión", "contraseña de un solo uso"], your: ["tu", "su"], word: ["código", "codigo"], is: ["es"] },
  "et": { named: ["kinnituskood", "turvakood", "sisselogimiskood", "pääsukood", "autentimiskood", "ühekordne kood", "ühekordne parool"], your: ["teie", "sinu"], word: ["kood"], is: ["on"] },
  "fr": { named: ["code de vérification", "code de verification", "code de confirmation", "code de sécurité", "code de securite", "code de connexion", "code de validation", "code à usage unique", "code d'accès", "code d'authentification", "mot de passe à usage unique"], your: ["votre", "ton"], word: ["code"], is: ["est"] },
  "he": { named: ["קוד אימות", "קוד אבטחה", "קוד אישור", "קוד כניסה", "קוד גישה", "קוד חד-פעמי", "קוד חד פעמי", "סיסמה חד-פעמית"], your_after: ["שלך", "שלכם"], word: ["קוד"], is: ["הוא"] },
  "hi": { named: ["सत्यापन कोड", "सुरक्षा कोड", "पुष्टिकरण कोड", "लॉगिन कोड", "एक्सेस कोड", "वन-टाइम पासवर्ड", "एकबारगी पासवर्ड"], your: ["आपका"], word: ["कोड"] },
  "hr": { named: ["verifikacijski kod", "sigurnosni kod", "kod za potvrdu", "kod za prijavu", "pristupni kod", "jednokratni kod", "jednokratna lozinka"], your: ["vaš", "tvoj"], word: ["kod"], is: ["je", "glasi"], other: ["promotivni", "poštanski", "poklon"] },
  "hu": { named: ["ellenőrző kód", "biztonsági kód", "megerősítő kód", "bejelentkezési kód", "hozzáférési kód", "egyszer használatos kód", "egyszeri jelszó", "ellenőrző kódod", "ellenőrző kódja"], word: ["kód", "kódod", "kódja"], other: ["kedvezmény", "kupon", "ajándék", "hiba", "nyomkövetési"] },
  "id": { named: ["kode verifikasi", "kode keamanan", "kode konfirmasi", "kode masuk", "kode akses", "kode sekali pakai", "kata sandi sekali pakai"], your_after: ["Anda", "kamu"], word: ["kode"], is: ["adalah"] },
  "it": { named: ["codice di verifica", "codice di sicurezza", "codice di conferma", "codice di accesso", "codice di autenticazione", "codice monouso", "codice usa e getta", "password monouso"], your: ["il tuo", "il Suo"], word: ["codice"], is: ["è"] },
  "ja": { named: ["認証コード", "確認コード", "検証コード", "セキュリティコード", "ログインコード", "ワンタイムコード", "ワンタイムパスワード", "ワンタイムパスコード", "認証番号"], word: ["コード"], is: ["は"] },
  "ko": { named: ["인증 코드", "인증코드", "인증번호", "확인 코드", "보안 코드", "로그인 코드", "일회용 코드", "일회용 비밀번호"], your: ["회원님의", "귀하의"], word: ["코드"], is: ["는"], other: ["할인", "쿠폰", "오류"] },
  "lt": { named: ["patvirtinimo kodas", "saugos kodas", "prisijungimo kodas", "prieigos kodas", "autentifikavimo kodas", "vienkartinis kodas", "vienkartinis slaptažodis"], your: ["jūsų", "tavo"], word: ["kodas"], is: ["yra"], other: ["nuolaidos", "pašto", "klaidos", "dovanų", "sekimo", "užsakymo"] },
  "lv": { named: ["verifikācijas kods", "drošības kods", "apstiprinājuma kods", "pieteikšanās kods", "piekļuves kods", "vienreizējais kods", "vienreizējā parole"], your: ["jūsu", "tavs"], word: ["kods"], is: ["ir"], other: ["atlaides", "kļūdas", "pasta", "dāvanu", "izsekošanas"] },
  "mk": { named: ["верификациски код", "безбедносен код", "код за потврда", "код за најава", "код за пристап", "еднократен код", "еднократна лозинка"], your: ["вашиот", "твојот"], word: ["код"], is: ["е", "гласи"], other: ["поштенски", "промотивен"] },
  "nl": { named: ["verificatiecode", "beveiligingscode", "bevestigingscode", "inlogcode", "toegangscode", "authenticatiecode", "eenmalige code", "eenmalig wachtwoord"], your: ["je", "jouw", "uw"], word: ["code"], is: ["is", "luidt"] },
  "pl": { named: ["kod weryfikacyjny", "kod bezpieczeństwa", "kod potwierdzający", "kod potwierdzenia", "kod dostępu", "kod logowania", "kod uwierzytelniający", "kod jednorazowy", "hasło jednorazowe"], your: ["Twój", "twój"], word: ["kod"], is: ["to", "jest", "brzmi"], other: ["rabatowy", "promocyjny", "pocztowy"] },
  "pt": { named: ["código de verificação", "código de segurança", "código de confirmação", "código de acesso", "código de autenticação", "código de utilização única", "palavra-passe de utilização única"], your: ["o seu", "o teu"], word: ["código"], is: ["é"] },
  "pt-BR": { named: ["código de verificação", "código de segurança", "código de confirmação", "código de acesso", "código de autenticação", "código de login", "código de uso único", "senha de uso único"], your: ["seu", "o seu"], word: ["código"], is: ["é"] },
  "ro": { named: ["cod de verificare", "cod de securitate", "cod de confirmare", "cod de autentificare", "cod de acces", "cod unic", "cod de unică folosință", "parolă unică"], your_after: ["dumneavoastră", "tău"], word: ["cod", "codul"], is: ["este", "e"] },
  "sk": { named: ["overovací kód", "bezpečnostný kód", "potvrdzovací kód", "prihlasovací kód", "prístupový kód", "autentifikačný kód", "jednorazový kód", "jednorazové heslo"], your: ["váš", "tvoj"], word: ["kód"], is: ["je", "znie"], other: ["zľavový", "darčekový", "chybový", "poštový", "sledovací", "promo"] },
  "sl": { named: ["potrditvena koda", "varnostna koda", "koda za preverjanje", "koda za prijavo", "dostopna koda", "enkratna koda", "enkratno geslo"], your: ["vaša", "tvoja"], word: ["koda"], is: ["je", "se glasi"], other: ["kuponska", "promocijska", "darilna", "poštna"] },
  "sq": { named: ["kodi i verifikimit", "kodi i sigurisë", "kodi i konfirmimit", "kodi i hyrjes", "kod njëpërdorimësh", "fjalëkalim njëpërdorimësh"], your_after: ["juaj", "yt"], word: ["kodi"], is: ["është"] },
  "sr-Latn": { named: ["verifikacioni kod", "bezbednosni kod", "kod za potvrdu", "kod za prijavu", "pristupni kod", "jednokratni kod", "jednokratna lozinka"], your: ["vaš", "tvoj"], word: ["kod"], is: ["je", "glasi"], other: ["promotivni", "poštanski"] },
  "th": { named: ["รหัสยืนยัน", "รหัสความปลอดภัย", "รหัสเข้าสู่ระบบ", "รหัสใช้ครั้งเดียว", "รหัสผ่านแบบใช้ครั้งเดียว"], your_after: ["ของคุณ"], word: ["รหัส"], is: ["คือ"] },
  "tr": { named: ["doğrulama kodu", "doğrulama kodunuz", "güvenlik kodu", "güvenlik kodunuz", "onay kodu", "onay kodunuz", "giriş kodu", "giriş kodunuz", "tek kullanımlık kod", "tek kullanımlık şifre", "TEK KULLANIMLIK KOD", "TEK KULLANIMLIK ŞİFRE"], word: ["kod", "kodu", "kodunuz"], other: ["indirim", "kupon", "hata", "posta", "takip"] },
  "vi": { named: ["mã xác minh", "mã xác thực", "mã bảo mật", "mã xác nhận", "mã đăng nhập", "mã truy cập", "mã dùng một lần", "mật khẩu dùng một lần"], your_after: ["của bạn"], word: ["mã"], is: ["là"] },
  "zh-Hans": { named: ["验证码", "校验码", "安全码", "确认码", "登录码", "动态码", "一次性密码", "动态密码"], your: ["您的", "你的"], is: ["是", "为"] },
  "zh-Hant": { named: ["驗證碼", "安全碼", "確認碼", "登入碼", "動態碼", "一次性密碼", "動態密碼"], your: ["您的", "你的"], is: ["是", "為"] },
});

export type CodeLabelKind = "named" | "your" | "your_after" | "word" | "is" | "other" | "case_sensitive";

/** Languages written without spaces between words: a label there has no boundary. */
export const JOINED_LANGUAGES: readonly string[] = Object.freeze(["ar", "he", "ja", "km", "ko", "lo", "th", "ur", "zh-Hans", "zh-Hant"]);

/** Each block of Unicode 17.0.0's decimal digits by its zero, as the extension reads them (vectors/card-mask.json). */
export const DIGIT_ZEROS: readonly number[] = Object.freeze([
  0x30, 0x660, 0x6F0, 0x7C0, 0x966, 0x9E6, 0xA66, 0xAE6, 0xB66, 0xBE6, 0xC66, 0xCE6, 0xD66, 0xDE6, 0xE50, 0xED0, 0xF20,
  0x1040, 0x1090, 0x17E0, 0x1810, 0x1946, 0x19D0, 0x1A80, 0x1A90, 0x1B50, 0x1BB0, 0x1C40, 0x1C50, 0xA620, 0xA8D0,
  0xA900, 0xA9D0, 0xA9F0, 0xAA50, 0xABF0, 0xFF10, 0x104A0, 0x10D30, 0x10D40, 0x11066, 0x110F0, 0x11136, 0x111D0,
  0x112F0, 0x11450, 0x114D0, 0x11650, 0x116C0, 0x116D0, 0x116DA, 0x11730, 0x118E0, 0x11950, 0x11BF0, 0x11C50, 0x11D50,
  0x11DA0, 0x11DE0, 0x11F50, 0x16130, 0x16A60, 0x16AC0, 0x16B50, 0x16D70, 0x1CCF0, 0x1D7CE, 0x1D7D8, 0x1D7E2, 0x1D7EC,
  0x1D7F6, 0x1E140, 0x1E2F0, 0x1E4F0, 0x1E5F1, 0x1E950, 0x1FBF0,
]);

const ND = DIGIT_ZEROS.map((z) => `\\u{${z.toString(16)}}-\\u{${(z + 9).toString(16)}}`).join("");
const DIGITS = `(?<![${ND}]|[${ND}]-)([${ND}]{3,4}[ \\u00a0\\u2009\\u202f-][${ND}]{3,4}|[${ND}]{4,8})(?![${ND}]|-[${ND}])`;
const BEFORE = "(?<![\\p{L}\\p{N}][\\p{M}\\u200c]*)";
const AFTER = "(?![\\p{M}\\u200c]*[\\p{L}\\p{N}])[\\p{M}\\u200c]*";
const TURKIC = ["tr", "az"];

/** One word of a language's list as a pattern: spaces as any white space, an apostrophe either way, a Turkish i also İ. */
function word(w: string, lang: string): string {
  let p = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (TURKIC.includes(lang)) p = p.replace(/i/g, "[iİ]");
  return p.replace(/\s+/g, "\\s+").replace(/['’]/g, "['’]");
}

/** The words of one kind in every language, as one pattern, each with its boundary; null when none. */
function label(kind: CodeLabelKind, { folded = true, after = true } = {}): string | null {
  const bounded: string[] = [];
  const joined: string[] = [];
  for (const [lang, lists] of Object.entries(CODE_LABELS)) {
    const exact = lists.case_sensitive ?? [];
    for (const w of lists[kind] ?? []) {
      if (exact.includes(w) === folded) continue;
      (JOINED_LANGUAGES.includes(lang) ? joined : bounded).push(word(w, lang));
    }
  }
  const alt = (ws: string[]) => [...new Set(ws)].sort((a, b) => b.length - a.length || (a < b ? -1 : 1)).join("|");
  const parts: string[] = [];
  if (bounded.length) parts.push(`${BEFORE}(?:${alt(bounded)})${after ? AFTER : ""}`);
  if (joined.length) parts.push(`(?:${alt(joined)})`);
  return parts.length ? `(?:${parts.join("|")})` : null;
}

const OTHER = `(?<!${label("other", { after: false })}[\\p{M}\\u200c]*\\s*)`;
const EXACT = label("named", { folded: false });
const CODES = [
  // A code named for what it is, then the digits within a few words, on its line or the next: "verification code for Acme: 482913".
  new RegExp(`(${label("named")}[^${ND}]{0,40}?)${DIGITS}`, "giu"),
  // A bare code word only with "is" or ":" right after it: "your code is 4821", "code: 4821", "הקוד שלך הוא 4821".
  new RegExp(`((?:${label("your")}\\s+)?${OTHER}${label("word")}(?:\\s*${label("your_after")})?\\s*(?:${label("is")}\\s*[:：]?|[:：=])\\s*)${DIGITS}`, "giu"),
  // A name matched as written ("Ihre TAN lautet 482913", not "Tan 1234").
  ...(EXACT ? [new RegExp(`(${EXACT}[^${ND}]{0,40}?)${DIGITS}`, "gu")] : []),
];
// The digits first: "482913 is your Acme verification code", "G-482913 est votre code".
const FIRST = new RegExp(`${DIGITS}(?=\\s+(?:is|est|es|ist)\\s+(?:your|votre|ton|tu|su|ihr|dein)\\b[^\\n]{0,40}?(?:code|código|codigo|otp|passcode|password)\\b)`, "giu");

/** Text with each one-time code's digits replaced, its words kept. */
export function maskedCodes(text: string): string {
  let out = text;
  for (const re of CODES) out = out.replace(re, (_all, lead: string) => lead + CODE_MASK);
  return out.replace(FIRST, CODE_MASK);
}
