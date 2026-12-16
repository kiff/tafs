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
};

/** What the door says on a day past its limits, in place of recording: every limit is per calendar day. */
export const PHONE_BUSY_LINE: Readonly<Record<string, string>> = {
  es: "La línea de {business} no puede recibir más mensajes hoy. Vuelva a llamar mañana.",
  en: "{business}'s line can't take any more messages today. Please call again tomorrow.",
};

const MAX = 1000;
const OPENING = 300;
const NAME = 80;

export class GreetingError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const said = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** The whole greeting and the busy line for an opening in a language, for the business, or why they can't be set. */
export function greetingText(opening: unknown, language: unknown, business: unknown): { text: string; busy: string; language: string } {
  const lang = typeof language === "string" ? language : "";
  if (!(GREETING_LANGUAGES as readonly string[]).includes(lang)) throw new GreetingError(400, `the greeting's language is one of ${GREETING_LANGUAGES.join(", ")}`);
  const base = lang.split("-")[0]!;
  const line = PHONE_GREETING_LINE[base];
  const busyLine = PHONE_BUSY_LINE[base];
  if (!line || !busyLine) throw new GreetingError(409, "a greeting in this language isn't offered yet: the door says the line's own greeting");
  const name = said(business);
  if (!name || name.length > NAME || /[<>&{}]/.test(name)) throw new GreetingError(409, "the greeting names the business: give the account its name first, in its brand");
  const first = said(opening);
  if (!first || first.length > OPENING) throw new GreetingError(400, `the opening: 1 to ${OPENING} characters`);
  if (/[<>&{}]/.test(first)) throw new GreetingError(400, "the opening has no <, >, &, { or }");
  const fill = (s: string) => s.replaceAll("{business}", name);
  const text = `${first} ${fill(line)}`;
  if (text.length > MAX) throw new GreetingError(400, `the greeting: at most ${MAX} characters`);
  return { text, busy: fill(busyLine), language: lang };
}
