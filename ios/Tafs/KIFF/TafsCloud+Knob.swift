import Foundation

/// A taf's dial as tafs cloud sends it (`GET /v1/tafs/{id}/knob`, the knob API): the purpose in
/// the face, and When, What and Where around it. Every label, line and words is
/// tafs cloud's, in the account's language and zone; the app draws them and composes none.
extension TafsCloud {
    struct Knob: Decodable, Equatable {
        struct Does: Decodable, Equatable {
            var label = ""
            var line = ""
            enum CodingKeys: String, CodingKey { case label, line }
            init(label: String = "", line: String = "") { self.label = label; self.line = line }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                label = try c.decodeIfPresent(String.self, forKey: .label) ?? ""
                line = try c.decodeIfPresent(String.self, forKey: .line) ?? ""
            }
        }

        /// One stop: a trigger on When, a recipe step on What, or a place on Where.
        struct Item: Decodable, Equatable, Identifiable, Sendable {
            let id: String
            /// The server's kind: run_now, door, schedule, app_event, app_check, follow_up or step.
            var kind: String?
            /// Where: door_reply, app, owner_email or any connected app action.
            var place: String?
            var label: String
            /// What this stop means for this taf, in one sentence, under the dial.
            var words: String
            /// Whether it's on; a stop that doesn't say is on.
            var on: Bool
            /// The face's big word when it's chosen ("Open"), when tafs cloud sends one.
            var state: String?
            /// What tapping the face does ("Tap to close"); none, the face does nothing.
            var tap: String?
            /// A follow-up's end.
            var expires: String?
            /// A door's own id: the face opens or closes it through the doors API.
            var door: String?
            /// A trigger's form, exactly as `PUT …/knob` takes it; none on Run now, nor on a
            /// schedule the dial can't set.
            var trigger: JSONValue?
            var grant: String?
            var step: Int?
            var action: String?
            var ok: String?
            var look: String?
            var followUp: String?
            struct Approval: Decodable, Equatable, Sendable {
                let state: String
                let grant: String
                let event: String
                let config: [String: JSONValue]
                let subscription: String?
            }
            var approval: Approval?
            struct Size: Decodable, Equatable, Sendable {
                struct Choice: Decodable, Equatable, Sendable {
                    var label: String
                    var setting: Setting
                }
                var label: String
                var index: Int
                var choices: [Choice]
                func choice(moving direction: Int) -> Choice? {
                    guard choices.indices.contains(index), direction == -1 || direction == 1,
                          choices.indices.contains(index + direction) else { return nil }
                    return choices[index + direction]
                }
            }
            var size: Size?
            var ringLabel: String { step.map { "\($0) · \(label)" } ?? label }

