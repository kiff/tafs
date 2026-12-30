import Foundation

/// How a taf uses websites (docs/api.md, "How a taf uses websites: the two ways, and sign-in health"): the cloud browser
/// or the owner's Chrome, and each saved sign-in's health. Every word is tafs cloud's; the app works out nothing, not which
/// way, not "soon", not when a run waits. The same shapes and left-outs as the Mac's `BrowserWays` and Android's.
enum BrowserWays {
    /// One of the two ways, as Connect apps lists them for the account, with or without a browser connection.
    struct Way: Decodable, Equatable, Identifiable, Sendable {
        /// `cloud` or `chrome`.
        let way: String
        let words: Words
        /// `cloud`: whether the hosted browser is offered on this account; nil when tafs cloud didn't say.
        var available: Bool?
        /// `chrome`: whether a Chrome is paired with the account; nil when tafs cloud didn't say.
        var paired: Bool?
        var id: String { way }

        /// The cloud browser isn't offered on this account: tafs cloud's reason, drawn where Connect would be.
        var notOffered: String? { way == "cloud" && available == false ? words.reason : nil }
        /// No Chrome is paired yet: the row leads to Account › Chrome to pair one.
        var unpairedChrome: Bool { way == "chrome" && paired == false }

        enum CodingKeys: String, CodingKey { case way, words, available, paired }
        init(way: String, words: Words, available: Bool? = nil, paired: Bool? = nil) {
            self.way = way; self.words = words; self.available = available; self.paired = paired
        }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            way = try c.decode(String.self, forKey: .way)
            words = try c.decode(Words.self, forKey: .words)
            // A flag of another shape is none said: the row draws as before.
            available = (try? c.decodeIfPresent(Bool.self, forKey: .available)) ?? nil
            paired = (try? c.decodeIfPresent(Bool.self, forKey: .paired)) ?? nil
        }

        struct Words: Decodable, Equatable, Sendable {
            let title: String
            let line: String
            /// Two short lines about what this way holds.
            let facts: [String]
            /// The way's state on this account ("2 sign-ins saved", "Paired with Office Mac"); nil with nothing to say.
            let status: String?
            /// Why the way isn't offered on this account ("Not offered on this account yet"); nil when it is, or unsaid.
            let reason: String?

