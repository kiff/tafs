import type { Words } from "./en.js";

/** tafs cloud's words in Greek: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const el: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read. The seven lines are the Privacy page's, which quotes them "in these words" (kiff.dev's
  // /<lang>/privacy, "ai-in-tafs", its first bullet split at the sentence end): change one only with the other.
  ai_consent_title: "Τα δεδομένα σου και η AI",
  ai_consent_lines: ["Το tafs χρησιμοποιεί την AI Claude της Anthropic για τον Coach και τα tafs σας.","Τη λειτουργεί για εμάς η Anthropic ή ένας από τους παρόχους cloud της σελίδας υποεκτελούντων μας. Η σελίδα αυτή λέει ποιος και πού.","Ο Coach και τα tafs σας είναι πράκτορες AI: ό,τι γράφουν δημιουργείται από AI και μπορεί να είναι λανθασμένο. Ένα μήνυμα που στέλνει ένα taf εκτός της εταιρείας σας αναφέρει ότι το έγραψε πράκτορας AI.","Τι της στέλνεται: ό,τι γράφετε στον Coach και στα tafs σας, τα αρχεία που επισυνάπτετε, ό,τι επιστρέφουν οι συνδεδεμένες εφαρμογές σας σε ένα taf ενώ εργάζεται, και ό,τι βρίσκεται στην οθόνη σας όσο ο Coach σας βοηθά στην εφαρμογή.","Τι δεν στέλνεται ποτέ: οι κωδικοί πρόσβασης και τα κλειδιά που χρησιμοποιούν οι συνδεδεμένες εφαρμογές σας, ή το δακτυλικό σας αποτύπωμα.","Η εταιρεία που τη λειτουργεί το χρησιμοποιεί για να απαντήσει και το διαγράφει μέσα σε 30 ημέρες, εκτός αν επισημανθεί ότι παραβιάζει τους κανόνες χρήσης της ή ο νόμος απαιτεί να διατηρηθεί.","Τίποτα δεν στέλνεται μέχρι να το επιτρέψετε. Μπορείτε να ανακαλέσετε τη συγκατάθεσή σας στον Λογαριασμό."],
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
