import CryptoKit
import Foundation

/// planque (kiff/planque), which keeps a taf's vendor sign-ins so they never reach the
/// phone, tafs cloud, the agent or KIFF. The phone enrols once, approves each grant,
/// confirms each vendor sign-in and disconnects. Every call carries the phone key's
/// signature (`Planque-Device-Signature`), so planque acts only on what this iPhone's
/// owner signed. The API is contract 2 on kiff/planque#1.
@MainActor
final class PlanqueClient {
    enum PlanqueError: Error, Equatable, LocalizedError {
        case notSigning
        /// This device's id in KIFF couldn't be read: planque takes no signature without it
        /// (kiff/planque#12), so nothing is sent.
        case noDevice
        /// The grant's digest isn't the hash of the request shown: nothing is approved.
        case digestMismatch
        /// A connection with a profile is approved only once KIFF's words for it are shown.
        case wordsUnread
        /// `words`: planque's own line for the person, in their language, when it sends one ("You signed in
        /// as another account…"): shown as it is, before any line of the app's own.
        case server(status: Int, message: String, words: String? = nil)
        /// Signed in an approval window that has ended (kiff/tafs#494): nothing was done; a new
        /// window, then the same call again.
        case windowRequired
        /// Asked with no connector key, planque holds none that still stands (`409 needs_key`): the one answer
        /// on which the phone mints a key.
        case needsKey

        var errorDescription: String? {
            switch self {
            case .notSigning: return Words.Error.needsConfirmationFirst
            case .noDevice: return Words.Error.noDeviceName
            case .digestMismatch: return Words.Error.requestMismatch
            case .wordsUnread: return Words.Connect.profileWordsUnread
            // planque's own words for the person when it sends them, never a generic line over them (a 409
            // "changed" over "you signed in as another account" read as "try again"). Its reason is for the
            // code and the diagnostics; without words, the person reads a plain line by what happened.
            case .server(let status, _, let words): return words ?? PlainError.words(status: status)
            // The app's own words: planque's `error` is for the log, never the person.
            case .windowRequired: return Words.Error.approvalWindowEnded
            case .needsKey: return PlainError.words(status: 409)
            }
        }
    }

    let baseURL: URL
    /// The account the phone signed in to KIFF with.
    var tenant: String?
    /// Signs one request: set while a step the owner confirmed with Face ID runs, and for
    /// reads, which ask for nothing.
    var signer: (@MainActor (Data) throws -> String)?
    /// This device's id in KIFF, sent with each signature (`d=`) so planque asks KIFF
    /// whether the device signed (kiff/planque#10). Without it, planque checks the key
    /// this phone enrolled with.
    var deviceID: String?
    /// Reads `deviceID` from KIFF when it isn't known yet, right before a signature: planque
    /// refuses one without it (kiff/planque#12).
    var deviceLoader: (@MainActor () async -> String?)?
    /// The approval window `signer` signs in (kiff/tafs#494): set only while an approval step that
    /// takes one runs, so its calls go as a tap (`v2`, with the window's id); planque asks KIFF
    /// whether it is open. Nil signs as before.
    var window: String?
    /// planque's `code` on the last refusal, or nil when it sent none: a 409 an older planque sent with no code at
    /// enrolment is another device's; today's planque names each of its own (`signature_replayed`, …).
    private(set) var lastRefusalCode: String?
    private let session: URLSession

    nonisolated static let defaultURL = URL(string: "https://planque.kiff.dev")!

    init(baseURL: URL = PlanqueClient.defaultURL, session: URLSession = .shared) {
        self.baseURL = baseURL
        self.session = session
    }

    /// What the phone signs (planque's `device.Message`): seven lines, no trailing newline.
    static func message(base: URL, tenant: String, method: String, uri: String, body: Data, signedAt: String) -> Data {
        var b = base.absoluteString
        while b.hasSuffix("/") { b.removeLast() }
        let bodyHash = SHA256.hash(data: body).map { String(format: "%02x", $0) }.joined()
        return Data(["planque.request.v1", b, tenant, method, uri, bodyHash, signedAt].joined(separator: "\n").utf8)
    }

    /// What the phone signs inside an approval window (planque's `device.MessageWindow`): `message`'s
    /// lines under `planque.request.v2`, with the window's id last. With no window, `message`.
    static func messageWindow(base: URL, tenant: String, method: String, uri: String, body: Data, signedAt: String, window: String?) -> Data {
        guard let window else { return message(base: base, tenant: tenant, method: method, uri: uri, body: body, signedAt: signedAt) }
        var b = base.absoluteString
        while b.hasSuffix("/") { b.removeLast() }
        let bodyHash = SHA256.hash(data: body).map { String(format: "%02x", $0) }.joined()
        return Data(["planque.request.v2", b, tenant, method, uri, bodyHash, signedAt, window].joined(separator: "\n").utf8)
    }

    // MARK: Enrolment

    struct Enrolment: Decodable, Equatable {
        let tenant: String
        /// The phone key's fingerprint, as planque shows it in its record.
        let device: String
        /// The connector key planque holds still stands, so it kept it and took no new one.
        var kept: Bool?
    }

    /// Hands planque the KIFF connector key it keeps to register tools. Signed with
    /// `deviceID`, any of the owner's devices may (kiff/planque#10). The device's key goes
    /// too, for a planque from before that, which enrols one phone by its key. With no
    /// `connectorKey`, it only asks whether the enrolled key still stands: planque answers
    /// `kept`, or refuses (`needs_key`) and keeps nothing.
    func enrol(deviceKey: Data, connectorKey: String?) async throws -> Enrolment {
        var body = ["device_key": deviceKey.base64EncodedString()]
        if let connectorKey { body["connector_key"] = connectorKey }
        return try await send("POST", "enrolment", body: body)
    }

    // MARK: Grants

    struct Grant: Decodable, Equatable, Identifiable {
        struct Request: Decodable, Equatable {
            struct Tool: Decodable, Equatable {
                let tool: String
                let name: String?
                /// What it does, in the owner's words, as Setup asked for it (kiff/planque#37).
                var title: String?
                let readOnly: Bool?
                /// Setup's own read, on Setup's reader Card, never the taf's (kiff/tafs#206 section 4).
                var setupReads: Bool? = nil
                enum CodingKeys: String, CodingKey { case tool, name, title, readOnly = "read_only", setupReads = "setup_reads" }
                /// One of the taf's own tools, not Setup's read.
                var tafs: Bool { setupReads != true }
                /// Its name in KIFF and at the relay: the Card's action.
                var action: String { name ?? tool }
                /// What the owner reads for it: its title, else its action in words.
                var words: String { KIFFMapping.name(action, title: title) }
            }
            /// A managed provider's connection: which provider, and its toolkit ("slackbot").
            struct Connector: Decodable, Equatable {
                var provider: String?
                var toolkit: String?
            }
            let server: String
            /// The taf's KIFF agent; empty when planque sends none.
            var agent: String
            /// The tools asked for; none for a request that only reads what a vendor offers (`tools` absent or null).
            var tools: [Tool]
            var connector: Connector?
            /// `api_key` for a vendor reached with a key the owner gives; none for one signed in to.
            var kind: String? = nil
            /// A browser grant's limits as planque holds them. The grant's digest covers them, so what the owner was
            /// shown is what is read here.
            struct Browser: Decodable, Equatable {
                /// `extension` for the owner's own Chrome; none for planque's hosted browser.
                var driver: String?
                /// The paired Chrome an extension grant uses.
                var chrome: String?
                /// All the sites it may reach.
                var sites: [String]?
                /// That Chrome's name as it was paired, as planque sets it.
                var chromeName: String?
                /// `chromeName` as drawn ("held in"): through `visible`, nil when blank.
                var shownChromeName: String? { Grant.shown(chromeName) }
                enum CodingKeys: String, CodingKey { case driver, chrome, sites, chromeName = "chrome_name" }
            }
            var browser: Browser? = nil
        }
        struct Event: Decodable, Equatable {
            /// RFC 3339, as planque writes it (Go's nanoseconds included).
            let at: String
            /// In the owner's words, as planque writes it: the device's name, never an id
            /// (kiff/planque#16). Shown as it is.
            let what: String
        }
        let id: String
        /// pending, approved, signed_in, listed, connected, failed, disconnected, or
        /// needs_reconnect: connected once, then signed out by its vendor, so it waits for a
        /// real sign-in again.
        let status: String
        /// planque's words for the status, shown as they are: "Signed out by Stripe · sign in again".
        var statusWords: String?
        /// What the owner reads before approving: each tool in words (kiff/planque#37).
        let text: String
        /// Each tool's exact terms, one line each, as planque gives them: its name, the
        /// vendor's tool and what's pinned. Shown under Details; the phone signs the request
        /// they're built from. None from an older planque.
        var terms: [String]?
        let digest: String
        let request: Request
        /// The account at the vendor, as planque keeps it: what a trigger is sent back with, never
        /// a name to draw (for a managed app it can be the provider's id).
        let account: String?
        /// The connection's name for people, the same in every app: its app and, when known,
        /// its account ("Gmail · Demo Shop"). Drawn as sent.
        var title: String?
        /// The connection as the owner's list shows it, all planque's (its rows): the tafs that use it by
        /// their names, its health in plain words, and only the actions that can work for it now. The app
        /// keeps no rule of its own for these. None from a planque before them.
        var usedBy: [String]?
        var health: Health?
        var actions: [Action]?
        let tools: [String]?
        let reason: String?
        let events: [Event]
        /// planque holds a confirmed sign-in for it (contract 5 on kiff/agents#91): a listed
        /// grant, or one whose tools were set after it, approved with no second sign-in.
        let signedIn: Bool?
        /// When planque revokes a held sign-in nothing connected (RFC 3339, Go's nanoseconds
        /// included, so kept as written).
        let heldUntil: String?
        /// The catalog entry it was connected from ("connector:composio:slackbot") and its
        /// provider, as planque marks it: what the app matches on, never a vendor's name.
        var entry: String?
        var provider: String?
        /// The name of the taf it was made for, as planque keeps it: what a removed taf's
        /// connection is still called.
        var agentName: String?
        /// How planque signs it in again once signed out: `fresh`, a new sign-in that can't be compared with the old
        /// account and brings back every connection signed out on it (`connect-fresh`); else, or absent, on the same account.
        var reconnect: String? = nil
        /// Sign in again is a new sign-in (`connect-fresh`), never a reconnect planque would refuse.
        var reconnectsFresh: Bool { reconnect == "fresh" }
        /// The Slack bot connection a Slack door listens through.
        var slackBot: Bool { entry == Self.slackBotEntry || (entry == nil && request.connector?.toolkit == "slackbot") }
        static let slackBotEntry = "connector:composio:slackbot"
        /// Whether `digest` is the hash of the request as received: the app shows Approve
        /// only then. Set by `grants()`, never read from planque.
        var digestMatches = false
        /// The connection's `kiff.profile.v1` in the request, as planque sent it:
        /// the grant's digest covers it. The owner reads KIFF's words for it before
        /// approving. Set by `grants()`, never decoded.
        var profile: JCS.Value?
        /// The language of planque's words for the request (`lang`), as its entry carried them: the phone's own, or, read by a
        /// computer's ask's digest, the one that computer read them in. Never decoded.
        var wordsLang: String?