            enum CodingKeys: String, CodingKey { case title, line, facts, status, reason }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                guard let title = BrowserWays.text(c, .title), let line = BrowserWays.text(c, .line) else {
                    throw DecodingError.dataCorruptedError(forKey: .title, in: c, debugDescription: "a way with no words")
                }
                self.title = title
                self.line = line
                facts = (((try? c.decodeIfPresent([String].self, forKey: .facts)) ?? nil) ?? []).compactMap(BrowserWays.shown)
                status = BrowserWays.text(c, .status)
                reason = BrowserWays.text(c, .reason)
            }
        }
    }

    /// A browser connection's way, in tafs cloud's words (`way`, `way_words`).
    struct WayWords: Decodable, Equatable, Sendable {
        let title: String
        let line: String
        enum CodingKeys: String, CodingKey { case title, line }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            guard let title = BrowserWays.text(c, .title), let line = BrowserWays.text(c, .line) else {
                throw DecodingError.dataCorruptedError(forKey: .title, in: c, debugDescription: "a way with no words")
            }
            self.title = title
            self.line = line
        }
    }

    /// One saved sign-in on a `cloud` connection, as Connect apps lists them (`saved_sign_ins`, one per connection and
    /// site, beside `ways`): the site, which tafs use it, its health, and Sign in again (`sign_in`, the `site_sign_in`
    /// action) in tafs cloud's words.
    struct SavedSignIn: Decodable, Equatable, Identifiable, Sendable {
        let grant: String
        let site: String
        let usedBy: [String]
        /// Its tafs joined in the person's language ("used by Month end and Payroll"), tafs cloud's words; nil when none uses it.
        let usedByWords: String?
        let health: Health?
        /// Sign in again's title, in tafs cloud's words; nil when tafs cloud offers none.
        let signIn: String?
        var id: String { grant + "|" + site }

        enum CodingKeys: String, CodingKey { case grant, site, usedBy = "used_by", usedByWords = "used_by_words", health, signIn = "sign_in" }
        private struct Action: Decodable { let title: String? }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            guard let grant = BrowserWays.text(c, .grant), let site = BrowserWays.text(c, .site) else {
                throw DecodingError.dataCorruptedError(forKey: .site, in: c, debugDescription: "a sign-in with no connection or site")
            }
            self.grant = grant
            self.site = site
            usedBy = (((try? c.decodeIfPresent([String].self, forKey: .usedBy)) ?? nil) ?? []).compactMap(BrowserWays.shown)
            usedByWords = BrowserWays.text(c, .usedByWords)
            // Health that doesn't read is none: the site is still listed, with nothing said about its sign-in.
            health = (try? c.decodeIfPresent(Health.self, forKey: .health)) ?? nil
            signIn = ((try? c.decodeIfPresent(Action.self, forKey: .signIn)) ?? nil)?.title.flatMap(BrowserWays.shown)
        }

        /// The site's tile: its first two letters, upper-cased ("supplier-portal.example" is "SP"), as the frames draw it.
        var initials: String { BrowserWays.initials(site) }
    }

    /// One site of a `cloud` connection in a taf's setup (`connections[].sites[]`), with its sign-in's health.
    struct SetupSite: Decodable, Equatable, Identifiable, Sendable {
        let site: String
        let health: Health?
        var id: String { site }
        enum CodingKeys: String, CodingKey { case site, health }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            guard let site = BrowserWays.text(c, .site) else {
                throw DecodingError.dataCorruptedError(forKey: .site, in: c, debugDescription: "a site with no name")
            }
            self.site = site
            health = (try? c.decodeIfPresent(Health.self, forKey: .health)) ?? nil
        }
    }

    /// How a taf uses websites, on its setup (`browsing`): its sites, its way and the way's words, Coach's reason in tafs
    /// cloud's words (`why`), and the other way's button, an ask to Coach (`switch`); or, on a route a site refused, tafs
    /// cloud's line for that in the button's place (`refused`), and no button.
    struct Browsing: Decodable, Equatable, Sendable {
        let sites: [String]
        let way: String
        let wayWords: WayWords
        /// Coach's reason, in tafs cloud's words ("Coach chose the cloud browser because File invoices runs at 8:00, …").
        let why: String?
        /// The other way's button: its words, and what it writes in Coach's box (`ask`); nil when tafs cloud offers none,
        /// and always on a refused route.
        let switchTo: Switch?
        /// A site refused this route's browser (a captcha, a bot check, an access-denied or empty page): tafs cloud's line,
        /// drawn as sent, and the sites. Moving the taf to the owner's Chrome would get past the site's answer, so a refused
        /// route never offers the switch, even one sent with it.
        let refused: Refused?

        struct Refused: Decodable, Equatable, Sendable {
            let words: String
            let sites: [String]
            enum CodingKeys: String, CodingKey { case words, sites }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                guard let words = BrowserWays.text(c, .words) else {
                    throw DecodingError.dataCorruptedError(forKey: .words, in: c, debugDescription: "a refusal with no words")
                }
                self.words = words
                sites = (((try? c.decodeIfPresent([String].self, forKey: .sites)) ?? nil) ?? []).compactMap(BrowserWays.shown)
            }
        }

        struct Switch: Decodable, Equatable, Sendable {
            let button: String
            let ask: String
            enum CodingKeys: String, CodingKey { case words, ask }
            private struct Words: Decodable { let button: String? }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                guard let button = ((try? c.decodeIfPresent(Words.self, forKey: .words)) ?? nil)?.button.flatMap(BrowserWays.shown),
                      let ask = BrowserWays.text(c, .ask) else {
                    throw DecodingError.dataCorruptedError(forKey: .ask, in: c, debugDescription: "a switch with no button or ask")
                }
                self.button = button
                self.ask = ask
            }
        }

        enum CodingKeys: String, CodingKey { case sites, way, wayWords = "way_words", why, switchTo = "switch", refused }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            guard let way = BrowserWays.text(c, .way), BrowserWays.known(way) else {
                throw DecodingError.dataCorruptedError(forKey: .way, in: c, debugDescription: "no way this app knows")
            }
            self.way = way
            wayWords = try c.decode(WayWords.self, forKey: .wayWords)
            sites = (((try? c.decodeIfPresent([String].self, forKey: .sites)) ?? nil) ?? []).compactMap(BrowserWays.shown)
            why = BrowserWays.text(c, .why)
            refused = (try? c.decodeIfPresent(Refused.self, forKey: .refused)) ?? nil
            // A refusal in any shape, even one with no words to draw, means no switch: it fails closed.
            let anyRefusal = c.contains(.refused) && !((try? c.decodeNil(forKey: .refused)) ?? false)
            switchTo = anyRefusal ? nil : ((try? c.decodeIfPresent(Switch.self, forKey: .switchTo)) ?? nil)
        }
    }

    /// A saved sign-in's health, as tafs cloud decided it from planque's check.
    struct Health: Decodable, Equatable, Sendable {
        /// `signed_in`, `needs_you_soon`, `stopped` or `unknown`; anything else reads as `unknown`.
        let state: String
        let words: Words

        struct Words: Decodable, Equatable, Sendable {
            /// "Signed in", "Needs you by Tue 2 Dec", "Stopped working at 07:55", "Not known yet".
            let line: String
            /// The answer to Why?, when tafs cloud gives one.
            let why: String?
            enum CodingKeys: String, CodingKey { case line, why }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                guard let line = BrowserWays.text(c, .line) else {
                    throw DecodingError.dataCorruptedError(forKey: .line, in: c, debugDescription: "health with no line")
                }
                self.line = line
                why = BrowserWays.text(c, .why)
            }
        }

        enum CodingKeys: String, CodingKey { case state, words }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            let sent = ((try? c.decodeIfPresent(String.self, forKey: .state)) ?? nil) ?? ""
            state = Health.states.contains(sent) ? sent : "unknown"
            words = try c.decode(Words.self, forKey: .words)
        }

        static let states: Set<String> = ["signed_in", "needs_you_soon", "stopped", "unknown"]

        /// Whether the line is drawn as a warning: soon in amber, stopped in red. `unknown` and `signed_in` warn of nothing.
        var tone: Tone {
            switch state {
            case "needs_you_soon": return .soon
            case "stopped": return .stopped
            default: return .plain
            }
        }
        enum Tone: Equatable, Sendable { case plain, soon, stopped }

        /// Sign in again is drawn in the accent when the sign-in needs the owner, soon or now; quiet otherwise.
        var asksToSignIn: Bool { state == "needs_you_soon" || state == "stopped" }
    }

    /// A connected connection no version of the taf uses and nothing waits on (the taf's setup, `connections[].unused`):
    /// tafs cloud's line, its Disconnect button and the confirmation's words. All or nothing: without the line, the button
    /// and the confirmation's title, there's no `unused`, and the row reads as before.
    struct Unused: Decodable, Equatable, Sendable {
        let words: String
        let remove: String
        let confirmTitle: String
        /// The confirmation's body; nil when tafs cloud sends none.
        let confirmBody: String?

        enum CodingKeys: String, CodingKey { case words, remove, confirm }
        private struct Confirm: Decodable { let title: String?; let body: String? }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            let confirm = (try? c.decodeIfPresent(Confirm.self, forKey: .confirm)) ?? nil
            guard let words = BrowserWays.text(c, .words), let remove = BrowserWays.text(c, .remove),
                  let title = confirm?.title.flatMap(BrowserWays.shown) else {
                throw DecodingError.dataCorruptedError(forKey: .words, in: c, debugDescription: "an unused row without every word")
            }
            self.words = words
            self.remove = remove
            confirmTitle = title
            confirmBody = confirm?.body.flatMap(BrowserWays.shown)
        }
    }

    /// Sign in again on a connected browser connection, in tafs cloud's words (`site_sign_in: {title, words}`): planque's
    /// live sign-in view. Without its title there's none.
    struct SiteSignInAction: Decodable, Equatable, Sendable {
        let title: String
        let words: String?
        enum CodingKeys: String, CodingKey { case title, words }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            guard let title = BrowserWays.text(c, .title) else {
                throw DecodingError.dataCorruptedError(forKey: .title, in: c, debugDescription: "Sign in again with no title")
            }
            self.title = title
            words = BrowserWays.text(c, .words)
        }
    }

    /// Whether the app knows this way. A way it doesn't know is left out, never guessed.
    static func known(_ way: String) -> Bool { way == "cloud" || way == "chrome" }

    /// The characters that set a text's direction (embeddings, overrides, isolates): taken out of tafs cloud's words, so a
    /// name can't turn the rest of a line around.
    private static let directionMarks: Set<Unicode.Scalar> = [
        "\u{202A}", "\u{202B}", "\u{202C}", "\u{202D}", "\u{202E}", "\u{2066}", "\u{2067}", "\u{2068}", "\u{2069}",
    ]

    /// Text as tafs cloud sent it, direction characters taken out; nil when it's blank.
    static func shown(_ s: String) -> String? {
        var kept = String.UnicodeScalarView()
        kept.append(contentsOf: s.unicodeScalars.filter { !directionMarks.contains($0) })
        let text = String(kept)
        return text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : text
    }

    /// A site's first two letters, upper-cased: its first word's and its second's ("supplier-portal.example" is "SP"), or
    /// the first two of a one-word name ("books.example" is "BO").
    static func initials(_ site: String) -> String {
        let name = site.split(separator: ".").first.map(String.init) ?? site
        let words = name.split(whereSeparator: { $0 == "-" || $0 == "_" }).filter { !$0.isEmpty }
        let letters = words.count > 1 ? words.prefix(2).compactMap(\.first) : Array(name.prefix(2))
        return String(letters).uppercased()
    }

    fileprivate static func text<K: CodingKey>(_ c: KeyedDecodingContainer<K>, _ key: K) -> String? {
        ((try? c.decodeIfPresent(String.self, forKey: key)) ?? nil).flatMap(shown)
    }

    /// A list read item by item: one that doesn't read is left out, never the rest.
    static func listed<T: Decodable, K: CodingKey>(_ c: KeyedDecodingContainer<K>, _ key: K, of _: T.Type) -> [T] {
        (((try? c.decodeIfPresent([LenientItem<T>].self, forKey: key)) ?? nil) ?? []).compactMap(\.value)
    }

    /// The ways as Connect apps lists them: each read on its own, and only the two this app knows.
    static func ways<K: CodingKey>(_ c: KeyedDecodingContainer<K>, _ key: K) -> [Way] {
        listed(c, key, of: Way.self).filter { known($0.way) }
    }
}

