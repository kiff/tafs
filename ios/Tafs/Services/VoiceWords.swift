import Foundation

/// What a spoken word does in voice mode (docs/ios-app.md › Voice mode). Only a whole utterance counts, never a word inside
/// a longer one, and only in its context:
/// - while a reply is spoken, "stop" ends it and "skip" skips to the end of it;
/// - while the app reads a message back, only "send" (or "send it", "yes, send") sends it, never a bare "yes" or "OK", and
///   anything else discards it;
/// - on a held call, only "hold it" and "remind me later" do anything. "Approve", "yes", "do it", "refuse", "cancel" and
///   their translations get "Needs your phone", with no effect, since a Card approval is never made by voice.
enum VoiceWords {
    enum Command: Equatable {
        case stop, skip, send, holdIt, remindLater
        /// A word that would act on a held call by voice: it does nothing, and the phone says it needs the screen.
        case needsPhone
    }

    enum Context: Equatable {
        /// A taf's reply is being spoken.
        case speaking
        /// The app is reading a message back and waits for "send" (or "yes, send"); a bare "yes" doesn't send.
        case readBack
        /// A held call is being read out.
        case heldCall
    }

    /// The command an utterance is in its context, or nil when it's none (in a read-back, nil means discard).
    static func command(_ heard: String, in context: Context, language: String) -> Command? {
        let said = normalized(heard)
        guard !said.isEmpty else { return nil }
        let words = table(language)
        func says(_ c: Command) -> Bool { words[c, default: []].contains(said) }
        switch context {
        case .speaking:
            if says(.stop) { return .stop }
            if says(.skip) { return .skip }
            return nil
        case .readBack:
            return says(.send) ? .send : nil
        case .heldCall:
            if says(.holdIt) { return .holdIt }
            if says(.remindLater) { return .remindLater }
            if says(.needsPhone) || says(.send) { return .needsPhone }
            return nil
        }
    }

    /// Whether an utterance asks what needs the person: Needs you is then read aloud, call by call.
    static func asksNeedsYou(_ heard: String, language: String) -> Bool {
        let said = normalized(heard)
        return (needsYou[code(language)] ?? needsYou["en"]!).map(normalized).contains { said == $0 || said.hasPrefix($0 + " ") }
    }

    /// Whether an utterance asks for something only Coach does: a new taf, a change to a Card, or connecting an app. Voice
    /// never reaches Coach, so such words are kept, unsent, for the screen.
    static func onlyCoach(_ heard: String, language: String) -> Bool {
        let said = normalized(heard)
        return (coachOnly[code(language)] ?? coachOnly["en"]!).map(normalized).contains { said.contains($0) }
    }

    /// Whether voice mode understands this language's command words: it's offered only where it does.
    static func hears(_ language: String) -> Bool { phrases[code(language)] != nil }

    /// The languages the matcher has words for. Any other falls back to English.
    static var languages: [String] { Array(phrases.keys).sorted() }

    static func table(_ language: String) -> [Command: Set<String>] {
        (phrases[code(language)] ?? phrases["en"]!).mapValues { Set($0.map(normalized)) }
    }

    /// Lower case, accents folded, punctuation and spacing taken off the ends and folded inside.
    static func normalized(_ text: String) -> String {
        let folded = text.folding(options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: nil)
        let kept = folded.unicodeScalars.map { CharacterSet.punctuationCharacters.contains($0) ? " " : String($0) }.joined()
        return kept.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }

    private static func code(_ language: String) -> String {
        String(language.prefix { $0 != "-" && $0 != "_" }).lowercased()
    }