        /// For an extension grant, the phone's own signature over its sites for the Chrome it was approved for (raw r‖s,
        /// `tafs-chrome/sites/v1`), and the Chrome whose pairing carried those sites when a re-pairing replaced the one they
        /// were signed for. planque's list gives them ("Your Chrome" 1); the phone verifies the first before it carries anything.
        var chromeSitesSig: String?
        var chromeSitesCarried: String?
        /// The owner's Chrome with the full scope (planque's "The owner's Chrome with the full scope"): `chromeScope` is
        /// "full" for a grant approved with it, `chromeScopeOffered` is "full" while it's on offer, and `chromeNamed` is the
        /// Card's named sites with the kinds of write each may take, which the phone signs under `tafs-chrome/sites/v2`.
        var chromeScope: String? = nil
        var chromeScopeOffered: String? = nil
        var chromeNamed: [ChromeNamed]? = nil
        /// A grant that needs the whole web in the owner's Chrome: on offer as full, with no site list. It's approved only with
        /// the full scope, on the phones' approval sheet (work#924's frame 1).
        var asksFullScope: Bool {
            request.browser?.driver == "extension" && chromeScopeOffered == "full" && (request.browser?.sites ?? []).isEmpty
        }

        /// One of a full grant's named sites, as planque lists it: its kinds of write (`sign_in`, `submit`, `upload`); none
        /// names it to read only.
        struct ChromeNamed: Decodable, Equatable {
            let site: String
            var acts: [String] = []
            enum CodingKeys: String, CodingKey { case site, acts }
            init(site: String, acts: [String]) { self.site = site; self.acts = acts }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                site = try c.decode(String.self, forKey: .site)
                acts = (try? c.decodeIfPresent([String].self, forKey: .acts)) ?? []
            }
        }
        /// For an app that reaches only the files the owner picks (Google Sheets, `drive.file`): the files it may act on,
        /// as planque keeps them, and a pick waiting for this phone's signature. None for any other app, and none for a
        /// Sheets connection approved before picks, which keeps its old sign-in until it's connected anew.
        var pickedList: PickedList? = nil
        var picking: Picking? = nil
        var picked: [PickedFile]? { pickedList?.files }
        /// planque's re-ask of Setup's reads on this connection, already signed in: every Setup read on it in KIFF's names,
        /// sorted, and the digest the owner's approve signs. None when nothing waits.
        var setupReadsAsk: SetupReadsAsk? = nil
        /// The re-ask to approve: on a connected grant, with a digest to sign. Nothing else is one.
        var reask: SetupReadsAsk? { connected ? setupReadsAsk.flatMap { $0.digest.isEmpty ? nil : $0 } : nil }
        /// The connections a new sign-in (`connect-fresh`) brings back, in planque's order, this one first: served only on the
        /// grant read alone (`grantAlone`) by its person's own session. Drawn before the yes, and its hash signed (`FreshMoves`).
        var freshMoves: [FreshMove]? = nil
        /// A new sign-in planque holds for its person's yes over the account it landed on (`fresh_landed`), read alone by that
        /// person's own session: drawn before the yes, and its hash worked out here (`FreshLandedView.drawable`).
        var freshLanded: FreshLandedView? = nil
        enum CodingKeys: String, CodingKey { case freshLanded = "fresh_landed", freshMoves = "fresh_moves", id, status, statusWords = "status_words", text, terms, digest, request, account, title, usedBy = "used_by", health, actions, tools, reason, events, signedIn = "signed_in", heldUntil = "held_until", vendorName = "vendor", entry, provider, agentName = "agent_name", reconnect, chromeSitesSig = "chrome_sites_sig", chromeSitesCarried = "chrome_sites_carried", chromeScope = "chrome_scope", chromeScopeOffered = "chrome_scope_offered", chromeNamed = "chrome_named", pickedList = "picked", picking, setupReadsAsk = "setup_reads_ask" }