/// A saved sign-in that needs the owner, as Home lists it for Needs you (`sign_ins` on `GET /v1/home`; docs/api.md,
/// "Needs you, and the run that waits"): soon (`sign_in_soon`, with Later), or stopped, holding a run before it starts
/// (`sign_in_stopped`, with Skip this run). Every word is tafs cloud's.
struct SignInNeed: Decodable, Equatable, Identifiable, Sendable {
    /// `sign_in_soon` or `sign_in_stopped`.
    let kind: String
    let grant: String
    let site: String
    let taf: Taf
    let words: Words

    /// Per taf: two tafs held on one site are two items, each with its own run and its own Skip.
    var id: String { kind + "|" + grant + "|" + site + "|" + taf.id }
    var stopped: Bool { kind == "sign_in_stopped" }

    struct Taf: Decodable, Equatable, Sendable {
        let id: String
        let name: String
    }

    struct Words: Equatable, Sendable {
        /// The line above the title ("Sign-in · needs you soon"); nil from a tafs cloud before it.
        var eyebrow: String? = nil
        let title: String
        let line: String
        /// Sign in again's words.
        let signIn: String
        /// Later (soon) or Skip this run (stopped): the other button's words.
        let other: String
        let why: String?
        /// The label of the control that shows `why` ("Why?"), sent with it; nil when there's no why, or none sent.
        var whyTitle: String? = nil
    }

