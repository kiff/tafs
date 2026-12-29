import Foundation

/// The AI-data consent (docs/accounts.md, "Your data and the AI"): before anything a person writes
/// reaches the model, they allow it once, on a screen that names the provider, what's sent and what
/// never is. tafs cloud keeps the answer per person, writes the words in their language, and refuses
/// every route that would start a model turn for them until it's given (`ai_consent_required`). The
/// app only draws the words and sends the answer.
extension TafsCloud {
    struct AIConsent: Decodable, Equatable, Identifiable {
        struct Words: Decodable, Equatable {
            let title: String
            let lines: [String]
            let allow: String
            let notNow: String
            let withdraw: String
            /// Account's row once it's given ("AI use: allowed").
            let given: String
            enum CodingKeys: String, CodingKey { case title, lines, allow, notNow = "not_now", withdraw, given }
        }
        let given: Bool
        var at: String?
        /// The words' version: a yes is sent with the version it was given to, so an older screen
        /// can't say yes to newer words.
        let version: String
        let words: Words
        /// The version a yes still counted was given to, when it's an earlier one (`given_version`).
        var givenVersion: String?
        /// What's new since that earlier yes, and the current version's lines, served once per version until Allow or Not now
        /// (`upgrade`, docs/api.md); one of another shape is no upgrade, never the consent unread.
        var upgrade: Upgrade?
        var id: String { version }

        struct Upgrade: Decodable, Equatable {
            var whatsNew = ""
            var lines: [String] = []
            enum CodingKeys: String, CodingKey { case whatsNew = "whats_new", lines }
            init(whatsNew: String = "", lines: [String] = []) { self.whatsNew = whatsNew; self.lines = lines }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                whatsNew = ((try? c.decodeIfPresent(String.self, forKey: .whatsNew)) ?? nil)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                lines = ((try? c.decodeIfPresent([String].self, forKey: .lines)) ?? nil) ?? []
            }
        }

        enum CodingKeys: String, CodingKey { case given, at, version, words, givenVersion = "given_version", upgrade }
        init(given: Bool, at: String? = nil, version: String, words: Words, givenVersion: String? = nil, upgrade: Upgrade? = nil) {
            self.given = given; self.at = at; self.version = version; self.words = words; self.givenVersion = givenVersion; self.upgrade = upgrade
        }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            given = try c.decode(Bool.self, forKey: .given)
            at = try c.decodeIfPresent(String.self, forKey: .at)
            version = try c.decode(String.self, forKey: .version)
            words = try c.decode(Words.self, forKey: .words)
            givenVersion = (try? c.decodeIfPresent(String.self, forKey: .givenVersion)) ?? nil
            upgrade = (try? c.decodeIfPresent(Upgrade.self, forKey: .upgrade)) ?? nil
        }

        /// A yes still counted at an earlier version, with what's new to show once: drawn only with every word of it, never a part,
        /// as Android's `upgradeDrawable`.
        var upgradeDrawable: Bool {
            guard given, drawable, let upgrade else { return false }
            return !KIFFMapping.showsNothing(upgrade.whatsNew) && upgrade.lines.contains { !KIFFMapping.showsNothing($0) }
        }
        /// The lines Allow answers: the current version's when it's what's new, else the words'.
        var shownLines: [String] { upgradeDrawable ? upgrade?.lines ?? words.lines : words.lines }
        /// Drawn only with everything it must say: a title, the lines, Allow and Not now, as on
        /// Android. Anything less is no screen.
        var drawable: Bool {
            [words.title, words.allow, words.notNow].allSatisfy { !KIFFMapping.showsNothing($0) }
                && words.lines.contains { !KIFFMapping.showsNothing($0) }
        }
    }

    private struct ConsentAnswer: Decodable { let consent: AIConsent }

    func aiConsent() async throws -> AIConsent {
        let r: ConsentAnswer = try await send("GET", "/v1/me/ai-consent")
        return r.consent
    }

    /// The person allows it, for the version of the words they read.
    func allowAI(version: String) async throws -> AIConsent {
        let r: ConsentAnswer = try await send("POST", "/v1/me/ai-consent", body: ["version": version])
        return r.consent
    }

    /// Not now on what's new for `version` (the served `upgrade`): tafs cloud keeps it for the person, on every device, and serves
    /// no `upgrade` for that version again. The yes stays at its earlier version.
    func aiConsentUpgradeSeen(version: String) async throws -> AIConsent {
        let r: ConsentAnswer = try await send("POST", "/v1/me/ai-consent/upgrade-seen", body: ["version": version])
        return r.consent
    }

    /// They withdraw it: from then on, nothing they write reaches the model.
    func withdrawAI() async throws -> AIConsent {
        let r: ConsentAnswer = try await send("DELETE", "/v1/me/ai-consent")
        return r.consent
    }
}

extension Notification.Name {
    /// tafs cloud refused a model turn for want of the AI-data consent; the notification's object
    /// is the screen's words (`TafsCloud.AIConsent`).
    static let aiConsentRequired = Notification.Name(TafsCloud.aiConsentRequired)
}