        /// A re-ask of Setup's reads, read leniently, never failing the grant: one with no digest is no re-ask (`reask`).
        struct SetupReadsAsk: Decodable, Equatable {
            var tools: [String] = []
            var digest = ""
            enum CodingKeys: String, CodingKey { case tools, digest }
            init(tools: [String], digest: String) { self.tools = tools; self.digest = digest }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                tools = (((try? c.decodeIfPresent([String].self, forKey: .tools)) ?? nil) ?? []).filter { !$0.isEmpty }
                digest = (((try? c.decodeIfPresent(String.self, forKey: .digest)) ?? nil) ?? "").trimmingCharacters(in: .whitespaces)
            }
        }

        /// One picked file: its id at the vendor, what a call names, and the vendor's title, which planque read with the
        /// connection's own token and made one line. Read leniently: an entry with no id is no file.
        struct PickedFile: Decodable, Equatable, Identifiable {
            var id = ""
            var title = ""
            /// The title as drawn, with no direction character; the id when there's no title left.
            var shownTitle: String {
                let shown = KIFFMapping.shownText(title)
                return shown.isEmpty ? id : shown
            }
            enum CodingKeys: String, CodingKey { case id, title }
            init(id: String, title: String = "") { self.id = id; self.title = title }
            init(from decoder: Decoder) throws {
                guard let c = try? decoder.container(keyedBy: CodingKeys.self) else { return }
                id = ((try? c.decodeIfPresent(String.self, forKey: .id)) ?? nil) ?? ""
                title = ((try? c.decodeIfPresent(String.self, forKey: .title)) ?? nil) ?? ""
            }
        }

        /// The files picked, read leniently: anything but a list is none, and an entry with no id is no file.
        struct PickedList: Decodable, Equatable {
            var files: [PickedFile] = []
            init(files: [PickedFile] = []) { self.files = files }
            init(from decoder: Decoder) throws {
                files = ((try? decoder.singleValueContainer().decode([PickedFile].self)) ?? []).filter { !$0.id.isEmpty }
            }
        }

        /// A pick the owner made on planque's picker page, waiting for this phone to sign exactly its files: for a new
        /// sign-in, with the confirm; for a change of a connected grant's files (`change`), on its own.
        struct Picking: Decodable, Equatable {
            var files: [PickedFile] = []
            var change = false
            enum CodingKeys: String, CodingKey { case files, change }
            init(files: [PickedFile] = [], change: Bool = false) { self.files = files; self.change = change }
            init(from decoder: Decoder) throws {
                guard let c = try? decoder.container(keyedBy: CodingKeys.self) else { return }
                files = (((try? c.decodeIfPresent([PickedFile].self, forKey: .files)) ?? nil) ?? []).filter { !$0.id.isEmpty }
                change = ((try? c.decodeIfPresent(Bool.self, forKey: .change)) ?? nil) ?? false
            }
        }

        /// It reaches only the files the owner picked, and has some: its row lists them and offers to change them.
        var picksFiles: Bool { !(picked ?? []).isEmpty }
        /// The files picked for this sign-in, waiting to be signed with its confirm; none for any other sign-in.
        var pickedForSignIn: [PickedFile]? {
            guard let picking, !picking.change, !picking.files.isEmpty else { return nil }
            return picking.files
        }
        /// The files a change picked, waiting to be signed on their own.
        var pickedForChange: [PickedFile]? {
            guard let picking, picking.change, !picking.files.isEmpty else { return nil }
            return picking.files
        }
        /// Files as one line, by their titles, in the order planque keeps them.
        static func shownTitles(_ files: [PickedFile]) -> String { files.map(\.shownTitle).joined(separator: ", ") }

        /// The vendor, as the owner knows it: its server's host.
        /// The vendor's name, as planque gives it: what its server calls itself, else its
        /// host (kiff/planque#17). Shown as it is.
        let vendorName: String?
        var vendor: String { vendorName ?? request.server }

        /// A connection's health for people (planque's rows): `state` (`working`, `paused`, `signed_out`,
        /// `unfinished`, `waiting`, `ended`), `ok` only while it works, and `words`, its time in this phone's
        /// zone. Read leniently.
        struct Health: Decodable, Equatable {
            var state = ""
            var ok = false
            var words = ""
            enum CodingKeys: String, CodingKey { case state, ok, words }
            init(state: String = "", ok: Bool = false, words: String = "") { self.state = state; self.ok = ok; self.words = words }
            init(from decoder: Decoder) throws {
                guard let c = try? decoder.container(keyedBy: CodingKeys.self) else { return }
                state = ((try? c.decodeIfPresent(String.self, forKey: .state)) ?? nil) ?? ""
                ok = ((try? c.decodeIfPresent(Bool.self, forKey: .ok)) ?? nil) ?? false
                // planque's words, read through `visible` as every other line drawn from a server: no direction character.
                words = KIFFMapping.shownText(((try? c.decodeIfPresent(String.self, forKey: .words)) ?? nil) ?? "")
            }
        }

        /// One thing the owner can do with a connection that works for it now, as planque offers it:
        /// `sign_in_again` (`approve`: a new sign-in on this same connection; `key`: a new key),
        /// `remove` (`delete`, with `stops`: what stops, for one more ask), `remove_unfinished` (`delete`), `use_another_chrome` (`chrome`).
        struct Action: Decodable, Equatable, Identifiable {
            static let signInAgain = "sign_in_again", remove = "remove", removeUnfinished = "remove_unfinished"
            /// `chrome`: move to another paired Chrome (`PUT …/grants/{grant}/chrome`, signed with the sites for the Chrome chosen).
            static let useAnotherChrome = "use_another_chrome"
            var id = ""
            var words = ""
            var how = ""
            var stops: String?
            enum CodingKeys: String, CodingKey { case id, words, how, stops }
            init(id: String = "", words: String = "", how: String = "", stops: String? = nil) {
                self.id = id; self.words = words; self.how = how; self.stops = stops
            }
            init(from decoder: Decoder) throws {
                guard let c = try? decoder.container(keyedBy: CodingKeys.self) else { return }
                func text(_ k: CodingKeys) -> String { (((try? c.decodeIfPresent(String.self, forKey: k)) ?? nil) ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
                // The button's words through `visible`; `id` and `how` are codes, kept as sent.
                id = text(.id); words = KIFFMapping.visible(text(.words)); how = text(.how)
                let s = KIFFMapping.visible(text(.stops)); stops = KIFFMapping.showsNothing(s) ? nil : s
            }
            /// One this app knows how to take, with its words: anything else isn't drawn.
            var known: Bool {
                guard !words.isEmpty else { return false }
                switch id {
                case Self.signInAgain: return how == "approve" || how == "key"
                case Self.remove, Self.removeUnfinished: return how == "delete"
                case Self.useAnotherChrome: return how == "chrome"
                default: return false
                }
            }
            var removes: Bool { id == Self.remove || id == Self.removeUnfinished }
        }

        /// planque draws this connection's row (its health and actions): the list shows it as sent, and
        /// a tap opens its detail, where its actions are. Without them, the row is the app's as before.
        var rowFromPlanque: Bool { !(health?.words.isEmpty ?? true) && actions != nil }
        /// What a connection's row is called: planque's `title`, else the account it names, else
        /// nil (the row then says the app). Never the provider's id for a managed app, which planque
        /// sends as `account` only to be sent back.
        var name: String? {
            if let t = title.map(KIFFMapping.shownText), !t.isEmpty { return t }
            if request.connector == nil, let a = account.map(KIFFMapping.shownText), !a.isEmpty { return a }
            return nil
        }
        var connected: Bool { status == "connected" || connectedNow }
        /// planque answered connected to this phone's approval, before its list says so
        /// (kiff/tafs#245): never decoded, only set by `marked(connected:)`.
        var connectedNow = false

        /// This grant as planque's answer to an approval left it.
        func marked(connected: Bool) -> Grant {
            var g = self
            g.connectedNow = connected
            return g
        }
        /// Connected first (contract 5): signed in, and planque listed the vendor's tools for
        /// Setup to choose from. Nothing is in KIFF yet.
        var listed: Bool { status == "listed" }
        /// Its vendor signed it out: the owner signs in again, and it's connected only once
        /// planque says so.
        var needsReconnect: Bool { status == "needs_reconnect" }
        /// Reached with a key the owner gives (planque's `api_key`), not a sign-in: it's fixed
        /// with a new key (gap 13).
        var takesKey: Bool { request.kind == "api_key" }
        /// A managed provider's connection, connected: planque can't sign it in again in place
        /// (it can't tell which account a new sign-in at the provider is), so it's disconnected
        /// and connected again instead.
        var signsInThroughProvider: Bool { request.connector != nil && connected && !takesKey }
        /// Approved, and waiting on a sign-in at the vendor that hasn't come back: the owner may
        /// cancel it, which ends the grant, and connect again.
        var waitingSignIn: Bool { status == "approved" && signedIn != true && !connectedNow }
        /// A request nobody answered yet, holding no sign-in: it's cancelled, not removed, since
        /// nothing was connected.
        var pendingRequest: Bool { status == "pending" && !holdsSignIn && !connectedNow }
        /// Ended with Cancel, not Remove access: a sign-in that never came back, or a request
        /// not answered yet.
        var cancellable: Bool { waitingSignIn || pendingRequest }
        /// The signed-out connection in planque's words, which name the cause; before planque sends them, the app's
        /// plain "Signed out · sign in again", true whoever signed it out (not "by {vendor}": a sibling's removal does too).
        var signedOutWords: String {
            shownStatusWords ?? Words.Connect.Status.signedOutPlain
        }
        /// planque's status words as drawn: through `visible` (no direction character), nil when blank.
        var shownStatusWords: String? { Self.shown(statusWords) }
        /// The taf it was made for, by the name planque keeps, as drawn: through `visible`, nil when blank.
        var shownAgentName: String? { Self.shown(agentName) }
        /// A server's words for a row: `visible`, and none when nothing's left. The value itself stays as sent.
        static func shown(_ text: String?) -> String? {
            text.flatMap { KIFFMapping.showsNothing($0) ? nil : KIFFMapping.visible($0) }
        }
        /// A sign-in planque holds that no taf uses yet: the owner can see and end it.
        var holdsSignIn: Bool { listed || (status == "pending" && signedIn == true) }
        /// `heldUntil` as a date: its fraction of a second dropped, which a formatter can't read past milliseconds.
        var heldUntilDate: Date? { heldUntil.flatMap(Self.date) }
        /// When planque last changed it, from its latest event (kiff/tafs#236, item 3).
        var changedAt: Date? { events.compactMap { Self.date($0.at) }.max() }

        static func date(_ raw: String) -> Date? {
            let whole = raw.replacingOccurrences(of: #"\.\d+"#, with: "", options: .regularExpression)
            return ISO8601DateFormatter().date(from: whole)
        }
    }

    /// What a grant's digest covers, as its `digest_v` says. Without one, the request alone (v1). With
    /// `digest_v: 2`, the request with the words the person reads and their language,
    /// `{"lang", "request", "text"}`, so the phone proves the words it shows, in that language, are the
    /// ones signed. Nil for a version this app doesn't know, or a v2 grant without its words or language:
    /// its digest then never matches, and nothing is approved that the person couldn't have read.
    static func digestCovers(_ raw: JCS.Value) -> JCS.Value? {
        guard let request = raw["request"] else { return nil }
        switch raw["digest_v"] {
        case nil:
            return request
        case .number("2")?:
            guard let lang = raw["lang"], lang.string?.isEmpty == false, let text = raw["text"], text.string != nil else { return nil }
            return .object(["lang": lang, "request": request, "text": text])
        default:
            return nil
        }
    }

    /// Every grant for the account, each with its digest checked against what it covers (`digestCovers`).
    /// `readSigner` signs this read alone, leaving `signer` as it is: a refresh that runs
    /// while a Face ID step waits on the vendor's page must not end that step's signer.
    func grants(signedBy readSigner: (@MainActor (Data) throws -> String)? = nil) async throws -> [Grant] {
        // Each grant read on its own, as the Mac's list: one this app can't read is left out, never the whole list with it,
        // so the other cards still read. A planque grant of a newer shape once kept every approval card on "Reading…".
        let data = try await raw("GET", "grants", body: nil, signer: readSigner)
        return try Self.readGrants(data)
    }

    /// The one grant a computer's ask names, in the words of the ask's own digest (`?grant=&digest=`, kiff/planque#1010):
    /// planque's own text for one of the grant's languages, worked out again there, never anything the asker sent. Its
    /// digest is checked here over what came, as every grant's is, and its words' language is kept (`wordsLang`). planque
    /// refuses any other digest (404 `digest_not_this`).
    func grant(_ id: String, digest: String, signedBy readSigner: (@MainActor (Data) throws -> String)? = nil) async throws -> Grant? {
        let path = "grants" + "?grant=\(escaped(id))" + "&digest=\(escaped(digest))"
        let data = try await raw("GET", path, body: nil, signer: readSigner)
        let read = try Self.readGrants(data)
        return read.count == 1 && read[0].id == id ? read[0] : nil
    }

    /// planque's list read whole: each grant with its own entry's digest checked, its profile, and its words' language.
    private static func readGrants(_ data: Data) throws -> [Grant] {
        struct Lenient: Decodable {
            let grant: Grant?
            init(from decoder: Decoder) throws { grant = try? Grant(from: decoder) }
        }
        struct Response: Decodable { let grants: [Lenient] }
        let read = try KIFFClient.decoder.decode(Response.self, from: data).grants
        let unread = read.filter { $0.grant == nil }.count
        if unread > 0 { DriveDiagnostics.shared.error("planque grants not read: \(unread) of \(read.count)") }
        // The request as planque sent it, numbers as written, so the digest is planque's.
        let raws = (try? JCS.parse(data))?["grants"]?.array ?? []
        // Each grant with planque's entry at its own position, never looked up by id: two entries with one id
        // (one request, then another carrying the first's digest) would mark the second as matching from the
        // first's bytes, and approving it would sign what wasn't shown. An id that repeats, or a list of
        // another length, pairs nothing: no grant matches, and nothing is signed.
        // Positions are planque's own, the grants left out included, so each read grant meets its own entry.
        let ids = read.compactMap { $0.grant?.id }
        let paired = raws.count == read.count && Set(ids).count == ids.count
        return read.indices.compactMap { i in
            guard var grant = read[i].grant else { return nil }
            guard paired, raws[i]["id"]?.string == grant.id, let request = raws[i]["request"] else { return grant }
            grant.profile = request["profile"]
            grant.wordsLang = raws[i]["lang"]?.string
            guard let covered = Self.digestCovers(raws[i]), let canonical = try? JCS.canonical(covered) else { return grant }
            let hash = SHA256.hash(data: canonical).map { String(format: "%02x", $0) }.joined()
            grant.digestMatches = hash == grant.digest
            return grant
        }
    }

    struct Approved: Decodable, Equatable {
        let status: String
        /// The vendor's own sign-in page, to open in an `ASWebAuthenticationSession`. None when
        /// planque already holds the sign-in: approving the tools connected them (contract 5).
        let signInURL: URL?
        let expiresAt: String?
        /// With `signed_in` and no sign-in link: planque holds a fresh sign-in and waits for this
        /// phone to confirm it with this one-use code, as a browser's code is; unconfirmed, planque
        /// revokes it at `confirm_by`.
        var confirmCode: String? = nil
        enum CodingKeys: String, CodingKey { case status, signInURL = "sign_in_url", expiresAt = "expires_at", confirmCode = "confirm" }
    }

    /// The approve body: the grant's digest, and for a grant with a profile, the digests of
    /// that profile and of KIFF's words for it. The device signs the body, so
    /// its signature covers both.
    struct ApproveBody: Codable, Equatable {
        struct KIFFProfile: Codable, Equatable {
            let profileSHA256: String
            let wordsSHA256: String
            enum CodingKeys: String, CodingKey { case profileSHA256 = "profile_sha256", wordsSHA256 = "words_sha256" }
        }
        let digest: String
        let kiffProfile: KIFFProfile?
        /// For a grant that uses the owner's own Chrome: this phone's signature over its sites (`tafs-chrome/sites/v1`),
        /// raw r‖s in base64url. planque approves such a grant only with it. Added by the phone, never by tafs cloud.
        var chromeSitesSig: String? = nil
        /// "full" when the owner approves the full scope: `chromeSitesSig` is then the v2 signature over the named sites.
        var chromeScope: String? = nil
        /// A new sign-in's yes only: the hash of the connections it brings back as this phone drew them (`FreshMoves.sha256`),
        /// never planque's own. planque refuses it on any other approve, and one over a list that moved (`fresh_list_changed`).
        var withSHA256: String? = nil
        enum CodingKeys: String, CodingKey { case digest, kiffProfile = "kiff_profile", chromeSitesSig = "chrome_sites_sig", chromeScope = "chrome_scope",
                                                  withSHA256 = "with_sha256" }
    }

    /// The body that approves `grant` as shown. Refused when the digest isn't the hash of the
    /// request the owner was shown, and for a grant with a profile, until KIFF's words for
    /// exactly that profile were read and checked.
    static func approveBody(_ grant: Grant, words: ProfileWords?) throws -> ApproveBody {
        guard grant.digestMatches else { throw PlanqueError.digestMismatch }
        guard let profile = grant.profile else { return ApproveBody(digest: grant.digest, kiffProfile: nil) }
        guard let words else { throw PlanqueError.wordsUnread }
        guard try ProfileWords.digest(profile) == words.profileSHA256 else { throw ProfileWords.Failure.otherProfile }
        return ApproveBody(digest: grant.digest, kiffProfile: .init(profileSHA256: words.profileSHA256, wordsSHA256: words.wordsSHA256))
    }

    /// The body that gives an API-key grant its key: the grant's digest, the key's SHA-256 and,
    /// with a profile, both its digests. The device signs it, so the signature covers which key;
    /// the key itself goes in a header, never in what's signed or logged.
    struct KeyBody: Encodable, Equatable {
        let digest: String
        let keySHA256: String
        let kiffProfile: ApproveBody.KIFFProfile?
        enum CodingKeys: String, CodingKey { case digest, keySHA256 = "key_sha256", kiffProfile = "kiff_profile" }
    }

    /// The header planque reads a grant's key from.
    static let keyHeader = "Planque-Vendor-Key"

    /// Gives an API-key grant its key, as shown, with the same checks as approving.
    func giveKey(_ grant: Grant, key: String, words: ProfileWords? = nil) async throws -> Grant {
        let approved = try Self.approveBody(grant, words: words)
        let key = key.trimmingCharacters(in: .whitespacesAndNewlines)
        let sum = SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
        let body = try JSONEncoder().encode(KeyBody(digest: approved.digest, keySHA256: sum, kiffProfile: approved.kiffProfile))
        let data = try await raw("POST", "grants/\(escaped(grant.id))/key", body: body, headers: [Self.keyHeader: key])
        return try KIFFClient.decoder.decode(Grant.self, from: data)
    }

    /// A key request built in full before it's signed, so its message can be signed together
    /// with another request's (`RequestsTogether`): its body's exact bytes, the key for its
    /// header, its `signed_at`, and the `planque.request.v1` message planque rebuilds from them.
    struct PreparedKey: Equatable {
        let path: String
        let body: Data
        let key: String
        let signedAt: String
        let message: Data
    }

    /// `giveKey`, built to be signed together with another request: nothing is sent yet.
    func prepareKey(_ grant: Grant, key: String, words: ProfileWords? = nil, signedAt: String) throws -> PreparedKey {
        guard let tenant else { throw PlanqueError.notSigning }
        let approved = try Self.approveBody(grant, words: words)
        let key = key.trimmingCharacters(in: .whitespacesAndNewlines)
        let sum = SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
        let body = try JSONEncoder().encode(KeyBody(digest: approved.digest, keySHA256: sum, kiffProfile: approved.kiffProfile))
        let path = "grants/\(escaped(grant.id))/key"
        return PreparedKey(path: path, body: body, key: key, signedAt: signedAt,
                           message: try preparedMessage(tenant: tenant, path: path, body: body, signedAt: signedAt))
    }

    /// The `planque.request.v1` message of a POST to `path`, as planque rebuilds it: the path as
    /// sent, percent-encoded, over the exact body.
    private func preparedMessage(tenant: String, path: String, body: Data, signedAt: String) throws -> Data {
        guard let url = URL(string: "v1/accounts/\(escaped(tenant))/\(path)", relativeTo: baseURL) else {
            throw PlanqueError.server(status: 0, message: Words.Error.badPath)
        }
        let uri = url.path(percentEncoded: true) + (url.query(percentEncoded: true).map { "?" + $0 } ?? "")
        return Self.message(base: baseURL, tenant: tenant, method: "POST", uri: uri, body: body, signedAt: signedAt)
    }

    /// An approve built in full before it's signed, so its message can be signed together with
    /// another request's (`RequestsTogether`): its body's exact bytes, its `signed_at`, and the
    /// message planque rebuilds from them.
    struct PreparedApprove: Equatable {
        let path: String
        let body: Data
        let signedAt: String
        let message: Data
    }

    /// `approve`, built to be signed together with another request: nothing is sent yet.
    func prepareApprove(grantID: String, body: ApproveBody, signedAt: String) throws -> PreparedApprove {
        guard let tenant else { throw PlanqueError.notSigning }
        let bytes = try JSONEncoder().encode(body)
        let path = "grants/\(escaped(grantID))/approve"
        return PreparedApprove(path: path, body: bytes, signedAt: signedAt,
                               message: try preparedMessage(tenant: tenant, path: path, body: bytes, signedAt: signedAt))
    }

    /// Sends a prepared approve under a signature made over it and another request
    /// (`kiff.requests.v1`): `with` is the other request's hash.
    func approve(_ prepared: PreparedApprove, signature: String, with other: String) async throws -> Approved {
        let data = try await raw("POST", prepared.path, body: prepared.body,
                                 together: (signedAt: prepared.signedAt, signature: signature, with: other))
        return try KIFFClient.decoder.decode(Approved.self, from: data)
    }

    /// Sends a prepared key request under a signature made over it and another request
    /// (`kiff.requests.v1`): `with` is the other request's hash.
    func giveKey(_ prepared: PreparedKey, signature: String, with other: String) async throws -> Grant {
        let data = try await raw("POST", prepared.path, body: prepared.body, headers: [Self.keyHeader: prepared.key],
                                 together: (signedAt: prepared.signedAt, signature: signature, with: other))
        return try KIFFClient.decoder.decode(Grant.self, from: data)
    }

    /// A grant's approve as a computer's ask names it (3.1), in JCS bytes: `{"digest"}`, and for a grant with a profile
    /// `kiff_profile` with the profile's own hash alone (`profile_sha256`). KIFF's words for the profile are this phone's
    /// to read, as its own approval card reads them, and sign (`approveAsked`); KIFF closes the ask only on a signed approve with the same
    /// grant digest and profile hash. Nothing for a grant whose digest doesn't match, nor for one that uses the owner's own
    /// Chrome: its approve carries this phone's signature over its sites (`chromeSitesSig`), which an ask never carries, so
    /// it's approved on the phone's own card, as Android's.
    static func askedApproveBody(_ grant: Grant) throws -> Data {
        struct Asked: Encodable {
            struct Profile: Encodable {
                let profileSHA256: String
                enum CodingKeys: String, CodingKey { case profileSHA256 = "profile_sha256" }
            }
            let digest: String
            let kiffProfile: Profile?
            enum CodingKeys: String, CodingKey { case digest, kiffProfile = "kiff_profile" }
        }
        guard grant.digestMatches else { throw PlanqueError.digestMismatch }
        guard grant.request.browser?.driver != "extension" else { throw NotAsked() }
        let profile = try grant.profile.map { Asked.Profile(profileSHA256: try ProfileWords.digest($0)) }
        return try JCS.canonical(try JSONEncoder().encode(Asked(digest: grant.digest, kiffProfile: profile)))
    }

    /// A grant a computer's ask never names (`askedApproveBody`): only ever read with `try?`, so it's never shown.
    struct NotAsked: Error {}

    /// Approves `grant` for a computer's ask (3.1): this phone's own full approve body (with KIFF's words for a profile, as
    /// shown here), in JCS bytes, naming the ask (`Kiff-Ask`), so planque has KIFF close that ask when it checks the
    /// signature. Signed with the approval key, never in a window. With `withSHA256`, the hash of the list this phone drew
    /// for a new sign-in the computer asked for, it goes as that new sign-in (`connect-fresh`), its body the approve's with
    /// the hash, as Android's `approveAsked`.
    func approveAsked(_ grant: Grant, ask: String, words: ProfileWords? = nil, withSHA256: String? = nil) async throws -> Approved {
        let fields = withSHA256 == nil ? try Self.approveBody(grant, words: words) : try Self.freshBody(grant, words: words, withSHA256: withSHA256)
        let body = try JCS.canonical(try JSONEncoder().encode(fields))
        let step = withSHA256 == nil ? "approve" : "connect-fresh"
        let data = try await raw("POST", "grants/\(escaped(grant.id))/\(step)", body: body, headers: [Asks.header: ask])
        return try KIFFClient.decoder.decode(Approved.self, from: data)
    }

    /// Approves `grant` as shown, with KIFF's words for its profile when it has one.
    func approve(_ grant: Grant, words: ProfileWords? = nil) async throws -> Approved {
        try await send("POST", "grants/\(escaped(grant.id))/approve", body: try Self.approveBody(grant, words: words))
    }

    /// A new sign-in for a signed-out connection planque can't sign in again on its old account (`reconnect: fresh`):
    /// the first step in place of approve, with the same body, signer and answer. Its confirm brings back every
    /// connection signed out on that account (`grants`).
    func connectFresh(_ grant: Grant, words: ProfileWords? = nil, withSHA256: String? = nil) async throws -> Approved {
        try await send("POST", "grants/\(escaped(grant.id))/connect-fresh", body: try Self.freshBody(grant, words: words, withSHA256: withSHA256))
    }

    /// The yes over the account a held new sign-in landed on (`connect-landed`): the grant's digest, KIFF's words for its
    /// profile as shown, and `landedSHA256`, this phone's own hash of the account, mode and list it drew
    /// (`FreshLandedView.drawable`), never planque's. planque takes these three alone, and moves nothing when what it works out
    /// now isn't what the yes names.
    func connectLanded(_ grant: Grant, words: ProfileWords? = nil, landedSHA256: String) async throws -> Approved {
        try await send("POST", "grants/\(escaped(grant.id))/connect-landed", body: try Self.landedBody(grant, words: words, landedSHA256: landedSHA256))
    }

    /// The landed yes for a computer's ask (`connect-landed`), naming the ask (`Kiff-Ask`) so KIFF closes it when it checks
    /// the signature: this phone's own body, with its own hash of what it drew. Signed with the approval key, never in a window.
    func connectLandedAsked(_ grant: Grant, ask: String, words: ProfileWords? = nil, landedSHA256: String) async throws -> Approved {
        let body = try JCS.canonical(try JSONEncoder().encode(try Self.landedBody(grant, words: words, landedSHA256: landedSHA256)))
        let data = try await raw("POST", "grants/\(escaped(grant.id))/connect-landed", body: body, headers: [Asks.header: ask])
        return try KIFFClient.decoder.decode(Approved.self, from: data)
    }

    /// The body of `connectLanded`: the approve body's digest and profile, with the landed hash, and nothing else.
    struct LandedBody: Encodable, Equatable {
        let digest: String
        let kiffProfile: ApproveBody.KIFFProfile?
        let landedSHA256: String
        enum CodingKeys: String, CodingKey { case digest, kiffProfile = "kiff_profile", landedSHA256 = "landed_sha256" }
    }

    static func landedBody(_ grant: Grant, words: ProfileWords?, landedSHA256: String) throws -> LandedBody {
        let approve = try approveBody(grant, words: words)
        return LandedBody(digest: approve.digest, kiffProfile: approve.kiffProfile, landedSHA256: landedSHA256)
    }

    /// A new sign-in's approve body: the approve body, with the hash of the list this phone drew.
    static func freshBody(_ grant: Grant, words: ProfileWords?, withSHA256: String?) throws -> ApproveBody {
        var body = try approveBody(grant, words: words)
        body.withSHA256 = withSHA256
        return body
    }

    /// One grant read alone (`GET …/grants/{id}`), with this device's session: what the list doesn't carry, a new sign-in's
    /// `fresh_moves` among it. Checked as one entry of the list is, its digest over the entry as sent. Nil when the answer
    /// isn't that grant.
    func grantAlone(_ id: String, signedBy signer: (@MainActor (Data) throws -> String)? = nil) async throws -> Grant? {
        let one = try await raw("GET", "grants/\(escaped(id))", body: nil, signer: signer)
        var wrapped = Data(#"{"grants":["#.utf8)
        wrapped.append(one)
        wrapped.append(Data("]}".utf8))
        let read = try Self.readGrants(wrapped)
        return read.count == 1 && read[0].id == id ? read[0] : nil
    }

    /// The approve of planque's re-ask of Setup's reads: its digest and, where the person said a tool only reads, the
    /// kinds and each Card's `kinds_said` from KIFF's preview for exactly them (they go together: planque and KIFF refuse
    /// one without the other), in sorted keys, and nothing else.
    nonisolated static func reaskBody(digest: String, kinds: KIFFClient.KindPicks?) -> Data {
        var fields: [String: Any] = ["digest": digest]
        if let kinds, !kinds.kinds.isEmpty, !kinds.kindsSaid.isEmpty {
            fields["kinds"] = kinds.kinds
            fields["kinds_said"] = kinds.kindsSaid
        }
        return (try? JSONSerialization.data(withJSONObject: fields, options: [.sortedKeys, .withoutEscapingSlashes])) ?? Data()
    }

    /// Approves planque's re-ask of `grant`'s Setup reads, signed by `approvalKey`, the approval key behind Face ID, as a
    /// `planque.request.v1`, with or without picks: a tap in a window doesn't count for a re-ask, nor does the device's
    /// signing key. With no approval key nothing is sent, and kinds with no `kinds_said` are never sent.
    func approveReask(grantID: String, digest: String, kinds: KIFFClient.KindPicks?,
                      approvalKey: (@MainActor (Data) throws -> String)?) async throws -> Approved {
        let picked = !(kinds?.kinds.isEmpty ?? true)
        if picked, kinds?.kindsSaid.isEmpty ?? true { throw PlanqueError.notSigning }
        guard let approvalKey else { throw PlanqueError.notSigning }
        let data = try await raw("POST", "grants/\(escaped(grantID))/approve", body: Self.reaskBody(digest: digest, kinds: kinds),
                                 signer: approvalKey)
        return try KIFFClient.decoder.decode(Approved.self, from: data)
    }

    /// Approves `grantID` with the body tafs cloud built for it (kiff/tafs#413): sent as it is,
    /// signed by this device. The phone checks nothing of it; tafs cloud read the grant and decided.
    func approve(grantID: String, body: ApproveBody) async throws -> Approved {
        try await send("POST", "grants/\(escaped(grantID))/approve", body: body)
    }

    /// Confirms the vendor sign-in with the code it handed back to the app. Only the phone
    /// that approved can, within planque's sign-in window (60 minutes); then planque registers the tools in KIFF.
    ///
    /// For an app that reaches only the files the owner picks, `picked` is the ids of the files picked for this sign-in,
    /// as planque's list holds them (`pickedForSignIn`), signed with the code: planque connects only with exactly those.
    /// For any other app it's left out.
    func confirm(grantID: String, code: String, picked: [String]? = nil) async throws -> Grant {
        struct Body: Encodable {
            let confirm: String
            let picked: [String]?
        }
        let picked = picked?.isEmpty == false ? picked : nil
        return try await send("POST", "grants/\(escaped(grantID))/confirm", body: Body(confirm: code, picked: picked))
    }

    /// Asks planque for its picker page, to change which files a connected grant reaches: a link to planque's own page
    /// (`/oauth/pick`), with its one-use key in the fragment. Nothing changes until the files picked there are signed
    /// (`setPicked`). A link anywhere else is refused, never opened.
    func askPicking(grantID: String) async throws -> URL {
        struct Answer: Decodable {
            let pickURL: String
            enum CodingKeys: String, CodingKey { case pickURL = "pick_url" }
        }
        let answer: Answer = try await send("POST", "grants/\(escaped(grantID))/picking", body: [String: String]())
        guard let url = URL(string: answer.pickURL), ownsPickLink(url) else { throw PlanqueError.server(status: 502, message: Words.Connect.Picked.notOpened) }
        return url
    }

    /// Coach step 4b: a link to watch the runs of a grant in planque's hosted browser, good for 15 minutes, signed by this
    /// device (planque answers only the grant's owner). Asking again ends the link asked for before. A link anywhere but
    /// planque's own `/browser/watch/{token}` is refused, never read.
    func startRunWatch(grantID: String) async throws -> URL {
        struct Answer: Decodable { let watch: String }
        let answer: Answer = try await send("POST", "grants/\(escaped(grantID))/watch", body: [String: String]())
        guard let url = URL(string: answer.watch), ownsRunWatchLink(url) else { throw PlanqueError.server(status: 502, message: Words.Error.down) }
        return url
    }

    /// planque's own watch link: its scheme and host, the path `/browser/watch/{token}`, no query.
    func ownsRunWatchLink(_ url: URL) -> Bool {
        let parts = url.pathComponents
        return url.scheme == baseURL.scheme && url.host == baseURL.host && url.port == baseURL.port && url.query == nil
            && url.fragment == nil && parts.count == 4 && parts[1] == "browser" && parts[2] == "watch" && !parts[3].isEmpty
    }

    /// What a watch's poll answers (`GET {link}/frame`): the picture of the page the run's latest step ended on, with
    /// every password, card and code field and every other site's frame covered; why it's withheld; nothing running now;
    /// or the link is no longer good. planque's step words are drawn as sent.
    enum RunWatchFrame: Equatable {
        case picture(Data, step: String, at: Date?)
        /// `look_payment` for a page that takes a payment, else the worker's reason (`look_uncovered`…).
        case held(why: String, step: String?)
        case idle
        case ended

        /// The most a picture may weigh: planque sends none over 300 KB.
        static let largest = 300 * 1024

        /// planque's answer, or nil when it isn't one of these: a picture that isn't a JPEG is never shown, and one too big
        /// is held (`look_too_big`), so the watch goes on to the next step's.
        static func read(status: Int, contentType: String?, step: String?, at: String?, body: Data) -> RunWatchFrame? {
            if status == 404 { return .ended }
            guard status == 200 else { return nil }
            if contentType?.lowercased().hasPrefix("image/jpeg") == true {
                guard body.count >= 3, body.prefix(2) == Data([0xFF, 0xD8]) else { return nil }
                let words = step.flatMap { Data(base64Encoded: $0) }.flatMap { String(data: $0, encoding: .utf8) } ?? ""
                guard body.count <= largest else { return .held(why: "look_too_big", step: words.isEmpty ? nil : words) }
                return .picture(body, step: words, at: at.flatMap { ISO8601DateFormatter().date(from: $0) })
            }
            struct Raw: Decodable { let held: String?; let step: String?; let idle: Bool?; let ended: Bool? }
            guard let raw = try? JSONDecoder().decode(Raw.self, from: body) else { return nil }
            if raw.ended == true { return .ended }
            if let why = raw.held { return .held(why: why, step: raw.step) }
            if raw.idle == true { return .idle }
            return nil
        }
    }

    /// One poll of a watch link from `startRunWatch`. Not signed: the link's token is the proof, and it's good only while
    /// it's the grant's latest. Never cached.
    func runWatchFrame(_ link: URL) async throws -> RunWatchFrame {
        guard ownsRunWatchLink(link) else { return .ended }
        var request = URLRequest(url: link.appendingPathComponent("frame"), cachePolicy: .reloadIgnoringLocalAndRemoteCacheData)
        request.setValue("tafs-ios", forHTTPHeaderField: "User-Agent")
        let (data, response) = try await session.data(for: request)
        let http = response as? HTTPURLResponse
        guard let frame = RunWatchFrame.read(status: http?.statusCode ?? 0, contentType: http?.value(forHTTPHeaderField: "Content-Type"),
                                             step: http?.value(forHTTPHeaderField: "Watch-Step"),
                                             at: http?.value(forHTTPHeaderField: "Watch-At"), body: data) else {
            throw PlanqueError.server(status: http?.statusCode ?? 0, message: Words.Error.down)
        }
        return frame
    }

    /// planque's own picker page: its scheme and host, the path `/oauth/pick`, no query.
    func ownsPickLink(_ url: URL) -> Bool {
        url.scheme == baseURL.scheme && url.host == baseURL.host && url.port == baseURL.port && url.path == "/oauth/pick" && url.query == nil
    }

    /// Signs exactly the files a change picked (`pickedForChange`), which then replace the grant's.
    func setPicked(grantID: String, picked: [String]) async throws -> Grant {
        try await send("POST", "grants/\(escaped(grantID))/picked", body: ["picked": picked])
    }

    /// A Slack channel a Slack bot connection can see: setup metadata, never a message.
    struct Channel: Decodable, Equatable, Identifiable, Hashable {
        let id: String
        var name = ""
        var isPrivate = false
        enum CodingKeys: String, CodingKey { case id, name, isPrivate = "private" }
        init(id: String, name: String = "", isPrivate: Bool = false) { self.id = id; self.name = name; self.isPrivate = isPrivate }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
            isPrivate = try c.decodeIfPresent(Bool.self, forKey: .isPrivate) ?? false
        }
    }

    /// The channels a Slack bot connection can see, read through its own list-channels action.
    func channels(grantID: String, signedBy readSigner: (@MainActor (Data) throws -> String)? = nil) async throws -> [Channel] {
        struct Response: Decodable { let channels: [Channel] }
        let data = try await raw("GET", "grants/\(escaped(grantID))/channels", body: nil, signer: readSigner)
        return try KIFFClient.decoder.decode(Response.self, from: data).channels
    }

    /// The trigger a Slack door needs: planque subscribes these channels of the connection's
    /// account to its message event, the request signed by this phone. Its id comes back.
    static let slackMessageTrigger = "SLACKBOT_CHANNEL_MESSAGE_RECEIVED"

    func subscribe(grantID: String, account: String, slug: String, channels: [String]) async throws -> String {
        struct Body: Encodable { let account: String; let slug: String; let channels: [String] }
        struct Response: Decodable {
            var trigger: String?
            var id: String?
        }
        let r: Response = try await send("POST", "grants/\(escaped(grantID))/triggers", body: Body(account: account, slug: slug, channels: channels))
        guard let id = r.id ?? r.trigger else { throw PlanqueError.server(status: 502, message: Words.Setup.Knob.noSubscription) }
        return id
    }

    /// Any app event: the server-supplied filters go in the same signed request as its
    /// account and event. No device-specific filters or defaults are added.
    func subscribe(grantID: String, account: String, slug: String, config: [String: JSONValue],
                   signedBy: (@MainActor (Data) throws -> String)? = nil) async throws -> String {
        struct Response: Decodable { let id: String?; let trigger: String? }
        let body = try Self.subscribeEventBody(account: account, slug: slug, config: config)
        let data = try await raw("POST", "grants/\(escaped(grantID))/triggers", body: body, signer: signedBy)
        let response = try KIFFClient.decoder.decode(Response.self, from: data)
        guard let id = response.id ?? response.trigger, !id.isEmpty else {
            throw PlanqueError.server(status: 502, message: Words.Setup.Knob.noSubscription)
        }
        return id
    }

    /// planque's app-event subscribe body (`{account, slug, config}`), encoded once, so the hash signed is the hash of
    /// what's sent: the server's filters as they are, with no filter or default of this phone's.
    static func subscribeEventBody(account: String, slug: String, config: [String: JSONValue]) throws -> Data {
        struct Body: Encodable { let account: String; let slug: String; let config: [String: JSONValue] }
        return try JSONEncoder().encode(Body(account: account, slug: slug, config: config))
    }

    /// planque's own message for subscribing `grantID` with `body` at `signedAt` (`planque.request.v1`), whose SHA-256
    /// goes into `kiff.requests.v1` beside an install's: the install carries the subscription, and tafs cloud forwards it
    /// as signed, so this phone doesn't call planque for it.
    func subscribeEventMessage(grantID: String, body: Data, signedAt: String) throws -> Data {
        guard let tenant else { throw PlanqueError.notSigning }
        return try preparedMessage(tenant: tenant, path: "grants/\(escaped(grantID))/triggers", body: body, signedAt: signedAt)
    }

    /// planque's header for a request signed together with another and carried by tafs cloud
    /// (`Planque-Subscribe-Signature`): the approval key's one signature over both hashes, the other request's hash, and
    /// this device's id, as a request signed together here sends it.
    func togetherHeader(signedAt: String, signature: String, with other: String) async throws -> String {
        guard tenant != nil else { throw PlanqueError.notSigning }
        if deviceID == nil, let load = deviceLoader { deviceID = await load() }
        guard let device = deviceID else { throw PlanqueError.noDevice }
        return "\(RequestsTogether.header(signedAt: signedAt, signature: signature, with: other)),d=\(device)"
    }

    /// Stops a trigger: planque turns its delivery off, then removes it upstream.
    func unsubscribe(grantID: String, trigger: String) async throws {
        _ = try await raw("DELETE", "grants/\(escaped(grantID))/triggers/\(escaped(trigger))", body: nil)
    }

    /// Ends a sign-in the owner cancelled on the vendor's page (kiff/planque#604): every link planque gave for it is
    /// refused from then on, a sign-in nobody confirmed is revoked at the vendor, and a connected grant keeps its
    /// connection. Signed by the device key alone with an empty object (`v1`, as a disconnect outside a step): never
    /// with an approval window's id, even when the owner cancels in the middle of a windowed step, since passing the
    /// signer keeps `raw` from using the window.
    func cancelSignIn(grantID: String) async throws {
        _ = try await raw("POST", "grants/\(escaped(grantID))/sign-in/cancel", body: Data("{}".utf8), signer: signer)
    }

    /// Removes the grant's tools from KIFF and revokes its token at the vendor.
    func disconnect(grantID: String) async throws -> Grant {
        try await send("DELETE", "grants/\(escaped(grantID))", body: Optional<[String: String]>.none)
    }

    /// Erases the account in planque (kiff/tafs#185): every connection disconnected, its vendor
    /// sign-ins revoked, and the enrolment forgotten. Asked again once nothing is kept, planque
    /// answers 204 (kiff/planque#45), which is done too.
    func eraseAccount() async throws {
        _ = try await raw("DELETE", "", body: nil)
    }

    /// What a finished vendor sign-in hands back: `tafs://planque/signed-in?tenant&grant&confirm`.
    struct SignedIn: Equatable {
        let tenant: String
        let grant: String
        let code: String
    }

    static func signedIn(from url: URL) -> SignedIn? {
        guard url.scheme == "tafs", url.host == "planque", url.path == "/signed-in",
              let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems else { return nil }
        func value(_ name: String) -> String? { items.first { $0.name == name }?.value.flatMap { $0.isEmpty ? nil : $0 } }
        guard let tenant = value("tenant"), let grant = value("grant"), let code = value("confirm") else { return nil }
        return SignedIn(tenant: tenant, grant: grant, code: code)
    }

    /// The device signs its own read; the cloud only forwards this proof.
    func grantsReadProof(signedBy sign: @MainActor (Data) throws -> String) async throws -> String {
        guard let tenant else { throw PlanqueError.notSigning }
        return try await readProof("/v1/accounts/\(escaped(tenant))/grants", signedBy: sign)
    }

    /// Download my data's proofs for planque's own export reads, signed by the device key, which tafs cloud passes on
    /// once: the person's own (`export/mine`), and the account's (`export`) only for an admin (KIFF's `account.export`).
    func exportProofs(account: Bool, signedBy sign: @MainActor (Data) throws -> String) async throws -> (mine: String, account: String?) {
        guard let tenant else { throw PlanqueError.notSigning }
        let base = "/v1/accounts/\(escaped(tenant))/export"
        let mine = try await readProof(base + "/mine", signedBy: sign)
        return (mine, account ? try await readProof(base, signedBy: sign) : nil)
    }

    /// A `Planque-Device-Signature` value for one GET this device makes, over planque's own request message.
    private func readProof(_ path: String, signedBy sign: @MainActor (Data) throws -> String) async throws -> String {
        guard let tenant else { throw PlanqueError.notSigning }
        if deviceID == nil, let load = deviceLoader { deviceID = await load() }
        guard let device = deviceID else { throw PlanqueError.noDevice }
        let at = SigningTime.next()
        let bytes = Self.message(base: baseURL, tenant: tenant, method: "GET", uri: path, body: Data(), signedAt: at)
        return "t=\(at),v1=\(try sign(bytes)),d=\(device)"
    }

    // MARK: Transport

    /// planque's refusal: its reason (`error`, for the code) and its line for the person (`words`), each
    /// only when it's a line of text. Read leniently: a body of another shape says neither.
    nonisolated static func refusal(_ data: Data) -> (error: String?, words: String?) {
        guard let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return (nil, nil) }
        func line(_ key: String) -> String? {
            guard let s = (object[key] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty else { return nil }
            return s
        }
        return (line("error"), line("words"))
    }

    /// planque's code for a connect that ended failed (planque#329).
    nonisolated static let connectFailed = "connect_failed"

    /// planque's codes whose `error` is shown as planque says it, from before planque sent `words`: a vendor refusing
    /// planque's client (`502 vendor_refused_client`) says whose it is ("… doesn't allow tafs to sign in yet"), which no
    /// line of the app's own can. As Android's `ErrorWords.PLANQUE_WORDED`.
    nonisolated static let wordedCodes: Set<String> = ["vendor_refused_client"]

    /// planque's machine-readable `code` on a refusal, when it sends one as text.
    nonisolated static func refusalCode(_ data: Data) -> String? {
        ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["code"] as? String
    }

    // MARK: Chrome (docs/chrome.md, "Pairing")

    /// A Chrome paired to the account, as planque lists it: the name the owner gave it, and the browser and system its
    /// extension reported.
    struct Chrome: Decodable, Equatable, Identifiable {
        let id: String
        /// As paired and signed: kept as sent, since a re-pairing's signature names it.
        let name: String
        /// `name` as drawn: through `visible`, so no direction character reaches a menu or a row.
        var shownName: String { KIFFMapping.visible(name) }
        var browser: String?
        var os: String?
        var pairedAt: Date?
        /// The extension's id for its Chrome profile, kept across key changes: how a re-pairing finds the Chrome it replaces.
        var profileID: String?
        /// The browser connections that run in this Chrome, as planque lists them ("Your Chrome" 3 and 4): live ones only (asked
        /// for or approved, never ended or failed), named by their taf. nil from a planque that doesn't list them yet.
        var connections: [Connection]?
        struct Connection: Decodable, Equatable {
            let grant: String
            var name = ""
            var sites: [String] = []
            enum CodingKeys: String, CodingKey { case grant, name, sites }
            init(grant: String, name: String = "", sites: [String] = []) { self.grant = grant; self.name = name; self.sites = sites }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                grant = try c.decode(String.self, forKey: .grant)
                name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
                sites = try c.decodeIfPresent([String].self, forKey: .sites) ?? []
            }
        }
        /// The re-pairing that carried connections here, as the phone signed it (`paired_with`): what vouches for those connections'
        /// sites, which keep no signature of their own. Read leniently: one that is malformed is none, never a broken list.
        var pairedWith: PairedWith?
        /// The SHA-256 of this Chrome's key in lowercase hex, when planque lists it (`key_sha256`): what a vouching pairing must name.
        var keySHA256: String?
        struct PairedWith: Decodable, Equatable {
            struct Body: Decodable, Equatable {
                let pairing: String
                let chromeKeySHA256: String
                let name: String
                let phoneKey: String
                let phoneProof: String
                let carried: [ChromePairing.Carried]
                enum CodingKeys: String, CodingKey { case pairing, chromeKeySHA256 = "chrome_key_sha256", name, phoneKey = "phone_key", phoneProof = "phone_proof", carried }
            }
            let body: Body
            let phoneSig: String
            /// The one-fingerprint form: the three fields travel together, or none.
            var tenant: String?
            var signedAt: String?
            var kiffRequestSHA256: String?
            enum CodingKeys: String, CodingKey { case body, phoneSig = "phone_sig", tenant, signedAt = "signed_at", kiffRequestSHA256 = "kiff_request_sha256" }
        }
        enum CodingKeys: String, CodingKey { case id = "chrome_id", name, browser, os, pairedAt = "paired_at", profileID = "profile_id", connections, pairedWith = "paired_with", keySHA256 = "key_sha256" }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            name = try c.decode(String.self, forKey: .name)
            browser = try? c.decodeIfPresent(String.self, forKey: .browser)
            os = try? c.decodeIfPresent(String.self, forKey: .os)
            pairedAt = try? c.decodeIfPresent(Date.self, forKey: .pairedAt)
            profileID = try? c.decodeIfPresent(String.self, forKey: .profileID)
            connections = (try? c.decodeIfPresent([Connection].self, forKey: .connections)) ?? nil
            pairedWith = (try? c.decodeIfPresent(PairedWith.self, forKey: .pairedWith)) ?? nil
            keySHA256 = (try? c.decodeIfPresent(String.self, forKey: .keySHA256)) ?? nil
        }
    }

    /// A pairing this phone opened: its id, and the four characters of the code planque looks it up by.
    struct ChromePairingOpened: Decodable, Equatable {
        let pairing: String
        let lookup: String
    }

    /// What an extension sent for a pairing: its key (SPKI DER, base64url), what it says it is, and its proof under the
    /// code's secret.
    struct ChromeOffer: Equatable {
        let key: String
        var version = ""
        var browser = ""
        var os = ""
        let proof: String
        /// The extension's KIFF device offer (`kiff.pair.v1`, view-only), as its text: the proof covers it.
        var kiffOffer = ""
        /// The id the extension keeps for its Chrome profile, as planque relays it: a hint for which Chrome this one replaces
        /// ("Your Chrome" 1), never trusted for more.
        var profileID = ""
        /// The extension checks one Face ID's signature over the pairing and its KIFF device together (`one_touch`, "Your
        /// Chrome" 5), with its proof of that under the code's secret. The phone uses it only when the proof holds
        /// (`ChromePairing.oneTouchProofHolds`); without it, it signs twice, as an older extension expects.
        var oneTouch = false
        var oneTouchProof = ""
    }

    /// A pairing as planque has it: `waiting_for_chrome`, then `waiting_for_phone` once an extension sent its key (the
    /// offer), then `confirmed`. An expired one is 404.
    struct ChromePairingState: Decodable, Equatable {
        let status: String
        var offer: ChromeOffer?
        enum CodingKeys: String, CodingKey {
            case status, key, proof, version, browser, os, kiffOffer = "kiff_offer", profileID = "profile_id"
            case oneTouch = "one_touch", oneTouchProof = "one_touch_proof"
        }
        init(status: String, offer: ChromeOffer? = nil) { self.status = status; self.offer = offer }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            status = try c.decode(String.self, forKey: .status)
            if let key = try c.decodeIfPresent(String.self, forKey: .key), let proof = try c.decodeIfPresent(String.self, forKey: .proof) {
                offer = ChromeOffer(key: key, version: (try? c.decodeIfPresent(String.self, forKey: .version)) ?? "",
                                    browser: (try? c.decodeIfPresent(String.self, forKey: .browser)) ?? "",
                                    os: (try? c.decodeIfPresent(String.self, forKey: .os)) ?? "", proof: proof,
                                    kiffOffer: (try? c.decodeIfPresent(String.self, forKey: .kiffOffer)) ?? "",
                                    profileID: (try? c.decodeIfPresent(String.self, forKey: .profileID)) ?? "",
                                    // Only a JSON true: a string or anything else is no flag.
                                    oneTouch: (try? c.decodeIfPresent(Bool.self, forKey: .oneTouch)) == true,
                                    oneTouchProof: (try? c.decodeIfPresent(String.self, forKey: .oneTouchProof)) ?? "")
            }
        }
    }

    /// The Chromes paired to the account. planque answers 404 while it doesn't offer them, and the app then shows nothing.
    func chromes() async throws -> [Chrome] {
        struct List: Decodable { let chromes: [Chrome] }
        let list: List = try await send("GET", "chromes", body: Optional<[String: String]>.none)
        return list.chromes
    }

    /// The picture a Chrome kept just before a taf's step acted, or planque's hosted browser after a step that acted
    /// (docs/chrome.md, "Screenshots of a run's acts"): the step's id, when it was taken, and the bytes, whose hash is checked
    /// against planque's before they're shown. A paired Chrome's picture is a WebP; the hosted browser's says so
    /// (`hosted: true`, `type: "image/jpeg"`) and is a JPEG. Each is only what it says, never taken for the other.
    struct ChromeScreenshot: Equatable {
        let step: String
        let takenAt: Date
        let image: Data
        /// The hosted browser's picture (a JPEG), not a paired Chrome's (a WebP).
        var hosted = false

        /// What planque says the hosted browser's picture is.
        static let hostedType = "image/jpeg"

        /// The most a picture may weigh: planque keeps none over 120 KB.
        static let largest = 120 * 1024

        /// planque's answer for `step`, or nil when it isn't a picture to show: not the shape, not the step asked for (a misrouted
        /// answer is never shown under another step), not base64url, too big, not what it says it is (a WebP, or a hosted JPEG
        /// marked `type: "image/jpeg"`), or bytes whose SHA-256 isn't the one planque kept.
        static func read(_ data: Data, step asked: String) -> ChromeScreenshot? {
            struct Raw: Decodable {
                let step: String; let taken_at: String; let sha256: String; let image: String
                let hosted: Bool?; let type: String?
            }
            guard let raw = try? JSONDecoder().decode(Raw.self, from: data), raw.step == asked,
                  let bytes = ChromePairing.base64URLDecoded(raw.image), !bytes.isEmpty, bytes.count <= largest,
                  bytes.count >= 12,
                  SHA256.hash(data: bytes).map({ String(format: "%02x", $0) }).joined() == raw.sha256.lowercased(),
                  let at = ISO8601DateFormatter().date(from: raw.taken_at) else { return nil }
            let hosted = raw.hosted == true
            let isWebP = bytes.prefix(4) == Data("RIFF".utf8) && bytes[bytes.startIndex + 8..<bytes.startIndex + 12] == Data("WEBP".utf8)
            let isJPEG = bytes.prefix(3) == Data([0xFF, 0xD8, 0xFF])
            guard hosted ? (raw.type == hostedType && isJPEG) : isWebP else { return nil }
            return ChromeScreenshot(step: raw.step, takenAt: at, image: bytes, hosted: hosted)
        }
    }

    /// The picture kept for a Chrome step, signed by this device as the Chromes list is. nil when none is kept: planque
    /// answers 404 for a step with none, one past its 30 days, and while it keeps none. A picture that doesn't check out
    /// is an error, never shown.
    func chromeScreenshot(step: String) async throws -> ChromeScreenshot? {
        do {
            let data = try await raw("GET", "chromes/screenshots/\(escaped(step))", body: nil)
            guard let shot = ChromeScreenshot.read(data, step: step) else { throw PlanqueError.server(status: 0, message: "bad_picture") }
            return shot
        } catch PlanqueError.server(let status, _, _) where status == 404 {
            return nil
        }
    }

    /// One picture kept for an operation: the step it came before, when it was taken, and whether the cloud browser took
    /// it (planque's `hosted`). The bytes come from `chromeScreenshot(step:)`.
    struct ChromeShotRef: Equatable, Identifiable {
        let step: String
        let takenAt: Date
        var hosted = false
        var id: String { step }

        /// The line under the picture's row and in its sheet: "In the cloud browser" for one the cloud browser took, none
        /// for one from the person's own Chrome.
        var mark: String? { Self.mark(hosted: hosted) }
        static func mark(hosted: Bool) -> String? { hosted ? Words.Chrome.shotFromCloud : nil }

        /// planque's list as it answers (`{"shots":[{"step","taken_at","sha256","hosted"}]}`, oldest first): nil when it
        /// isn't that shape; an entry without a step or a readable time is left out; the order is kept. `hosted` is only
        /// there, as `true`, on a cloud browser's picture: absent, or anything but `true`, is the person's own Chrome.
        static func readList(_ data: Data) -> [ChromeShotRef]? {
            struct Raw: Decodable {
                let step: String?; let taken_at: String?; let hosted: Bool?
                enum CodingKeys: String, CodingKey { case step, taken_at, hosted }
                init(from decoder: Decoder) throws {
                    let c = try decoder.container(keyedBy: CodingKeys.self)
                    step = try? c.decodeIfPresent(String.self, forKey: .step)
                    taken_at = try? c.decodeIfPresent(String.self, forKey: .taken_at)
                    hosted = try? c.decodeIfPresent(Bool.self, forKey: .hosted)
                }
            }
            struct List: Decodable { let shots: [Raw] }
            guard let list = try? JSONDecoder().decode(List.self, from: data) else { return nil }
            return list.shots.compactMap { shot in
                guard let step = shot.step, !step.isEmpty, let at = shot.taken_at.flatMap({ ISO8601DateFormatter().date(from: $0) }) else { return nil }
                return ChromeShotRef(step: step, takenAt: at, hosted: shot.hosted == true)
            }
        }
    }

    /// The pictures kept for the Chrome steps of one operation (a taf's Activity row's `proposal_id`), oldest first, at most the
    /// newest 20, none past their 30 days; no bytes. `[]` when none are kept, or planque keeps none. Signed like the single read.
    func chromeShots(op: String) async throws -> [ChromeShotRef] {
        let query = op.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed.subtracting(CharacterSet(charactersIn: "&=+#"))) ?? op
        let data = try await raw("GET", "chromes/screenshots?op=\(query)", body: nil)
        guard let shots = ChromeShotRef.readList(data) else { throw PlanqueError.server(status: 0, message: "bad_list") }
        return shots
    }

    func openChromePairing() async throws -> ChromePairingOpened {
        try await send("POST", "chromes/pairings", body: [String: String]())
    }

    func chromePairing(_ id: String) async throws -> ChromePairingState {
        try await send("GET", "chromes/pairings/\(escaped(id))", body: Optional<[String: String]>.none)
    }

    /// Reads the Chrome behind a code Chrome shows, before claiming it (docs/chrome.md, "Pairing by QR"): its key, proof,
    /// browser, system and KIFF offer, so the phone checks the extension's proof under the code's secret and makes its own
    /// proof over that key. It claims nothing. 404 for a code no Chrome shows now (unknown, expired or claimed: planque
    /// answers them alike). As Android's `readStartedChrome`.
    func readStartedChrome(lookup: String) async throws -> ChromeOffer {
        struct Read: Decodable {
            let key: String?
            let proof: String?
            let browser: String?
            let os: String?
            let kiffOffer: String?
            enum CodingKeys: String, CodingKey { case key, proof, browser, os, kiffOffer = "kiff_offer" }
        }
        let data = try await raw("GET", "chromes/pairings/\(escaped(lookup))/chrome", body: nil)
        guard let read = try? JSONDecoder().decode(Read.self, from: data), let key = read.key, let proof = read.proof else {
            throw PlanqueError.server(status: 502, message: Words.Error.ours)
        }
        return ChromeOffer(key: key, browser: read.browser ?? "", os: read.os ?? "", proof: proof, kiffOffer: read.kiffOffer ?? "")
    }

    /// A pairing this phone claimed from a code Chrome showed: its id, and its state with the extension's offer.
    struct ChromePairingClaimed: Equatable {
        let pairing: String
        let state: ChromePairingState
    }

    /// Claims the pairing behind a code Chrome shows, with this phone's approval key and its proof under the code's secret.
    func claimChromePairing(lookup: String, phoneKey: String, phoneProof: String) async throws -> ChromePairingClaimed {
        let body = try JSONEncoder().encode(["phone_key": phoneKey, "phone_proof": phoneProof])
        let data = try await raw("POST", "chromes/pairings/\(escaped(lookup))/claim", body: body)
        struct Claimed: Decodable { let pairing: String? }
        guard let id = (try? JSONDecoder().decode(Claimed.self, from: data))?.pairing, !id.isEmpty else {
            throw PlanqueError.server(status: 502, message: Words.Error.ours)
        }
        return ChromePairingClaimed(pairing: id, state: try KIFFClient.decoder.decode(ChromePairingState.self, from: data))
    }

    /// Ends a claimed pairing before its confirm: the owner said the codes differ, or left.
    func cancelChromePairing(_ id: String) async throws {
        _ = try await raw("DELETE", "chromes/pairings/\(escaped(id))", body: nil)
    }

    func confirmChromePairing(_ id: String, _ confirmation: ChromePairing.Confirmation) async throws {
        _ = try await raw("POST", "chromes/pairings/\(escaped(id))/confirm", body: try JSONEncoder().encode(confirmation))
    }

    func removeChrome(_ id: String) async throws {
        _ = try await raw("DELETE", "chromes/\(escaped(id))", body: nil)
    }

    /// Moves one browser connection to another paired Chrome (`PUT …/grants/{grant}/chrome`, "Your Chrome" 2): its sites and Card stay,
    /// and `sitesSignature` is this phone's signature over those sites for the new Chrome (`ChromePairing.switchBytes`).
    func switchChrome(grant: String, to chromeID: String, sitesSignature: String) async throws {
        struct Body: Encodable {
            let chromeID: String
            let sitesSignature: String
            enum CodingKeys: String, CodingKey { case chromeID = "chrome_id", sitesSignature = "chrome_sites_sig" }
        }
        _ = try await raw("PUT", "grants/\(escaped(grant))/chrome", body: try JSONEncoder().encode(Body(chromeID: chromeID, sitesSignature: sitesSignature)))
    }

    /// planque's live sign-in view for a cloud browser connection (Sign in again, browser batch 2): a one-time URL the owner
    /// signs in to the site in themselves, asked for fresh each time (`POST …/grants/{id}/sign-in`, body `{}`, as the Mac
    /// and Android send it). The app opens it only on planque's own https origin (`SiteSignInView.opens`).
    func siteSignIn(grant: String) async throws -> SiteSignInView {
        let data = try await raw("POST", "grants/\(escaped(grant))/sign-in", body: Data("{}".utf8))
        return try KIFFClient.decoder.decode(SiteSignInView.self, from: data)
    }

    private func escaped(_ s: String) -> String {
        s.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))) ?? s
    }

    private func send<T: Decodable, B: Encodable>(_ method: String, _ path: String, body: B?) async throws -> T {
        let data = try await raw(method, path, body: try body.map { try JSONEncoder().encode($0) })
        return try KIFFClient.decoder.decode(T.self, from: data)
    }

    /// `together` is a signature already made over this request and another (`kiff.requests.v1`):
    /// its `signed_at`, the signature, and the other request's hash. Nothing here signs then.
    private func raw(_ method: String, _ path: String, body: Data?,
                     signer override: (@MainActor (Data) throws -> String)? = nil, headers: [String: String] = [:],
                     together: (signedAt: String, signature: String, with: String)? = nil) async throws -> Data {
        guard let tenant else { throw PlanqueError.notSigning }
        let signer = override ?? signer
        guard signer != nil || together != nil else { throw PlanqueError.notSigning }
        // The account itself when path is empty (erasing it), else one of its routes.
        let account = "v1/accounts/\(escaped(tenant))"
        guard let url = URL(string: path.isEmpty ? account : "\(account)/\(path)", relativeTo: baseURL) else {
            throw PlanqueError.server(status: 0, message: Words.Error.badPath)
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("tafs-ios", forHTTPHeaderField: "User-Agent")
        // The person's languages, as tafs cloud gets them: planque writes the words they approve in the first it has.
        // Not part of what's signed (the method, the path and query, the body).
        request.setValue(KIFFClient.acceptLanguageHeader, forHTTPHeaderField: "Accept-Language")
        // This phone's zone, for the times in planque's words ("last used 00:32"); not part of what's signed either.
        request.setValue(TimeZone.current.identifier, forHTTPHeaderField: "X-Time-Zone")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = body
        }
        for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
        // planque asks KIFF whether this device signed (kiff/planque#12): never a key alone.
        if deviceID == nil, let load = deviceLoader { deviceID = await load() }
        guard let device = deviceID else { throw PlanqueError.noDevice }
        // Inside an approval window, the device key signs with the window's id: only the calls of a step that takes one.
        let held = override == nil && together == nil ? window : nil
        if let together {
            request.setValue("\(RequestsTogether.header(signedAt: together.signedAt, signature: together.signature, with: together.with)),d=\(device)",
                             forHTTPHeaderField: "Planque-Device-Signature")
        } else if let signer {
            let signedAt = SigningTime.next()
            // Signed as planque reads it: the path and query as sent, percent-encoded.
            let uri = url.path(percentEncoded: true) + (url.query(percentEncoded: true).map { "?" + $0 } ?? "")
            let message = Self.messageWindow(base: baseURL, tenant: tenant, method: method, uri: uri, body: body ?? Data(), signedAt: signedAt, window: held)
            let signature = try signer(message)
            request.setValue(held.map { "t=\(signedAt),v2=\(signature),w=\($0),d=\(device)" } ?? "t=\(signedAt),v1=\(signature),d=\(device)",
                             forHTTPHeaderField: "Planque-Device-Signature")
        }

        let (data, response) = try await session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            // Signed in a window that has ended: forgotten, and said in the app's own words.
            if status == 403, let held, Self.refusalCode(data) == KIFFClient.windowRequired {
                if window == held { window = nil }
                throw PlanqueError.windowRequired
            }
            lastRefusalCode = Self.refusalCode(data)
            if status == 409, lastRefusalCode == "needs_key" { throw PlanqueError.needsKey }
            let said = Self.refusal(data)
            // A connect that ended failed on planque's side (planque#329, `409 connect_failed`): its `error` is the reason for
            // Coach (a tool the vendor no longer lists, an argument's type), so the person reads that it isn't working on our
            // side, never its 409's "It changed in the meantime". planque's own words for the person, when sent, come first.
            // The status stays 409: sent again unchanged, it would fail the same way. As Android's `ErrorWords.CONNECT_FAILED`.
            let worded = lastRefusalCode.map(Self.wordedCodes.contains) == true ? said.error : nil
            let words = said.words ?? worded ?? (status == 409 && lastRefusalCode == Self.connectFailed ? Words.Error.down : nil)
            throw PlanqueError.server(status: status, message: said.error ?? Words.Error.connectionAnswered(status: "\(status)"), words: words)
        }
        return data
    }
}