            enum CodingKeys: String, CodingKey { case id, kind, place, label, words, on, state, tap, expires, door, trigger, grant, step, action, ok, look, size, approval, followUp = "follow_up" }
            init(id: String, kind: String? = nil, place: String? = nil, label: String, words: String, on: Bool = true,
                 state: String? = nil, tap: String? = nil, expires: String? = nil, door: String? = nil, grant: String? = nil, step: Int? = nil, ok: String? = nil, look: String? = nil) {
                self.id = id; self.kind = kind; self.place = place; self.label = label; self.words = words
                self.on = on; self.state = state; self.tap = tap; self.expires = expires; self.door = door; self.grant = grant; self.step = step; self.ok = ok; self.look = look
            }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                id = try c.decode(String.self, forKey: .id)
                kind = try c.decodeIfPresent(String.self, forKey: .kind)
                place = try c.decodeIfPresent(String.self, forKey: .place)
                label = try c.decodeIfPresent(String.self, forKey: .label) ?? ""
                words = try c.decodeIfPresent(String.self, forKey: .words) ?? ""
                on = try c.decodeIfPresent(Bool.self, forKey: .on) ?? true
                state = try c.decodeIfPresent(String.self, forKey: .state)
                tap = try c.decodeIfPresent(String.self, forKey: .tap)
                expires = try c.decodeIfPresent(String.self, forKey: .expires)
                door = try c.decodeIfPresent(String.self, forKey: .door)
                trigger = try c.decodeIfPresent(JSONValue.self, forKey: .trigger)
                grant = try c.decodeIfPresent(String.self, forKey: .grant)
                step = try c.decodeIfPresent(Int.self, forKey: .step)
                action = try c.decodeIfPresent(String.self, forKey: .action)
                ok = try c.decodeIfPresent(String.self, forKey: .ok)
                look = try c.decodeIfPresent(String.self, forKey: .look)
                followUp = try c.decodeIfPresent(String.self, forKey: .followUp)
                approval = try c.decodeIfPresent(Approval.self, forKey: .approval)
                size = try c.decodeIfPresent(Size.self, forKey: .size)
            }
        }

        /// Today's work in the account's zone, and tafs cloud's line for it.
        struct Rim: Decodable, Equatable {
            var done = 0
            var working = 0
            var retrying = 0
            var needsYou = 0
            var line: String?
            enum CodingKeys: String, CodingKey { case done, working, retrying, needsYou = "needs_you", line }
            init(done: Int = 0, working: Int = 0, retrying: Int = 0, needsYou: Int = 0, line: String? = nil) {
                self.done = done; self.working = working; self.retrying = retrying; self.needsYou = needsYou; self.line = line
            }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                done = try c.decodeIfPresent(Int.self, forKey: .done) ?? 0
                working = try c.decodeIfPresent(Int.self, forKey: .working) ?? 0
                retrying = try c.decodeIfPresent(Int.self, forKey: .retrying) ?? 0
                needsYou = try c.decodeIfPresent(Int.self, forKey: .needsYou) ?? 0
                line = try c.decodeIfPresent(String.self, forKey: .line)
            }
            var total: Int { done + working + retrying + needsYou }
        }

        /// A change waiting for the owner's confirmation.
        /// The newest dial version made after the live one, in tafs cloud's words: by ring,
        /// for Coach's dial card; `words` all together, from an older tafs cloud.
        struct Draft: Decodable, Equatable {
            struct Group: Decodable, Equatable, Identifiable {
                var grant: String?
                var name: String
                var wakes: [String]
                var what: [String]
                var results: [String]
                var id: String { grant ?? "taf" }
                var rings: [(Ring, [String])] {
                    [(Ring.wakes, wakes), (.what, what), (.results, results)].filter { !$0.1.isEmpty }
                }
            }
            var groups: [Group] = []
            let version: Int
            var words: [String] = []
            var wakes: [String] = []
            var when: [String] = []
            var what: [String] = []
            var results: [String] = []
            /// The live version this waiting one was compared with, where it changes a taf that runs: then it's a change, and the
            /// card is headed so ("A change to {taf}"), with only what changes under it. Nil for a taf's first dial.
            var against: Int? = nil
            /// The two versions couldn't be compared: the card says so, and offers no yes (tafs cloud refuses one too).
            var unchecked = false
            enum CodingKeys: String, CodingKey { case version, words, wakes, when, what, results, groups, against, unchecked }
            init(version: Int, words: [String] = [], wakes: [String] = [], when: [String] = [], what: [String] = [], results: [String] = []) {
                self.version = version; self.words = words; self.wakes = wakes; self.when = when; self.what = what; self.results = results
            }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                version = try c.decode(Int.self, forKey: .version)
                groups = try c.decodeIfPresent([Group].self, forKey: .groups) ?? []
                words = try c.decodeIfPresent([String].self, forKey: .words) ?? []
                wakes = try c.decodeIfPresent([String].self, forKey: .wakes) ?? []
                when = try c.decodeIfPresent([String].self, forKey: .when) ?? []
                what = try c.decodeIfPresent([String].self, forKey: .what) ?? []
                results = try c.decodeIfPresent([String].self, forKey: .results) ?? []
                against = try? c.decodeIfPresent(Int.self, forKey: .against)
                unchecked = ((try? c.decodeIfPresent(Bool.self, forKey: .unchecked)) ?? nil) ?? false
            }
            /// Whether it changes a taf that runs, as tafs cloud says: compared with a live version, or said it couldn't be.
            var isChange: Bool { against != nil || unchecked }
            /// Each ring's lines, inside to out, the empty ones left out.
            var rings: [(Ring, [String])] {
                [(Ring.wakes, wakes), (.what, what), (.results, results)].filter { !$0.1.isEmpty }
            }
        }

        struct Connection: Decodable, Equatable, Identifiable {
            var grant: String
            var name: String
            var wakes: Int
            var results: Int
            var icon: String?
            var id: String { grant }
        }
        struct RingName: Decodable, Equatable {
            var key: String
            var name: String
        }

        struct Pending: Decodable, Equatable {
            var version: Int
            var changes: Int
        }
        /// Older servers did not send the flag; preserve their enabled remote until they do.
        var canPause = true
        /// Pause every start's ⓘ sheet, in tafs cloud's words (`pause_sheet`), only where Pause applies; none in a language
        /// without its words.
        var pauseSheet: SwitchSheet?
        var pending: Pending?
        var version: Int?
        var shown: Int?
        var why: String?
        var what: [Item] = []
        var connections: [Connection] = []
        var rings: [RingName] = []
        var does = Does()
        var wakes: [Item] = []
        var when: [Item] = []
        var results: [Item] = []
        var rim = Rim()
        var draft: Draft?
        /// The live version's dial as `PUT …/knob` takes it: a change copies it, changes one
        /// thing and sends it whole.
        var setting: Setting?

        enum CodingKeys: String, CodingKey { case canPause = "can_pause", pauseSheet = "pause_sheet", pending, version, shown, why, does, wakes, when, what, results, rim, draft, setting, connections, rings }
        init(version: Int? = nil, does: Does = Does(), wakes: [Item] = [], when: [Item] = [], results: [Item] = [], rim: Rim = Rim(), draft: Draft? = nil) {
            self.version = version; self.does = does; self.wakes = wakes; self.when = when; self.results = results; self.rim = rim; self.draft = draft
        }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            canPause = try c.decodeIfPresent(Bool.self, forKey: .canPause) ?? true
            pauseSheet = c.switchSheet(forKey: .pauseSheet)
            version = try c.decodeIfPresent(Int.self, forKey: .version)
            pending = try c.decodeIfPresent(Pending.self, forKey: .pending)
            shown = try c.decodeIfPresent(Int.self, forKey: .shown)
            why = try c.decodeIfPresent(String.self, forKey: .why)
            what = try c.decodeIfPresent([Item].self, forKey: .what) ?? []
            connections = try c.decodeIfPresent([Connection].self, forKey: .connections) ?? []
            rings = try c.decodeIfPresent([RingName].self, forKey: .rings) ?? []
            does = try c.decodeIfPresent(Does.self, forKey: .does) ?? Does()
            wakes = try c.decodeIfPresent([Item].self, forKey: .wakes) ?? []
            when = try c.decodeIfPresent([Item].self, forKey: .when) ?? []
            results = try c.decodeIfPresent([Item].self, forKey: .results) ?? []
            rim = try c.decodeIfPresent(Rim.self, forKey: .rim) ?? Rim()
            draft = try c.decodeIfPresent(Draft.self, forKey: .draft)
            setting = try c.decodeIfPresent(Setting.self, forKey: .setting)
        }

        /// What `PUT …/knob` takes: the triggers as tafs cloud wrote them, what a busy taf
        /// does, and where results go.
        struct Setting: Codable, Equatable, Sendable {
            var wakes: [JSONValue]
            var busy: String
            /// A place by name ("app"), or with what it needs (`{place: "notion", page}`):
            /// sent back as tafs cloud wrote it.
            var results: [JSONValue]
            var what: [JSONValue]?
            var why: String?

            enum CodingKeys: String, CodingKey { case wakes, when, what, why, results, busy }
            struct When: Codable, Equatable { var busy: String }
            init(wakes: [JSONValue], busy: String, results: [JSONValue]) { self.wakes = wakes; self.busy = busy; self.results = results }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                wakes = try c.decodeIfPresent([JSONValue].self, forKey: .wakes) ?? []
                busy = try c.decodeIfPresent(String.self, forKey: .busy)
                    ?? c.decodeIfPresent(When.self, forKey: .when)?.busy ?? "skip"
                results = try c.decodeIfPresent([JSONValue].self, forKey: .results) ?? []
                what = try c.decodeIfPresent([JSONValue].self, forKey: .what)
                why = try c.decodeIfPresent(String.self, forKey: .why)
            }

            /// Whether results go to `place`, named alone or with what it needs.
            func sends(to place: String) -> Bool { results.contains { Self.place(of: $0) == place } }

            static func place(of v: JSONValue) -> String? {
                switch v {
                case .string(let s): return s
                case .object(let o): if case .string(let s)? = o["place"] { return s } else { return nil }
                default: return nil
                }
            }
            /// As `PUT` takes it: `when: {busy}`.
            func encode(to encoder: Encoder) throws {
                var c = encoder.container(keyedBy: CodingKeys.self)
                try c.encode(wakes, forKey: .wakes)
                try c.encode(When(busy: busy), forKey: .when)
                try c.encode(results, forKey: .results)
                try c.encodeIfPresent(what, forKey: .what)
                try c.encodeIfPresent(why, forKey: .why)
            }
        }

        /// What a change made: the taf's next version, and what it changes in words. Nothing
        /// runs from it until the version switch makes it live.
        struct Change: Decodable, Equatable {
            let version: Int
            var words: [String] = []
            enum CodingKeys: String, CodingKey { case version, words }
            init(version: Int, words: [String] = []) { self.version = version; self.words = words }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                version = try c.decode(Int.self, forKey: .version)
                words = try c.decodeIfPresent([String].self, forKey: .words) ?? []
            }
        }

        /// The rings, inside to out.
        enum Ring: Int, CaseIterable {
            case wakes, what, results
            /// The dial's own words, the same on iPhone, iPad and Android.
            var title: String {
                switch self {
                case .wakes: return Words.Knob.Ring.when
                case .what: return Words.Knob.Ring.what
                case .results: return Words.Knob.Ring.`where`
                }
            }
        }

        /// Choices must be based on the newest draft known to this phone. A failed read
        /// after a successful PUT must not allow an older choice to replace that draft.
        func acceptsChoices(waitingFor changedVersion: Int? = nil) -> Bool {
            let pending = max(self.pending?.version ?? draft?.version ?? 0, changedVersion ?? 0)
            return pending == 0 || pending <= (version ?? 0) || shown == pending
        }

        var orderedRings: [Ring] {
            guard !rings.isEmpty else { return Ring.allCases }
            var seen = Set<Ring>()
            return rings.compactMap { name in
                let ring: Ring?
                switch name.key { case "wakes": ring = .wakes; case "what": ring = .what; case "results": ring = .results; default: ring = nil }
                guard let ring, seen.insert(ring).inserted else { return nil }
                return ring
            }
        }

        func title(_ ring: Ring) -> String {
            let key = ring == .wakes ? "wakes" : ring == .what ? "what" : "results"
            return rings.first { $0.key == key }?.name ?? ring.title
        }

        func items(_ ring: Ring) -> [Item] {
            switch ring {
            case .wakes: return wakes
            case .what: return what
            case .results: return results
            }
        }
    }

    /// A taf's dial.
    func knob(_ id: String, version: Int? = nil) async throws -> Knob {
        try await send("GET", "/v1/tafs/\(escaped(id))/knob" + (version.map { "?version=\($0)" } ?? ""))
    }

    /// Record only the receipt planque returned for this live version's event. The server
    /// decides whether it still matches, and returns the resulting dial.
    func recordKnobSubscription(_ id: String, trigger: String, subscription: String, version: Int) async throws -> Knob {
        struct Body: Encodable { let trigger: String; let subscription: String; let version: Int }
        return try await send("POST", "/v1/tafs/\(escaped(id))/knob/subscriptions",
                              body: Body(trigger: trigger, subscription: subscription, version: version))
    }

    /// Changes the taf's dial: its next version, made live only by the version switch.
    func putKnob(_ id: String, _ setting: Knob.Setting) async throws -> Knob.Change {
        try await send("PUT", "/v1/tafs/\(escaped(id))/knob", body: setting)
    }

    /// Where its results go that tafs cloud delivers itself (`PUT …/results`): one or more of
    /// `door_reply`, `app` and `owner_email`. Live at once, no new version.
    func putResults(_ id: String, places: [String]) async throws -> CloudTaf {
        struct Body: Encodable { let places: [String] }
        struct Response: Decodable { let taf: CloudTaf }
        let r: Response = try await send("PUT", "/v1/tafs/\(escaped(id))/results", body: Body(places: places))
        return r.taf
    }

    func removeFollowUp(_ id: String, followUp: String) async throws {
        struct Removed: Decodable { var removed: String }
        let _: Removed = try await send("DELETE", "/v1/tafs/\(escaped(id))/follow-ups/\(escaped(followUp))")
    }

    /// Connect apps (`GET /v1/connect/apps`): the catalog first, then KIFF's own apps for
    /// Google, Microsoft and Slack.
    struct ConnectApps: Decodable, Equatable {
        struct App: Decodable, Equatable, Identifiable {
            let entry: String
            var vendor = ""
            /// tafs cloud's title, as planque gives it ("Qonto invoicing: reads, …"): kept for matching
            /// and the rest; a row draws `displayName`.
            var title = ""
            /// The app's name for people ("Qonto", "Gmail"); nil when tafs cloud sends none (one before
            /// it) or a blank one.
            var name: String?
            /// What this entry of the app is, drawn under its name ("Invoicing: reads, and invoice drafts
            /// from quotes"); nil when there's none.
            var subtitle: String?
            var icon: String?
            /// Its logo's path on tafs cloud (`/v1/logos/{key}`), the only place the app loads one
            /// from; nil when tafs cloud has none.
            var logo: String?
            /// oauth or key.
            var how = "oauth"
            /// connected, available or needs_reconnect.
            var state = "available"
            var grant: String?
            /// The row's second line in the person's language, as tafs cloud words it ("Sign in ·
            /// Connected · Used by Refunds"); nil when it sends none, and the app says the same itself.
            var line: String?
            /// How it connects, as tafs cloud names it now (`sign_in` or `key`); nil from one before it.
            var method: String?
            /// tafs cloud's own word that it's connected, beside `state`.
            var connectedFlag = false
            /// For `needs_setup`: tafs cloud's line in place of Connect.
            var setupWords: String?
            /// Its key goes with the owner's own login at the vendor, an email (Zendesk's): Connect asks for it
            /// first and sends it as `login`. False from a tafs cloud before it.
            var login = false
            /// Whose the connection is, in tafs cloud's words, drawn as sent; nil when it sends none.
            var whose: String?
            /// The tafs that use it, by tafs cloud's names; nil when it sends none (the phone's own
            /// planque read stands in).
            var usedBy: [String]?
            /// The tafs that need it, by tafs cloud's id and name (`needed_by`): those whose recipe names it, or
            /// whose Card in force has a rule on one of its connections. "Which taf?" lists only these, and
            /// none means Ask Coach. nil from a tafs cloud before it: every taf you manage, as before.
            var neededBy: [UsedBy]?
            /// Its live connections made under a taf that doesn't need it (`misplaced`): said on the
            /// connection, so it can be removed. Sent only with this phone's signed grants read.
            var misplaced: [Misplaced] = []
            /// The app's key (`app`, "notion"): one row per app, whichever route it's reached by. nil from a tafs cloud before it,
            /// and the row is then its entry's alone.
            var app: String?
            /// Every route to the app, the chosen one first (`routes`); empty from a tafs cloud before it.
            var routes: [Route] = []
            /// Its connections, grouped by the taf each is for (`connections`). Sent only with this phone's signed grants
            /// read: nil when it isn't, so an app never reads "no connections" from a read that wasn't made.
            var connections: [Connection]?
            var id: String { entry }
            /// The key a row is one of per list: the app's, else its entry's.
            var rowKey: String { app ?? entry }
            /// Every connection to the app, through any route: the row's own and each route's, once each.
            var grants: [String] {
                var seen = Set<String>()
                return ([grant] + routes.map(\.grant)).compactMap { $0 }.filter { !$0.isEmpty && seen.insert($0).inserted }
            }
            /// What a row reads as: tafs cloud's `name`, else its `title`.
            var displayName: String { name ?? title }
            var connected: Bool { state == "connected" || connectedFlag }
            /// Connects with a key, by `method` where tafs cloud sends it, else `how`.
            var takesKey: Bool { (method ?? how) == "key" }
            var needsReconnect: Bool { state == "needs_reconnect" }
            /// Not set up for anyone to connect yet: no Connect, only tafs cloud's words.
            var needsSetup: Bool { state == "needs_setup" }
            /// Connected, signed in, or to sign in again: the person's own, listed first, under Yours.
            var yours: Bool { connected || needsReconnect || state == "signed_in" }

            enum CodingKeys: String, CodingKey { case entry, vendor, title, name, subtitle, icon, logo, how, state, grant, line, whose, method, usedBy = "used_by", connectedFlag = "connected", setupWords = "words", neededBy = "needed_by", misplaced, login, app, routes, connections }
            private struct Named: Decodable { let name: String? }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                entry = try c.decode(String.self, forKey: .entry)
                vendor = try c.decodeIfPresent(String.self, forKey: .vendor) ?? ""
                title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
                icon = try c.decodeIfPresent(String.self, forKey: .icon)
                logo = (try? c.decodeIfPresent(String.self, forKey: .logo)) ?? nil
                how = try c.decodeIfPresent(String.self, forKey: .how) ?? "oauth"
                state = try c.decodeIfPresent(String.self, forKey: .state) ?? "available"
                grant = try c.decodeIfPresent(String.self, forKey: .grant)
                // tafs cloud's words through `visible`, as every other line of theirs: no direction character reaches a row.
                func words(_ k: CodingKeys) -> String? {
                    ((try? c.decodeIfPresent(String.self, forKey: k)) ?? nil)
                        .map { KIFFMapping.shownText($0) }.flatMap { $0.isEmpty ? nil : $0 }
                }
                name = words(.name)
                subtitle = words(.subtitle)
                line = words(.line)
                whose = words(.whose)
                method = words(.method)
                setupWords = words(.setupWords)
                connectedFlag = ((try? c.decodeIfPresent(Bool.self, forKey: .connectedFlag)) ?? nil) ?? false
                // [{taf, name}], each by tafs cloud's name; anything else reads as none sent.
                usedBy = ((try? c.decodeIfPresent([Named].self, forKey: .usedBy)) ?? nil)?
                    .compactMap { $0.name.map { KIFFMapping.shownText($0) } }.filter { !$0.isEmpty }
                // A list it can't read is none sent: every taf you manage, as before, never a guess from half a list.
                neededBy = ((try? c.decodeIfPresent([UsedBy].self, forKey: .neededBy)) ?? nil)?.filter { !$0.taf.isEmpty }
                misplaced = ((try? c.decodeIfPresent([Misplaced].self, forKey: .misplaced)) ?? nil) ?? []
                login = ((try? c.decodeIfPresent(Bool.self, forKey: .login)) ?? nil) ?? false
                app = ((try? c.decodeIfPresent(String.self, forKey: .app)) ?? nil).flatMap { $0.isEmpty ? nil : $0 }
                // Each route read on its own: one that doesn't read is left out, never the row.
                routes = (((try? c.decodeIfPresent([LenientItem<Route>].self, forKey: .routes)) ?? nil) ?? []).compactMap(\.value)
                // Each connection read on its own: one that doesn't read is left out; none sent stays nil.
                connections = ((try? c.decodeIfPresent([LenientItem<Connection>].self, forKey: .connections)) ?? nil)?.compactMap(\.value)
            }
        }
        /// One route to an app (`routes[]`): our own registered app or the managed sign-in, as tafs cloud lists it.
        struct Route: Decodable, Equatable {
            let entry: String
            /// `own` or `managed`.
            var kind = ""
            var state = "available"
            var grant: String?
            /// `oauth` (a sign-in) or `key`; "" from a tafs cloud before it.
            var how = ""
            /// Who keeps its sign-in or key, by name, and that in tafs cloud's words ("Composio holds it", "tafs keeps it
            /// encrypted"), drawn as sent; nil when it names nobody.
            var holder: String?
            var holderWords: String?
            /// What this route connects, under its title, in tafs cloud's words; nil when it sends none.
            var subtitle: String?
            /// Its key goes with the owner's own login at the vendor (`login`): Connect on this route asks for it first.
            var login = false
            enum CodingKeys: String, CodingKey { case entry, kind, state, grant, how, holder, holderWords = "holder_words", subtitle, login }
            init(entry: String, kind: String = "", state: String = "available", grant: String? = nil, how: String = "", holder: String? = nil, holderWords: String? = nil,
                 subtitle: String? = nil, login: Bool = false) {
                self.entry = entry; self.kind = kind; self.state = state; self.grant = grant
                self.how = how; self.holder = holder; self.holderWords = holderWords
                self.subtitle = subtitle; self.login = login
            }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                entry = try c.decode(String.self, forKey: .entry)
                kind = ((try? c.decodeIfPresent(String.self, forKey: .kind)) ?? nil) ?? ""
                state = ((try? c.decodeIfPresent(String.self, forKey: .state)) ?? nil) ?? "available"
                grant = ((try? c.decodeIfPresent(String.self, forKey: .grant)) ?? nil).flatMap { $0.isEmpty ? nil : $0 }
                how = ((try? c.decodeIfPresent(String.self, forKey: .how)) ?? nil) ?? ""
                holder = Self.words(c, .holder)
                holderWords = Self.words(c, .holderWords)
                subtitle = Self.words(c, .subtitle)
                login = ((try? c.decodeIfPresent(Bool.self, forKey: .login)) ?? nil) ?? false
            }
            /// tafs cloud's words through `visible`, as every other line of theirs; empty is none.
            static func words<K: CodingKey>(_ c: KeyedDecodingContainer<K>, _ k: K) -> String? {
                ((try? c.decodeIfPresent(String.self, forKey: k)) ?? nil)
                    .map { KIFFMapping.shownText($0) }.flatMap { $0.isEmpty ? nil : $0 }
            }
        }
        /// One of an app's connections, under the taf it's for (`connections`): what Remove access removes (`grant`), the taf,
        /// the vendor account, the route it was made on with who keeps it, its health in planque's words, and the day it was asked.
        struct Connection: Decodable, Equatable {
            let grant: String
            let tafID: String
            var tafName = ""
            var account: String?
            var route: Route
            var status = ""
            var statusWords: String?
            /// YYYY-MM-DD, for the app to word in the person's language.
            var since: String?
            enum CodingKeys: String, CodingKey { case grant, taf, account, route, health, since }
            private enum TafKeys: String, CodingKey { case id, name }
            private enum HealthKeys: String, CodingKey { case status, words }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                grant = try c.decode(String.self, forKey: .grant)
                let t = try c.nestedContainer(keyedBy: TafKeys.self, forKey: .taf)
                tafID = try t.decode(String.self, forKey: .id)
                tafName = Route.words(t, .name) ?? ""
                account = Route.words(c, .account)
                route = try c.decode(Route.self, forKey: .route)
                if let h = try? c.nestedContainer(keyedBy: HealthKeys.self, forKey: .health) {
                    status = ((try? h.decodeIfPresent(String.self, forKey: .status)) ?? nil) ?? ""
                    statusWords = Route.words(h, .words)
                }
                since = ((try? c.decodeIfPresent(String.self, forKey: .since)) ?? nil).flatMap { $0.range(of: #"^\d{4}-\d{2}-\d{2}$"#, options: .regularExpression) == nil ? nil : $0 }
            }
        }
        /// A live connection of an app made under a taf that doesn't need it: the grant, and that taf.
        struct Misplaced: Decodable, Equatable {
            let grant: String
            var taf = ""
            var name = ""
            enum CodingKeys: String, CodingKey { case grant, taf, name }
            init(grant: String, taf: String = "", name: String = "") { self.grant = grant; self.taf = taf; self.name = name }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                grant = try c.decode(String.self, forKey: .grant)
                taf = try c.decodeIfPresent(String.self, forKey: .taf) ?? ""
                name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
            }
        }
        /// A live taf whose Card in force still uses a removed taf's connection, by tafs cloud's name.
        struct UsedBy: Decodable, Equatable {
            var taf = ""
            var name = ""
            enum CodingKeys: String, CodingKey { case taf, name }
            init(taf: String = "", name: String = "") { self.taf = taf; self.name = name }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                taf = try c.decodeIfPresent(String.self, forKey: .taf) ?? ""
                name = KIFFMapping.visible(try c.decodeIfPresent(String.self, forKey: .name) ?? "")
            }
        }
        /// A removed taf's live connection, with the live tafs whose Cards still use it: Clear keeps those.
        struct RemovedGrant: Decodable, Equatable {
            let grant: String
            var usedBy: [UsedBy] = []
            enum CodingKeys: String, CodingKey { case grant, usedBy = "used_by" }
            init(grant: String, usedBy: [UsedBy] = []) { self.grant = grant; self.usedBy = usedBy }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                grant = try c.decode(String.self, forKey: .grant)
                usedBy = try c.decodeIfPresent([UsedBy].self, forKey: .usedBy) ?? []
            }
        }
        /// A taf removed since, as tafs cloud names it from KIFF's archived agents.
        struct RemovedTaf: Decodable, Equatable {
            let agent: String
            var removedAt: String?
            /// Its live connections. Only with this phone's signed grants read, and only when tafs
            /// cloud could read planque and KIFF's Cards: nil means no Clear.
            var grants: [RemovedGrant]?
            enum CodingKeys: String, CodingKey { case agent, removedAt = "removed_at", grants }
        }
        var apps: [App] = []

        /// A further page's apps added to those shown: one row per app (`rowKey`), in the earlier row's spot. A later page can
        /// list an app by another route only (planque lists some direct entries on the first page alone), so a connection
        /// already made keeps its row: the earlier row stays when it's the person's own and the later one isn't, else the
        /// later read takes the spot. Either way the row keeps every route both pages listed, so each connection is reachable.
        static func merged(_ shown: [App], _ page: [App]) -> [App] {
            var rows = shown
            for app in page {
                guard let at = rows.firstIndex(where: { $0.rowKey == app.rowKey }) else { rows.append(app); continue }
                let earlier = rows[at]
                var row = earlier.yours && !app.yours ? earlier : app
                let other = row.entry == earlier.entry && row.grant == earlier.grant ? app : earlier
                var seen = Set(row.routes.map(\.entry))
                if row.routes.isEmpty { row.routes = [Route(entry: row.entry, state: row.state, grant: row.grant)]; seen = [row.entry] }
                let others = other.routes.isEmpty ? [Route(entry: other.entry, state: other.state, grant: other.grant)] : other.routes
                row.routes += others.filter { seen.insert($0.entry).inserted }
                rows[at] = row
            }
            return rows
        }
        /// The tafs removed since, newest first: a grant whose `request.agent` is one is from a
        /// removed taf. Only for someone who manages Cards; empty otherwise, or from a tafs
        /// cloud without it.
        var removedTafs: [RemovedTaf] = []
        /// tafs cloud's line when it couldn't read the removed tafs (`removed_tafs_note`, beside `removed_tafs_unread`), in
        /// the owner's language, drawn as sent: the empty `removed_tafs` then means "not read", never "none". nil otherwise.
        var removedTafsNote: String?
        /// Coach can draft a vendor that isn't listed.
        var byKey = false
        /// The managed provider this page lists apps of, and its next page's cursor: none on
        /// the last page.
        var provider: String?
        var nextCursor: String?
        /// The two ways a taf can use websites, at the account level, with or without a browser connection (docs/api.md,
        /// "The two ways"): only those this app knows, each read on its own.
        var ways: [BrowserWays.Way] = []
        /// Each saved sign-in of a `cloud` connection, one per connection and site, with its health and Sign in again
        /// (docs/api.md, "Sign-in health"): each read on its own, so one that doesn't read never hides the rest.
        var savedSignIns: [BrowserWays.SavedSignIn] = []
        enum CodingKeys: String, CodingKey { case apps, removedTafs = "removed_tafs", removedTafsNote = "removed_tafs_note", byKey = "by_key", provider, nextCursor = "next_cursor", ways, savedSignIns = "saved_sign_ins" }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            apps = try c.decodeIfPresent([App].self, forKey: .apps) ?? []
            removedTafs = try c.decodeIfPresent([RemovedTaf].self, forKey: .removedTafs) ?? []
            let note = (try? c.decodeIfPresent(String.self, forKey: .removedTafsNote))?.trimmingCharacters(in: .whitespacesAndNewlines)
            removedTafsNote = note?.isEmpty == false ? note : nil
            byKey = try c.decodeIfPresent(Bool.self, forKey: .byKey) ?? false
            provider = try c.decodeIfPresent(String.self, forKey: .provider)
            nextCursor = try c.decodeIfPresent(String.self, forKey: .nextCursor)
            ways = BrowserWays.ways(c, .ways)
            savedSignIns = BrowserWays.listed(c, .savedSignIns, of: BrowserWays.SavedSignIn.self)
        }
    }

    /// What starting a connection answers: the grant to approve, and whether it's approved
    /// with an API key the owner gives on the phone. The approval comes first, then the sign-in.
    struct ConnectStart: Decodable, Equatable {
        let grant: String
        var needsKey = false
        /// Sign in again on a connection its vendor signed out (docs/connect-apps.md): the sheet shows the connection as planque
        /// has it now, and Approve signs it in again in place. Never from tafs cloud's answer: the phone's own.
        var again = false
        /// That sign-in again starts at the vendor from scratch (planque's `connect-fresh`, tafs cloud's `connect_again.fresh`).
        var fresh = false
        enum CodingKeys: String, CodingKey { case grant, needsKey = "needs_key" }
        init(grant: String, needsKey: Bool = false, again: Bool = false, fresh: Bool = false) {
            self.grant = grant; self.needsKey = needsKey; self.again = again; self.fresh = fresh
        }
        private struct GrantRef: Decodable { let id: String }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            // planque's grant as tafs cloud passes it on, or only its id.
            if let id = try? c.decode(String.self, forKey: .grant) { grant = id } else {
                grant = try c.decode(GrantRef.self, forKey: .grant).id
            }
            needsKey = try c.decodeIfPresent(Bool.self, forKey: .needsKey) ?? false
        }
    }

    /// Starts connecting `entry` from the list for one taf (its tafs cloud id): planque makes
    /// the grant for that taf's KIFF agent, with its profile. `login` is the owner's login at the
    /// vendor, for an app the list marks `login`.
    func startConnect(_ entry: String, taf: String, login: String? = nil, proof: String? = nil) async throws -> ConnectStart {
        var body = ["taf": taf]
        if let login { body["login"] = login }
        return try await send("POST", "/v1/connect/apps/\(escaped(entry))", body: body,
                       headers: proof.map { ["Planque-Device-Signature": $0] } ?? [:])
    }

    /// One page of Connect apps, filtered by `q` when given; the next page with the
    /// provider and cursor the last one gave. With `proof`, this phone's signed grants read,
    /// tafs cloud also lists each removed taf's connections with the live tafs whose Cards
    /// still use them (`removed_tafs[].grants`).
    func connectApps(_ q: String? = nil, provider: String? = nil, cursor: String? = nil, proof: String? = nil) async throws -> ConnectApps {
        var items: [URLQueryItem] = []
        if let q = q?.trimmingCharacters(in: .whitespaces), !q.isEmpty { items.append(URLQueryItem(name: "q", value: q)) }
        if let provider { items.append(URLQueryItem(name: "provider", value: provider)) }
        if let cursor { items.append(URLQueryItem(name: "cursor", value: cursor)) }
        var c = URLComponents()
        c.queryItems = items.isEmpty ? nil : items
        // A cursor may hold + or /: encoded as a value, never as a separator.
        let query = (c.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")).map { "?" + $0 } ?? ""
        return try await send("GET", "/v1/connect/apps" + query, headers: proof.map { ["Planque-Device-Signature": $0] } ?? [:])
    }
}

