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
  es: "Un asistente de inteligencia artificial que trabaja para {business} lee los mensajes de esta línea y prepara las respuestas. Después del tono, deje un mensaje de hasta tres minutos. Amazon Web Services graba y transcribe su mensaje en Estados Unidos. La grabación se borra en menos de un día, y el texto se guarda con los mensajes de {business}. Amazon conserva la hora de la llamada y su número durante veinticuatro meses. Cómo se trata la llamada está en kiff punto dev, en la página de privacidad de tafs.",
  en: "An AI assistant working for {business} reads the messages left on this line and prepares the replies. After the tone, leave a message of up to three minutes. Amazon Web Services records and transcribes your message in the United States. The recording is deleted within a day, and the text is kept with {business}'s messages. Amazon keeps the call's time and your number for twenty-four months. How the call is handled is at kiff dot dev, on the tafs privacy page.",
  fr: "Un assistant d'intelligence artificielle qui travaille pour {business} lit les messages laissés sur cette ligne et prépare les réponses. Après le bip, laissez un message de trois minutes au plus. Amazon Web Services enregistre et transcrit votre message aux États-Unis. L'enregistrement est supprimé en moins d'un jour, et le texte est conservé avec les messages de {business}. Amazon conserve l'heure de l'appel et votre numéro pendant vingt-quatre mois. La façon dont l'appel est traité est expliquée sur kiff point dev, à la page de confidentialité de tafs.",
  pt: "Um assistente de inteligência artificial que trabalha para {business} lê as mensagens deixadas nesta linha e prepara as respostas. Depois do sinal, deixe uma mensagem de até três minutos. A Amazon Web Services grava e transcreve sua mensagem nos Estados Unidos. A gravação é apagada em menos de um dia, e o texto fica guardado com as mensagens de {business}. A Amazon guarda o horário da ligação e o seu número por vinte e quatro meses. Como a ligação é tratada está em kiff ponto dev, na página de privacidade do tafs.",
  de: "Ein KI-Assistent, der für {business} arbeitet, liest die Nachrichten auf dieser Leitung und bereitet die Antworten vor. Sprechen Sie nach dem Signalton eine Nachricht von höchstens drei Minuten. Amazon Web Services nimmt Ihre Nachricht in den Vereinigten Staaten auf und schreibt sie ab. Die Aufnahme wird innerhalb eines Tages gelöscht, und der Text wird bei den Nachrichten von {business} aufbewahrt. Amazon speichert die Uhrzeit des Anrufs und Ihre Nummer vierundzwanzig Monate lang. Wie der Anruf verarbeitet wird, steht auf kiff Punkt dev, auf der Datenschutzseite von tafs.",
  it: "Un assistente di intelligenza artificiale che lavora per {business} legge i messaggi lasciati su questa linea e prepara le risposte. Dopo il segnale acustico, lasci un messaggio di tre minuti al massimo. Amazon Web Services registra e trascrive il suo messaggio negli Stati Uniti. La registrazione viene cancellata entro un giorno, e il testo viene conservato con i messaggi di {business}. Amazon conserva l'ora della chiamata e il suo numero per ventiquattro mesi. Come viene trattata la chiamata è spiegato su kiff punto dev, nella pagina sulla privacy di tafs.",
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
 * phone's prompt when it's signed, and the button back to the line's own greeting. By the person's language; a language without them gets none, and the apps draw no
 * sheet then, never their own words; the other languages are added as they are written.
 */
export const GREETING_SHEET: Readonly<Record<string, { title: string; line: string; hint: string; on_prompt: string; clear: string }>> = {
  en: {
    title: "Greeting",
    line: "What callers hear before they leave a message. You write the opening; the line after it, saying an AI assistant reads the messages and how the call is kept, is always said.",
    hint: "You've reached Acme's orders line.",
    on_prompt: "Set what callers hear on this taf's phone number",
    clear: "Use the line's own greeting",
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