/// A request as planque sends it, read as the Mac reads it: `tools` and `agent` absent or null read as none, so a request
/// that only reads what a vendor offers (no tools yet) is still read. In an extension, so the memberwise init stays.
extension PlanqueClient.Grant.Request {
    private enum Keys: String, CodingKey { case server, agent, tools, connector, kind, browser }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        server = try c.decode(String.self, forKey: .server)
        agent = try c.decodeIfPresent(String.self, forKey: .agent) ?? ""
        tools = try c.decodeIfPresent([Tool].self, forKey: .tools) ?? []
        connector = try c.decodeIfPresent(Connector.self, forKey: .connector)
        kind = try c.decodeIfPresent(String.self, forKey: .kind)
        browser = try c.decodeIfPresent(Browser.self, forKey: .browser)
    }
}

/// One connection a new sign-in brings back, as planque serves it (`fresh_moves`): its id, and its taf's name ("" for none).
/// Read leniently: an entry with no id is no connection, and a list with one never fails its grant.
struct FreshMove: Decodable, Equatable, Identifiable {
    var id = ""
    var taf = ""
    enum CodingKeys: String, CodingKey { case id, taf }
    init(id: String, taf: String) { self.id = id; self.taf = taf }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = ((try? c.decodeIfPresent(String.self, forKey: .id)) ?? nil) ?? ""
        taf = ((try? c.decodeIfPresent(String.self, forKey: .taf)) ?? nil) ?? ""
    }
}