/// Any JSON value, kept as it came: what tafs cloud writes and takes back unchanged.
enum JSONValue: Codable, Equatable, Sendable {
    case string(String), number(Double), bool(Bool), object([String: JSONValue]), array([JSONValue]), null

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let b = try? c.decode(Bool.self) { self = .bool(b) }
        else if let n = try? c.decode(Double.self) { self = .number(n) }
        else if let s = try? c.decode(String.self) { self = .string(s) }
        else if let a = try? c.decode([JSONValue].self) { self = .array(a) }
        else { self = .object(try c.decode([String: JSONValue].self)) }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let s): try c.encode(s)
        case .number(let n): try c.encode(n)
        case .bool(let b): try c.encode(b)
        case .object(let o): try c.encode(o)
        case .array(let a): try c.encode(a)
        case .null: try c.encodeNil()
        }
    }
}

/// The owner's login at the vendor, as planque takes it (`loginAddress`) and tafs cloud checks it
/// (`login_invalid`): one email address of letters, digits and `. _ % + -` before the `@`, a domain
/// of two labels or more, at most 254 characters.
enum ConnectLogin {
    static func valid(_ v: String) -> Bool {
        v.count <= 254 && v.range(of: #"^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(\.[A-Za-z0-9-]{1,63})+$"#, options: .regularExpression) != nil
    }
}
