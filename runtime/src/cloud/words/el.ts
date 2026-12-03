import type { Words } from "./en.js";

/** tafs cloud's words in Greek: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const el: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read. kiff.dev's Privacy page quotes the seven lines "in these words", word for word
  // (/<lang>/privacy, "ai-in-tafs", lines 1 and 2 joined): the page follows the app, so change one only with the other.
  ai_consent_title: "Τα δεδομένα σου και η AI",
  ai_consent_lines: ["Το tafs χρησιμοποιεί την Claude AI της Anthropic για τον Coach και τα tafs σου.","Την εκτελεί για εμάς η Anthropic ή ένας από τους παρόχους cloud της σελίδας μας με τους υπεργολάβους επεξεργασίας. Η σελίδα αυτή λέει ποιος και πού.","Ο Coach και τα tafs σου είναι πράκτορες AI: ό,τι γράφουν το παράγει AI και μπορεί να είναι λάθος. Ένα μήνυμα που στέλνει ένα taf εκτός της εταιρείας σου λέει ότι το έγραψε ένας πράκτορας AI.","Τι της στέλνεται: ό,τι γράφεις στον Coach και στα tafs σου, τα αρχεία που επισυνάπτεις, ό,τι επιστρέφουν οι συνδεδεμένες εφαρμογές σου σε ένα taf ενώ δουλεύει και ό,τι υπάρχει στην οθόνη σου όσο ο Coach σε βοηθά στην εφαρμογή.","Τι δεν στέλνεται ποτέ: οι κωδικοί πρόσβασης και τα κλειδιά που χρησιμοποιούν οι συνδεδεμένες εφαρμογές σου ή το δακτυλικό σου αποτύπωμα.","Όποια εταιρεία την εκτελεί χρησιμοποιεί όσα της στέλνονται για να απαντήσει και τα διαγράφει μέσα σε 30 ημέρες, εκτός αν επισημανθούν ως παραβίαση των κανόνων χρήσης αυτής της εταιρείας ή αν ο νόμος απαιτεί να διατηρηθούν.","Τίποτα δεν στέλνεται μέχρι να το επιτρέψεις. Μπορείς να το ανακαλέσεις στον Λογαριασμό."],
  ai_consent_now_anthropic: "Αυτή τη στιγμή: η ίδια η Anthropic, στις Ηνωμένες Πολιτείες και σε άλλες χώρες.",
  ai_consent_now_bedrock: "Αυτή τη στιγμή: η Amazon Web Services, στην ΕΕ.",
  ai_consent_now_vertex: "Αυτή τη στιγμή: το Google Cloud, στην ΕΕ, το οποίο μπορεί να τα μοιραστεί με την Anthropic για ελέγχους κατάχρησης.",
  ai_consent_now_foundry: "Αυτή τη στιγμή: το Microsoft Azure, στην ΕΕ, με την Anthropic να τα επεξεργάζεται.",
  ai_consent_allow: "Να επιτρέπεται",
  ai_consent_not_now: "Όχι τώρα",
  ai_consent_withdraw: "Ανάκληση",
  ai_consent_given: "Χρήση AI: επιτρέπεται",
  ai_consent_needed: "Επίτρεψε πρώτα τη χρήση AI: ο Coach και τα tafs σου τη χρειάζονται για να απαντούν.",
  ai_consent_paused_no_one: "Σε παύση: κανείς δεν έχει επιτρέψει ακόμη τη χρήση AI για τις εκτελέσεις αυτού του taf. Συνεχίζει μόλις κάποιος που διαχειρίζεται tafs την επιτρέψει στον Λογαριασμό.",
  ai_consent_paused_not_given: "Σε παύση: η χρήση AI για τις εκτελέσεις αυτού του taf ανακλήθηκε. Συνεχίζει μόλις επιτραπεί ξανά ή μόλις το αναλάβει κάποιος που διαχειρίζεται tafs.",
  ai_consent_paused_left: "Σε παύση: το άτομο του οποίου τη συγκατάθεση για την AI χρησιμοποιούσαν οι εκτελέσεις του δεν είναι πια στον λογαριασμό. Συνεχίζει μόλις το αναλάβει κάποιος που διαχειρίζεται tafs.",
};