/// The hash a new sign-in's yes signs (`with_sha256`) of the list the phone drew, as Android's `FreshMoves`: sha256, lowercase
/// hex, of each connection's id, a tab, its taf's name and a line break, in the list's order, as UTF-8. planque works the same
/// out of the list it would move and refuses a yes over another (`fresh_list_changed`); the shared cases are
/// `vectors/fresh-moves.json`.
enum FreshMoves {
    static func sha256(_ moves: [FreshMove]) -> String {
        let text = moves.map { $0.id + "\t" + $0.taf + "\n" }.joined()
        return SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }
}

/// The account a held new sign-in landed on, as planque serves it (`fresh_landed`): its name to read, the vendor's own id or
/// login, its mode, the connections a yes moves, this connection first, planque's hash over them, and when the hold runs out.
/// Read leniently, never failing the grant: a part that doesn't read is left empty, and a view that isn't whole isn't drawn.
struct FreshLandedView: Decodable, Equatable {
    var accountName = ""
    var vendorAccount = ""
    var mode = ""
    var list: [FreshMove] = []
    var landedSHA256 = ""
    var until: Date? = nil
    enum CodingKeys: String, CodingKey { case accountName = "account_name", vendorAccount = "vendor_account", mode, list, landedSHA256 = "landed_sha256", until }
    init(accountName: String, vendorAccount: String, mode: String, list: [FreshMove], landedSHA256: String, until: Date?) {
        (self.accountName, self.vendorAccount, self.mode, self.list, self.landedSHA256, self.until) = (accountName, vendorAccount, mode, list, landedSHA256, until)
    }
    init(from decoder: Decoder) throws {
        guard let c = try? decoder.container(keyedBy: CodingKeys.self) else { return }
        accountName = ((try? c.decodeIfPresent(String.self, forKey: .accountName)) ?? nil) ?? ""
        vendorAccount = ((try? c.decodeIfPresent(String.self, forKey: .vendorAccount)) ?? nil) ?? ""
        mode = ((try? c.decodeIfPresent(String.self, forKey: .mode)) ?? nil) ?? ""
        list = ((try? c.decodeIfPresent([FreshMove].self, forKey: .list)) ?? nil) ?? []
        landedSHA256 = ((try? c.decodeIfPresent(String.self, forKey: .landedSHA256)) ?? nil) ?? ""
        until = (try? c.decodeIfPresent(Date.self, forKey: .until)) ?? nil
    }