    private static let phrases: [String: [Command: [String]]] = [
        "en": [.stop: ["stop", "stop it"], .skip: ["skip", "skip it"], .send: ["send", "send it", "yes send"],
               .holdIt: ["hold it", "hold"], .remindLater: ["remind me later", "later"],
               .needsPhone: ["yes", "approve", "approve it", "do it", "go ahead", "ok", "okay", "confirm", "refuse", "reject",
                             "cancel", "deny"]],
        "es": [.stop: ["para", "detente", "stop"], .skip: ["salta", "saltar", "siguiente"], .send: ["envia", "enviar", "envialo", "si envia"],
               .holdIt: ["esperalo", "dejalo en espera", "espera"], .remindLater: ["recuerdamelo luego", "mas tarde", "luego"],
               .needsPhone: ["si", "aprueba", "aprobar", "apruebalo", "hazlo", "adelante", "vale", "ok", "confirma", "rechaza",
                             "rechazar", "cancela", "cancelar"]],
        "fr": [.stop: ["stop", "arrete"], .skip: ["passe", "suivant"], .send: ["envoie", "envoyer", "envoie le", "oui envoie"],
               .holdIt: ["mets en attente", "attends", "en attente"], .remindLater: ["rappelle moi plus tard", "plus tard"],
               .needsPhone: ["oui", "approuve", "approuver", "fais le", "vas y", "ok", "d accord", "confirme", "refuse", "refuser",
                             "annule", "annuler"]],
        "de": [.stop: ["stopp", "stop", "halt"], .skip: ["weiter", "uberspringen"], .send: ["senden", "schick es", "ja senden"],
               .holdIt: ["warten lassen", "halt es an", "warten"], .remindLater: ["erinnere mich spater", "spater"],
               .needsPhone: ["ja", "genehmigen", "genehmige", "mach es", "los", "ok", "okay", "bestatigen", "ablehnen", "lehne ab",
                             "abbrechen"]],
        "pt": [.stop: ["para", "parar", "stop"], .skip: ["pula", "pular", "proximo"], .send: ["envia", "enviar", "manda", "sim envia"],
               .holdIt: ["segura", "deixa em espera", "espera"], .remindLater: ["lembra me depois", "me lembra depois", "depois"],
               .needsPhone: ["sim", "aprova", "aprovar", "faz", "pode fazer", "ok", "confirma", "recusa", "recusar", "cancela",
                             "cancelar"]],
        "it": [.stop: ["stop", "fermati", "basta"], .skip: ["salta", "avanti"], .send: ["invia", "manda", "si invia"],
               .holdIt: ["tienilo in attesa", "aspetta", "in attesa"], .remindLater: ["ricordamelo dopo", "dopo", "piu tardi"],
               .needsPhone: ["si", "approva", "approvare", "fallo", "vai", "ok", "conferma", "rifiuta", "rifiutare", "annulla"]],
    ]

    private static let needsYou: [String: [String]] = [
        "en": ["what needs me", "what needs me today", "what's waiting", "whats waiting", "what is waiting", "needs you"],
        "es": ["que me necesita", "que esta esperando", "que espera"],
        "fr": ["qu est ce qui m attend", "qui a besoin de moi", "qu est ce qui attend"],
        "de": ["was wartet", "was braucht mich", "was wartet auf mich"],
        "pt": ["o que precisa de mim", "o que esta esperando", "o que espera"],
        "it": ["cosa mi aspetta", "cosa aspetta", "cosa ha bisogno di me"],
    ]

    private static let coachOnly: [String: [String]] = [
        "en": ["new taf", "create a taf", "make a taf", "change the card", "change its card", "change your card",
               "edit the card", "connect my", "connect an app", "connect the app", "add an app"],
        "es": ["nuevo taf", "crea un taf", "cambia la tarjeta", "conecta mi", "conecta una app", "anade una app"],
        "fr": ["nouveau taf", "cree un taf", "change la carte", "modifie la carte", "connecte mon", "connecte une app"],
        "de": ["neuen taf", "neues taf", "erstelle einen taf", "andere die karte", "verbinde mein", "verbinde eine app"],
        "pt": ["novo taf", "cria um taf", "muda o cartao", "conecta o meu", "conecta um app"],
        "it": ["nuovo taf", "crea un taf", "cambia la carta", "collega il mio", "collega un app"],
    ]
}