    fileprivate enum WordKeys: String, CodingKey { case eyebrow, title, line, signIn = "sign_in", later, skip, why, whyTitle = "why_title" }

    /// Home's own id for it (`id`), the one Needs you's order names it by (`NeedsYouOrder`); nil from a tafs cloud that sends none.
    var homeID: String? = nil
    /// What the order names it by: Home's id, else the one made here.
    var orderID: String { homeID ?? id }

    enum CodingKeys: String, CodingKey { case kind, grant, site, taf, words, homeID = "id" }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        kind = try c.decode(String.self, forKey: .kind)
        guard kind == "sign_in_soon" || kind == "sign_in_stopped" else {
            throw DecodingError.dataCorruptedError(forKey: .kind, in: c, debugDescription: "a kind this app doesn't draw")
        }
        func text(_ s: String?) -> String? { s.flatMap(BrowserWays.shown) }
        guard let grant = text(try c.decode(String.self, forKey: .grant)), let site = text(try c.decode(String.self, forKey: .site)) else {
            throw DecodingError.dataCorruptedError(forKey: .site, in: c, debugDescription: "no connection or site")
        }
        self.grant = grant
        self.site = site
        homeID = ((try? c.decodeIfPresent(String.self, forKey: .homeID)) ?? nil).map { $0.trimmingCharacters(in: .whitespaces) }.flatMap { $0.isEmpty ? nil : $0 }
        taf = try c.decode(Taf.self, forKey: .taf)
        // Without its taf there's no run to skip and no one to name: left out, as on the Mac and Android.
        guard !taf.id.trimmingCharacters(in: .whitespaces).isEmpty else {
            throw DecodingError.dataCorruptedError(forKey: .taf, in: c, debugDescription: "a sign-in item with no taf")
        }
        let w = try c.nestedContainer(keyedBy: WordKeys.self, forKey: .words)
        func word(_ key: WordKeys) -> String? { text((try? w.decodeIfPresent(String.self, forKey: key)) ?? nil) }
        // Without its title, its line, Sign in again and its other button (Later, or Skip this run), there's nothing to
        // draw that isn't worded here: it's left out.
        guard let title = word(.title), let line = word(.line), let signIn = word(.signIn),
              let other = word(kind == "sign_in_stopped" ? .skip : .later) else {
            throw DecodingError.dataCorruptedError(forKey: .words, in: c, debugDescription: "a sign-in item with no words")
        }
        let why = word(.why)
        words = Words(eyebrow: word(.eyebrow), title: title, line: line, signIn: signIn, other: other, why: why,
                      whyTitle: why == nil ? nil : word(.whyTitle))
    }
}