    /// What its person reads before the yes, all of it there: an account the vendor told apart, a mode planque names, a list
    /// with no connection unnamed, and planque's hash the one this phone works out from what it draws. Anything else takes no
    /// yes here, and the card says to sign in again.
    var drawable: Bool {
        guard !vendorAccount.isEmpty, ["live", "test", "unread", "none"].contains(mode), !list.isEmpty,
              !list.contains(where: { $0.id.isEmpty }) else { return false }
        return FreshLanded.sha256(account: vendorAccount, mode: mode, moves: list) == landedSHA256
    }
}

/// The hash a yes over the account a new sign-in landed on signs (`landed_sha256`), as planque works it out: sha256, lowercase
/// hex, of the JCS bytes of {"account": the vendor's own id for the account or its login, "list": the hash of the connections
/// it moves (`FreshMoves.sha256`), "mode": "live", "test", "unread" or "none"}. A display name is drawn and never hashed,
/// since two accounts can share one. The shared cases are `vectors/fresh-landed.json`.
enum FreshLanded {
    static func sha256(account: String, mode: String, moves: [FreshMove]) -> String? {
        let value = JCS.Value.object(["account": .string(account), "list": .string(FreshMoves.sha256(moves)), "mode": .string(mode)])
        guard let bytes = try? JCS.canonical(value) else { return nil }
        return SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
    }
}
