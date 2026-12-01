import type { LibraryAnswer } from "./send.js";

/**
 * A door's library (docs/doors.md, "The door's own send"): the fixed answers `door_answer` sends, by id and language,
 * each worded and approved word for word before it's here. The taf picks an id; it never writes or edits the text, and
 * the AI line is put on top by tafs cloud, never inside an answer.
 *
 * The first set: English and French, for the permission desk's first wave and the replies every queue needs. An id
 * missing in a language is refused in that language, and the owner answers. A card question has no answer here on
 * purpose: card fill is a real path, so it always goes to the owner.
 */
export const DOOR_LIBRARY: Readonly<Record<string, Readonly<Record<string, LibraryAnswer>>>> = {
  "ack": {
    en: { subject: "Received", text: "Received, thank you. We'll answer shortly." },
    fr: { subject: "Bien reçu", text: "Bien reçu, merci. Nous vous répondons rapidement." },
  },
  "who-we-are": {
    en: { subject: "Who we are", text: "tafs is made by Kiff Agents OÜ, registry code 17372313, a company registered in Estonia. To reach a person at Kiff Agents OÜ, write to support@kiff.dev." },
    fr: { subject: "Qui nous sommes", text: "tafs est édité par Kiff Agents OÜ, numéro d'immatriculation 17372313, une société immatriculée en Estonie. Pour joindre une personne de Kiff Agents OÜ, écrivez à support@kiff.dev." },
  },
  "what-a-taf-does": {
    en: { subject: "What a taf does", text: "A taf is a business's assistant. It does routine work only within limits the business sets, such as searching for and booking travel." },
    fr: { subject: "Ce que fait un taf", text: "Un taf est l'assistant d'une entreprise. Il effectue des tâches courantes, uniquement dans les limites fixées par l'entreprise, comme rechercher et réserver un voyage." },
  },
  "pace-and-place": {
    en: { subject: "How and where it works", text: "It works at a person's pace, one page at a time, from a browser we run in the European Union (Ireland) or from the customer's own browser, and only on the customer's instruction." },
    fr: { subject: "Comment et d'où il travaille", text: "Il travaille au rythme d'une personne, une page à la fois, depuis un navigateur que nous exploitons dans l'Union européenne (Irlande) ou depuis le propre navigateur du client, et uniquement sur instruction du client." },
  },
  "purchases-approved": {
    en: { subject: "Purchases", text: "A purchase is made only within limits the customer has set, and the customer can require approving each one." },
    fr: { subject: "Les achats", text: "Un achat n'est effectué que dans les limites fixées par le client, qui peut exiger d'approuver chacun." },
  },
  "no-password": {
    en: { subject: "Passwords", text: "A taf never sees a password field's value and never types a password: the customer signs in, or approves on their phone a sign-in saved in their own browser." },
    fr: { subject: "Mots de passe", text: "Un taf ne voit jamais la valeur d'un champ de mot de passe et ne saisit jamais de mot de passe : le client se connecte lui-même, ou approuve sur son téléphone une connexion enregistrée dans son propre navigateur." },
  },
  "what-we-keep": {
    en: { subject: "What we keep", text: "What a task reads on your pages is kept only in that customer's own account, with card, password and code fields removed first. The customer's sign-in cookies are kept encrypted for that customer only, and deleted when they disconnect." },
    fr: { subject: "Ce que nous conservons", text: "Ce qu'une tâche lit sur vos pages n'est conservé que dans le compte de ce client, après suppression des champs de carte, de mot de passe et de code. Les cookies de connexion du client sont conservés chiffrés pour ce seul client, et supprimés quand il se déconnecte." },
  },
  "contact": {
    en: { subject: "How to reach us", text: "Please reply to this address. To reach a person at Kiff Agents OÜ, write to support@kiff.dev." },
    fr: { subject: "Nous joindre", text: "Merci de répondre à cette adresse. Pour joindre une personne de Kiff Agents OÜ, écrivez à support@kiff.dev." },
  },
  "follow-up-1": {
    en: { subject: "Following up: permission for tafs", text: "We're following up on our earlier request for permission for tafs to work on your site. Could you tell us whether you grant it, and on what terms? If the answer is no, a short reply is enough, and tafs will stay off your site." },
    fr: { subject: "Relance : autorisation pour tafs", text: "Nous revenons vers vous au sujet de notre demande d'autorisation pour que tafs intervienne sur votre site. Pouvez-vous nous dire si vous l'accordez, et à quelles conditions ? Si la réponse est non, une courte réponse suffit, et tafs restera à l'écart de votre site." },
  },
  "follow-up-2": {
    en: { subject: "Last follow-up: permission for tafs", text: "This is our last follow-up on our request for permission for tafs to work on your site. Without an answer, tafs stays off your site, and we won't write to you about it again." },
    fr: { subject: "Dernière relance : autorisation pour tafs", text: "Ceci est notre dernière relance au sujet de notre demande d'autorisation pour que tafs intervienne sur votre site. Sans réponse de votre part, tafs restera à l'écart de votre site, et nous ne vous écrirons plus à ce sujet." },
  },
  "ack-privacy": {
    en: { subject: "Your request about personal data", text: "We've received your request about personal data. A person at Kiff Agents OÜ will answer it within one month." },
    fr: { subject: "Votre demande sur des données personnelles", text: "Nous avons bien reçu votre demande concernant des données personnelles. Une personne de Kiff Agents OÜ y répondra dans un délai d'un mois." },
  },
  "ack-security": {
    en: { subject: "Your security report", text: "Thank you for your report. A person at Kiff Agents OÜ will read it and get back to you." },
    fr: { subject: "Votre signalement de sécurité", text: "Merci pour votre signalement. Une personne de Kiff Agents OÜ le lira et reviendra vers vous." },
  },
};

/** The library's answer by id in that language, or undefined when it doesn't have it in that language. */
export function libraryAnswer(id: string, lang: string): LibraryAnswer | undefined {
  return Object.hasOwn(DOOR_LIBRARY, id) && Object.hasOwn(DOOR_LIBRARY[id]!, lang) ? DOOR_LIBRARY[id]![lang] : undefined;
}