/// planque's live sign-in view for a cloud browser connection (Sign in again): its one-time URL and planque's words for it
/// (`POST /v1/accounts/{tenant}/grants/{id}/sign-in`, signed with the phone's key, asked for fresh each time). The app
/// opens it only on planque's own https origin, and follows nothing off it.
struct SiteSignInView: Decodable, Equatable, Sendable {
    let view: URL
    let words: String?

    enum CodingKeys: String, CodingKey { case view, words }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let url = URL(string: try c.decode(String.self, forKey: .view)) else {
            throw DecodingError.dataCorruptedError(forKey: .view, in: c, debugDescription: "a view that isn't a URL")
        }
        view = url
        words = ((try? c.decodeIfPresent(String.self, forKey: .words)) ?? nil).flatMap(BrowserWays.shown)
    }

    /// Whether `url` is on `origin`'s https origin: the scheme `https` on both, the same host, and the same port (443 when
    /// none is written). Compared exactly, never by suffix.
    static func sameHTTPSOrigin(_ url: URL, _ origin: URL) -> Bool {
        guard url.scheme?.lowercased() == "https", origin.scheme?.lowercased() == "https",
              let host = url.host?.lowercased(), let originHost = origin.host?.lowercased(), !host.isEmpty else { return false }
        return host == originHost && (url.port ?? 443) == (origin.port ?? 443)
    }

    /// Whether this view may be opened: its URL is on planque's own https origin.
    func opens(on planque: URL) -> Bool { Self.sameHTTPSOrigin(view, planque) }
}

/// Home's sign-in items, each read on its own: one that doesn't read is left out, never the rest, and a list that
/// doesn't read is none.
struct SignInNeeds: Decodable, Equatable, Sendable {
    var items: [SignInNeed]
    init(_ items: [SignInNeed]) { self.items = items }
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        items = ((try? c.decode([LenientItem<SignInNeed>].self)) ?? []).compactMap(\.value)
    }
}
